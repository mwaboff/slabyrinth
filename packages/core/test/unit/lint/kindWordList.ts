/**
 * The kind words: words naming a kind of build (ship, hull, house, tower, car and the like). One list, read by the
 * general-code lint (kindWords.test.ts) and the technique-card lint (agent/cards.test.ts), so a lesson is stated over
 * what every build has (a surface, a member, a joint, a span, a kit), never over a kind of thing.
 */

/** The kind words (singular; plurals are caught too). Extend the list; do not shorten it without a reason. */
export const KIND_WORDS: readonly string[] = [
  "ship",
  "hull",
  "bow",
  "stern",
  "mast",
  "spar",
  "sail",
  "boat",
  "vessel",
  "keel",
  "house",
  "tower",
  "castle",
  "car",
  "truck",
  "tank",
  "wagon",
  "cart",
];

/** The words of a text: runs of letters, camelCase split, lower case. */
export function wordsOf(text: string): string[] {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z]+/)
    .filter((w) => w.length > 0)
    .map((w) => w.toLowerCase());
}

/** The kind word a word is (itself or its plural), or null. */
export function kindWordOf(word: string): string | null {
  for (const k of KIND_WORDS) if (word === k || word === `${k}s` || word === `${k}es`) return k;
  return null;
}
