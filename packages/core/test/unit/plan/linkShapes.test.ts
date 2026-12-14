/**
 * One source for a link's cells and rise (design 09 §2.1): a stage of the build that generates a link (a building's
 * stair between its storeys, U2 on) registers its exact shape for that build (plan/links.ts registerLinkShape), and
 * `linkGeometry` answers with it, so every reader of a link's cells agrees with the stage: the cells kept clear
 * (`linkLandingsOnLevel`), the cells kept out of (`linkCellsOnLevel`), the resolver's link pass. Outside the build that
 * registered it the shape is gone (util/build.ts buildTable).
 */
import { describe, expect, it } from "vitest";
import type { LevelLink, MapPlan, Vec2 } from "../../../src/contracts/plan";
import {
  linkCellsOnLevel,
  linkGeometry,
  linkLandingsOnLevel,
  registerLinkShape,
} from "../../../src/plan/links";
import { asOneBuild } from "../../../src/util/build";

const flight: LevelLink = {
  id: "up",
  kind: "stairs",
  from: { level: "g", at: [2, 5] },
  to: { level: "g~s1" },
  dir: "N",
};
// a 3.5 rise between the building's floors, though the two levels' elevations are 3.0 apart
const shape = {
  rise: 3.5,
  length: 4,
  lowerCells: [
    [2, 5],
    [2, 4],
    [2, 3],
    [2, 2],
  ] as Vec2[],
  upperCells: [
    [2, 5],
    [2, 4],
    [2, 3],
    [2, 2],
  ] as Vec2[],
  arrival: [2, 1] as Vec2,
  arrivalCells: [[2, 1]] as Vec2[],
};
const plan = {
  levels: [
    { id: "g", elevation: 0 },
    { id: "g~s1", elevation: 3 },
  ],
  links: [flight],
} as unknown as Pick<MapPlan, "levels" | "links">;

describe("a generated link's registered shape", () => {
  it("is what every reader of the link's cells gets while the build runs", () => {
    asOneBuild(() => {
      registerLinkShape(flight, shape);
      expect(linkGeometry(flight, 0, 3)).toEqual(shape);
      expect(linkCellsOnLevel(plan, "g")).toEqual(shape.lowerCells);
      expect(linkCellsOnLevel(plan, "g~s1")).toEqual([...shape.upperCells, ...shape.arrivalCells]);
      // the arrival strip and the cell before the first step
      expect(linkLandingsOnLevel(plan, "g~s1")).toEqual([[2, 1]]);
      expect(linkLandingsOnLevel(plan, "g")).toEqual([[2, 6]]);
    });
  });

  it("is gone when the build ends: the elevations' arithmetic again", () => {
    asOneBuild(() => {
      registerLinkShape(flight, shape);
    });
    expect(linkGeometry(flight, 0, 3).length).toBe(3);
    expect(linkGeometry(flight, 0, 3).rise).toBe(3);
  });

  it("is registered only inside a build", () => {
    expect(() => {
      registerLinkShape(flight, shape);
    }).toThrow(/only while a build runs/);
  });

  it("a caller changing what it was given changes no other caller's answer", () => {
    asOneBuild(() => {
      registerLinkShape(flight, shape);
      linkGeometry(flight, 0, 3).lowerCells.pop();
      expect(linkGeometry(flight, 0, 3).lowerCells).toHaveLength(4);
    });
  });
});
