import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import {
  decodeFactsFile,
  decodeKitsFile,
  decodeProbes,
  encodeFactsFile,
  encodeKitsFile,
  encodeProbes,
  factsKey,
  kitFacts,
  measurePiece,
  membersKey,
  meshIdentity,
  type KitFactsEntry,
  type KitPiece,
  type MeshLookup,
  type PieceFactsEntry,
  type ShapeProbe,
} from "@slabyrinth/scene3d";

/**
 * The piece facts on disk (userData/pieces): what the facts pass (scene3d measurePiece) measured of each piece the mesh
 * reader has read, keyed by asset id and the identity of the mesh it was read from, with the format's version in the
 * file (scene3d source/factsFile.ts). facts.json holds the readings, shapes.bin the coarse shape probes, kits.json each
 * family's kit table (when a read was given the catalog's families: the whole-catalog pass, MeshService
 * measureCatalog). Only the mesh worker writes them (one read at a time), each file whole and renamed into place;
 * nothing reads them to build. They are numbers read from the user's own install: kept on this machine, never sent
 * anywhere and never bundled.
 */
export const FACTS_FILE = "facts.json";
export const PROBES_FILE = "shapes.bin";
export const KITS_FILE = "kits.json";
/**
 * sources.json: for each piece the facts pass has tried, the source key (scene3d InstallMeshSource.sourceKeys: its
 * parts and its bundles' size and modified time) of the mesh it was read from, and whether it could not be measured
 * (no mesh, or no surface). It is how the pass knows, without opening a bundle, which pieces a game update changed,
 * and that a piece that cannot be measured was tried for this mesh already. A piece whose bundle could not be opened
 * this time (MeshLookup `passing`) is not recorded: the next pass tries it again.
 */
export const SOURCES_FILE = "sources.json";
const SOURCES_SCHEMA = "slabyrinth/piece-sources@1";

/** A piece's source when the pass last tried it; `cannot`: it could not be measured from it. */
export interface PieceSource {
  readonly source: string;
  readonly cannot?: true;
}

export function encodeSources(sources: Readonly<Record<string, PieceSource>>): string {
  const sorted = Object.fromEntries(Object.entries(sources).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return JSON.stringify({ schema: SOURCES_SCHEMA, pieces: sorted });
}

const SourcesSchema = z.object({
  schema: z.literal(SOURCES_SCHEMA),
  pieces: z.record(z.string(), z.object({ source: z.string(), cannot: z.literal(true).optional() })),
});

/** The entries of a sources file; empty for another schema or a file that does not parse. */
export function decodeSources(text: string): Record<string, PieceSource> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {};
  }
  const r = SourcesSchema.safeParse(raw);
  if (!r.success) return {};
  return Object.fromEntries(
    Object.entries(r.data.pieces).map(([id, s]) => [
      id,
      s.cannot === true ? { source: s.source, cannot: true as const } : { source: s.source },
    ]),
  );
}

/** What an update is told besides the pieces it reads. */
export interface FactsOptions {
  /** Each read piece's source key: recorded in sources.json, measured or not. */
  sources?: ReadonlyMap<string, string>;
  /** The whole catalog now: facts, probes and sources of other pieces, and kits of other families, are dropped. */
  keep?: { ids: ReadonlySet<string>; families: ReadonlySet<string> };
}

/** What one update measured: pieces measured now, and pieces whose facts were already there for their mesh. */
export interface FactsUpdate {
  measured: number;
  kept: number;
  /** Families whose kits were measured now (the whole-catalog pass only). */
  kits?: number;
  /** Of the pieces tried, by source key (FactsOptions `sources`): those that have facts for the mesh they have now. */
  known: string[];
  /** And those whose mesh, as it is now, cannot be measured. The rest could not be tried: a later pass must. */
  cannot: string[];
}

/** Progress is reported after this many pieces, and the files are written after this many measured (and at the end). */
export const FACTS_STRIDE = { progress: 20, write: 250 } as const;

