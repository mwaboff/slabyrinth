/**
 * A kit's measured facts (the kit table): for one family of pieces made to fit each other (a catalog kit folder), its
 * module and, for each joint shape, which of its pieces close such a joint, found by a measured fit test over the
 * pieces' real surfaces. The same algorithm for every family, whatever the family is for: no names and no hand list.
 *
 * The family's **surfaces** are its pieces at least KIT.surfaceHeight tall, with a level top, whose outline seen from
 * above is a straight run, a corner or a curve (pieceShape.ts). The joints, each measured on such a surface W:
 *   straight  a course joint over a straight run: a piece J set on W's top continues one of W's long faces;
 *   curve     a course joint over a curve: J continues W's convex face (the faces turned away from its inside corner);
 *   outer     a course joint over a corner: J continues W's outer faces; or, at a run's convex corner, a cap that
 *             closes the ends of two runs meeting at a right angle;
 *   inner     a course joint over a corner or a curve, on its concave side: J continues W's inner faces;
 *   end       a run's open end: a cap set against W's end covers W's end profile.
 * **The fit test** for a course joint: J (any piece of the family lower than W) is tried at each quarter turn and with
 * its footprint lined up with W's (each side's edges, or centred), set on W's measured top. W's face is the outline seen
 * from above of its side surface within KIT.band of its top (its silhouette there, so a bevel along the top edge does
 * not hide the face below it); J's is the same of its side surface within KIT.band of its bottom. The gap at a point of
 * W's face is the distance across the face to J's outline facing the same way beside it; J's gap is that distance over
 * KIT.share of the face, and J closes the joint when its gap is at most KIT.proud. Every fit records its gap (0.02 or
 * less is flush), best first. The end test compares the measured end profiles (pieceShape.ts ends) within KIT.flush. A
 * family with no piece passing for a shape has none for it: an empty list, a valid answer (the closer then overlaps or
 * lays a proud band).
 */
import { JOINT_SHAPES, maxOf, minOf, pushAll, type JointShapeName } from "@slabyrinth/core";
import type { PieceGeom } from "../types/index";
import type { BoxCorner, PieceShape, ShapeEnd, ShapeSide } from "./pieceShape";
import type { SurfaceSamples } from "./samples";

/** The joint shapes (core palette/measured.ts). */
export { JOINT_SHAPES };
export type JointShape = JointShapeName;

export const KIT = {
  /** A surface is at least this tall (tiles). */
  surfaceHeight: 0.75,
  /** How far below its top (W), or above its bottom (J), the side surface is read as its rim (tiles). */
  band: 0.25,
  /** Faces within this of each other across, seen from above, are flush (tiles): the end test's tolerance. */
  flush: 0.02,
  /**
   * A joint piece's rim may lie this far across from the face it continues (tiles), in or out: rule 2's proud band (a
   * band set 0.02 to 0.05 proud closes a joint) and the kits' own make (a floor edge drawn 0.02 to 0.06 proud of its
   * wall, measured). Each fit records its gap, so flush pieces are told from proud ones.
   */
  proud: 0.06,
  /**
   * Outline points beside a face point are those within this along the face: the samples' spacing, so the space
   * between samples along the face is not read as a gap across it.
   */
  along: 0.02,
  /** The share of a face its gap is read over (the rest may fall short: a carving, a chipped corner). */
  share: 0.9,
  /** A joint piece is at least this much lower than the surface it closes (tiles). */
  lower: 0.1,
  /** Fits kept per joint shape and surface (the best of each height), best first. */
  keep: 4,
  /** Module values: extents within this of each other are one (tiles); a value needs this many pieces. */
  cluster: 0.06,
  minCount: 2,
  /** Module values kept, most frequent first. */
  maxValues: 6,
} as const;

/** One piece of a family, as the fit test reads it. */
export interface KitPiece {
  readonly id: string;
  readonly geom: PieceGeom;
  readonly shape: PieceShape;
  /** Its surface samples, in its own frame (unturned, the mesh's frame). */
  readonly samples: SurfaceSamples;
}

