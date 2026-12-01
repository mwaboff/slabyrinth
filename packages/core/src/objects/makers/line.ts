/**
 * The `line` maker: a rope between two points (shrouds, stays, a mooring line to a bollard, a washing line between two
 * poles, an anchor cable). One rule for a run between any two points in 3D (`lineRun`), whose ends are resolved from
 * what the plan names (`lineEnd`): a point on another part (a mast's or pole's foot, mid or top, a mast's lowest yard
 * end, the rail beside it; a spar's end; a house's top) or a point in the object's frame, which may lie off the object.
 *
 * TaleSpire turns a piece about the vertical only, so a sloped rope is laid as a run of level rope pieces, each turned
 * along the run's plan direction and set at the height of the curve at its middle: as many as cover the run end to end
 * (each overlapping the next a little) and as many more as keep each step of height a quarter tile or less, so a steep
 * rope reads as one line climbing, not a stair of gaps. Steeper than 2.5 up per 1 along, a rope hangs: the theme's
 * thinnest upright stacked up the run, stepping along it. Sag is a parabola under the straight line, `sag` x the span
 * at the middle. A run under 0.6 of the rope piece's length, or a theme with no rope piece, builds nothing and says why.
 */
import { lengthwise, type ArrangePiece, type Placed } from "../../arrange/piece";
import { transform } from "../../arrange/transform";
import type { ObjectLineEnd } from "../../contracts/plan";
import { maxOf, minOf, pushAll } from "../../util/lists";
import { SHIP_KIT_FRAME, deckAt, sideAt, type BodyFrame } from "../body";
import { kitOr, type ObjectKit } from "../kit";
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

/** The most a level rope piece steps in height from the one before it (tiles). */
const STEP = 0.25;
/** Steeper than this (up per along) a rope hangs as uprights. */
const HANG_SLOPE = 2.5;
/** The shortest run a rope piece lays along, as a share of its own length. */
const SHORTEST = 0.6;
/** The most pieces one run takes. */
const MAX_PIECES = 120;
/** How far forward of the stem a bowsprit's end reaches and rises, as shares of the length (objects/makers/spar.ts). */
const SPRIT_REACH = 0.3;
const SPRIT_RISE = 0.35;

/**
 * A piece that climbs by itself (the ship kit's shroud with its ratlines): how much it rises and runs, and the yaw at
 * which it climbs toward +z (measured: objects/body.ts SHIP_KIT_FRAME.plusZYaw).
 */
export interface Climber {
  readonly piece: ArrangePiece;
  readonly rise: number;
  readonly run: number;
  readonly yaw: number;
}

/** The kit's climbing line piece, if the theme has one. */
export function climberOf(kit: ObjectKit): Climber | null {
  const piece = kit.piece("shipShrouds");
  if (!piece) return null;
  return {
    piece,
    rise: piece.variant.geom.size.y - 0.03,
    run: piece.measures.width,
    yaw: SHIP_KIT_FRAME.plusZYaw,
  };
}

/** The pieces of a rope from `a` to `b` sagging `sag` x its span, or why none fits (see the file header). */
export function lineRun(
  rope: ArrangePiece | null,
  upright: ArrangePiece | null,
  a: Point3,
  b: Point3,
  sag: number,
  climber: Climber | null = null,
): { pieces: Placed[]; why?: string } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const dy = b.y - a.y;
  const H = Math.hypot(dx, dz);
  const span = Math.hypot(H, dy);
  const at = (t: number): Point3 => ({
    x: a.x + dx * t,
    z: a.z + dz * t,
    y: a.y + dy * t - 4 * sag * span * t * (1 - t),
  });
  // a piece that climbs by itself (a shroud with its ratlines) when its own slope is nearer the run's than a level
  // rope's: laid piece on piece up the run, each turned to climb along its plan direction
  const angle = (s: number): number => Math.atan(s);
  const ownSlope = climber ? climber.rise / climber.run : 0;
  if (
    climber &&
    H > 1e-6 &&
    Math.abs(angle(Math.abs(dy) / H) - angle(ownSlope)) < Math.abs(angle(Math.abs(dy) / H))
  ) {
    const n = Math.max(1, Math.round(Math.abs(dy) / climber.rise));
    if (n > MAX_PIECES)
      return { pieces: [], why: `the run would take ${String(n)} pieces (at most ${String(MAX_PIECES)})` };
    const [lo, hi] = dy >= 0 ? [a, b] : [b, a];
    const cw = (Math.atan2(hi.x - lo.x, hi.z - lo.z) * 180) / Math.PI;
    const out: Placed[] = [];
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      out.push({
        piece: climber.piece,
        x: lo.x + (hi.x - lo.x) * t,
        z: lo.z + (hi.z - lo.z) * t,
        y: lo.y + (k * (hi.y - lo.y)) / n,
        yaw: (((climber.yaw + cw) % 360) + 360) % 360,
      });
    }
    return { pieces: out };
  }
  if (H < 1e-6 || Math.abs(dy) / H > HANG_SLOPE) {
    if (!upright)
      return { pieces: [], why: "the run is near upright and the theme has no thin upright piece for it" };
    const len = upright.variant.geom.size.y;
    const n = Math.max(1, Math.ceil(Math.abs(dy) / (len - 0.1)));
    if (n > MAX_PIECES)
      return { pieces: [], why: `the run would take ${String(n)} pieces (at most ${String(MAX_PIECES)})` };
    const lo = dy >= 0 ? a : b;
    const out: Placed[] = [];
    for (let k = 0; k < n; k++) {
      const t = dy >= 0 ? (k + 0.5) / n : 1 - (k + 0.5) / n;
      const p = at(t);
      out.push({
        piece: upright,
        x: p.x,
        z: p.z,
        y: lo.y + (k * Math.abs(dy)) / n - (k > 0 ? 0.05 : 0),
        yaw: 0,
      });
    }
    return { pieces: out };
  }
  if (!rope) return { pieces: [], why: "the theme has no rope piece" };
  const len = rope.measures.length;
  if (H < SHORTEST * len)
    return {
      pieces: [],
      why: `the run is ${(Math.round(H * 10) / 10).toString()} long, under ${String(SHORTEST)} of the rope piece's ${(Math.round(len * 10) / 10).toString()}`,
    };
  const n = Math.max(Math.ceil(H / (0.92 * len)), Math.ceil(Math.abs(dy) / STEP), 1);
  if (n > MAX_PIECES)
    return { pieces: [], why: `the run would take ${String(n)} pieces (at most ${String(MAX_PIECES)})` };
  // (a lengthwise piece runs along +x; turned clockwise by this it runs along the plan direction)
  const turn = (Math.atan2(-dz, dx) * 180) / Math.PI;
  const thick = rope.variant.geom.size.y;
  const out: Placed[] = [];
  for (let k = 0; k < n; k++) {
    const p = at((k + 0.5) / n);
    pushAll(out, transform(lengthwise(rope), { turn, dx: p.x, dy: p.y - thick / 2, dz: p.z }));
  }
  return { pieces: out };
}

