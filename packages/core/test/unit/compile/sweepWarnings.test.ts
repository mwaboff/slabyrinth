/**
 * The sweep's allowance for warnings (test/sweep/seeds.ts KNOWN_WARNINGS) is scoped by the generator the builds were
 * made at: an allowance measured at generator 7 never covers a build at generator 8, so a regression at 8 cannot hide
 * behind what 7 was allowed.
 */
import { describe, expect, it } from "vitest";
import { GENERATOR_VERSION } from "../../../src/contracts/plan";
import { KNOWN_WARNINGS, unexpectedWarnings } from "../../sweep/seeds";

describe("KNOWN_WARNINGS are scoped by generator", () => {
  // a warning generator 7 was allowed on this plan, which generator 8's table does not list
  const plan = "three-step-glen-v1";
  const code = "verify_cliff_gap";
  const warned = { [`${plan}@1`]: { codes: [code], first: "a cliff edge with no rock" } };

  it("the case holds: listed at 7, not at 8", () => {
    expect(KNOWN_WARNINGS[7]?.[plan]?.[code]).toBeGreaterThan(0);
    expect(KNOWN_WARNINGS[8]?.[plan]?.[code]).toBeUndefined();
  });

  it("a generator-7 allowance covers a build at 7 only", () => {
    expect(unexpectedWarnings(plan, warned, 30, 7).failed).toEqual([]);
    expect(unexpectedWarnings(plan, warned, 30, 8).failed).toHaveLength(1);
  });

  it("the sweep reads the newest generator's table by default", () => {
    expect(unexpectedWarnings(plan, warned, 30).failed).toEqual(
      unexpectedWarnings(plan, warned, 30, GENERATOR_VERSION).failed,
    );
  });
});