/**
 * One piece that closes a joint, as measured: on which surface piece, how it was set (its turn, and its collider's
 * footprint centre and bottom less the surface's, at the surface's turn 0, in tiles) and its gap: how far its rim lies
 * from the face it closes across it (over KIT.share of the face; 0 for an end cap, which covers the end).
 */
export interface JointFit {
  readonly piece: string;
  readonly on: string;
  readonly turn: 0 | 90 | 180 | 270;
  readonly offset: readonly [x: number, y: number, z: number];
  readonly gap: number;
}

export interface KitFacts {
  /** The module: the common visible heights, lengths (the longer side seen from above) and rises per tile. */
  readonly module: { readonly heights: number[]; readonly widths: number[]; readonly rises: number[] };
  /** The surface pieces each joint shape was measured on (none: the family has no such surface). */
  readonly surfaces: Readonly<Record<JointShape, string[]>>;
  /** The pieces that close each joint shape, best first (none: an empty list). */
  readonly joints: Readonly<Record<JointShape, JointFit[]>>;
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const TURNS = [0, 90, 180, 270] as const;
type Turn = (typeof TURNS)[number];

const height = (p: KitPiece): number => p.shape.visible.max[1] - p.shape.visible.min[1];

/** The kit facts of one family. */
export function kitFacts(pieces: readonly KitPiece[]): KitFacts {
  const sorted = [...pieces].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const surfaces: Record<JointShape, string[]> = { straight: [], inner: [], outer: [], curve: [], end: [] };
  const joints: Record<JointShape, JointFit[]> = { straight: [], inner: [], outer: [], curve: [], end: [] };
  const rims = new Map<string, Outline[]>();
  const rimsOf = (j: KitPiece): Outline[] => {
    let r = rims.get(j.id);
    if (!r) rims.set(j.id, (r = bottomOutlines(j)));
    return r;
  };
  for (const w of sorted) {
    const o = w.shape.outline;
    // a sloped piece has no level top to lay a course on
    if (height(w) < KIT.surfaceHeight || w.shape.slope !== undefined) continue;
    if (o !== "straight" && o !== "corner" && o !== "curve") continue;
    const faces = topFaces(w);
    const shapes: Array<[JointShape, Face[]]> =
      o === "straight"
        ? [["straight", faces.long]]
        : o === "curve"
          ? [
              ["curve", faces.outer],
              ["inner", faces.inner],
            ]
          : [
              ["outer", faces.outer],
              ["inner", faces.inner],
            ];
    for (const [shape, faceSet] of shapes) {
      if (faceSet.length === 0) continue;
      surfaces[shape].push(w.id);
      // the best piece of each height (the closer picks by the joint's height), the best heights first; a piece whose
      // own outline is the surface's (a run on a run, a curve on a curve) before one that only covers it
      const sameOutline = new Set(sorted.filter((j) => j.shape.outline === o).map((j) => j.id));
      const order = (fits: JointFit[]): JointFit[] =>
        [...fits].sort(
          (a, b) =>
            Number(!sameOutline.has(a.piece)) - Number(!sameOutline.has(b.piece)) ||
            a.gap - b.gap ||
            (a.piece < b.piece ? -1 : a.piece > b.piece ? 1 : 0),
        );
      const byHeight = new Map<number, JointFit>();
      for (const j of sorted) {
        if (j.id === w.id || height(j) > height(w) - KIT.lower) continue;
        const best = bestCourseFit(w, j, faceSet, shape === "straight", rimsOf(j));
        if (!best) continue;
        const h = Math.round(height(j) / KIT.cluster);
        const had = byHeight.get(h);
        if (!had || order([best, had])[0] === best) byHeight.set(h, best);
      }
      pushAll(joints[shape], order([...byHeight.values()]).slice(0, KIT.keep));
    }
    if (o === "straight") {
      surfaces.end.push(w.id);
      const ends: JointFit[] = [];
      const corners: JointFit[] = [];
      for (const j of sorted) {
        if (j.id === w.id || j.shape.outline !== "cap") continue;
        const e = endFit(w, j);
        if (!e) continue;
        ends.push(e.fit);
        if (e.corner) corners.push(e.fit);
      }
      pushAll(joints.end, rank(ends).slice(0, KIT.keep));
      if (corners.length > 0) {
        if (!surfaces.outer.includes(w.id)) surfaces.outer.push(w.id);
        pushAll(joints.outer, rank(corners).slice(0, KIT.keep));
      }
    }
  }
  for (const s of JOINT_SHAPES) surfaces[s].sort();
  return {
    module: {
      heights: common(pieces.map(height)),
      widths: common(
        pieces.map((p) =>
          Math.max(
            p.shape.visible.max[0] - p.shape.visible.min[0],
            p.shape.visible.max[2] - p.shape.visible.min[2],
          ),
        ),
      ),
      rises: common(pieces.flatMap((p) => (p.shape.slope === undefined ? [] : [Math.abs(p.shape.slope)]))),
    },
    surfaces,
    joints,
  };
}

/** Best first: the smaller gap, then the piece id (stable). */
const rank = (fits: JointFit[]): JointFit[] =>
  [...fits].sort((a, b) => a.gap - b.gap || (a.piece < b.piece ? -1 : a.piece > b.piece ? 1 : 0));

/** The common values of some extents: clusters within KIT.cluster holding KIT.minCount or more, most frequent first. */
export function common(values: readonly number[]): number[] {
  const v = values.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const x of v) {
    const g = groups[groups.length - 1];
    const last = g?.[g.length - 1];
    if (g && last !== undefined && x - last <= KIT.cluster) g.push(x);
    else groups.push([x]);
  }
  return groups
    .filter((g) => g.length >= KIT.minCount)
    .map((g) => ({ n: g.length, v: Math.round((g[Math.floor(g.length / 2)] ?? 0) * 100) / 100 }))
    .sort((a, b) => b.n - a.n || a.v - b.v)
    .slice(0, KIT.maxValues)
    .map((g) => g.v);
}

