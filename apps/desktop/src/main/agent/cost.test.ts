import { describe, expect, it } from "vitest";
import { ZERO_USAGE, addCost, addUsage, costOf, promptTokens, ratesFor } from "./cost";
import { pricingOf, staticDescriptors } from "./provider/anthropic/models";

describe("cost accounting", () => {
  const opus = pricingOf("claude-opus-5-5");
  const haiku = pricingOf("claude-haiku-5-5");

  it("prices every usage component at its own rate", () => {
    const u = {
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
      cacheReadTokens: 1_000_000,
      cacheWriteTokens: 1_000_000,
    };
    expect(costOf(u, opus)?.amount).toBeCloseTo(4 + 20 + 0.2 + 5, 9);
    expect(costOf(u, opus, 1_000_000)?.amount).toBeCloseTo(4 + 20 + 0.2 + 8, 9);
    expect(costOf(u, null)).toBeNull();
  });

  it("uses Haiku's higher tier only above 100K prompt tokens", () => {
    if (!haiku) throw new Error("no haiku pricing");
    expect(ratesFor(haiku, 100_000).input).toBe(0.1);
    expect(ratesFor(haiku, 100_001)).toMatchObject({ input: 0.5, output: 2.5, cacheRead: 0.05 });
    expect(ratesFor(haiku, 100_001).write5m).toBeCloseTo(0.625, 9);
  });

  it("sums usage and cost", () => {
    const a = { inputTokens: 1, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4 };
    expect(addUsage(ZERO_USAGE, a)).toEqual(a);
    expect(promptTokens(a)).toBe(8);
    expect(addCost(null, null)).toBeNull();
    expect(
      addCost(
        { currency: "USD", amount: 0.1, estimated: true },
        { currency: "USD", amount: 0.2, estimated: true },
      )?.amount,
    ).toBeCloseTo(0.3, 9);
  });

  it("lists the picker's models cheapest to dearest", () => {
    const curated = staticDescriptors().filter((m) => m.guidance !== undefined);
    const prices = curated.map((m) => m.pricing?.outputPerMTok ?? 0);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
  });

  it("bundled table matches the decided models and defaults (decisions.md #2)", () => {
    const d = staticDescriptors();
    expect(d.map((m) => [m.modelId, m.effort.supported ? m.effort.default : null, m.status])).toEqual([
      ["claude-haiku-5-5", "medium", "available"],
      ["claude-sonnet-5-6", "medium", "recommended"],
      ["claude-opus-5-6", "medium", "available"],
      ["claude-fable-5-2", "high", "available"],
      ["claude-sonnet-5-5", "high", "available"],
      ["claude-opus-5-5", "medium", "available"],
    ]);
    expect(d.find((m) => m.modelId === "claude-haiku-5-5")?.features.refusalFallback).toBe(false);
  });
});

describe("models still sold that the app doesn't offer", () => {
  it("have the published prices", () => {
    const of = (id: string) => {
      const p = pricingOf(id);
      return p && [p.inputPerMTok, p.outputPerMTok, p.cacheReadPerMTok, p.cacheWrite1hPerMTok];
    };
    expect(of("claude-fable-5-1")).toEqual([10, 50, 0.25, 20]);
    expect(of("claude-fable-5")).toEqual([10, 50, 1, 20]);
    expect(of("claude-opus-4-7")).toEqual([5, 25, 0.5, 10]);
    expect(of("claude-opus-4-6")).toEqual([5, 25, 0.5, 10]);
    expect(of("claude-sonnet-4-6")).toEqual([3, 15, 0.3, 6]);
    expect(of("claude-haiku-4-5-20251001")).toEqual([1, 5, 0.1, 2]);
    expect(of("claude-haiku-4-5")).toEqual([1, 5, 0.1, 2]);
  });
});
