/**
 * The `line` maker: a rope between two points (shrouds, stays, a mooring line to a bollard, a washing line between two
 * poles, an anchor cable). One rule for a run between any two points in 3D (`lineRun`), whose ends are resolved from
 * what the plan names (`lineEnd`): a point on another part (a mast's or pole's foot, mid or top, a mast's lowest yard
 * end, the rail beside it; a spar's end; a house's top) or a point in the object's frame, which may lie off the object
 * (on the map surface that is really there: the quay, the ground or the water, `MakerContext.ground`).
 *
 * TaleSpire turns a piece about the upright only, so a line is drawn truthfully in three ways and no other (parts-method
 * rule 1):
 *   (a) level rope pieces end to end, each at the height of the sagging curve at its middle, for a run whose rise one
 *       continuous sagging line can hide: from piece to piece it steps at most the rope's own thickness
 *       (LINE_READS.step), so its ends may differ by about that thickness times the run over a piece's spacing (0.6 over
 *       10 tiles for the ship kit's rope, 0.12 thick and 2 long);
 *   (b) pieces modelled on a slope (the ship kit's sloped rope at about 63°, a chain at 45°, a shroud's net: palette/
 *       lineAxes.ts) only when the run's pitch is within LINE_READS.pitch of that piece's own, laid end to end ON the
 *       line, each piece's far end the next one's near end (`chainRun`);
 *   (c) hanging pieces stacked for a drop.
 * In plan a piece turns in 15° steps: a run between two steps is laid zigzagging between the two (each piece's far end
 * the next's near end, `planChain`), never as pieces side by side. An end fixed up a mast or a pole slides along it to
 * where one of these fits (and says where it ended up); otherwise nothing is built and the model is told the slopes that
 * work. A run that would pass through another part of its object (a set sail, a pole, its own bulwark) slides the same
 * way, or is not built and says which part is in the way (`clashOf`). Every built line is held to `lineBreak`.
 */
import { placedBox, snapYaw, type ArrangePiece, type LocalBox, type Placed } from "../../arrange/piece";
import type { ObjectLineEnd } from "../../contracts/plan";
import { pieceAxis, type PieceAxis } from "../../palette/lineAxis";
import { ROTATION_STEP } from "../../slab/codec";
import { maxOf, minOf, pushAll } from "../../util/lists";
import { rotateXZ } from "../../util/turn";
import { sideAt, type BodyFrame } from "../body";
import { kitOr } from "../kit";
import { closedOutline, halfWidthAt } from "../outline";
import { part, type Part } from "../recipe";
import type { ComposedPart, MakerContext } from "./context";
import { railTopAt } from "./fitting";
import { deckAtStation, houseBox } from "./onDeck";

/** A point in the body's frame: x along (front +), y up, z across (left +). */
export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The shortest run a rope piece lays along, as a share of its own length. */
const SHORTEST = 0.6;
/** The most pieces one run takes. */
const MAX_PIECES = 120;
/** How short of its end (tiles) a chain may stop rather than draw its last piece back over the one before. */
const LAST_SHORT = 0.25;

/**
 * What reads as one continuous line (tiles, degrees, shares of the rope's thickness): each piece's axis within `turn` of
 * the line's direction where it lies (a level rope's `levelTurn`) and no farther than `stray` from the line (its sag
 * included); each piece touching the next as seen (the gap between their bodies at most `join` of the thinner one's
 * thickness); two level pieces stepping at most `step` x the thickness in height and overlapping at most `stack` of a
 * piece along the run unless they lie on one axis (more is a rack of rods in the air, the owner's render of PR 13); any
 * other two meeting end to end, or lying on one axis, within `kink` x the thickness (a sloping line staggered piece
 * beside piece is a comb); the first and last within `end` of the line's ends. A piece modelled on a slope is chained only
 * along a run within `pitch` of its own pitch. The same for every kind of piece.
 */
export const LINE_READS = {
  turn: 8,
  levelTurn: 15,
  pitch: 3,
  join: 0.25,
  step: 1,
  stack: 0.25,
  kink: 0.25,
  end: 0.5,
  stray: 0.5,
} as const;

/** A piece's own axis (palette/lineAxis.ts): measured from its mesh when it was, else its box's longest side. */
export function axisOf(piece: ArrangePiece): PieceAxis {
  const g = piece.variant.geom;
  const measured = pieceAxis(piece.variant.uuid, g);
  if (measured) return measured;
  const { x, y, z } = g.size;
  if (y >= x && y >= z) return { lo: [0, 0, 0], hi: [0, y, 0], thick: Math.max(x, z) };
  return x >= z
    ? { lo: [-x / 2, y / 2, 0], hi: [x / 2, y / 2, 0], thick: Math.max(y, z) }
    : { lo: [0, y / 2, -z / 2], hi: [0, y / 2, z / 2], thick: Math.max(x, y) };
}

/** An axis's pitch above level (radians). */
const pitchOf = (axis: PieceAxis): number =>
  Math.atan2(axis.hi[1] - axis.lo[1], Math.hypot(axis.hi[0] - axis.lo[0], axis.hi[2] - axis.lo[2]));

/** How many times its own thickness a piece is long, at least, to be a length of line (not a knot or a hitch). */
const SLENDER = 3;

/**
 * How a piece lays a line, by its own axis: lying level, modelled on a slope (measured from its mesh), or hanging
 * straight down (within LINE_READS.pitch of plumb); each only when it is SLENDER times its thickness long (a length of
 * rope, chain or vine; never a hitch on a wall or a curtain of vines). Null: not a length of line.
 */
export function lineShape(piece: ArrangePiece): "level" | "sloped" | "hangs" | null {
  const axis = axisOf(piece);
  if (Math.hypot(...axisVec3(axis)) < SLENDER * axis.thick) return null;
  const tol = (LINE_READS.pitch * Math.PI) / 180;
  const p = pitchOf(axis);
  if (p <= tol) return "level";
  if (p >= Math.PI / 2 - tol) return "hangs";
  return pieceAxis(piece.variant.uuid, piece.variant.geom) !== undefined ? "sloped" : null;
}

/** Whether a piece hangs straight down as a length of line (`lineShape`): a drop is stacked from it. */
export const hangs = (piece: ArrangePiece): boolean => lineShape(piece) === "hangs";

const axisVec3 = (axis: PieceAxis): [number, number, number] => [
  axis.hi[0] - axis.lo[0],
  axis.hi[1] - axis.lo[1],
  axis.hi[2] - axis.lo[2],
];

/**
 * The axis of a piece that climbs by itself, from its box (the ship kit's shroud with its ratlines: it rises its height
 * less a little and runs its depth toward +z at SHIP_KIT_FRAME.plusZYaw, the frame the masts' shrouds were set in and
 * the owner's screenshots settled; its measured axis climbs 2 % steeper).
 */
export function climberAxis(piece: ArrangePiece): PieceAxis {
  const rise = piece.variant.geom.size.y - 0.03;
  const run = piece.measures.width;
  return { lo: [0, 0, -run / 2], hi: [0, rise, run / 2], thick: piece.variant.geom.size.x };
}

/** One piece of a line as a segment in the line's frame: its axis turned and placed, and its thickness. */
export interface LineSegment {
  readonly a: Point3;
  readonly b: Point3;
  readonly thick: number;
}

