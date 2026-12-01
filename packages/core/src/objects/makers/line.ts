/**
 * The `line` maker: a rope between two points (shrouds, stays, a mooring line to a bollard, a washing line between two
 * poles, an anchor cable). One rule for a run between any two points in 3D (`lineRun`), whose ends are resolved from
 * what the plan names (`lineEnd`): a point on another part (a mast's or pole's foot, mid or top, a mast's lowest yard
 * end, the rail beside it; a spar's end; a house's top) or a point in the object's frame, which may lie off the object.
 *
 * TaleSpire turns a piece about the vertical only, so a line keeps to its pieces' own slope (parts-method rule 1): a
 * gentle run is level rope pieces end to end, each set at the height of the sagging curve at its middle; a steep one is
 * a piece modelled on a slope (the ship kit's sloped rope, measured at about 63°: palette/lineAxes.ts) or a climbing net
 * (a shroud to the rail) chained along its own axis; a drop is thin uprights stacked. Each piece the theme has is tried,
 * the nearest its pitch to the run's first, and the first whose pieces read as one continuous line (`lineBreak`: each
 * touches or nearly touches the next and keeps to the line) is built. A run no piece reads along (a stay at 45° in a
 * theme whose ropes lie level or climb at 63°) builds nothing, and the model is told the slopes its pieces can lay and
 * what would work. Sag is a parabola under the straight line, `sag` x the span at the middle, on level ropes only (a
 * chained line is straight). One code path for a rope between two points: the masts' shrouds are chained here too.
 */
import {
  lengthwise,
  placedBox,
  snapYaw,
  type ArrangePiece,
  type LocalBox,
  type Placed,
} from "../../arrange/piece";
import { transform } from "../../arrange/transform";
import type { ObjectLineEnd } from "../../contracts/plan";
import { pieceAxis, type PieceAxis } from "../../palette/lineAxis";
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

/**
 * What reads as one continuous line (tiles, degrees): each piece's axis within `turn` of the line's direction where it
 * lies (a level rope's `levelTurn`) and no farther than `stray` from the line (its sag included), each piece touching
 * the next as seen (the gap between one's body and the next's at most `join` of the thinner one's thickness: a rope
 * 0.13 thick stepped 0.25 is a staircase of dashes), and the first and last within `end` of the line's ends. A run whose
 * pieces cannot keep to these is laid another way or not built (level rods up a steep run, or upright ones stepping
 * across a slanting one, read as debris in the air, not a rope). The same for every kind of piece.
 */
export const LINE_READS = { turn: 8, levelTurn: 15, join: 0.25, end: 0.5, stray: 0.5 } as const;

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

const sub = (p: Point3, q: Point3): Point3 => ({ x: p.x - q.x, y: p.y - q.y, z: p.z - q.z });
const dot = (p: Point3, q: Point3): number => p.x * q.x + p.y * q.y + p.z * q.z;
const lerp = (p: Point3, q: Point3, t: number): Point3 => ({
  x: p.x + (q.x - p.x) * t,
  y: p.y + (q.y - p.y) * t,
  z: p.z + (q.z - p.z) * t,
});
const dist = (p: Point3, q: Point3): number => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);

/** The distance from point `p` to segment `s`. */
function toSegment(p: Point3, a: Point3, b: Point3): number {
  const d = sub(b, a);
  const l = dot(d, d);
  const t = l > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), d) / l)) : 0;
  return dist(p, lerp(a, b, t));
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

