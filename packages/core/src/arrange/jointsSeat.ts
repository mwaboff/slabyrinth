/**
 * Seating what rests or hangs just short of its support (generator 8, `jointsClosed`; the design's §1.6 rule 4, part
 * 2c), for a declared `rests` prop that nothing is known to carry (no piece meets it, and the stage's floors and ground,
 * `carried`, which every stage states, are not under its foot within reach: what stands on them stands, never hangs):
 *   - one whose drawn foot stands a little above the drawn top of the pieces under it is moved straight down onto them;
 *   - one whose drawn head stands a little below the drawn foot of the piece over it (hung from it) is moved up to it;
 *   - one with nothing under or over it (hung beside what holds it: a lamp by its hook) is moved toward the nearest
 *     piece within reach, by their real surfaces (palette/pieceShapes.ts silhouettes), until they touch.
 * Only within `SEAT.reach` (a near miss of the stage's arithmetic, not a thing meant to stand apart). A tile moves in
 * whole grid steps only, so it is left where it is and counted (`short`). Pieces and their measured shapes only, never
 * a kind of thing.
 */
import { measuredPairGap } from "../palette/pieceShape";
import { SILHOUETTE_GAP } from "../palette/silhouette";
import { pushAll } from "../util/lists";
import { JOINT, drawnBox, planIndex, poseOf, shapeOf, type Box } from "./jointsShape";
import type { Placed } from "./piece";

export const SEAT = {
  /** A resting or hanging prop this near its support (drawn, tiles) is seated on it; farther, it is apart. */
  reach: 0.25,
  /** Drawn faces this near meet (the touch of the joint rules and the reading's error). */
  meet: JOINT.touch + JOINT.reading,
  /** Real surfaces this near touch (palette/silhouette.ts). */
  touch: SILHOUETTE_GAP.touch,
  /** A piece drawn sideways to what it hangs beside is at most this big every way (tiles: one tile). */
  fitting: 1,
} as const;

/** Is (x, z) at height y on what the stage knows carries things there (its floor), not a part? */
export type CarriedAt = (x: number, z: number, y: number) => boolean;

/** Do two boxes overlap seen from above (by more than the touch)? */
const overPlan = (a: Box, b: Box): boolean =>
  Math.min(a.max[0], b.max[0]) - Math.max(a.min[0], b.min[0]) > SEAT.meet &&
  Math.min(a.max[2], b.max[2]) - Math.max(a.min[2], b.min[2]) > SEAT.meet;

/**
 * A fitting small enough to hang by a hook or a bracket (its drawn box at most `SEAT.fitting` every way): only such a
 * piece is drawn sideways to what it hangs beside (reading real surfaces costs; a run's long pieces lie on each other).
 */
const small = (b: Box): boolean =>
  b.max[0] - b.min[0] <= SEAT.fitting &&
  b.max[1] - b.min[1] <= SEAT.fitting &&
  b.max[2] - b.min[2] <= SEAT.fitting;

const boxGap = (a: Box, b: Box): number =>
  Math.hypot(
    Math.max(a.min[0] - b.max[0], b.min[0] - a.max[0], 0),
    Math.max(a.min[1] - b.max[1], b.min[1] - a.max[1], 0),
    Math.max(a.min[2] - b.max[2], b.min[2] - a.max[2], 0),
  );

const placedOf = (p: Placed) => ({
  asset: p.piece.variant.wanted,
  geom: p.piece.variant.geom,
  pose: { turn: p.yaw, at: { x: p.x, y: p.y, z: p.z } },
});

/**
 * Does the stage's floor or ground (`carried`) lie under (x, z) from height y down to `SEAT.reach` below it? Then what
 * stands there stands on it: it is never lifted to what is over it nor drawn sideways to what is beside it.
 */
function floorUnder(carried: CarriedAt, x: number, z: number, y: number): boolean {
  for (let d = 0; d <= SEAT.reach + 1e-9; d += SEAT.meet) if (carried(x, z, y - d)) return true;
  return false;
}

/**
 * The parts with their `rests` props seated (see the header), in place: props moved, and tiles left short. `carried`
 * is what carries a piece beyond the parts (the stage's floors and ground; every stage says).
 */
