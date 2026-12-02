/**
 * Standing headroom (generator 7, `sparsClearDecks`): every spar a mast carries (a yard, a boom, a gaff, a batten) and
 * the sail hanging from it keep this much over what actually stands under them along their whole length, read once
 * for every rig from makers/solids.ts `standsUnder` (the decks under each point and everything the object's other
 * parts built).
 */

/** Standing headroom (tiles) a spar or a sail keeps over a deck or a thing on it: a mini under it, a storey's walls. */
export const HEADROOM = 2;
