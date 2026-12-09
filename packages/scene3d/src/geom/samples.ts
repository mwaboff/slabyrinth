/**
 * A piece's surface as points: its mesh's triangles sampled on a lattice no coarser than `spacing`, so every point of
 * the surface lies within `spacing` of a sample (within `spacing / √2` away from triangle edges). The joint and
 * connection measures read these instead of the piece's collider box.
 *
 * Distances between two placed pieces are measured from one piece's samples to the other's real triangles (and the
 * other way round, the smaller kept): the reading is never below the true surface distance and at most one covering
 * radius above it, so with the default spacing of 0.02 a touching pair reads at most 0.02 and a gap reads within 0.02
 * of itself. Two sample sets alone (no triangles) could read a touching pair at up to twice that, which is why the
 * triangles are kept on one side.
 */
import { rotateXZ } from "@slabyrinth/core";
import type { MeshData, Vec3 } from "../types/index";

/** The default lattice step (tiles): the precision the joint and connection thresholds (0.02 touch) need. */
export const SAMPLE_SPACING = 0.02;

/** A surface as points, in the frame they were taken in (a piece's own, or placed). */
export interface SurfaceSamples {
  /** x, y, z per sample. */
  readonly points: Float32Array;
  /** The unit normal of the triangle each sample lies on (x, y, z per sample). */
  readonly normals: Float32Array;
  /** The lattice step the samples were taken at. */
  readonly spacing: number;
}

/** Where a piece stands: turned `turn` degrees clockwise seen from above about its own origin, then moved by `at`. */
export interface Pose {
  readonly turn: number;
  readonly at: Vec3;
}

export const IDENTITY_POSE: Pose = { turn: 0, at: { x: 0, y: 0, z: 0 } };

/**
 * The samples of a mesh's surface at `spacing` (degenerate triangles add nothing): per triangle, a lattice stepped at
 * most `spacing` along its two shorter edges from the corner between them, and its longest edge stepped the same, so
 * every point of the triangle lies within `spacing` of a sample (within `spacing / √2` away from the longest edge).
 */
export function surfaceSamples(mesh: MeshData, spacing: number = SAMPLE_SPACING): SurfaceSamples {
  const p = mesh.positions;
  const ix = mesh.indices;
  const pts: number[] = [];
  const nrm: number[] = [];
  const corner = (i: number): [number, number, number] => [
    p[i * 3] ?? 0,
    p[i * 3 + 1] ?? 0,
    p[i * 3 + 2] ?? 0,
  ];
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const k = [corner(ix[t] ?? 0), corner(ix[t + 1] ?? 0), corner(ix[t + 2] ?? 0)] as const;
    const edge = (i: number): number => {
      const u = k[(i + 1) % 3] ?? k[0];
      const v = k[(i + 2) % 3] ?? k[0];
      return Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]);
    };
    // the lattice's corner is the one facing the longest edge
    const lens = [edge(0), edge(1), edge(2)] as const;
    const at = lens.indexOf(Math.max(lens[0], lens[1], lens[2]));
    const [ax, ay, az] = k[at] ?? k[0];
    const b = k[(at + 1) % 3] ?? k[0];
    const c = k[(at + 2) % 3] ?? k[0];
    const ux = b[0] - ax;
    const uy = b[1] - ay;
    const uz = b[2] - az;
    const vx = c[0] - ax;
    const vy = c[1] - ay;
    const vz = c[2] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 1e-12)) continue;
    const n0 = nx / len;
    const n1 = ny / len;
    const n2 = nz / len;
    const push = (s: number, r: number): void => {
      pts.push(ax + s * ux + r * vx, ay + s * uy + r * vy, az + s * uz + r * vz);
      nrm.push(n0, n1, n2);
    };
    const nu = Math.max(1, Math.ceil(Math.hypot(ux, uy, uz) / spacing));
    const nv = Math.max(1, Math.ceil(Math.hypot(vx, vy, vz) / spacing));
    for (let i = 0; i < nu; i++) {
      const s = i / nu;
      // the lattice points strictly inside the longest edge (it is stepped below)
      for (let j = 0; j / nv < 1 - s - 1e-9; j++) push(s, j / nv);
    }
    const nw = Math.max(1, Math.ceil((lens[at] ?? 0) / spacing));
    for (let i = 0; i <= nw; i++) push(1 - i / nw, i / nw);
  }
  return { points: Float32Array.from(pts), normals: Float32Array.from(nrm), spacing };
}