/** The store's files, read (each empty when absent or unreadable). */
async function readStore(dir: string): Promise<{
  facts: Record<string, PieceFactsEntry>;
  probes: Map<string, { key: string; probe: ShapeProbe }>;
  kits: Record<string, KitFactsEntry>;
  sources: Record<string, PieceSource>;
}> {
  const text = (f: string): Promise<string> => fsp.readFile(path.join(dir, f), "utf8").catch(() => "");
  return {
    facts: decodeFactsFile(await text(FACTS_FILE)),
    probes: await fsp.readFile(path.join(dir, PROBES_FILE)).then(
      (b) => decodeProbes(new Uint8Array(b)),
      () => new Map<string, { key: string; probe: ShapeProbe }>(),
    ),
    kits: decodeKitsFile(await text(KITS_FILE)),
    sources: decodeSources(await text(SOURCES_FILE)),
  };
}

type Store = Awaited<ReturnType<typeof readStore>>;

/** The tables without what is not in the catalog any more (`keep`); all of them when no `keep` is given. */
function pruned(s: Store, keep: FactsOptions["keep"]): Store {
  if (!keep) return s;
  const only = <T>(r: Record<string, T>, has: ReadonlySet<string>): Record<string, T> =>
    Object.fromEntries(Object.entries(r).filter(([k]) => has.has(k)));
  return {
    facts: only(s.facts, keep.ids),
    probes: new Map([...s.probes].filter(([id]) => keep.ids.has(id))),
    kits: only(s.kits, keep.families),
    sources: only(s.sources, keep.ids),
  };
}

/** Writes the store's tables (`kits` too when asked), each whole and renamed into place. */
async function writeStore(dir: string, s: Store, withKits: boolean): Promise<void> {
  await fsp.mkdir(dir, { recursive: true });
  await writeWhole(path.join(dir, FACTS_FILE), encodeFactsFile(s.facts));
  await writeWhole(path.join(dir, PROBES_FILE), encodeProbes(s.probes));
  if (withKits) await writeWhole(path.join(dir, KITS_FILE), encodeKitsFile(s.kits));
  await writeWhole(path.join(dir, SOURCES_FILE), encodeSources(s.sources));
}

/** Records a piece's source (measured, or `cannot`); true when that changed the table. */
function recordSource(
  sources: Record<string, PieceSource>,
  id: string,
  source: string | undefined,
  cannot: boolean,
): boolean {
  if (source === undefined) return false;
  const was = sources[id];
  if (was?.source === source && (was.cannot === true) === cannot) return false;
  sources[id] = cannot ? { source, cannot: true } : { source };
  return true;
}

/** Was the piece's file not to be opened this time? Then nothing is learnt of it, and nothing recorded. */
const untried = (m: MeshLookup | undefined): boolean => m?.kind === "box" && m.passing === true;

/** What is known of the tried pieces now: a record made from the source key a piece has now says it (recordSource). */
function outcome(
  tried: Iterable<string>,
  sources: Readonly<Record<string, PieceSource>>,
  now: FactsOptions["sources"],
): Pick<FactsUpdate, "known" | "cannot"> {
  const known: string[] = [];
  const cannot: string[] = [];
  for (const uuid of tried) {
    const id = uuid.toLowerCase();
    const s = sources[id];
    if (s !== undefined && s.source === (now?.get(uuid) ?? now?.get(id)))
      (s.cannot === true ? cannot : known).push(id);
  }
  return { known, cannot };
}

/**
 * Measures every piece of `got` whose facts are missing or stale (their key: mesh identity, collider and recipe), each
 * once, telling `onProgress` as it goes and writing the files every FACTS_STRIDE.write pieces measured and at the end,
 * so a long pass that is stopped keeps what it measured.
 */
