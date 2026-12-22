/**
 * A height op said to change nothing (no_effect, whose hint is to remove it) really changes nothing: without it every
 * cell of the level has the same state and height. Generator 9 (`heldFloorsCount`): an op over a cave's floor keeps
 * that floor flat and its walls as drawn, so it is not said to change nothing.
 */
import { describe, expect, it } from "vitest";
import type { Area, GeneratorVersion, MapPlan, TerrainOp } from "../../../src/contracts/plan";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve/index";
import { oneLevelPlan } from "../../fixtures/planBuilder";

const cat = loadPalettes();

const FLOOR = { type: "rect", x: 3, y: 3, w: 22, h: 15 } as const;
const HALF = { type: "rect", x: 3, y: 3, w: 11, h: 15 } as const;

const place = (
  generator: GeneratorVersion,
  theme: string,
  kind: Area["kind"],
  op: Partial<Extract<TerrainOp, { op: "height" }>>,
  floorHeight?: number,
): MapPlan =>
  oneLevelPlan({
    generator,
    w: 30,
    h: 22,
    seed: 77,
    theme,
    kind: "dungeon",
    base: { type: "solid" },
    level: {
      areas: [
        { id: "hall", kind, shape: { ...FLOOR }, ...(floorHeight === undefined ? {} : { floorHeight }) },
      ],
      terrain: [{ id: "level", op: "height", shape: { ...FLOOR }, set: 0, ...op }],
    },
  });

const saysNothing = (p: MapPlan): boolean =>
  resolvePlan(p, cat).issues.some((i) => i.code === "no_effect" && i.elementId === "level");

const shape = (p: MapPlan): string =>
  resolvePlan(p, cat)
    .levels.map((l) => `${l.cells.state.join()}/${l.cells.height.join()}`)
    .join("|");

const without = (p: MapPlan): MapPlan => ({ ...p, levels: p.levels.map((l) => ({ ...l, terrain: [] })) });

const cases: Array<[string, Area["kind"], Parameters<typeof place>[3], number?]> = [
  ["cave", "cave", { layer: "over" }],
  ["cave", "cave", { layer: "under" }],
  ["cave", "cave", { layer: "over", shape: { ...HALF } }],
  ["cave", "cave", { layer: "under", set: 0.5 }, 1],
  ["stone_dungeon", "room", { layer: "over" }],
  ["stone_dungeon", "room", { layer: "under" }],
  ["stone_dungeon", "room", { layer: "under", set: 0.5 }, 1],
];

describe("a height op said to change nothing", () => {
  it("changes nothing: the level is the same without it (generator 9)", () => {
    for (const [theme, kind, op, floor] of cases) {
      const p = place(9, theme, kind, op, floor);
      const name = `${theme} ${JSON.stringify(op)}`;
      // (a dug room's op does nothing and says so; a cave's holds its floor)
      expect(saysNothing(p), name).toBe(kind !== "cave");
      expect(shape(p) === shape(without(p)), name).toBe(kind !== "cave");
    }
  });

  it("at 8 the warning on a cave's floor stands, though the floor rises without the op", () => {
    const p = place(8, "cave", "cave", { layer: "over" });
    expect(saysNothing(p)).toBe(true);
    expect(shape(p)).not.toBe(shape(without(p)));
  });
});
