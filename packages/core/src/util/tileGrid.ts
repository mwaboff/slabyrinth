/**
 * The grid the game draws a tile on (a corner-origin piece; props keep any position and turn in 15° steps about their
 * centre). Measured by two paste tests and 55,000 tile placements in hand-built slabs, all on the grid: a tile's
 * stored position is drawn with its turned footprint's south-west corner on the nearest point of a grid of
 * TILE_STEP_ACROSS in x and z and TILE_STEP_UP in height, at quarter turns only (tileTurn). Across, an exact half step
 * goes to the even step (stored +0.25 is drawn at +0, +0.75 at +1). The one home of these numbers: the measuring
 * (scene3d), the renderer, the checks and the joint closer read them here.
 *
 * Turns: a tile stored 15°, 30°, 45°, 60° or 75° past a quarter turn is drawn at the quarter turn below (measured, the
 * last two by calibration 3, 2026-12-10); a turned tile at .25 / .75 follows the same half-tile rule with its turned
 * footprint's south-west corner on the snapped point (measured, calibration 3).
 *
 * ASSUMED, not yet measured: the rules in TILE_GRID_ASSUMED (the one place they live; flip them there).
 */

/** The step of a tile's drawn x and z (tiles). */
export const TILE_STEP_ACROSS = 0.5;

/** The step of a tile's drawn height (tiles). */
export const TILE_STEP_UP = 0.25;

/** Where an exact half step goes: to the even multiple (round half to even), down, or up. */
export type TileTie = "even" | "down" | "up";

/**
 * The rules no paste test has measured. What reads one reads it here, so an answer is one edit:
 * - `tieUp`: where a tile stored exactly on an eighth of a tile in height is drawn (taken: the even quarter, as across).
 *   A slab stores hundredths of a tile, so an exact-eighth height cannot arise from a slab (0.125 is written 0.13): the
 *   rule only reaches a position that never passes through a slab. Everything that snaps a tile's height reads it
 *   (snapTilePoint, and through it the 3D renderer and the checks).
 * - `sameOverlapFlickers`: whether two tiles of the same piece overlapped in one plane flicker in the game (taken: they
 *   do). While they do, the joint closer lays no piece stepped back over its run's neighbour to close a run's remainder
 *   (arrange/joints.ts closeJoints); the remainder stays open at the run end least exposed.
 * - `sharedPlaneFlickers`: whether two different tiles whose tops lie in one plane where they overlap seen from above
 *   flicker in the game (taken: they do; tiles snap to quarter heights, so it arises wherever a joint course's top meets
 *   a floor's). While they do, the joint closer lays no curve's course whose top shares a plane with another piece over
 *   it (arrange/jointsCurve.ts).
 * - `sectionOverlapFlickers`: whether two sections of one joined part (a member or a surface: the same piece at the same
 *   turn, one moved along from the other, as an operator lays a beam, a fence or a course with the joint overlap)
 *   flicker visibly in the game where their faces share a plane over the overlap (taken: they do not; a paste of such
 *   a run, looked at from the side at the overlaps, would measure it). While they do not, the flicker check does not
 *   report such a pair (compile/verify/assemblies.ts flickerPairs).
 */
export const TILE_GRID_ASSUMED: {
  readonly tieUp: TileTie;
  readonly sameOverlapFlickers: boolean;
  readonly sharedPlaneFlickers: boolean;
  readonly sectionOverlapFlickers: boolean;
} = {
  tieUp: "even",
  sameOverlapFlickers: true,
  sharedPlaneFlickers: true,
  sectionOverlapFlickers: false,
};

/**
 * Where the game draws a tile coordinate `v` on a grid of `step`: the nearest multiple, an exact half step by `tie`
 * (default to the even multiple: measured across). `v` is read to 1e-6 of a step, so a coordinate that is a float's
 * hair off a half step counts as the half step.
 */
export function snapTile(v: number, step: number, tie: TileTie = "even"): number {
  const q = Math.round((v / step) * 1e6) / 1e6;
  const f = Math.floor(q);
  const half = tie === "even" ? (f % 2 === 0 ? f : f + 1) : tie === "down" ? f : f + 1;
  const n = q - f === 0.5 ? half : Math.round(q);
  return n * step + 0;
}

/** A tile corner's drawn place: x and z on TILE_STEP_ACROSS, y on TILE_STEP_UP (its tie: TILE_GRID_ASSUMED.tieUp). */
export function snapTilePoint(
  x: number,
  y: number,
  z: number,
  tieUp: TileTie = TILE_GRID_ASSUMED.tieUp,
): [x: number, y: number, z: number] {
  return [snapTile(x, TILE_STEP_ACROSS), snapTile(y, TILE_STEP_UP, tieUp), snapTile(z, TILE_STEP_ACROSS)];
}

/**
 * The grid points on either side of `v` on a grid of `step` (one point when `v` is on the grid, to 1e-6 of a step):
 * where a tile meant for `v` can be laid so the game draws it where it is stored.
 */
export function tileGridNeighbours(v: number, step: number): number[] {
  const q = Math.round((v / step) * 1e6) / 1e6;
  const lo = Math.floor(q);
  return (q === lo ? [lo] : [lo, lo + 1]).map((n) => n * step + 0);
}

/** The grid point at or below `v` on a grid of `step` (`v` itself when it is on the grid, to 1e-6 of a step). */
export const tileGridBelow = (v: number, step: number): number => tileGridNeighbours(v, step)[0] ?? v;

/**
 * The quarter turn the game draws a tile stored at `deg` (degrees clockwise) at: the quarter turn at or below it
 * (measured for 15° to 75° past a quarter: calibrations 2 and 3). Not util/turn.ts quarterTurn, which rounds 45° up
 * and which released generators read.
 */
export function tileTurn(deg: number): 0 | 90 | 180 | 270 {
  const n = Math.floor(Math.round(deg * 1e6) / 1e6 / 90);
  return ((((n % 4) + 4) % 4) * 90) as 0 | 90 | 180 | 270;
}
