/**
 * Generator 8 (`tilesOnGrid`), wall trims (resolve/recipes/walls.ts plinths): a plinth stands a fraction of a tile
 * proud of its wall, which a tile cannot: the game draws a tile on the half-tile grid, flush inside the wall or a whole
 * half tile out into the ground before it (the street's cells). So a plinth is laid of props, which keep their
 * fractions, or left out; generator 7 is unchanged.
 */
import { describe, expect, it } from "vitest";
import type { StoredPlan } from "../../fixtures";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const pal = bundledPalettes();
/** Every palette asset that is a tile (a min-corner piece). */
const tile = new Set(
  Object.values(pal.palettes).flatMap((p) =>
    Object.values(p.roles).flatMap((r) =>
      r.variants.filter((v) => v.geom.originAt === "minCorner").map((v) => v.asset),
    ),
  ),
);

/** The plinths' pieces in `name` built at `generator`: tiles and props. */
function plinthPieces(name: StoredPlan, generator: 7 | 8): { tiles: number; props: number } {
  const resolved = resolvePlan(loadPlan(name, { generator }), pal);
  const pieces = resolved.levels.flatMap((L) =>
    (L.arrangements ?? []).filter((inst) => inst.recipe === "plinths").flatMap((inst) => inst.pieces),
  );
  const tiles = pieces.filter((p) => tile.has(p.asset)).length;
  return { tiles, props: pieces.length - tiles };
}

describe("a plinth is laid of props on the game's grid (generator 8)", () => {
  it.each(["ground-and-walls-v1", "market-street-v3"] as StoredPlan[])("%s: no plinth tile", (name) => {
    // generator 7 laid its plinths of the footing tiles
    expect(plinthPieces(name, 7).tiles).toBeGreaterThan(0);
    expect(plinthPieces(name, 8).tiles).toBe(0);
  });

  it("a beam borrowed in the trim's material where the theme has no prop of its own", () => {
    expect(plinthPieces("market-street-v3", 8).props).toBeGreaterThan(0);
  });
});
