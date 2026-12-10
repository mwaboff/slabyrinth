/**
 * The signed gate of generator 8 (test/sweep/gameSeams.ts, run by every sweep): a generator-8 plan opens no more seams
 * than the same plan at generator 7 as the game draws it, by core's own measures. The caves are where the grid moves
 * most: their generator-7 rock, drawn where the game puts it, leaves wall edges open that verify never saw at the
 * stored fractions; at generator 8 the net lays the same rock on the grid toward closure and leaves fewer.
 */
import { describe, expect, it } from "vitest";
import { loadPlan, type StoredPlan } from "../../fixtures";
import { gameSeams } from "../../sweep/gameSeams";

describe("the seam gate (generator 8 against 7 as the game draws it)", () => {
  it.each(["cave", "heartroot-rift-v7"] as StoredPlan[])("%s opens no more seams at 8", (name) => {
    const plan = loadPlan(name);
    const before = gameSeams(plan, 7);
    const after = gameSeams(plan, 8);
    // the game's own snap opens the generator-7 rock (verify at the stored fractions saw none)
    expect(before).toBeGreaterThan(0);
    expect(after).toBeLessThanOrEqual(before);
  });
});
