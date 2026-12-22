/**
 * Room words with two meanings (generator 9, switch `backedRoomWords`; read by gen/roomPurpose.ts classifyRoom). Each
 * is as often the name of something else: the cells of a comb or a battery, a hall of pillars, a river's bed, a bar of
 * iron. Such a word names a room only in company:
 *   - another word of the same use (one that has no second meaning) in the room's own name, tags or notes, or in what
 *     the map says of itself (its title and summary, the level's name and notes, the buildings on it);
 *   - or a word of the place where it has that meaning (`company` below) in any of those, or in another room's name;
 *   - or a word beside it in its own name that makes the pair a name ("Great hall": `beside`).
 * Alone, it is read as nothing: the room keeps no invented use, and the plan's `purpose` says it where it matters.
 */
import type { Level, MapPlan } from "../contracts/plan";

/** The whole words of a text, lower-cased: runs of the letters a-z. */
export const wordsOf = (text: string): string[] => text.toLowerCase().match(/[a-z]+/g) ?? [];

interface Company {
  readonly company: ReadonlySet<string>;
  readonly beside: ReadonlySet<string>;
}

/** [the words, the company that gives them their room meaning, the words beside them in a name that do]. */
const ROWS: ReadonlyArray<readonly [words: string, company: string, beside?: string]> = [
  [
    "cell cells dungeon dungeons brig stockade",
    "block guard guards guardroom warden jailer gaoler prisoner prisoners captive captives convict convicts shackles criminals sheriff constable",
  ],
  [
    "hall halls",
    "castle keep manor palace inn tavern guild lodge longhouse lord dinner diners meals servants",
    "great mess",
  ],
  ["mess", "crew soldiers troops officers sailors barracks garrison ship camp fort", "hall"],
  ["bar tap", "tavern inn pub saloon club hotel nightclub drinks ale beer wine counter stools patrons"],
  ["court audience", "king queen prince emperor royal palace castle judge trial justice noble lord"],
  ["bed beds", "sleep sleeps bunk bunks pillow blankets guest guests inn", "room chamber"],
  ["cabin suite", "captain crew passenger passengers guest guests ship inn hotel lodge"],
  ["vault vaults bank", "gold silver coin coins money jewels lock locks locked safe teller"],
  ["sanctuary", "god gods goddess holy sacred priest priests pilgrim pilgrims worship"],
  ["landing landings", "step steps upstairs upper floor storey"],
  ["ward wards", "sick patient patients nurse doctor healer healers wounded asylum surgery"],
  ["hold holds", "ship boat barge vessel deck hull crates"],
  ["command", "officer officers general captain army war fort station base bridge map maps"],
  ["drawing", "house manor parlour guests tea", "room"],
  ["solar", "castle manor keep lord lady"],
  ["school", "teacher pupils children lessons students desks class village"],
  ["galley", "ship cook crew food boat meals"],
  [
    "reading archive archives",
    "book books scroll scrolls paper papers records ledger scholar scholars clerk",
  ],
];

const set = (words = ""): ReadonlySet<string> => new Set(words.split(" ").filter((w) => w !== ""));

/** Each word with two meanings and what gives it its room meaning. */
export const DOUBLE_WORDS: ReadonlyMap<string, Company> = new Map(
  ROWS.flatMap(([words, company, beside]) =>
    [...set(words)].map((w) => [w, { company: set(company), beside: set(beside) }] as const),
  ),
);

/** What a map says of itself: the words of its subject, and those of its rooms' names. */
export interface MapWords {
  readonly subject: ReadonlySet<string>;
  readonly rooms: ReadonlySet<string>;
}

export function mapWords(plan: MapPlan, level: Level): MapWords {
  const words = (texts: ReadonlyArray<string | undefined>): Set<string> =>
    new Set(texts.flatMap((t) => wordsOf(t ?? "")));
  return {
    subject: words([
      plan.title,
      plan.summary,
      level.name,
      level.notes,
      ...(level.structures ?? []).flatMap((s) => [s.name, s.kind === "enclosure" ? undefined : s.use]),
    ]),
    rooms: words(level.areas.map((a) => a.name)),
  };
}

/**
 * A room lexicon as one room of a map reads it: a word with two meanings is in it only in company (see the header).
 * `named`: the words of the room's name and tags; `told`: those of its notes.
 */
export function lexiconInCompany<R>(
  lexicon: ReadonlyMap<string, R>,
  about: MapWords,
  named: readonly string[],
  told: readonly string[],
): ReadonlyMap<string, R> {
  const around = new Set([...named, ...told, ...about.subject]);
  const uses = new Set([...around].filter((w) => !DOUBLE_WORDS.has(w)).map((w) => lexicon.get(w)));
  const out = new Map(lexicon);
  for (const [w, { company, beside }] of DOUBLE_WORDS) {
    const backed =
      uses.has(lexicon.get(w)) ||
      [...company].some((c) => around.has(c) || about.rooms.has(c)) ||
      named.some((c) => beside.has(c));
    if (!backed) out.delete(w);
  }
  return out;
}
