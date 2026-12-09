import * as fsp from "node:fs/promises";
import * as path from "node:path";
import {
  decodeFactsFile,
  decodeProbes,
  encodeFactsFile,
  encodeProbes,
  factsKey,
  measurePiece,
  meshIdentity,
  type MeshLookup,
  type PieceFactsEntry,
  type ShapeProbe,
} from "@slabyrinth/scene3d";

/**
 * The piece facts on disk (userData/pieces): what the facts pass (scene3d measurePiece) measured of each piece the mesh
 * reader has read, keyed by asset id and the identity of the mesh it was read from, with the format's version in the
 * file (scene3d source/factsFile.ts). facts.json holds the readings, shapes.bin the coarse shape probes. Only the mesh
 * worker writes them (one read at a time), each file whole and renamed into place; nothing reads them to build. They
 * are numbers read from the user's own install: kept on this machine, never sent anywhere and never bundled.
 */
export const FACTS_FILE = "facts.json";
export const PROBES_FILE = "shapes.bin";

/** What one update measured: pieces measured now, and pieces whose facts were already there for their mesh. */
export interface FactsUpdate {
  measured: number;
  kept: number;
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

async function writeWhole(file: string, data: string | Uint8Array): Promise<void> {
  const tmp = `${file}.tmp-${String(process.pid)}`;
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, file);
}
