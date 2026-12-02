/**
 * What an object has built so far, as solids a later part must not pass through: every piece of every other part's
 * maker (objects/composed.ts runs the makers in turn and records each part's pieces in `ctx.built`), each by its own
 * box at its placed turn. One reading, shared: a line refuses a run through any of them (makers/line.ts `clashOf`), and
 * a mast's spars and the cloth they carry keep standing headroom over the ones under them (`standsUnder`).
 */
import { placedBox, type Placed } from "../../arrange/piece";
import { rotateXZ } from "../../util/turn";
import { deckAt } from "../body";
import type { Part } from "../recipe";
import type { MakerContext } from "./context";

/** A point in the body's frame: x along (front +), y up, z across (left +). */
export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** One piece another part built, with its part id and the recipe part it is in. */
export interface Solid {
  readonly partId: string;
  readonly part: Part;
  readonly piece: Placed;
}

/** Every piece the object's parts built so far, in the plan's part order, but the parts `skip` leaves out. */
export function builtSolids(ctx: MakerContext, skip: (partId: string, part: Part) => boolean): Solid[] {
  const out: Solid[] = [];
  for (const p of ctx.parts)
    for (const part of ctx.built.get(p.id) ?? []) {
      if (skip(p.id, part)) continue;
      for (const piece of part.pieces) out.push({ partId: p.id, part, piece });
    }
  return out;
}

/**
 * Whether a point lies inside a piece's box at its placed turn, `shrink` in from its top and bottom (closed across, so
 * a point between two abutting pieces meets them; one resting on a top is clear).
 */
export function insidePiece(piece: Placed, x: Point3, shrink: number): boolean {
  const g = piece.piece.variant.geom.size;
  if (x.y <= piece.y + shrink || x.y >= piece.y + g.y - shrink) return false;
  const r = rotateXZ(x.x - piece.x, x.z - piece.z, -piece.yaw);
  return Math.abs(r.x) <= g.x / 2 + 1e-9 && Math.abs(r.z) <= g.z / 2 + 1e-9;
}

/**
 * What a mast's rig does not clear: its own pieces, the body (its walking surfaces are read as decks, `standsUnder`),
 * other masts (they keep their own stations: a sail stops a tile short of the next mast aft) and lines.
 */
export function skipForRig(ctx: MakerContext, own: string): (partId: string, part: Part) => boolean {
  const skip = new Set(ctx.parts.filter((q) => q.make === "mast" || q.make === "line").map((q) => q.id));
  return (id, part) => id === own || skip.has(id) || part.body === true;
}

/** A stretch of the frame in plan: x along from x0 to x1, z across from z0 to z1. */
export interface Stretch {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

/**
 * The plan box (x along, z across) of the pieces that stand in a band of heights, each by its own box at its placed
 * turn; null when none does. A mast's rig reads its mast as built with it (a cluster of poles, a stage set forward of
 * the one under it, the kit's wide base), never one pole's width.
 */
export function standingIn(pieces: readonly Placed[], y0: number, y1: number): Stretch | null {
  let out: { x0: number; x1: number; z0: number; z1: number } | null = null;
  for (const p of pieces) {
    const b = placedBox(p);
    if (b.max.y <= y0 || b.min.y >= y1) continue;
    out = out
      ? {
          x0: Math.min(out.x0, b.min.x),
          x1: Math.max(out.x1, b.max.x),
          z0: Math.min(out.z0, b.min.z),
          z1: Math.max(out.z1, b.max.z),
        }
      : { x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z };
  }
  return out;
}

/**
 * What stands under a stretch of the frame below a height: the highest walking surface (the deck actually under each
 * point, the raised decks over their breaks; none past the hull's ends) or top of a solid another part built (a house,
 * a pole, a fitting, a boat) whose box meets the stretch in plan and whose foot is under `below`; and the solid that
 * stands highest, so a spar that cannot clear it by rising can stop short of it.
 */
export function standsUnder(
  ctx: MakerContext,
  s: Stretch,
  below: number,
  skip: (partId: string, part: Part) => boolean,
): { readonly top: number; readonly highest: Solid | null } {
  const d = ctx.frame;
  const [a, b] = s.x0 <= s.x1 ? [s.x0, s.x1] : [s.x1, s.x0];
  const [lo, hi] = s.z0 <= s.z1 ? [s.z0, s.z1] : [s.z1, s.z0];
  const half = d.plan.length / 2;
  let top = -Infinity;
  const n = Math.max(1, Math.ceil((b - a) / 0.25));
  for (let k = 0; k <= n; k++) {
    const x = a + ((b - a) * k) / n;
    if (x >= -half && x <= half) top = Math.max(top, deckAt(d, x));
  }
  let highest: Solid | null = null;
  let highestTop = -Infinity;
  for (const solid of builtSolids(ctx, skip)) {
    const box = placedBox(solid.piece);
    if (box.min.y >= below || box.max.x <= a || box.min.x >= b || box.max.z <= lo || box.min.z >= hi)
      continue;
    top = Math.max(top, box.max.y);
    if (box.max.y > highestTop) {
      highestTop = box.max.y;
      highest = solid;
    }
  }
  return { top, highest };
}