/**
 * Why the segments of a line laid in order from `a` to `b` do not read as one continuous line (LINE_READS), or null
 * when they do. `curve` is the line they follow (a straight run, or one sagging), sampled from `a` to `b`. Every maker
 * that lays a line passes its pieces through this (test/unit/objects/lineReads.test.ts).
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
    // (a level piece overlaps the next along most of its length, stepping to the curve: it may lean off a little more)
    const level = Math.abs(d.y) < 0.02 * Math.hypot(d.x, d.z);
    if (turn > (level ? LINE_READS.levelTurn : LINE_READS.turn))
      return `its piece ${String(k + 1)} would lie ${turn.toFixed(0)}° off the line's direction (a piece's own slope must be near the run's)`;
    const off = Math.max(toCurve(s.a), toCurve(s.b), toCurve(lerp(s.a, s.b, 0.5)));
    if (off > LINE_READS.stray)
      return `its piece ${String(k + 1)} would stand ${off.toFixed(2)} off the line (a piece's own slope must be near the run's)`;
  }
  const joins = lineJoins(segs);
  const k = joins.findIndex((j) => j > LINE_READS.join);
  if (k >= 0)
    return `its pieces ${String(k + 1)} and ${String(k + 2)} would show a gap of ${(joins[k] ?? 0).toFixed(1)} times the rope's thickness`;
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

/**
 * Pieces chained along their own axis from `a` to `b` (whichever is lower first): each turned so its axis climbs along
 * the run's plan direction (15° steps), the first one's low end at the lower end, the last one's high end at the upper
 * end, the rest spread evenly between, overlapping as they must. `n` pieces when given, else the fewest whose joints
 * read as one line (LINE_READS), else the fewest that reach.
 */
export function chainRun(piece: ArrangePiece, axis: PieceAxis, a: Point3, b: Point3, n?: number): Placed[] {
  const [lo, hi] = b.y >= a.y ? [a, b] : [b, a];
  const A: Point3 = {
    x: axis.hi[0] - axis.lo[0],
    y: axis.hi[1] - axis.lo[1],
    z: axis.hi[2] - axis.lo[2],
  };
  const len = Math.hypot(A.x, A.y, A.z);
  const V = sub(hi, lo);
  const span = Math.hypot(V.x, V.y, V.z);
  const plan = Math.hypot(V.x, V.z);
  const own = Math.hypot(A.x, A.z);
  // the turn that sets the axis's plan direction along the run's (a vertical run or axis: unturned)
  const yaw =
    plan > 1e-6 && own > 1e-6 ? snapYaw(((Math.atan2(V.x, V.z) - Math.atan2(A.x, A.z)) * 180) / Math.PI) : 0;
  const r = rotateXZ(A.x, A.z, yaw);
  const Aw: Point3 = { x: r.x, y: A.y, z: r.z };
  const mid = rotateXZ((axis.lo[0] + axis.hi[0]) / 2, (axis.lo[2] + axis.hi[2]) / 2, yaw);
  const midY = (axis.lo[1] + axis.hi[1]) / 2;
  const lay = (m: number): Placed[] =>
    Array.from({ length: m }, (_, k) => {
      // pieces exactly end to end (the run is m of the axis): piece k's low end at k axes up the run
      if (Math.hypot(V.x - m * Aw.x, V.y - m * Aw.y, V.z - m * Aw.z) < 1e-6)
        return {
          piece,
          x: lo.x + Aw.x * (k + 0.5) - mid.x,
          y: lo.y + Aw.y * k - axis.lo[1],
          z: lo.z + Aw.z * (k + 0.5) - mid.z,
          yaw,
        };
      // else the piece's centre: its low end at `lo` for the first, its high end at `hi` for the last
      const c =
        m === 1
          ? lerp(lo, hi, 0.5)
          : {
              x: lo.x + Aw.x / 2 + ((V.x - Aw.x) * k) / (m - 1),
              y: lo.y + Aw.y / 2 + ((V.y - Aw.y) * k) / (m - 1),
              z: lo.z + Aw.z / 2 + ((V.z - Aw.z) * k) / (m - 1),
            };
      return { piece, x: c.x - mid.x, y: c.y - midY, z: c.z - mid.z, yaw };
    });
  if (n !== undefined) return lay(n);
  const fewest = Math.max(1, Math.ceil(span / Math.max(0.1, len)));
  const curve = curveOf(lo, hi, 0);
  for (let m = fewest; m <= Math.min(MAX_PIECES, 3 * fewest + 2); m++) {
    const placed = lay(m);
    if (
      lineBreak(
        placed.map((q) => segmentOf(q, axis)),
        curve,
      ) === null
    )
      return placed;
  }
  return lay(fewest);
}

