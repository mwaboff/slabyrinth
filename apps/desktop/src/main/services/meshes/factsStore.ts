import * as fsp from "node:fs/promises";
import * as path from "node:path";
import {
  decodeFactsFile,
  decodeKitsFile,
  decodeProbes,
  encodeFactsFile,
  encodeKitsFile,
  encodeProbes,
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
}

/**
 * Measures every piece of `got` whose facts are missing or were read from another mesh, and writes the files when
 * anything changed.
 */
export async function updatePieceFacts(
  dir: string,
  got: ReadonlyMap<string, MeshLookup>,
): Promise<FactsUpdate> {
  const facts: Record<string, PieceFactsEntry> = await fsp
    .readFile(path.join(dir, FACTS_FILE), "utf8")
    .then(decodeFactsFile, () => ({}));
  const probes: Map<string, { mesh: string; probe: ShapeProbe }> = await fsp
    .readFile(path.join(dir, PROBES_FILE))
    .then(
      (b) => decodeProbes(new Uint8Array(b)),
      () => new Map(),
    );
  let measured = 0;
  let kept = 0;
  for (const [uuid, m] of got) {
    if (m.kind !== "mesh" || !m.geom) continue;
    const id = uuid.toLowerCase();
    const mesh = meshIdentity(m.mesh);
    if (facts[id]?.mesh === mesh && probes.get(id)?.mesh === mesh) {
      kept++;
      continue;
    }
    const reading = measurePiece(m.mesh, m.geom);
    if (!reading) continue;
    facts[id] = { mesh, shape: reading.shape };
    probes.set(id, { mesh, probe: reading.probe });
    measured++;
  }
  if (measured > 0) {
    await fsp.mkdir(dir, { recursive: true });
    await writeWhole(path.join(dir, FACTS_FILE), encodeFactsFile(facts));
    await writeWhole(path.join(dir, PROBES_FILE), encodeProbes(probes));
  }
  return { measured, kept };
}

/**
 * The kit table of each family in `families` (name to its pieces' asset ids) whose members' meshes `got` holds,
 * measured over all of them (scene3d kitFacts, the measured fit test), kept in kits.json while the family's members and
 * meshes are the ones it was measured over (a family read again unchanged is not measured again). Returns how many
 * families were measured now.
 */
export async function updateKitFacts(
  dir: string,
  families: Readonly<Record<string, readonly string[]>>,
  got: ReadonlyMap<string, MeshLookup>,
): Promise<number> {
  const kits: Record<string, KitFactsEntry> = await fsp
    .readFile(path.join(dir, KITS_FILE), "utf8")
    .then(decodeKitsFile, () => ({}));
  let measured = 0;
  for (const [name, ids] of Object.entries(families)) {
    const members: KitPiece[] = [];
    const keys: Array<{ id: string; mesh: string }> = [];
    for (const uuid of ids) {
      const m = got.get(uuid);
      if (m?.kind !== "mesh" || !m.geom) continue;
      keys.push({ id: uuid.toLowerCase(), mesh: meshIdentity(m.mesh) });
    }
    const key = membersKey(keys);
    if (kits[name]?.members === key) continue;
    for (const uuid of ids) {
      const m = got.get(uuid);
      if (m?.kind !== "mesh" || !m.geom) continue;
      const reading = measurePiece(m.mesh, m.geom);
      if (reading)
        members.push({
          id: uuid.toLowerCase(),
          geom: m.geom,
          shape: reading.shape,
          samples: reading.samples,
        });
    }
    kits[name] = { members: key, facts: kitFacts(members) };
    measured++;
  }
  if (measured > 0) {
    await fsp.mkdir(dir, { recursive: true });
    await writeWhole(path.join(dir, KITS_FILE), encodeKitsFile(kits));
  }
  return measured;
}

async function writeWhole(file: string, data: string | Uint8Array): Promise<void> {
  const tmp = `${file}.tmp-${String(process.pid)}`;
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, file);
}
