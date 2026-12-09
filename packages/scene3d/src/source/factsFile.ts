/**
 * The piece facts cache's formats: what the facts pass measured of each piece (geom/pieceShape.ts), keyed by asset id
 * and the identity of the mesh it was read from, with a format version. A host keeps them on its own machine only (the
 * app: userData/pieces/; the developer CLI: .cache/pieces/), never in the repository and never bundled: they are
 * numbers read from the user's own install.
 *
 *   facts.json  { schema, version, pieces: { <uuid>: { mesh, shape } } }: an entry stands while its piece's mesh has
 *               that identity; a file of another version is read as empty (everything is measured again);
 *   shapes.bin  the coarse shape probes (geom/pieceShape.ts ShapeProbe), one record per piece: magic, version, count,
 *               then per piece its uuid (36 bytes), mesh identity (8 bytes) and six PROBE_CELLS² depth maps.
 * The surface samples are not stored: at the 0.02 spacing the joint measures need they average about 44,000 points a
 * piece (about 0.5 MB packed, 1.7 GB for the whole catalog), while the mesh cache already holds the exact surface they
 * are taken from (12 KB a piece) and taking them again costs about 2.4 ms a piece.
 */
import { strFromU8, strToU8 } from "fflate";
import { meshIdentity } from "../geom/restSurface";
import {
  PROBE_CELLS,
  PROBE_VIEWS,
  readPieceShape,
  readShapeProbe,
  type PieceShape,
  type ShapeProbe,
} from "../geom/pieceShape";
import { SAMPLE_SPACING, surfaceSamples, type SurfaceSamples } from "../geom/samples";
import type { MeshData, PieceGeom } from "../types/index";

/** Bumped when what the facts pass measures changes: every cached fact is then measured again. */
export const PIECE_FACTS_VERSION = 1;
export const PIECE_FACTS_SCHEMA = "slabyrinth/piece-facts@1";

/** One piece's cached facts: the mesh identity they were read from, and the reading. */
export interface PieceFactsEntry {
  readonly mesh: string;
  readonly shape: PieceShape;
}

export interface PieceFactsFile {
  readonly schema: typeof PIECE_FACTS_SCHEMA;
  readonly version: number;
  readonly pieces: Readonly<Record<string, PieceFactsEntry>>;
}

/** Everything the facts pass reads of one piece's mesh (its samples taken once). */
export interface MeasuredPiece {
  readonly mesh: string;
  readonly shape: PieceShape;
  readonly probe: ShapeProbe;
  /** The samples the reading was taken from (kept by the caller only while it needs them: the kit table). */
  readonly samples: SurfaceSamples;
}

/** The facts of a mesh with its collider, or null when it has no surface. */
export function measurePiece(mesh: MeshData, geom: PieceGeom): MeasuredPiece | null {
  const samples = surfaceSamples(mesh, SAMPLE_SPACING);
  const shape = readPieceShape(mesh, geom, samples);
  if (!shape) return null;
  return { mesh: meshIdentity(mesh), shape, probe: readShapeProbe(mesh, geom, samples), samples };
}

export function encodeFactsFile(pieces: Readonly<Record<string, PieceFactsEntry>>): string {
  const sorted = Object.fromEntries(Object.entries(pieces).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const file: PieceFactsFile = { schema: PIECE_FACTS_SCHEMA, version: PIECE_FACTS_VERSION, pieces: sorted };
  return JSON.stringify(file);
}

/** The entries of a facts file; empty for a file of another version or one that does not parse. */
export function decodeFactsFile(text: string): Record<string, PieceFactsEntry> {
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== "object" || raw === null) return {};
    const f = raw as { schema?: unknown; version?: unknown; pieces?: unknown };
    if (f.schema !== PIECE_FACTS_SCHEMA || f.version !== PIECE_FACTS_VERSION) return {};
    if (typeof f.pieces !== "object" || f.pieces === null) return {};
    const out: Record<string, PieceFactsEntry> = {};
    for (const [id, e] of Object.entries(f.pieces as Record<string, unknown>)) {
      if (!/^[0-9a-f-]{36}$/.test(id) || typeof e !== "object" || e === null) continue;
      const entry = e as Partial<PieceFactsEntry>;
      const shape: unknown = entry.shape;
      if (typeof entry.mesh === "string" && typeof shape === "object" && shape !== null)
        out[id] = { mesh: entry.mesh, shape: shape as PieceShape };
    }
    return out;
  } catch {
    return {};
  }
}

const PROBE_MAGIC = 0x50463353; // "S3FP" little-endian
const ID_BYTES = 36;
const MESH_BYTES = 8;
const PROBE_BYTES = PROBE_VIEWS.length * PROBE_CELLS * PROBE_CELLS;
const RECORD = ID_BYTES + MESH_BYTES + PROBE_BYTES;

/** The probes file: one record per piece, in uuid order. */
export function encodeProbes(probes: ReadonlyMap<string, { mesh: string; probe: ShapeProbe }>): Uint8Array {
  const ids = [...probes.keys()].filter((id) => id.length === ID_BYTES).sort();
  const out = new Uint8Array(12 + ids.length * RECORD);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, PROBE_MAGIC, true);
  dv.setUint32(4, PIECE_FACTS_VERSION, true);
  dv.setUint32(8, ids.length, true);
  let at = 12;
  for (const id of ids) {
    const p = probes.get(id);
    if (!p) continue;
    out.set(strToU8(id), at);
    out.set(strToU8(p.mesh.padEnd(MESH_BYTES, "0").slice(0, MESH_BYTES)), at + ID_BYTES);
    let k = at + ID_BYTES + MESH_BYTES;
    for (const v of PROBE_VIEWS) {
      out.set(p.probe[v], k);
      k += PROBE_CELLS * PROBE_CELLS;
    }
    at += RECORD;
  }
  return out;
}

/** The probes of a probes file; empty for another version or a malformed file. */
export function decodeProbes(bytes: Uint8Array): Map<string, { mesh: string; probe: ShapeProbe }> {
  const out = new Map<string, { mesh: string; probe: ShapeProbe }>();
  if (bytes.length < 12) return out;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== PROBE_MAGIC || dv.getUint32(4, true) !== PIECE_FACTS_VERSION) return out;
  const n = dv.getUint32(8, true);
  if (bytes.length !== 12 + n * RECORD) return out;
  for (let r = 0; r < n; r++) {
    const at = 12 + r * RECORD;
    const id = strFromU8(bytes.subarray(at, at + ID_BYTES));
    const mesh = strFromU8(bytes.subarray(at + ID_BYTES, at + ID_BYTES + MESH_BYTES));
    let k = at + ID_BYTES + MESH_BYTES;
    const maps: Partial<Record<(typeof PROBE_VIEWS)[number], Uint8Array>> = {};
    for (const v of PROBE_VIEWS) {
      maps[v] = bytes.slice(k, k + PROBE_CELLS * PROBE_CELLS);
      k += PROBE_CELLS * PROBE_CELLS;
    }
    out.set(id, { mesh, probe: maps as ShapeProbe });
  }
  return out;
}
