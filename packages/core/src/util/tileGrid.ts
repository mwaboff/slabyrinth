/**
 * The grid the game draws a tile on (a corner-origin piece; props keep any position and turn in 15° steps about their
 * centre). Measured by two paste tests and 55,000 tile placements in hand-built slabs, all on the grid: a tile's
 * stored position is drawn with its turned footprint's south-west corner on the nearest point of a grid of
 * TILE_STEP_ACROSS in x and z and TILE_STEP_UP in height, at quarter turns only (tileTurn). Across, an exact half step
 * goes to the even step (stored +0.25 is drawn at +0, +0.75 at +1). The one home of these numbers: the measuring
 * (scene3d), the renderer, the checks and the joint closer read them here.
 *
 * ASSUMED, not yet measured: the two rules in TILE_GRID_ASSUMED (the one place they live; flip them there).
 */

/** The step of a tile's drawn x and z (tiles). */
export const TILE_STEP_ACROSS = 0.5;

/** The step of a tile's drawn height (tiles). */
export const TILE_STEP_UP = 0.25;

/** Where an exact half step goes: to the even multiple (round half to even), down, or up. */
export type TileTie = "even" | "down" | "up";

/**
 * The two rules no paste test has measured yet (2026-12-09; a paste test for both waits on the owner). Everything that
 * snaps a tile (snapTilePoint, tileTurn, and through them the 3D renderer and the checks) reads them here, so a paste
 * test's answer is one edit:
 * - `tieUp`: where a tile stored exactly on an eighth of a tile in height is drawn (taken: the even quarter, as across).
 *   A slab holds hundredths of a tile, so a pasted height is never exactly on an eighth (0.125 is written 0.13): the
 *   rule only reaches a position that is not read from a slab.
 * - `turn60and75`: where a tile stored 60° or 75° past a quarter turn is drawn (taken: the quarter "below", as 15°, 30°
 *   and 45° are; "above" would draw it at the next quarter turn).
 */
export const TILE_GRID_ASSUMED: { readonly tieUp: TileTie; readonly turn60and75: "below" | "above" } = {
  tieUp: "even",
  turn60and75: "below",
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

/**
 * The quarter turn the game draws a tile stored at `deg` (degrees clockwise) at: the quarter turn at or below it.
 * Measured for 15°, 30° and 45° past a quarter (drawn at the quarter below); 60° and 75° by
 * TILE_GRID_ASSUMED.turn60and75 (ASSUMED below). Not util/turn.ts quarterTurn, which rounds 45° up and which released
 * generators read.
 */
export function tileTurn(
  deg: number,
  turn60and75: "below" | "above" = TILE_GRID_ASSUMED.turn60and75,
): 0 | 90 | 180 | 270 {
  const d = Math.round(deg * 1e6) / 1e6;
  const below = Math.floor(d / 90);
  const past = d - below * 90;
  const n = turn60and75 === "above" && past > 45 ? below + 1 : below;
  return ((((n % 4) + 4) % 4) * 90) as 0 | 90 | 180 | 270;
}
