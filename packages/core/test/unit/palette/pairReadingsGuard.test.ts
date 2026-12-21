/**
 * No generator before 8 reaches a pair reading (palette/pieceShape.ts measuredPairGap, measuredPairWithin, and
 * silhouetteGap under them). The readings came with generator 8 and were settled while it was open (a reading in the
 * first piece's own frame moved gaps by up to about 0.008 tile); since 0.7.0 they are part of its frozen output too, so
 * a change to one needs a switch of the open generator. The output of generators 1 to 7 does not depend on them because
 * every caller sits behind a switch that starts in 8 (`jointsClosed`, `surfaceSeams` / `partsConnected`,
 * `assemblies`). Built through the golden's own pipeline (resolve, compile, the design review with and without the
 * build), from an empty store each time so a kept reading cannot hide one: every stored plan at its own generator up
 * to 7, and generator-7 copies of the plans written for 8, make none; and the plans that do read at generator 8 make
 * some there, so this cannot pass by reading nothing anywhere.
 */
import { describe, expect, it } from "vitest";
import type { GeneratorVersion } from "../../../src/contracts/plan";
import { forgetPairReadings, PAIR_READINGS } from "../../../src/palette/pieceShape";
import { goldenRecord } from "../../golden/goldenRecord";
import { GENERATOR_TEST_PLANS, loadPlan, STORED_PLANS, type StoredPlan } from "../../fixtures";

/** The pair readings one run makes from an empty store. */
function readings(name: StoredPlan, generator?: GeneratorVersion): number {
  forgetPairReadings();
  const plan = generator === undefined ? loadPlan(name) : loadPlan(name, { generator });
  // (a run that stopped with an error read nothing past it: it would pass for the wrong reason)
  expect(goldenRecord({ name, plan }).line, name).not.toContain(" error=");
  return PAIR_READINGS.made;
}

const WHAT_TO_DO =
  "a pair reading on a path open below generator 8 moves frozen output: put it behind a switch that starts in 8 or later (src/plan/generator.ts SWITCHES)";

/** The stored plans that read pairs at generator 8 (ships, assemblies, shape helpers). */
const READ_AT_8: readonly StoredPlan[] = [
  "tern-cove-landing-v1",
  "gull-wharf-natural-v1",
  "reed-ferry-crossing-v1",
  "assembly-ground",
  "shape-helpers-yard",
];

describe("no generator before 8 makes a pair reading", () => {
  it("every stored plan at its own generator up to 7, and the generator-8 plans at 7, make none", () => {
    for (const name of [...STORED_PLANS, ...GENERATOR_TEST_PLANS]) {
      const own = loadPlan(name).generator;
      const at = own <= 7 ? undefined : 7;
      expect(readings(name, at), `${name} at generator ${String(at ?? own)}: ${WHAT_TO_DO}`).toBe(0);
    }
  }, 600_000);

  it("the plans that read pairs at generator 8 do (so the guard is not empty)", () => {
    for (const name of READ_AT_8) expect(readings(name, 8), name).toBeGreaterThan(0);
  }, 300_000);
});
