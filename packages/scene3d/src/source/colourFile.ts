/**
 * The colour side file (`<uuid>.colour`, beside the piece's `.mesh`): the piece's true colours (unity/surface.ts) for
 * the colour view. A side file, not a new mesh-file version: the by-kind view, the app and every check never read it,
 * so adding colour costs them nothing (no cache invalidation, no re-read of the catalog), and a run that asks for colour
 * fills it in once per piece.
 *
 * Its key (`colourKey`) is derived from the mesh's source key (so a game update that re-reads the mesh re-reads its
 * colours), this layout's version and everything the colour reading depends on (unity/surface.ts `COLOUR_RECIPE`: the
 * mip, the properties read, the family rules): a change to any of them makes every old file a miss.
 *
 * Layout: magic "S3DC", format version, key, vertex count, the piece's colour (3 bytes), area and fallback area
 * (float32 each), then per vertex 3 bytes of colour, 3 of sub-mesh colour, 1 of opacity, 1 of the fallback flag.
 */
import { h64hex } from "@slabyrinth/core";
import type { MeshColours } from "../types/index";
import { COLOUR_RECIPE } from "../unity/surface";

const MAGIC = 0x43443353; // "S3DC" little-endian
/** Bumped when the layout below changes. */
export const COLOUR_FILE_VERSION = 2;
const KEY_BYTES = 32;
const HEADER = 4 + 4 + KEY_BYTES + 4 + 4 + 4 + 4;
const PER_VERTEX = 8;

/** The colour file's key for a mesh's source key: changes with the layout and with anything the reading depends on. */
export function colourKey(meshKey: string, recipe: unknown = COLOUR_RECIPE): string {
  return h64hex(JSON.stringify({ k: meshKey, v: COLOUR_FILE_VERSION, r: recipe }));
}

export function encodeColourFile(c: MeshColours, key: string): Uint8Array {
  if (key.length > KEY_BYTES) throw new Error("colour file: key too long");
  const n = Math.floor(c.vertex.length / 3);
  if (c.submesh.length !== n * 3 || c.alpha.length !== n || c.fallback.length !== n)
    throw new Error("colour file: per-vertex arrays differ in length");
  const out = new Uint8Array(HEADER + n * PER_VERTEX);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, true);
  dv.setUint32(4, COLOUR_FILE_VERSION, true);
  for (let i = 0; i < key.length; i++) out[8 + i] = key.charCodeAt(i) & 0x7f;
  dv.setUint32(40, n, true);
  out[44] = c.rgb[0];
  out[45] = c.rgb[1];
  out[46] = c.rgb[2];
  dv.setFloat32(48, c.area, true);
  dv.setFloat32(52, c.fallbackArea, true);
  out.set(c.vertex.subarray(0, n * 3), HEADER);
  out.set(c.submesh.subarray(0, n * 3), HEADER + n * 3);
  out.set(c.alpha.subarray(0, n), HEADER + n * 6);
  out.set(c.fallback.subarray(0, n), HEADER + n * 7);
  return out;
}

/** The colours a side file holds for `key` and a mesh of `vertices` vertices, or null (another key, version, size). */
export function decodeColourFile(bytes: Uint8Array, key: string, vertices: number): MeshColours | null {
  if (bytes.length < HEADER) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== MAGIC || dv.getUint32(4, true) !== COLOUR_FILE_VERSION) return null;
  for (let i = 0; i < KEY_BYTES; i++)
    if ((bytes[8 + i] ?? 0) !== (i < key.length ? key.charCodeAt(i) & 0x7f : 0)) return null;
  const n = dv.getUint32(40, true);
  if (n !== vertices || bytes.length !== HEADER + n * PER_VERTEX) return null;
  const area = dv.getFloat32(48, true);
  const fallbackArea = dv.getFloat32(52, true);
  if (!Number.isFinite(area) || area < 0 || !Number.isFinite(fallbackArea) || fallbackArea < 0) return null;
  return {
    rgb: [bytes[44] ?? 0, bytes[45] ?? 0, bytes[46] ?? 0],
    area,
    fallbackArea,
    vertex: bytes.slice(HEADER, HEADER + n * 3),
    submesh: bytes.slice(HEADER + n * 3, HEADER + n * 6),
    alpha: bytes.slice(HEADER + n * 6, HEADER + n * 7),
    fallback: bytes.slice(HEADER + n * 7, HEADER + n * 8),
  };
}
