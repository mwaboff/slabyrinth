/**
 * The design review asks what a surface is before it judges it: a quay's edge is built straight on purpose (only a
 * natural bank is asked to bend), open water is nobody's lot, and a composed object's decks are its own surface (built
 * by its makers), never the level's ground: no blank lot, no patchwork, no dead space, no straight bank is measured on
 * them. Each case is a plan a model writes (a timber quay on a river, a ship alone on open sea, a ship beside a grass
 * shore); every note it gets must be true of the plan and say what to change in the plan's own terms.
 */
import { describe, expect, it } from "vitest";
import type { ComposedObject, Level, MapPlan } from "../../../src/contracts/plan";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { areaObject } from "../../../src/objects";
import { reviewDesign, type DesignNote } from "../../../src/review/review";

const cat = loadPalettes();

const SHIP: ComposedObject = {
  id: "osprey",
  at: [24, 18],
  heading: 90,
  boardFrom: "left",
  body: { length: 28, form: "deep", raised: ["back"] },
  parts: [
    { id: "hull", make: "shell" },
    { id: "mast", make: "mast", at: { along: 0.5 }, size: { height: 18 } },
  ],
};

function plan(level: Omit<Level, "id" | "name" | "elevation" | "openings" | "walls" | "labels">): MapPlan {
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "00000000-0000-4000-8000-0000000000c1",
    title: "surfaces",
    kind: "outdoor",
    seed: 404,
    theme: "wood_town",
    levels: [{ id: "coast", name: "Coast", elevation: 0, openings: [], walls: [], labels: [], ...level }],
    links: [],
  };
}

/** A shore along the north (its floor `bank`), deep water south of it, the ship moored by its left side when given. */
const shore = (bank: "flagstone" | "wood_plank" | "grass", ship: boolean): MapPlan =>
  plan({
    outline: "rect",
    bounds: { x: 0, y: 0, w: 56, h: 34 },
    base: { type: "ground", material: "grass" },
    areas: [
      {
        id: "edge",
        kind: "courtyard",
        name: bank === "grass" ? "Grass shore" : "Quay",
        shape: { type: "rect", x: 0, y: 0, w: 56, h: 10 },
        floor: bank,
        walls: "none",
      },
      {
        id: "harbour",
        kind: "courtyard",
        name: "Harbour",
        shape: { type: "rect", x: 0, y: 10, w: 56, h: 24 },
        floor: "water_deep",
        walls: "none",
        floorHeight: -1.5,
      },
    ],
    features: [{ id: "crates", type: "crate", at: [8, 4] }],
    terrain: [],
    ...(ship ? { objects: [SHIP] } : {}),
  });

/** The ship alone on open sea: the whole board is deep water. */
const openSea = (): MapPlan =>
  plan({
    outline: "rect",
    bounds: { x: 0, y: 0, w: 48, h: 34 },
    base: { type: "ground", material: "water_deep" },
    areas: [
      {
        id: "sea",
        kind: "courtyard",
        name: "Open sea",
        shape: { type: "rect", x: 0, y: 0, w: 48, h: 34 },
        floor: "water_deep",
        walls: "none",
        floorHeight: -1.5,
      },
    ],
    features: [],
    terrain: [],
    objects: [{ ...SHIP, at: [24, 17] }],
  });

function review(p: MapPlan): { notes: DesignNote[]; onObject: (n: DesignNote) => boolean } {
  const r = resolvePlan(p, cat);
  const notes = reviewDesign(p, r, cat, { limit: 50 });
  const onObject = (n: DesignNote): boolean => {
    const L = r.levels.find((l) => l.id === n.levelId);
    if (!L || !n.cell) return false;
    const i = (Math.floor(n.cell[1]) - L.bounds.y) * L.bounds.w + (Math.floor(n.cell[0]) - L.bounds.x);
    return areaObject(L.areaIds[(L.cells.area[i] ?? 0) - 1]) !== null;
  };
  return { notes, onObject };
}

const lines = (ns: readonly DesignNote[]): string[] => ns.map((n) => `${n.code}: ${n.message}`);

describe("the review asks what a surface is before it judges it", () => {
  for (const bank of ["flagstone", "wood_plank"] as const)
    it(`a quay of ${bank} is built straight on purpose: no straight-bank note, with or without a ship`, () => {
      for (const ship of [false, true]) {
        const { notes } = review(shore(bank, ship));
        expect(lines(notes.filter((n) => /water edge/.test(n.message)))).toEqual([]);
      }
    });

  it("a natural bank as straight is noted, and the note names the water area to bend", () => {
    const { notes } = review(shore("grass", false));
    const bank = notes.filter((n) => n.code === "straight_natural" && /water edge/.test(n.message));
    expect(bank).toHaveLength(1);
    expect(bank[0]?.elementIds).toEqual(["harbour"]);
    expect(bank[0]?.action).toMatch(/"harbour"/);
  });

  it("a ship's decks are its own: no blank lot, patchwork or dead space on them, alone on open sea or by a shore", () => {
    // (a bare stone quay is a blank lot of its own: that note is true, and is about the quay)
    for (const [p, paved] of [
      [openSea(), false],
      [shore("grass", true), false],
      [shore("flagstone", true), true],
    ] as const) {
      const { notes, onObject } = review(p);
      if (!paved)
        expect(lines(notes.filter((n) => n.code === "blank_lot" || n.code === "floor_patchwork"))).toEqual(
          [],
        );
      expect(lines(notes.filter(onObject))).toEqual([]);
      // no note's words count the deck's planks as the level's ground
      expect(lines(notes.filter((n) => /wood_plank/.test(n.message)))).toEqual([]);
    }
  });
});
