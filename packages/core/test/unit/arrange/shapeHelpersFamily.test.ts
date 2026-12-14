/**
 * The shape helpers' rule, as a property over a seeded family of designs (shapeFamily.ts: revolves on convex, concave,
 * S-shaped and stepped profiles touching the axis at either end or both; lofts on triangles to 32-gons, convex or
 * not, either winding, leaning in or out, 1 to 12 courses, with and without a top; lofts of tiles on rectangles and
 * Ls; over bundled props and tiles of different proportions): for any design the schema accepts, a helper either
 * builds a shell the build's own checks find closed and held (no seam, surface, floating, detached or flicker finding
 * on it, and no piece laid twice at one pose), or refuses the part, naming it. More seeds by hand: `familyCases(seed, n)`.
 */
import { describe, expect, it } from "vitest";
import { compileResolved } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { validatePlan } from "../../../src/plan";
import { planRules, resolvePlan } from "../../../src/resolve";
import { slabCodec } from "../../../src/slab";
import { familyCases, familyPlan } from "./shapeFamily";

const palettes = bundledPalettes();
/** What would say the shell is not closed or not held. */
const OPEN = new Set([
  "verify_surface_open",
  "verify_part_detached",
  "verify_member_broken",
  "verify_prop_floating",
  "verify_assembly_floating",
  "verify_assembly_flicker",
  // (two pieces at one pose: the expansion laid a piece twice)
  "verify_duplicate_removed",
]);

describe("each design of the family is built closed and held, or refused naming its part", () => {
  it("seed 11: every case", () => {
    const tally = { built: 0, refused: 0 };
    for (const c of familyCases(11, 15)) {
      const plan = familyPlan(c, palettes);
      const errors = validatePlan(plan, planRules(palettes)).issues.filter((i) => i.severity === "error");
      if (errors.length > 0) {
        // (refused: in the words of the part, at its path)
        expect(errors[0]?.message, c.name).toMatch(/^part "p": /);
        expect(errors[0]?.path, c.name).toBe("/assemblies/0/parts/0");
        tally.refused++;
        continue;
      }
      const bundle = compileResolved(resolvePlan(plan, palettes), palettes, slabCodec, {
        createdAt: "t",
        plan,
      });
      expect(
        bundle.diagnostics.filter((d) => OPEN.has(d.code)).map((d) => `${d.code}: ${d.message}`),
        c.name,
      ).toEqual([]);
      tally.built++;
    }
    // (a helper that refused most of the family would not have solved it)
    expect(tally.built).toBeGreaterThan(tally.refused);
  }, 240_000);
});
