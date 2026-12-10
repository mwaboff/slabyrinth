/**
 * Where the game draws a tile, for a scene laid out as the game draws it (SceneOptions.asTheGameDraws): the grid steps,
 * the tie rule and the turn rule are core's (util/tileGrid.ts, their one home); a prop keeps its stored fractions and
 * turns freely in 15° steps about its centre.
 *
 * The scene draws pieces where they are stored unless asked, so released pictures and checks do not move; a scene drawn
 * this way is checked by the same checks, unchanged.
 */
import { TILE_STEP_ACROSS, TILE_STEP_UP, snapTile, tileTurn } from "@slabyrinth/core";
import type { Vec3 } from "../types/index";

/** core's tile grid, as the scene reads it. */
export const GAME_GRID = {
  /** A tile's x and z are drawn at the nearest half tile. */
  tileXZ: TILE_STEP_ACROSS,
  /** A tile's height is drawn at the nearest quarter tile. */
  tileY: TILE_STEP_UP,
  /** A tile's turn is drawn at the quarter turn at or below its stored turn (15°, 30°, 45° → 0°). */
  tileTurn: 90,
  /** Ties go to the even step (round half to even): stored .25 is drawn at .0 and .75 at 1.0. */
  tie: "half-even",
} as const;

/** A tile's stored position and turn as the game draws them. */
export function tileAsDrawn(stored: Vec3, storedRot: number): { stored: Vec3; rot: number } {
  return {
    stored: {
      x: snapTile(stored.x, TILE_STEP_ACROSS),
      y: snapTile(stored.y, TILE_STEP_UP),
      z: snapTile(stored.z, TILE_STEP_ACROSS),
    },
    rot: tileTurn(storedRot),
  };
}