/** The pieces a theme lays a line from: a level rope, ropes modelled on a slope, a thin upright, a climbing net. */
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
 * Each piece the theme has is tried, nearest its own pitch to the run's first: a level rope (laid end to end and
 * stepped to the sag's curve), a rope modelled on a slope or a climbing net (chained along its own axis), a thin upright
 * (stacked). The first whose pieces read as one continuous line (`lineBreak`) is the line; none, and nothing is built.
 */
export function lineRun(
  pieces: LinePieces,
  a: Point3,
  b: Point3,
  sag: number,
): { pieces: Placed[]; why?: string; sag?: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const dy = b.y - a.y;
  const H = Math.hypot(dx, dz);
  const pitch = Math.atan2(Math.abs(dy), H);
  const tries: Array<{
    pitch: number;
    lay: () => { placed: Placed[]; curve: Point3[]; sag?: number } | string;
    axis?: PieceAxis;
  }> = [];
  const { rope } = pieces;
  if (rope)
    tries.push({
      pitch: 0,
      lay: () => {
        const len = rope.measures.length;
        if (H < SHORTEST * len)
          return `the run is ${(Math.round(H * 10) / 10).toString()} long, under ${String(SHORTEST)} of the rope piece's ${(Math.round(len * 10) / 10).toString()}`;
        // the sag asked, else the deepest its level pieces follow as one line (its ends are steepest)
        const laid = (s: number) => ({ placed: levelRun(rope, a, b, s), curve: curveOf(a, b, s), sag: s });
        for (const s of [sag, 0.75 * sag, 0.5 * sag, 0.25 * sag]) {
          const l = laid(Math.round(s * 1000) / 1000);
          if (
            l.placed.length <= MAX_PIECES &&
            lineBreak(
              l.placed.map((q) => segmentOf(q)),
              l.curve,
            ) === null
          )
            return l;
        }
        return laid(0);
      },
    });
  const chained = (p: ArrangePiece, axis: PieceAxis): void => {
    const A = { x: axis.hi[0] - axis.lo[0], y: axis.hi[1] - axis.lo[1], z: axis.hi[2] - axis.lo[2] };
    tries.push({
      pitch: Math.atan2(A.y, Math.hypot(A.x, A.z)),
      axis,
      lay: () => ({ placed: chainRun(p, axis, a, b), curve: curveOf(a, b, 0) }),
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
  const can = [
    ...new Set(
      tries.map((t) =>
        t.pitch < 0.1
          ? `level (a run under about ${String(LINE_READS.levelTurn)}°)`
          : t.pitch > 1.45
            ? `upright (a drop steeper than about ${String(90 - LINE_READS.turn)}°)`
            : `at ${deg(t.pitch)}° (give or take ${String(LINE_READS.turn)}°)`,
      ),
    ),
  ];
  return {
    pieces: [],
    why: `a run climbing at ${deg(pitch)}° cannot be laid as one line: ${first ?? "no piece fits it"}. TaleSpire turns pieces only about the upright, so a line keeps to its pieces' own slope, and this theme's lie ${can.join(", ")}. Move an end so the run is gentler or matches one of those, drop it upright, or end a shroud at the rail beside its mast`,
  };
}

/**
 * A level rope from `a` to `b`: as many pieces as cover the run end to end (each overlapping the next a little) and as
 * many more as keep each step of height within the rope's thickness, each turned along the run's plan direction and set at
 * the height of the sagging curve at its middle.
 */
function levelRun(rope: ArrangePiece, a: Point3, b: Point3, sag: number): Placed[] {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const dy = b.y - a.y;
  const H = Math.hypot(dx, dz);
  const span = Math.hypot(H, dy);
  const len = rope.measures.length;
  // the pieces' middles from half a piece in from one end to half a piece in from the other (none reaches past an
  // end), as many as cover the run and keep each step of height within the rope's own thickness where the sag's curve is
  // steepest (an end), so each piece touches the next as seen (LINE_READS.join)
  const g = rope.variant.geom.size;
  const STEP = Math.min(g.x, g.y, g.z) * (1 + LINE_READS.join / 2);
  const t0 = H > len ? len / (2 * H) : 0.5;
  const D = sag * span;
  const steepest = Math.max(Math.abs(dy - 4 * D), Math.abs(dy + 4 * D));
  const n =
    t0 >= 0.5
      ? 1
      : Math.max(Math.ceil((H - len) / (0.92 * len)), Math.ceil(((1 - 2 * t0) * steepest) / STEP), 1) + 1;
  if (n > MAX_PIECES) return Array.from({ length: n }, () => ({ piece: rope, x: 0, y: 0, z: 0, yaw: 0 }));
  // (a lengthwise piece runs along +x; turned clockwise by this it runs along the plan direction)
  const turn = (Math.atan2(-dz, dx) * 180) / Math.PI;
  const thick = rope.variant.geom.size.y;
  const out: Placed[] = [];
  for (let k = 0; k < n; k++) {
    const t = n === 1 ? 0.5 : t0 + ((1 - 2 * t0) * k) / (n - 1);
    const p = { x: a.x + dx * t, z: a.z + dz * t, y: a.y + dy * t - 4 * sag * span * t * (1 - t) };
    pushAll(out, transform(lengthwise(rope), { turn, dx: p.x, dy: p.y - thick / 2, dz: p.z }));
  }
  return out;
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
    // raised end's deck, the waist's); off it, over the floor of the level the object stands at (the deck on the
    // hull's rim stands at that floor: a quay's top beside a moored hull), so height 0 rests on it
    const x = end.along * L - L / 2;
    const z = s * (end.across ?? 0);
    const on = deckAtStation(ctx.surfaces, x, z).deck;
    return { x, y: (on ? on.y : d.rim) + (end.height ?? 0), z };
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

/** A line: its rope from `from` to `to` on each side it is asked for, or why not (see the file header). */
export function makeLine(p: ComposedPart, ctx: MakerContext): Part[] {
  if (!p.from || !p.to) {
    ctx.notes.set(p.id, { built: "", why: "a line needs from and to" });
    return [];
  }
  const hint = p.opts?.hint;
  // (a piece by hint is laid level, or along its own slope when its mesh has one)
  const hinted = hint !== undefined ? ctx.kit.byHint(hint) : null;
  const hintSloped = hinted !== null && pieceAxis(hinted.variant.uuid, hinted.variant.geom) !== undefined;
  const rope =
    hint !== undefined ? (hintSloped ? null : hinted) : ctx.kit.piece(kitOr(ctx.kit, "shipRope", "rope"));
  const sloped =
    hint !== undefined ? (hinted !== null && hintSloped ? [hinted] : []) : ctx.kit.mix("shipRopeSloped");
  // (a drop: a rope hanging straight when the theme has one, else its thinnest upright)
  const upright =
    hint !== undefined
      ? (ctx.kit.piece("pole") ?? ctx.kit.piece("post"))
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
    let run = lineRun(pieces, a, b, sag);
    let [ra, rb] = [a, b];
    // a run no piece reads along: an end fixed up a mast or a pole slides along it to where a piece's own slope from
    // the other end meets it (parts-method rule 1: move the point to fit the piece), and says so
    if (run.why !== undefined) {
      const slid = slideToFit(ctx, p, s, a, b, pieces);
      if (slid) {
        run = slid.run;
        [ra, rb] = [slid.a, slid.b];
        moved = slid.said;
      }
    }
    ctx.anchors.set(p.id, [...(ctx.anchors.get(p.id) ?? []), ra, rb]);
    if (run.why !== undefined) {
      ctx.notes.set(p.id, { built: "", why: run.why });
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
      ? `sagging ${String(sagged)} of its span (the deepest its level pieces follow as one line; ${String(sag)} was asked)`
      : `sagging ${String(sag)} of its span`;
  ctx.made.set(
    p.id,
    `a line ${(Math.round(span * 10) / 10).toString()} long of "${name}" (${String(out.length / sides.length)} pieces${sides.length > 1 ? " a side" : ""}), ${level ? sagSaid : "straight along its pieces' own slope"}${moved ? `; ${moved}` : ""}`,
  );
  // (kept whole when a level's budget thins its pieces: a line with every other piece thinned is dashes in the air)
  return [part(p.id, "rigging", out, { rung: 100, kind: "silhouette", hold: "line" })];
}

/** The height range an end fixed to an upright part may slide along (its foot to its top), or null. */
function slideRange(ctx: MakerContext, end: ObjectLineEnd, s: 1 | -1): [number, number] | null {
  if (!("on" in end) || (end.where !== "top" && end.where !== "mid" && end.where !== "foot")) return null;
  const target = ctx.parts.find((q) => q.id === end.on);
  if (target?.make !== "mast" && target?.make !== "pole") return null;
  const foot = lineEnd(ctx, { ...end, where: "foot" }, s);
  const top = lineEnd(ctx, { ...end, where: "top" }, s);
  return typeof foot === "string" || typeof top === "string" ? null : [foot.y, top.y];
}

/**
 * A run that reads as one line with an end slid along the mast or pole it is fixed to (the other end kept), at the
 * slope of each of the theme's sloped pieces in turn, nearest the asked end first; or null.
 */
function slideToFit(
  ctx: MakerContext,
  p: ComposedPart,
  s: 1 | -1,
  a: Point3,
  b: Point3,
  pieces: LinePieces,
): { run: { pieces: Placed[]; why?: string }; a: Point3; b: Point3; said: string } | null {
  if (!p.from || !p.to) return null;
  // (a shroud climbs with its net when the theme has one)
  const slopes = (pieces.climber ? [climberAxis(pieces.climber)] : (pieces.sloped ?? []).map(axisOf)).map(
    (ax) => (ax.hi[1] - ax.lo[1]) / Math.max(1e-6, Math.hypot(ax.hi[0] - ax.lo[0], ax.hi[2] - ax.lo[2])),
  );
  const tries: Array<{ a: Point3; b: Point3; moved: Point3; was: Point3; on: string }> = [];
  for (const [end, fixed, free, first] of [
    [p.to, a, b, false],
    [p.from, b, a, true],
  ] as const) {
    const range = slideRange(ctx, end, s);
    if (!range || !("on" in end)) continue;
    const h = Math.hypot(free.x - fixed.x, free.z - fixed.z);
    for (const k of slopes) {
      const y = fixed.y + Math.sign(free.y - fixed.y || 1) * h * k;
      if (y < range[0] + 0.3 || y > range[1] + 1e-9) continue;
      const moved = { ...free, y };
      tries.push(
        first
          ? { a: moved, b: fixed, moved, was: free, on: end.on }
          : { a: fixed, b: moved, moved, was: free, on: end.on },
      );
    }
  }
  tries.sort((x, y) => Math.abs(x.moved.y - x.was.y) - Math.abs(y.moved.y - y.was.y));
  for (const t of tries) {
    const run = lineRun(pieces, t.a, t.b, 0);
    if (run.why === undefined)
      return {
        run,
        a: t.a,
        b: t.b,
        said: `its end on "${t.on}" moved ${t.moved.y < t.was.y ? "down" : "up"} ${(Math.round(Math.abs(t.moved.y - t.was.y) * 10) / 10).toString()} to keep to its pieces' own slope`,
      };
  }
  return null;
}
