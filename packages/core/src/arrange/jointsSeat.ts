/**
 * Seating what rests or hangs just short of its support (generator 8, `jointsClosed`; the design's §1.6 rule 4, part
 * 2c): a declared `rests` prop whose drawn foot (its measured mesh, palette/pieceShapes.ts) stands a little above the
 * drawn top of every piece under it, or whose drawn head stands a little below the drawn foot of the piece over it that
 * it hangs from, is moved straight down (or up) until the two meet. Only within `SEAT.reach` (a near miss of the stage's
 * arithmetic, not a thing meant to stand apart), only along the vertical (a resting or hanging piece's own axis), never
 * off it; a piece that already meets something under or over it stays. A tile moves in whole grid steps only, so it is
 * left where it is and counted (`short`). Read on drawn boxes over the piece's plan (a mesh's lowest and highest points
 * are its box's): cheap enough for every piece of a build. Pieces and their measured shapes only, never a kind of thing.
 */
import { JOINT, drawnBox, planIndex, poseOf, shapeOf, type Box } from "./jointsShape";
import type { Placed } from "./piece";

export const SEAT = {
  /** A resting or hanging prop this near its support (drawn, tiles) is seated on it; farther, it is apart. */
  reach: 0.25,
  /** Drawn faces this near meet (the touch of the joint rules and the reading's error). */
  meet: JOINT.touch + JOINT.reading,
} as const;

/** Do two boxes overlap seen from above (by more than the touch)? */
const overPlan = (a: Box, b: Box): boolean =>
  Math.min(a.max[0], b.max[0]) - Math.max(a.min[0], b.min[0]) > SEAT.meet &&
  Math.min(a.max[2], b.max[2]) - Math.max(a.min[2], b.min[2]) > SEAT.meet;

/** The parts with their `rests` props seated (see the header), in place: props moved, and tiles left short. */
export function seatRests(parts: Placed[][]): { moved: number; short: number } {
  const flat = parts.flatMap((ps, k) => ps.map((p, i) => ({ k, i, box: drawnBox(poseOf(p)) })));
  const near = planIndex(flat.map((f) => f.box));
  let moved = 0;
  let short = 0;
  parts.forEach((ps, k) => {
    if (ps[0]?.group?.role !== "rests") return;
    ps.forEach((p, i) => {
      if (!shapeOf(poseOf(p))) return;
      const box = drawnBox(poseOf(p));
      let down = Infinity;
      let up = Infinity;
      for (const n of near(box.min[0], box.min[2], box.max[0], box.max[2])) {
        const f = flat[n];
        if (!f || (f.k === k && f.i === i) || !overPlan(f.box, box)) continue;
        // (anything it already meets or stands into, under, over or through it: seated)
        if (f.box.min[1] < box.max[1] + SEAT.meet && f.box.max[1] > box.min[1] - SEAT.meet) return;
        if (f.box.max[1] <= box.min[1]) down = Math.min(down, box.min[1] - f.box.max[1]);
        else up = Math.min(up, f.box.min[1] - box.max[1]);
      }
      const by = down <= SEAT.reach ? -down : up <= SEAT.reach ? up : 0;
      if (by === 0) return;
      if (p.piece.measures.kind === "tile") {
        short++;
        return;
      }
      ps[i] = { ...p, y: p.y + by };
      moved++;
    });
  });
  return { moved, short };
}