/** Points of an outline seen from above, each with the way out of the piece there (a unit vector). */
export interface Face {
  readonly xs: Float32Array;
  readonly zs: Float32Array;
  readonly ox: Float32Array;
  readonly oz: Float32Array;
}

/** A set of points seen from above, hashed for nearness, each with its way out. */
class PlanHash {
  private readonly cells = new Map<string, number[]>();
  constructor(
    readonly face: Face,
    private readonly cell: number,
  ) {
    for (let i = 0; i < face.xs.length; i++) {
      const k = this.key(Math.floor((face.xs[i] ?? 0) / cell), Math.floor((face.zs[i] ?? 0) / cell));
      const l = this.cells.get(k);
      if (l) l.push(i);
      else this.cells.set(k, [i]);
    }
  }
  private key(i: number, k: number): string {
    return `${String(i)},${String(k)}`;
  }
  /** The indices of the points in the cells within `d` of (x, z). */
  *around(x: number, z: number, d: number): Generator<number> {
    const r = Math.ceil(d / this.cell);
    const gi = Math.floor(x / this.cell);
    const gk = Math.floor(z / this.cell);
    for (let i = gi - r; i <= gi + r; i++)
      for (let k = gk - r; k <= gk + r; k++) yield* this.cells.get(this.key(i, k)) ?? [];
  }
  /** Is a point within `d` of (x, z)? */
  near(x: number, z: number, d: number): boolean {
    for (const j of this.around(x, z, d))
      if (Math.hypot((this.face.xs[j] ?? 0) - x, (this.face.zs[j] ?? 0) - z) <= d) return true;
    return false;
  }
  /**
   * The nearest distance across the way (nx, nz) from (x, z) to a point facing that way (within 45°), among the points
   * no farther than `along` from it sideways and `reach` across; Infinity when none is. The distance between two faces,
   * read without the samples' own spacing along them.
   */
  across(x: number, z: number, nx: number, nz: number, reach: number, along: number): number {
    let best = Infinity;
    for (const j of this.around(x, z, Math.hypot(reach, along))) {
      if ((this.face.ox[j] ?? 0) * nx + (this.face.oz[j] ?? 0) * nz < 0.7) continue;
      const dx = (this.face.xs[j] ?? 0) - x;
      const dz = (this.face.zs[j] ?? 0) - z;
      const d = Math.abs(dx * nx + dz * nz);
      if (d <= reach && d < best && Math.abs(dx * nz - dz * nx) <= along) best = d;
    }
    return best;
  }
}

