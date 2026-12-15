/**
 * The ids of a building's storey levels (design 09: `<plan level>~s<n>` holds storey n of every building on that plan
 * level): `planLevelOf` folds them into their plan level for chunks, estimates and builds, and what is said about a
 * storey level, room or ladder is said in the plan's own words by exact lookup in the ids the build generated
 * (objects/siteIds.ts storeyNames, inStoreyWords), so the objects' readers never take one for an object's level (its
 * diagnostics are never handed to a ship and keep their cell).
 */
import { describe, expect, it } from "vitest";
import type { CompileDiagnostic } from "../../../src/contracts/compiler";
import {
  inStoreyWords,
  planLevelOf,
  storeyLevelId,
  storeyLevelOf,
  type StoreyNames,
} from "../../../src/objects/siteIds";
import { estimateInPlanWords } from "../../../src/resolve/objects";
import { loadPlan } from "../../fixtures";

/** What a build with storey levels generated: street~s1 and street~s2, the inn's rooms and ladder. */
const names: StoreyNames = new Map([
  ["street~s1", { kind: "level", planLevel: "street", storey: 1 }],
  ["street~s2", { kind: "level", planLevel: "street", storey: 2 }],
  ["inn~s1room1", { kind: "room", planLevel: "street", storey: 1, building: "inn" }],
  ["inn~s1ladder", { kind: "ladder", planLevel: "street", storey: 1, building: "inn" }],
]);

describe("storey level ids", () => {
  it("fold into their plan level, and read back", () => {
    expect(storeyLevelId("street", 2)).toBe("street~s2");
    expect(planLevelOf("street~s2")).toBe("street");
    expect(storeyLevelOf("street~s2")).toEqual({ planLevel: "street", storey: 2 });
    expect(storeyLevelOf("street~s1b")).toEqual({ planLevel: "street", storey: 1 });
    expect(storeyLevelOf("street")).toBeNull();
    expect(storeyLevelOf("quay~below")).toBeNull();
  });
});

describe("what a storey level says is said on its plan level, the storey named", () => {
  it("names the building from the element, else from the cell; elements and element lists are the building", () => {
    expect(
      inStoreyWords(
        {
          levelId: "street~s1",
          message: "inn~s1room1 cannot be reached from inn~s1ladder",
          elementId: "inn~s1room1",
          elementIds: ["inn~s1room1", "inn~s1ladder", "inn~wall"],
        },
        names,
      ),
    ).toEqual({
      levelId: "street",
      message:
        "storey 1 of building inn cannot be reached from the ladder to storey 1 of building inn (storey 1 of building inn)",
      elementId: "inn",
      elementIds: ["inn", "inn~wall"],
    });
    expect(
      inStoreyWords({ levelId: "street~s2", message: "m", cell: [3, 4] }, names, (l, c) =>
        l === "street~s2" && c[0] === 3 ? "mill" : undefined,
      ),
    ).toMatchObject({ levelId: "street", message: "m (storey 2 of building mill)", cell: [3, 4] });
    expect(inStoreyWords({ levelId: "street~s1", message: "m" }, names).message).toBe("m (storey 1)");
  });

  it("leaves what plan levels, object sites and any id it did not generate say as it is", () => {
    for (const said of [
      { levelId: "street", message: "m" },
      { levelId: "quay~below", message: "m" },
      { levelId: "street", message: "odd~s1room1~roof and inn~s1room12", elementId: "odd~s2room" },
    ])
      expect(inStoreyWords(said, names)).toBe(said);
    // and nothing at all without a table (no storey level in the build: every generator up to 7)
    const any = { levelId: "street~s1", message: "inn~s1room1", elementId: "inn~s1ladder" };
    expect(inStoreyWords(any, new Map())).toBe(any);
  });

  it("an estimate's diagnostics say it on the plan level, a plan with no objects too", () => {
    const d: CompileDiagnostic = {
      severity: "warning",
      code: "verify_pokes_into_level_above",
      stage: "verify",
      levelId: "g~s1",
      elementId: "inn~s1room1",
      message: "a lamp rises through the floor",
    };
    // a resolved plan holding that storey level and its room (the inn's, as the stage writes it)
    const resolved = {
      levels: [
        {
          id: "g~s1",
          elevation: 3,
          bounds: { x: 0, y: 0, w: 1, h: 1 },
          areas: [{ id: "inn~s1room1", building: "inn" }],
          cells: { area: [1], height: [0] },
        },
      ],
    } as never;
    const plan = loadPlan("single-room", { generator: 8 });
    const est = { perLevel: [], totalAssets: 0, estimatedChunks: 1, diagnostics: [d] };
    expect(estimateInPlanWords(plan, est, resolved).diagnostics).toEqual([
      {
        ...d,
        levelId: "g",
        elementId: "inn",
        message: "a lamp rises through the floor (storey 1 of building inn)",
      },
    ]);
  });
});
