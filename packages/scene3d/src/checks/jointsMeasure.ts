/**
 * Measuring placed pieces by their real meshes, for the joint and connection checks: the exact distance between two
 * pieces' surfaces, and where a short segment first meets any piece. Each mesh keeps one triangle grid in its own frame
 * (geom/samples.ts TriangleGrid, built on first use), so a question reads only the triangles near it; pieces are
 * moved into one another's frame (they only turn about the vertical), never copied.
 *
 * Every answer comes from the scene as given: a scene laid out another way (tiles snapped as the game draws them)
 * is measured the same way, with no change here.
 */
import type { Box3, MeshData, SceneInstance, Vec3 } from "../types/index";
import { boxGap, grownBox as grow } from "../geom/box";
import { principalAxes, type PrincipalAxes } from "../geom/principalAxes";
import { TriangleGrid, type Xyz } from "../geom/samples";
import { segmentTriangle, triangleTriangle } from "../geom/triangleDistance";
import { dirToWorld, rayMeetsBox, toLocal, toWorld, type SceneSpace } from "./space";

/** Side of a mesh's triangle grid cell (tiles): about a joint's band, so a question reads a few cells. */
const GRID_CELL = 0.1;

const xyz = (p: Vec3): Xyz => [p.x, p.y, p.z];

const AXES = new WeakMap<MeshData, PrincipalAxes | null>();

/** A placed long piece: its axis (unit), its two ends on that axis, its length, thickness and section. */
export interface Member {
  index: number;
  u: Vec3;
  ends: readonly [Vec3, Vec3];
  length: number;
  thick: number;
  /** Its section: the wider and the narrower extent across its axis. */
  section: readonly [number, number];
}

/** A piece's axis, ends, length and section from its real surface (null for a box stand-in or a marker). */
export function sectionOf(js: JointSpace, idx: number): Member | null {
  const inst = js.space.scene.instances[idx];
  // a piece drawn as a box is not measured (its box is not its shape)
  if (!inst || inst.role === "marker" || inst.stand !== "mesh") return null;
  const a = js.axes(idx);
  if (!a) return null;
  const length = a.to[0] - a.from[0];
  const thick = Math.max(a.to[1] - a.from[1], a.to[2] - a.from[2]);
  const u0 = a.axes[0];
  const end = (s: number): Vec3 =>
    toWorld(inst, { x: a.centre[0] + s * u0[0], y: a.centre[1] + s * u0[1], z: a.centre[2] + s * u0[2] });
  return {
    index: idx,
    u: dirToWorld(inst, { x: u0[0], y: u0[1], z: u0[2] }),
    ends: [end(a.from[0]), end(a.to[0])],
    length,
    thick,
    section: [thick, Math.min(a.to[1] - a.from[1], a.to[2] - a.from[2])],
  };
}

const SPACES = new WeakMap<SceneSpace, JointSpace>();

/** The one joint space of a scene space (the checks of one run share its grids and pair readings). */
export function jointSpaceOf(space: SceneSpace): JointSpace {
  let j = SPACES.get(space);
  if (!j) SPACES.set(space, (j = new JointSpace(space)));
  return j;
}

export class JointSpace {
  private readonly grids = new Map<string, TriangleGrid | null>();
  private readonly pairs = new Map<string, number>();

  constructor(readonly space: SceneSpace) {}

  /** The triangle grid of a piece's mesh (its own frame), or null when it has no mesh. */
  grid(idx: number): TriangleGrid | null {
    const inst = this.space.scene.instances[idx];
    if (!inst) return null;
    let g = this.grids.get(inst.meshKey);
    if (g === undefined) {
      const mesh = this.space.scene.meshes.get(inst.meshKey);
      g = mesh && mesh.indices.length > 0 ? new TriangleGrid(mesh, GRID_CELL) : null;
      this.grids.set(inst.meshKey, g);
    }
    return g;
  }

  /** Triangle `t` (an offset into the index list) of a mesh, in its own frame. */
  private corners(grid: TriangleGrid, t: number): [Xyz, Xyz, Xyz] {
    const p = grid.mesh.positions;
    const ix = grid.mesh.indices;
    const at = (k: number): Xyz => {
      const v = (ix[t + k] ?? 0) * 3;
      return [p[v] ?? 0, p[v + 1] ?? 0, p[v + 2] ?? 0];
    };
    return [at(0), at(1), at(2)];
  }

