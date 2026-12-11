/**
 * A plan's own measured facts (palette/planMeasures.ts) answer through the committed tables' lookups (measuredShape,
 * measuredKit, kitOf, and so the kit logic of palette/kits.ts) only while a stage runs with them, and only for what
 * the tables do not hold.
 */
import { describe, expect, it } from "vitest";
import type { AssemblyPiece, KitSnapshot } from "../../../src/contracts/plan";
import { courseFits, kitOf, measuredKit } from "../../../src/palette/kits";
import { measuredShape } from "../../../src/palette/pieceShape";
import { withPlanMeasures } from "../../../src/palette/planMeasures";

const WALL = "aaaaaaaa-0000-4000-8000-000000000001";
const COURSE = "aaaaaaaa-0000-4000-8000-000000000002";
const end = { lo: 0, hi: 2, across: [-0.5, 0.5] as const };
const piece: AssemblyPiece = {
  id: WALL,
  name: "a panel",
  kind: "tile",
  size: { x: 1, y: 2, z: 0.5 },
  originAt: "minCorner",
  boundsCenter: { x: 0.5, y: 1, z: 0.25 },
  visible: { min: { x: -0.5, y: 0, z: -0.25 }, max: { x: 0.5, y: 2, z: 0.25 } },
  ends: { N: end, E: end, S: end, W: end },
  kit: "Some Set 2.00",
  like: ["panel", "grey"],
};
const kit: KitSnapshot = {
  module: { heights: [2], widths: [1] },
  surfaces: { straight: [WALL] },
  joints: { straight: [{ piece: COURSE, on: WALL, turn: 0, offset: [0, 2, 0], gap: 0, sunk: 0.02 }] },
};
const plan = { pieces: { [WALL]: piece }, kits: { "Some Set 2.00": kit } };

describe("a plan's measured facts", () => {
  it("answer through the same lookups while a stage runs with them", () => {
    withPlanMeasures(plan, () => {
      expect(kitOf(WALL)).toBe("Some Set 2.00");
      expect(measuredKit("Some Set 2.00")).toMatchObject({
        family: "Some Set",
        height: 2,
        shapes: ["straight"],
      });
      expect(courseFits(WALL, "straight")?.map((f) => f.piece)).toEqual([COURSE]);
      expect(measuredShape(WALL, { size: piece.size })).toMatchObject({ outline: "other", shape: "panel" });
      // the collider guard holds for plan facts too
      expect(measuredShape(WALL, { size: { x: 2, y: 2, z: 0.5 } })).toBeUndefined();
    });
  });

  it("answer nothing outside it, and never instead of the committed tables", () => {
    expect(kitOf(WALL)).toBeUndefined();
    expect(measuredKit("Some Set 2.00")).toBeUndefined();
    expect(measuredShape(WALL, { size: piece.size })).toBeUndefined();
    const brick = "1072c6a5-c5b0-4dab-bab8-b0ba63474b4b";
    const before = measuredShape(brick, { size: { x: 1, y: 2, z: 0.5 } });
    withPlanMeasures({ pieces: { [brick]: { ...piece, id: brick } } }, () => {
      expect(measuredShape(brick, { size: { x: 1, y: 2, z: 0.5 } })).toBe(before);
    });
  });
});