/** Where piece `q` lies as a segment (its axis: `axis`, else `axisOf`). */
export function segmentOf(q: Placed, axis: PieceAxis = axisOf(q.piece)): LineSegment {
  const end = (p: readonly [number, number, number]): Point3 => {
    const r = rotateXZ(p[0], p[2], q.yaw);
    return { x: q.x + r.x, y: q.y + p[1], z: q.z + r.z };
  };
  // (what is seen: the rope's body, the thinner of its measured girth, knots and blocks included, and its box)
  const { x, y, z } = q.piece.variant.geom.size;
  return { a: end(axis.lo), b: end(axis.hi), thick: Math.min(axis.thick, x, y, z) };
}

const add = (p: Point3, q: Point3): Point3 => ({ x: p.x + q.x, y: p.y + q.y, z: p.z + q.z });
const sub = (p: Point3, q: Point3): Point3 => ({ x: p.x - q.x, y: p.y - q.y, z: p.z - q.z });
const scale = (p: Point3, k: number): Point3 => ({ x: p.x * k, y: p.y * k, z: p.z * k });
const dot = (p: Point3, q: Point3): number => p.x * q.x + p.y * q.y + p.z * q.z;
const lerp = (p: Point3, q: Point3, t: number): Point3 => ({
  x: p.x + (q.x - p.x) * t,
  y: p.y + (q.y - p.y) * t,
  z: p.z + (q.z - p.z) * t,
});
const dist = (p: Point3, q: Point3): number => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
const round2 = (v: number): string => String(Math.round(v * 100) / 100);

/** The distance from point `p` to segment `s`. */
function toSegment(p: Point3, a: Point3, b: Point3): number {
  const d = sub(b, a);
  const l = dot(d, d);
  const t = l > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), d) / l)) : 0;
  return dist(p, lerp(a, b, t));
}

/** The distance from point `p` to the infinite line through segment `s`. */
function toAxis(p: Point3, s: LineSegment): number {
  const d = sub(s.b, s.a);
  const w = sub(p, s.a);
  return dist(w, scale(d, dot(w, d) / Math.max(1e-12, dot(d, d))));
}

/** The least distance between two segments (sampled finely enough for pieces a few tiles long). */
function segmentGap(s: LineSegment, t: LineSegment): number {
  let best = Infinity;
  for (let i = 0; i <= 16; i++) {
    best = Math.min(
      best,
      toSegment(lerp(s.a, s.b, i / 16), t.a, t.b),
      toSegment(lerp(t.a, t.b, i / 16), s.a, s.b),
    );
  }
  return best;
}

/**
 * How far apart each piece of a line laid in order stands from the next as seen: the gap between their bodies, as a
 * share of the thinner one's thickness (0 when they touch). LINE_READS.join is the most that reads as one line.
 */
export function lineJoins(segs: readonly LineSegment[]): number[] {
  return segs.slice(1).map((t, k) => {
    const s = segs[k] as LineSegment;
    return (
      Math.max(0, segmentGap(s, t) - (s.thick + t.thick) / 2) / Math.max(0.01, Math.min(s.thick, t.thick))
    );
  });
}

const isLevel = (s: LineSegment): boolean =>
  Math.abs(s.b.y - s.a.y) < 0.02 * Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z);

/**
 * Why two consecutive pieces of a line do not continue one another (LINE_READS step, stack, kink), or null: two level
 * pieces step at most the rope's thickness and do not lie stacked; any other two meet end to end or lie on one axis.
 */
function pairBreak(s: LineSegment, t: LineSegment, k: number): string | null {
  const thick = Math.min(s.thick, t.thick);
  const which = `its pieces ${String(k)} and ${String(k + 1)}`;
  const onAxis = Math.max(toAxis(t.a, s), toAxis(t.b, s)) <= LINE_READS.kink * thick;
  if (isLevel(s) && isLevel(t)) {
    const step = Math.abs((s.a.y + s.b.y) / 2 - (t.a.y + t.b.y) / 2);
    if (step > LINE_READS.step * thick + 1e-9)
      return `${which} would step ${round2(step)} in height, more than the rope's own thickness (${round2(thick)}): a level line hides no more from piece to piece`;
    const u = sub(s.b, s.a);
    const n = Math.max(1e-9, Math.hypot(u.x, u.z));
    const along = (p: Point3): number => (p.x * u.x + p.z * u.z) / n;
    const [s0, s1] = [along(s.a), along(s.b)].sort((x, y) => x - y) as [number, number];
    const [t0, t1] = [along(t.a), along(t.b)].sort((x, y) => x - y) as [number, number];
    const over = Math.max(0, Math.min(s1, t1) - Math.max(s0, t0));
    if (!onAxis && over > LINE_READS.stack * Math.min(s1 - s0, t1 - t0))
      return `${which} would lie stacked, ${round2(over)} of one over the other (a rack of rods, not a rope)`;
    return null;
  }
  const joint = Math.min(dist(s.b, t.a), dist(s.a, t.b), dist(s.a, t.a), dist(s.b, t.b));
  if (joint > LINE_READS.kink * thick && !onAxis)
    return `${which} would not meet end to end (${round2(joint)} apart, off each other's axis): a sloping line is its pieces end to end on the line`;
  return null;
}

/**
 * Why the segments of a line laid in order from `a` to `b` do not read as one continuous line (LINE_READS), or null
 * when they do. `curve` is the line they follow (a straight run, or one sagging), sampled from `a` to `b`. Every maker
 * that lays a line passes its pieces through this (test/unit/objects/lineReads.test.ts, lineContinuity.test.ts).
 */
export function lineBreak(segs: readonly LineSegment[], curve: readonly Point3[]): string | null {
  const a = curve[0];
  const b = curve[curve.length - 1];
  const first = segs[0];
  const last = segs[segs.length - 1];
  if (!a || !b || !first || !last) return "it has no pieces";
  const toCurve = (p: Point3): number =>
    minOf(curve.slice(1).map((q, i) => toSegment(p, curve[i] as Point3, q)));
  // the line's direction near a point: the curve's stretch nearest it
  const along = (p: Point3): Point3 => {
    let best = 0;
    curve.slice(1).forEach((q, i) => {
      if (
        toSegment(p, curve[i] as Point3, q) < toSegment(p, curve[best] as Point3, curve[best + 1] as Point3)
      )
        best = i;
    });
    return sub(curve[best + 1] as Point3, curve[best] as Point3);
  };
  for (const [k, s] of segs.entries()) {
    const d = sub(s.b, s.a);
    const t = along(lerp(s.a, s.b, 0.5));
    const cos = Math.abs(dot(d, t)) / Math.max(1e-9, Math.hypot(d.x, d.y, d.z) * Math.hypot(t.x, t.y, t.z));
    const turn = (Math.acos(Math.min(1, cos)) * 180) / Math.PI;
    // (a level piece of a sagging line steps to the curve and turns in 15° steps in plan: it may lean off a little more)
    if (turn > (isLevel(s) ? LINE_READS.levelTurn : LINE_READS.turn))
      return `its piece ${String(k + 1)} would lie ${turn.toFixed(0)}° off the line's direction (a piece's own slope must be near the run's)`;
    const off = Math.max(toCurve(s.a), toCurve(s.b), toCurve(lerp(s.a, s.b, 0.5)));
    if (off > LINE_READS.stray)
      return `its piece ${String(k + 1)} would stand ${off.toFixed(2)} off the line (a piece's own slope must be near the run's)`;
  }
  const joins = lineJoins(segs);
  const k = joins.findIndex((j) => j > LINE_READS.join);
  if (k >= 0)
    return `its pieces ${String(k + 1)} and ${String(k + 2)} would show a gap of ${(joins[k] ?? 0).toFixed(1)} times the rope's thickness`;
  for (let i = 1; i < segs.length; i++) {
    const broken = pairBreak(segs[i - 1] as LineSegment, segs[i] as LineSegment, i);
    if (broken !== null) return broken;
  }
  // (laid from either end)
  const ends = Math.min(
    Math.max(toSegment(a, first.a, first.b), toSegment(b, last.a, last.b)),
    Math.max(toSegment(b, first.a, first.b), toSegment(a, last.a, last.b)),
  );
  if (ends > LINE_READS.end) return `its ends would stand ${ends.toFixed(2)} short of where it is fixed`;
  return null;
}

