/**
 * The technique-card lint (01-design §4.2, build plan PR 8): every card keeps the format (an id in its family, every
 * section present, one line each), at most 220 words of title and sent sections, no coordinates and no piece ids, a Seen in
 * line that states its basis (2 sets or more, or a general rule), no kind word in the rule sections (How, Numbers,
 * Overlap, Pitfalls; the shared list, lint/kindWordList.ts), and no word or name of the owner's private lists, checked
 * against the committed salted hashes (cardWordHashes.json, written by scripts/card-word-hashes.ts). Also: the
 * generated index (agent/cards/cardIndex.ts) is what scripts/card-index.ts writes from the data, and the hash
 * mechanism works on made-up lists (an in-memory folder: core tests write no files).
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CARD_FAMILIES, CARD_SECTIONS, cardIndexText, cardText } from "../../../src/agent/cards/card";
import type { TechniqueCard } from "../../../src/agent/cards/card";
import { CARD_INDEX } from "../../../src/agent/cards/cardIndex";
import { TECHNIQUE_CARDS } from "../../../src/agent/cards/cards";
import { checkTableHash } from "../../../src/palette/measured";
import { serializeTools, toolsForConversation } from "../../../src/agent";
import { CARD_INDEX_FILE, cardIndexModule } from "../../../scripts/card-index";
import {
  EMPTY_WORD_HASHES,
  WORD_HASH_FILE,
  hashLists,
  listedHits,
  normalisedWords,
  wordHashFileText,
  writeWordHashes,
  type WordHashFile,
} from "../../../scripts/card-word-hashes";
import { kindWordOf, wordsOf } from "../lint/kindWordList";

const MAX_WORDS = 220;

/** Every text field of a card, by name (what the private-list check reads). */
const FIELDS = ["id", "title", "when", "how", "numbers", "overlap", "pitfalls", "seenIn", "tags"] as const;
/** The rule sections: no kind word here (When and Seen in may name examples). */
const RULE_SECTIONS = ["how", "numbers", "overlap", "pitfalls"] as const;

/** Words as a reader counts them: whitespace-separated runs that hold a letter or a digit. */
const wordCount = (text: string): number => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** A coordinate pair or triple, an axis assignment, or a piece id (8+ hex digits, or a uuid). */
const COORDINATE = [
  /[([]\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?(\s*,\s*-?\d+(\.\d+)?)?\s*[)\]]/,
  /\b[xyz]\s*[=:]\s*-?\d/i,
];
const PIECE_ID = [/\b[0-9a-f]{8}-[0-9a-f]{4}-/i, /\b(?=[0-9a-f]*\d)[0-9a-f]{8,}\b/i];

/** The basis of a Seen in line: a general rule, or 2 sets or more. */
function statesBasis(seenIn: string): boolean {
  if (/general rule/i.test(seenIn)) return true;
  const m = /\b(\d+)\s+(independent\s+)?sets\b/.exec(seenIn);
  return (m !== null && Number(m[1]) >= 2) || /more than \d+ sets/.test(seenIn);
}

function cardsBreaking(rule: (c: TechniqueCard) => string | null): string[] {
  return TECHNIQUE_CARDS.flatMap((c) => {
    const why = rule(c);
    return why === null ? [] : [`${c.id}: ${why}`];
  });
}

