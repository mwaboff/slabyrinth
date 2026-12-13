/**
 * The unreachable warning's hinted stairs op, followed exactly, clears it (generator 8, switches flightsStayOpen and
 * lowRimGaps; found in a seat trial): a gatehouse on a keep's half-tile plinth over a moat was warned unreachable with
 * "add a stairs op from [18,13] to [18,11] (width 2 or 3) across that rise"; the model wrote exactly that and the same
 * warning came back. The stairs were built (a stair edge, the steps flag on its foot), then the plinth's rim, a wall run
 * laid after the stairs, walled the flight over. And the rim had sealed the door in the first place: a plinth no higher
 * than a step gets no flight, and so its rim got no gap.
 *
 * The fixtures here are original: a tower on a rimmed base with no way up (approach "none"), at three rises and facings,
 * reached by a lane from the west board edge; and a hall on a half-tile rimmed base with steps as its approach.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { MapPlan, Side } from "../../../src/contracts/plan";
import { bundledPalettes } from "../../../src/palette";
import { GENERATOR_PROFILES, type GeneratorProfile } from "../../../src/plan/generator";
import { checkPlayability, resolvePlan } from "../../../src/resolve";
import { hintedStairs, hintsLeftStanding } from "../../sweep/hintsClear";

const pal = bundledPalettes();
const P8 = GENERATOR_PROFILES[8] as { -readonly [K in keyof GeneratorProfile]: GeneratorProfile[K] };
const saved = { ...P8 };
afterEach(() => Object.assign(P8, saved));

/** A grass board with a lane in from the west edge and one keep-style building on a stone-rimmed base. */
function rimmedBase(front: Side, height: number, at: [number, number], approach: "steps" | "none"): MapPlan {
  return {
    schema: "slabyrinth/plan@1",
    generator: 8,
    id: "rimmed-base",
    title: "Rimmed base",
    kind: "outdoor",
    theme: "outdoor",
    links: [],
    seed: 11,
    levels: [
      {
        id: "g",
        name: "Green",
        elevation: 0,
        bounds: { x: 0, y: 0, w: 24, h: 18 },
        base: { type: "ground", material: "grass" },
        areas: [],
        openings: [],
        walls: [],
        features: [],
        labels: [],
        terrain: [
          {
            id: "lane",
            op: "path",
            connect: [
              [0, 9],
              [6, 9],
            ],
            width: 2,
            material: "cobble",
          },
        ],
        structures: [
          {
            id: "tower",
            kind: "building",
            name: "Tower",
            style: "keep",
            x: at[0],
            y: at[1],
            w: 5,
            h: 5,
            storeys: 1,
            front,
            use: "civic",
            plinth: { height, margin: 2, rim: "stone", approach },
          },
        ],
      },
    ],
  } as unknown as MapPlan;
}

const unreachable = (plan: MapPlan) =>
  checkPlayability(plan, resolvePlan(plan, pal)).filter((i) => i.code === "unreachable");

const CASES: Array<{ front: Side; height: number; at: [number, number] }> = [
  { front: "W", height: 1, at: [12, 7] },
  { front: "N", height: 1.5, at: [10, 8] },
  { front: "E", height: 2, at: [8, 6] },
];

describe("an unreachable warning's hinted stairs op clears it", () => {
  for (const c of CASES)
    it(`a ${String(c.height)}-tile rimmed base, its door ${c.front}: the stairs as hinted reach it (flightsStayOpen)`, () => {
      const plan = rimmedBase(c.front, c.height, c.at, "none");
      const warned = unreachable(plan);
      // no way up: the base is cut off, and the hint names a stairs op across its rise
      expect(warned.map((i) => i.elementId)).toEqual(["tower"]);
      const followed = hintedStairs(plan, warned);
      expect(followed.map((f) => f.width)).toEqual([2, 3]);
      for (const f of followed) expect(unreachable(f.plan), `width ${String(f.width)}`).toEqual([]);
      expect(hintsLeftStanding(plan, warned)).toEqual([]);
    });

  it("without the switch the base's rim walls the hinted stairs over and the same warning comes back", () => {
    P8.flightsStayOpen = false;
    const c = CASES[1] as (typeof CASES)[number];
    const plan = rimmedBase(c.front, c.height, c.at, "none");
    const warned = unreachable(plan);
    for (const f of hintedStairs(plan, warned))
      expect(unreachable(f.plan).map((i) => [i.message, i.hint])).toEqual(
        warned.map((i) => [i.message, i.hint]),
      );
    expect(hintsLeftStanding(plan, warned)).toHaveLength(2);
  });

  it("a half-tile rimmed base with steps as its approach opens its rim before the door (lowRimGaps)", () => {
    const plan = rimmedBase("W", 0.5, [12, 7], "steps");
    expect(unreachable(plan)).toEqual([]);
    P8.lowRimGaps = false;
    expect(unreachable(plan).map((i) => i.elementId)).toEqual(["tower"]);
  });
});
