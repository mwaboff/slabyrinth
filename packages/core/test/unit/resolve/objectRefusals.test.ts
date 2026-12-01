/**
 * What the model wrote and an object's ground refused is said (generator 7): a terrain op left alone on an object's
 * ground (wholly or partly), a dress or scatter op whose pieces fell on it, a feature of the plan's own in a hull; each
 * issue names the op or feature, the object and how much, with a fix in plan terms, and never the false "no open floor"
 * reason. What the generator made by itself (rock bands, a room's things, cover) is left out silently.
 */
import { describe, expect, it } from "vitest";
import type { MapPlan, TerrainOp } from "../../../src/contracts/plan";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const cat = loadPalettes();

/** The gull wharf (the ship "kestrel" at 21,13, 26 long, bow east) with the plan's own ops and features added. */
function wharf(terrain: TerrainOp[], features: MapPlan["levels"][number]["features"] = []): MapPlan {
  const p = loadPlan("gull-wharf-natural-v1");
  const lv = p.levels[0] as MapPlan["levels"][number];
  lv.terrain = terrain;
  lv.features = [...lv.features, ...features];
  return p;
}

const about = (p: MapPlan, id: string): string[] =>
  resolvePlan(p, cat)
    .issues.filter((i) => i.elementId === id)
    .map((i) => `${i.severity} ${i.code}: ${i.message} | ${i.hint ?? ""}`);

describe("what the model wrote and an object refused is said, with the object and how much", () => {
  it("a paint wholly on the ship: every cell named as the ship's, not 'no open floor'", () => {
    const said = about(
      wharf([
        {
          id: "ford",
          op: "paint",
          layer: "over",
          material: "water_shallow",
          shape: { type: "rect", x: 16, y: 13, w: 8, h: 4 },
        },
      ]),
      "ford",
    );
    expect(said).toEqual([
      expect.stringMatching(
        /^warning no_effect: terrain op "ford" \(paint\): 32 of the 32 cells .*object "kestrel".*left alone, so it changed nothing \| .*"kestrel"/,
      ),
    ]);
    expect(said.join()).not.toMatch(/open floor|rock or void|add an area/);
  });

  it("a paint partly on the ship: the part refused is counted, the rest painted", () => {
    const said = about(
      wharf([
        {
          id: "shoal",
          op: "paint",
          layer: "over",
          material: "water_shallow",
          shape: { type: "rect", x: 2, y: 13, w: 12, h: 4 },
        },
      ]),
      "shoal",
    );
    expect(said).toEqual([
      expect.stringMatching(
        /^warning no_effect: terrain op "shoal" \(paint\): \d+ of the 48 cells .*object "kestrel".*left alone \|/,
      ),
    ]);
    expect(said.join()).not.toMatch(/changed nothing/);
  });

  it("a scatter aimed over the ship: its pieces on it are counted and left out", () => {
    const said = about(
      wharf([
        {
          id: "weed",
          op: "scatter",
          feature: "reeds",
          density: 0.9,
          avoid: [],
          shape: { type: "rect", x: 10, y: 9, w: 24, h: 10 },
        },
      ]),
      "weed",
    );
    expect(said).toEqual([
      expect.stringMatching(
        /^warning no_effect: scatter "weed": \d+ of its \d+ pieces fell on object "kestrel".*left out.* \| .*exclude/,
      ),
    ]);
  });

  it("a feature of the plan's own on the deck: named with the ship", () => {
    const said = about(wharf([], [{ id: "deck_crate", type: "crate", at: [20, 13] }]), "deck_crate");
    expect(said).toEqual([
      expect.stringMatching(/^warning feature_blocked: feature "deck_crate" stands inside object "kestrel"/),
    ]);
  });

  it("what the generator made by itself is left out silently", () => {
    const r = resolvePlan(wharf([]), cat);
    expect(r.issues.filter((i) => /fell on object|were left out|left alone/.test(i.message))).toEqual([]);
  });
});
