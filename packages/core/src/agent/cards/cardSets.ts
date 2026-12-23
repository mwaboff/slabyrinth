/**
 * Which technique cards a conversation is sent, by its tools version. tools-1.14.0 (0.7.0) keeps the set it was
 * released with (cards.ts); tools-1.15.0 (0.8.0) is sent that set with the revisions below, frozen too: a later tools
 * version gets a list of its own. Ids, titles and tags stay, so the index in the tool's description and what counts as
 * sent (select.ts) are the same.
 */
import type { TechniqueCard } from "./card";
import { TECHNIQUE_CARDS } from "./cards";

/** The card, the section of it, the exact passage and what it becomes. */
const REVISIONS: ReadonlyArray<readonly [id: string, section: "how", from: string, to: string]> = [
  // (generator 9 measures the space a placement takes: a solid one lets nobody in)
  [
    "scene.placement-context",
    "how",
    "Place with `stamp` and `claim` solid;",
    "Place with `stamp`, `claim` left out;",
  ],
];

const CARDS_1_15_0: readonly TechniqueCard[] = REVISIONS.reduce((cards, [id, section, from, to]) => {
  if (!cards.some((c) => c.id === id && c[section].includes(from)))
    throw new Error(`card revision: passage not found in ${id}: ${from}`);
  return cards.map((c) => (c.id === id ? { ...c, [section]: c[section].replace(from, to) } : c));
}, TECHNIQUE_CARDS);

export function cardsFor(toolsVersion: string | undefined): readonly TechniqueCard[] {
  return toolsVersion === undefined || toolsVersion === "tools-1.14.0" ? TECHNIQUE_CARDS : CARDS_1_15_0;
}
