/**
 * Generator 9 (`keptRoomsSwept`): nothing litters a kept-up room. A room with no wear on a built floor, one the plan
 * states intact (itself or the level round it) and every room of a level with `roomDress: false` get no ground cover,
 * no rubble at their walls and no remains; a room stated ruined, and one in a rough place the plan says nothing of,
 * keep theirs.
 */
import { describe, expect, it } from "vitest";
import type { Area, GeneratorVersion, Level, PlaceCondition } from "../../../src/contracts/plan";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { statedIntact } from "../../../src/resolve/character";
import type { ResolvedCharacter } from "../../../src/contracts/resolved";
import { dungeonPlan } from "../../fixtures/planBuilder";

const pal = bundledPalettes();
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const LITTER = new Set(["rubble", "debris", "bones", "skull_pile"]);

interface Case {
  theme: string;
  /** Names with no use, a kept use and a use nobody keeps. */
  name?: string;
  room?: PlaceCondition;
  level?: Partial<Level>;
}

/** The litter in three halls off a gallery over the seeds: ground cover instances, and rubble, debris and remains. */
function litter(generator: GeneratorVersion, c: Case): number {
  let n = 0;
  for (const seed of SEEDS) {
    const areas: Area[] = [0, 1, 2].map((i) => ({
      id: `hall${String(i)}`,
      kind: "room",
      name: c.name ?? "Long room",
      ...(c.room !== undefined ? { condition: c.room } : {}),
      shape: { type: "rect", x: 1 + i * 11, y: 1, w: 9, h: 12 },
    }));
    areas.push({ id: "way", kind: "corridor", shape: { type: "rect", x: 1, y: 14, w: 31, h: 2 } });
    const p = dungeonPlan({
      generator,
      seed,
      theme: c.theme,
      w: 34,
      h: 17,
      areas,
      openings: [0, 1, 2].map((i) => ({
        id: `door${String(i)}`,
        kind: "door" as const,
        between: [`hall${String(i)}`, "way"],
      })),
    });
    const [level] = p.levels;
    if (level) Object.assign(level, c.level);
    for (const L of resolvePlan(p, pal).levels) {
      const inHall = (id: string | undefined): boolean => id?.startsWith("hall") === true;
      n += L.features.filter((f) => inHall(f.area) && LITTER.has(f.type)).length;
      n += (L.arrangements ?? []).filter((a) => a.recipe === "layeredGround" && inHall(a.host)).length;
    }
  }
  return n;
}

describe("a kept-up room is swept (generator 9)", () => {
  it("no wear on a built floor: no ground cover, where generator 8 laid some", () => {
    // (a theme whose finish is tidy: the rooms have no wear)
    expect(litter(8, { theme: "city" })).toBeGreaterThan(0);
    expect(litter(9, { theme: "city" })).toBe(0);
  });

  it("stated intact wins over a rough theme and over a use nobody keeps, on the room or on the level round it", () => {
    for (const name of ["Long room", "Crypt"]) {
      const base = { theme: "stone_dungeon", name };
      expect(litter(8, { ...base, room: "intact" }), `${name} at 8`).toBeGreaterThan(0);
      expect(litter(9, { ...base, room: "intact" }), `${name}, its own`).toBe(0);
      expect(litter(9, { ...base, level: { condition: "intact" } }), `${name}, the level's`).toBe(0);
    }
  });

  it("roomDress: false keeps a rough level's rooms bare", () => {
    const c: Case = { theme: "stone_dungeon", level: { roomDress: false } };
    expect(litter(8, c)).toBeGreaterThan(0);
    expect(litter(9, c)).toBe(0);
  });

  it("a rough place the plan says nothing of, and a room stated ruined in a kept level, keep their litter", () => {
    expect(litter(9, { theme: "stone_dungeon" })).toBeGreaterThan(0);
    expect(litter(9, { theme: "wood_town", room: "ruined", level: { condition: "intact" } })).toBeGreaterThan(
      0,
    );
  });

  it("statedIntact: the nearest statement decides, and a place's own words stop the question", () => {
    type Src = ResolvedCharacter["sources"]["condition"];
    const c = (condition: PlaceCondition, source: Src, parent?: string): ResolvedCharacter => ({
      light: "moderate",
      condition,
      wealth: "modest",
      tone: "warm",
      ...(parent === undefined ? {} : { parent }),
      sources: { light: "default", condition: source, wealth: "default" },
    });
    const all = new Map([
      ["level", c("intact", "stated")],
      ["wing", c("weathered", "inherited", "level")],
      ["room", c("ramshackle", "inherited", "wing")],
      ["shed", c("ramshackle", "words", "level")],
      ["pit", c("ruined", "stated", "level")],
      // an area with its level's id is recorded as its own parent (the walk must end)
      ["quay", c("weathered", "inherited", "quay")],
    ]);
    const get = (id: string): ResolvedCharacter | null => all.get(id) ?? null;
    const kept = [...all.keys(), "none"].filter((id) => statedIntact(get, id));
    expect(kept).toEqual(["level", "wing", "room"]);
  });
});
