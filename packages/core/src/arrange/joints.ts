/**
 * The shared joint closer (generator 8, `jointsClosed`; the general rules of the design's §1.6): every stage that lays a
 * surface or a member declares its parts (each piece's `group`: its part's path and role) and passes them through here,
 * so a joint is closed the same way whatever the thing is. It works on pieces and their measured shapes only
 * (palette/pieceShapes.ts: where a piece's drawn shape really ends; palette/kits.ts: which piece of a kit closes which
 * joint), never on a kind of thing, and it adds or moves a piece only where a measured joint is open: a part whose
 * joints already close is returned unchanged.
 *
 *   member   (rule 3) each piece is seated on the previous one's measured end, not its box: where the two pieces'
 *            drawn ends do not meet (along the chain more than `JOINT.touch` apart, or at heights that do not overlap),
 *            the later piece and every one after it move so its end lies in the earlier one's by the joint overlap,
 *            at that end's height;
 *   surface  (rule 1, a) a hole in a run (two pieces of the part in line, the gap between them filled by nothing) is
 *            filled with the kit's own shorter surface pieces of the same height, end to end, where they fit it to
 *            `JOINT.touch`;
 *            (rule 2, a) a slit between a course and the one under it (a piece of the part over another, their drawn
 *            faces apart) is closed with the kit's joint piece for that joint's shape (palette/kits.ts jointBetween),
 *            laid at the fit the kit table lists (sunk as it lists), when the piece's drawn shape then reaches from the
 *            lower course's top to the upper course's foot, to `JOINT.touch` (further, it would stand into the course
 *            over it with faces in one plane: it would flicker).
 *   between  the joints BETWEEN parts of one thing (`partSlits`): a surface's piece standing over another part's (a
 *            surface, a part or a member) with a slit, as a course over a course, open surfaces included. Closed in
 *            the signed order as the pieces' kind allows: the storey pitch is never changed (decisions 2026-12-10), so
 *            first the kit's own joint piece fills it (measured on the lower piece's top, else on the upper's and laid
 *            at its foot; the least proud out of the thing first), laid along the joint's whole run at its pitch; then
 *            a part its stage states free (`PartFreedom`) is set down by less than one module, and said (`spans`).
 *   ways     what the stage keeps clear for walking (`KeptClear`: a port its side is left open for, a doorway, a lane)
 *            is never a joint: a hole in a run there is the thing's opening (not filled, not counted open), and no
 *            rule lays a piece there; verify reads the plan's own ways the same way.
 * A joint no rule closes is left as it is: the build's checks find it with the same readings (`memberBreaks`,
 * `surfaceGaps`, `partSlits`; compile/verify/joints.ts). What the closer did is counted (`JointReport`).
 *
 * Tiles stay on the game's grid: a closed joint's tile is laid where the kit table's fit (on the grid) or the run's own
 * pitch puts it, and the realize net (compile/realize/tileGrid.ts) moves a part's tiles by one vector after.
 */
import { courseFits, jointBetween, kitOf, measuredKit, type CourseShape } from "../palette/kits";
import { fitAllowed, type MeasuredShape } from "../palette/measured";
import { measuredPairGap, measuredShape, solidAcross } from "../palette/pieceShape";
import { SILHOUETTE_GAP } from "../palette/silhouette";
import { maxOf, minOf } from "../util/lists";
import { snapTile, TILE_GRID_ASSUMED, TILE_STEP_ACROSS, TILE_STEP_UP } from "../util/tileGrid";
import { rotateXZ } from "../util/turn";
import {
  MEMBER,
  memberAxis,
  memberJoin,
  runLine,
  seatByMeasure,
  seatOnAxis,
  type MemberReport,
  type SectionsPlaced,
} from "./member";
import { snapYaw, type ArrangePiece, type PieceGroup, type Placed } from "./piece";
import {
  JOINT,
  drawnBox,
  footArea,
  insideSolid,
  overlapXZ,
  planDistance,
  planHolds,
  planIndex,
  poseOf,
  shapeOf,
  slitCovered,
  solidsOf,
  styleMatches,
  steps,
  type Box,
  type DeclaredFloor,
  type HiddenAt,
  type KeptClear,
  type Pose,
} from "./jointsShape";
import { coverSlits, type CoverSlit } from "./jointsCover";
import { judgeCourses } from "./jointsCurve";
import { seatRests, type CarriedAt } from "./jointsSeat";

export type { HiddenAt, KeptClear, Pose } from "./jointsShape";
export type { CarriedAt } from "./jointsSeat";

export { JOINT } from "./jointsShape";

/** What the closer did to one set of parts. */
export interface JointReport extends MemberReport {
  /** Pieces added: kit fillers in run holes, kit joint pieces in course slits, copies set behind slits, band props. */
  added: number;
  /** Of those, the pieces added in joints between parts. */
  between: number;
  /** Of those, the kit's own joint pieces laid in slits (rule 2a). */
  kit: number;
  /** Of those, the courses' own pieces repeated behind a slit (rule 2b). */
  overlaps: number;
  /** The bands of props laid (rule 2c): the two parts' paths (lower, upper) and the band's pieces. */
  bands: Array<{ lower: string; upper: string; pieces: number }>;
  /** The joints closed by overlap (rule 2b), by pair of parts: their paths and the copies laid. */
  overlapped: Array<{ lower: string; upper: string; pieces: number }>;
  /** Joints found open that no rule closed (the checks report them). */
  open: number;
  /** Parts a stage states free, set down onto what carries them (by: the change in their height, tiles). */
  spans: Array<{ part: string; by: number }>;
  /** Resting or hanging props seated on what carries them (arrange/jointsSeat.ts). */
  rested: number;
  /** Resting or hanging tiles just short of what carries them, left (a tile moves in grid steps only). */
  short: number;
}

export const noJointReport = (): JointReport => ({
  seated: 0,
  added: 0,
  between: 0,
  kit: 0,
  overlaps: 0,
  bands: [],
  overlapped: [],
  open: 0,
  offAxis: 0,
  stepped: 0,
  spans: [],
  rested: 0,
  short: 0,
});

/** A piece of a kit by its asset id, as the calling stage can supply it (its palettes), or null. */
export type PieceByAsset = (asset: string) => ArrangePiece | null;

type Side = "N" | "E" | "S" | "W";

/** The own side of a piece turned `yaw` that faces the direction (dx, dz). */
function sideFacing(yaw: number, dx: number, dz: number): Side {
  const own = rotateXZ(dx, dz, -yaw);
  return Math.abs(own.x) >= Math.abs(own.z) ? (own.x >= 0 ? "E" : "W") : own.z >= 0 ? "N" : "S";
}

/**
 * Where a piece's drawn shape ends on its side facing (dx, dz): the middle of that end (its height the middle of the
 * end's lowest and highest point), the end's height range and its extent across. Undefined for a piece never measured.
 */
function endOf(
  p: Pose,
  dx: number,
  dz: number,
): { x: number; y: number; z: number; lo: number; hi: number; across: number } | undefined {
  const s = shapeOf(p);
  if (!s) return undefined;
  const side = sideFacing(p.yaw, dx, dz);
  const [lo, hi, from, to] = s.ends[side];
  const v = s.visible;
  const mid = (from + to) / 2;
  const [ox, oz] =
    side === "E" ? [v[3], mid] : side === "W" ? [v[0], mid] : side === "N" ? [mid, v[5]] : [mid, v[2]];
  const r = rotateXZ(ox, oz, p.yaw);
  return {
    x: p.x + r.x,
    y: p.y + (lo + hi) / 2,
    z: p.z + r.z,
    lo: p.y + lo,
    hi: p.y + hi,
    across: to - from,
  };
}

/** A piece's longest drawn side seen from above. */
function extentOf(p: Pose): number {
  const b = drawnBox(p);
  return Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]);
}

/**
 * How the measured ends of two consecutive pieces of a member meet: the move that seats `b`'s end in `a`'s (along the
 * chain by the joint overlap, up to that end's height), and the gap they leave now (the larger of the gap along the
 * chain and the height between the two ends' ranges; 0 when they meet). Undefined when they are not neighbours or
 * either is not measured.
 */
export function memberJoint(
  a: Pose,
  b: Pose,
): { gap: number; move: readonly [number, number, number] } | undefined {
  const ux = b.x - a.x;
  const uz = b.z - a.z;
  const len = Math.hypot(ux, uz);
  if (len < 1e-6 || len > JOINT.reach + Math.max(extentOf(a), extentOf(b))) return undefined;
  const [nx, nz] = [ux / len, uz / len];
  const ea = endOf(a, nx, nz);
  const eb = endOf(b, -nx, -nz);
  if (!ea || !eb) return undefined;
  const along = (eb.x - ea.x) * nx + (eb.z - ea.z) * nz;
  const apart = Math.max(eb.lo - ea.hi, ea.lo - eb.hi, 0);
  const meets = along <= JOINT.touch && eb.lo < ea.hi - JOINT.touch && ea.lo < eb.hi - JOINT.touch;
  const overlap = Math.max(JOINT.overlapMin, JOINT.overlapShare * Math.min(ea.across, eb.across));
  const d = -(along + overlap);
  return { gap: meets ? 0 : Math.max(along, apart, JOINT.touch + 1e-9), move: [nx * d, ea.y - eb.y, nz * d] };
}

/** What is wrong with a member's join: its sections apart, off one line, or stepped thicker without being buried. */
export type MemberFault = "apart" | "off axis" | "stepped";

/** A break in a member: between its pieces `i` and `j`, `gap` wide. */
export interface MemberBreak {
  readonly i: number;
  readonly j: number;
  readonly gap: number;
  readonly fault: MemberFault;
}

/** A placed piece as the measured pair readings take it. */
const placedPose = (p: Pose) => ({
  asset: p.asset,
  geom: p.geom,
  pose: { turn: p.yaw, at: { x: p.x, y: p.y, z: p.z } },
});

/** Do pieces `i` and `j` touch by their measured silhouettes? Null when they are near and the pair is not measured. */
function touchReading(
  poses: readonly Pose[],
  boxes: readonly Box[],
): (i: number, j: number) => boolean | null {
  return (i, j) => {
    const [p, q, bi, bj] = [poses[i], poses[j], boxes[i], boxes[j]];
    if (!p || !q || !bi || !bj || boxGap(bi, bj) > CONTACT_REACH) return false;
    const g = measuredPairGap(placedPose(p), placedPose(q), 2 * SILHOUETTE_GAP.touch, SILHOUETTE_GAP.touch);
    return g.measured ? g.gap <= SILHOUETTE_GAP.touch : null;
  };
}

