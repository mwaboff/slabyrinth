/**
 * The grid the game draws a tile on (a corner-origin piece; props keep any position and turn in 15° steps about their
 * centre). Measured by two paste tests and 55,000 tile placements in hand-built slabs, all on the grid: a tile's
 * stored position is drawn with its turned footprint's south-west corner on the nearest point of a grid of
 * TILE_STEP_ACROSS in x and z and TILE_STEP_UP in height, at quarter turns only (tileTurn: the quarter at or below). Across, an
 * exact half step goes to the even step (stored +0.25 is drawn at +0, +0.75 at +1). Up, the tie rule is untested; the
 * same rule is used. The one home of these numbers: the measuring (scene3d), the renderer, the checks and the joint
 * closer read them here.
 */

/** The step of a tile's drawn x and z (tiles). */
export const TILE_STEP_ACROSS = 0.5;

/** The step of a tile's drawn height (tiles). */
export const TILE_STEP_UP = 0.25;

/**
 * Where the game draws a tile coordinate `v` on a grid of `step`: the nearest multiple, an exact half step to the even
 * multiple (round half to even; checked across, assumed up). `v` is read to 1e-6 of a step, so a coordinate that is a
 * float's hair off a half step counts as the half step.
 */
export function snapTile(v: number, step: number): number {
  const q = Math.round((v / step) * 1e6) / 1e6;
  const f = Math.floor(q);
  const n = q - f === 0.5 ? (f % 2 === 0 ? f : f + 1) : Math.round(q);
  return n * step + 0;
}

/** A tile corner's drawn place: x and z on TILE_STEP_ACROSS, y on TILE_STEP_UP. */
export function snapTilePoint(x: number, y: number, z: number): [x: number, y: number, z: number] {
  return [snapTile(x, TILE_STEP_ACROSS), snapTile(y, TILE_STEP_UP), snapTile(z, TILE_STEP_ACROSS)];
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
 * The quarter turn the game draws a tile stored at `deg` (degrees clockwise) at: the quarter turn at or below it
 * (15°, 30° and 45° are drawn at 0°). Not util/turn.ts quarterTurn, which rounds 45° up and which released generators
 * read.
 */
export function tileTurn(deg: number): 0 | 90 | 180 | 270 {
  const q = ((Math.floor(Math.round(deg * 1e6) / 1e6 / 90) % 4) + 4) % 4;
  return (q * 90) as 0 | 90 | 180 | 270;
}