  /** The triangles of a piece whose cells meet a world box (offsets), read in the piece's own frame. */
  private within(inst: SceneInstance, grid: TriangleGrid, b: Box3): number[] {
    const lo = { x: Infinity, y: b.min.y - inst.at.y, z: Infinity };
    const hi = { x: -Infinity, y: b.max.y - inst.at.y, z: -Infinity };
    for (const x of [b.min.x, b.max.x])
      for (const z of [b.min.z, b.max.z]) {
        const p = toLocal(inst, { x, y: 0, z });
        lo.x = Math.min(lo.x, p.x);
        hi.x = Math.max(hi.x, p.x);
        lo.z = Math.min(lo.z, p.z);
        hi.z = Math.max(hi.z, p.z);
      }
    return grid.inBox(lo.x, lo.y, lo.z, hi.x, hi.y, hi.z);
  }

  /**
   * The distance between two pieces' real surfaces when it is at most `reach` (else Infinity); it stops looking once
   * it has found one at most `enough` (the answer is then that reading, not necessarily the least). Remembered per
   * pair and reach.
   */
  distance(i: number, j: number, reach: number, enough = 0): number {
    const key = `${String(Math.min(i, j))},${String(Math.max(i, j))},${String(reach)},${String(enough)}`;
    const memo = this.pairs.get(key);
    if (memo !== undefined) return memo;
    const d = this.measure(i, j, reach, enough);
    this.pairs.set(key, d);
    return d;
  }

  private measure(i: number, j: number, reach: number, enough: number): number {
    const sc = this.space.scene.instances;
    const a = sc[i];
    const b = sc[j];
    const ga = this.grid(i);
    const gb = this.grid(j);
    if (!a || !b || !ga || !gb) return Infinity;
    if (boxGap(a.aabb, b.aabb) > reach) return Infinity;
    // only where both boxes, grown by the reach, overlap can the nearest points lie
    const ea = grow(a.aabb, reach);
    const eb = grow(b.aabb, reach);
    const region: Box3 = {
      min: {
        x: Math.max(ea.min.x, eb.min.x),
        y: Math.max(ea.min.y, eb.min.y),
        z: Math.max(ea.min.z, eb.min.z),
      },
      max: {
        x: Math.min(ea.max.x, eb.max.x),
        y: Math.min(ea.max.y, eb.max.y),
        z: Math.min(ea.max.z, eb.max.z),
      },
    };
    // b's triangles in the region, once, with their boxes (in b's frame)
    const bTris = this.within(b, gb, region).map((u) => this.corners(gb, u));
    if (bTris.length === 0) return Infinity;
    const bBox = new Float64Array(bTris.length * 6);
    bTris.forEach((tri, k) => {
      for (let ax = 0; ax < 3; ax++) {
        bBox[k * 6 + ax] = Math.min(tri[0][ax] ?? 0, tri[1][ax] ?? 0, tri[2][ax] ?? 0);
        bBox[k * 6 + 3 + ax] = Math.max(tri[0][ax] ?? 0, tri[1][ax] ?? 0, tri[2][ax] ?? 0);
      }
    });
    let best = Infinity;
    for (const t of this.within(a, ga, region)) {
      // a's triangle in b's frame
      const tri = this.corners(ga, t).map((c) =>
        xyz(toLocal(b, toWorld(a, { x: c[0], y: c[1], z: c[2] }))),
      ) as [Xyz, Xyz, Xyz];
      const r = Math.min(reach, best);
      const lo = [0, 1, 2].map((ax) => Math.min(tri[0][ax] ?? 0, tri[1][ax] ?? 0, tri[2][ax] ?? 0) - r);
      const hi = [0, 1, 2].map((ax) => Math.max(tri[0][ax] ?? 0, tri[1][ax] ?? 0, tri[2][ax] ?? 0) + r);
      for (let k = 0; k < bTris.length; k++) {
        if (
          (bBox[k * 6] ?? 0) > (hi[0] ?? 0) ||
          (bBox[k * 6 + 3] ?? 0) < (lo[0] ?? 0) ||
          (bBox[k * 6 + 1] ?? 0) > (hi[1] ?? 0) ||
          (bBox[k * 6 + 4] ?? 0) < (lo[1] ?? 0) ||
          (bBox[k * 6 + 2] ?? 0) > (hi[2] ?? 0) ||
          (bBox[k * 6 + 5] ?? 0) < (lo[2] ?? 0)
        )
          continue;
        const u = bTris[k];
        if (!u) continue;
        const d = triangleTriangle(tri, u);
        if (d < best) {
          best = d;
          if (best <= enough) return best;
        }
      }
    }
    return best <= reach ? best : Infinity;
  }

  /** Where the segment from `a` to `b` first meets piece `idx` (share of the segment, 0..1), or null. */
  segmentPiece(idx: number, a: Vec3, b: Vec3): number | null {
    return this.segmentFace(idx, a, b)?.at ?? null;
  }

