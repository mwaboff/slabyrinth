/**
 * What stands under a spar (generator 7, `sparsClearDecks`): the highest walking surface or house top under a stretch
 * of the frame, read from the deck actually under each point (the raised decks over their breaks) and the houses on
 * deck, never from the deck at the mast's foot. A spar (a yard, a boom, a gaff, a batten) and the sail hanging from it
 * keep standing headroom over it along their whole length.
 */
import { deckAt, type BodyFrame } from "../body";
import type { Surface } from "../recipe";
import type { ComposedPart } from "./context";
import { maxOf, minOf } from "../../util/lists";
import { houseBox } from "./onDeck";

/** Standing headroom (tiles) a spar or a sail keeps over a deck or a house top: a mini under it, a storey's walls. */
export const HEADROOM = 2;

/**
 * The highest deck or house top (frame y) under the stretch x0..x1, z0..z1 of the frame (decks sampled every quarter
 * tile along it; a house when its footprint meets the stretch).
 */
export function topUnder(
  d: BodyFrame,
  parts: readonly ComposedPart[],
  surfaces: readonly Surface[],
  x0: number,
  x1: number,
  z0: number,
  z1: number,
): number {
  const [a, b] = x0 <= x1 ? [x0, x1] : [x1, x0];
  const [lo, hi] = z0 <= z1 ? [z0, z1] : [z1, z0];
  const half = d.plan.length / 2;
  let top = -Infinity;
  const n = Math.max(1, Math.ceil((b - a) / 0.25));
  for (let k = 0; k <= n; k++) {
    const x = a + ((b - a) * k) / n;
    // (past the hull's ends there is no deck: the water)
    if (x >= -half && x <= half) top = Math.max(top, deckAt(d, x));
  }
  for (const p of parts) {
    if (p.make !== "house") continue;
    const box = houseBox(p, d, surfaces);
    if (!box) continue;
    const xs = box.polygon.map((q) => q[0]);
    const zs = box.polygon.map((q) => q[1]);
    if (maxOf(xs) > a && minOf(xs) < b && maxOf(zs) > lo && minOf(zs) < hi) top = Math.max(top, box.top);
  }
  return top;
}
