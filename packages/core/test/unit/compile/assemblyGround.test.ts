/**
 * Generator 8: the floor under a ground placement of a model-written assembly, judged as the placement's, once
 * (compile/verify/assemblies.ts groundFinding, `verify_assembly_uneven_ground`; its words in groundWords.ts): a
 * placement across a step down or up, or reaching over cells with no floor, gets one finding naming the placement and
 * what to do, at any turn, and never a dozen per-piece ones written for what the app lays (its pieces are the model's:
 * Solid.modelWritten). A shallow sink is no fault (util/sunk.ts restsOn). One fault, one finding: a body held on the
 * high side gets only the ground finding; a part of the design that floats anyway gets its own floating finding.
 */
import { describe, expect, it } from "vitest";
import type { MapPlan, Rotation } from "../../../src/contracts/plan";
import { realize, verifyBuild } from "../../../src/compile";
import { bothWords, noFloorHint, noFloorWords, unevenWords } from "../../../src/compile/verify/groundWords";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const palettes = bundledPalettes();
const ROTS: readonly Rotation[] = [0, 90, 180, 270];

/** The fixture with shelter_west turned `rot` and its level's terrain `terrain`; the west placement's findings. */
function findings(rot: Rotation, terrain: MapPlan["levels"][number]["terrain"], edit?: (p: MapPlan) => void) {
  const plan = loadPlan("assembly-ground");
  const lv = plan.levels[0];
  const west = lv?.stamps?.find((s) => s.id === "shelter_west");
  if (!lv || !west) throw new Error("the fixture has no shelter_west");
  west.rot = rot;
  lv.terrain = terrain;
  edit?.(plan);
  const r = resolvePlan(plan, palettes);
  const set = realize(r, palettes);
  return verifyBuild(r, set, palettes, { plan }).diagnostics.filter((d) => d.elementId === "shelter_west");
}

/** Half the shelter's footprint (the cells west of its middle) raised or lowered by `delta` tiles. */
const step = (delta: number): MapPlan["levels"][number]["terrain"] => [
  { id: "step", op: "height", shape: { type: "rect", x: 2, y: 3, w: 3, h: 6 }, delta, edge: "clean" },
];

const codes = (d: ReturnType<typeof findings>): string[] => d.map((x) => x.code);

describe("an assembly placement over floor of more than one height", () => {
  it("on level floor: nothing", () => {
    for (const rot of ROTS) expect(findings(rot, []), String(rot)).toEqual([]);
  });

  for (const rot of ROTS)
    it(`across a step down, turned ${String(rot)}: one finding for the placement, none for its pieces`, () => {
      const d = findings(rot, step(-1));
      expect(codes(d)).toEqual(["verify_assembly_uneven_ground"]);
      expect(d[0]?.message).toMatch(
        /^shelter_west stands on floor of more than one height: the floor under its base is up to 1 tile below it \(\d+ pieces? over lower floor\)$/,
      );
      expect(d[0]?.hint).toBe(
        "Level the floor under it, move it onto level floor, give its design a base part that reaches down to the lowest floor, or split it into placements that each stand on one floor height.",
      );
    });

  it("across a step up: the pieces sunk into the higher floor, measured above its base", () => {
    for (const rot of ROTS) {
      const d = findings(rot, step(1));
      expect(codes(d), String(rot)).toEqual(["verify_assembly_uneven_ground"]);
      expect(d[0]?.message).toMatch(
        /^shelter_west stands on floor of more than one height: the floor under its base is up to 1 tile above it \(\d+ pieces? sunk into higher floor\)$/,
      );
    }
  });

  it("a shallow sink (within the support slack) is no fault", () => {
    expect(findings(0, step(0.05))).toEqual([]);
  });

  it("reaching over cells with no floor: the cells, the first named", () => {
    const chasm: MapPlan["levels"][number]["terrain"] = [
      {
        id: "rift",
        op: "chasm",
        points: [
          [5, 2],
          [5, 10],
        ],
        width: 1,
        meander: 0,
        floor: "none",
      },
    ];
    for (const rot of ROTS) {
      const d = findings(rot, chasm);
      expect(codes(d), String(rot)).toEqual(["verify_assembly_uneven_ground"]);
      expect(d[0]?.message).toMatch(
        /^shelter_west reaches over (1 cell with no floor under it, at|\d+ cells with no floor under them, the first at) \(\d+,\d+\)/,
      );
    }
  });

  it("over a hole and across a step: one finding saying both", () => {
    for (const rot of ROTS) {
      const d = findings(rot, [
        ...step(-1),
        {
          id: "rift",
          op: "chasm",
          points: [
            [6, 2],
            [6, 10],
          ],
          width: 1,
          meander: 0,
          floor: "none",
        },
      ]);
      expect(codes(d), String(rot)).toEqual(["verify_assembly_uneven_ground"]);
      expect(d[0]?.message).toMatch(
        /^shelter_west reaches over .+ \(\d+,\d+\); elsewhere the floor under its base is up to 1 tile below it \(\d+ pieces? over lower floor\)$/,
      );
      expect(d[0]?.hint).toBe(
        "Move it onto level floor, or give those cells floor and level the floor under it.",
      );
    }
  });

  it("a part of the design that floats anyway, on a step: two faults, two findings", () => {
    const d = findings(0, step(-1), (plan) => {
      const crate = plan.assemblies?.[0]?.parts.find((p) => "id" in p && p.id === "crate");
      if (crate && !("op" in crate)) crate.at = [-1.1, 0.75, 0.5];
    });
    expect(codes(d).sort()).toEqual(["verify_assembly_floating", "verify_assembly_uneven_ground"]);
  });
});

describe("the ground finding's words, as signed", () => {
  it("one of a thing is singular; a clause with nothing in it is left out", () => {
    expect(unevenWords("p", { below: 0.5, above: 0.25, lower: 1, higher: 1 })).toBe(
      "p stands on floor of more than one height: the floor under its base is up to 0.5 tiles below it and up to 0.25 tiles above it (1 piece over lower floor, 1 piece sunk into higher floor)",
    );
    expect(unevenWords("p", { below: 0, above: 1, lower: 0, higher: 3 })).toBe(
      "p stands on floor of more than one height: the floor under its base is up to 1 tile above it (3 pieces sunk into higher floor)",
    );
    expect(noFloorWords("p", 1, [3, 4])).toBe("p reaches over 1 cell with no floor under it, at (3,4)");
    expect(noFloorHint(1)).toBe("Move it onto floor, or give that cell floor at the height of its base.");
    expect(bothWords("p", 2, [3, 4], { below: 1, above: 0, lower: 1, higher: 0 })).toBe(
      "p reaches over 2 cells with no floor under them, the first at (3,4); elsewhere the floor under its base is up to 1 tile below it (1 piece over lower floor)",
    );
  });
});
