/**
 * How well a stock piece's name and size answer free words (a custom feature's hint, a composed object's part by hint):
 * the one ranking both callers use (compile/realize/features.ts `customAsset`, objects/lexicon.ts `findByHint`). A
 * name must hold every word of the hint; among those, a whole thing ranks over a part or a pile of one ("cannon" over
 * "cannon pile", "anchor" over "anchor wheel", "tent" over "tent roof"), a thing that fits where it stands over one
 * that does not (on a deck, something a person stands beside, not street furniture several tiles tall), the size
 * asked for when one is given, and then the plainest name.
 */

/** The words of a hint a piece's name must hold: each of three letters or more, a plural's s dropped. */
export function hintWords(hint: string): string[] {
  return hint
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3)
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));
}

/** Words that make a name a part of a thing, a pile of it or its fixture, not the thing itself. */
const NOT_WHOLE = [
  "pile",
  "stack",
  "heap",
  "roof",
  "wheel",
  "part",
  "piece",
  "fragment",
  "debris",
  "rubble",
  "lid",
  "leg",
  "base",
  "top",
  "sign",
  "decal",
  // (a row or set of the thing: "cannon line up")
  "line",
  "row",
  "set",
];
/** Words of street furniture and fixtures that stand on ground or hang on a wall, not on a deck. */
const FIXED = ["street", "wall", "post", "pole", "column", "pillar"];

/** Where the thing will stand, and how big it was asked to be (tiles), when known. */
export interface HintPlace {
  /** On a deck: a thing a person stands beside (penalised over 2.5 tall, and fixtures). */
  readonly onDeck?: boolean;
  /** The size asked: along, across, tall. */
  readonly size?: { readonly x?: number; readonly z?: number; readonly y?: number };
}

/**
 * The rank of a piece for the hint (lower is better), or null when its name does not hold every word. `size` is the
 * piece's (x along, z across, y tall).
 */
export function hintRank(
  hint: string,
  name: string,
  size: { readonly x: number; readonly y: number; readonly z: number },
  place: HintPlace = {},
): number | null {
  const words = hintWords(hint);
  const n = name.toLowerCase();
  // every hint word begins a word of the name ("tent" is not in "Extention")
  const nameWords = n.split(/[^a-z]+/).filter((w) => w.length >= 3);
  if (words.length === 0 || !words.every((w) => nameWords.some((nw) => nw.startsWith(w)))) return null;
  const extra = (list: readonly string[]): number =>
    list.filter((w) => nameWords.some((nw) => nw.startsWith(w)) && !words.includes(w)).length;
  let r = 0;
  r += 100 * extra(NOT_WHOLE);
  if (place.onDeck) {
    r += 60 * extra(FIXED);
    if (size.y > 2.5) r += 40 * (size.y - 2.5);
  }
  const want = place.size;
  if (want) {
    const off = (a: number | undefined, b: number): number =>
      a === undefined ? 0 : Math.abs(Math.log(Math.max(0.1, b) / Math.max(0.1, a)));
    r +=
      30 *
      (off(want.x, Math.max(size.x, size.z)) + off(want.z, Math.min(size.x, size.z)) + off(want.y, size.y));
  }
  // the plainest name: the fewest other words, then the shortest
  r += 5 * (nameWords.length - words.length) + 0.01 * n.length;
  return r;
}
