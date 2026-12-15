/**
 * Floors keep their heights from generator 7 to 8 where the game draws them (decisions 2026-12-10: storey and floor
 * heights never change between the generators; the 2.5 storey pitch is fixed for the game's floor-view cut). Read on
 * the realized build of every stored plan, in the world, where the game draws each tile (util/tileGrid.ts): every flat
 * tile (a floor, a deck, a landing) at 8 has its top where generator 7 draws the same piece of its element in that
 * column (pieces 7 never lays there, such as the joint pieces generator 8's closer adds, are 8's own).
 *
 * The object-frame guard (jointChecks.test.ts) compares a composed object's own pieces before realize; the grid net
 * (compile/realize/tileGrid.ts) moves tiles after it, in the world, so a deck margin stored a fraction under its deck
 * was closed a whole step down onto the hull under the deck's edge there, a quarter tile below the deck (generator 7's
 * game snap drew it level). Generator 8 lays such tiles level by construction (objects/deck.ts margins, recipe.ts
 * unflicker); this holds it for every stage and every stored plan.
 */
import { describe, expect, it } from "vitest";
import { realize } from "../../../src/compile";
import { createKit } from "../../../src/objects/kit";
import { floorOver } from "../../../src/objects/deck";
import { bundledPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { resolvePlan } from "../../../src/resolve";
import { snapTilePoint, TILE_STEP_ACROSS, TILE_STEP_UP } from "../../../src/util/tileGrid";
import {
  GENERATOR_TEST_PLANS,
  STORED_PLANS,
  loadPlan,
  withoutStatedStoreys,
  type StoredPlan,
} from "../../fixtures";

const pal = bundledPalettes();

/** A flat tile as the game draws it: its element, asset, drawn corner across and drawn top. */
interface FlatTile {
  readonly key: string;
  readonly x: number;
  readonly z: number;
  readonly top: number;
}

/**
 * The flat tiles of a build (a tile no taller than half a tile, thinner than wide), where the game draws them (the same
 * buildings at both generators: `withoutStatedStoreys`).
 */
function flatTiles(name: StoredPlan, generator: 7 | 8): FlatTile[] {
  const set = realize(resolvePlan(withoutStatedStoreys(loadPlan(name, { generator })), pal), pal);
  const out: FlatTile[] = [];
  for (const l of set.levels)
    for (const p of l.placements) {
      const geom = set.placed.get(p)?.geom;
      if (geom?.originAt !== "minCorner") continue;
      const { x, y, z } = geom.size;
      if (y > 0.5 || y >= x || y >= z) continue;
      const [dx, dy, dz] = snapTilePoint(p.x, p.y, p.z);
      out.push({
        key: `${p.levelId} ${p.source.elementId ?? ""} ${p.asset} ${String(p.rot % 180)}`,
        x: dx,
        z: dz,
        top: Math.round((dy + y) * 1000) / 1000,
      });
    }
  return out;
}

/** The drawn column a tile stands in, as a key (its corner across, on the grid). */
const column = (key: string, x: number, z: number): string => `${key}|${String(x)},${String(z)}`;

const PLANS: StoredPlan[] = [...STORED_PLANS, ...GENERATOR_TEST_PLANS];

describe("floors level from generator 7 to 8, where the game draws them", () => {
  // per drawn column: a flat tile at 8 where generator 7 draws the same piece (within a grid step across, the most the
  // net moves one) tops one of those 7 draws there; a piece 7 never lays there (a joint piece the closer adds) is 8's own
  it.each(PLANS)("%s: every flat tile at 8 tops what 7 draws in its column", (name) => {
    const seven = new Map<string, Set<number>>();
    for (const t of flatTiles(name, 7)) {
      const k = column(t.key, t.x, t.z);
      const tops = seven.get(k);
      if (tops) tops.add(t.top);
      else seven.set(k, new Set([t.top]));
    }
    const off: string[] = [];
    for (const t of flatTiles(name, 8)) {
      const was = new Set<number>();
      for (const ex of [-TILE_STEP_ACROSS, 0, TILE_STEP_ACROSS])
        for (const ez of [-TILE_STEP_ACROSS, 0, TILE_STEP_ACROSS])
          for (const top of seven.get(column(t.key, t.x + ex, t.z + ez)) ?? []) was.add(top);
      if (was.size > 0 && !was.has(t.top))
        off.push(
          `${t.key} at ${String(t.x)},${String(t.z)} top ${String(t.top)} (at 7: ${[...was].join(", ")})`,
        );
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