/** How far out the silhouette test looks for more of a section beside a point (a bevel or a lip is less, tiles). */
const SILHOUETTE_REACH = 0.15;

/**
 * The outline seen from above of a piece's side surface between heights `from` and `to` (above its collider's bottom):
 * each side point (normal within 60° of level; one per 0.01 cell seen from above) with the way out of the piece's
 * section there (the side of the point the section is not on), kept when no point of the section lies farther out
 * beside it within SILHOUETTE_REACH (the silhouette, so a bevel does not hide the face beside it).
 */
function bandOutline(p: KitPiece, from: number, to: number): Face {
  const s = p.samples;
  const n = s.points.length / 3;
  const c = p.geom.boundsCenter;
  const bottom = c.y - p.geom.size.y / 2;
  const sx: number[] = [];
  const sz: number[] = [];
  const side: Array<{ x: number; z: number; hx: number; hz: number }> = [];
  const seen = new Set<string>();
  const seenSection = new Set<string>();
  for (let i = 0; i < n; i++) {
    const y = (s.points[i * 3 + 1] ?? 0) - bottom;
    if (y < from || y > to) continue;
    const x = (s.points[i * 3] ?? 0) - c.x;
    const z = (s.points[i * 3 + 2] ?? 0) - c.z;
    const cell = `${String(Math.round(x * 100))},${String(Math.round(z * 100))}`;
    if (!seenSection.has(cell)) {
      seenSection.add(cell);
      sx.push(x);
      sz.push(z);
    }
    if (Math.abs(s.normals[i * 3 + 1] ?? 0) > 0.5 || seen.has(cell)) continue;
    const hx = s.normals[i * 3] ?? 0;
    const hz = s.normals[i * 3 + 2] ?? 0;
    const l = Math.hypot(hx, hz);
    if (!(l > 0)) continue;
    seen.add(cell);
    side.push({ x, z, hx: hx / l, hz: hz / l });
  }
  const zero = new Float32Array(0);
  const section = new PlanHash(
    { xs: Float32Array.from(sx), zs: Float32Array.from(sz), ox: zero, oz: zero },
    0.02,
  );
  const probe = 0.04;
  const out: Array<{ x: number; z: number; ox: number; oz: number }> = [];
  for (const q of side) {
    const a = section.near(q.x + probe * q.hx, q.z + probe * q.hz, 0.015);
    const b = section.near(q.x - probe * q.hx, q.z - probe * q.hz, 0.015);
    if (a === b) continue;
    const ox = a ? -q.hx : q.hx;
    const oz = a ? -q.hz : q.hz;
    let outer = true;
    const ahead = { x: q.x + (ox * SILHOUETTE_REACH) / 2, z: q.z + (oz * SILHOUETTE_REACH) / 2 };
    for (const j of section.around(ahead.x, ahead.z, 0.08)) {
      const dx = (section.face.xs[j] ?? 0) - q.x;
      const dz = (section.face.zs[j] ?? 0) - q.z;
      const out1 = dx * ox + dz * oz;
      if (out1 > KIT.flush / 2 && out1 <= SILHOUETTE_REACH && Math.abs(dx * oz - dz * ox) <= KIT.along / 2) {
        outer = false;
        break;
      }
    }
    if (outer) out.push({ x: q.x, z: q.z, ox, oz });
  }
  return {
    xs: Float32Array.from(out.map((q) => q.x)),
    zs: Float32Array.from(out.map((q) => q.z)),
    ox: Float32Array.from(out.map((q) => q.ox)),
    oz: Float32Array.from(out.map((q) => q.oz)),
  };
}