/**
 * Where an end of a line is in the frame, on the side `s` (+1 left) for the ends that have a side (a yard's end, the
 * rail beside a mast, a point across), or why it cannot be found.
 */
export function lineEnd(ctx: MakerContext, end: ObjectLineEnd, s: 1 | -1): Point3 | string {
  const d: BodyFrame = ctx.frame;
  const L = d.plan.length;
  if ("along" in end) {
    const x = end.along * L - L / 2;
    return { x, y: deckAt(d, x) + (end.height ?? 0), z: s * (end.across ?? 0) };
  }
  const target = ctx.parts.find((q) => q.id === end.on);
  if (!target) return `"${end.on}" is not a part of this object`;
  const rim = (x: number): Point3 => ({
    x,
    y: railTopAt(d, ctx.kit, x),
    z: s * halfWidthAt(closedOutline(sideAt(d, d.deck)), x),
  });
  switch (target.make) {
    case "mast": {
      const m = ctx.masts.find((q) => q.id === target.id);
      if (!m) return `the mast "${end.on}" was not built`;
      const foot = deckAt(d, m.x);
      const h = m.broken !== null ? m.broken * m.height : m.height;
      const yard = m.yards[0];
      if (end.where === "rim") return rim(m.x);
      if (end.where === "end")
        return yard
          ? { x: m.x, y: foot + yard.y, z: (s * yard.length) / 2 }
          : `the mast "${end.on}" has no yard`;
      return { x: m.x, y: foot + (end.where === "foot" ? 0 : end.where === "mid" ? h / 2 : h), z: 0 };
    }
    case "pole": {
      const at = target.at && "along" in target.at ? target.at : null;
      const h = target.size?.height;
      if (!at || h === undefined) return `the pole "${end.on}" has no place or height`;
      const x = Math.round(at.along * L - L / 2);
      if (end.where === "rim") return rim(x);
      if (end.where === "end") return `a pole has no end: write foot, mid or top`;
      const found = deckAtStation(ctx.surfaces, x, at.across ?? 0);
      const foot = found.deck ? found.deck.y : d.deck;
      return { x, y: foot + (end.where === "foot" ? 0 : end.where === "mid" ? h / 2 : h), z: at.across ?? 0 };
    }
    case "spar": {
      const reach = SPRIT_REACH * L;
      if (end.where === "end") return { x: L / 2 + reach, y: d.deck + SPRIT_RISE * reach, z: 0 };
      return { x: L / 2, y: d.deck, z: 0 };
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
  const rope = hint !== undefined ? ctx.kit.byHint(hint) : ctx.kit.piece(kitOr(ctx.kit, "shipRope", "rope"));
  const upright = ctx.kit.piece("pole") ?? ctx.kit.piece("post");
  const sides: Array<1 | -1> = p.opts?.side === "right" ? [-1] : p.opts?.side === "both" ? [1, -1] : [1];
  const sag = p.opts?.sag ?? 0.03;
  const out: Placed[] = [];
  let span = 0;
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
    const run = lineRun(rope, upright, a, b, sag, shroud ? climberOf(ctx.kit) : null);
    if (run.why !== undefined) {
      ctx.notes.set(p.id, { built: "", why: run.why });
      return [];
    }
    span = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    pushAll(out, run.pieces);
  }
  const name = (out[0]?.piece.variant.name ?? "rope").trim();
  ctx.made.set(
    p.id,
    `a line ${(Math.round(span * 10) / 10).toString()} long of "${name}" (${String(out.length / sides.length)} pieces${sides.length > 1 ? " a side" : ""}), sagging ${String(sag)} of its span`,
  );
  return [part(p.id, "rigging", out, { rung: 100, kind: "detail", hold: "fastened" })];
}
