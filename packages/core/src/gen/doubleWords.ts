/**
 * Room words with two meanings (generator 9, switch `backedRoomWords`; read by gen/roomPurpose.ts classifyRoom). Each
 * is as often the name of something else: the cells of a comb or a battery, a hall of pillars, a river's bed, a bar of
 * iron. Such a word names a room when it is the whole name ("Bar", "The Vault", "Cells A": nobody calls a room so for
 * another reason), or in company:
 *   - another word of the same use in the room's own name, tags or notes ("Old dungeon cells"), or a word of that use in
 *     what the map says of itself: any in its title, the level's name, the buildings on it and the rooms named by such
 *     words alone; one that has no second meaning in its summary and the level's notes too;
 *   - or a word of the place where it has that meaning (`company` below) in any of those, or in another room's name;
 *   - or a word beside it in its own name that makes the pair a name ("Great hall": `beside`).
 * Otherwise what the room is for stays open, and it is furnished plainly (gen/roomPurpose.ts, the kind `common`); the
 * plan's `purpose` says it where it matters.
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
    "holding",
  ],
  [
    "hall halls",
    "castle keep manor palace inn tavern guild lodge longhouse lord dinner diners meals servants",
    "great mead",
  ],
  ["mess", "crew soldiers troops officers sailors barracks garrison ship camp fort", "room"],
  [
    "bar tap",
    "tavern inn pub saloon club hotel nightclub drinks ale beer wine counter stools patrons",
    "room",
  ],
  [
    "court audience",
    "king queen prince emperor royal palace castle judge trial justice noble lord",
    "chamber hall room",
  ],
  ["bed beds", "sleep sleeps bunk bunks pillow blankets guest guests inn", "room chamber"],
  ["cabin suite", "captain crew passenger passengers guest guests ship inn hotel lodge"],
  ["vault vaults bank", "gold silver coin coins money jewels lock locks locked safe teller"],
  ["sanctuary", "god gods goddess holy sacred priest priests pilgrim pilgrims worship"],
  ["landing landings", "step steps upstairs upper floor storey"],
  ["ward wards", "sick patient patients nurse doctor healer healers wounded asylum surgery"],
  ["hold holds", "ship boat barge vessel deck hull crates"],
  [
    "command",
    "officer officers general captain army war fort station base bridge map maps",
    "post centre center room",
  ],
  ["drawing", "house manor parlour guests tea", "room"],
  ["solar", "castle manor keep lord lady"],
  ["school", "teacher pupils children lessons students desks class village", "room"],
  ["galley", "ship cook crew food boat meals"],
  [
    "reading archive archives",
    "book books scroll scrolls paper papers records ledger scholar scholars clerk",
    "room",
  ],
];

const set = (words = ""): ReadonlySet<string> => new Set(words.split(" ").filter((w) => w !== ""));

/** Each word with two meanings and what gives it its room meaning. */
export const DOUBLE_WORDS: ReadonlyMap<string, Company> = new Map(
  ROWS.flatMap(([words, company, beside]) =>
    [...set(words)].map((w) => [w, { company: set(company), beside: set(beside) }] as const),
  ),
);

/** The words of a name made of nothing but words with two meanings ("The Mess", "Cells A", "Bank vault"), else none. */
function wholeName(name: string | undefined): string[] {
  const words = wordsOf(name ?? "").filter((w) => w.length > 1 && w !== "the");
  return words.every((w) => DOUBLE_WORDS.has(w)) ? words : [];
}

/** What a map says of itself: the words of its subject, those of its names, and those of its rooms' names. */
export interface MapWords {
  readonly subject: ReadonlySet<string>;
  /** The title, the level's and its buildings' names, and the rooms named by words with two meanings alone. */
  readonly names: ReadonlySet<string>;
  readonly rooms: ReadonlySet<string>;
}

export function mapWords(plan: MapPlan, level: Level): MapWords {
  const words = (texts: ReadonlyArray<string | undefined>): string[] =>
    texts.flatMap((t) => wordsOf(t ?? ""));
  const names = words([
    plan.title,
    level.name,
    ...(level.structures ?? []).flatMap((s) => [s.name, s.kind === "enclosure" ? undefined : s.use]),
  ]);
  return {
    subject: new Set([...names, ...words([plan.summary, level.notes])]),
    names: new Set([...names, ...level.areas.flatMap((a) => wholeName(a.name))]),
    rooms: new Set(words(level.areas.map((a) => a.name))),
  };
}

/** A word without its plural s: "cells" beside "cell" is no second word. */
const stem = (w: string): string => w.replace(/s$/, "");

/**
 * A room lexicon as one room of a map reads it: a word with two meanings is in it only where it is trusted (see the
 * header). `named`: the room's name and its tags; `notes`: its notes.
 */
export function lexiconInCompany<R>(
  lexicon: ReadonlyMap<string, R>,
  about: MapWords,
  named: ReadonlyArray<string | undefined>,
  notes: string | undefined,
): ReadonlyMap<string, R> {
  const trusted = new Set(named.flatMap(wholeName));
  const name = named.flatMap((t) => wordsOf(t ?? ""));
  const own = [...name, ...wordsOf(notes ?? "")];
  const around = new Set([...own, ...about.subject]);
  const uses = new Set(
    [...[...around].filter((w) => !DOUBLE_WORDS.has(w)), ...about.names].map((w) => lexicon.get(w)),
  );
  const out = new Map(lexicon);
  for (const [w, { company, beside }] of DOUBLE_WORDS) {
    const use = lexicon.get(w);
    const backed =
      trusted.has(w) ||
      uses.has(use) ||
      own.some((o) => lexicon.get(o) === use && stem(o) !== stem(w)) ||
      [...company].some((c) => around.has(c) || about.rooms.has(c)) ||
      name.some((c) => beside.has(c));
    if (!backed) out.delete(w);
  }
  return out;
}
