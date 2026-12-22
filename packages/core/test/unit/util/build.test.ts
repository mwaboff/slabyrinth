/** What core keeps from one build to the next (util/build.ts contentCache): by content, and no more than it was told. */
import { describe, expect, it } from "vitest";
import { contentCache } from "../../../src/util/build";

describe("contentCache", () => {
  it("makes a value once for its content and drops the one used longest ago", () => {
    const made: string[] = [];
    const cache = contentCache<{ of: string }>(2);
    const ask = (key: string): string => cache(key, () => (made.push(key), { of: key })).of;
    expect(["a", "b", "a", "c", "a", "b"].map(ask)).toEqual(["a", "b", "a", "c", "a", "b"]);
    // (c took the place of b, which a had been used after)
    expect(made).toEqual(["a", "b", "c", "b"]);
  });

  it("keeps nothing of a make that throws", () => {
    const cache = contentCache<{ n: number }>(2);
    expect(() =>
      cache("a", () => {
        throw new Error("no");
      }),
    ).toThrow("no");
    expect(cache("a", () => ({ n: 1 })).n).toBe(1);
  });
});
