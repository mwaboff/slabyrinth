/**
 * Fused groups: pieces of one part laid into one another on purpose (parts-method rules 1 and 3: a shape the grid's
 * whole pieces cannot make, a taper, a tuck, a slanted or curved edge, is made by sinking pieces into each other). Any
 * maker may use it (a sail, a hull's tucked end, later a building's flourish or a windmill's sails); a plain
 * box-shaped part never does (a maker marks a part `fused` only where its shape needs it).
 *
 * The rules every fused run keeps:
 * - Bury ends, never whole pieces: a run of modules is spread to its exact length, each module overlapping the next,
 *   and never so far that a module shows less than `MIN_SHOW` of itself; a length the rule cannot reach is laid short
 *   and said (`FusedRun.length`), never padded with a hidden piece.
 * - No coplanar faces (they flicker in the game): two overlapping pieces of a group never share a plane: neighbours in
 *   a run and in the run beside it stand `PROUD` apart along the face's normal, on four planes (`planeOffset`), so a
 *   piece's neighbours along, across and diagonally each stand on another plane.
 * Deterministic; pure numbers (the caller turns them into pieces).
 */

/** How far apart (tiles) the planes of overlapping pieces stand: enough for the game's depth buffer, too little to see. */
export const PROUD = 0.03;
/** The least share of a module a fused run leaves showing past its neighbours. */
export const MIN_SHOW = 0.25;

/** A run laid: each module's centre along the run and its size, and the length it covers (short when it had to be). */
export interface FusedRun {
  readonly pieces: readonly { readonly centre: number; readonly size: number }[];
  readonly length: number;
}

/**
 * Modules from `from` along to cover `length` exactly, of the sizes given (largest first): whole modules of the
 * largest edge to edge, then one tail module whose far end is the run's end, its near end buried in the one before it
 * (the smallest size that still shows `MIN_SHOW` of itself past it; none, and the run laid short, when no size does).
 * A run shorter than a module takes the smallest that is at most `MIN_SHOW` of itself too long. Only the tail
 * overlaps, so every piece shows and the count is the fewest that reach.
 */
export function fusedRun(from: number, length: number, sizes: readonly number[]): FusedRun {
  const big = sizes[0];
  if (big === undefined || length <= 1e-6) return { pieces: [], length: 0 };
  const pieces: { centre: number; size: number }[] = [];
  const n = Math.floor(length / big + 1e-6);
  for (let k = 0; k < n; k++) pieces.push({ centre: from + big / 2 + k * big, size: big });
  const rest = length - n * big;
  if (rest < 0.02) return { pieces, length: n * big };
  if (n === 0) {
    // (shorter than the largest module: the run of the sizes that fit it, else one piece a little too long)
    const fit = sizes.filter((s) => s <= length + 1e-6);
    if (fit.length > 0) return fusedRun(from, length, fit);
    const one = [...sizes].reverse().find((s) => s >= length && s <= length / (1 - MIN_SHOW));
    return one === undefined
      ? { pieces: [], length: 0 }
      : { pieces: [{ centre: from + one / 2, size: one }], length: one };
  }
  // (the tail covers the rest whole: the smallest size at least as long, that still shows enough past its neighbour)
  const tail = [...sizes].reverse().find((s) => s >= rest - 1e-6 && rest >= MIN_SHOW * s && s <= length);
  if (tail === undefined) return { pieces, length: n * big };
  pieces.push({ centre: from + length - tail / 2, size: tail });
  return { pieces, length };
}

/** The normal offset of the `k`th piece of run `row` in a fused group: four planes, `PROUD` apart. */
export const planeOffset = (row: number, k: number): number => PROUD * ((row % 2) * 2 + (k % 2));