/** A point of a piece's own frame where `pose` puts it. */
export function posePoint(pose: Pose, x: number, y: number, z: number): Vec3 {
  const r = rotateXZ(x, z, pose.turn);
  return { x: r.x + pose.at.x, y: y + pose.at.y, z: r.z + pose.at.z };
}

/** Samples moved to `pose` (normals turned with them). */
export function placeSamples(s: SurfaceSamples, pose: Pose): SurfaceSamples {
  const n = s.points.length / 3;
  const points = new Float32Array(s.points.length);
  const normals = new Float32Array(s.normals.length);
  for (let i = 0; i < n; i++) {
    const q = posePoint(pose, s.points[i * 3] ?? 0, s.points[i * 3 + 1] ?? 0, s.points[i * 3 + 2] ?? 0);
    points[i * 3] = q.x;
    points[i * 3 + 1] = q.y;
    points[i * 3 + 2] = q.z;
    const m = rotateXZ(s.normals[i * 3] ?? 0, s.normals[i * 3 + 2] ?? 0, pose.turn);
    normals[i * 3] = m.x;
    normals[i * 3 + 1] = s.normals[i * 3 + 1] ?? 0;
    normals[i * 3 + 2] = m.z;
  }
  return { points, normals, spacing: s.spacing };
}

/** A mesh moved to `pose`. */
export function placeMesh(m: MeshData, pose: Pose): MeshData {
  const positions = new Float32Array(m.positions.length);
  for (let i = 0; i + 2 < m.positions.length; i += 3) {
    const q = posePoint(pose, m.positions[i] ?? 0, m.positions[i + 1] ?? 0, m.positions[i + 2] ?? 0);
    positions[i] = q.x;
    positions[i + 1] = q.y;
    positions[i + 2] = q.z;
  }
  return { positions, indices: m.indices };
}

/** A grid of a mesh's triangles by the cells their boxes reach, for nearest-surface queries. */
export class TriangleGrid {
  private readonly cells = new Map<number, number[]>();
  /** The grid's first cell and its size in cells per axis (a cell's key is its index in that block). */
  private readonly g0: [number, number, number] = [0, 0, 0];
  private readonly gn: [number, number, number] = [0, 0, 0];
  /** The mesh's box: min x, y, z, max x, y, z. */
  readonly box: [number, number, number, number, number, number] = [
    Infinity,
    Infinity,
    Infinity,
    -Infinity,
    -Infinity,
    -Infinity,
  ];

