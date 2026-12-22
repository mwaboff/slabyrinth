/**
 * Generator 9 (`backedRoomWords`): a room word with two meanings is read only as the whole name or in company
 * (gen/doubleWords.ts), where it reads as before. Elsewhere it names no use, so nothing is furnished, darkened or
 * littered for one the map never had: the room gets plain furniture. A word with one meaning is always read.
 */
import { describe, expect, it } from "vitest";
import type { Area, GeneratorVersion, MapPlan } from "../../../src/contracts/plan";
import { LIGHT_FEATURES } from "../../../src/gen/catalog";
import { DOUBLE_WORDS } from "../../../src/gen/doubleWords";
import { classifyRoom } from "../../../src/gen/roomPurpose";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { reviewDesign } from "../../../src/review";
import { dungeonPlan } from "../../fixtures/planBuilder";

const pal = bundledPalettes();

interface Case {
  title?: string;
  summary?: string;
  theme?: string;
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
  if (c.theme !== undefined) p.theme = c.theme;
  if (c.summary !== undefined) p.summary = c.summary;
  const [level] = p.levels;
  if (level) level.name = "Level";
  return p;
};

/** What each room is furnished as, "" for nothing, with a "!" on an abandoned one. */
const read = (generator: GeneratorVersion, c: Case): string[] =>
  (resolvePlan(plan(generator, c), pal).levels[0]?.areas ?? []).map(
    (a) => `${a.roomKind ?? a.purpose ?? ""}${a.abandoned === true ? "!" : ""}`,
  );

describe("a room word with two meanings (generator 9)", () => {
  const comb: Case = { title: "The Great Hive", names: ["Honey cells", "Brood cells", "River bed"] };

  it("in a name that says something else it names no use, where generator 8 read one into it", () => {
    expect(read(8, comb)).toEqual(["prison!", "prison!", "bedroom"]);
    expect(read(9, comb)).toEqual(["common", "common", "common"]);
    // the same word again, in the room's notes or the summary, is no second word
    expect(read(9, { names: ["Honey cells"], notes: "Each cell is sealed with wax." })).toEqual(["common"]);
    expect(read(9, { names: ["Honey cells"], summary: "Bees fill the cells." })).toEqual(["common"]);
    // ... nor does a gaol elsewhere on the map make one of every cell
    expect(read(9, { names: ["Fuel cells", "Brig"] })).toEqual(["common", "prison!"]);
  });

  it("a room no use is found for is furnished plainly, not left bare, and nothing in it says a trade or neglect", () => {
    const p = plan(9, { ...comb, names: [...comb.names, "Kitchen"] });
    const resolved = resolvePlan(p, pal);
    for (const id of ["r0", "r1", "r2"]) {
      const types = (resolved.levels[0]?.features ?? []).filter((f) => f.area === id).map((f) => f.type);
      expect(types, id).toEqual(expect.arrayContaining(["bench", "rug"]));
      expect(types.length, id).toBeGreaterThan(12);
      expect(
        types.some((t) => LIGHT_FEATURES.has(t)),
        id,
      ).toBe(true);
      for (const t of ["debris", "bed", "bar_counter", "altar"]) expect(types, id).not.toContain(t);
    }
    expect(reviewDesign(p, resolved, pal, { limit: 99 }).map((n) => n.code)).not.toContain("room_bare");
    expect(read(9, { names: ["Abandoned long hall", "Ruined long hall"] })).toEqual(["common!", "ruin!"]);
  });

  it("it is trusted as the whole name, whatever the map says of itself", () => {
    for (const [name, kind] of [
      ["Bar", "tavern"],
      ["The Vault", "treasury"],
      ["Cells A", "prison!"],
      ["Dungeon cells", "prison!"],
      ["Bank vault", "treasury"],
      ["Mess", "dining"],
    ] as const)
      expect(read(9, { names: [name] }), name).toEqual([kind]);
  });

  it("numbered cells are a gaol in a dungeon's theme or in company; elsewhere neither they nor the rooms beside them are", () => {
    const names = ["Cell 1", "Cell 2", "Power cells"];
    expect(read(9, { names })).toEqual(["prison!", "prison!", "prison!"]);
    expect(read(9, { names, theme: "wood_town" })).toEqual(["common", "common", "common"]);
    expect(read(9, { names, theme: "wood_town", title: "The city block" })).toEqual(
      names.map(() => "common"),
    );
    expect(read(9, { names: ["Cells", "Guard room"], theme: "wood_town" })[0]).toBe("prison!");
    expect(read(9, { names: ["Cell block"], theme: "wood_town" })).toEqual(["prison!"]);
  });

  it("a deck and a bank named by such words are furnished as generator 8 furnishes them", () => {
    for (const c of [
      {
        title: "Starship Meridian",
        names: ["Command", "Brig", "Cabin", "Mess", "Bar", "Hold", "Kitchen", "Galley"],
      },
      {
        title: "Corner bank",
        summary: "A bank and the bar next door",
        names: ["Bank", "Bank vault", "Bar", "Archive", "Landing", "Office", "Ward"],
      },
    ])
      expect(read(9, c), c.title).toEqual(read(8, c));
  });

  it("the map's names and subject, the room's notes, another room or a second word of its use back it", () => {
    const names = ["Lower cells"];
    expect(read(9, { names })).toEqual(["common"]);
    for (const c of [
      { title: "The Sunken Dungeon", names },
      { title: "The city prison", names },
      { summary: "Where the sheriff keeps his prisoners.", names },
      { names, notes: "Two convicts wait here." },
      { names: [...names, "Guard post"] },
      { names: [...names, "Cell A"] },
      { names: ["Lower dungeon cells"] },
      { names: ["Lower prison cells"] },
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
