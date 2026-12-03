import { describe, expect, it } from "vitest";
import type { Severity } from "../../../src/contracts/plan";
import { severityRank, worseSeverity } from "../../../src/util/severity";

describe("severity helpers", () => {
  it("ranks error above warning above info", () => {
    expect(severityRank("error")).toBeGreaterThan(severityRank("warning"));
    expect(severityRank("warning")).toBeGreaterThan(severityRank("info"));
  });

  it("worseSeverity takes the worst whatever the order", () => {
    const all: Severity[] = ["error", "warning", "info"];
    for (const a of all)
      for (const b of all) {
        const worst = severityRank(a) >= severityRank(b) ? a : b;
        expect(worseSeverity(a, b)).toBe(worst);
      }
    expect(worseSeverity("warning", "info")).toBe("warning");
    expect(worseSeverity("info", "warning")).toBe("warning");
    expect(worseSeverity("info", "error")).toBe("error");
  });
});