/**
 * The breaks of a member read on its own line, bent, turned or rising. Two neighbours of a straight stretch with nothing
 * between their ends are a break; every other piece must be joined to the rest by contact, whatever way the line turns
 * there, so each part of it that touches no other is one break, where it leaves the piece laid before it. Pieces near
 * each other whose shapes the tables cannot measure as a pair count as joined, but for the gap between two ends in line.
 */
export function ownLineBreaks(poses: readonly Pose[]): MemberBreak[] {
  const out: MemberBreak[] = [];
  const boxes = poses.map(drawnBox);
  const touching = touchReading(poses, boxes);
  const index = planIndex(boxes);
  const near = (b: Box, by: number): number[] =>
    index(b.min[0] - by, b.min[2] - by, b.max[0] + by, b.max[2] + by).filter(
      (k) => boxGap(b, boxes[k] ?? b) <= by,
    );
  // each piece's part of the member, named by the part's first piece
  const part = poses.map((_, k) => k);
  const join = (i: number, j: number): void => {
    const [a = i, b = j] = [part[i], part[j]];
    if (a !== b) part.forEach((p, k) => p === Math.max(a, b) && (part[k] = Math.min(a, b)));
  };
  for (const line of straightStretches(poses, boxes))
    for (const [n, j] of line.entries()) {
      const i = line[n - 1];
      const [a, b] = [poses[i ?? -1], poses[j]];
      if (i === undefined || !a || !b || touching(i, j) === true) continue;
      const m = memberJoin(a, b);
      if (!m || m.along <= MEMBER.touch) continue;
      const between = near(boxBetween(a, b), MEMBER.touch);
      const reached = new Set([i]);
      for (const k of reached)
        for (const c of between) if (c !== j && touching(k, c) !== false) reached.add(c);
      if ([...reached].some((k) => k !== i && touching(k, j) !== false)) continue;
      out.push({ i: Math.min(i, j), j: Math.max(i, j), gap: m.along, fault: "apart" });
      // (a break said here is said once: the two are read as joined on)
      join(i, j);
    }
  boxes.forEach((box, i) => {
    for (const j of near(box, CONTACT_REACH)) if (part[i] !== part[j] && touching(i, j) !== false) join(i, j);
  });
  for (const [k, b] of poses.entries()) {
    const [a, ba, bb] = [poses[k - 1], boxes[k - 1], boxes[k]];
    if (part[k] !== k || !a || !ba || !bb) continue;
    const g = measuredPairGap(placedPose(a), placedPose(b), CONTACT_REACH);
    const gap = g.measured && Number.isFinite(g.gap) ? g.gap : boxGap(ba, bb);
    out.push({ i: k - 1, j: k, gap, fault: "apart" });
  }
  return out.sort((p, q) => p.j - q.j);
}

/**
 * The straight stretches of a member's pieces: those written one after another on one axis, sorted along it, so it makes
 * no difference in which order they were written (both ends first, then the middle).
 */
function straightStretches(poses: readonly Pose[], boxes: readonly Box[]): number[][] {
  const lines: number[][] = [];
  for (const [k, b] of poses.entries()) {
    const m = k > 0 ? memberJoin(poses[k - 1] ?? b, b) : undefined;
    if (m && Math.max(m.offset, m.offAxis) <= MEMBER.touch) lines[lines.length - 1]?.push(k);
    else lines.push([k]);
  }
  return lines.map((line) => {
    const mid = (k: number): number[] => (boxes[k]?.min ?? []).map((v, n) => v + (boxes[k]?.max[n] ?? v));
    const from = mid(line[0] ?? 0);
    const way = mid(line[1] ?? 0).map((v, n) => v - (from[n] ?? 0));
    const along = new Map(line.map((k) => [k, mid(k).reduce((s, v, n) => s + v * (way[n] ?? 0), 0)]));
    return line.sort((i, j) => (along.get(i) ?? 0) - (along.get(j) ?? 0));
  });
}

/** The box between the two facing ends of pieces in line. */
function boxBetween(a: Pose, b: Pose): Box {
  const head = memberAxis(a, [b.x, b.y + b.geom.size.y / 2, b.z], true)?.head ?? [a.x, a.y, a.z];
  const start = memberAxis(b, head)?.start ?? head;
  return {
    min: [Math.min(head[0], start[0]), Math.min(head[1], start[1]), Math.min(head[2], start[2])],
    max: [Math.max(head[0], start[0]), Math.max(head[1], start[1]), Math.max(head[2], start[2])],
  };
}

/** Two sections' axes this near parallel, and a step between them this near along them, are end to end (cos 30°). */
const IN_LINE = Math.cos(Math.PI / 6);

/**
 * The consecutive pieces of a member that do not read as one, its ends compared like with like: two sections laid end to
 * end (their axes parallel and the step between their middles along them) that are apart along the axis (the gap), off
 * the previous section's line (how far its far end stands off), or thicker at its near end than the previous section
 * where it meets it (by how much), read on one axis (arrange/member.ts) as the closer seats them. Sections that are not
 * end to end (a run of rungs side by side, a rung against a rail across it) are joined by contact, not by a line: such
 * a section that touches no other piece of the member by their measured silhouettes is one finding, `apart`, at the
 * nearest; one that touches one is whole (compile/verify/joints.ts reads it so).
 */
export function memberBreaks(
  poses: readonly Pose[],
  /**
   * A member whose every piece must lie end to end on one line (an assembly's: its author wrote or chose a member,
   * a chain of sections): a piece joined only by contact is off its line, `off axis`, by its middle's distance from
   * the line of the member's first piece. Absent: sections joined by contact are whole (a maker's rungs).
   */
  oneLine = false,
): MemberBreak[] {
  const out: MemberBreak[] = [];
  // one line: read as the closer reads a member placed by measure (arrange/member.ts runLine), every section's near end
  // on the foot's measured axis, and its joints apart or stepped as below
  const run = oneLine ? runLine(poses) : undefined;
  const lined = new Set<number>();
  const way = poses.map((p) => {
    const centre: [number, number, number] = [p.x, p.y + p.geom.size.y / 2, p.z];
    const ax = memberAxis(p, [centre[0] + 1e3, centre[1], centre[2]]);
    if (!ax || ax.length < 1e-6) return undefined;
    const d = ax.head.map((v, k) => (v - (ax.start[k] ?? 0)) / ax.length) as [number, number, number];
    const mid = ax.head.map((v, k) => (v + (ax.start[k] ?? 0)) / 2) as [number, number, number];
    return { d, mid };
  });
  for (let k = 1; k < poses.length; k++) {
    const a = poses[k - 1];
    const b = poses[k];
    const wa = way[k - 1];
    const wb = way[k];
    if (!a || !b || !wa || !wb) continue;
    // (like with like: end to end, else not a join of this line)
    const step = wb.mid.map((v, n) => v - (wa.mid[n] ?? 0));
    const len = Math.hypot(...step);
    const dot = (u: readonly number[], v: readonly number[]) => u.reduce((s, x, n) => s + x * (v[n] ?? 0), 0);
    if (Math.abs(dot(wa.d, wb.d)) < IN_LINE || len < 1e-6 || Math.abs(dot(step, wa.d)) / len < IN_LINE)
      continue;
    lined.add(k - 1);
    lined.add(k);
    const m = memberJoin(a, b, poses[k - 2]);
    if (!m) continue;
    const t = MEMBER.touch;
    // (each section's own reading on the run's line, never one that grows with its distance from the foot)
    const off = run
      ? Math.max(run.off[k - 1] ?? 0, run.turn[k] ?? 0, k === 1 ? (run.turn[0] ?? 0) : 0)
      : undefined;
    if (off !== undefined && off > t) out.push({ i: 0, j: k, gap: off, fault: "off axis" });
    else if (m.along > t) out.push({ i: k - 1, j: k, gap: m.along, fault: "apart" });
    else if (run) {
      if (m.stepped > t) out.push({ i: k - 1, j: k, gap: m.stepped, fault: "stepped" });
    } else if (Math.max(m.offset, m.offAxis) > t)
      out.push({ i: k - 1, j: k, gap: Math.max(m.offset, m.offAxis), fault: "off axis" });
    else if (m.stepped > t) out.push({ i: k - 1, j: k, gap: m.stepped, fault: "stepped" });
  }
  // sections joined by contact only must reach, touch by touch, the member's line or its foot (the first piece): two
  // rungs touching each other off the rails are still apart
  if (poses.length < 2) return out;
  if (oneLine) {
    const base = way[0];
    for (let i = 1; i < poses.length; i++) {
      if (lined.has(i) && lined.has(0)) continue;
      const w = way[i];
      const gap =
        base && w
          ? Math.hypot(
              ...w.mid.map((v, n) => {
                const rel = w.mid.map((m, k) => m - (base.mid[k] ?? 0));
                const t = rel.reduce((s, x, k) => s + x * (base.d[k] ?? 0), 0);
                return v - (base.mid[n] ?? 0) - t * (base.d[n] ?? 0);
              }),
            )
          : 0;
      out.push({ i: 0, j: i, gap, fault: "off axis" });
    }
    return out;
  }
  const boxes = poses.map(drawnBox);
  const touching = touchReading(poses, boxes);
  const held = new Set<number>([0, ...lined]);
  const loose = poses.map((_, i) => i).filter((i) => !held.has(i));
  let grew = true;
  while (grew) {
    grew = false;
    for (const i of loose) {
      if (held.has(i)) continue;
      for (const j of held) {
        const t = touching(i, j);
        if (t === null) return out;
        if (t) {
          held.add(i);
          grew = true;
          break;
        }
      }
    }
  }
  // each piece still loose: one finding, at the nearest piece that holds
  for (const i of loose) {
    if (held.has(i)) continue;
    const p = poses[i];
    const bi = boxes[i];
    if (!p || !bi) continue;
    let best: { j: number; gap: number } | null = null;
    for (const j of held) {
      const q = poses[j];
      const bj = boxes[j];
      if (!q || !bj || boxGap(bi, bj) > CONTACT_REACH) continue;
      const g = measuredPairGap(placedPose(p), placedPose(q), CONTACT_REACH);
      if (g.measured && (!best || g.gap < best.gap)) best = { j, gap: g.gap };
    }
    out.push({ i, j: best?.j ?? 0, gap: best?.gap ?? CONTACT_REACH, fault: "apart" });
  }
  return out;
}

