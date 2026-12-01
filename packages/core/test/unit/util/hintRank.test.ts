/**
 * The one ranking of a stock piece for free words (review of PR 11, item 6), shared by custom features and a composed
 * object's parts by hint: a whole thing over a part or a pile of one, a thing a person stands beside on a deck, the
 * size asked, the plainest name; a hint word must begin a word of the name.
 */
import { describe, expect, it } from "vitest";
import { hintRank } from "../../../src/util/hintRank";

const S = { x: 1, y: 1, z: 1 };
const best = (hint: string, names: Array<[string, typeof S]>, place = {}): string | undefined =>
  names
    .map(([n, s]) => ({ n, r: hintRank(hint, n, s, place) }))
    .filter((e) => e.r !== null)
    .sort((a, b) => (a.r ?? 0) - (b.r ?? 0))[0]?.n;

describe("ranking stock pieces for free words", () => {
  it("a whole thing over a part, a pile or a row of it", () => {
    expect(
      best("cannon", [
        ["cannon pile", S],
        ["cannon line up", S],
        ["ship cannon static", S],
      ]),
    ).toBe("ship cannon static");
    expect(
      best("anchor", [
        ["anchor wheel", S],
        ["anchor_ship_01", S],
      ]),
    ).toBe("anchor_ship_01");
  });
  it("a hint word begins a word of the name", () => {
    expect(hintRank("tent", "Harbor Extention 01", S)).toBeNull();
    expect(hintRank("tent", "Tent Roof A 01", S)).not.toBeNull();
  });
  it("on a deck, a thing a person stands beside over street furniture", () => {
    expect(
      best(
        "lantern",
        [
          ["Street Lantern", { x: 0.7, y: 1.7, z: 0.6 }],
          ["Lantern -Small", { x: 0.2, y: 0.4, z: 0.2 }],
        ],
        {
          onDeck: true,
        },
      ),
    ).toBe("Lantern -Small");
  });
  it("the size asked", () => {
    const small = { x: 0.5, y: 0.5, z: 0.5 };
    const big = { x: 2, y: 2, z: 2 };
    expect(
      best(
        "crate",
        [
          ["Crate A", small],
          ["Crate B", big],
        ],
        { size: { x: 2, z: 2, y: 2 } },
      ),
    ).toBe("Crate B");
    expect(
      best(
        "crate",
        [
          ["Crate A", small],
          ["Crate B", big],
        ],
        { size: { x: 0.5, z: 0.5 } },
      ),
    ).toBe("Crate A");
  });
});
