/**
 * Synthetic scenes for the joint checks' tests: pieces of known meshes placed by an origin and a turn (boxes from the
 * turned vertices), plan facts with nothing planned but what a test names, and a few mesh makers (a box, a prism over
 * eight corners, round rods). Original shapes only; no game meshes, no install.
 */
import { turnBasis, type PlacementRole } from "@slabyrinth/core";
import {
  cuboid,
  type Box3,
  type ColourClass,
  type MeshData,
  type PieceRole,
  type PlanFacts,
  type PlanPassage,
  type Scene,
  type SceneInstance,
} from "../src/index";

export interface Piece {
  name: string;
  mesh: MeshData;
  /** Where the mesh's own origin goes, and its turn (degrees clockwise from above). */
  at: [number, number, number];
  rot?: number;
  role?: PlacementRole | null;
  cls?: ColourClass;
  element?: string;
  /** What the build says the piece is (its role and group), for the checks driven by roles. */
  says?: PieceRole;
}

/** A scene of pieces, each its own mesh placed by `at` and `rot` (boxes from the turned vertices). */
export function sceneOf(pieces: readonly Piece[]): Scene {
  const meshes = new Map<string, MeshData>();
  const instances: SceneInstance[] = pieces.map((p, i) => {
    const key = `m${String(i)}`;
    meshes.set(key, p.mesh);
    const { c, s } = turnBasis(p.rot ?? 0);
    const box: Box3 = {
      min: { x: Infinity, y: Infinity, z: Infinity },
      max: { x: -Infinity, y: -Infinity, z: -Infinity },
    };
    const P = p.mesh.positions;
    for (let k = 0; k + 2 < P.length; k += 3) {
      const x = P[k] ?? 0;
      const z = P[k + 2] ?? 0;
      const w = { x: x * c + z * s + p.at[0], y: (P[k + 1] ?? 0) + p.at[1], z: -x * s + z * c + p.at[2] };
      box.min.x = Math.min(box.min.x, w.x);
      box.min.y = Math.min(box.min.y, w.y);
      box.min.z = Math.min(box.min.z, w.z);
      box.max.x = Math.max(box.max.x, w.x);
      box.max.y = Math.max(box.max.y, w.y);
      box.max.z = Math.max(box.max.z, w.z);
    }
    return {
      uuid: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      name: p.name,
      meshKey: key,
      rotDeg: p.rot ?? 0,
      at: { x: p.at[0], y: p.at[1], z: p.at[2] },
      aabb: box,
      colourClass: p.cls ?? "prop",
      colour: [128, 128, 128],
      levelId: "L0",
      levelIndex: 0,
      layer: "site",
      role: p.role === undefined ? "feature" : p.role,
      elementId: p.element ?? `e${String(i)}`,
      cell: [Math.floor(p.at[0]), Math.floor(p.at[2])],
      stand: "mesh",
    };
  });
  const bounds: Box3 = {
    min: { x: Infinity, y: Infinity, z: Infinity },
    max: { x: -Infinity, y: -Infinity, z: -Infinity },
  };
  for (const i of instances)
    for (const a of ["x", "y", "z"] as const) {
      bounds.min[a] = Math.min(bounds.min[a], i.aabb.min[a]);
      bounds.max[a] = Math.max(bounds.max[a], i.aabb.max[a]);
    }
  return {
    origin: "build",
    instances,
    meshes,
    levels: [{ id: "L0", name: "Ground", index: 0, bounds }],
    bounds,
    fallbacks: [],
    meshSource: "test",
  };
}

/** The roles the pieces say, as the checks read them (by scene index). */
export const saysOf =
  (pieces: readonly Piece[]) =>
  (i: number): PieceRole | null =>
    pieces[i]?.says ?? null;

/** Plan facts with nothing planned but the object bodies, passages and assembly placements a test names. */
export function planOf(
  bodies: readonly string[] = [],
  passages: PlanPassage[] = [],
  heldAnyWay: readonly string[] = [],
): PlanFacts {
  return {
    cells: [],
    passages,
    boundaries: [],
    objects: [],
    mounted: new Set(),
    organic: new Set(),
    features: new Set(),
    sunkByPlan: new Set(),
    spans: new Set(),
    bodies: new Set(bodies),
    heldAnyWay: new Set(heldAnyWay),
    levelBase: [0],
    waterPlane: [-Infinity],
    cellAt: () => null,
  };
}

export const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): MeshData =>
  cuboid({ x: x0, y: y0, z: z0 }, { x: x1, y: y1, z: z1 });

/** A prism over 8 corners (bit 1: +u, 2: +v, 4: +w), as a cuboid's triangles. */
export function prism(corner: (u: 0 | 1, v: 0 | 1, w: 0 | 1) => [number, number, number]): MeshData {
  const m = cuboid({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 });
  const positions = new Float32Array(24);
  for (let i = 0; i < 8; i++) {
    const p = corner((i & 1) as 0 | 1, ((i >> 1) & 1) as 0 | 1, ((i >> 2) & 1) as 0 | 1);
    positions.set(p, i * 3);
  }
  return { positions, indices: m.indices };
}

/** A rod: a cylinder of radius r from `a` to `b` (its own frame), `n` sides, capped. */
export function rod(
  r: number,
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  n = 12,
): MeshData {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
  const l = Math.hypot(u[0], u[1], u[2]) || 1;
  const w = [u[0] / l, u[1] / l, u[2] / l] as const;
  // two unit vectors across the axis
  const t: readonly [number, number, number] = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const p1 = [w[1] * t[2] - w[2] * t[1], w[2] * t[0] - w[0] * t[2], w[0] * t[1] - w[1] * t[0]] as const;
  const pl = Math.hypot(p1[0], p1[1], p1[2]);
  const e1 = [p1[0] / pl, p1[1] / pl, p1[2] / pl] as const;
  const e2 = [w[1] * e1[2] - w[2] * e1[1], w[2] * e1[0] - w[0] * e1[2], w[0] * e1[1] - w[1] * e1[0]] as const;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k < n; k++) {
    const ang = (2 * Math.PI * k) / n;
    const c = Math.cos(ang) * r;
    const s = Math.sin(ang) * r;
    for (const end of [a, b])
      pos.push(
        end[0] + e1[0] * c + e2[0] * s,
        end[1] + e1[1] * c + e2[1] * s,
        end[2] + e1[2] * c + e2[2] * s,
      );
  }
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  const c0 = 2 * n;
  const c1 = 2 * n + 1;
  for (let k = 0; k < n; k++) {
    const a0 = 2 * k;
    const a1 = 2 * ((k + 1) % n);
    idx.push(a0, a1, a0 + 1, a1, a1 + 1, a0 + 1, c0, a1, a0, c1, a0 + 1, a1 + 1);
  }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

/** A round part: a cylinder about the x axis (radius r, from x 0 to `len`), `n` sides. */
export function cylinderX(r: number, len: number, n = 16): MeshData {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n;
    pos.push(0, r * Math.cos(a), r * Math.sin(a), len, r * Math.cos(a), r * Math.sin(a));
  }
  pos.push(0, 0, 0, len, 0, 0);
  const c0 = 2 * n;
  const c1 = 2 * n + 1;
  for (let k = 0; k < n; k++) {
    const a0 = 2 * k;
    const a1 = 2 * ((k + 1) % n);
    idx.push(a0, a1, a0 + 1, a1, a1 + 1, a0 + 1, c0, a1, a0, c1, a0 + 1, a1 + 1);
  }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}
