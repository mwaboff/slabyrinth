/**
 * Technique cards (generator 8; the technique_cards tool, tools-1.14.0 on): short general rules from well-made builds
 * for writing assemblies and dressing scenes, which the model asks for by need or by id. A card is text for the model,
 * never build behaviour. Its format (01-design §4.2): an id and a title, When (the situation and the piece properties
 * that call for it), How (operators and pieces by property, never by name), Numbers (typical ranges with their basis),
 * Overlap (whether to overlap here, how much, and when not), Pitfalls, Seen in (how many sets, or a general rule) and
 * Tags (words for the need search, not sent). The lint (test/unit/agent/cards.test.ts) holds the rules a card keeps.
 */

export interface TechniqueCard {
  /** `<family prefix>.<name>`, lower case and hyphens: the id the model asks by. */
  readonly id: string;
  readonly title: string;
  readonly when: string;
  readonly how: string;
  readonly numbers: string;
  readonly overlap: string;
  readonly pitfalls: string;
  readonly seenIn: string;
  /** Space-separated words for the need search (not sent to the model). */
  readonly tags: string;
}

/** The families, in the index's order (02-contract-text §3.4): a heading and the prefix of its cards' ids. */
export const CARD_FAMILIES: ReadonlyArray<{ readonly heading: string; readonly prefix: string }> = [
  { heading: "Shape", prefix: "shape" },
  { heading: "Joins and overlap", prefix: "join" },
  { heading: "Surface and trim", prefix: "surface" },
  { heading: "Colour", prefix: "colour" },
  { heading: "Scale and base", prefix: "scale" },
  { heading: "Detail", prefix: "detail" },
  { heading: "Scenes", prefix: "scene" },
];

/** The sections a card sends, in order, with the label each line starts with. */
export const CARD_SECTIONS = [
  ["when", "When"],
  ["how", "How"],
  ["numbers", "Numbers"],
  ["overlap", "Overlap"],
  ["pitfalls", "Pitfalls"],
  ["seenIn", "Seen in"],
] as const satisfies ReadonlyArray<readonly [keyof TechniqueCard, string]>;

/** The index line of a card (02-contract-text §3.4), also the first line of the card as sent. */
export const cardIndexLine = (card: TechniqueCard): string => `${card.id} · ${card.title}`;

/** A card as the tool sends it: `<id> · <title>`, then one line per section. */
export function cardText(card: TechniqueCard): string {
  const sections = CARD_SECTIONS.map(([k, label]) => `${label}: ${card[k]}`);
  return [cardIndexLine(card), ...sections].join("\n");
}

/**
 * The `{CARD_INDEX}` text of the tool description: each family's heading, then one line per card, `<id> · <title>`,
 * in the order the data gives (a family with no card is left out).
 */
export function cardIndexText(cards: readonly TechniqueCard[]): string {
  return CARD_FAMILIES.flatMap((f) => {
    const mine = cards.filter((c) => c.id.startsWith(`${f.prefix}.`));
    return mine.length === 0 ? [] : [f.heading, ...mine.map(cardIndexLine)];
  }).join("\n");
}
