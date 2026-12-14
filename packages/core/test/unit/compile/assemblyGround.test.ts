/**
 * Generator 8: whether a ground placement of a model-written assembly stands on its floor, judged as the placement's,
 * once (compile/verify/assemblies.ts groundFinding; its words and code in groundWords.ts). Uneven floor: a piece over
 * floor lower than the floor at the placement's cell with air under its own bottom, or one whose own bottom sits in
 * higher floor beyond the shared sunk rule (util/sunk.ts restsOn), each piece counted once; cells with no floor; and a
 * base its lift sinks below the floor. Following each suggestion of the hint clears it. Never per-piece prop findings
 * (Solid.modelWritten). One fault, one finding: a part that floats anyway gets its own floating finding.
 */
import { describe, expect, it } from "vitest";
import type { AssemblyPart, MapPlan, Rotation, StampRef } from "../../../src/contracts/plan";
import { realize, verifyBuild } from "../../../src/compile";
import {
  GROUND_CODE,
  bothWords,
  noFloorHint,
  noFloorWords,
  sunkWords,
  unevenWords,
} from "../../../src/compile/verify/groundWords";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const palettes = bundledPalettes();
const ROTS: readonly Rotation[] = [0, 90, 180, 270];
type Terrain = MapPlan["levels"][number]["terrain"];

