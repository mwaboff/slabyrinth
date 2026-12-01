/**
 * The colour side file (`<uuid>.colour`, beside the piece's `.mesh`): the piece's true colours (unity/surface.ts) for
 * the colour view. A side file, not a new mesh-file version: the by-kind view, the app and every check never read it,
 * so adding colour costs them nothing (no cache invalidation, no re-read of the catalog), and a run that asks for colour
 * fills it in once per piece.
 *
 * Layout: magic "S3DC", format version, the piece's source key (as the mesh file's, so a game update that re-reads the
 * mesh re-reads its colours), vertex count, the piece's colour (3 bytes) and area (float32), then 3 bytes per vertex of
 * the per-vertex colour and 3 of the per-sub-mesh colour. A file whose vertex count differs from the mesh's is a miss.
 */
import type { MeshColours } from "../types/index";

const MAGIC = 0x43443353; // "S3DC" little-endian
/** Bumped when the layout or the colour reading changes; older files are then read again. */
export const COLOUR_FILE_VERSION = 1;
const KEY_BYTES = 32;
const HEADER = 4 + 4 + KEY_BYTES + 4 + 4 + 4;

export function encodeColourFile(c: MeshColours, sourceKey: string): Uint8Array {
  if (sourceKey.length > KEY_BYTES) throw new Error("colour file: source key too long");
  const n = Math.floor(c.vertex.length / 3);
  if (c.submesh.length !== n * 3) throw new Error("colour file: per-vertex arrays differ in length");
  const out = new Uint8Array(HEADER + n * 6);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, true);
  dv.setUint32(4, COLOUR_FILE_VERSION, true);
  for (let i = 0; i < sourceKey.length; i++) out[8 + i] = sourceKey.charCodeAt(i) & 0x7f;
  dv.setUint32(40, n, true);
  out[44] = c.rgb[0];
  out[45] = c.rgb[1];
  out[46] = c.rgb[2];
  dv.setFloat32(48, c.area, true);
  out.set(c.vertex.subarray(0, n * 3), HEADER);
  out.set(c.submesh.subarray(0, n * 3), HEADER + n * 3);
  return out;
}

/** The colours a side file holds for `sourceKey` and a mesh of `vertices` vertices, or null (another key, version, size). */
export function decodeColourFile(bytes: Uint8Array, sourceKey: string, vertices: number): MeshColours | null {
  if (bytes.length < HEADER) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== MAGIC || dv.getUint32(4, true) !== COLOUR_FILE_VERSION) return null;
  for (let i = 0; i < KEY_BYTES; i++)
    if ((bytes[8 + i] ?? 0) !== (i < sourceKey.length ? sourceKey.charCodeAt(i) & 0x7f : 0)) return null;
  const n = dv.getUint32(40, true);
  if (n !== vertices || bytes.length !== HEADER + n * 6) return null;
  const area = dv.getFloat32(48, true);
  if (!Number.isFinite(area) || area < 0) return null;
  return {
    rgb: [bytes[44] ?? 0, bytes[45] ?? 0, bytes[46] ?? 0],
    area,
    vertex: bytes.slice(HEADER, HEADER + n * 3),
    submesh: bytes.slice(HEADER + n * 3, HEADER + n * 6),
  };
}
