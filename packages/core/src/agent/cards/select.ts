/**
 * Which technique cards answer a technique_cards call (01-design §4.1): by ids, or by need, the need's words matched
 * against each card's tags, title and When words (plural endings dropped), ranked by hits, ties in index order. No
 * model call; the same input and the same cards sent before always give the same answer. At most 3 cards per call; a
 * card already sent in the conversation is named, not sent again.
 */
import { cardIndexLine, type TechniqueCard } from "./card";

/** A tool result as a conversation keeps it (the fields cardsSentIn reads). */
export interface SentResult {
  readonly name: string;
  readonly isError?: boolean;
  readonly content: ReadonlyArray<{ readonly type: string; readonly text?: string }>;
}

/**
 * The ids of the cards a conversation's earlier results really sent: a technique_cards result that is no error, by
 * each card's first line as sent (`<id> · <title>`). A refused or failed call sent nothing.
 */
export function cardsSentIn(cards: readonly TechniqueCard[], results: Iterable<SentResult>): Set<string> {
  const firstLines = new Map(cards.map((c) => [cardIndexLine(c), c.id]));
  const out = new Set<string>();
  for (const r of results) {
    if (r.name !== "technique_cards" || r.isError === true) continue;
    for (const c of r.content)
      for (const line of c.type === "text" ? (c.text ?? "").split("\n") : []) {
        const id = firstLines.get(line);
        if (id !== undefined) out.add(id);
      }
  }
  return out;
}

/** The most cards one call returns (02-contract-text §3.4). */
export const CARDS_PER_CALL = 3;

export interface CardPick {
  /** The cards to send, in order. */
  readonly cards: readonly TechniqueCard[];
  /** Asked or matched cards already sent in this conversation (not sent again). */
  readonly given: readonly string[];
  /** Asked ids no card has. */
  readonly unknown: readonly string[];
}

/** Words too common to say anything about a technique. */
const STOP = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "by",
  "for",
  "from",
  "how",
  "i",
  "in",
  "into",
  "is",
  "it",
  "its",
  "look",
  "make",
  "my",
  "of",
  "on",
  "one",
  "or",
  "that",
  "the",
  "to",
  "with",
]);

/** A word without a plural ending, so "seams" meets "seam" and "bodies" meets "body". */
function stem(w: string): string {
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && /(ch|sh|x|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

/** The stemmed words of a text (letters and digits; hyphens and underscores split). */
export function needWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0 && !STOP.has(w))
    .map(stem);
}

interface CardWords {
  readonly strong: ReadonlySet<string>;
  readonly weak: ReadonlySet<string>;
}

const cardWords = (card: TechniqueCard): CardWords => ({
  strong: new Set([...needWords(card.tags), ...needWords(card.title)]),
  weak: new Set(needWords(card.when)),
});

/**
 * How well a card answers a need: each need word once, a tag or title word counting 2 and a word of When 1, times how
 * rare the word is among the cards (a word on every card says little).
 */
function score(card: CardWords, words: ReadonlySet<string>, rarity: ReadonlyMap<string, number>): number {
  let s = 0;
  for (const w of words) s += (card.strong.has(w) ? 2 : card.weak.has(w) ? 1 : 0) * (rarity.get(w) ?? 0);
  return s;
}

/** ln(1 + cards / cards holding the word), per need word a card holds. */
function rarities(all: readonly CardWords[], words: ReadonlySet<string>): Map<string, number> {
  const out = new Map<string, number>();
  for (const w of words) {
    const n = all.filter((c) => c.strong.has(w) || c.weak.has(w)).length;
    if (n > 0) out.set(w, Math.log(1 + all.length / n));
  }
  return out;
}

/**
 * The cards for a call: the asked ids first (in the order asked), then the best matches for the need, up to
 * CARDS_PER_CALL in all; a card sent before is named in `given` instead.
 */
export function pickCards(
  cards: readonly TechniqueCard[],
  input: { readonly need?: string | undefined; readonly ids?: readonly string[] | undefined },
  sent: ReadonlySet<string>,
): CardPick {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const unknown = (input.ids ?? []).filter((id) => !byId.has(id));
  const chosen: TechniqueCard[] = [];
  for (const id of input.ids ?? []) {
    const c = byId.get(id);
    if (c && !chosen.includes(c)) chosen.push(c);
  }
  const words = new Set(input.need === undefined ? [] : needWords(input.need));
  if (words.size > 0) {
    const all = cards.map(cardWords);
    const rarity = rarities(all, words);
    const ranked = cards
      .map((c, i) => ({ c, i, s: score(all[i] as CardWords, words, rarity) }))
      .filter((r) => r.s > 0 && !chosen.includes(r.c))
      .sort((a, b) => b.s - a.s || a.i - b.i);
    for (const r of ranked) chosen.push(r.c);
  }
  const top = chosen.slice(0, CARDS_PER_CALL);
  return {
    cards: top.filter((c) => !sent.has(c.id)),
    given: top.filter((c) => sent.has(c.id)).map((c) => c.id),
    unknown,
  };
}