/** A straight run from `a` to `b` sampled as a curve, sagging `sag` x its span at the middle. */
function curveOf(a: Point3, b: Point3, sag: number): Point3[] {
  const span = dist(a, b);
  return Array.from({ length: 33 }, (_, i) => {
    const t = i / 32;
    const p = lerp(a, b, t);
    return { ...p, y: p.y - 4 * sag * span * t * (1 - t) };
  });
}

/** An axis as a vector from its low end to its high end. */
const axisVec = (axis: PieceAxis): Point3 => ({
  x: axis.hi[0] - axis.lo[0],
  y: axis.hi[1] - axis.lo[1],
  z: axis.hi[2] - axis.lo[2],
});

/** A vector turned `yaw` about the upright (a piece's turn). */
const turned = (v: Point3, yaw: number): Point3 => {
  const r = rotateXZ(v.x, v.z, yaw);
  return { x: r.x, y: v.y, z: r.z };
};

/**
 * The turns (15° steps) that bring axis `A`'s plan direction along `V`'s: the step nearest, and the step on the other
 * side when the direction lies between two (more than half a degree from the nearest); [0] for an upright axis or run.
 */
function turnsToward(A: Point3, V: Point3): number[] {
  if (Math.hypot(V.x, V.z) < 1e-6 || Math.hypot(A.x, A.z) < 1e-6) return [0];
  const want = ((Math.atan2(V.x, V.z) - Math.atan2(A.x, A.z)) * 180) / Math.PI;
  const near = snapYaw(want);
  const off = ((((want - near) % 360) + 540) % 360) - 180;
  if (Math.abs(off) < 0.5) return [near];
  return [near, snapYaw(near + Math.sign(off) * ROTATION_STEP)];
}

/**
 * Pieces of axis `A` end to end from `s` toward `e` (each one's far end the next one's near end), each turned by
 * whichever of `turns` keeps its far end nearest the line (so a run between two 15° steps zigzags within half a step of
 * its course), until the next would pass `e`: their near ends and turns, and how far along the line the last reached.
 */
function planChain(
  A: Point3,
  s: Point3,
  e: Point3,
  turns: readonly number[],
): { at: Point3[]; yaw: number[]; end: Point3; reach: number; span: number } {
  const V = sub(e, s);
  const span = Math.hypot(V.x, V.y, V.z);
  const u = scale(V, 1 / Math.max(1e-9, span));
  const off = (p: Point3): number => {
    const w = sub(p, s);
    return dist(w, scale(u, dot(w, u)));
  };
  const at: Point3[] = [];
  const yaw: number[] = [];
  let P = s;
  for (let k = 0; k < MAX_PIECES + 1; k++) {
    const y = [...turns].sort((p, q) => off(add(P, turned(A, p))) - off(add(P, turned(A, q))))[0] ?? 0;
    const W = turned(A, y);
    const adv = dot(W, u);
    if (adv <= 1e-6 || dot(sub(add(P, W), s), u) > span + 1e-9) break;
    at.push(P);
    yaw.push(y);
    P = add(P, W);
  }
  return { at, yaw, end: P, reach: dot(sub(P, s), u), span };
}

/** The piece placed with its axis's low end at `p`, turned `yaw`. */
function placeAt(piece: ArrangePiece, axis: PieceAxis, p: Point3, yaw: number): Placed {
  const r = rotateXZ(axis.lo[0], axis.lo[2], yaw);
  return { piece, x: p.x - r.x, y: p.y - axis.lo[1], z: p.z - r.z, yaw };
}

/**
 * Pieces chained along their own axis from `a` to `b`, each one's far end the next one's near end, turned in 15° steps
 * along the run's plan direction (`planChain`), from the lower end up (or from the upper end down, `from` "hi": the end
 * that must be met exactly, a mast's or a pole's); the last drawn back along the one before's axis so its far end comes
 * to the other end, or left off when the chain already stops within LAST_SHORT of it. With `n` (a run exactly n axes
 * long: the masts' shrouds), n pieces end to end from the lower end.
 */
export function chainRun(
  piece: ArrangePiece,
  axis: PieceAxis,
  a: Point3,
  b: Point3,
  n?: number,
  from: "lo" | "hi" = "lo",
): Placed[] {
  const [lo, hi] = b.y >= a.y ? [a, b] : [b, a];
  const A = axisVec(axis);
  const V = sub(hi, lo);
  if (n !== undefined) {
    // (n axes end to end at the one turn that sets the axis along the run: piece k's low end at k axes up the run)
    const yaw = turnsToward(A, V)[0] ?? 0;
    const Aw = turned(A, yaw);
    const mid = rotateXZ((axis.lo[0] + axis.hi[0]) / 2, (axis.lo[2] + axis.hi[2]) / 2, yaw);
    return Array.from({ length: n }, (_, k) => ({
      piece,
      x: lo.x + Aw.x * (k + 0.5) - mid.x,
      y: lo.y + Aw.y * k - axis.lo[1],
      z: lo.z + Aw.z * (k + 0.5) - mid.z,
      yaw,
    }));
  }
  // (from the upper end down, each piece steps by its axis reversed: its high end where the one before ended)
  const sign = from === "hi" ? -1 : 1;
  const [start, end] = from === "hi" ? [hi, lo] : [lo, hi];
  const step = scale(A, sign);
  const turns = turnsToward(A, V);
  const c = planChain(step, start, end, turns);
  // a piece whose step begins at p, turned y: placed by its axis's low end
  const piece_ = (p: Point3, y: number): Placed =>
    placeAt(piece, axis, sign > 0 ? p : add(p, turned(step, y)), y);
  const out = c.at.map((p, k) => piece_(p, c.yaw[k] ?? 0));
  const left = c.span - c.reach;
  if (left <= (out.length > 0 ? LAST_SHORT : 1e-9)) return out;
  // the last piece on the axis of the one before (or the first's turn), drawn back so its far end reaches the end
  const yaw = c.yaw[c.yaw.length - 1] ?? turns[0] ?? 0;
  const W = turned(step, yaw);
  const u = scale(sub(end, start), 1 / Math.max(1e-9, c.span));
  const adv = dot(W, u);
  if (adv <= 1e-6) return out;
  // (a run shorter than one piece: the piece centred on it, its ends past the run's by half the difference)
  if (out.length === 0) return [piece_(sub(lerp(lo, hi, 0.5), scale(W, 0.5)), yaw)];
  // (from the last one's far end, back along its axis: on that axis)
  out.push(piece_(sub(c.end, scale(W, (adv - left) / adv)), yaw));
  return out;
}