/** A section joined by contact is read against the member's pieces whose boxes come this near (tiles). */
const CONTACT_REACH = 0.5;

const boxGap = (a: Box, b: Box): number =>
  Math.hypot(
    Math.max(a.min[0] - b.max[0], b.min[0] - a.max[0], 0),
    Math.max(a.min[1] - b.max[1], b.min[1] - a.max[1], 0),
    Math.max(a.min[2] - b.max[2], b.min[2] - a.max[2], 0),
  );

/** Rule 3 over a member's pieces, in the order the stage laid them: one axis, its foot kept (arrange/member.ts). */
export function seatMember(
  pieces: readonly Placed[],
  report: JointReport,
  placedBy: SectionsPlaced = "box",
): Placed[] {
  return placedBy === "measure" ? seatByMeasure(pieces, report) : seatOnAxis(pieces, report);
}

/**
 * The joint shapes a course over a surface piece closes, by the piece's measured outline, the run's own shape first: a
 * straight run's; a corner's outer faces, then its inner; a curve's convex face, then its concave (the kit table lists
 * a fit per shape where it measured one).
 */
function courseShapes(s: MeasuredShape): CourseShape[] {
  if (s.outline === "straight") return ["straight"];
  if (s.outline === "corner") return ["outer", "inner"];
  if (s.outline === "curve") return ["curve", "inner"];
  return [];
}

/** An open joint of a surface: a slit under a course (`i` under `j`) or a hole in a run beyond `i`'s end toward `j`. */
export interface SurfaceGap {
  readonly kind: "slit" | "hole";
  readonly i: number;
  readonly j: number;
  /** Its size (tiles): the slit's height, the hole's length between the run's end and the next piece. */
  readonly gap: number;
  /** For a hole: where the run's end is and which way it runs (to lay a filler from). */
  readonly end?: { readonly x: number; readonly z: number; readonly ux: number; readonly uz: number };
}

/**
 * The open joints of a surface's pieces (see the header): for each piece, the lowest piece of the surface over its
 * top with a slit between them, and, along a straight piece's run, the nearest piece of the surface beyond either end
 * at its heights, with a hole between them. Each joint once. `others`: the rest of the thing's pieces, which may close
 * a slit (a band of trim another part lays over the joint) but bound none. `clear`: where the stage keeps a way through
 * (KeptClear); a hole whose span lies there is the thing's opening (a port, a doorway), not a joint.
 */
export function surfaceGaps(
  poses: readonly Pose[],
  others: readonly Pose[] = [],
  clear?: KeptClear,
): SurfaceGap[] {
  const out: SurfaceGap[] = [];
  const boxes = poses.map(drawnBox);
  const seen = new Set<string>();
  const near = planIndex(boxes);
  const nearOthers = planIndex(others.map(drawnBox));
  poses.forEach((a, i) => {
    const sa = shapeOf(a);
    const ba = boxes[i];
    if (!sa || !ba) return;
    let over: { j: number; slit: number } | null = null;
    // (only the boxes over its plan can lie over it or fill its slit)
    const above = near(ba.min[0], ba.min[2], ba.max[0], ba.max[2]);
    above.forEach((j) => {
      const bb = boxes[j];
      if (j === i || !bb) return;
      const ox = Math.min(ba.max[0], bb.max[0]) - Math.max(ba.min[0], bb.min[0]);
      const oz = Math.min(ba.max[2], bb.max[2]) - Math.max(ba.min[2], bb.min[2]);
      const small = Math.min(
        (ba.max[0] - ba.min[0]) * (ba.max[2] - ba.min[2]),
        (bb.max[0] - bb.min[0]) * (bb.max[2] - bb.min[2]),
      );
      if (ox <= 0 || oz <= 0 || ox * oz < 0.5 * small) return;
      const slit = bb.min[1] - ba.max[1];
      if (slit < -JOINT.touch) return;
      if (!over || slit < over.slit) over = { j, slit };
    });
    const o = over as { j: number; slit: number } | null;
    // (pieces of the surface standing in the slit, or against it, all along most of its run, from the course's top to
    // the next course's foot, close it: a joint piece, a band, a course repeated behind it; jointsShape.ts slitCovered)
    const ub = o ? boxes[o.j] : undefined;
    const up = o ? poses[o.j] : undefined;
    const region = ub ? overlapXZ(ba, ub) : null;
    if (
      o &&
      up &&
      region &&
      o.slit > JOINT.touch &&
      o.slit <= JOINT.slit &&
      !slitCovered(
        up,
        ba.max[1],
        ba.max[1] + o.slit,
        region,
        [
          ...near(region.x0, region.z0, region.x1, region.z1).flatMap((k) =>
            k === i || k === o.j ? [] : poses[k] ? [poses[k]] : [],
          ),
          ...nearOthers(region.x0, region.z0, region.x1, region.z1).flatMap((k) =>
            others[k] ? [others[k]] : [],
          ),
        ],
        a,
      )
    )
      out.push({ kind: "slit", i, j: o.j, gap: o.slit });
    // (a hole in a run: along a straight piece laid on a quarter turn)
    if (sa.outline !== "straight" || ((a.yaw % 90) + 90) % 90 !== 0) return;
    const g = a.geom.size;
    const alongX = g.x >= g.z;
    const half = (alongX ? g.x : g.z) / 2;
    for (const sign of [1, -1]) {
      const own = alongX ? rotateXZ(sign, 0, a.yaw) : rotateXZ(0, sign, a.yaw);
      const [ux, uz] = [Math.round(own.x), Math.round(own.z)];
      // (from the collider's end, where a piece laid on the run's pitch would start)
      const ex = a.x + ux * half;
      const ez = a.z + uz * half;
      let hole: { gap: number; j: number } | null = null;
      const run = { spanned: false };
      // (a box on the line within reach of the end meets the square of that reach about it)
      near(ex - JOINT.reach, ez - JOINT.reach, ex + JOINT.reach, ez + JOINT.reach).forEach((j) => {
        const bb = boxes[j];
        if (j === i || !bb) return;
        // (a straight piece across this run's line is another run's, across the way: not this run's next piece)
        const pb = poses[j];
        if (pb && crossRun(a, pb)) return;
        if (bb.max[1] < ba.min[1] + JOINT.touch || bb.min[1] > ba.max[1] - JOINT.touch) return;
        const onLine =
          ux !== 0
            ? ez > bb.min[2] + JOINT.touch && ez < bb.max[2] - JOINT.touch
            : ex > bb.min[0] + JOINT.touch && ex < bb.max[0] - JOINT.touch;
        const near =
          ux > 0 ? bb.min[0] - ex : ux < 0 ? ex - bb.max[0] : uz > 0 ? bb.min[2] - ez : ez - bb.max[2];
        // (a piece of the run stepped over this one's end, reaching on past it: the run goes on, no hole there)
        const past =
          ux > 0 ? bb.max[0] - ex : ux < 0 ? ex - bb.min[0] : uz > 0 ? bb.max[2] - ez : ez - bb.min[2];
        if (onLine && near < -JOINT.touch && past > JOINT.touch) run.spanned = true;
        if (!onLine || near < -JOINT.touch || near > JOINT.reach) return;
        if (!hole || near < hole.gap) hole = { gap: near, j };
      });
      const h = hole as { gap: number; j: number } | null;
      if (run.spanned || !h || h.gap <= JOINT.touch) continue;
      const pair = `${String(Math.min(i, h.j))},${String(Math.max(i, h.j))}`;
      if (seen.has(pair)) continue;
      seen.add(pair);
      // (the hole's span: from the run's end to the next piece, as thick and as tall as the run's piece)
      if (clear && clear(holeBox(ba, ex, ez, ux, uz, h.gap))) continue;
      out.push({ kind: "hole", i, j: h.j, gap: h.gap, end: { x: ex, z: ez, ux, uz } });
    }
  });
  return out;
}

/**
 * Does straight piece `b` run square across straight piece `a`'s run (both on quarter turns, their long ways at right
 * angles)? Then it is not the next piece of `a`'s run: a gap between them is the way across, not a hole in the run.
 */
function crossRun(a: Pose, b: Pose): boolean {
  const sb = shapeOf(b);
  if (sb?.outline !== "straight" || ((b.yaw % 90) + 90) % 90 !== 0) return false;
  const along = (p: Pose): number => {
    const g = p.geom.size;
    const own = g.x >= g.z ? 0 : 90;
    return ((Math.round((p.yaw + own) / 90) % 2) + 2) % 2;
  };
  return along(a) !== along(b);
}

/** The span of a run's hole: from its end (ex, ez) along (ux, uz) by `gap`, as thick and as tall as box `b`. */
function holeBox(b: Box, ex: number, ez: number, ux: number, uz: number, gap: number): Box {
  const [x0, x1] =
    ux === 0 ? [b.min[0], b.max[0]] : [Math.min(ex, ex + ux * gap), Math.max(ex, ex + ux * gap)];
  const [z0, z1] =
    uz === 0 ? [b.min[2], b.max[2]] : [Math.min(ez, ez + uz * gap), Math.max(ez, ez + uz * gap)];
  return { min: [x0, b.min[1], z0], max: [x1, b.max[1], z1] };
}

/** Does the stage keep clear what piece `p` would take (KeptClear on its drawn box)? */
const takesClear = (p: Placed, clear: KeptClear | undefined): boolean =>
  !!clear && clear(drawnBox(poseOf(p)));

/**
 * Rules 1a and 2a over one surface part (see the header): the part's pieces and the ones added to fill its run holes
 * and close its course slits, from the kit of the pieces each joint is on. `pieceFor` supplies a kit's piece by asset.
 * `later`: a slit no kit piece closes is left for the later steps (closeJoints), not counted open here. `clear`: where
 * the stage keeps a way through (KeptClear): a hole there is the thing's opening, and nothing is laid there.
 */