  /** Where the segment from `a` to `b` first meets piece `idx`, and the unit normal (world) of the face it meets. */
  segmentFace(idx: number, a: Vec3, b: Vec3): { at: number; normal: Vec3 } | null {
    const inst = this.space.scene.instances[idx];
    const g = this.grid(idx);
    if (!inst || !g) return null;
    const la = toLocal(inst, a);
    const lb = toLocal(inst, b);
    const o: Xyz = [la.x, la.y, la.z];
    const d: Xyz = [lb.x - la.x, lb.y - la.y, lb.z - la.z];
    let best: number | null = null;
    let face: [Xyz, Xyz, Xyz] | null = null;
    const tris = g.inBox(
      Math.min(la.x, lb.x),
      Math.min(la.y, lb.y),
      Math.min(la.z, lb.z),
      Math.max(la.x, lb.x),
      Math.max(la.y, lb.y),
      Math.max(la.z, lb.z),
    );
    for (const t of tris) {
      const tri = this.corners(g, t);
      const s = segmentTriangle(o, d, tri[0], tri[1], tri[2]);
      if (s !== null && (best === null || s < best)) {
        best = s;
        face = tri;
      }
    }
    if (best === null || !face) return null;
    const [p, q, r] = face;
    const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]] as const;
    const v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]] as const;
    const n = { x: u[1] * v[2] - u[2] * v[1], y: u[2] * v[0] - u[0] * v[2], z: u[0] * v[1] - u[1] * v[0] };
    const l = Math.hypot(n.x, n.y, n.z) || 1;
    return { at: best, normal: dirToWorld(inst, { x: n.x / l, y: n.y / l, z: n.z / l }) };
  }

  /** The principal axes of a piece's surface, in its own frame (geom/principalAxes.ts), once per mesh. */
  axes(idx: number): PrincipalAxes | null {
    const inst = this.space.scene.instances[idx];
    const mesh = inst ? this.space.scene.meshes.get(inst.meshKey) : undefined;
    if (!mesh) return null;
    let a = AXES.get(mesh);
    if (a === undefined) AXES.set(mesh, (a = principalAxes(mesh)));
    return a;
  }

  /** The distance from a world point to a piece's real surface when it is at most `reach` (else Infinity). */
  pointDistance(idx: number, p: Vec3, reach: number): number {
    const inst = this.space.scene.instances[idx];
    const g = this.grid(idx);
    if (!inst || !g) return Infinity;
    const l = toLocal(inst, p);
    return g.nearest(l.x, l.y, l.z, reach);
  }

  /** Is the piece drawn as its game mesh (a box stand-in is not measured: the joint checks would read a box)? */
  measured(idx: number): boolean {
    return this.space.scene.instances[idx]?.stand === "mesh";
  }

  /**
   * The piece whose solid a point lies in (its mesh above and below the point on the vertical through it), or null;
   * `skip` leaves pieces out. A ray that runs inside a solid crosses none of its faces: this tells that it is there.
   */
  inside(q: Vec3, skip?: (idx: number) => boolean): number | null {
    const space = this.space;
    for (const j of space.near(q.x, q.x, q.z, q.z)) {
      const b = space.boxes[j];
      if (!b || skip?.(j) || space.scene.instances[j]?.role === "marker" || q.y < b.min.y || q.y > b.max.y)
        continue;
      const hs = space.heightsOf(j, q.x, q.z);
      if (hs.some((h) => h > q.y) && hs.some((h) => h < q.y)) return j;
    }
    return null;
  }

  /**
   * The first piece the segment from `a` to `b` meets (the share of the segment there and the face's normal), or null;
   * `skip` leaves pieces out.
   */
  segment(
    a: Vec3,
    b: Vec3,
    skip?: (idx: number) => boolean,
  ): { index: number; at: number; normal: Vec3 } | null {
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (!(len > 0)) return null;
    const d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len, z: (b.z - a.z) / len };
    let best: { index: number; at: number; normal: Vec3 } | null = null;
    for (const idx of this.space.near(
      Math.min(a.x, b.x),
      Math.max(a.x, b.x),
      Math.min(a.z, b.z),
      Math.max(a.z, b.z),
    )) {
      if (skip?.(idx)) continue;
      const box = this.space.boxes[idx];
      if (!box || !rayMeetsBox(a, d, len, box)) continue;
      const s = this.segmentFace(idx, a, b);
      if (s !== null && (!best || s.at < best.at)) best = { index: idx, at: s.at, normal: s.normal };
    }
    return best;
  }
}