/** The pieces a theme lays a line from: a level rope, ropes modelled on a slope, a hanging piece, a climbing net. */
export interface LinePieces {
  readonly rope: ArrangePiece | null;
  readonly sloped?: readonly ArrangePiece[];
  readonly upright?: ArrangePiece | null;
  /** A piece that climbs by itself (a shroud's net): for a run from a mast to its rail only. */
  readonly climber?: ArrangePiece | null;
}

/** A pitch in whole degrees, for the model's message. */
const deg = (r: number): string => String(Math.round((r * 180) / Math.PI));

/**
 * The pieces of a rope from `a` to `b` sagging `sag` x its span, or why none reads as one line (see the file header).
 * Each way the theme's pieces lay a line is tried, nearest its own pitch to the run's first: level rope (end to end,
 * stepped to the sag's curve), a piece modelled on a slope or a climbing net (chained along its own axis, only within
 * LINE_READS.pitch of its pitch), a hanging piece (stacked). The first whose pieces read as one continuous line
 * (`lineBreak`) is the line; none, and nothing is built.
 */
export function lineRun(
  pieces: LinePieces,
  a: Point3,
  b: Point3,
  sag: number,
  /** The end a chained run must meet exactly (one fixed to a part), the other taking what is left over; else the lower. */
  exact?: "a" | "b",
): { pieces: Placed[]; why?: string; sag?: number } {
  const from: "lo" | "hi" = exact === undefined || (exact === "a") === b.y >= a.y ? "lo" : "hi";
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const dy = b.y - a.y;
  const H = Math.hypot(dx, dz);
  const pitch = Math.atan2(Math.abs(dy), H);
  const tries: Array<{
    pitch: number;
    can: string;
    lay: () => { placed: Placed[]; curve: Point3[]; sag?: number } | string;
    axis?: PieceAxis;
  }> = [];
  const { rope } = pieces;
  if (rope) {
    const level = levelLayout(rope);
    // (the rise a level line hides over this run: a step of the rope's thickness at each spacing of its pieces)
    const bound = level.bound(H);
    tries.push({
      pitch: 0,
      can: `level (ends within about ${round2(bound)} of each other over this run: a level rope steps at most its own thickness, ${round2(level.thick)}, from piece to piece)`,
      lay: () => {
        if (H < SHORTEST * level.len)
          return `the run is ${(Math.round(H * 10) / 10).toString()} long, under ${String(SHORTEST)} of the rope piece's ${(Math.round(level.len * 10) / 10).toString()}`;
        // the sag asked, else the deepest its level pieces follow as one line (its ends are steepest), to a thousandth
        const laid = (s: number) => ({ placed: level.lay(a, b, s), curve: curveOf(a, b, s), sag: s });
        const reads = (s: number): ReturnType<typeof laid> | null => {
          const l = laid(Math.floor(s * 1000) / 1000);
          return l.placed.length <= MAX_PIECES &&
            lineBreak(
              l.placed.map((q) => segmentOf(q)),
              l.curve,
            ) === null
            ? l
            : null;
        };
        const asked = reads(sag);
        if (asked) return asked;
        let best = reads(0);
        if (!best) return laid(0);
        let [lo, hi] = [0, sag];
        for (let i = 0; i < 10; i++) {
          const mid = (lo + hi) / 2;
          const l = reads(mid);
          if (l) [lo, best] = [mid, l];
          else hi = mid;
        }
        return best;
      },
    });
  }
  const chained = (p: ArrangePiece, axis: PieceAxis): void => {
    const own = pitchOf(axis);
    const upright = own > 1.45;
    tries.push({
      pitch: own,
      axis,
      can: upright
        ? `upright (a drop within ${String(LINE_READS.pitch)}° of plumb)`
        : `at ${deg(own)}° (within ${String(LINE_READS.pitch)}°)`,
      lay: () =>
        Math.abs(own - pitch) > (LINE_READS.pitch * Math.PI) / 180
          ? `its pieces ${upright ? "hang upright" : `are modelled at ${deg(own)}°`}, more than ${String(LINE_READS.pitch)}° off the run's ${deg(pitch)}°`
          : { placed: chainRun(p, axis, a, b, undefined, from), curve: curveOf(a, b, 0) },
    });
  };
  if (pieces.climber) chained(pieces.climber, climberAxis(pieces.climber));
  for (const p of pieces.sloped ?? []) chained(p, axisOf(p));
  if (pieces.upright) chained(pieces.upright, axisOf(pieces.upright));
  if (tries.length === 0) return { pieces: [], why: "the theme has no rope piece" };
  tries.sort((p, q) => Math.abs(p.pitch - pitch) - Math.abs(q.pitch - pitch));
  let first: string | null = null;
  for (const t of tries) {
    const laid = t.lay();
    if (typeof laid === "string") {
      first ??= laid;
      continue;
    }
    if (laid.placed.length > MAX_PIECES) {
      first ??= `the run would take ${String(laid.placed.length)} pieces (at most ${String(MAX_PIECES)})`;
      continue;
    }
    const broken = lineBreak(
      laid.placed.map((q) => segmentOf(q, t.axis)),
      laid.curve,
    );
    if (broken === null) return { pieces: laid.placed, ...(laid.sag !== undefined ? { sag: laid.sag } : {}) };
    first ??= broken;
  }
  // what the theme's pieces can lay: level, at their own slopes, upright
  const can = [...new Set(tries.map((t) => t.can))];
  return {
    pieces: [],
    why: `a run climbing at ${deg(pitch)}° cannot be laid as one line: ${first ?? "no piece fits it"}. TaleSpire turns pieces only about the upright, so a line is level rope, pieces modelled on a slope laid at that slope, or hanging pieces, and this theme's lie ${can.join(", ")}. Move an end so the run matches one of those${pieces.upright ? ", drop it upright" : ""}, or end a shroud at the rail beside its mast`,
  };
}

/**
 * Level rope laid from `a` to `b` (see the file header (a)): pieces end to end in plan (`planChain`, zigzagging between
 * two 15° steps when the run lies between them), the overshoot of the last shared out over the joints so none reaches
 * past an end, each set at the height of the sagging curve at its middle. Its `bound`: about how far apart in height a
 * run's ends may be for it to step at most the rope's thickness from piece to piece.
 */