export async function updatePieceFacts(
  dir: string,
  got: ReadonlyMap<string, MeshLookup>,
  onProgress: (done: number, total: number) => void = () => undefined,
  o: FactsOptions = {},
): Promise<FactsUpdate> {
  const store = await readStore(dir);
  const { facts, probes, sources } = store;
  let measured = 0;
  let kept = 0;
  let unwritten = 0;
  const write = async (): Promise<void> => {
    if (unwritten === 0) return;
    unwritten = 0;
    await writeStore(dir, pruned(store, o.keep), false);
  };
  let done = 0;
  for (const [uuid, m] of got) {
    if (++done % FACTS_STRIDE.progress === 0) onProgress(done, got.size);
    const id = uuid.toLowerCase();
    const source = o.sources?.get(uuid) ?? o.sources?.get(id);
    if (m.kind !== "mesh" || !m.geom) {
      if (!untried(m) && recordSource(sources, id, source, true)) unwritten++;
      continue;
    }
    const key = factsKey(meshIdentity(m.mesh), m.geom);
    if (facts[id]?.key === key && probes.get(id)?.key === key) {
      kept++;
      if (recordSource(sources, id, source, false)) unwritten++;
      continue;
    }
    const reading = measurePiece(m.mesh, m.geom);
    if (recordSource(sources, id, source, !reading)) unwritten++;
    if (!reading) continue;
    facts[id] = { key, mesh: reading.mesh, shape: reading.shape };
    probes.set(id, { key, probe: reading.probe });
    measured++;
    if (++unwritten >= FACTS_STRIDE.write) await write();
  }
  await write();
  return { measured, kept, ...outcome(got.keys(), sources, o.sources) };
}

/**
 * The whole-catalog pass over `families` (name to its pieces' asset ids), family by family: a family whose members
 * and readings are unchanged (its membersKey) is kept as it is; any other has each of its pieces measured once (the
 * reading kept in facts.json and shapes.bin, its samples used for the family's kits), its kits measured (scene3d
 * kitFacts), and its samples released before the next family; the files are written once at the end (when anything
 * was measured). `onProgress` hears after each family.
 */
export async function updateCatalogFacts(
  dir: string,
  families: Readonly<Record<string, readonly string[]>>,
  got: ReadonlyMap<string, MeshLookup>,
  onProgress: (done: number, total: number) => void = () => undefined,
  o: FactsOptions = {},
): Promise<FactsUpdate> {
  const store = await readStore(dir);
  const { facts, probes, kits, sources } = store;
  let measured = 0;
  let kept = 0;
  let kitsMeasured = 0;
  let sourcesChanged = 0;
  let done = 0;
  const names = Object.keys(families).sort();
  for (const name of names) {
    // a member with no mesh is tried and cannot be measured from this source (unless its file could not be opened)
    for (const uuid of families[name] ?? []) {
      const m = got.get(uuid);
      if (
        (m?.kind !== "mesh" || !m.geom) &&
        !untried(m) &&
        recordSource(sources, uuid.toLowerCase(), o.sources?.get(uuid), true)
      )
        sourcesChanged++;
    }
    const members = (families[name] ?? []).flatMap((uuid) => {
      const m = got.get(uuid);
      return m?.kind === "mesh" && m.geom
        ? [
            {
              id: uuid.toLowerCase(),
              mesh: m.mesh,
              geom: m.geom,
              key: factsKey(meshIdentity(m.mesh), m.geom),
            },
          ]
        : [];
    });
    // a table is keyed by the members it was measured over (those with a reading, as `render facts` keys it)
    const current = members.filter(({ id, key }) => facts[id]?.key === key);
    const surfaceless = (id: string): boolean => {
      const s = sources[id];
      return s?.cannot === true && s.source === o.sources?.get(id);
    };
    if (
      kits[name]?.members === membersKey(current.map(({ id, key }) => ({ id, key }))) &&
      members.every(({ id, key }) => facts[id]?.key === key || surfaceless(id))
    ) {
      kept += members.length;
      for (const { id } of current)
        if (recordSource(sources, id, o.sources?.get(id), false)) sourcesChanged++;
      onProgress(++done, names.length);
      continue;
    }
    const pieces: KitPiece[] = [];
    for (const { id, mesh, geom, key } of members) {
      const reading = measurePiece(mesh, geom);
      // a mesh with no surface: tried, cannot (until its source changes)
      if (recordSource(sources, id, o.sources?.get(id), !reading)) sourcesChanged++;
      if (!reading) continue;
      facts[id] = { key, mesh: reading.mesh, shape: reading.shape };
      probes.set(id, { key, probe: reading.probe });
      pieces.push({ id, geom, shape: reading.shape, samples: reading.samples });
      measured++;
    }
    kits[name] = {
      members: membersKey(pieces.map(({ id }) => ({ id, key: facts[id]?.key ?? "" }))),
      kits: kitFacts(pieces),
    };
    kitsMeasured++;
    onProgress(++done, names.length);
  }
  // once per call, not per family: a caller keeps each call small (MeshService.measureFamilies, MEASURE_UNIT pieces)
  if (kitsMeasured > 0 || sourcesChanged > 0) await writeStore(dir, pruned(store, o.keep), true);
  return {
    measured,
    kept,
    kits: kitsMeasured,
    ...outcome(Object.values(families).flat(), sources, o.sources),
  };
}