/** The fixture with shelter_west turned `rot` and its level's terrain `terrain`; the west placement's findings. */
function findings(rot: Rotation, terrain: Terrain, edit?: (p: MapPlan) => void) {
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
const step = (delta: number): Terrain => [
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
      expect(codes(d)).toEqual([GROUND_CODE]);
      expect(d[0]?.message).toMatch(
        /^shelter_west stands on floor of more than one height: (1 piece over lower floor with 1 tile of air under it|\d+ pieces over lower floor with up to 1 tile of air under them)$/,
      );
      expect(d[0]?.hint).toBe(
        "Level the floor under it, move it onto level floor, give its design a base part that reaches down to the lowest floor, or split it into placements that each stand on one floor height.",
      );
    });

  it("across a step up: the pieces whose own bottom sits in the higher floor, the deepest said", () => {
    for (const rot of ROTS) {
      const d = findings(rot, step(1));
      expect(codes(d), String(rot)).toEqual([GROUND_CODE]);
      expect(d[0]?.message).toMatch(
        /^shelter_west stands on floor of more than one height: (1 piece sunk [\d.]+ tiles? into higher floor|\d+ pieces sunk up to [\d.]+ tiles? into higher floor)$/,
      );
    }
  });

  it("a shallow sink (within the support slack) is no fault", () => {
    expect(findings(0, step(0.05))).toEqual([]);
  });

  it("reaching over cells with no floor: the cells, the first named", () => {
    // (beside its own cell, [5, 6], which keeps its floor)
    const chasm: Terrain = [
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
    ];
    for (const rot of ROTS) {
      const d = findings(rot, chasm);
      expect(codes(d), String(rot)).toEqual([GROUND_CODE]);
      expect(d[0]?.message).toMatch(
        /^shelter_west reaches over (1 cell with no floor under it, at|\d+ cells with no floor under them, the first at) \(\d+,\d+\)$/,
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
      expect(codes(d), String(rot)).toEqual([GROUND_CODE]);
      expect(d[0]?.message).toMatch(
        /^shelter_west reaches over .+ \(\d+,\d+\); elsewhere \d+ pieces? over lower floor with (up to )?1 tile of air under (it|them)$/,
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
    expect(codes(d).sort()).toEqual(["verify_assembly_floating", GROUND_CODE]);
  });
});

// a 3 x 2 pad of cobbles (cells x 4..6, y 6..7 at [5, 6]) and an east column of 2 (x 7), the column's cells lowered 1
const PAD: AssemblyPart = {
  op: "grid",
  id: "pad",
  step: [1, 1],
  counts: [3, 2],
  parts: [{ piece: "cobble", at: [-1, 0, -1] }],
};
const column = (y: number): AssemblyPart => ({
  op: "grid",
  id: "column",
  step: [1, 1],
  counts: [1, 2],
  parts: [{ piece: "cobble", at: [2, y, -1] }],
});
const EAST_DOWN: Terrain = [
  { id: "east", op: "height", shape: { type: "rect", x: 7, y: 6, w: 1, h: 2 }, delta: -1, edge: "clean" },
];

/** The findings of placements of designs built from `parts` (one design per entry), on `terrain`. */
function padFindings(
  designs: Record<string, AssemblyPart[]>,
  stamps: Array<Partial<StampRef> & { id: string; assembly: string; at: [number, number] }>,
  terrain: Terrain,
) {
  const plan = loadPlan("assembly-ground");
  const shelter = plan.assemblies?.[0];
  const lv = plan.levels[0];
  if (!shelter || !lv) throw new Error("the fixture has no design");
  // (no size meant: these designs are not the shelter)
  delete shelter.meant;
  plan.assemblies = Object.entries(designs).map(([id, parts]) => ({ ...shelter, id, name: id, parts }));
  lv.stamps = stamps.map((s) => ({ rot: 0, ...s }));
  lv.terrain = terrain;
  const r = resolvePlan(plan, palettes);
  const set = realize(r, palettes);
  return verifyBuild(r, set, palettes, { plan }).diagnostics.filter((d) => d.code === GROUND_CODE);
}

describe("following the hint clears the finding", () => {
  const at = { id: "p", assembly: "pad", at: [5, 6] as [number, number] };

  it("the column over the lowered cells has air under it: said, those pieces only", () => {
    const d = padFindings({ pad: [PAD, column(0)] }, [at], EAST_DOWN);
    expect(d.map((x) => [x.message, x.count])).toEqual([
      [
        "p stands on floor of more than one height: 2 pieces over lower floor with up to 1 tile of air under them",
        2,
      ],
    ]);
  });

  it("level the floor", () => {
    expect(padFindings({ pad: [PAD, column(0)] }, [at], [])).toEqual([]);
  });

  it("move it onto level floor", () => {
    expect(padFindings({ pad: [PAD, column(0)] }, [{ ...at, at: [11, 6] }], EAST_DOWN)).toEqual([]);
  });

  it("a base part that reaches down to the lowest floor: tiles laid on it, or a post under the column", () => {
    expect(padFindings({ pad: [PAD, column(-1)] }, [at], EAST_DOWN)).toEqual([]);
    const posts: AssemblyPart = {
      op: "grid",
      id: "posts",
      step: [1, 1],
      counts: [1, 2],
      parts: [{ piece: "log", at: [2.5, -1, -0.5] }],
    };
    expect(padFindings({ pad: [PAD, column(0), posts] }, [at], EAST_DOWN)).toEqual([]);
  });

  it("split it into placements that each stand on one floor height", () => {
    const low: AssemblyPart = {
      op: "grid",
      id: "column",
      step: [1, 1],
      counts: [1, 2],
      parts: [{ piece: "cobble", at: [0, 0, -1] }],
    };
    expect(
      padFindings({ pad: [PAD], low: [low] }, [at, { id: "q", assembly: "low", at: [7, 6] }], EAST_DOWN),
    ).toEqual([]);
  });

  it("lifted 1 over a step of -1: only the pieces over the lower floor, with their air", () => {
    const d = padFindings({ pad: [PAD, column(0)] }, [{ ...at, lift: 1 }], EAST_DOWN);
    expect(d.map((x) => x.message)).toEqual([
      "p stands on floor of more than one height: 2 pieces over lower floor with up to 2 tiles of air under them",
    ]);
  });
});

describe("a base sunk below the floor by its lift", () => {
  const at = { id: "p", assembly: "pad", at: [5, 6] as [number, number] };

  it("said once, with the smallest depth, and whether all of it is under the floor", () => {
    expect(padFindings({ pad: [PAD] }, [{ ...at, lift: -0.5 }], []).map((x) => [x.message, x.hint])).toEqual([
      [
        "p stands with its base 0.5 tiles below the floor under it, all of it under the floor: its lift is -0.5",
        "Raise the placement's lift until it stands on the floor; keep a lift below 0 only for a design meant to be part buried.",
      ],
    ]);
    const tall: AssemblyPart = { op: "stack", id: "wall", rise: 0.25, height: 2, parts: [PAD] };
    expect(padFindings({ pad: [tall] }, [{ ...at, lift: -1 }], []).map((x) => x.message)).toEqual([
      "p stands with its base 1 tile below the floor under it: its lift is -1",
    ]);
  });

  it("within the support slack: no fault (props keep their fractions)", () => {
    const crate: AssemblyPart = { id: "crate", piece: "crate", at: [0, 0, 0] };
    expect(padFindings({ pad: [crate] }, [{ ...at, lift: -0.05 }], [])).toEqual([]);
  });

  it("tiles go to the game's grid: a lift of -0.05 seats a pad a quarter tile down, and that is said", () => {
    expect(padFindings({ pad: [PAD] }, [{ ...at, lift: -0.05 }], []).map((x) => x.message)).toEqual([
      "p stands with its base 0.25 tiles below the floor under it, all of it under the floor: its lift is -0.05",
    ]);
  });

  it("raising the lift to the floor clears it", () => {
    expect(padFindings({ pad: [PAD] }, [{ ...at, lift: 0 }], [])).toEqual([]);
  });
});

describe("the ground finding's words, as signed", () => {
  it("under the code the owner approved", () => {
    expect(GROUND_CODE).toBe("verify_assembly_uneven_ground");
  });

  it("one of a thing is singular; a clause with nothing in it is left out", () => {
    expect(unevenWords("p", { lower: 1, air: 0.5, higher: 1, sunk: 0.25 })).toBe(
      "p stands on floor of more than one height: 1 piece over lower floor with 0.5 tiles of air under it, 1 piece sunk 0.25 tiles into higher floor",
    );
    expect(unevenWords("p", { lower: 0, air: 0, higher: 3, sunk: 1 })).toBe(
      "p stands on floor of more than one height: 3 pieces sunk up to 1 tile into higher floor",
    );
    expect(noFloorWords("p", 1, [3, 4])).toBe("p reaches over 1 cell with no floor under it, at (3,4)");
    expect(noFloorHint(1)).toBe("Move it onto floor, or give that cell floor at the height of its base.");
    expect(bothWords("p", 2, [3, 4], { lower: 2, air: 1, higher: 0, sunk: 0 })).toBe(
      "p reaches over 2 cells with no floor under them, the first at (3,4); elsewhere 2 pieces over lower floor with up to 1 tile of air under them",
    );
    expect(sunkWords("p", 0.25, false, -0.25)).toBe(
      "p stands with its base 0.25 tiles below the floor under it: its lift is -0.25",
    );
  });
});
