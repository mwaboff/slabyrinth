/**
 * Lighter copies of a piece's shape, for pieces far away. The corners in one cell of a grid become one, and the
 * triangles that collapse or repeat are dropped, so no corner moves by more than a cell, which the planner keeps at
 * about a pixel (plan.ts). The one corner takes, along each axis, the place of the cell's corner farthest from the
 * shape's middle: a tile keeps its outline and still meets its neighbours, and a cobbled floor stays level, its
 * grooves filled, where any one of the corners would leave it crumpled. Its colour is the mean of theirs.
 */
import type { MeshGeometry } from "../sceneSource";

/** The grid cells of the lighter copies, in tiles, finest first. */
export const LOD_CELLS = [1 / 8, 1 / 4, 1 / 2, 1] as const;
/** The level of the lightest copy (0 is the shape itself). */
export const LIGHTEST = LOD_CELLS.length;
/** A copy with more than this share of the triangles it would replace saves too little to be worth its memory. */
const WORTH = 0.8;
/** A copy keeps at least this share of the shape's surface: thin pieces (a railing, a mushroom) fold up and vanish. */
const KEEPS = 0.45;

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
  const mid = [middle(p, 0), middle(p, 1), middle(p, 2)] as const;
  // cells are counted from the middle outwards: a shape thinner than a cell keeps its two sides apart
  const at = (v: number, axis: 0 | 1 | 2): number => Math.floor((v - mid[axis]) / cell) + RADIX / 2;
  const cells = new Map<number, number>();
  const to = new Uint32Array(n);
  const place: number[] = [];
  /** Per cell: red, green, blue and opacity summed over the corners whose colour is known, and how many those are. */
  const tint: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = p[i * 3] ?? 0;
    const y = p[i * 3 + 1] ?? 0;
    const z = p[i * 3 + 2] ?? 0;
    const key = keyOf(at(x, 0), at(y, 1), at(z, 2));
    let c = cells.get(key);
    if (c === undefined) {
      c = cells.size;
      cells.set(key, c);
      place.push(x, y, z);
      tint.push(0, 0, 0, 0, 0);
    } else
      for (let k = 0; k < 3; k++) {
        const v = p[i * 3 + k] ?? 0;
        const m = mid[k] ?? 0;
        if (Math.abs(v - m) > Math.abs((place[c * 3 + k] ?? 0) - m)) place[c * 3 + k] = v;
      }
    to[i] = c;
    // (opacity 0 says that a corner's colour is not known: it is drawn in the colour of its kind)
    if (colour && (colour[i * 4 + 3] ?? 0) > 0) {
      for (let k = 0; k < 4; k++) tint[c * 5 + k] = (tint[c * 5 + k] ?? 0) + (colour[i * 4 + k] ?? 0);
      tint[c * 5 + 4] = (tint[c * 5 + 4] ?? 0) + 1;
    }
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
  const copy = { key: geom.key, positions: Float32Array.from(place), indices: Uint32Array.from(out) };
  if (!colour) return copy;
  const mean = new Uint8Array(cells.size * 4).map((_, i) => {
    const c = Math.floor(i / 4) * 5;
    return Math.round((tint[c + (i % 4)] ?? 0) / Math.max(1, tint[c + 4] ?? 0));
  });
  return { ...copy, colour: mean };
}

/** The area of a shape's triangles. */
function surface({ positions: p, indices }: MeshGeometry): number {
  let sum = 0;
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => (indices[t + i] ?? 0) * 3) as [number, number, number];
    const side = (to: number, k: number): number => (p[to + k] ?? 0) - (p[a + k] ?? 0);
    const x = side(b, 1) * side(c, 2) - side(b, 2) * side(c, 1);
    const y = side(b, 2) * side(c, 0) - side(b, 0) * side(c, 2);
    const z = side(b, 0) * side(c, 1) - side(b, 1) * side(c, 0);
    sum += Math.hypot(x, y, z) / 2;
  }
  return sum;
}

/**
 * A shape's levels: itself, then a copy per cell of LOD_CELLS, null where the level before is as good, and from the
 * first cell on that would take too much of the shape away.
 */
export function shapeLevels(geom: MeshGeometry): (MeshGeometry | null)[] {
  const out: (MeshGeometry | null)[] = [geom];
  const least = surface(geom) * KEEPS;
  let before = geom.indices.length;
  for (const cell of LOD_CELLS) {
    const copy = simplifyMesh(geom, cell);
    if (surface(copy) < least) break;
    const worth = copy.indices.length > 0 && copy.indices.length <= before * WORTH;
    out.push(worth ? copy : null);
    if (worth) before = copy.indices.length;
  }
  while (out.length <= LIGHTEST) out.push(null);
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
    for (let level = 0; level <= LIGHTEST; level++) {
      const at = level * this.meshes + mesh;
      const geom = levels[level];
      if (geom) {
        handle = at;
        tris = geom.indices.length / 3;
        upload(handle, geom);
      }
      this.handles[at] = handle;
      this.tris[at] = tris;
    }
  }

  /** Every handle a mesh may have been uploaded under. */
  handlesOf(mesh: number): number[] {
    return Array.from({ length: LIGHTEST + 1 }, (_, level) => level * this.meshes + mesh);
  }
}