/** A face turned clockwise seen from above by a quarter-turn multiple (its ways out with it). */
function turnFace(f: Face, turn: Turn): Face {
  if (turn === 0) return f;
  const n = f.xs.length;
  const xs = new Float32Array(n);
  const zs = new Float32Array(n);
  const ox = new Float32Array(n);
  const oz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = turnXZ(f.xs[i] ?? 0, f.zs[i] ?? 0, turn);
    const o = turnXZ(f.ox[i] ?? 0, f.oz[i] ?? 0, turn);
    xs[i] = p.x;
    zs[i] = p.z;
    ox[i] = o.x;
    oz[i] = o.z;
  }
  return { xs, zs, ox, oz };
}

/** The points of a face that pass `keep` (none: no face). */
function subFace(f: Face, keep: (i: number) => boolean): Face[] {
  const idx: number[] = [];
  for (let i = 0; i < f.xs.length; i++) if (keep(i)) idx.push(i);
  if (idx.length === 0) return [];
  const pick = (a: Float32Array): Float32Array => Float32Array.from(idx.map((i) => a[i] ?? 0));
  return [{ xs: pick(f.xs), zs: pick(f.zs), ox: pick(f.ox), oz: pick(f.oz) }];
}

/**
 * The faces of a surface's top: its outline within KIT.band of its top, sorted into its long faces (a straight run: the
 * two faces along its length), outer faces (turned away from the inside corner) and inner faces (turned towards it).
 */
export function topFaces(w: KitPiece): { long: Face[]; outer: Face[]; inner: Face[] } {
  const v = w.shape.visible;
  const f = bandOutline(w, v.max[1] - KIT.band, v.max[1] + 1);
  if (w.shape.outline === "straight") {
    const alongX = v.max[0] - v.min[0] >= v.max[2] - v.min[2];
    const way = alongX ? f.oz : f.ox;
    return {
      long: [...subFace(f, (i) => (way[i] ?? 0) >= 0.7), ...subFace(f, (i) => (way[i] ?? 0) <= -0.7)],
      outer: [],
      inner: [],
    };
  }
  const q = insidePoint(w.shape.inside, v);
  if (!q) return { long: [], outer: [], inner: [] };
  const facing = (i: number): number => {
    const dx = (f.xs[i] ?? 0) - q.x;
    const dz = (f.zs[i] ?? 0) - q.z;
    const l = Math.hypot(dx, dz);
    return l > 0 ? (dx * (f.ox[i] ?? 0) + dz * (f.oz[i] ?? 0)) / l : 0;
  };
  return {
    long: [],
    outer: subFace(f, (i) => facing(i) >= 0.7),
    inner: subFace(f, (i) => facing(i) <= -0.7),
  };
}

/** The middle of the inside corner quarter of a visible box. */
function insidePoint(c: BoxCorner | undefined, v: PieceShape["visible"]): { x: number; z: number } | null {
  if (c === undefined) return null;
  const dx = v.max[0] - v.min[0];
  const dz = v.max[2] - v.min[2];
  const x = c === "SW" || c === "NW" ? v.min[0] + dx / 8 : v.max[0] - dx / 8;
  const z = c === "SW" || c === "SE" ? v.min[2] + dz / 8 : v.max[2] - dz / 8;
  return { x, z };
}

/** A piece's bottom outline at one turn, about its footprint centre, with its turned footprint and visible box. */
interface Outline {
  readonly turn: Turn;
  readonly hash: PlanHash;
  /** Its turned collider footprint's half sides. */
  readonly hx: number;
  readonly hz: number;
  /** Its turned visible box seen from above: min x, max x, min z, max z. */
  readonly plan: readonly [number, number, number, number];
  /** Its visible bottom above its collider's bottom. */
  readonly bottom: number;
}

/** A piece's outline within KIT.band of its bottom (at most half its height), unturned. */
export function bottomFace(j: KitPiece): Face {
  const v = j.shape.visible;
  return bandOutline(j, v.min[1] - 1, v.min[1] + Math.min(KIT.band, height(j) / 2));
}