  constructor(
    readonly mesh: MeshData,
    readonly cell: number = 0.1,
  ) {
    const p = mesh.positions;
    const ix = mesh.indices;
    for (let i = 0; i + 2 < p.length; i += 3)
      for (let k = 0; k < 3; k++) {
        this.box[k] = Math.min(this.box[k] ?? 0, p[i + k] ?? 0);
        this.box[k + 3] = Math.max(this.box[k + 3] ?? 0, p[i + k] ?? 0);
      }
    for (let k = 0; k < 3; k++) {
      const lo = Math.floor((this.box[k] ?? 0) / cell);
      const first = Number.isFinite(lo) ? lo : 0;
      const hi = Math.floor((this.box[k + 3] ?? 0) / cell);
      this.g0[k] = first;
      this.gn[k] = Number.isFinite(hi) ? hi - first + 1 : 0;
    }
    for (let t = 0; t + 2 < ix.length; t += 3) {
      let x0 = Infinity;
      let y0 = Infinity;
      let z0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      let z1 = -Infinity;
      for (let j = 0; j < 3; j++) {
        const v = (ix[t + j] ?? 0) * 3;
        x0 = Math.min(x0, p[v] ?? 0);
        x1 = Math.max(x1, p[v] ?? 0);
        y0 = Math.min(y0, p[v + 1] ?? 0);
        y1 = Math.max(y1, p[v + 1] ?? 0);
        z0 = Math.min(z0, p[v + 2] ?? 0);
        z1 = Math.max(z1, p[v + 2] ?? 0);
      }
      for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++)
        for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++)
          for (let gz = Math.floor(z0 / cell); gz <= Math.floor(z1 / cell); gz++) {
            const k = this.key(gx, gy, gz);
            const l = this.cells.get(k);
            if (l) l.push(t);
            else this.cells.set(k, [t]);
          }
    }
  }

  /** A cell's key (its index in the grid's block), or -1 outside it (no triangle reaches there). */
  private key(gx: number, gy: number, gz: number): number {
    const [ax, ay, az] = this.g0;
    const [nx, ny, nz] = this.gn;
    const i = gx - ax;
    const j = gy - ay;
    const k = gz - az;
    if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return -1;
    return (i * ny + j) * nz + k;
  }

  /**
   * The distance from (x, y, z) to the nearest triangle within `reach` (searching the cells that far round it), or
   * Infinity when none is that near.
   */
  nearest(x: number, y: number, z: number, reach: number): number {
    const c = this.cell;
    const rMax = Math.ceil(reach / c);
    const gx = Math.floor(x / c);
    const gy = Math.floor(y / c);
    const gz = Math.floor(z / c);
    let best = Infinity;
    const seen = new Set<number>();
    // shells of cells outward: a triangle in shell r is at least (r - 1) cells away, so once the best is nearer than
    // that no farther shell can hold a nearer one
    for (let r = 0; r <= rMax; r++) {
      if ((r - 1) * c > best) break;
      for (let i = gx - r; i <= gx + r; i++)
        for (let j = gy - r; j <= gy + r; j++)
          for (let k = gz - r; k <= gz + r; k++) {
            if (Math.max(Math.abs(i - gx), Math.abs(j - gy), Math.abs(k - gz)) !== r) continue;
            const l = this.cells.get(this.key(i, j, k));
            if (!l) continue;
            for (const t of l) {
              if (seen.has(t)) continue;
              seen.add(t);
              const d = pointTriangle(this.mesh, t, x, y, z);
              if (d < best) best = d;
            }
          }
    }
    return best <= reach ? best : Infinity;
  }

  /**
   * The triangles (offsets into the mesh's index list, as `nearest` reads them) whose cells meet a box, each once: a
   * superset of the triangles inside it, for the exact tests that follow.
   */
  inBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number[] {
    const c = this.cell;
    const [bx0, by0, bz0, bx1, by1, bz1] = this.box;
    // the box clipped to the mesh's own (nothing lies outside it)
    const lo = [Math.max(x0, bx0), Math.max(y0, by0), Math.max(z0, bz0)] as const;
    const hi = [Math.min(x1, bx1), Math.min(y1, by1), Math.min(z1, bz1)] as const;
    if (lo[0] > hi[0] || lo[1] > hi[1] || lo[2] > hi[2]) return [];
    const out: number[] = [];
    const seen = new Set<number>();
    for (let gx = Math.floor(lo[0] / c); gx <= Math.floor(hi[0] / c); gx++)
      for (let gy = Math.floor(lo[1] / c); gy <= Math.floor(hi[1] / c); gy++)
        for (let gz = Math.floor(lo[2] / c); gz <= Math.floor(hi[2] / c); gz++) {
          const l = this.cells.get(this.key(gx, gy, gz));
          if (!l) continue;
          for (const t of l) {
            if (seen.has(t)) continue;
            seen.add(t);
            out.push(t);
          }
        }
    return out;
  }
}

