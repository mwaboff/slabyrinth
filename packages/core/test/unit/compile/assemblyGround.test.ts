/**
 * Generator 8: the floor under a ground placement of a model-written assembly is the placement's to answer for, never
 * a dozen per-piece findings written for what the app lays: its pieces are the model's (Solid.modelWritten), so the
 * per-prop checks (compile/verify/props.ts) skip them, at any turn.
 */
import { describe, expect, it } from "vitest";
import type { MapPlan, Rotation } from "../../../src/contracts/plan";
import { realize, verifyBuild } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const palettes = bundledPalettes();
const ROTS: readonly Rotation[] = [0, 90, 180, 270];

/** The fixture with shelter_west turned `rot` and its level's terrain `terrain`; the west placement's findings. */
function findings(rot: Rotation, terrain: MapPlan["levels"][number]["terrain"]) {
  const plan = loadPlan("assembly-ground");
  const lv = plan.levels[0];
  const west = lv?.stamps?.find((s) => s.id === "shelter_west");
  if (!lv || !west) throw new Error("the fixture has no shelter_west");
  west.rot = rot;
  lv.terrain = terrain;
  const r = resolvePlan(plan, palettes);
  const set = realize(r, palettes);
  return verifyBuild(r, set, palettes, { plan }).diagnostics.filter((d) => d.elementId === "shelter_west");
}

/** Half the shelter's footprint (the cells west of its middle) raised or lowered by `delta` tiles. */
const step = (delta: number): MapPlan["levels"][number]["terrain"] => [
  { id: "step", op: "height", shape: { type: "rect", x: 2, y: 3, w: 3, h: 6 }, delta, edge: "clean" },
];

describe("an assembly placement's pieces are the model's", () => {
  for (const rot of ROTS)
    it(`across a step, turned ${String(rot)}: no per-piece prop findings`, () => {
      for (const delta of [-1, 1])
        expect(
          findings(rot, step(delta))
            .map((d) => d.code)
            .filter((c) => c.startsWith("verify_prop_")),
          String(delta),
        ).toEqual([]);
    });
});
