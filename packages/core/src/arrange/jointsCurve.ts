/**
 * The course round a curved run (generator 8, `jointsClosed`; the owner's decision of 2026-12-10, docs/decisions.md): a
 * curve's seam closed by the kit's true-arc pieces (MeasuredShape.rounded), laid where the kit table lists them on each
 * curved piece (arrange/joints.ts marks each `curved`), is kept only as one whole course:
 *   - every piece of it on one arc (one centre, one height), each standing no more than CURVE_COURSE_PROUD proud of the
 *     curved wall it closes nor set back from it, read all along the arc, not at a station;
 *   - its ends meeting, the course covering the whole curved run and stopping where the curve ends (the straight band
 *     beside it keeps its own piece);
 *   - its top sharing no plane with another piece over it (two different tiles whose tops lie in one plane flicker:
 *     util/tileGrid.ts TILE_GRID_ASSUMED.sharedPlaneFlickers, an input).
 * A course that fails any of these is taken up whole and its seams are left to be reported. Pieces and their measured
 * shapes only, never a kind of thing.
 */
import { CURVE_COURSE_PROUD } from "../palette/measured";
import {
  JOINT,
  arcOf,
  drawnBox,
  planHolds,
  poseOf,
  shapeOf,
  type DeclaredFloor,
  type Pose,
} from "./jointsShape";
import type { Placed } from "./piece";
import { inPolygon } from "./scatter";

export const CURVE_COURSE = {
  /** Two arcs whose centres lie this near turn about one centre (tiles). */
  centre: 0.1,
  /**
   * How far along the arc a course's pieces may stand apart where they meet, or short of or past the curve's ends
   * (tiles, measured along the rim: the touch of the joint rules and the reading's error); as an angle, over the rim's
   * radius.
   */
  ends: JOINT.touch + JOINT.reading,
  /** Samples along each stretch of arc a course piece and a wall share. */
  samples: 24,
  /** Two tops this near lie in one plane (tiles; the scene checks' coplanar band, jointsCover.ts COVER.flicker). */
  plane: 0.02,
} as const;

type Arc = NonNullable<ReturnType<typeof arcOf>>;
type Span = [number, number];

/** An arc's angular span about its centre, its start brought within one turn after `ref` (to `slack`, radians). */
function spanOf(arc: Arc, ref: number, slack: number): Span {
  const a = Math.atan2(arc.ends[0][1], arc.ends[0][0]);
  const b = Math.atan2(arc.ends[1][1], arc.ends[1][0]);
  let d = b - a;
  while (d <= -Math.PI) d += 2 * Math.PI;
  while (d > Math.PI) d -= 2 * Math.PI;
  let s = d >= 0 ? a : b;
  while (s < ref - slack) s += 2 * Math.PI;
  while (s >= ref + 2 * Math.PI - slack) s -= 2 * Math.PI;
  return [s, s + Math.abs(d)];
}

