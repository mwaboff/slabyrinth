/**
 * Which technique cards a call gets (agent/cards/select.ts): the asked ids, then the best matches for the need, at most
 * 3; an unknown id named; a card sent before named as given, not sent again; the same call always the same answer.
 */
import { describe, expect, it } from "vitest";
import { TECHNIQUE_CARDS } from "../../../src/agent/cards/cards";
import { CARDS_PER_CALL, needWords, pickCards } from "../../../src/agent/cards/select";

const ids = (p: ReturnType<typeof pickCards>): string[] => p.cards.map((c) => c.id);
const none: ReadonlySet<string> = new Set();

describe("pickCards", () => {
  it("returns the asked cards in the order asked", () => {
    const p = pickCards(TECHNIQUE_CARDS, { ids: ["scene.vignette", "shape.round-shell"] }, none);
    expect(ids(p)).toEqual(["scene.vignette", "shape.round-shell"]);
    expect(p.given).toEqual([]);
    expect(p.unknown).toEqual([]);
  });

  it("names an id no card has, and still sends the known ones", () => {
    const p = pickCards(TECHNIQUE_CARDS, { ids: ["shape.round-shell", "shape.no-such-card"] }, none);
    expect(ids(p)).toEqual(["shape.round-shell"]);
    expect(p.unknown).toEqual(["shape.no-such-card"]);
  });

  it("matches a need by tags, title and When, the best first", () => {
    expect(ids(pickCards(TECHNIQUE_CARDS, { need: "a curved face that closes" }, none))).toEqual([
      "join.close-every-seam",
      "shape.round-shell",
      "shape.four-corner-dome",
    ]);
    expect(ids(pickCards(TECHNIQUE_CARDS, { need: "make it look ruined" }, none))[0]).toBe(
      "scene.ruin-in-events",
    );
    expect(ids(pickCards(TECHNIQUE_CARDS, { need: "zzz qqq" }, none))).toEqual([]);
  });

  it(`sends at most ${String(CARDS_PER_CALL)} cards, asked ids first, the need filling the rest`, () => {
    const p = pickCards(TECHNIQUE_CARDS, { ids: ["scene.vignette"], need: "round dome shell" }, none);
    expect(p.cards).toHaveLength(CARDS_PER_CALL);
    expect(ids(p)[0]).toBe("scene.vignette");
    expect(ids(p)).toContain("shape.round-shell");
  });

  it("does not send a card again: it is named as given", () => {
    const first = pickCards(TECHNIQUE_CARDS, { need: "round dome shell" }, none);
    const sent = new Set(ids(first));
    const again = pickCards(TECHNIQUE_CARDS, { need: "round dome shell" }, sent);
    expect(again.cards).toEqual([]);
    expect(again.given).toEqual(ids(first));
    const byId = pickCards(TECHNIQUE_CARDS, { ids: ["shape.round-shell", "scene.vignette"] }, sent);
    expect(ids(byId)).toEqual(["scene.vignette"]);
    expect(byId.given).toEqual(["shape.round-shell"]);
  });

  it("is deterministic", () => {
    const a = pickCards(TECHNIQUE_CARDS, { need: "lights in a long hall" }, none);
    const b = pickCards([...TECHNIQUE_CARDS], { need: "lights in a long hall" }, new Set());
    expect(ids(a)).toEqual(ids(b));
  });

  it("reads plurals and punctuation as the plain word", () => {
    expect(needWords("Seams, bodies & boxes")).toEqual(["seam", "body", "box"]);
  });
});