function levelLayout(rope: ArrangePiece): {
  len: number;
  thick: number;
  bound: (H: number) => number;
  lay: (a: Point3, b: Point3, sag: number) => Placed[];
} {
  const axis = axisOf(rope);
  const A = axisVec(axis);
  const len = Math.hypot(A.x, A.z);
  const g = rope.variant.geom.size;
  const thick = Math.min(axis.thick, g.x, g.y, g.z);
  // (pieces of a run H: ceil(H / len); their middles from half a piece in at one end to half a piece in at the other)
  const count = (H: number): number => (H <= len ? 1 : Math.ceil(H / len - 1e-9));
  const bound = (H: number): number => {
    const n = count(H);
    return n <= 1 ? thick : (LINE_READS.step * thick * (n - 1) * H) / Math.max(1e-9, H - len);
  };
  const lay = (a: Point3, b: Point3, sag: number): Placed[] => {
    const V = sub(b, a);
    const H = Math.hypot(V.x, V.z);
    const span = Math.hypot(H, V.y);
    const flat = { ...b, y: a.y };
    const turns = turnsToward(A, V);
    const n = count(H);
    if (n > MAX_PIECES) return Array.from({ length: n }, () => ({ piece: rope, x: 0, y: 0, z: 0, yaw: 0 }));
    const u = { x: V.x / Math.max(1e-9, H), y: 0, z: V.z / Math.max(1e-9, H) };
    let at: Point3[];
    let yaw: number[];
    if (n === 1) {
      // one piece, its middle at the run's
      yaw = [turns[0] ?? 0];
      const W = turned(A, yaw[0] ?? 0);
      at = [sub(lerp(a, flat, 0.5), scale(W, 0.5))];
    } else {
      // end to end until one reaches the far end, then each drawn back along the run by its share of the last one's
      // overshoot (k of n - 1)
      const c = planChain(A, a, add(flat, scale(u, 2 * len)), turns);
      const reach = c.at.map((p, k) => dot(sub(add(p, turned(A, c.yaw[k] ?? 0)), a), u));
      const m = reach.findIndex((r) => r >= H - 1e-9) + 1;
      if (m <= 1) return [];
      at = c.at.slice(0, m);
      yaw = c.yaw.slice(0, m);
      const over = (reach[m - 1] ?? H) - H;
      at = at.map((p, k) => sub(p, scale(u, (over * k) / (m - 1))));
    }
    return at.map((p, k) => {
      const y = yaw[k] ?? 0;
      const W = turned(A, y);
      const mid = add(p, scale(W, 0.5));
      const t = Math.max(0, Math.min(1, dot(sub(mid, a), u) / Math.max(1e-9, H)));
      const h = a.y + V.y * t - 4 * sag * span * t * (1 - t);
      // (the axis's middle at the curve's height there: the rope's own body centred on its line)
      return placeAt(rope, axis, { x: p.x, y: h - A.y / 2, z: p.z }, y);
    });
  };
  return { len, thick, bound, lay };
}

/**
 * Where an end of a line is in the frame, on the side `s` (+1 left) for the ends that have a side (a yard's end, the
 * rail beside a mast, a point across), or why it cannot be found.
 */
export function lineEnd(ctx: MakerContext, end: ObjectLineEnd, s: 1 | -1): Point3 | string {
  const d: BodyFrame = ctx.frame;
  const L = d.plan.length;
  if ("along" in end) {
    // a stated point: on the object, its height over the deck actually there at that station and place across (a
    // raised end's deck, the waist's); off it, over the map surface actually there (the quay, the ground or the water a
    // site reads, MakerContext.ground), else over the floor of the level the object stands at (the deck on the hull's
    // rim stands at that floor), so height 0 rests on it
    return pointAt(ctx, end.along * L - L / 2, s * (end.across ?? 0), end.height ?? 0);
  }
  const target = ctx.parts.find((q) => q.id === end.on);
  if (!target) return `"${end.on}" is not a part of this object`;
  const rim = (x: number): Point3 => ({
    x,
    y: railTopAt(d, ctx.kit, x),
    z: s * halfWidthAt(closedOutline(sideAt(d, d.deck)), x),
  });
  // (a part's anchor points are read from the pieces its own maker built: ctx.built)
  const built = ctx.built.get(target.id);
  const named = (f: (name: string) => boolean): LocalBox[] =>
    (built ?? []).filter((q) => f(q.name)).flatMap((q) => q.pieces.map((x) => placedBox(x)));
  const upright = (boxes: readonly LocalBox[]): Point3 | string => {
    if (boxes.length === 0) return `"${end.on}" was not built`;
    const lo = boxes.reduce((a, b) => (b.min.y < a.min.y ? b : a));
    const hi = boxes.reduce((a, b) => (b.max.y > a.max.y ? b : a));
    const at = (q: LocalBox, y: number): Point3 => ({
      x: (q.min.x + q.max.x) / 2,
      y,
      z: (q.min.z + q.max.z) / 2,
    });
    const foot = at(lo, lo.min.y);
    const top = at(hi, hi.max.y);
    if (end.where === "foot") return foot;
    if (end.where === "top") return top;
    if (end.where === "rim") return rim(foot.x);
    return lerp(foot, top, 0.5);
  };
  switch (target.make) {
    case "mast": {
      const m = ctx.masts.find((q) => q.id === target.id);
      if (!m) return `the mast "${end.on}" was not built`;
      const name = `mast ${String(m.index + 1)}`;
      if (end.where === "end") {
        // the lowest yard's end on the asked side
        const yards = named((n) => n === `${name} yards`);
        if (yards.length === 0)
          return `the mast "${end.on}" has no yard across it (a fore-and-aft or bare rig): fix the line to its top, mid or foot`;
        const low = minOf(yards.map((q) => q.min.y));
        const row = yards.filter((q) => q.min.y < low + 0.05);
        const tip = row.reduce((a, b) => (s * (b.min.z + b.max.z) > s * (a.min.z + a.max.z) ? b : a));
        return {
          x: (tip.min.x + tip.max.x) / 2,
          y: (tip.min.y + tip.max.y) / 2,
          z: s > 0 ? tip.max.z - 0.1 : tip.min.z + 0.1,
        };
      }
      return upright(named((n) => n === name));
    }
    case "pole":
      if (end.where === "end") return `a pole has no end: write foot, mid or top`;
      return upright(named(() => true));
    case "spar": {
      // its end the forward tip of its outermost piece, its foot the inboard end of its innermost
      const boxes = named(() => true);
      if (boxes.length === 0) return `the spar "${end.on}" was not built`;
      const out = boxes.reduce((a, b) => (b.max.x > a.max.x ? b : a));
      const inb = boxes.reduce((a, b) => (b.min.x < a.min.x ? b : a));
      const q = end.where === "end" ? out : inb;
      const x = end.where === "end" ? q.max.x - 0.15 : q.min.x + 0.15;
      // (a rising spar's tip is at the top of its box, its heel at the bottom)
      const y = end.where === "end" ? Math.max(q.min.y, q.max.y - 0.15) : Math.min(q.max.y, q.min.y + 0.15);
      return { x, y, z: (q.min.z + q.max.z) / 2 };
    }
    case "house": {
      const box = houseBox(target, d, ctx.surfaces);
      if (!box) return `the house "${end.on}" was not built`;
      const xs = box.polygon.map((q) => q[0]);
      const zs = box.polygon.map((q) => q[1]);
      const cx = (minOf(xs) + maxOf(xs)) / 2;
      const cz = (minOf(zs) + maxOf(zs)) / 2;
      return {
        x: cx,
        y: end.where === "foot" ? box.floorY : end.where === "mid" ? (box.floorY + box.top) / 2 : box.top,
        z: cz,
      };
    }
    default:
      return `a line is fixed to a mast, a pole, a spar or a house, not a ${target.make}`;
  }
}

/** How near (tiles) its ends a line may meet another part (it is fixed there), and how far into a box's height it may. */
const CLASH_END = 0.4;
const CLASH_SHRINK = 0.05;

