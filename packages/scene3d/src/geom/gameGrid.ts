/**
 * Where the game draws a tile, measured from the owner's paste tests (2026-12-09, about 60 pieces, ±0.07 tile): a
 * tile's (corner-origin piece's) stored position is drawn on a grid and its turn at a quarter turn; a prop keeps its
 * stored fractions and turns freely in 15° steps about its centre. Every number of the rule is here.
 *
 * The scene draws pieces where they are stored unless asked (SceneOptions.asTheGameDraws), so released pictures and
 * checks do not move; a scene drawn this way is checked by the same checks, unchanged.
 */
import type { Vec3 } from "../types/index";

export const GAME_GRID = {
  /** A tile's x and z are drawn at the nearest half tile. */
  tileXZ: 0.5,
  /** A tile's height is drawn at the nearest quarter tile (its tie rule is untested: taken as x and z's). */
  tileY: 0.25,
  /** A tile's turn is drawn at the quarter turn at or below its stored turn (15°, 30°, 45° → 0°). */
  tileTurn: 90,
  /**
   * Ties go to the even step (round half to even of value ÷ step): stored .25 is drawn at .0 and .75 at 1.0, on odd and
   * even whole tiles alike.
   */
  tie: "half-even",
} as const;

/** `v` on a grid of `step`, ties to the even step. */
export function snapHalfEven(v: number, step: number): number {
  const q = v / step;
  const f = Math.floor(q);
  const r = q - f;
  const eps = 1e-9;
  const n = r > 0.5 + eps ? f + 1 : r < 0.5 - eps ? f : f % 2 === 0 ? f : f + 1;
  return n * step + 0;
}

/** A tile's stored position and turn as the game draws them. */
export function tileAsDrawn(stored: Vec3, storedRot: number): { stored: Vec3; rot: number } {
  const rot = ((storedRot % 360) + 360) % 360;
  return {
    stored: {
      x: snapHalfEven(stored.x, GAME_GRID.tileXZ),
      y: snapHalfEven(stored.y, GAME_GRID.tileY),
      z: snapHalfEven(stored.z, GAME_GRID.tileXZ),
    },
    rot: Math.floor(rot / GAME_GRID.tileTurn + 1e-9) * GAME_GRID.tileTurn,
  };
}