export function closeSurface(
  pieces: readonly Placed[],
  pieceFor: PieceByAsset,
  report: JointReport,
  later = false,
  clear?: KeptClear,
): Placed[] {
  const added: Placed[] = [];
  const group = pieces[0]?.group;
  const withGroup = (p: Placed): Placed => (group ? { ...p, group } : p);
  for (const gap of surfaceGaps(pieces.map(poseOf), [], clear)) {
    const a = pieces[gap.i];
    const b = pieces[gap.j];
    if (!a || !b) continue;
    const fit = gap.kind === "slit" ? courseJoint(a, b, pieceFor) : runFill(a, gap, pieceFor);
    const laid = fit.some((p) => takesClear(p, clear)) ? [] : fit;
    if (laid.length === 0) {
      if (!(later && gap.kind === "slit")) report.open++;
      continue;
    }
    for (const p of laid) added.push(withGroup(p));
    report.added += laid.length;
    if (gap.kind === "slit") report.kit += laid.length;
  }
  return [...pieces, ...added];
}

/**
 * The kit's joint piece that fills the slit between `a` and the course `b` over it, at its listed fit. A curve's course
 * piece is never laid here: it goes through the same laying test as every joint piece between parts (`closeBetween`).
 */
function courseJoint(a: Placed, b: Placed, pieceFor: PieceByAsset): Placed[] {
  return courseCandidates(a, b, pieceFor)
    .filter((c) => !c.curved)
    .slice(0, 1)
    .map((c) => c.p);
}

/** Every listed fit of the kit's joint pieces in the slit between `a` and the course `b` over it, best first. */
function courseCandidates(
  a: Placed,
  b: Placed,
  pieceFor: PieceByAsset,
): Array<{ readonly p: Placed; readonly proud: number; readonly curved: boolean }> {
  const sa = shapeOf(poseOf(a));
  const sb = shapeOf(poseOf(b));
  if (!sa || !sb || ((a.yaw % 90) + 90) % 90 !== 0) return [];
  const out: Array<{ p: Placed; proud: number; curved: boolean }> = [];
  const fits = courseShapes(sa).flatMap((shape) =>
    (jointBetween(a.piece.variant.wanted, b.piece.variant.wanted, shape) ?? []).map((fit) => ({
      ...fit,
      shape,
    })),
  );
  const top = a.y + sa.visible[4];
  const under = b.y + sb.visible[1];
  for (const fit of fits) {
    const piece = pieceFor(fit.piece);
    const m = piece ? measuredShape(piece.variant.wanted, piece.variant.geom) : undefined;
    // (the fit's measured gap within what the piece may stand: palette/measured.ts fitAllowed)
    if (!piece || !m || !fitAllowed(fit.shape, m, fit.measuredGap)) continue;
    // laid where the kit table lists it (sunk into the course under it by its `sunk`), its drawn shape must reach from
    // that course's top to the next course's foot, and stop there (further into it, its faces would lie in that
    // course's and flicker)
    const foot = a.y + fit.offset[1] + m.visible[1];
    const head = foot + m.visible[4] - m.visible[1];
    if (foot > top + JOINT.touch || Math.abs(head - under) > JOINT.touch) continue;
    const r = rotateXZ(fit.offset[0], fit.offset[2], a.yaw);
    // (a true-arc piece on a curve: a course piece, judged as a whole course round it: closeJoints)
    const curved = fit.shape === "curve" && m.rounded !== undefined;
    const p: Placed = {
      piece,
      x: a.x + r.x,
      y: a.y + fit.offset[1],
      z: a.z + r.z,
      yaw: snapYaw(a.yaw + fit.turn),
    };
    out.push({ p, proud: Math.max(0, fit.gap), curved });
  }
  return out;
}

/**
 * The kit's own shorter surface pieces of `a`'s height that fill a run's hole, longest first, end to end from the run's
 * end, to JOINT.touch; none when they cannot (no kit, no shorter piece, or a remainder).
 */
function runFill(a: Placed, gap: SurfaceGap, pieceFor: PieceByAsset): Placed[] {
  const kit = kitOf(a.piece.variant.wanted);
  const k = kit === undefined ? undefined : measuredKit(kit);
  if (!k || k.leaf || !gap.end) return [];
  const height = a.piece.variant.geom.size.y;
  const pool = k.surfaces.straight
    .map((id) => pieceFor(id))
    .filter((p): p is ArrangePiece => p !== null && Math.abs(p.variant.geom.size.y - height) <= JOINT.touch)
    .filter((p) => p.variant.geom.size.x >= p.variant.geom.size.z)
    .sort(
      (p, q) =>
        q.variant.geom.size.x - p.variant.geom.size.x || (p.variant.wanted < q.variant.wanted ? -1 : 1),
    );
  const fill: ArrangePiece[] = [];
  let left = gap.gap;
  while (left > JOINT.touch) {
    const p = pool.find((q) => q.variant.geom.size.x <= left + JOINT.touch);
    if (!p) return [];
    fill.push(p);
    left -= p.variant.geom.size.x;
  }
  const { x, z, ux, uz } = gap.end;
  const g = a.piece.variant.geom.size;
  // (the filler's own x along the run)
  const yaw = snapYaw(g.x >= g.z ? a.yaw : a.yaw - 90);
  let at = 0;
  return fill.map((piece) => {
    const len = piece.variant.geom.size.x;
    const p: Placed = { piece, x: x + ux * (at + len / 2), y: a.y, z: z + uz * (at + len / 2), yaw };
    at += len;
    return p;
  });
}

/**
 * A joint between two parts: a piece of one part (`lower`, [part, piece] in the parts as given) under a piece of
 * another (`upper`), its drawn foot `gap` above the lower one's drawn top with nothing filling the slit between them.
 */
export interface PartSlit {
  readonly lower: readonly [part: number, piece: number];
  readonly upper: readonly [part: number, piece: number];
  readonly gap: number;
  /** The lower piece's drawn top and the upper one's drawn foot (the slit between them). */
  readonly top: number;
  readonly foot: number;
  /** Where the two meet seen from above (the slit's plan). */
  readonly region: { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number };
}

/**
 * What a part is to the joints between parts: `upper` a surface (it must reach what it stands over), else only a
 * lower. `open`: its own gaps are by design (the spaces between its bars or balusters, and the bays between the
 * supports that carry it, `partSlits`); its seat is not excused: a stretch of it lifted off the part under it with
 * nothing carrying it is a joint like any other.
 */
export interface PartView {
  readonly poses: readonly Pose[];
  /** Its pieces may stand on another part with a slit to close (a surface); else they only carry others. */
  readonly upper: boolean;
  /** A surface meant to have gaps (PieceGroup.open). */
  readonly open?: boolean;
}

/** A part's view for the joints between parts (see PartView). */
export const partView = (poses: readonly Pose[], group: PieceGroup | undefined): PartView => ({
  poses,
  upper: group?.role === "surface",
  ...(group?.open === true ? { open: true } : {}),
});

/**
 * Is a slit under a piece of an open part (`u`, over `top`..`foot`) a bay between the supports that carry it, by
 * design? The supports are pieces of the thing standing on its line through the slit (from the lower part's top to
 * its foot or past: posts, balusters, feet); the slit is a bay when a support stands on either side of it along the
 * run, its own two no farther apart than the span the run bridges (its most common support spacing, the wider on a
 * tie, at least the piece's length). Past the last support, or between supports farther apart, it is lifted.
 */
