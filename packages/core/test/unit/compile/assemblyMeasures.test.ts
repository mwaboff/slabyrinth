/**
 * Generator 8: verify judges an assembly's pieces that no committed table measured on the plan's own facts
 * (palette/planMeasures.ts, MapPlan.pieces): with the plan, a seeded slit between two courses of a surface is reported
 * and a sound one is not; without the plan such pieces are not judged. And the plan's facts are cleared after a stage,
 * even one that throws.
 */
import { describe, expect, it } from "vitest";
import type { AssemblyPiece, MapPlan } from "../../../src/contracts/plan";
import { realize, verifyBuild } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { measuredShape } from "../../../src/palette/pieceShape";
import { withPlanMeasures } from "../../../src/palette/planMeasures";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";
import { movePlaced } from "./placedSet";

const palettes = bundledPalettes();
const BLOCK = "abcdef01-0000-4000-8000-000000000001";
const end = { lo: 0, hi: 1, across: [-0.5, 0.5] as const };
const block: AssemblyPiece = {
  id: BLOCK,
  name: "a measured block no table holds",
  kind: "prop",
  size: { x: 1, y: 1, z: 1 },
  originAt: "center",
  boundsCenter: { x: 0, y: 0.5, z: 0 },
  visible: { min: { x: -0.5, y: 0, z: -0.5 }, max: { x: 0.5, y: 1, z: 0.5 } },
  ends: { N: end, E: end, S: end, W: end },
  like: ["block", "grey"],
};

/** A plan placing two courses of the block, one on the other, as one surface. */
function plan(): MapPlan {
  const p = loadPlan("assembly-ground");
  p.pieces = { [BLOCK]: block };
  delete p.kits;
  p.assemblies = [
    {
      id: "pillar",
      name: "Pillar",
      pieces: { block: BLOCK },
      parts: [
        { op: "stack", rise: 1, count: 2, role: "surface", parts: [{ piece: "block", at: [0, 0, 0] }] },
      ],
    },
  ];
  (p.levels[0] as MapPlan["levels"][number]).stamps = [
    { id: "pillar_a", assembly: "pillar", at: [6, 6], rot: 0 },
  ];
  return p;
}

const opens = (p: MapPlan, slit: number, withPlan: boolean): number => {
  const r = resolvePlan(p, palettes);
  const set = realize(r, palettes);
  const mine = (set.levels[0]?.placements ?? []).filter((q) => q.source.elementId === "pillar_a");
  const top = mine.reduce((a, b) => (b.y > a.y ? b : a));
  if (slit > 0) movePlaced(set, top, 0, slit, 0);
  return verifyBuild(r, set, palettes, withPlan ? { plan: p } : {}).diagnostics.filter(
    (d) => d.code === "verify_surface_open" && d.elementId === "pillar_a",
  ).length;
};

describe("verify with the plan's own measured pieces", () => {
  it("the piece is in no committed table", () => {
    expect(measuredShape(BLOCK, { size: block.size })).toBeUndefined();
  });

  it("a seeded slit between its courses is reported; a sound joint is not", () => {
    const p = plan();
    expect(opens(p, 0.3, true)).toBe(1);
    expect(opens(p, 0, true)).toBe(0);
  });

  it("without the plan, the piece is not judged (it reads as unmeasured)", () => {
    expect(opens(plan(), 0.3, false)).toBe(0);
  });

  it("the plan's facts are cleared after a stage, and after one that throws", () => {
    const p = plan();
    expect(() =>
      withPlanMeasures(p, () => {
        expect(measuredShape(BLOCK, { size: block.size })).toBeDefined();
        throw new Error("a stage failed");
      }),
    ).toThrow("a stage failed");
    expect(measuredShape(BLOCK, { size: block.size })).toBeUndefined();
  });
});
