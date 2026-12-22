import { describe, expect, it } from "vitest";
import { slabEstimate, spentText } from "./format";

describe("spentText", () => {
  const used = (inputTokens: number) => ({
    inputTokens,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  });
  const usd = (amount: number) => ({ currency: "USD" as const, amount, estimated: true });

  it("never shows $0.00 for money that was spent", () => {
    expect(spentText(usd(0.001), used(100))).toBe("< $0.01");
    expect(spentText(null, used(100))).toBe("100 tokens · cost not counted");
    expect(spentText(null, used(21_600))).toBe("22k tokens · cost not counted");
    expect(spentText(null, used(0))).toBe("$0.00");
  });
});

describe("slabEstimate", () => {
  it("words the pre-build count as an estimate", () => {
    expect(slabEstimate(0)).toBe("about one slab");
    expect(slabEstimate(1)).toBe("about one slab");
    expect(slabEstimate(3)).toBe("about 3 slab parts");
  });
});