/**
 * Which pieces of the catalog the facts pass must read and measure, and which families' kit tables are out of date,
 * from the store and the install's index alone (no bundle is opened). A piece is unmeasured when it has no facts, its
 * facts were taken on another collider or recipe (factsKey of its recorded mesh and the install's collider), or its
 * source key (parts, bundles' size and modified time) is not the one it was last tried from: a game update that
 * touched its bundle. A piece tried and found unmeasurable is left alone while its source is the same. A family is out
 * of date when it has no kit table, a member is unmeasured, or its members (or their readings) differ from the ones
 * its table was measured over. `sources`: each piece's current source key (pieces the index cannot read are absent and
 * never asked for).
 */
export async function staleFacts(
  dir: string,
  families: Readonly<Record<string, readonly string[]>>,
  sources: ReadonlyMap<string, string>,
  geomOf: (uuid: string) => Parameters<typeof factsKey>[1] | undefined,
): Promise<{ pieces: string[]; families: string[] }> {
  const { facts, kits, sources: tried } = await readStore(dir);
  const pieces: string[] = [];
  const stale: string[] = [];
  for (const name of Object.keys(families).sort()) {
    let out = !Object.hasOwn(kits, name);
    const members: Array<{ id: string; key: string }> = [];
    for (const uuid of families[name] ?? []) {
      const id = uuid.toLowerCase();
      const source = sources.get(uuid);
      const geom = geomOf(uuid);
      if (source === undefined || geom === undefined) continue;
      const t = tried[id];
      if (t?.cannot === true && t.source === source) continue;
      const f = facts[id];
      if (f && t?.source === source && factsKey(f.mesh, geom) === f.key) {
        members.push({ id, key: f.key });
        continue;
      }
      pieces.push(uuid);
      out = true;
    }
    if (!out && kits[name]?.members !== membersKey(members)) out = true;
    if (out) stale.push(name);
  }
  return { pieces: [...new Set(pieces)].sort(), families: stale };
}

/** A temp file writeWhole leaves when the process is killed mid-write: `<one of the store's files>.tmp-<pid>`. */
const STALE_TEMP = new RegExp(
  `^(${[FACTS_FILE, PROBES_FILE, KITS_FILE, SOURCES_FILE].map((f) => f.replace(/\./g, "\\.")).join("|")})\\.tmp-(\\d+)$`,
);

/**
 * Deletes the store's own temp files left in `dir` by an earlier process (killed mid-write); never one of this
 * process's (a write may be under way), never anything else. Returns how many it deleted.
 */
export async function cleanStaleTemp(dir: string, pid: number = process.pid): Promise<number> {
  const names = await fsp.readdir(dir).catch((): string[] => []);
  let n = 0;
  for (const name of names) {
    const m = STALE_TEMP.exec(name);
    if (!m || Number(m[2]) === pid) continue;
    await fsp.rm(path.join(dir, name), { force: true }).then(
      () => n++,
      () => undefined,
    );
  }
  return n;
}

async function writeWhole(file: string, data: string | Uint8Array): Promise<void> {
  const tmp = `${file}.tmp-${String(process.pid)}`;
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, file);
}
