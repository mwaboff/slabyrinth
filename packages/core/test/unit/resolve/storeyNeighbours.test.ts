/**
 * Generator 8 (`storeyLevels`): a trim on a building's outside face (a band course, a pilaster) never stands in a
 * neighbour that abuts that wall (resolve/recipes/engine.ts othersBuilding). Before, a modern block's band course and
 * pilaster ran on along the wall its neighbour stands against, into the neighbour's storey-1 room, which a storey level
 * now floors: the build said a piece filled the neighbour's open floor and rose through its storey floor.
 */
import { describe, expect, it } from "vitest";
import { compileResolved } from "../../../src/compile";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const palettes = loadPalettes();

describe("an outside trim stops where a neighbour abuts the wall", () => {
  for (const seed of [5208, 3668339987, 2802362286])
    it(`upper-storeys-styles-v1 at seed ${String(seed)}: nothing stands into the neighbour's rooms`, () => {
      const plan = { ...loadPlan("upper-storeys-styles-v1", { generator: 8 }), seed };
      const r = resolvePlan(plan, palettes);
      const said = compileResolved(r, palettes, undefined, { plan })
        .diagnostics.filter(
          (d) => d.code === "verify_cell_obstructed" || d.code === "verify_pokes_into_level_above",
        )
        .map((d) => d.message);
      expect(said).toEqual([]);
      // and no outside trim's piece lies in another building's cells
      const g = r.levels.find((l) => l.id === "g");
      const buildingAt = (x: number, y: number): string | undefined => {
        if (!g) return undefined;
        const a = g.areas[(g.cells.area[(y - g.bounds.y) * g.bounds.w + (x - g.bounds.x)] ?? 0) - 1];
        return a?.building ?? (a?.kind === "room" ? a.id : undefined);
      };
      const stray = (g?.arrangements ?? [])
        .filter((a) => /^(bandCourses|pilasters)@/.test(a.id))
        .flatMap((a) => {
          const own = a.id.split(":")[1];
          return a.cells
            .filter(([x, y]) => {
              const b = buildingAt(x, y);
              return b !== undefined && b !== own;
            })
            .map(([x, y]) => `${a.id} ${String(x)},${String(y)}`);
        });
      expect(stray).toEqual([]);
    });
});
