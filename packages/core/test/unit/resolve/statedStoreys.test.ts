/**
 * Generator 8 (`statedStoreys`, resolve/structure.ts drawDesigns): a building whose plan states its storeys as a count
 * has that many, also when its style draws a design for it (a lone wing with no roof or volumes of its own): the design
 * is drawn with the count, kept as one mass when its massing would add or drop a storey, else not taken. Generators 1-7
 * still let the design choose its own count.
 */
import { describe, expect, it } from "vitest";
import type { MapPlan } from "../../../src/contracts/plan";
import type { ResolvedStructure } from "../../../src/contracts/resolved";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { STRUCTURE_STYLES } from "../../../src/resolve/structureStyles";
import { buildingStorey, volumesOf } from "../../../src/resolve/structureFaces";
import { h64hex } from "../../../src/util";

const palettes = loadPalettes();

/** Every style that draws a design for a lone wing. */
const DESIGNED = Object.entries(STRUCTURE_STYLES)
  .filter(([, s]) => s.design !== undefined)
  .map(([id]) => id);

/** One building of `style`, a lone 8 × 8 wing stating `storeys`, at `generator`. */
const lone = (style: string, storeys: number, generator: 7 | 8): MapPlan =>
  ({
    schema: "slabyrinth/plan@1",
    generator,
    id: "stated",
    title: "stated",
    kind: "outdoor",
    seed: 5,
    theme: "wood_town",
    levels: [
      {
        id: "g",
        name: "G",
        elevation: 0,
        bounds: { x: 0, y: 0, w: 20, h: 20 },
        base: { type: "ground", material: "grass" },
        ...{ areas: [], openings: [], walls: [], features: [], labels: [], terrain: [] },
        structures: [{ id: "b", style, seed: 101, wings: [{ x: 5, y: 5, w: 8, h: 8 }], storeys, front: "S" }],
      },
    ],
    links: [],
  }) as unknown as MapPlan;

const building = (p: MapPlan): ResolvedStructure => {
  const st = resolvePlan(p, palettes).levels[0]?.structures?.find((s) => s.id === "b");
  if (!st) throw new Error("no building");
  return st;
};

/** Its storeys, counted up its tallest stack of volumes. */
const storeysOf = (st: ResolvedStructure): number => {
  const vols = volumesOf(st);
  return Math.max(...vols.flatMap((v) => v.storeys.map((_, s) => buildingStorey(vols, v.id, s) + 1)));
};

describe("a stated storey count is built (generator 8)", () => {
  it("covers every style that draws a design", () => {
    expect(DESIGNED.length).toBeGreaterThanOrEqual(8);
    expect(DESIGNED).toContain("wizard_tower");
  });

  it.each(DESIGNED)("%s: a lone wing with storeys n has n storeys, in its style's drawn design", (style) => {
    for (const n of [1, 2, 3, 4, 5]) {
      const st = building(lone(style, n, 8));
      expect(storeysOf(st), `${style} ${String(n)}`).toBe(n);
      expect(st.design, `${style} ${String(n)} keeps its style's design`).toBeDefined();
      // every one a storey a figure stands in (none a knee wall in the roof)
      const low = volumesOf(st).flatMap((v) => v.storeys.filter((s) => s.wallTop - s.floorTop < 2 - 1e-6));
      expect(low, `${style} ${String(n)}: a storey under 2 tall`).toEqual([]);
    }
  });

  it("up to the plan's limit of 12", () => {
    for (const style of ["keep", "wizard_tower"]) expect(storeysOf(building(lone(style, 12, 8)))).toBe(12);
  });

  it("a three-storey inn and a four-storey wizard's tower (generator 7 drew 1 and 8)", () => {
    const inn = (g: 7 | 8): MapPlan => {
      const p = lone("cottage", 3, g);
      const st = p.levels[0]?.structures?.[0];
      if (st?.kind !== undefined && st.kind !== "building") throw new Error("a building");
      return {
        ...p,
        levels: [
          { ...(p.levels[0] as MapPlan["levels"][number]), structures: [{ ...st, use: "inn" } as never] },
        ],
      };
    };
    expect(storeysOf(building(inn(8)))).toBe(3);
    expect(storeysOf(building(lone("wizard_tower", 4, 8)))).toBe(4);
    // (what generator 7 builds of the same plans: the design's own count)
    expect(storeysOf(building(inn(7)))).not.toBe(3);
    expect(storeysOf(building(lone("wizard_tower", 4, 7)))).toBe(8);
  });
});

describe("generators 1-7 do not move", () => {
  it("every designed style's lone wing, storeys 1 to 5, resolves as before at generator 7", () => {
    // (taken from a copy of core before this switch; generator 7 is frozen, so any copy gives the same)
    const hashes = DESIGNED.flatMap((style) =>
      [1, 2, 3, 4, 5].map((n) => resolvePlan(lone(style, n, 7), palettes).hash),
    );
    expect(h64hex(hashes.join(","))).toMatchInlineSnapshot(`"bc48064cf2266e98"`);
  });
});