/** The spans' union, as stretches in order (spans `slack` apart, radians, meet). */
function union(spans: readonly Span[], slack: number): Span[] {
  const out: Span[] = [];
  for (const [a, b] of [...spans].sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + slack) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Why a course is not kept, or null when it is. */
function judge(
  course: ReadonlyArray<{ p: Placed; arc: Arc }>,
  walls: ReadonlyArray<{ pose: Pose; arc: Arc; top: number; foot: number }>,
  others: readonly Placed[],
  pavedLater: readonly DeclaredFloor[],
  sharedPlaneFlickers: boolean,
): string | null {
  const first = course[0];
  if (!first) return null;
  const meet = JOINT.touch + JOINT.reading;
  const box = drawnBox(poseOf(first.p));
  const [foot, top] = [box.min[1], box.max[1]];
  // the curved run it closes: the curved pieces about its centre under it (their top at its foot) or over it
  const run = walls.filter(
    (w) =>
      Math.hypot(w.arc.cx - first.arc.cx, w.arc.cz - first.arc.cz) <= CURVE_COURSE.centre &&
      (Math.abs(w.top - foot) <= JOINT.sink + meet || Math.abs(w.foot - top) <= meet),
  );
  if (run.length === 0) return "no curved piece beside it";
  const ref = Math.atan2(first.arc.ends[0][1], first.arc.ends[0][0]) - Math.PI;
  // (the slack along the rim, in tiles, as an angle at the course's rim)
  const slack = CURVE_COURSE.ends / Math.max(JOINT.touch, first.arc.r + first.arc.half);
  const runSpan = union(
    run.map((w) => spanOf(w.arc, ref, slack)),
    slack,
  );
  const courseSpan = union(
    course.map((c) => spanOf(c.arc, ref, slack)),
    slack,
  );
  // (one course, its ends meeting, over the whole run and no farther)
  if (courseSpan.length !== 1 || runSpan.length !== 1) return "not one continuous course over one curve";
  const [cs, ce] = courseSpan[0] ?? [0, 0];
  const [rs, re] = runSpan[0] ?? [0, 0];
  if (Math.abs(cs - rs) > slack || Math.abs(ce - re) > slack)
    return "does not cover the curve end to end, or runs past it";
  for (const c of course) {
    if (Math.hypot(c.arc.cx - first.arc.cx, c.arc.cz - first.arc.cz) > CURVE_COURSE.centre)
      return "not on one arc";
    if (Math.abs(drawnBox(poseOf(c.p)).min[1] - foot) > JOINT.touch) return "not at one height";
    // (all along its arc: its rim against each curved piece's face it lies over)
    const rim = c.arc.r + c.arc.half;
    const [a, b] = spanOf(c.arc, ref, slack);
    for (const w of run) {
      const [wa, wb] = spanOf(w.arc, ref, slack);
      const [s, e] = [Math.max(a, wa), Math.min(b, wb)];
      if (e <= s) continue;
      const face = w.arc.r + w.arc.half;
      for (let k = 0; k <= CURVE_COURSE.samples; k++) {
        const t = s + ((e - s) * k) / CURVE_COURSE.samples;
        const px = c.arc.cx + rim * Math.cos(t);
        const pz = c.arc.cz + rim * Math.sin(t);
        const proud = Math.hypot(px - w.arc.cx, pz - w.arc.cz) - face;
        if (proud > CURVE_COURSE_PROUD + meet || proud < -meet) return "stands off the curve's face";
      }
    }
    // (its top in one plane with another piece over it)
    if (sharedPlaneFlickers) {
      const cb = drawnBox(poseOf(c.p));
      const shared = others.some((o) => {
        if (o.piece.variant.wanted === c.p.piece.variant.wanted) return false;
        const ob = drawnBox(poseOf(o));
        if (Math.abs(ob.max[1] - cb.max[1]) > CURVE_COURSE.plane) return false;
        if (Math.min(ob.max[0], cb.max[0]) - Math.max(ob.min[0], cb.min[0]) <= meet) return false;
        if (Math.min(ob.max[2], cb.max[2]) - Math.max(ob.min[2], cb.min[2]) <= meet) return false;
        // (where their plans overlap: a point of the course's own plan inside the other's)
        const xs = [cb.min[0], cb.max[0]];
        const zs = [cb.min[2], cb.max[2]];
        for (let i = 1; i < 8; i++)
          for (let j = 1; j < 8; j++) {
            const x = (xs[0] ?? 0) + (((xs[1] ?? 0) - (xs[0] ?? 0)) * i) / 8;
            const z = (zs[0] ?? 0) + (((zs[1] ?? 0) - (zs[0] ?? 0)) * j) / 8;
            if (planHolds(poseOf(c.p), x, z, -meet) && planHolds(poseOf(o), x, z, -meet)) return true;
          }
        return false;
      });
      if (shared) return "its top shares a plane with another piece over it";
      // (or with a floor the stage paves later at its top: that floor's tiles, where its outline meets the course)
      const paved = pavedLater.some((f) => {
        if (f.paved === undefined || Math.abs(f.y - cb.max[1]) > CURVE_COURSE.plane) return false;
        for (let i = 1; i < 8; i++)
          for (let j = 1; j < 8; j++) {
            const x = cb.min[0] + ((cb.max[0] - cb.min[0]) * i) / 8;
            const z = cb.min[2] + ((cb.max[2] - cb.min[2]) * j) / 8;
            if (planHolds(poseOf(c.p), x, z, -meet) && inPolygon(f.polygon, x, z)) return true;
          }
        return false;
      });
      if (paved) return "its top shares a plane with the floor paved over it";
    }
  }
  return null;
}

/**
 * The parts with every curve's course that is not one whole course (see the header) taken up, in place; how many pieces
 * were taken up, and why each course was.
 */
export function judgeCourses(
  parts: Placed[][],
  sharedPlaneFlickers: boolean,
  pavedLater: readonly DeclaredFloor[] = [],
): { removed: number; why: string[] } {
  const course: Array<{ k: number; i: number; p: Placed; arc: Arc }> = [];
  const walls: Array<{ pose: Pose; arc: Arc; top: number; foot: number }> = [];
  parts.forEach((ps, k) => {
    ps.forEach((p, i) => {
      const pose = poseOf(p);
      const arc = arcOf(pose);
      if (p.curved) {
        if (arc) course.push({ k, i, p, arc });
        return;
      }
      if (arc && shapeOf(pose)?.outline === "curve") {
        const b = drawnBox(pose);
        walls.push({ pose, arc, top: b.max[1], foot: b.min[1] });
      }
    });
  });
  if (course.length === 0) return { removed: 0, why: [] };
  // the courses: pieces at one height about one centre
  const groups: Array<typeof course> = [];
  for (const c of course) {
    const y = drawnBox(poseOf(c.p)).min[1];
    const g = groups.find((h) => {
      const f = h[0];
      return (
        f !== undefined &&
        Math.abs(drawnBox(poseOf(f.p)).min[1] - y) <= JOINT.touch &&
        Math.hypot(f.arc.cx - c.arc.cx, f.arc.cz - c.arc.cz) <= CURVE_COURSE.centre
      );
    });
    if (g) g.push(c);
    else groups.push([c]);
  }
  const drop = new Set<string>();
  const why: string[] = [];
  const all = parts.flat();
  for (const g of groups) {
    const others = all.filter((o) => !g.some((c) => c.p === o));
    const no = judge(g, walls, others, pavedLater, sharedPlaneFlickers);
    if (no === null) continue;
    why.push(no);
    for (const c of g) drop.add(`${String(c.k)},${String(c.i)}`);
  }
  if (drop.size === 0) return { removed: 0, why };
  parts.forEach((ps, k) => {
    parts[k] = ps.filter((_, i) => !drop.has(`${String(k)},${String(i)}`));
  });
  return { removed: drop.size, why };
}
