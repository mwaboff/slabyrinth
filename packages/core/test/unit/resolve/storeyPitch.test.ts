/**
 * Floors stand at least 2.5 apart (the owner, 2026-12-14: a soft minimum, 2-tall walls and the 0.5 floor over them,
 * plan/levels.ts LEAST_LEVEL_GAP; buildings keep their own heights). No storey a building draws for itself with a storey
 * over it comes out lower: not a style's wall heights, not a drawn design's ground or upper height, not a `crooked`
 * stage of a tower, not what `balanceRoofs` lowers. A height the plan states itself is built as written (down to 1) and
 * is not checked here. The storey under a roof (an attic's knee wall) has no floor over it and is not checked either.
 */
import { describe, expect, it } from "vitest";
import type { Building, MapPlan } from "../../../src/contracts/plan";
import type { ResolvedStructure } from "../../../src/contracts/resolved";
import { bundledPalettes } from "../../../src/palette";
import { LEAST_LEVEL_GAP } from "../../../src/plan/levels";
import { resolvePlan } from "../../../src/resolve";
import { STRUCTURE_STYLES } from "../../../src/resolve/structureStyles";
import { volumesOf } from "../../../src/resolve/structureFaces";
import { townPlan } from "../../fixtures/planBuilder";

/** The wall course a storey needs under the next floor (the floor slab is the rest of the gap). */
const LEAST_WALL = LEAST_LEVEL_GAP - 0.5;
const low = (h: number | readonly [number, number]): number => (typeof h === "number" ? h : h[0]);

describe("the style tables never draw a storey under the least gap", () => {
  for (const [id, s] of Object.entries(STRUCTURE_STYLES))
    it(id, () => {
      expect(s.wallHeight, "wallHeight").toBeGreaterThanOrEqual(LEAST_WALL);
      if (s.upperWallHeight !== undefined)
        expect(low(s.upperWallHeight), "upperWallHeight").toBeGreaterThanOrEqual(LEAST_WALL);
      if (s.design) {
        expect(s.design.groundHeight[0], "design.groundHeight").toBeGreaterThanOrEqual(LEAST_WALL);
        expect(s.design.upperHeight[0], "design.upperHeight").toBeGreaterThanOrEqual(LEAST_WALL);
      }
    });
});

/** Every floor-to-floor gap of a building's storeys that have a floor over them: in a volume, and onto a stacked one. */
function gaps(st: ResolvedStructure): Array<{ where: string; gap: number }> {
  const vols = volumesOf(st);
  const out: Array<{ where: string; gap: number }> = [];
  for (const v of vols) {
    v.storeys.forEach((sp, s) => {
      const next = v.storeys[s + 1];
      if (next) out.push({ where: `${st.id} ${v.id} storey ${String(s)}`, gap: next.floorTop - sp.floorTop });
    });
    const on = v.on === null ? undefined : vols.find((q) => q.id === v.on);
    const under = on?.storeys[on.storeys.length - 1];
    const first = v.storeys[0];
    if (under && first)
      out.push({ where: `${st.id} ${v.id} on ${v.on ?? ""}`, gap: first.floorTop - under.floorTop });
  }
  return out;
}

describe("no drawn building has floors closer than the least gap", () => {
  const THEMES: Readonly<Record<string, string>> = { modern_block: "city", modern: "city", desert: "desert" };
  const CHARACTERS: ReadonlyArray<Building["character"]> = [undefined, ["crooked"], ["squat"], ["slender"]];
  for (const style of Object.keys(STRUCTURE_STYLES))
    it(style, () => {
      // a block of buildings a few cells apart, each drawn from its own seed, character and size
      const buildings: Building[] = [];
      for (let k = 0; k < 16; k++) {
        const character = CHARACTERS[k % CHARACTERS.length];
        buildings.push({
          id: `b${String(k)}`,
          style,
          seed: 101 + k * 37,
          wings: [{ x: 2 + (k % 4) * 12, y: 2 + Math.floor(k / 4) * 12, w: 5 + (k % 3) * 2, h: 6 + (k % 2) }],
          ...(character !== undefined ? { character } : {}),
        });
      }
      const plan: MapPlan = townPlan({
        generator: 8,
        id: `pitch-${style}`,
        seed: 9,
        theme: THEMES[style] ?? "wood_town",
        w: 50,
        h: 50,
        structures: buildings,
      });
      const structures = resolvePlan(plan, bundledPalettes()).levels[0]?.structures ?? [];
      expect(structures.length).toBe(16);
      const all = structures.flatMap(gaps);
      expect(all.length, "some storey has a floor over it").toBeGreaterThan(0);
      expect(all.filter((g) => g.gap < LEAST_LEVEL_GAP - 1e-9)).toEqual([]);
    });
});
