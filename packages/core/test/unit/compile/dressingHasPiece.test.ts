/**
 * Generator 9 (`dressingHasPiece`): what the app dresses a map with is built, or never asked for. A cliff of the open
 * ground that runs on into a paved court of a theme with no rocks of its own keeps its rocks; a piece the plan itself
 * asks for and the theme lacks is still told.
 */
import { describe, expect, it } from "vitest";
import { compileResolved } from "../../../src/compile";
import type { Feature, GeneratorVersion } from "../../../src/contracts/plan";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { slabCodec } from "../../../src/slab";
import { oneLevelPlan } from "../../fixtures/planBuilder";

const build = (generator: GeneratorVersion, features: Feature[] = []) => {
  const plan = oneLevelPlan({
    generator,
    w: 36,
    h: 30,
    level: {
      areas: [
        {
          id: "court",
          kind: "courtyard",
          theme: "stone_dungeon",
          floor: "flagstone",
          walls: "none",
          shape: { type: "rect", x: 18, y: 0, w: 18, h: 30 },
        },
      ],
      terrain: [
        {
          id: "hill",
          op: "platform",
          shape: { type: "rect", x: 8, y: 8, w: 20, h: 12 },
          rise: 3,
          tiers: 1,
          edge: "ragged",
        },
      ],
      features,
    },
  });
  const resolved = resolvePlan(plan, bundledPalettes());
  const { diagnostics } = compileResolved(resolved, bundledPalettes(), slabCodec, { createdAt: "t", plan });
  return {
    missing: diagnostics.filter((d) => d.code === "role_missing" && d.severity !== "info").map((d) => d.role),
    /** The cliff's rocks in the court. */
    rocks: (resolved.levels[0]?.features ?? []).filter(
      (f) => f.generatedBy !== undefined && /^cliff_/.test(f.type) && f.at[0] >= 18,
    ),
  };
};

describe("the app's own dressing asks only for pieces there are", () => {
  it("a cliff running on into a theme with no rocks takes them from the level's", () => {
    const before = build(8);
    expect(before.rocks.length).toBeGreaterThan(0);
    expect(before.missing.length).toBeGreaterThan(0);
    const { rocks, missing } = build(9);
    expect(missing).toEqual([]);
    expect(rocks.length).toBeGreaterThan(0);
    expect(new Set(rocks.map((f) => f.theme))).toEqual(new Set(["outdoor"]));
  });

  it("a piece the plan asks for and its theme lacks is still told", () => {
    const rock: Feature = { id: "rock", type: "cliff_crest", at: [32, 26] };
    expect(build(9, [rock]).missing).toEqual(["feature.cliff_crest"]);
  });
});