describe("the technique cards keep the format", () => {
  it("has cards in every family, each id unique and in its family", () => {
    const ids = TECHNIQUE_CARDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of CARD_FAMILIES)
      expect(ids.filter((id) => id.startsWith(`${f.prefix}.`)).length, f.heading).toBeGreaterThan(0);
    expect(
      cardsBreaking((c) =>
        CARD_FAMILIES.some((f) => new RegExp(`^${f.prefix}\\.[a-z0-9]+(-[a-z0-9]+)*$`).test(c.id))
          ? null
          : "an id is <family prefix>.<lower-case words joined by hyphens>",
      ),
    ).toEqual([]);
  });

  it("every section is present, on one line", () => {
    expect(
      cardsBreaking((c) => {
        const bad = FIELDS.filter((k) => c[k].trim().length === 0 || /[\r\n]/.test(c[k]));
        return bad.length === 0 ? null : `empty or several lines: ${bad.join(", ")}`;
      }),
    ).toEqual([]);
  });

  it(`is at most ${String(MAX_WORDS)} words: its title and the sections it sends (not the id, labels or tags)`, () => {
    expect(
      cardsBreaking((c) => {
        const n = wordCount([c.title, ...CARD_SECTIONS.map(([k]) => c[k])].join(" "));
        return n <= MAX_WORDS
          ? null
          : `${String(n)} words; shorten it (the limit keeps a card about 250 tokens)`;
      }),
    ).toEqual([]);
  });

  it("names no coordinates and no piece ids", () => {
    expect(
      cardsBreaking((c) => {
        const bad = FIELDS.filter((k) => [...COORDINATE, ...PIECE_ID].some((re) => re.test(c[k])));
        return bad.length === 0
          ? null
          : `a coordinate or piece id in ${bad.join(", ")}: state the rule in general`;
      }),
    ).toEqual([]);
  });

  it("states its basis in Seen in: a general rule, or 2 sets or more", () => {
    expect(cardsBreaking((c) => (statesBasis(c.seenIn) ? null : `Seen in "${c.seenIn}"`))).toEqual([]);
  });

  it("names no kind of build in its rule sections (How, Numbers, Overlap, Pitfalls)", () => {
    expect(
      cardsBreaking((c) => {
        const hits = RULE_SECTIONS.flatMap((k) =>
          wordsOf(c[k]).flatMap((w) => (kindWordOf(w) ? [`${k}: ${w}`] : [])),
        );
        return hits.length === 0
          ? null
          : `${hits.join("; ")}: state the rule over parts and pieces by their properties, not a kind of thing`;
      }),
    ).toEqual([]);
  });

  it("holds no word or name of the owner's private lists (the committed salted hashes)", () => {
    const file = JSON.parse(readFileSync(WORD_HASH_FILE, "utf8")) as WordHashFile;
    expect(file.hashes.every((h) => /^[0-9a-f]{16}$/.test(h))).toBe(true);
    // Names the card and the section only: the failure must not say which word is on the private list.
    expect(
      cardsBreaking((c) => {
        const bad = FIELDS.filter((k) => listedHits(c[k], file) > 0);
        return bad.length === 0 ? null : `a word of the private lists in ${bad.join(", ")}`;
      }),
    ).toEqual([]);
  });

  it("sends each section under its label, in order", () => {
    const c = TECHNIQUE_CARDS[0] as TechniqueCard;
    const lines = cardText(c).split("\n");
    expect(lines[0]).toBe(`${c.id} · ${c.title}`);
    expect(lines.slice(1).map((l) => l.slice(0, l.indexOf(": ")))).toEqual(
      CARD_SECTIONS.map(([, label]) => label),
    );
    expect(cardText(c)).not.toContain(c.tags);
  });
});

describe("cards speak the tools' own words", () => {
  it("every backticked word is a word of the working tool texts or a type the plan contract exports", () => {
    const tools = serializeTools(toolsForConversation(true));
    const contract = readFileSync(
      fileURLToPath(new URL("../../../src/contracts/plan.ts", import.meta.url)),
      "utf8",
    );
    const allowed = new Set([
      ...tools.split(/[^A-Za-z0-9_]+/),
      ...[...contract.matchAll(/export (?:interface|type) ([A-Za-z0-9_]+)/g)].map((m) => m[1]),
    ]);
    const bad = TECHNIQUE_CARDS.flatMap((c) =>
      [...cardText(c).matchAll(/`([^`]+)`/g)].flatMap((m) =>
        (m[1] ?? "")
          .split(/[^A-Za-z0-9_]+/)
          .filter((w) => w.length > 0 && !allowed.has(w))
          .map((w) => `${c.id}: \`${m[1] ?? ""}\` (${w})`),
      ),
    );
    expect(bad, "name operators, fields and words as the tools spell them").toEqual([]);
  });

  it("never calls an operation a sweep (the operator is ring; a card id may still hold the word)", () => {
    const ID = /\b[a-z]+\.[a-z0-9]+(?:-[a-z0-9]+)+\b/g;
    const bad = TECHNIQUE_CARDS.filter((c) =>
      /\b(sweep|sweeps|swept|sweeping)\b/i.test(cardText(c).replace(ID, "")),
    );
    expect(
      bad.map((c) => c.id),
      "say ring (copies about a centre)",
    ).toEqual([]);
  });
});

