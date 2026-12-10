import * as fsp from "node:fs/promises";
import * as path from "node:path";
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

/** What one update measured: pieces measured now, and pieces whose facts were already there for their mesh. */
export interface FactsUpdate {
  measured: number;
  kept: number;
  /** Families whose kits were measured now (the whole-catalog pass only). */
  kits?: number;
}

/** Progress is reported after this many pieces, and the files are written after this many measured (and at the end). */
export const FACTS_STRIDE = { progress: 20, write: 250 } as const;

/**
 * Measures every piece of `got` whose facts are missing or stale (their key: mesh identity, collider and recipe), each
 * once, telling `onProgress` as it goes and writing the files every FACTS_STRIDE.write pieces measured and at the end,
 * so a long pass that is stopped keeps what it measured.
 */
export async function updatePieceFacts(
  dir: string,
  got: ReadonlyMap<string, MeshLookup>,
  onProgress: (done: number, total: number) => void = () => undefined,
): Promise<FactsUpdate> {
  const facts: Record<string, PieceFactsEntry> = await fsp
    .readFile(path.join(dir, FACTS_FILE), "utf8")
    .then(decodeFactsFile, () => ({}));
  const probes: Map<string, { key: string; probe: ShapeProbe }> = await fsp
    .readFile(path.join(dir, PROBES_FILE))
    .then(
      (b) => decodeProbes(new Uint8Array(b)),
      () => new Map(),
    );
  let measured = 0;
  let kept = 0;
  let unwritten = 0;
  const write = async (): Promise<void> => {
    if (unwritten === 0) return;
    unwritten = 0;
    await fsp.mkdir(dir, { recursive: true });
    await writeWhole(path.join(dir, FACTS_FILE), encodeFactsFile(facts));
    await writeWhole(path.join(dir, PROBES_FILE), encodeProbes(probes));
  };
  let done = 0;
  for (const [uuid, m] of got) {
    if (++done % FACTS_STRIDE.progress === 0) onProgress(done, got.size);
    if (m.kind !== "mesh" || !m.geom) continue;
    const id = uuid.toLowerCase();
    const key = factsKey(meshIdentity(m.mesh), m.geom);
    if (facts[id]?.key === key && probes.get(id)?.key === key) {
      kept++;
      continue;
    }
    const reading = measurePiece(m.mesh, m.geom);
    if (!reading) continue;
    facts[id] = { key, mesh: reading.mesh, shape: reading.shape };
    probes.set(id, { key, probe: reading.probe });
    measured++;
    if (++unwritten >= FACTS_STRIDE.write) await write();
  }
  await write();
  return { measured, kept };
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
): Promise<FactsUpdate> {
  const facts: Record<string, PieceFactsEntry> = await fsp
    .readFile(path.join(dir, FACTS_FILE), "utf8")
    .then(decodeFactsFile, () => ({}));
  const probes: Map<string, { key: string; probe: ShapeProbe }> = await fsp
    .readFile(path.join(dir, PROBES_FILE))
    .then(
      (b) => decodeProbes(new Uint8Array(b)),
      () => new Map(),
    );
  const kits: Record<string, KitFactsEntry> = await fsp
    .readFile(path.join(dir, KITS_FILE), "utf8")
    .then(decodeKitsFile, () => ({}));
  let measured = 0;
  let kept = 0;
  let kitsMeasured = 0;
  let done = 0;
  const names = Object.keys(families).sort();
  for (const name of names) {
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
    const key = membersKey(members.map(({ id, key }) => ({ id, key })));
    if (kits[name]?.members === key && members.every(({ id, key }) => facts[id]?.key === key)) {
      kept += members.length;
      onProgress(++done, names.length);
      continue;
    }
    const pieces: KitPiece[] = [];
    for (const { id, mesh, geom, key } of members) {
      const reading = measurePiece(mesh, geom);
      if (!reading) continue;
      facts[id] = { key, mesh: reading.mesh, shape: reading.shape };
      probes.set(id, { key, probe: reading.probe });
      pieces.push({ id, geom, shape: reading.shape, samples: reading.samples });
      measured++;
    }
    kits[name] = { members: key, kits: kitFacts(pieces) };
    kitsMeasured++;
    onProgress(++done, names.length);
  }
  // once per call, not per family: a caller keeps each call small (MeshService.measureFamilies, MEASURE_UNIT pieces)
  if (kitsMeasured > 0) {
    await fsp.mkdir(dir, { recursive: true });
    await writeWhole(path.join(dir, FACTS_FILE), encodeFactsFile(facts));
    await writeWhole(path.join(dir, PROBES_FILE), encodeProbes(probes));
    await writeWhole(path.join(dir, KITS_FILE), encodeKitsFile(kits));
  }
  return { measured, kept, kits: kitsMeasured };
}

/** A temp file writeWhole leaves when the process is killed mid-write: `<one of the store's files>.tmp-<pid>`. */
const STALE_TEMP = new RegExp(
  `^(${[FACTS_FILE, PROBES_FILE, KITS_FILE].map((f) => f.replace(/\./g, "\\.")).join("|")})\\.tmp-(\\d+)$`,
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
