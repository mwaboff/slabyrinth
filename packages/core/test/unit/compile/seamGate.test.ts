/**
 * The signed gate of generator 8 (test/sweep/gameSeams.ts, run by every sweep): a plan from generator 8 on opens no more
 * seams than the same plan at generator 7 as the game draws it, by core's own measures. The caves are where the grid
 * moves most: their generator-7 rock, drawn where the game puts it, leaves wall edges open that verify never saw at the
 * stored fractions; from generator 8 the net lays the same rock on the grid toward closure and leaves fewer. Built at
 * the newest generator: generator 8's own builds are frozen (test/golden/generator8).
 */
import { describe, expect, it } from "vitest";
import { GENERATOR_VERSION } from "../../../src/contracts/plan";
import { loadPlan, type StoredPlan } from "../../fixtures";
import { realize } from "../../../src/compile";
import { verifyBuild } from "../../../src/compile/verify/verify";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { gameSeams } from "../../sweep/gameSeams";
import { gated } from "../../sweep/seeds";

describe("the seam gate (the newest generator against 7 as the game draws it)", () => {
  it.each(["cave", "heartroot-rift-v7"] as StoredPlan[])("%s opens no more seams than at 7", (name) => {
    const plan = loadPlan(name);
    const before = gameSeams(plan, 7);
    const after = gameSeams(plan, GENERATOR_VERSION);
    // the game's own snap opens the generator-7 rock (verify at the stored fractions saw none)
    expect(before).toBeGreaterThan(0);
    expect(after).toBeLessThanOrEqual(before);
  });

  it("never excuses an error: a wall gap error stays a failure even when 7 drew as many", () => {
    const plan = loadPlan("cave", { generator: GENERATOR_VERSION });
    expect(gameSeams(plan, 7)).toBeGreaterThan(0);
    const error = {
      severity: "error" as const,
      code: "verify_wall_gap" as const,
      message: "1 wall edge is not fully covered",
      count: 1,
      stage: "verify" as const,
    };
    expect(gated(plan, [error]).map((d) => d.code)).toContain("verify_wall_gap");
    // a warning of the gate's, as many as 7 drew, is the gate's to judge (allowed)
    expect(gated(plan, [{ ...error, severity: "warning", code: "verify_mount_no_wall" }])).toEqual([]);
  });

  it("caves are clean: the rock is laid on the grid as planned, so the net moves none of it", () => {
    const plan = loadPlan("cave", { generator: GENERATOR_VERSION });
    const pal = bundledPalettes();
    const r = resolvePlan(plan, pal);
    const set = realize(r, pal);
    // (the mass planner judged closure on the rock where the game draws it; the face columns built after it close the
    // slits a line of sight finds through the rock as drawn: compile/realize/rockSight.ts, caveSeeThrough.test.ts)
    expect(set.gridStages.get("rock walls") ?? 0).toBe(0);
    expect(verifyBuild(r, set, pal, { plan }).diagnostics.map((d) => d.code)).not.toContain(
      "verify_wall_gap",
    );
  });
});
