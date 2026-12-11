/**
 * Floors keep their heights from generator 7 to 8 where the game draws them (decisions 2026-12-10: storey and floor
 * heights never change between the generators; the 2.5 storey pitch is fixed for the game's floor-view cut). Read on
 * the realized build of every stored plan, in the world, where the game draws each tile (util/tileGrid.ts): every flat
 * tile (a floor, a deck, a landing) of an element at 8 has its top at a height a flat tile of that element has at 7.
 *
 * The object-frame guard (jointChecks.test.ts) compares a composed object's own pieces before realize; the grid net
 * (compile/realize/tileGrid.ts) moves tiles after it, in the world, so a deck margin stored a fraction under its deck
 * was closed a whole step down onto the hull under the deck's edge there, a quarter tile below the deck (generator 7's
 * game snap drew it level). Generator 8 lays such tiles level by construction (objects/deck.ts margins, recipe.ts
 * unflicker); this holds it for every stage and every stored plan.
 */
import { describe, expect, it } from "vitest";
import { realize } from "../../../src/compile";
import type { Placement } from "../../../src/contracts/compiler";
import { createKit } from "../../../src/objects/kit";
import { floorOver } from "../../../src/objects/deck";
import { bundledPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { resolvePlan } from "../../../src/resolve";
import { snapTilePoint, TILE_STEP_UP } from "../../../src/util/tileGrid";
import { GENERATOR_TEST_PLANS, STORED_PLANS, loadPlan, type StoredPlan } from "../../fixtures";

const pal = bundledPalettes();

/** Per level and element, the drawn tops of its flat tiles (a tile no taller than half a tile, thinner than wide). */
function floorTops(name: StoredPlan, generator: 7 | 8): Map<string, Set<number>> {
  const set = realize(resolvePlan(loadPlan(name, { generator }), pal), pal);
  const out = new Map<string, Set<number>>();
  const add = (p: Placement): void => {
    const geom = set.placed.get(p)?.geom;
    if (geom?.originAt !== "minCorner") return;
    const { x, y, z } = geom.size;
    if (y > 0.5 || y >= x || y >= z) return;
    const top = Math.round((snapTilePoint(p.x, p.y, p.z)[1] + y) * 1000) / 1000;
    const key = `${p.levelId} ${p.source.elementId ?? ""}`;
    const tops = out.get(key);
    if (tops) tops.add(top);
    else out.set(key, new Set([top]));
  };
  for (const l of set.levels) for (const p of l.placements) add(p);
  return out;
}

const PLANS: StoredPlan[] = [...STORED_PLANS, ...GENERATOR_TEST_PLANS];

describe("floors level from generator 7 to 8, where the game draws them", () => {
  it.each(PLANS)("%s: every flat tile at 8 tops a floor its element has at 7", (name) => {
    const seven = floorTops(name, 7);
    const off: string[] = [];
    for (const [key, tops] of floorTops(name, 8)) {
      const was = seven.get(key) ?? new Set<number>();
      for (const t of tops)
        if (!was.has(t)) off.push(`${key} top ${String(t)} (at 7: ${[...was].join(", ")})`);
    }
    expect(off).toEqual([]);
  });

  it("lays a deck's margin tiles level with its whole cells at 8 (at 7 a fraction under, which the game never draws)", () => {
    // a deck whose sloping sides take margin tiles
    const poly: Array<[number, number]> = [
      [-3, -1],
      [2, -2],
      [4, 0],
      [2, 2],
      [-3, 1],
    ];
    const tops = (generator: 7 | 8): number[] => {
      const kit = createKit(createPlanRoles(pal, generator), "generic");
      return floorOver(poly, 2.5, kit, "s").map((q) => q.y + q.piece.variant.geom.size.y);
    };
    const at7 = tops(7);
    expect(at7.some((t) => t < 2.5 - 1e-9)).toBe(true);
    // the game draws each at the deck's height: the drop is under an eighth of a tile
    for (const t of at7) expect(2.5 - t).toBeLessThan(TILE_STEP_UP / 2);
    const at8 = tops(8);
    expect(at8.length).toBe(at7.length);
    expect(at8.every((t) => Math.abs(t - 2.5) < 1e-9)).toBe(true);
  });
});