function inBay(
  u: Box,
  top: number,
  foot: number,
  flat: ReadonlyArray<{ box: Box }>,
  near: (x0: number, z0: number, x1: number, z1: number) => number[],
): boolean {
  const ax: 0 | 2 = u.max[0] - u.min[0] >= u.max[2] - u.min[2] ? 0 : 2;
  const perp: 0 | 2 = ax === 0 ? 2 : 0;
  const reach = JOINT.reach * 4;
  const [x0, x1] = ax === 0 ? [u.min[0] - reach, u.max[0] + reach] : [u.min[0], u.max[0]];
  const [z0, z1] = ax === 2 ? [u.min[2] - reach, u.max[2] + reach] : [u.min[2], u.max[2]];
  const supports: Box[] = [];
  for (const n of near(x0, z0, x1, z1)) {
    const b = flat[n]?.box;
    if (!b || b === u) continue;
    if (Math.min(b.max[perp], u.max[perp]) - Math.max(b.min[perp], u.min[perp]) <= JOINT.touch) continue;
    if (b.min[1] > top + JOINT.touch || b.max[1] < foot - JOINT.touch) continue;
    // (a support is narrow along the run: a course under the whole stretch is the lower part, not a support)
    if (b.max[ax] - b.min[ax] > (u.max[ax] - u.min[ax]) / 2) continue;
    supports.push(b);
  }
  if (supports.length < 2) return false;
  const mid = (b: Box): number => (b.min[ax] + b.max[ax]) / 2;
  supports.sort((p, q) => mid(p) - mid(q));
  const at = supports.map(mid);
  const c = (u.min[ax] + u.max[ax]) / 2;
  const leftBox = supports.filter((b) => mid(b) <= c).at(-1);
  const rightBox = supports.find((b) => mid(b) >= c);
  // (past the last support: lifted)
  if (!leftBox || !rightBox) return false;
  // a piece that itself reaches from one support to the other spans its bay, however wide (a gate's wider bay)
  if (u.min[ax] <= leftBox.max[ax] + JOINT.touch && u.max[ax] >= rightBox.min[ax] - JOINT.touch) return true;
  const left = mid(leftBox);
  const right = mid(rightBox);
  // the span the run is laid to bridge: its most common spacing between supports (ties: the wider), never less than
  // the piece's own length; this bay is its design when its own two supports are no farther apart
  const counts = new Map<number, number>();
  for (const [k, v] of at.slice(1).entries()) {
    const d = v - (at[k] ?? v);
    if (d <= JOINT.touch) continue;
    const key = Math.round(d / SPAN_STEP);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let span = 0;
  let most = 0;
  for (const [key, n] of counts)
    if (n > most || (n === most && key * SPAN_STEP > span)) [span, most] = [key * SPAN_STEP, n];
  span = Math.max(span, u.max[ax] - u.min[ax]);
  return right - left <= span + JOINT.touch;
}

/** Support spacings this near count as one (tiles: a grid step across). */
const SPAN_STEP = 0.5;

/**
 * The joints between parts (the design's §1.6 joints, read between the parts of one thing as within one): for each
 * piece of an upper part, the piece nearest under its foot among all the parts given (over at least half of the smaller
 * one's footprint, as a course over a course); where that piece is another part's and the two stand apart by more than
 * `JOINT.touch` and at most `JOINT.slit`, with no piece of the parts standing in the slit over at least half of where
 * the two meet, it is an open joint. A piece that stands on its own part, or on another part's within the touch, has
 * none; nor has a piece of an open part in a bay between the supports that carry it (`inBay`: its gaps are its
 * design). An open part lifted off what is under it where nothing carries it is a joint like any other. The closer
 * and the build's check read the same (compile/verify/joints.ts). `others`: the rest of the thing's pieces (parts of no
 * joint: trim, dressing), which may close a slit but bound none.
 */
export function partSlits(parts: readonly PartView[], others: readonly Pose[] = []): PartSlit[] {
  const nearOthers = planIndex(others.map(drawnBox));
  const flat: Array<{ k: number; i: number; box: Box }> = [];
  // (at any turn: a curve of props is facets turned 15° at a time)
  parts.forEach((part, k) => {
    part.poses.forEach((p, i) => {
      if (shapeOf(p)) flat.push({ k, i, box: drawnBox(p) });
    });
  });
  const out: PartSlit[] = [];
  const near = planIndex(flat.map((f) => f.box));
  const around = (b: Box) =>
    near(b.min[0], b.min[2], b.max[0], b.max[2]).flatMap((n) => (flat[n] ? [flat[n]] : []));
  for (const u of flat) {
    if (!parts[u.k]?.upper) continue;
    let best: {
      l: (typeof flat)[number];
      slit: number;
      o: NonNullable<ReturnType<typeof overlapXZ>>;
    } | null = null;
    const local = around(u.box);
    for (const l of local) {
      if (l === u) continue;
      const o = overlapXZ(l.box, u.box);
      if (!o || o.area < 0.5 * Math.min(footArea(l.box), footArea(u.box))) continue;
      const slit = u.box.min[1] - l.box.max[1];
      // (a piece reaching above the foot stands beside it or over it, not under it)
      if (slit < -JOINT.touch) continue;
      if (!best || slit < best.slit) best = { l, slit, o };
    }
    if (!best || best.l.k === u.k || best.slit <= JOINT.touch || best.slit > JOINT.slit) continue;
    const { l, o } = best;
    const top = l.box.max[1];
    const foot = u.box.min[1];
    // filled: pieces standing in the slit or against it, from the lower top to the upper foot, all along its run
    const upPose = parts[u.k]?.poses[u.i];
    if (
      !upPose ||
      slitCovered(
        upPose,
        top,
        foot,
        o,
        [
          ...local.flatMap((f) => {
            const q = f === u || f === l ? undefined : parts[f.k]?.poses[f.i];
            return q ? [q] : [];
          }),
          ...nearOthers(o.x0, o.z0, o.x1, o.z1).flatMap((k) => (others[k] ? [others[k]] : [])),
        ],
        parts[l.k]?.poses[l.i],
      )
    )
      continue;
    // an open part's bay between the supports that carry it is its design, not a joint
    if (parts[u.k]?.open && inBay(u.box, top, foot, flat, near)) continue;
    out.push({
      lower: [l.k, l.i],
      upper: [u.k, u.i],
      gap: best.slit,
      top,
      foot,
      region: { x0: o.x0, x1: o.x1, z0: o.z0, z1: o.z1 },
    });
  }
  return out;
}

/**
 * The kit's joint pieces that stand in slit `s` between `a` and the course `b` over it, best first (`reaches`): the
 * fits measured on a's top (palette/kits.ts courseFits) laid as the kit table lists them, each for a's part (`below`);
 * then the fits measured on b's own top laid at b's foot instead, so they continue b's faces down, on the grid when a
 * tile, each for b's part. A piece the same on both faces (its drawn shape centred through its thickness, to
 * `JOINT.mirror`) is the piece it is turned half round, so each fit is also laid as for that turn: flush with its
 * other face. Each carries how proud of the face it closes its fit test measured it (`proud`, 0 when flush or set
 * back). Only a piece whose style matches is offered (`sameStyle`). Whether one may be laid is `closeBetween`'s test.
 */
function slitFits(
  a: Placed,
  b: Placed,
  s: PartSlit,
  pieceFor: PieceByAsset,
): Array<{ readonly p: Placed; readonly below: boolean; readonly proud: number; readonly curved: boolean }> {
  const out: Array<{ p: Placed; below: boolean; proud: number; curved: boolean }> = [];
  for (const [on, below] of [
    [a, true],
    [b, false],
  ] as const) {
    const so = shapeOf(poseOf(on));
    // (the kit table's fits are tiles at quarter turns)
    if (!so || ((on.yaw % 90) + 90) % 90 !== 0) continue;
    const fits = courseShapes(so).flatMap((shape) =>
      (courseFits(on.piece.variant.wanted, shape) ?? []).map((fit) => ({ ...fit, shape })),
    );
    const v = so.visible;
    const even = Math.abs(v[0] + v[3]) / 2 <= JOINT.mirror && Math.abs(v[2] + v[5]) / 2 <= JOINT.mirror;
    for (const fit of fits) {
      const piece = pieceFor(fit.piece);
      const m = piece ? measuredShape(piece.variant.wanted, piece.variant.geom) : undefined;
      if (!piece || !m || !sameStyle(piece, a, b) || !fitAllowed(fit.shape, m, fit.measuredGap)) continue;
      // (a true-arc piece on a curve: a course piece, laid only as a whole course round it)
      const curved = fit.shape === "curve" && m.rounded !== undefined;
      const raw = below ? on.y + fit.offset[1] : s.foot - m.visible[4];
      const y = !below && piece.variant.geom.originAt === "minCorner" ? snapTile(raw, TILE_STEP_UP) : raw;
      for (const half of even ? [0, 180] : [0]) {
        const r = rotateXZ(fit.offset[0], fit.offset[2], on.yaw + half);
        const p: Placed = { piece, x: on.x + r.x, y, z: on.z + r.z, yaw: snapYaw(on.yaw + half + fit.turn) };
        if (reaches(p, s)) out.push({ p, below, proud: Math.max(0, fit.gap), curved });
      }
    }
  }
  return out;
}

/** Does a joint piece match the two pieces it joins (jointsShape.ts styleMatches, the one rule every step reads)? */
const sameStyle = (piece: ArrangePiece, a: Placed, b: Placed): boolean =>
  styleMatches(piece, a.piece, b.piece);

/**
 * A joint piece the closer laid between parts: the part it joined, where it stands, the pair of parts it joins, and
 * how proud of the face it closes its fit allows it to stand.
 */
interface Laid {
  readonly to: number;
  readonly p: Placed;
  readonly box: Box;
  readonly pair: string;
  readonly proud: number;
}

/**
 * May joint piece `q` be laid in the joint between lower part `lo` and upper part `up`, among the pieces of the thing
 * near it (`others`, with the pieces already laid)?
 *   - it stands into no piece of the thing but the course it sits on and the course over it (a baluster, a post or
 *     another joint piece in its way: it would pass through it);
 *   - it lies within the shape of the two parts: over its whole drawn plan, a piece of the lower part reaches under it
 *     and a piece of the upper part over it (`planHolds`: a curve's own arc), except within its fit's measured proud
 *     depth (and the reading's touch) of their faces, or where it is hidden inside another piece's measured solid
 *     (`inside`) or a closed body the stage states (`hidden`); a straight piece laid along a curve, a stub past a corner,
 *     a strip deeper than the wall on a side that can be seen, or one standing into a room under a deck, does not.
 */
export function mayLay(
  q: Pose,
  proud: number,
  lo: readonly Pose[],
  up: readonly Pose[],
  others: readonly Box[],
  hidden: HiddenAt | undefined,
  inside: HiddenAt,
): boolean {
  const qb = drawnBox(q);
  const meet = JOINT.touch + JOINT.reading;
  const [y0, y1] = [qb.min[1], qb.max[1]];
  // (a tile's drawn shape may reach past its square by its own measured overhang: where a neighbour overlaps it only
  // within that band at the box's edge, the two meet there, overlapping inside one another, not one passing through)
  const g = q.geom.size;
  const turned = ((Math.round(q.yaw / 90) % 2) + 2) % 2 === 1;
  const [gx, gz] = turned ? [g.z, g.x] : [g.x, g.z];
  const tile = q.geom.originAt === "minCorner";
  const atEdge = (ax: 0 | 2, a: number, b: number): boolean => {
    if (!tile) return false;
    const half = (ax === 0 ? gx : gz) / 2;
    const [s0, s1] = ax === 0 ? [q.x - half, q.x + half] : [q.z - half, q.z + half];
    // (within the band from the box's edge in to its square, on a side where it overhangs)
    const low = qb.min[ax] < s0 - JOINT.reading && a >= qb.min[ax] - meet && b <= s0 + meet;
    const high = qb.max[ax] > s1 + JOINT.reading && a >= s1 - meet && b <= qb.max[ax] + meet;
    return low || high;
  };
  // nothing passes through it but what it sits on and what sits on it
  for (const o of others) {
    const ox = Math.min(qb.max[0], o.max[0]) - Math.max(qb.min[0], o.min[0]);
    const oz = Math.min(qb.max[2], o.max[2]) - Math.max(qb.min[2], o.min[2]);
    const oy = Math.min(y1, o.max[1]) - Math.max(y0, o.min[1]);
    // (overlaps within the touch and the reading's error are no overlap)
    if (ox <= meet || oz <= meet || oy <= meet) continue;
    if (atEdge(0, Math.max(qb.min[0], o.min[0]), Math.min(qb.max[0], o.max[0]))) continue;
    if (atEdge(2, Math.max(qb.min[2], o.min[2]), Math.min(qb.max[2], o.max[2]))) continue;
    if (o.max[1] <= y0 + JOINT.sink + meet || o.min[1] >= y1 - meet) continue;
    // (where it overlaps a piece only inside that piece's measured solid, it is hidden in it, not passing through it)
    const [cy0, cy1] = [Math.max(y0, o.min[1]), Math.min(y1, o.max[1])];
    const within = (a0: number, a1: number) => steps(a0 + meet, a1 - meet);
    const xs = within(Math.max(qb.min[0], o.min[0]), Math.min(qb.max[0], o.max[0]));
    const zs = within(Math.max(qb.min[2], o.min[2]), Math.min(qb.max[2], o.max[2]));
    if (xs.every((x) => zs.every((z) => inside(x, z, cy0 + meet, cy1 - meet)))) continue;
    return false;
  }
  const loB = lo.map((p) => ({ p, b: drawnBox(p) }));
  const upB = up.map((p) => ({ p, b: drawnBox(p) }));
  const holds = (ps: typeof loB, x: number, z: number, under: boolean): boolean =>
    ps.some(
      ({ p, b }) =>
        (under
          ? b.max[1] >= y0 - meet && b.max[1] <= y0 + JOINT.sink + meet
          : Math.abs(b.min[1] - y1) <= meet) && planHolds(p, x, z, meet),
    );
  const d = proud + meet;
  const at = { piece: q, joined: [...lo, ...up] };
  const xs = steps(qb.min[0] + d, qb.max[0] - d);
  const zs = steps(qb.min[2] + d, qb.max[2] - d);
  for (const x of xs)
    for (const z of zs) {
      // (a point of its own drawn plan, its proud depth in from its edges)
      if (!planHolds(q, x, z, -d)) continue;
      if (holds(loB, x, z, true) && holds(upB, x, z, false)) continue;
      // (its heights within the touch of its ends: a strip meets the course over it by that much)
      if (hidden?.(x, z, y0, y1, at) || inside(x, z, y0 + meet, y1 - meet)) continue;
      return false;
    }
  return true;
}

/** Does a joint piece stand in slit `s`: its drawn top at the upper foot, its drawn foot on or a grid step into the top. */
function reaches(p: Placed, s: PartSlit): boolean {
  const m = measuredShape(p.piece.variant.wanted, p.piece.variant.geom);
  if (!m) return false;
  const foot = p.y + m.visible[1];
  const head = p.y + m.visible[4];
  const meet = JOINT.touch + JOINT.reading;
  return Math.abs(head - s.foot) <= meet && foot <= s.top + meet && foot >= s.top - JOINT.sink;
}

/**
 * How much of a joint piece's length along its run (`ax`) lies over the slits it is for (their regions on its line):
 * it is laid only where it covers a slit over at least half its pitch.
 */
function covers(b: Box, ax: 0 | 2, regions: ReadonlyArray<PartSlit["region"]>): number {
  const perp = ax === 0 ? 2 : 0;
  const spans: Array<[number, number]> = [];
  for (const r of regions) {
    const [p0, p1] = perp === 0 ? [r.x0, r.x1] : [r.z0, r.z1];
    if (Math.min(p1, b.max[perp]) - Math.max(p0, b.min[perp]) <= JOINT.touch) continue;
    const [a0, a1] = ax === 0 ? [r.x0, r.x1] : [r.z0, r.z1];
    const lo = Math.max(a0, b.min[ax]);
    const hi = Math.min(a1, b.max[ax]);
    if (hi > lo) spans.push([lo, hi]);
  }
  spans.sort((p, q) => p[0] - q[0]);
  let total = 0;
  let end = -Infinity;
  for (const [lo, hi] of spans) {
    const from = Math.max(lo, end);
    if (hi > from) total += hi - from;
    end = Math.max(end, hi);
  }
  return total;
}

/** A piece's long axis seen from above (0: x, 2: z) and its collider's length along it (its pitch on a run). */
function runAxis(p: Placed): { ax: 0 | 2; pitch: number } {
  const g = p.piece.variant.geom.size;
  const turned = ((Math.round(p.yaw / 90) % 2) + 2) % 2 === 1;
  const [ex, ez] = turned ? [g.z, g.x] : [g.x, g.z];
  return ex >= ez ? { ax: 0, pitch: ex } : { ax: 2, pitch: ez };
}

const shiftAlong = (p: Placed, ax: 0 | 2, d: number): Placed =>
  ax === 0 ? { ...p, x: p.x + d } : { ...p, z: p.z + d };

/**
 * A copy of joint piece `t` carried along its run by whole pitches to cover slit `s` over at least half its pitch, or
 * null (at most 8 pitches; `ok` is the laying test).
 */
function runCopy(t: Laid, s: PartSlit, ok: (q: Placed) => boolean): Placed | null {
  const { ax, pitch } = runAxis(t.p);
  const centre = ax === 0 ? (s.region.x0 + s.region.x1) / 2 : (s.region.z0 + s.region.z1) / 2;
  const sign = centre >= (ax === 0 ? t.p.x : t.p.z) ? 1 : -1;
  for (let n = 1; n <= 8; n++) {
    const q = shiftAlong(t.p, ax, sign * n * pitch);
    if (covers(drawnBox(poseOf(q)), ax, [s.region]) < pitch / 2) continue;
    return reaches(q, s) && ok(q) ? q : null;
  }
  return null;
}

/** How the closer may treat a part beyond its own joints (the stage's statement, as data on the part). */
export interface PartFreedom {
  /**
   * Its height above what carries it is its own (a free-standing thing's, never one tied to a level's floor or a storey
   * pitch): where it stands lifted off the part under it and no kit piece fills the slit, it is set down onto it by
   * less than one module (tiles by the smallest quarter-tile step that reaches, props by the joint overlap).
   */
  readonly footFree?: boolean;
}

/**
 * The joints between parts (`partSlits`) closed in the signed order, each as its pieces' kind allows: the kit's joint
 * piece filling the slit (measured on the lower course's top, else on the upper's and laid at its foot), on the grid;
 * else, for a part its stage states free (`PartFreedom.footFree`), the part set down onto what carries it by less than
 * one module (reported in `JointReport.spans`). A joint none closes is left and counted (`open`); the build's check
 * reports it. Only surfaces are upper parts; any part but a rest or an apart one carries.
 */
function closeBetween(
  parts: Placed[][],
  pieceFor: PieceByAsset,
  report: JointReport,
  freedom: ReadonlyArray<PartFreedom | undefined>,
  hidden: HiddenAt | undefined,
  stepping: boolean,
  clear: KeptClear | undefined,
): void {
  const roleAt = (k: number) => parts[k]?.[0]?.group?.role;
  const joinable = joinableParts(parts);
  const betweenParts = joinable.length >= 2 && joinable.some((k) => roleAt(k) === "surface");
  if (!betweenParts && !parts.some((ps) => ps[0]?.group?.role === "surface")) return;
  const view = (): PartView[] =>
    joinable.map((k) => partView((parts[k] ?? []).map(poseOf), parts[k]?.[0]?.group));
  // (the thing's other pieces close slits too: trim another part lays over a joint)
  const others = outside(parts, joinable);
  const partSlits = (v: readonly PartView[]): PartSlit[] => readSlits(v, others);
  // every piece of the thing, each part's boxes (a joint piece may pass through none of them but its two courses)
  const boxesOf = (k: number): Box[] => (parts[k] ?? []).map((p) => drawnBox(poseOf(p)));
  const thing = parts.flatMap((_, k) => boxesOf(k));
  const near = planIndex(thing);
  // (where a joint piece's depth is hidden in the thing's own pieces: their measured solid, before anything is laid)
  const solids = solidsOf(parts.map((ps) => [...ps]));
  const laid: Laid[] = [];
  const lay = (to: number, p: Placed, pair: string, proud: number, between = true): void => {
    const group = parts[to]?.[0]?.group;
    parts[to]?.push(group ? { ...p, group } : p);
    laid.push({ to, p, box: drawnBox(poseOf(p)), pair, proud });
    report.added++;
    if (between) report.between++;
    report.kit++;
  };
  const posesOf = (k: number): Pose[] => (parts[k] ?? []).map(poseOf);
  const ok = (
    q: Placed,
    lo: number,
    up: number,
    proud: number,
    beside: ReadonlySet<Box> = new Set(),
  ): boolean => {
    const qb = drawnBox(poseOf(q));
    // (never into a way the stage keeps clear)
    if (clear?.(qb)) return false;
    const others = [
      ...near(qb.min[0], qb.min[2], qb.max[0], qb.max[2]).flatMap((n) => (thing[n] ? [thing[n]] : [])),
      ...laid.flatMap((l) => (beside.has(l.box) ? [] : [l.box])),
    ];
    const inside: HiddenAt = (x, z, y0, y1) => insideSolid(solids, x, z, y0, y1, (k) => k === lo || k === up);
    return mayLay(poseOf(q), proud, posesOf(lo), posesOf(up), others, hidden, inside);
  };
  const ends = (s: PartSlit) => {
    const lo = joinable[s.lower[0]] ?? -1;
    const up = joinable[s.upper[0]] ?? -1;
    return {
      lo,
      up,
      a: parts[lo]?.[s.lower[1]],
      b: parts[up]?.[s.upper[1]],
      pair: `${String(lo)}>${String(up)}`,
    };
  };
  type RunPiece = { q: Placed; proud: number; len: number; to: number };
  const remainders: Array<{
    lo: number;
    up: number;
    pair: string;
    from: number;
    to: number;
    regions: Array<PartSlit["region"]>;
    ax: 0 | 2;
    first: RunPiece;
    last: RunPiece;
    tile: boolean;
  }> = [];
  const extent = (b: Box, ax: 0 | 2): [number, number] => [b.min[ax], b.max[ax]];
  /** The stretches of [from, to] no laid joint piece of the pair covers along the run's line. */
  const openOf = (r: (typeof remainders)[number]): Array<[number, number]> => {
    const spans = laid
      .filter((l) => l.pair === r.pair && covers(l.box, r.ax, r.regions) > JOINT.touch)
      .map((l) => extent(l.box, r.ax))
      .sort((a, b) => a[0] - b[0]);
    const out: Array<[number, number]> = [];
    let at = r.from;
    for (const [a, b] of spans) {
      if (a > at + JOINT.touch) out.push([at, Math.min(a, r.to)]);
      at = Math.max(at, b);
    }
    if (at < r.to - JOINT.touch) out.push([at, r.to]);
    return out.filter(([a, b]) => b - a > JOINT.touch);
  };
  /** The run's piece `p` moved along its line so its drawn stretch starts at `min` (a tile's on the grid). */
  const placedAt = (p: RunPiece, ax: 0 | 2, edge: number, end: "min" | "max", tile: boolean): Placed => {
    const [a, b] = extent(drawnBox(poseOf(p.q)), ax);
    let d = end === "max" ? edge - b : edge - a;
    // (a tile steps on the grid: back over its neighbour, never past the run's end)
    if (tile)
      d =
        end === "max"
          ? Math.ceil(d / TILE_STEP_ACROSS) * TILE_STEP_ACROSS
          : Math.floor(d / TILE_STEP_ACROSS) * TILE_STEP_ACROSS;
    return shiftAlong(p.q, ax, d);
  };
  const closeRemainder = (r: (typeof remainders)[number]): void => {
    const gaps = openOf(r);
    const endGap = gaps.find(([, b]) => b >= r.to - JOINT.touch);
    const startGap = gaps.find(([a]) => a <= r.from + JOINT.touch);
    const tries: Array<{ gap: [number, number]; q: Placed; p: RunPiece }> = [];
    if (endGap) tries.push({ gap: endGap, q: placedAt(r.last, r.ax, r.to, "max", r.tile), p: r.last });
    if (startGap)
      tries.push({ gap: startGap, q: placedAt(r.first, r.ax, r.from, "min", r.tile), p: r.first });
    for (const t of tries) {
      const b = drawnBox(poseOf(t.q));
      const [a0, a1] = extent(b, r.ax);
      if (a0 > t.gap[0] + JOINT.touch || a1 < t.gap[1] - JOINT.touch) continue;
      // (it stands over its own neighbours on the line: only the run's own pieces, never anything else)
      const own = new Set(
        laid
          .filter((l) => l.pair === r.pair && l.p.piece.variant.wanted === t.q.piece.variant.wanted)
          .map((l) => l.box),
      );
      if (!ok(t.q, r.lo, r.up, t.p.proud, own)) continue;
      lay(t.p.to, { ...t.q, stepped: true }, r.pair, t.p.proud);
      return;
    }
  };
  /**
   * Of a run's pieces laid from its start (`fwd`) and from its end (`back`), the ones that cover more; on a tie, the ones
   * whose open remainder is least exposed, by measured facts in order: an end where the slit is not see-through (what
   * stands behind it is a piece's measured solid or a floor's layer), then an end beside another run's joint piece,
   * then the end farther from an opening piece in the course over it (one not solid across its section). Never a
   * remainder mid-run: each is contiguous from its end.
   */
  const leastExposed = (
    fwd: RunPiece[],
    back: RunPiece[],
    run: { lo: number; up: number; ax: 0 | 2; from: number; to: number; regions: Array<PartSlit["region"]> },
  ): RunPiece[] => {
    const span = (ps: RunPiece[]): number => ps.reduce((t, p) => t + p.len, 0);
    if (Math.abs(span(fwd) - span(back)) > JOINT.touch) return span(fwd) > span(back) ? fwd : back;
    const reach = (ps: RunPiece[]): [number, number] => {
      const ex = ps.map((p) => extent(drawnBox(poseOf(p.q)), run.ax));
      return [minOf(ex.map((e) => e[0])), maxOf(ex.map((e) => e[1]))];
    };
    const tmpl = fwd[0] ?? back[0];
    if (!tmpl) return fwd;
    const [, fwdEnd] = reach(fwd);
    const [backStart] = reach(back);
    const atEnd: [number, number] = [fwdEnd, run.to];
    const atStart: [number, number] = [run.from, backStart];
    if (atEnd[1] - atEnd[0] <= JOINT.touch) return fwd;
    if (atStart[1] - atStart[0] <= JOINT.touch) return back;
    const joined = [...posesOf(run.lo), ...posesOf(run.up)];
    const upper = parts[run.up] ?? [];
    const rank = ([a, b]: [number, number], outer: number): [number, number, number] => {
      const mid = (a + b) / 2;
      const q = shiftAlong(tmpl.q, run.ax, mid - (run.ax === 0 ? tmpl.q.x : tmpl.q.z));
      const qb = drawnBox(poseOf(q));
      const [y0, y1] = [qb.min[1], qb.max[1]];
      const meet = JOINT.touch + JOINT.reading;
      // (behind the slit: the stretch's points past the two courses' plan, each hidden or solid)
      let behind = 0;
      let shown = 0;
      const xs = run.ax === 0 ? steps(a, b) : steps(qb.min[0], qb.max[0]);
      const zs = run.ax === 2 ? steps(a, b) : steps(qb.min[2], qb.max[2]);
      for (const x of xs)
        for (const z of zs) {
          if (joined.some((p) => planHolds(p, x, z, meet))) continue;
          behind++;
          const at = { piece: poseOf(q), joined };
          const solid = insideSolid(solids, x, z, y0 + meet, y1 - meet, (k) => k === run.lo || k === run.up);
          if (!(hidden?.(x, z, y0, y1, at) === true || solid)) shown++;
        }
      const seeThrough = behind === 0 || shown > 0 ? 1 : 0;
      // (another run's joint piece at that end, on the line)
      const beside = laid.some((l) => {
        const [la, lb] = extent(l.box, run.ax);
        const perp = run.ax === 0 ? 2 : 0;
        return (
          Math.min(l.box.max[perp], qb.max[perp]) - Math.max(l.box.min[perp], qb.min[perp]) > JOINT.touch &&
          (Math.abs(la - outer) <= meet || Math.abs(lb - outer) <= meet)
        );
      })
        ? 0
        : 1;
      // (an opening piece in the course over it: the nearer, the more exposed)
      const [cx, cz] = run.ax === 0 ? [mid, (qb.min[2] + qb.max[2]) / 2] : [(qb.min[0] + qb.max[0]) / 2, mid];
      const openings = upper.filter((p) => {
        const s = measuredShape(p.piece.variant.wanted, p.piece.variant.geom);
        return s !== undefined && !solidAcross(s);
      });
      const near =
        openings.length === 0
          ? Infinity
          : minOf(openings.map((p) => planDistance(drawnBox(poseOf(p)), cx, cz)));
      return [seeThrough, beside, -near];
    };
    const e = rank(atEnd, run.to);
    const s = rank(atStart, run.from);
    for (let k = 0; k < 3; k++) {
      const [ek, sk] = [e[k] ?? 0, s[k] ?? 0];
      if (Math.abs(ek - sk) > 1e-9) return ek < sk ? fwd : back;
    }
    return fwd;
  };
  // a curve's course within one surface part: its pieces through the same laying test as any joint piece (its shape,
  // hidden depth, proud, ways kept clear), the part both under and over it; the course is judged whole after
  const courseBoxes = (): Set<Box> => new Set(laid.filter((l) => l.p.curved === true).map((l) => l.box));
  parts.forEach((ps, k) => {
    const g = ps[0]?.group;
    if (g?.role !== "surface" || g.open) return;
    for (const gap of surfaceGaps(ps.map(poseOf), [], clear)) {
      const a = ps[gap.i];
      const b = ps[gap.j];
      if (gap.kind !== "slit" || !a || !b) continue;
      const fit = courseCandidates(a, b, pieceFor).find(
        (c) => c.curved && sameStyle(c.p.piece, a, b) && ok(c.p, k, k, c.proud, courseBoxes()),
      );
      if (fit) lay(k, { ...fit.p, curved: true }, `${String(k)}>${String(k)}`, fit.proud, false);
    }
  });
  if (!betweenParts) return;
  // the kit's joint piece of each joint, laid along the joint's whole run: from the run's start at the piece's own
  // pitch (so neighbouring joint pieces touch, never stand into each other), the kit's shorter piece at the end
  const slits = partSlits(view());
  const done = new Set<PartSlit>();
  for (const s of slits) {
    if (done.has(s)) continue;
    const { lo, up, a, b, pair } = ends(s);
    if (!a || !b) continue;
    // (the first fit that may be laid where it stands, else the first)
    const fits = slitFits(a, b, s, pieceFor);
    const first = fits.find((f) => ok(f.p, lo, up, f.proud)) ?? fits[0];
    if (!first) continue;
    // a curve's course piece: laid on its own curved piece where the kit table lists it, never carried along a line
    // (a copy shifted along would face the wrong way, or run on past the curve's end); the course is judged whole after
    if (first.curved) {
      done.add(s);
      // (its ends meet the course's other pieces round the curve: their boxes overlap there, judged as one course)
      const fit = fits.find((f) => f.curved && ok(f.p, lo, up, f.proud, courseBoxes()));
      if (fit) lay(fit.below ? lo : up, { ...fit.p, curved: true }, pair, fit.proud);
      continue;
    }
    const { ax, pitch } = runAxis(first.p);
    const across = drawnBox(poseOf(first.p));
    const perp: 0 | 2 = ax === 0 ? 2 : 0;
    // the joint's run: the slits between the same two parts, at the same heights, on this piece's line
    const run = slits.filter(
      (t) =>
        !done.has(t) &&
        ends(t).pair === pair &&
        Math.abs(t.top - s.top) <= JOINT.touch &&
        Math.abs(t.foot - s.foot) <= JOINT.touch &&
        (perp === 0
          ? t.region.x1 > across.min[0] && t.region.x0 < across.max[0]
          : t.region.z1 > across.min[2] && t.region.z0 < across.max[2]),
    );
    for (const t of run) done.add(t);
    const from = minOf(run.map((t) => (ax === 0 ? t.region.x0 : t.region.z0)));
    const to1 = maxOf(run.map((t) => (ax === 0 ? t.region.x1 : t.region.z1)));
    // (the fits on this line: either face, either course's, every length; the longest that fits first)
    const line = fits
      .filter((f) => runAxis(f.p).ax === ax)
      .sort((f, g) => runAxis(g.p).pitch - runAxis(f.p).pitch);
    const regions = run.map((t) => t.region);
    const tile = first.p.piece.variant.geom.originAt === "minCorner";
    const snap = (v: number): number => (tile ? snapTile(v, TILE_STEP_ACROSS) : v);
    // the pieces of the run from one of its ends (`dir` +1: from its start, -1: from its end), contiguous: at each place,
    // the first fit (longest first, as room allows) that lies over a slit (at least half its pitch), through nothing,
    // within the two parts' shape
    const walk = (dir: 1 | -1): RunPiece[] => {
      const out: RunPiece[] = [];
      for (let at = snap(dir > 0 ? from : to1); dir > 0 ? at < to1 - JOINT.touch : at > from + JOINT.touch;) {
        const room = dir > 0 ? to1 - at : at - from;
        let step = pitch;
        for (const f of line) {
          const len = runAxis(f.p).pitch;
          if (len > room + JOINT.touch && len < pitch - JOINT.touch) continue;
          const q = shiftAlong(f.p, ax, at + (dir * len) / 2 - (ax === 0 ? f.p.x : f.p.z));
          if (covers(drawnBox(poseOf(q)), ax, regions) < len / 2 || !ok(q, lo, up, f.proud)) continue;
          out.push({ q, proud: f.proud, len, to: f.below ? lo : up });
          step = len;
          break;
        }
        at += dir * step;
      }
      return dir > 0 ? out : out.reverse();
    };
    // contiguous from one end, whatever the pieces that may be laid (the phase never depends on them). Where a piece
    // stepped back over its neighbour may close the remainder, from the start, the remainder closed after every run's own
    // pieces (an end piece keeps its place); else from the end that leaves the remainder least exposed
    const forward = walk(1);
    const pieces = stepping
      ? forward
      : leastExposed(forward, walk(-1), { lo, up, ax, from, to: to1, regions });
    for (const { q, proud, to } of pieces) lay(to, q, pair, proud);
    const lastPiece = pieces[pieces.length - 1];
    if (lastPiece)
      remainders.push({
        lo,
        up,
        pair,
        from,
        to: to1,
        regions,
        ax,
        last: lastPiece,
        first: pieces[0] ?? lastPiece,
        tile,
      });
  }
  // a run's remainder: one more piece of the run's own kind, same line, height and turn, stepped back over its neighbour
  // on the grid so its far end meets the run's end (overlap over a gap); where it may not be laid there, the same at the
  // run's start, the open stretch left where it is least exposed; else left and reported
  if (stepping) for (const r of remainders) closeRemainder(r);
  // along the whole joint: where a joint's own pieces have no fit (a piece the kit table does not list), the joint piece
  // laid beside it on the same joint, carried on along the run by its own length
  for (const s of partSlits(view())) {
    const { lo, up, pair } = ends(s);
    const cx = (s.region.x0 + s.region.x1) / 2;
    const cz = (s.region.z0 + s.region.z1) / 2;
    const templates = laid
      // (a curve's course piece is never carried along: it would run on past the curve's end)
      .filter((q) => q.pair === pair && q.p.curved !== true)
      .sort((q, r) => planDistance(q.box, cx, cz) - planDistance(r.box, cx, cz));
    for (const t of templates) {
      const copy = runCopy(t, s, (q) => ok(q, lo, up, t.proud));
      if (!copy) continue;
      lay(t.to, copy, pair, t.proud);
      break;
    }
  }
  const left = partSlits(view());
  // a part free to stand lower: set down by its smallest slit, when less than one module
  const byPart = new Map<number, number>();
  for (const s of left) {
    const up = joinable[s.upper[0]] ?? -1;
    if (freedom[up]?.footFree) byPart.set(up, Math.min(byPart.get(up) ?? Infinity, s.gap));
  }
  for (const [k, gap] of byPart) {
    const ps = parts[k] ?? [];
    const first = ps[0];
    if (!first) continue;
    const tiles = ps.some((p) => p.piece.variant.geom.originAt === "minCorner");
    const kit = kitOf(first.piece.variant.wanted);
    // (one module: its kit's course height, else a course joint's reach)
    const module = (kit === undefined ? undefined : measuredKit(kit)?.height) ?? JOINT.slit;
    // (a tile part by the smallest quarter step that reaches; props seated with the joint overlap)
    const by = tiles ? Math.ceil((gap - JOINT.touch) / TILE_STEP_UP) * TILE_STEP_UP : gap + JOINT.overlapMin;
    if (by >= module) continue;
    parts[k] = ps.map((p) => ({ ...p, y: p.y - by }));
    report.spans.push({ part: first.group?.path ?? "", by: -by });
  }
}

/** The poses of every piece of the parts but those of `skip` (by index). */
function outside(parts: ReadonlyArray<readonly Placed[]>, skip: readonly number[]): Pose[] {
  return parts.flatMap((ps, k) => (skip.includes(k) ? [] : ps.map(poseOf)));
}

/** partSlits, under another name where a stage's own reading shadows it. */
const readSlits = (v: readonly PartView[], others: readonly Pose[]): PartSlit[] => partSlits(v, others);

/** The parts a joint between parts may join (surfaces, parts and members), by index. */
function joinableParts(parts: ReadonlyArray<readonly Placed[]>): number[] {
  return parts.flatMap((ps, k) => {
    const r = ps[0]?.group?.role;
    return r === "surface" || r === "part" || r === "member" ? [k] : [];
  });
}

/**
 * The slits left open after the kit's pieces: within each surface part that is not open (surfaceGaps) and between
 * parts (partSlits), each as the two pieces it lies between and its heights.
 */
function slitsLeft(parts: ReadonlyArray<readonly Placed[]>): CoverSlit[] {
  const out: CoverSlit[] = [];
  parts.forEach((ps, k) => {
    const g = ps[0]?.group;
    if (g?.role !== "surface" || g.open) return;
    for (const s of surfaceGaps(ps.map(poseOf), outside(parts, [k]))) {
      const a = ps[s.i];
      const b = ps[s.j];
      if (s.kind !== "slit" || !a || !b) continue;
      out.push({
        lower: [k, s.i],
        upper: [k, s.j],
        top: drawnBox(poseOf(a)).max[1],
        foot: drawnBox(poseOf(b)).min[1],
      });
    }
  });
  const joinable = joinableParts(parts);
  if (joinable.length >= 2 && joinable.some((k) => parts[k]?.[0]?.group?.role === "surface"))
    for (const s of partSlits(
      joinable.map((k) => partView((parts[k] ?? []).map(poseOf), parts[k]?.[0]?.group)),
      outside(parts, joinable),
    )) {
      const lo = joinable[s.lower[0]];
      const up = joinable[s.upper[0]];
      if (lo !== undefined && up !== undefined)
        out.push({ lower: [lo, s.lower[1]], upper: [up, s.upper[1]], top: s.top, foot: s.foot });
    }
  return out;
}

/**
 * Every declared part through the closer, in the order given: members seated on measured ends, surfaces' holes and
 * slits closed by their kit (see the header), then the joints between parts (`closeBetween`), then every slit still
 * open, within a part or between two, by the later steps of the order (arrange/jointsCover.ts: a course's own piece
 * repeated behind it where that is hidden, else a band of props from `pool`). Parts of another role, open ones, and
 * pieces with no group pass their own joints unchanged; an open surface still meets the parts under it. `carried` is
 * what carries a piece where it stands beyond the parts (the stage's floors and its ground: every stage says, so
 * arrange/jointsSeat.ts never moves what stands on them), `freedom` what the stage states of each part (by index),
 * `hidden` a closed body the stage knows of beyond its pieces (a joint piece's extra depth may stand there), `pool`
 * the props of the standard catalog the stage's palettes name (a band's), and `clear` where it keeps a way through
 * (KeptClear): a hole in a run there is the thing's opening, never filled, and no step lays a piece there.
 */
export function closeJoints(
  parts: ReadonlyArray<readonly Placed[]>,
  pieceFor: PieceByAsset,
  report: JointReport,
  carried: CarriedAt,
  freedom: ReadonlyArray<PartFreedom | undefined> = [],
  hidden?: HiddenAt,
  pool?: readonly ArrangePiece[],
  // (whether two tiles of the same piece overlapped in one plane flicker in the game: while they do, no piece is
  // stepped back over its run's neighbour; util/tileGrid.ts TILE_GRID_ASSUMED, an input so both answers are tested)
  overlapFlickers: boolean = TILE_GRID_ASSUMED.sameOverlapFlickers,
  clear?: KeptClear,
  // (whether two different tiles whose tops share a plane flicker in the game: while they do, no curve's course whose
  // top shares one with another piece is kept; TILE_GRID_ASSUMED, an input so both answers are tested)
  sharedPlaneFlickers: boolean = TILE_GRID_ASSUMED.sharedPlaneFlickers,
  // (the floors the stage paves after the thing is built, whose tiles' tops are those floors' heights)
  pavedLater: readonly DeclaredFloor[] = [],
  // (how the stage placed its members' sections: by box, chained from the foot; by measure, seated whole or not at all:
  // arrange/member.ts SectionsPlaced)
  placedBy: SectionsPlaced = "box",
): Placed[][] {
  const own = parts.map((ps) => {
    const g = ps[0]?.group;
    if (!g || g.open) return [...ps];
    if (g.role === "member") return seatMember(ps, report, placedBy);
    if (g.role === "surface") return closeSurface(ps, pieceFor, report, true, clear);
    return [...ps];
  });
  closeBetween(own, pieceFor, report, freedom, hidden, !overlapFlickers, clear);
  // a curve's course pieces kept only as one whole course round it (arrange/jointsCurve.ts); the slits of a course taken
  // up go on to the later steps, which count what stays open
  const courses = judgeCourses(own, sharedPlaneFlickers, pavedLater);
  report.added -= courses.removed;
  report.kit -= courses.removed;
  const slits = slitsLeft(own);
  if (slits.length > 0) cover(own, slits, report, hidden, pool, clear);
  // last, what rests or hangs just short of what carries it, on it (arrange/jointsSeat.ts): only where the stage gives
  // the thing's parts (a lone part's carriers lie outside what the closer sees: a floor, the ground)
  const seated = own.length > 1 ? seatRests(own, carried) : { moved: 0, short: 0 };
  report.rested += seated.moved;
  report.short += seated.short;
  return own;
}

/** Rule 2 b and c over the slits left (arrange/jointsCover.ts), counted in the report. */
function cover(
  own: Placed[][],
  slits: readonly CoverSlit[],
  report: JointReport,
  hidden: HiddenAt | undefined,
  pool: readonly ArrangePiece[] | undefined,
  clear: KeptClear | undefined,
): void {
  const done = coverSlits(own, slits, { hidden, pool, clear });
  const path = (k: number): string => own[k]?.[0]?.group?.path ?? "";
  for (const s of done.overlaps) {
    report.added++;
    report.overlaps++;
    if (s.lower[0] !== s.upper[0]) report.between++;
    const [lower, upper] = [path(s.lower[0]), path(s.upper[0])];
    const o = report.overlapped.find((e) => e.lower === lower && e.upper === upper);
    if (o) o.pieces++;
    else report.overlapped.push({ lower, upper, pieces: 1 });
  }
  for (const b of done.bands) {
    report.added += b.pieces;
    if (b.lower !== b.upper) report.between += b.pieces;
    report.bands.push({ lower: path(b.lower), upper: path(b.upper), pieces: b.pieces });
  }
  report.open += slits.length - done.closed.size;
}
