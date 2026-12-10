/**
 * Where the game draws a tile: every scene is laid out this way unless asked to draw the stored fractions
 * (SceneOptions.asStored). The grid steps, the tie rules and the turn rule are core's (util/tileGrid.ts, their one
 * home, which also holds the two rules no paste test has measured yet: TILE_GRID_ASSUMED); a prop keeps its stored
 * fractions and turns freely in 15° steps about its centre.
 */
import {
  TILE_GRID_ASSUMED,
  TILE_STEP_ACROSS,
  TILE_STEP_UP,
  snapTilePoint,
  tileTurn,
  toScaled,
} from "@slabyrinth/core";
import type { Vec3 } from "../types/index";

/** core's tile grid, as the scene reads it. */
export const GAME_GRID = {
  /** A tile's x and z are drawn at the nearest half tile. */
  tileXZ: TILE_STEP_ACROSS,
  /** A tile's height is drawn at the nearest quarter tile. */
  tileY: TILE_STEP_UP,
  /** A tile's turn is drawn at the quarter turn at or below its stored turn (15°, 30°, 45° → 0°). */
  tileTurn: 90,
  /** Ties across go to the even step (round half to even): stored .25 is drawn at .0 and .75 at 1.0. */
  tie: "half-even",
  /** Ties up, and 60° and 75° turns: assumed, a paste test pending (core TILE_GRID_ASSUMED). */
  assumed: TILE_GRID_ASSUMED,
} as const;

/**
 * A tile's stored position and turn as the game draws them. The game reads the slab, which holds a position in
 * hundredths of a tile (core toScaled, from an origin on whole hundredths), so a build's position is first read as the
 * slab will hold it: a tile 0.249 across is pasted at 0.25 and drawn at the even half, and no height is ever exactly on
 * an eighth (0.125 is pasted as 0.13).
 */
export function tileAsDrawn(stored: Vec3, storedRot: number): { stored: Vec3; rot: number } {
  const pasted = (v: number): number => toScaled(v) / 100;
  const [x, y, z] = snapTilePoint(pasted(stored.x), pasted(stored.y), pasted(stored.z));
  return { stored: { x, y, z }, rot: tileTurn(storedRot) };
}