/**
 * The nearest distance between two placed surfaces, from `a`'s samples to `b`'s triangles and from `b`'s samples to
 * `a`'s triangles (the smaller), looking no farther than `reach`: Infinity when they are farther apart than that.
 */
export function surfaceDistance(
  a: { samples: SurfaceSamples; grid: TriangleGrid },
  b: { samples: SurfaceSamples; grid: TriangleGrid },
  reach = 0.5,
): number {
  return Math.min(oneWay(a.samples, b.grid, reach), oneWay(b.samples, a.grid, reach));
}

function oneWay(s: SurfaceSamples, grid: TriangleGrid, reach: number): number {
  let best = Infinity;
  const p = s.points;
  const [x0, y0, z0, x1, y1, z1] = grid.box;
  for (let i = 0; i + 2 < p.length; i += 3) {
    const x = p[i] ?? 0;
    const y = p[i + 1] ?? 0;
    const z = p[i + 2] ?? 0;
    // a sample farther from the other mesh's box than the best so far cannot be nearer to its surface
    const out = Math.hypot(
      Math.max(x0 - x, 0, x - x1),
      Math.max(y0 - y, 0, y - y1),
      Math.max(z0 - z, 0, z - z1),
    );
    const limit = Math.min(reach, best);
    if (out > limit) continue;
    const d = grid.nearest(x, y, z, limit);
    if (d < best) best = d;
    if (best === 0) break;
  }
  return best;
}

/** The distance from a point to triangle `t` of `m` (the closest point on a triangle, by its regions). */
export function pointTriangle(m: MeshData, t: number, px: number, py: number, pz: number): number {
  const p = m.positions;
  const ix = m.indices;
  const ia = (ix[t] ?? 0) * 3;
  const ib = (ix[t + 1] ?? 0) * 3;
  const ic = (ix[t + 2] ?? 0) * 3;
  return pointTriangleAt(
    [p[ia] ?? 0, p[ia + 1] ?? 0, p[ia + 2] ?? 0],
    [p[ib] ?? 0, p[ib + 1] ?? 0, p[ib + 2] ?? 0],
    [p[ic] ?? 0, p[ic + 1] ?? 0, p[ic + 2] ?? 0],
    px,
    py,
    pz,
  );
}

/** A point as three numbers. */
export type Xyz = readonly [number, number, number];

/** The distance from (px, py, pz) to the triangle a, b, c (the closest point on a triangle, by its regions). */
export function pointTriangleAt(a: Xyz, b: Xyz, c: Xyz, px: number, py: number, pz: number): number {
  const sub = (u: readonly number[], v: readonly number[]): [number, number, number] => [
    (u[0] ?? 0) - (v[0] ?? 0),
    (u[1] ?? 0) - (v[1] ?? 0),
    (u[2] ?? 0) - (v[2] ?? 0),
  ];
  const dot = (u: readonly number[], v: readonly number[]): number =>
    (u[0] ?? 0) * (v[0] ?? 0) + (u[1] ?? 0) * (v[1] ?? 0) + (u[2] ?? 0) * (v[2] ?? 0);
  const q = [px, py, pz] as const;
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(q, a);
  const at = (s: number, u: number, v: number): number => {
    const x = a[0] + u * ab[0] + v * ac[0];
    const y = a[1] + u * ab[1] + v * ac[1];
    const z = a[2] + u * ab[2] + v * ac[2];
    return s * Math.hypot(px - x, py - y, pz - z);
  };
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return at(1, 0, 0);
  const bp = sub(q, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return at(1, 1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(1, d1 / (d1 - d3), 0);
  const cp = sub(q, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return at(1, 0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(1, 0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return at(1, 1 - w, w);
  }
  const denom = 1 / (va + vb + vc);
  return at(1, vb * denom, vc * denom);
}