/**
 * The first part of its own object a line's pieces would pass through, in the plan's words, or null: every piece the
 * object built (its body and decks too), each by its own box at its placed turn, but other lines (ropes cross ropes) and
 * the pieces it is anchored to near each anchor, away from its ends; and the map under it off the object. A line through
 * a set sail, a pole, its own deck or bulwark reads as a rope drawn through solid things.
 */
function clashOf(
  ctx: MakerContext,
  p: ComposedPart,
  laid: readonly Placed[],
  axis: PieceAxis | undefined,
  ends: readonly Point3[],
): string | null {
  const points = laid.flatMap((q) => {
    const s = segmentOf(q, axis);
    const n = Math.max(2, Math.ceil(dist(s.a, s.b) / 0.1));
    return Array.from({ length: n + 1 }, (_, i) => lerp(s.a, s.b, i / n)).filter((x) =>
      ends.every((e) => dist(x, e) > CLASH_END),
    );
  });
  // a steep run from up a mast or a pole whose middle stands over the upright hangs inside it: a drop hangs from a
  // yard's or a spar's end, which reach out past the upright
  const [e0, e1] = ends;
  const drop =
    e0 !== undefined &&
    e1 !== undefined &&
    Math.atan2(Math.abs(e1.y - e0.y), Math.hypot(e1.x - e0.x, e1.z - e0.z)) >= DROP_LEAST;
  for (const e of [p.from, p.to]) {
    if (!drop || e === undefined || !("on" in e) || !["top", "mid", "foot"].includes(e.where)) continue;
    const target = ctx.parts.find((q) => q.id === e.on);
    if (target?.make !== "mast" && target?.make !== "pole") continue;
    // (the upright alone: a mast's stages, never its yards across)
    const mast = ctx.masts.find((m) => m.id === e.on);
    const own = mast ? `mast ${String(mast.index + 1)}` : null;
    const upright = (ctx.built.get(e.on) ?? [])
      .filter((q) => q.slot === "top" && (own === null || q.name === own))
      .flatMap((q) => q.pieces);
    const mid = lerp(e0, e1, 0.5);
    if (
      upright
        .map(placedBox)
        .some((b) => mid.x >= b.min.x && mid.x <= b.max.x && mid.z >= b.min.z && mid.z <= b.max.z)
    )
      return `it would hang inside "${e.on}" itself, from its ${e.where} straight down along it: hang a drop from a mast's yard end ("where": "end") or a spar's end`;
  }
  // the pieces it is anchored to, near each anchor: the part an end is fixed to, within CLASH_END of that end
  const anchored = (id: string, piece: Placed): boolean =>
    [p.from, p.to].some((e, i) => {
      const at = ends[i];
      if (e === undefined || !("on" in e) || e.on !== id || at === undefined) return false;
      const b = placedBox(piece);
      const gap = Math.hypot(
        Math.max(0, b.min.x - at.x, at.x - b.max.x),
        Math.max(0, b.min.y - at.y, at.y - b.max.y),
        Math.max(0, b.min.z - at.z, at.z - b.max.z),
      );
      return gap <= CLASH_END;
    });
  // every piece the object built (its body and decks, every part's: masts, yards, sails, houses, poles), each by its own
  // box at its placed turn, but other lines (ropes cross ropes) and its own anchor pieces
  for (const other of ctx.parts) {
    if (other.id === p.id || other.make === "line") continue;
    for (const q of ctx.built.get(other.id) ?? []) {
      for (const piece of q.pieces) {
        if (anchored(other.id, piece)) continue;
        const g = piece.piece.variant.geom.size;
        // (closed across, so a line between two abutting planks of a rail meets them; one resting on a top is clear)
        const inside = (x: Point3): boolean => {
          if (x.y <= piece.y + CLASH_SHRINK || x.y >= piece.y + g.y - CLASH_SHRINK) return false;
          const r = rotateXZ(x.x - piece.x, x.z - piece.z, -piece.yaw);
          return Math.abs(r.x) <= g.x / 2 + 1e-9 && Math.abs(r.z) <= g.z / 2 + 1e-9;
        };
        if (points.some(inside))
          return `it would pass through ${q.name === other.id ? `"${other.id}"` : `the ${q.name} of "${other.id}"`} ("${(piece.piece.variant.name ?? "a piece").trim()}")`;
      }
    }
  }
  // the map under it, off the object (a quay's edge it sags into, the ground): known where the object is placed
  const L = ctx.frame.plan.length;
  const under = ctx.ground;
  const dips = under
    ? points.find((x) => {
        if (deckAtStation(ctx.surfaces, x.x, x.z).deck) return false;
        const g = under(x.x, x.z);
        return g !== null && x.y < g.y - CLASH_SHRINK;
      })
    : undefined;
  if (dips)
    return `it would pass through the map's own floor off the object (a quay's edge or the ground there) near along ${round2((dips.x + L / 2) / L)}, across ${round2(Math.abs(dips.z))}`;
  return null;
}

/** A line's run on one side: its pieces and the sag they follow, or why none. */
interface SideRun {
  readonly pieces: Placed[];
  readonly sag?: number;
  readonly why?: string;
  /** Not built because it would meet another part of the object (`clashOf`). */
  readonly clash?: true;
}

