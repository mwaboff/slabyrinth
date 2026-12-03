/**
 * The approval gate on plans the real validate path reports for (not hand-made issues): a harbour's keyed deep water
 * is a note ("fine for a harbour"), never a reason to refuse approval, while a room nobody can walk into still is.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { MapPlan } from "../../../src/contracts/plan";
import { planGate } from "../../../src/plan/gate";
import { validatePlan } from "../../../src/plan/validate";
import { BUNDLED_RULES } from "../../fixtures/rules";

/** A small original harbour: a muddy bank, a plank dock reaching out, and the keyed basin of deep water beside it. */
function harbour(): MapPlan {
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "00000000-0000-4000-8000-0000000000c1",
    title: "Little harbour",
    kind: "outdoor",
    seed: 17,
    theme: "outdoor",
    levels: [
      {
        id: "shore",
        name: "Shore",
        elevation: 0,
        outline: "rect",
        bounds: { x: 0, y: 0, w: 30, h: 24 },
        base: { type: "ground", material: "mud" },
        areas: [
          {
            id: "basin",
            key: "1",
            kind: "courtyard",
            name: "Harbour basin",
            shape: { type: "rect", x: 0, y: 10, w: 30, h: 14 },
            floor: "water_deep",
            walls: "none",
            floorHeight: -1.5,
          },
          {
            id: "dock",
            key: "2",
            kind: "courtyard",
            name: "Plank dock",
            shape: { type: "rect", x: 12, y: 6, w: 4, h: 6 },
            floor: "wood_plank",
            walls: "none",
          },
        ],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
      },
    ],
    links: [],
  };
}

describe("approval of a plan with water nobody walks", () => {
  it("a harbour's keyed deep water is noted and does not block approval", () => {
    const issues = validatePlan(harbour(), BUNDLED_RULES).issues;
    const note = issues.find((i) => i.code === "unreachable" && i.elementId === "basin");
    expect(note?.severity).toBe("info");
    const gate = planGate(issues, "approve");
    expect(gate.blocking).toEqual([]);
    expect(gate.checks.info).toContain(note);
  });

  it("two unkeyed rooms cut off from the entrance block approval on an unreachable warning alone", () => {
    const plan = JSON.parse(
      readFileSync(new URL("../../fixtures/plans/two-rooms-door.json", import.meta.url), "utf8"),
    ) as MapPlan;
    plan.generator = 7;
    const level = plan.levels[0];
    if (!level) throw new Error("fixture has a level");
    level.bounds = { x: 0, y: 0, w: 30, h: 8 };
    level.areas = [
      {
        id: "front",
        kind: "room",
        name: "Front Room",
        key: "1",
        shape: { type: "rect", x: 1, y: 1, w: 6, h: 5 },
      },
      { id: "vault", kind: "room", name: "Vault", shape: { type: "rect", x: 14, y: 1, w: 5, h: 5 } },
      { id: "cellar", kind: "room", name: "Cellar", shape: { type: "rect", x: 19, y: 1, w: 5, h: 5 } },
    ];
    level.openings = [{ id: "dv", kind: "door", between: ["vault", "cellar"] }];
    level.features = [];
    const issues = validatePlan(plan, BUNDLED_RULES).issues;
    const blocking = planGate(issues, "approve").blocking;
    expect(blocking.length).toBeGreaterThan(0);
    expect(blocking.every((i) => i.code === "unreachable" && i.severity === "warning")).toBe(true);
  });

  it("a room with no way in still blocks approval", () => {
    const plan = JSON.parse(
      readFileSync(new URL("../../fixtures/plans/two-rooms-door.json", import.meta.url), "utf8"),
    ) as MapPlan;
    plan.generator = 7;
    const level = plan.levels[0];
    if (!level) throw new Error("fixture has a level");
    level.openings = [];
    const gate = planGate(validatePlan(plan, BUNDLED_RULES).issues, "approve");
    expect(gate.blocking.length).toBeGreaterThan(0);
    expect(gate.blocking.map((i) => i.code)).toContain("area_sealed");
  });
});