describe("every card named in model-facing text exists", () => {
  const SRC = fileURLToPath(new URL("../../../src/", import.meta.url));
  const ids = new Set(TECHNIQUE_CARDS.map((c) => c.id));
  const names = TECHNIQUE_CARDS.map((c) => c.id.slice(c.id.indexOf(".") + 1));
  const prefixes = CARD_FAMILIES.map((f) => f.prefix).join("|");
  const ID = new RegExp(`\\b(?:${prefixes})\\.[a-z0-9]+(?:-[a-z0-9]+)+\\b`, "g");

  it("a full id anywhere in core's text (review notes, hints, tool texts, the prompt, the cards) is a card", () => {
    const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
    const missing = files.flatMap((f) =>
      [...readFileSync(join(SRC, f), "utf8").matchAll(ID)].flatMap((m) =>
        ids.has(m[0]) ? [] : [`${f}: ${m[0]}`],
      ),
    );
    expect(missing).toEqual([]);
    expect([...readFileSync(join(SRC, "review/review.ts"), "utf8").matchAll(ID)].map((m) => m[0])).toContain(
      "join.close-every-seam",
    );
  });

  it("a card's short reference to another (see x, use x or y, the x card) names a card", () => {
    const bad = TECHNIQUE_CARDS.flatMap((c) => {
      const text = cardText(c);
      const named = [
        ...[...text.matchAll(/\b(?:see|use) ([a-z]+(?:-[a-z]+)+)(?: or ([a-z]+(?:-[a-z]+)+))?/g)].flatMap(
          (m) => [m[1], m[2]].filter((x): x is string => x !== undefined).map((x) => ({ x, whole: true })),
        ),
        ...[...text.matchAll(/\b(?!(?:this|another|one|a|the) card)([a-z]+(?:-[a-z]+)*) card\b/g)].map(
          (m) => ({
            x: m[1] as string,
            whole: false,
          }),
        ),
      ];
      return named
        .filter(({ x, whole }) =>
          whole
            ? !names.includes(x)
            : !names.some((n) => `-${n}-`.includes(`-${x}-`) || n.startsWith(`${x}-`)),
        )
        .map(({ x }) => `${c.id}: ${x}`);
    });
    expect(bad).toEqual([]);
  });
});

describe("the generated card index (agent/cards/cardIndex.ts)", () => {
  it("is what scripts/card-index.ts writes from the card data (else run npm run cards:index)", () => {
    const text = readFileSync(CARD_INDEX_FILE, "utf8").replace(/\r\n/g, "\n");
    expect(text, "the card index is stale: run npm run cards:index").toBe(cardIndexModule(TECHNIQUE_CARDS));
    const h = checkTableHash(text);
    expect(h.stated).not.toBeNull();
    expect(h.actual, "cardIndex.ts was edited by hand: run npm run cards:index").toBe(h.stated);
    expect(CARD_INDEX).toBe(cardIndexText(TECHNIQUE_CARDS));
  });

  it("lists every card once under its family heading, in the signed family order", () => {
    const lines = CARD_INDEX.split("\n");
    const headings = lines.filter((l) => !l.includes(" · "));
    expect(headings).toEqual(CARD_FAMILIES.map((f) => f.heading));
    expect(lines.filter((l) => l.includes(" · "))).toEqual(
      TECHNIQUE_CARDS.map((c) => `${c.id} · ${c.title}`),
    );
    let family = "";
    for (const l of lines) {
      if (!l.includes(" · ")) family = CARD_FAMILIES.find((f) => f.heading === l)?.prefix ?? "";
      else expect(l.startsWith(`${family}.`), l).toBe(true);
    }
  });

  it("is deterministic: the same cards give the same text, in any order within the data's families", () => {
    expect(cardIndexModule(TECHNIQUE_CARDS)).toBe(cardIndexModule([...TECHNIQUE_CARDS]));
    const scenesFirst = [
      ...TECHNIQUE_CARDS.filter((c) => c.id.startsWith("scene.")),
      ...TECHNIQUE_CARDS.filter((c) => !c.id.startsWith("scene.")),
    ];
    expect(cardIndexText(scenesFirst)).toBe(CARD_INDEX);
  });
});