/** A line: its rope from `from` to `to` on each side it is asked for, or why not (see the file header). */
export function makeLine(p: ComposedPart, ctx: MakerContext): Part[] {
  if (!p.from || !p.to) {
    ctx.notes.set(p.id, { built: "", why: "a line needs from and to" });
    return [];
  }
  const hint = p.opts?.hint;
  // (a line by hint: for each way a line is laid, the piece its words name that has that shape (lineShape): one lying
  // level, one modelled on a slope, one hanging straight; a drop never stands the theme's post for a hinted chain)
  const byShape = (shape: "level" | "sloped" | "hangs"): ArrangePiece | null =>
    hint === undefined ? null : ctx.kit.byHint(hint, { name: shape, accept: (q) => lineShape(q) === shape });
  const rope = hint !== undefined ? byShape("level") : ctx.kit.piece(kitOr(ctx.kit, "shipRope", "rope"));
  const hintSloped = byShape("sloped");
  const sloped = hint !== undefined ? (hintSloped ? [hintSloped] : []) : ctx.kit.mix("shipRopeSloped");
  // (a drop: a rope hanging straight when the theme has one, else its thinnest upright)
  const upright =
    hint !== undefined
      ? byShape("hangs")
      : (ctx.kit.piece("shipRopeHanging") ?? ctx.kit.piece("pole") ?? ctx.kit.piece("post"));
  const sides: Array<1 | -1> = p.opts?.side === "right" ? [-1] : p.opts?.side === "both" ? [1, -1] : [1];
  const sag = p.opts?.sag ?? 0.03;
  const out: Placed[] = [];
  let span = 0;
  let level = true;
  let sagged = sag;
  let moved = "";
  for (const s of sides) {
    const a = lineEnd(ctx, p.from, s);
    const b = lineEnd(ctx, p.to, s);
    if (typeof a === "string" || typeof b === "string") {
      ctx.notes.set(p.id, {
        built: "",
        why: typeof a === "string" ? `its start: ${a}` : `its end: ${b as string}`,
      });
      return [];
    }
    // (a line from a mast to the rail beside it is a shroud: it climbs with the kit's ratlines when there are some)
    const shroud = hint === undefined && [p.from, p.to].some((e) => "on" in e && e.where === "rim");
    const pieces: LinePieces = {
      rope,
      sloped,
      upright,
      climber: shroud ? ctx.kit.piece("shipShrouds") : null,
    };
    const axisFor = (q: Placed): PieceAxis =>
      pieces.climber && q.piece === pieces.climber ? climberAxis(pieces.climber) : axisOf(q.piece);
    // a run that reads as one line and passes through no other part of the object, else why not
    // (a chained run meets exactly the end fixed to a part, when only one is: a stated point takes what is left over)
    const onPart = (e: ObjectLineEnd): boolean => "on" in e;
    const exact = onPart(p.from) === onPart(p.to) ? undefined : onPart(p.from) ? "a" : "b";
    const tryRun = (x: Point3, y: Point3): SideRun => {
      const r = lineRun(pieces, x, y, sag, exact);
      if (r.why !== undefined) return r;
      const hit = clashOf(ctx, p, r.pieces, r.pieces[0] ? axisFor(r.pieces[0]) : undefined, [x, y]);
      if (hit === null) return r;
      // (a sagging rope that dips into something under it is drawn straight across, when that clears it)
      if ((r.sag ?? 0) > 0) {
        const straight = lineRun(pieces, x, y, 0, exact);
        if (
          straight.why === undefined &&
          clashOf(ctx, p, straight.pieces, straight.pieces[0] ? axisFor(straight.pieces[0]) : undefined, [
            x,
            y,
          ]) === null
        )
          return straight;
      }
      return { pieces: [], why: hit, clash: true };
    };
    let run = tryRun(a, b);
    let [ra, rb] = [a, b];
    // a run no piece reads along, or one through another part: an end fixed up a mast or a pole slides along it to
    // where a piece's own slope from the other end meets it (parts-method rule 1: move the point to fit the piece), and
    // says where it ended up
    if (run.why !== undefined) {
      const slid = slideToFit(ctx, p, s, a, b, pieces, tryRun);
      if (slid && "run" in slid) {
        run = slid.run;
        [ra, rb] = [slid.a, slid.b];
        moved = slid.said;
      } else if (slid && !run.clash) {
        // (an end moved to fit would meet another part: said with the run's own reason)
        run = { pieces: [], why: `${run.why ?? ""}; ${slid.blocked}`, clash: true };
      }
    } else {
      // a chained run laid near its pieces' pitch leaves its upper end up to LINE_READS.end beside where it is fixed: an
      // end up a mast or a pole slides to the pieces' exact pitch instead, so the rope meets it
      const first = run.pieces[0];
      if (first && !run.pieces.every((q) => q.piece === rope || q.piece === upright)) {
        const ax = axisFor(first);
        const k =
          (ax.hi[1] - ax.lo[1]) / Math.max(1e-6, Math.hypot(ax.hi[0] - ax.lo[0], ax.hi[2] - ax.lo[2]));
        const exact = slideToFit(ctx, p, s, a, b, pieces, tryRun, k);
        if (exact && "run" in exact) {
          run = exact.run;
          [ra, rb] = [exact.a, exact.b];
          moved = exact.said;
        }
      }
    }
    ctx.anchors.set(p.id, [...(ctx.anchors.get(p.id) ?? []), ra, rb]);
    if (run.why !== undefined) {
      // (by hint: the ways no piece of those words can lay, said)
      const none = [
        ...(rope ? [] : ["lies level"]),
        ...(sloped.length > 0 ? [] : ["is modelled on a slope"]),
        ...(upright ? [] : ["hangs straight"]),
      ];
      // (and what hangs instead: the theme's own hanging rope, by no hint)
      const hangsInstead =
        ctx.kit.piece("shipRopeHanging") ?? ctx.kit.byHint("rope", { name: "hangs", accept: hangs });
      const hinted =
        hint !== undefined && none.length > 0
          ? `; no stock piece named by "${hint}" ${none.join(" or ")} as a length of line${!upright && hangsInstead ? `: for a drop leave opts.hint out, and "${(hangsInstead.variant.name ?? "a rope").trim()}" hangs` : ""}`
          : "";
      // (in the plan's words: the run between its ends as written, and where each landed)
      const rise = Math.abs(b.y - a.y);
      const flat = Math.hypot(b.x - a.x, b.z - a.z);
      const asWritten = `; as written it runs from ${endSaid(ctx, p.from, a)} to ${endSaid(ctx, p.to, b)}, ${round2(rise)} up over ${round2(flat)} across (${deg(Math.atan2(rise, flat))}°)`;
      ctx.notes.set(p.id, {
        built: "",
        why: /would pass through [^;]*$/.test(run.why)
          ? `${run.why}: move an end so the line runs clear of it (fix it higher on a mast or pole, at the rail's top, or past the part)${asWritten}${hinted}`
          : `${run.why}${asWritten}${hinted}`,
      });
      return [];
    }
    span = Math.hypot(rb.x - ra.x, rb.y - ra.y, rb.z - ra.z);
    level = run.pieces.every((q) => q.piece === rope);
    sagged = Math.min(sagged, run.sag ?? sag);
    pushAll(out, run.pieces);
  }
  const name = (out[0]?.piece.variant.name ?? "rope").trim();
  // (asked versus built: a sag its level pieces cannot follow is laid shallower, and said)
  const sagSaid =
    sagged < sag
      ? `sagging ${String(sagged)} of its span (the deepest its level pieces follow as one line clear of what is under it; ${String(sag)} was asked)`
      : `sagging ${String(sag)} of its span`;
  ctx.made.set(
    p.id,
    `a line ${(Math.round(span * 10) / 10).toString()} long of "${name}" (${String(out.length / sides.length)} pieces${sides.length > 1 ? " a side" : ""}), ${level ? sagSaid : out.every((q) => q.piece === upright) ? "hanging plumb" : "straight along its pieces' own slope"}${moved ? `; ${moved}` : ""}`,
  );
  // (kept whole when a level's budget thins its pieces: a line with every other piece thinned is dashes in the air)
  return [part(p.id, "rigging", out, { rung: 100, kind: "silhouette", hold: "line" })];
}

/**
 * The share of its upright's height an end fixed to a mast or a pole may slide along, by where it was fixed: a top's
 * end within the upper half, a middle's within the middle half, a foot's within the lowest quarter (a forestay slid to
 * knee height is no longer a forestay: past these it is not built, and the model is told).
 */
const SLIDE_SPAN: Readonly<Record<"top" | "mid" | "foot", readonly [number, number]>> = {
  top: [0.5, 1],
  mid: [0.25, 0.75],
  foot: [0, 0.25],
};

/** The height range an end fixed to an upright part may slide along (SLIDE_SPAN) and its foot's height, or null. */
function slideRange(
  ctx: MakerContext,
  end: ObjectLineEnd,
  s: 1 | -1,
  /** The whole upright: a shroud's net climbs from the rail as far as it reaches up its mast. */
  whole = false,
): [number, number, number] | null {
  if (!("on" in end) || (end.where !== "top" && end.where !== "mid" && end.where !== "foot")) return null;
  const target = ctx.parts.find((q) => q.id === end.on);
  if (target?.make !== "mast" && target?.make !== "pole") return null;
  const foot = lineEnd(ctx, { ...end, where: "foot" }, s);
  const top = lineEnd(ctx, { ...end, where: "top" }, s);
  if (typeof foot === "string" || typeof top === "string") return null;
  const [lo, hi] = whole ? [0, 1] : SLIDE_SPAN[end.where];
  const h = top.y - foot.y;
  return [foot.y + lo * h, foot.y + hi * h, foot.y];
}

