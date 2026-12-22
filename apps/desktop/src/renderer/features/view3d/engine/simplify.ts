/**
 * Lighter copies of a piece's shape, for pieces far away. The corners in one cell of a grid become one of them, and
 * the triangles that collapse or repeat are dropped, so no corner moves by more than a cell, which the planner keeps
 * at about a pixel (plan.ts). The corner kept is the one farthest from the shape's middle, so a tile keeps its outline
 * and still meets its neighbours, and each keeps its own colour.
 */
import type { MeshGeometry } from "../sceneSource";

/** The grid cells of the lighter copies, in tiles, finest first. */
export const LOD_CELLS = [1 / 8, 1 / 4, 1 / 2, 1] as const;
/** The level of the lightest copy (0 is the shape itself). */
export const LIGHTEST = LOD_CELLS.length;
/** A copy with more than this share of the triangles it would replace saves too little to be worth its memory. */
const WORTH = 0.8;

/** Three whole numbers below RADIX as one key (2^51 at most: exact in a double). */
const RADIX = 2 ** 17;
const keyOf = (a: number, b: number, c: number): number => (a * RADIX + b) * RADIX + c;

function middle(p: Float32Array, axis: number): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = axis; i < p.length; i += 3) {
    const v = p[i] ?? 0;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return lo <= hi ? (lo + hi) / 2 : 0;
}

/** The copy of a shape at one cell size. */
export function simplifyMesh(geom: MeshGeometry, cell: number): MeshGeometry {
  const { positions: p, indices, colour } = geom;
  const n = Math.floor(p.length / 3);
  const mx = middle(p, 0);
  const my = middle(p, 1);
  const mz = middle(p, 2);
  // cells are counted from the middle outwards: a shape thinner than a cell keeps its two sides apart
  const at = (d: number): number => Math.floor(d / cell) + RADIX / 2;
  const cells = new Map<number, number>();
  const to = new Uint32Array(n);
  const kept: number[] = [];
  const reach: number[] = [];
  for (let i = 0; i < n; i++) {
    const dx = (p[i * 3] ?? 0) - mx;
    const dy = (p[i * 3 + 1] ?? 0) - my;
    const dz = (p[i * 3 + 2] ?? 0) - mz;
    const key = keyOf(at(dx), at(dy), at(dz));
    const far = Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
    let c = cells.get(key);
    if (c === undefined) {
      c = kept.length;
      cells.set(key, c);
      kept.push(i);
      reach.push(far);
    } else if (far > (reach[c] ?? 0)) {
      kept[c] = i;
      reach[c] = far;
    }
    to[i] = c;
  }
  const seen = new Set<number>();
  const out: number[] = [];
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = to[indices[t] ?? 0] ?? 0;
    const b = to[indices[t + 1] ?? 0] ?? 0;
    const c = to[indices[t + 2] ?? 0] ?? 0;
    if (a === b || b === c || a === c) continue;
    const lo = Math.min(a, b, c);
    const hi = Math.max(a, b, c);
    const key = keyOf(lo, a + b + c - lo - hi, hi);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a, b, c);
  }
  const positions = new Float32Array(kept.length * 3);
  const colours = colour ? new Uint8Array(kept.length * 4) : null;
  kept.forEach((i, c) => {
    positions.set(p.subarray(i * 3, i * 3 + 3), c * 3);
    if (colours && colour) colours.set(colour.subarray(i * 4, i * 4 + 4), c * 4);
  });
  const copy = { key: geom.key, positions, indices: Uint32Array.from(out) };
  return colours ? { ...copy, colour: colours } : copy;
}

/** A shape's levels: itself, then a copy per cell of LOD_CELLS, null where the level before is as good. */
export function shapeLevels(geom: MeshGeometry): (MeshGeometry | null)[] {
  const out: (MeshGeometry | null)[] = [geom];
  let before = geom.indices.length;
  for (const cell of LOD_CELLS) {
    const copy = simplifyMesh(geom, cell);
    const worth = copy.indices.length > 0 && copy.indices.length <= before * WORTH;
    out.push(worth ? copy : null);
    if (worth) before = copy.indices.length;
  }
  return out;
}

/**
 * The shapes on the GPU, by level and mesh: the handle to draw and its triangles. A level without a copy of its own
 * draws the one before it.
 */
export class ShapeTable {
  private readonly handles: Int32Array;
  private readonly tris: Uint32Array;

  constructor(readonly meshes: number) {
    this.handles = new Int32Array(meshes * (LIGHTEST + 1));
    this.tris = new Uint32Array(meshes * (LIGHTEST + 1));
  }

  handle(level: number, mesh: number): number {
    return this.handles[level * this.meshes + mesh] ?? 0;
  }

  triangles(level: number, mesh: number): number {
    return this.tris[level * this.meshes + mesh] ?? 0;
  }

  /** Takes a mesh's levels in; `upload` is given each copy with the handle it is drawn by. */
  set(
    mesh: number,
    levels: readonly (MeshGeometry | null)[],
    upload: (handle: number, geom: MeshGeometry) => void,
  ): void {
    let handle = mesh;
    let tris = 0;
    levels.forEach((geom, level) => {
      const at = level * this.meshes + mesh;
      if (geom) {
        handle = at;
        tris = geom.indices.length / 3;
        upload(handle, geom);
      }
      this.handles[at] = handle;
      this.tris[at] = tris;
    });
  }

  /** Every handle a mesh may have been uploaded under. */
  handlesOf(mesh: number): number[] {
    return Array.from({ length: LIGHTEST + 1 }, (_, level) => level * this.meshes + mesh);
  }
}
