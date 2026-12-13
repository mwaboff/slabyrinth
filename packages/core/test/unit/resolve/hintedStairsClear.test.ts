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
import { EDGE } from "../../../src/contracts/resolved";
import { checkPlayability, resolvePlan } from "../../../src/resolve";
import { sideEdgeIndex } from "../../../src/resolve/levelGrid";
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

  for (const [front, at] of [
    ["W", [12, 7]],
    ["S", [9, 3]],
  ] as Array<[Side, [number, number]]>)
    it(`a half-tile rimmed base with steps as its approach opens its rim before its ${front} door (lowRimGaps)`, () => {
      const plan = rimmedBase(front, 0.5, at, "steps");
      expect(unreachable(plan)).toEqual([]);
      P8.lowRimGaps = false;
      expect(unreachable(plan).map((i) => i.elementId)).toEqual(["tower"]);
    });
});

/**
 * A wall run left open for a flight is still the run there (ResolveGrid.runOverFlight): a gate the plan puts at the
 * head of a flight, in the wall run along a terrace's edge, stands in that run, as in generator 7.
 */
describe("a gate at the head of a flight stands in the wall run the flight crosses", () => {
  /** A 2-tile terrace east of x=10, stairs up to it on row 9, a stone wall run along its edge and a gate in it. */
  function gatedTerrace(generator: 7 | 8): MapPlan {
    return {
      schema: "slabyrinth/plan@1",
      generator,
      id: "gated-terrace",
      title: "Gated terrace",
      kind: "outdoor",
      theme: "outdoor",
      links: [],
      seed: 3,
      levels: [
        {
          id: "g",
          name: "G",
          elevation: 0,
          bounds: { x: 0, y: 0, w: 22, h: 18 },
          base: { type: "ground", material: "grass" },
          areas: [],
          features: [],
          labels: [],
          structures: [],
          walls: [
            {
              id: "terrace_wall",
              op: "add",
              points: [
                [10, 4],
                [10, 16],
              ],
              style: "brick",
              height: 1.5,
            },
          ],
          openings: [{ id: "gate", kind: "door", at: { x: 10, y: 9, side: "W" }, width: 2 }],
          terrain: [
            {
              id: "terrace",
              op: "platform",
              shape: { type: "rect", x: 10, y: 4, w: 8, h: 12 },
              tiers: 1,
              rise: 2,
              edge: "clean",
            },
            { id: "steps", op: "stairs", from: [5, 9], to: [10, 9], width: 2 },
          ],
        },
      ],
    } as unknown as MapPlan;
  }

  /** The resolve issues, the gate's style and its two edges (kind, height). */
  function gate(generator: 7 | 8) {
    const r = resolvePlan(gatedTerrace(generator), pal);
    const L = r.levels[0];
    if (!L) throw new Error("no level");
    const edges = [9, 10].map((y) => {
      const i = sideEdgeIndex(L.bounds, 10, y, "W");
      return [L.vEdges.kind[i], L.vEdges.height[i]];
    });
    return {
      issues: r.issues.map((i) => i.code),
      style: L.openings.find((o) => o.id === "gate")?.wallStyle,
      edges,
    };
  }

  it("no warning, and the gate takes the run's style and height, as generator 7 builds it", () => {
    const g8 = gate(8);
    expect(g8).toEqual({
      issues: [],
      style: "brick",
      edges: [
        [EDGE.OPENING, 1.5],
        [EDGE.OPENING, 1.5],
      ],
    });
    expect(g8).toEqual(gate(7));
  });
});