export function seatRests(parts: Placed[][], carried: CarriedAt): { moved: number; short: number } {
  const flat = parts.flatMap((ps, k) => ps.map((p, i) => ({ k, i, box: drawnBox(poseOf(p)) })));
  const near = planIndex(flat.map((f) => f.box));
  let moved = 0;
  let short = 0;
  parts.forEach((ps, k) => {
    if (ps[0]?.group?.role !== "rests") return;
    ps.forEach((p, i) => {
      if (!shapeOf(poseOf(p))) return;
      const box = drawnBox(poseOf(p));
      const cx = (box.min[0] + box.max[0]) / 2;
      const cz = (box.min[2] + box.max[2]) / 2;
      // (on the stage's floor or ground, or just over it: it stands there)
      if (floorUnder(carried, cx, cz, box.min[1])) return;
      let down = Infinity;
      let up = Infinity;
      const beside: Placed[] = [];
      const holds: Placed[] = [];
      const fitting = p.piece.measures.kind !== "tile" && small(box);
      for (const n of near(
        box.min[0] - SEAT.reach,
        box.min[2] - SEAT.reach,
        box.max[0] + SEAT.reach,
        box.max[2] + SEAT.reach,
      )) {
        const f = flat[n];
        const q = f ? parts[f.k]?.[f.i] : undefined;
        if (!f || !q || (f.k === k && f.i === i)) continue;
        const plan = overPlan(f.box, box);
        // (what its box meets holds it, seated; a small fitting's box may meet a piece its real surface stands off, as
        // a lamp's beside the rail it hangs from: read on real surfaces below)
        if (plan && f.box.max[1] <= box.min[1] + SEAT.meet) {
          // under it: standing on it, or a little above it
          const gap = box.min[1] - f.box.max[1];
          if (gap <= SEAT.meet) {
            if (!fitting) return;
            holds.push(q);
          } else down = Math.min(down, gap);
        } else if (plan && f.box.min[1] >= box.max[1] - SEAT.meet) {
          // over it: hung from it, or a little under it
          const gap = f.box.min[1] - box.max[1];
          if (gap <= SEAT.meet) {
            if (!fitting) return;
            holds.push(q);
          } else up = Math.min(up, gap);
        } else if (plan) {
          // (over its plan and through its height: standing in it or on it)
          if (!fitting) return;
          holds.push(q);
        } else if (boxGap(f.box, box) <= SEAT.reach) beside.push(q);
      }
      // a fitting its box holds: held unless no real surface of those touches it
      if (holds.length > 0) {
        if (holds.some((q) => touchesReally(p, q) !== false)) return;
        pushAll(beside, holds);
        down = Infinity;
        up = Infinity;
      }
      let to: Placed | null = null;
      if (down <= SEAT.reach) to = { ...p, y: p.y - down };
      else if (up <= SEAT.reach) to = { ...p, y: p.y + up };
      // (nothing under or over it within reach: a prop held by what stands beside it, by their real surfaces; a tile
      // stands on the grid among its neighbours and is not drawn sideways)
      else if (beside.length > 0 && fitting) to = besideSeat(p, beside);
      if (!to) return;
      if (p.piece.measures.kind === "tile") {
        short++;
        return;
      }
      ps[i] = to;
      moved++;
    });
  });
  return { moved, short };
}

/** Do two pieces' real surfaces touch (null: they cannot be read)? */
function touchesReally(p: Placed, q: Placed): boolean | null {
  const g = measuredPairGap(placedOf(p), placedOf(q), 2 * SEAT.touch, SEAT.touch);
  return g.measured ? g.gap <= SEAT.touch : null;
}

/**
 * A piece with nothing under or over it, hung beside what holds it: moved straight toward the nearest piece beside it,
 * by their real surfaces, until they touch (at most `SEAT.reach`); null when one already touches, the nearest is
 * farther, or they cannot be read.
 */
function besideSeat(p: Placed, beside: readonly Placed[]): Placed | null {
  let best: { q: Placed; gap: number } | null = null;
  for (const q of beside) {
    const g = measuredPairGap(placedOf(p), placedOf(q), SEAT.reach + SEAT.touch, SEAT.touch);
    if (!g.measured) return null;
    if (g.gap <= SEAT.touch) return null;
    if (!best || g.gap < best.gap) best = { q, gap: g.gap };
  }
  if (!best || best.gap > SEAT.reach) return null;
  // toward the nearest point of its drawn box, by the gap (and again, the way the real surfaces close)
  let at = p;
  for (let n = 0; n < 3; n++) {
    const b = drawnBox(poseOf(best.q));
    const own = drawnBox(poseOf(at));
    const c = [(own.min[0] + own.max[0]) / 2, (own.min[1] + own.max[1]) / 2, (own.min[2] + own.max[2]) / 2];
    const near = [0, 1, 2].map((k) => Math.max(b.min[k] ?? 0, Math.min(c[k] ?? 0, b.max[k] ?? 0)));
    const d = near.map((v, k) => v - (c[k] ?? 0));
    const len = Math.hypot(d[0] ?? 0, d[1] ?? 0, d[2] ?? 0);
    const g = measuredPairGap(placedOf(at), placedOf(best.q), SEAT.reach + SEAT.touch, SEAT.touch);
    if (!g.measured || g.gap <= SEAT.touch) break;
    if (len < 1e-6) return null;
    const s = g.gap / len;
    at = { ...at, x: at.x + (d[0] ?? 0) * s, y: at.y + (d[1] ?? 0) * s, z: at.z + (d[2] ?? 0) * s };
  }
  const g = measuredPairGap(placedOf(at), placedOf(best.q), SEAT.reach + SEAT.touch, SEAT.touch);
  const travelled = Math.hypot(at.x - p.x, at.y - p.y, at.z - p.z);
  return g.measured && g.gap <= SEAT.touch && travelled <= SEAT.reach + SEAT.touch ? at : null;
}
