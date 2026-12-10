/**
 * Generator 8 (`tilesOnGrid`): a wall trim's course of tiles (a plinth, a band) steps at its pieces' collider length,
 * so its pieces touch on their module and stand at one place off the game's grid, which one move puts them all on (the
 * joint rules' rule 1). At generator 7 a course steps at 0.97 of it, and every piece stands somewhere else.
 */
import { describe, expect, it } from "vitest";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { TILE_STEP_ACROSS } from "../../../src/util/tileGrid";
import { loadPlan } from "../../fixtures";

const pal = bundledPalettes();
/** Every palette asset's anchor kind (a tile is a min-corner piece). */
const tile = new Set(
  Object.values(pal.palettes).flatMap((p) =>
    Object.values(p.roles).flatMap((r) =>
      r.variants.filter((v) => v.geom.originAt === "minCorner").map((v) => v.asset),
    ),
  ),
);

/** The steps between neighbouring pieces of each course of tiles along a run (the pulled-back last piece left out). */
function courseSteps(generator: 7 | 8): number[] {
  const resolved = resolvePlan(loadPlan("ground-and-walls-v1", { generator }), pal);
  const out: number[] = [];
  for (const L of resolved.levels)
    for (const inst of L.arrangements ?? []) {
      if (inst.recipe !== "plinths" && inst.recipe !== "bandCourses") continue;
      const tiles = inst.pieces.filter((p) => tile.has(p.asset));
      // one course: the pieces at one height and one depth, along local x
      const courses = new Map<string, number[]>();
      for (const p of tiles) {
        const k = `${p.y.toFixed(3)},${p.z.toFixed(3)}`;
        courses.set(k, [...(courses.get(k) ?? []), p.x]);
      }
      for (const xs of courses.values()) {
        xs.sort((a, b) => a - b);
        for (let i = 1; i < xs.length - 1; i++) out.push((xs[i] ?? 0) - (xs[i - 1] ?? 0));
      }
    }
  return out;
}

const onStep = (d: number): boolean =>
  Math.abs(d / TILE_STEP_ACROSS - Math.round(d / TILE_STEP_ACROSS)) < 1e-6;

describe("a trim's course of tiles steps at its module (generator 8)", () => {
  // (a course of one wall face may be broken by doors into stretches, each ending in a piece pulled back flush: those
  // steps are the stretch's own, so the share is asked, not every step)
  const share = (steps: readonly number[]): number => steps.filter(onStep).length / Math.max(1, steps.length);

  it("steps the pieces of a course by whole grid steps", () => {
    const steps = courseSteps(8);
    expect(steps.length).toBeGreaterThan(10);
    expect(share(steps)).toBeGreaterThan(0.9);
  });

  it("generator 7 is unchanged: 0.97 of the piece", () => {
    expect(share(courseSteps(7))).toBeLessThan(0.1);
  });
});