describe("the private-list hashes (scripts/card-word-hashes.ts), on made-up lists", () => {
  // Core tests write no files (lint): the script's file access is handed an in-memory folder instead.
  const files = new Map<string, string>([
    ["asks.txt", "# a comment line\nzorbleflute\n\nGrimwick Spire\n"],
    ["sets.txt", "Quellmoor-Bastion\n"],
  ]);
  const io = {
    read: (p: string): string => files.get(p) ?? "",
    write: (p: string, t: string): void => {
      files.set(p, t);
    },
  };

  it("writes hashes only, never a listed word, and the committed file is the empty one or a written one", () => {
    const r = writeWordHashes(
      ["asks.txt", "sets.txt"],
      "hashes.json",
      "00112233445566778899aabbccddeeff",
      io,
    );
    expect(r).toEqual({ files: 2, entries: 3, maxWords: 2 });
    const text = files.get("hashes.json") ?? "";
    for (const w of ["zorbleflute", "grimwick", "spire", "quellmoor", "bastion", "comment"])
      expect(text.toLowerCase()).not.toContain(w);
    const file = JSON.parse(text) as WordHashFile;
    expect(file.hashes).toHaveLength(3);
    expect(file.hashes.every((h) => /^[0-9a-f]{16}$/.test(h))).toBe(true);
    const committed = readFileSync(fileURLToPath(new URL("./cardWordHashes.json", import.meta.url)), "utf8");
    const parsed = JSON.parse(committed) as WordHashFile;
    if (parsed.hashes.length === 0) expect(committed).toBe(wordHashFileText(EMPTY_WORD_HASHES));
    else expect(parsed.salt).toMatch(/^[0-9a-f]{32}$/);
  });

  it("catches a listed word in any case, plural, accent or punctuation, and a name only with its words together", () => {
    const file = hashLists(["zorbleflute\nGrimwick Spire\nQuellmoor-Bastion\n"], "salt-a");
    expect(listedHits("a ZORBLEFLUTES row", file)).toBe(1);
    expect(listedHits("zörbleflute", file)).toBe(1);
    expect(listedHits("seen at the grimwick spires.", file)).toBe(1);
    expect(listedHits("the quellmoor bastion", file)).toBe(1);
    expect(listedHits("a grimwick wall beside a spire", file)).toBe(0);
    expect(listedHits("a plain round shell from rings of one piece", file)).toBe(0);
  });

  it("depends on the salt (the same word under another salt hashes differently) and stops nothing when empty", () => {
    const a = hashLists(["zorbleflute"], "salt-a");
    const b = hashLists(["zorbleflute"], "salt-b");
    expect(a.hashes).not.toEqual(b.hashes);
    expect(hashLists(["zorbleflute"], "salt-a")).toEqual(a);
    expect(listedHits("zorbleflute", EMPTY_WORD_HASHES)).toBe(0);
    expect(normalisedWords("The Bodies of Boxes, and a Café")).toEqual(["body", "box", "cafe"]);
  });
});
