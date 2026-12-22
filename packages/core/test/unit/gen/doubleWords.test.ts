/**
 * Generator 9 (`backedRoomWords`): a room word with two meanings is read only in company (gen/doubleWords.ts). Alone it
 * names nothing, so nothing is furnished, darkened or littered for a use the map never had; in company it reads as
 * before, and a word with one meaning always does.
 */
import { describe, expect, it } from "vitest";
import type { Area, GeneratorVersion, MapPlan } from "../../../src/contracts/plan";
import { DOUBLE_WORDS } from "../../../src/gen/doubleWords";
import { classifyRoom } from "../../../src/gen/roomPurpose";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { dungeonPlan } from "../../fixtures/planBuilder";

const pal = bundledPalettes();

interface Case {
  title?: string;
  summary?: string;
  names: readonly string[];
  notes?: string;
  purpose?: Area["purpose"];
}

const plan = (generator: GeneratorVersion, c: Case): MapPlan => {
  const p = dungeonPlan({
    generator,
    seed: 3,
    w: c.names.length * 9 + 2,
    h: 12,
    areas: c.names.map((name, i) => ({
      id: `r${String(i)}`,
      kind: "room",
      name,
      ...(c.notes !== undefined ? { notes: c.notes } : {}),
      ...(c.purpose !== undefined ? { purpose: c.purpose } : {}),
      shape: { type: "rect", x: 1 + i * 9, y: 1, w: 7, h: 8 },
    })),
    openings: [],
  });
  p.title = c.title ?? "Untitled";
  if (c.summary !== undefined) p.summary = c.summary;
  const [level] = p.levels;
  if (level) level.name = "Level";
  return p;
};

/** The purpose of each room, "" for none, with a "!" on an abandoned one. */
const read = (generator: GeneratorVersion, c: Case): string[] =>
  (resolvePlan(plan(generator, c), pal).levels[0]?.areas ?? []).map(
    (a) => `${a.purpose ?? ""}${a.abandoned === true ? "!" : ""}`,
  );

describe("a room word with two meanings (generator 9)", () => {
  it("alone it names nothing, where generator 8 read a use into it", () => {
    const comb: Case = { title: "The Great Hive", names: ["Honey cells", "Brood cells", "River bed"] };
    expect(read(8, comb)).toEqual(["prison!", "prison!", "bedroom"]);
    expect(read(9, comb)).toEqual(["", "", ""]);
  });

  it("the map's subject, the room's notes, another room's name or a word of one meaning beside it back it", () => {
    const cells = ["Cells"];
    for (const c of [
      { title: "The city prison", names: cells },
      { summary: "Where the sheriff keeps his prisoners.", names: cells },
      { names: cells, notes: "Two convicts wait here." },
      { names: ["Cells", "Guard post"] },
      { names: ["Prison cells"] },
    ])
      expect(read(9, c)[0], JSON.stringify(c)).toBe("prison!");
  });

  it("a stated purpose is never doubted", () => {
    expect(read(9, { names: ["Honey cells"], purpose: "storeroom" })).toEqual(["storeroom"]);
  });

  it("a word with one meaning is read alone, and beside an unbacked one it decides", () => {
    expect(read(9, { names: ["Kitchen", "Throne hall"] })).toEqual(["kitchen", "throne_room"]);
  });

  it("every word in the table is one the classifier reads (a stale row would do nothing)", () => {
    const unread = [...DOUBLE_WORDS.keys()].filter(
      (w) => classifyRoom({ name: w }, { kinds: true }).purpose === undefined,
    );
    expect(unread).toEqual([]);
  });
});