/**
 * A run that reads as one line and passes through no other part with an end moved (the other end kept): slid along the
 * mast or pole it is fixed to, level with the other end or at the slope of each of the theme's pieces modelled on one,
 * up or down; or a stated end under a steep run hung plumb under the other (`DROP`); the least move first; or null.
 */
function slideToFit(
  ctx: MakerContext,
  p: ComposedPart,
  s: 1 | -1,
  a: Point3,
  b: Point3,
  pieces: LinePieces,
  tryRun: (a: Point3, b: Point3) => SideRun,
  /** Only to this slope (rise over run) along a mast or pole: a chained run's own piece, to meet its end exactly. */
  exact?: number,
): { run: SideRun; a: Point3; b: Point3; said: string } | { blocked: string } | null {
  if (!p.from || !p.to) return null;
  // (level rope; a shroud climbs with its net when the theme has one, else the sloped pieces)
  const chained = (pieces.climber ? [climberAxis(pieces.climber)] : (pieces.sloped ?? []).map(axisOf)).map(
    (ax) => (ax.hi[1] - ax.lo[1]) / Math.max(1e-6, Math.hypot(ax.hi[0] - ax.lo[0], ax.hi[2] - ax.lo[2])),
  );
  const slopes = exact !== undefined ? [exact] : [...(pieces.rope ? [0] : []), ...chained];
  // a run steeper than every piece modelled on a slope lays (past its own pitch and LINE_READS.pitch) is a drop
  const drop = Math.max(
    DROP_LEAST,
    maxOf(chained.map((k) => Math.atan(k) + (LINE_READS.pitch * Math.PI) / 180)),
  );
  const tries: Array<{ a: Point3; b: Point3; cost: number; said: string }> = [];
  const L = ctx.frame.plan.length;
  for (const [end, fixed, free, first] of [
    [p.to, a, b, false],
    [p.from, b, a, true],
  ] as const) {
    const ends = (moved: Point3) => (first ? { a: moved, b: fixed } : { a: fixed, b: moved });
    // a stated end under a steep run (a hoist, a fall, an anchor cable) hangs plumb under the other end, on the deck or
    // the map there: a hanging line is plumb, wherever the text put its foot
    const h = Math.hypot(free.x - fixed.x, free.z - fixed.z);
    if (
      exact === undefined &&
      "along" in end &&
      pieces.upright &&
      h > 1e-6 &&
      Math.atan2(fixed.y - free.y, h) > drop
    ) {
      const moved = pointAt(ctx, fixed.x, fixed.z, end.height ?? 0);
      const along = Math.round(((moved.x + L / 2) / L) * 100) / 100;
      if (moved.y < fixed.y)
        tries.push({
          ...ends(moved),
          cost: h,
          said: `its end at along ${String(end.along)} moved ${round2(h)} to hang plumb under its other end (to along ${String(along)}, across ${round2(Math.abs(moved.z))}, ${round2(end.height ?? 0)} over what is there)`,
        });
    }
    // a stated foot of a sloping run moves along the run, toward or away from the other end, to where a piece's own
    // slope from that end meets what is under it (at most a quarter of the run, and a tile at least)
    if ("along" in end && h > 1e-6)
      for (const k of slopes.filter((q) => q > 0)) {
        const dir = { x: (free.x - fixed.x) / h, y: 0, z: (free.z - fixed.z) / h };
        let moved = free;
        for (let i = 0; i < 2; i++) {
          const run = Math.abs(fixed.y - moved.y) / k;
          moved = pointAt(ctx, fixed.x + dir.x * run, fixed.z + dir.z * run, end.height ?? 0);
        }
        const by = Math.hypot(moved.x - free.x, moved.z - free.z);
        const run = Math.hypot(moved.x - fixed.x, moved.z - fixed.z);
        if (by < 1e-6 || by > Math.max(1, h / 4) || Math.abs(Math.abs(fixed.y - moved.y) / k - run) > 0.05)
          continue;
        tries.push({
          ...ends(moved),
          cost: by,
          said: `its end at along ${String(end.along)} moved ${round2(by)} along the run to meet its pieces' own slope (to along ${round2((moved.x + L / 2) / L)}, across ${round2(Math.abs(moved.z))})`,
        });
      }
    const range = slideRange(ctx, end, s, !!pieces.climber);
    if (!range || !("on" in end)) continue;
    for (const k of slopes)
      for (const sign of k === 0 ? [1] : [1, -1]) {
        const y = fixed.y + sign * h * k;
        if (
          y < Math.max(range[0], range[2] + 0.3) - 1e-9 ||
          y > range[1] + 1e-9 ||
          Math.abs(y - free.y) < 1e-6
        )
          continue;
        tries.push({
          ...ends({ ...free, y }),
          cost: Math.abs(y - free.y),
          said: `its end on "${end.on}" moved ${y < free.y ? "down" : "up"} ${round2(Math.abs(y - free.y))}, to ${round2(y - range[2])} up it, ${k === 0 ? "to lie level" : "to keep to its pieces' own slope"}`,
        });
      }
  }
  tries.sort((x, y) => x.cost - y.cost);
  let blocked: string | undefined;
  for (const t of tries) {
    const run = tryRun(t.a, t.b);
    if (run.why === undefined) return { run, a: t.a, b: t.b, said: t.said };
    if (run.clash) blocked ??= `${t.said.replace(/^its /, "with its ")}, ${run.why}`;
  }
  return blocked !== undefined ? { blocked } : null;
}

/**
 * How steep (radians above level) a run from a stated end is at least to be a drop, that end hung plumb under the other
 * (`slideToFit`): and steeper than every piece modelled on a slope the theme lays.
 */
const DROP_LEAST = (60 * Math.PI) / 180;

/**
 * A stated point of the frame at (x, z), `height` over what is under it: the deck actually there on the object, else
 * the map surface there (MakerContext.ground), else the floor of the level the object stands at (the deck on its rim).
 */
function pointAt(ctx: MakerContext, x: number, z: number, height: number): Point3 {
  return { x, y: surfaceAt(ctx, x, z).y + height, z };
}

/** What is under a point of the frame (see `pointAt`) and its height, in the plan's words. */
function surfaceAt(ctx: MakerContext, x: number, z: number): { y: number; what: string } {
  const on = deckAtStation(ctx.surfaces, x, z).deck;
  if (on) return { y: on.y, what: "the deck" };
  return ctx.ground?.(x, z) ?? { y: ctx.frame.rim, what: "the level's floor beside it" };
}

/**
 * Where a line's end landed, in the plan's words: a part's anchor, or a stated point with what it stands over and how
 * high (so one edit of the plan fixes a refused run).
 */
function endSaid(ctx: MakerContext, end: ObjectLineEnd, at: Point3): string {
  if ("on" in end) return `"${end.on}"'s ${end.where}`;
  const under = surfaceAt(ctx, at.x, at.z);
  return `along ${String(end.along)}, across ${String(end.across ?? 0)}, ${round2(at.y - under.y)} over ${under.what}`;
}
