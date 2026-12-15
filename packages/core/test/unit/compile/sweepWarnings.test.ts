/**
 * The sweep's allowance for warnings (test/sweep/seeds.ts KNOWN_WARNINGS) is scoped by the generator the builds were
 * made at: an allowance measured at one generator never covers a build at another, so a regression at a new generator
 * cannot hide behind what an older one was allowed.
 */
import { describe, expect, it } from "vitest";
import { GENERATOR_VERSION } from "../../../src/contracts/plan";
import { KNOWN_WARNINGS, unexpectedWarnings } from "../../sweep/seeds";

describe("KNOWN_WARNINGS are scoped by generator", () => {
  // a warning generator 8 is allowed on this plan
  const plan = "dressed-cave";
  const code = "verify_prop_no_floor";
  const warned = { [`${plan}@1`]: { codes: [code], first: "a dress piece with no floor under it" } };

  it("the case holds: listed at 8, no table at 7", () => {
    expect(KNOWN_WARNINGS[8]?.[plan]?.[code]).toBeGreaterThan(0);
    expect(KNOWN_WARNINGS[7]).toBeUndefined();
  });

  it("an allowance covers a build at its own generator only", () => {
    expect(unexpectedWarnings(plan, warned, 30, 8).failed).toEqual([]);
    expect(unexpectedWarnings(plan, warned, 30, 7).failed).toHaveLength(1);
  });

  it("the sweep reads the newest generator's table by default", () => {
    expect(unexpectedWarnings(plan, warned, 30).failed).toEqual(
      unexpectedWarnings(plan, warned, 30, GENERATOR_VERSION).failed,
    );
  });
});