/** A piece's bottom outline at each quarter turn. */
function bottomOutlines(j: KitPiece): Outline[] {
  const face = bottomFace(j);
  return TURNS.map((t) => bottomOutline(j, turnFace(face, t), t));
}

function bottomOutline(j: KitPiece, face: Face, turn: Turn): Outline {
  const v = j.shape.visible;
  const odd = turn === 90 || turn === 270;
  return {
    turn,
    hash: new PlanHash(face, KIT.flush),
    hx: (odd ? j.geom.size.z : j.geom.size.x) / 2,
    hz: (odd ? j.geom.size.x : j.geom.size.z) / 2,
    plan: turnedPlan(v, turn),
    bottom: v.min[1],
  };
}

/** A point turned clockwise seen from above by a quarter-turn multiple (exact). */
function turnXZ(x: number, z: number, turn: number): { x: number; z: number } {
  switch (turn) {
    case 90:
      return { x: z, z: -x };
    case 180:
      return { x: -x, z: -z };
    case 270:
      return { x: -z, z: x };
    default:
      return { x, z };
  }
}

/** A visible box turned clockwise by a quarter-turn multiple: its min and max x and z. */
function turnedPlan(v: PieceShape["visible"], turn: Turn): [number, number, number, number] {
  const a = turnXZ(v.min[0], v.min[2], turn);
  const b = turnXZ(v.max[0], v.max[2], turn);
  return [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.z, b.z), Math.max(a.z, b.z)];
}

/** The box seen from above of a face's points. */
function faceBox(f: Face): [number, number, number, number] {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < f.xs.length; i++) {
    x0 = Math.min(x0, f.xs[i] ?? 0);
    x1 = Math.max(x1, f.xs[i] ?? 0);
    z0 = Math.min(z0, f.zs[i] ?? 0);
    z1 = Math.max(z1, f.zs[i] ?? 0);
  }
  return [x0, x1, z0, z1];
}

/**
 * How far `rim` (moved by ox, oz) lies from face `f` across it: the KIT.share quantile over the face's points of the
 * distance to the nearest outline point of the rim facing the same way beside it, or Infinity when more than the rest
 * of the face has none within KIT.proud (the rim does not follow the face).
 */
function faceGap(f: Face, box: readonly number[], rim: Outline, ox: number, oz: number): number {
  // a piece whose box does not reach over most of the face cannot close it
  const [fx0 = 0, fx1 = 0, fz0 = 0, fz1 = 0] = box;
  const [px0, px1, pz0, pz1] = rim.plan;
  const reachX = Math.min(fx1, px1 + ox) - Math.max(fx0, px0 + ox) + KIT.proud;
  const reachZ = Math.min(fz1, pz1 + oz) - Math.max(fz0, pz0 + oz) + KIT.proud;
  if (reachX < KIT.share * (fx1 - fx0) || reachZ < KIT.share * (fz1 - fz0)) return Infinity;
  const n = f.xs.length;
  if (n === 0) return Infinity;
  const allowed = n - Math.ceil(KIT.share * n);
  const gaps: number[] = [];
  let missed = 0;
  for (let i = 0; i < n; i++) {
    const d = rim.hash.across(
      (f.xs[i] ?? 0) - ox,
      (f.zs[i] ?? 0) - oz,
      f.ox[i] ?? 0,
      f.oz[i] ?? 0,
      KIT.proud,
      KIT.along,
    );
    if (d === Infinity && ++missed > allowed) return Infinity;
    gaps.push(d);
  }
  gaps.sort((a, b) => a - b);
  return gaps[Math.ceil(KIT.share * n) - 1] ?? Infinity;
}

/**
 * The best placement of `j` on top of `w` for a course joint over `faces`: tried at each turn, its footprint lined up
 * with `w`'s at each side's edges or centred; its gap is the face's (`any`: the best face; else the worst of them,
 * every face must close). Null when no placement brings it within KIT.proud.
 */
