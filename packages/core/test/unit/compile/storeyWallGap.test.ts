/**
 * Two houses of different storey heights wall to wall (generator 8, `storeyLevels`): the edge between them on the plan
 * level is closed by the taller house's storey-1 wall, which is laid on its storey level, and the shorter one's; the
 * build's wall check counts a building's pieces on every level of its plan level (compile/verify/walls.ts), so it
 * reports no gap there. An L-shaped house with a shed in its angle is another case: upstairs, the edge between them is
 * hosted on the shed's side by the storey level's claims while the house laid its wall on its own side; a wall on either
 * side closes an upper storey's edge between two buildings.
 */
import { describe, expect, it } from "vitest";
import { compileResolved } from "../../../src/compile";
import type { MapPlan } from "../../../src/contracts/plan";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { townPlan } from "../../fixtures/planBuilder";

const palettes = loadPalettes();

const gaps = (plan: MapPlan): string[] =>
  compileResolved(resolvePlan(plan, palettes), palettes, undefined, { plan })
    .diagnostics.filter((d) => d.code === "verify_wall_gap")
    .map((d) => `${d.levelId ?? ""}: ${d.message}`);

describe("a wall between buildings of different storey heights is closed", () => {
  it("two houses wall to wall, 2.5 and 3.5 tiles a storey", () => {
    const plan = townPlan({
      generator: 8,
      id: "unequal-pair",
      seed: 21,
      theme: "wood_town",
      w: 22,
      h: 14,
      structures: [
        {
          id: "baker",
          style: "cottage",
          seed: 3,
          volumes: [{ id: "main", x: 3, y: 3, w: 6, h: 7, storeys: 2 }],
        },
        {
          id: "draper",
          style: "cottage",
          seed: 4,
          volumes: [{ id: "main", x: 9, y: 3, w: 7, h: 7, storeys: 3, storeyHeight: 3.5 }],
        },
      ],
    });
    expect(gaps(plan)).toEqual([]);
  });

  it("an L-shaped house with a lean-to, and a two-storey shed in its angle", () => {
    const plan = townPlan({
      generator: 8,
      id: "ell-and-shed",
      seed: 22,
      theme: "wood_town",
      w: 22,
      h: 20,
      structures: [
        {
          id: "ell",
          style: "cottage",
          seed: 5,
          wings: [
            { x: 3, y: 3, w: 11, h: 5 },
            { x: 3, y: 8, w: 5, h: 7 },
          ],
          storeys: 2,
          attachments: [{ type: "lean_to", side: "E", width: 3, depth: 2, position: 0.7 }],
        },
        {
          id: "shed",
          style: "cottage",
          seed: 6,
          volumes: [{ id: "main", x: 8, y: 8, w: 5, h: 5, storeys: 2 }],
        },
      ],
    });
    expect(gaps(plan)).toEqual([]);
  });
});