function bestCourseFit(
  w: KitPiece,
  j: KitPiece,
  faces: readonly Face[],
  any: boolean,
  rims: readonly Outline[],
): JointFit | null {
  const whx = w.geom.size.x / 2;
  const whz = w.geom.size.z / 2;
  const boxes = faces.map(faceBox);
  let best: JointFit | null = null;
  for (const rim of rims) {
    if (rim.hash.face.xs.length === 0) continue;
    const xOffsets = [...new Set([0, -whx + rim.hx, whx - rim.hx].map(r3))];
    const zOffsets = [...new Set([0, -whz + rim.hz, whz - rim.hz].map(r3))];
    for (const ox of xOffsets)
      for (const oz of zOffsets) {
        const gaps = faces.map((f, k) => faceGap(f, boxes[k] ?? [], rim, ox, oz));
        const gap = any ? minOf(gaps) : maxOf(gaps);
        if (!(gap <= KIT.proud) || (best && gap >= best.gap)) continue;
        best = {
          piece: j.id,
          on: w.id,
          turn: rim.turn,
          offset: [ox, r3(w.shape.visible.max[1] - rim.bottom), oz],
          gap: r3(gap),
        };
      }
  }
  return best;
}

const OPPOSITE: Readonly<Record<ShapeSide, ShapeSide>> = { N: "S", S: "N", E: "W", W: "E" };
const CLOCKWISE: Readonly<Record<ShapeSide, ShapeSide>> = { N: "E", E: "S", S: "W", W: "N" };
const ANTICLOCKWISE: Readonly<Record<ShapeSide, ShapeSide>> = { N: "W", W: "S", S: "E", E: "N" };

/** Does end `j` cover end `w` (heights and across, within KIT.flush)? */
function covers(j: ShapeEnd, w: ShapeEnd): boolean {
  return (
    j.lo <= w.lo + KIT.flush &&
    j.hi >= w.hi - KIT.flush &&
    j.across[0] <= w.across[0] + KIT.flush &&
    j.across[1] >= w.across[1] - KIT.flush
  );
}

/**
 * The end profile a piece turned `turn` shows on `side`: its own end on the side that turns to face `side`, its across
 * reversed where the turn reverses that axis (a quarter turn clockwise takes x to -z and z to x).
 */
export function endAfterTurn(p: PieceShape, side: ShapeSide, turn: Turn): ShapeEnd {
  let from: ShapeSide = side;
  for (let k = 0; k < turn / 90; k++) from = ANTICLOCKWISE[from];
  const e = p.ends[from];
  const xSide = from === "N" || from === "S";
  const flip = turn === 180 || (turn === 90 && xSide) || (turn === 270 && !xSide);
  return flip ? { lo: e.lo, hi: e.hi, across: [-e.across[1], -e.across[0]] } : e;
}

/**
 * Does cap `j` close the end of straight run `w` (its end toward +x or +z, the run's long axis): set flush against that
 * end at some turn, its facing end covers the run's end profile? `corner` when, at that turn, it covers the run's end
 * from a side at right angles too (a cap that closes two runs meeting at a convex corner).
 */
function endFit(w: KitPiece, j: KitPiece): { fit: JointFit; corner: boolean } | null {
  const v = w.shape.visible;
  const alongX = v.max[0] - v.min[0] >= v.max[2] - v.min[2];
  const end: ShapeSide = alongX ? "E" : "N";
  const we = w.shape.ends[end];
  const facing = OPPOSITE[end];
  const passes = TURNS.filter((t) => covers(endAfterTurn(j.shape, facing, t), we));
  const first = passes[0];
  if (first === undefined) return null;
  const corner = passes.some(
    (t) =>
      covers(endAfterTurn(j.shape, CLOCKWISE[facing], t), we) ||
      covers(endAfterTurn(j.shape, ANTICLOCKWISE[facing], t), we),
  );
  // flush against the end: the cap's visible facing side on the run's visible end, its footprint centred across
  const [jx0, , jz0] = turnedPlan(j.shape.visible, first);
  const offset: [number, number, number] = alongX ? [r3(v.max[0] - jx0), 0, 0] : [0, 0, r3(v.max[2] - jz0)];
  return { fit: { piece: j.id, on: w.id, turn: first, offset, gap: 0 }, corner };
}
