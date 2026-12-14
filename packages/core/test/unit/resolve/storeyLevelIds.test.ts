/**
 * The ids of a building's storey levels (design 09: `<plan level>~s<n>` holds storey n of every building on that plan
 * level) and how what they say is folded (objects/siteIds.ts): `planLevelOf` folds them into their plan level for
 * chunks, estimates and builds; `isSiteLevel` is narrower, so a storey level is never taken for a composed object's
 * level (its diagnostics are never handed to a ship and keep their cell); an issue or diagnostic raised on one is said on
 * its plan level with the storey named. No storey level is built yet (U2), so the stage is stood in for by a plan level
 * written with a storey level's id.
 */
import { describe, expect, it } from "vitest";
import type { CompileDiagnostic } from "../../../src/contracts/compiler";
import type { Level, MapPlan } from "../../../src/contracts/plan";
import {
  inStoreyWords,
  isSiteLevel,
  planLevelOf,
  storeyLevelId,
  storeyLevelOf,
} from "../../../src/objects/siteIds";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { diagnosticsInPlanWords, estimateInPlanWords } from "../../../src/resolve/objects";
import { loadPlan } from "../../fixtures";

describe("storey level ids", () => {
  it("fold into their plan level, and read back", () => {
    expect(storeyLevelId("street", 2)).toBe("street~s2");
    expect(planLevelOf("street~s2")).toBe("street");
    expect(storeyLevelOf("street~s2")).toEqual({ planLevel: "street", storey: 2 });
    expect(storeyLevelOf("street~s1b")).toEqual({ planLevel: "street", storey: 1 });
    expect(storeyLevelOf("street")).toBeNull();
    expect(storeyLevelOf("quay~below")).toBeNull();
  });

  it("are no object site's level", () => {
    for (const id of ["quay~below", "quay~upper", "quay~above2", "quay~bed", "quay~bed12"])
      expect(isSiteLevel(id), id).toBe(true);
    for (const id of ["street", "street~s1", "street~s3b"]) expect(isSiteLevel(id), id).toBe(false);
  });
});

describe("what a storey level says is said on its plan level, the storey named", () => {
  it("names the building from the element, else from the cell", () => {
    expect(
      inStoreyWords({ levelId: "street~s1", message: "a door leads nowhere", elementId: "inn~s1inner2" }),
    ).toEqual({
      levelId: "street",
      message: "a door leads nowhere (storey 1 of building inn)",
      elementId: "inn~s1inner2",
    });
    expect(
      inStoreyWords({ levelId: "street~s2", message: "m", cell: [3, 4] }, (l, c) =>
        l === "street~s2" && c[0] === 3 ? "mill" : undefined,
      ),
    ).toMatchObject({ levelId: "street", message: "m (storey 2 of building mill)", cell: [3, 4] });
    expect(inStoreyWords({ levelId: "street~s1", message: "m" }).message).toBe("m (storey 1)");
  });

  it("leaves what plan levels and object sites say as it is", () => {
    const plain = { levelId: "street", message: "m" };
    expect(inStoreyWords(plain)).toBe(plain);
    const site = { levelId: "quay~below", message: "m" };
    expect(inStoreyWords(site)).toBe(site);
  });

  it("a build diagnostic on a storey level beside a ship is never handed to the ship and keeps its cell", () => {
    const plan = loadPlan("reed-ferry-crossing-v1", { generator: 8 });
    const d: CompileDiagnostic = {
      severity: "warning",
      code: "verify_pokes_into_level_above",
      stage: "verify",
      levelId: `${plan.levels[0]?.id ?? ""}~s1`,
      cell: [30, 15],
      message: "2 pieces rise through the floor",
    };
    const [out] = diagnosticsInPlanWords(plan, [d]);
    expect(out?.elementId).toBeUndefined();
    expect(out?.levelId).toBe(plan.levels[0]?.id);
    expect(out?.cell).toEqual([30, 15]);
    expect(out?.message).toBe("2 pieces rise through the floor (storey 1)");
  });
});

describe("resolving a plan with a storey level", () => {
  const level = (id: string, elevation: number, room: string, w: number): Level => ({
    id,
    name: id,
    elevation,
    bounds: { x: 0, y: 0, w: 8, h: 8 },
    base: { type: "void" },
    areas: [{ id: room, kind: "room", name: room, shape: { type: "rect", x: 1, y: 1, w, h: 4 } }],
    openings: [],
    walls: [],
    features: [],
    terrain: [],
    labels: [],
  });
  // the storey level's room runs past its bounds: a warning raised on the storey level
  const plan: MapPlan = {
    schema: "slabyrinth/plan@1",
    generator: 8,
    id: "storey-level",
    title: "Storey level",
    kind: "dungeon",
    seed: 1,
    theme: "stone_dungeon",
    entryLevel: "g",
    levels: [level("g", 0, "taproom", 6), level("g~s1", 3.5, "inn~s1room1", 9)],
    links: [],
  };

  it("says its issues on the plan level, the storey and building named", () => {
    const issue = resolvePlan(plan, bundledPalettes()).issues.find((i) => i.code === "bounds_exceeded");
    expect(issue?.levelId).toBe("g");
    expect(issue?.message).toMatch(/\(storey 1 of building inn\)$/);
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
    const est = { perLevel: [], totalAssets: 0, estimatedChunks: 1, diagnostics: [d] };
    expect(estimateInPlanWords(plan, est).diagnostics).toEqual([
      { ...d, levelId: "g", message: "a lamp rises through the floor (storey 1 of building inn)" },
    ]);
    const plain = { ...est, diagnostics: [{ ...d, levelId: "g" }] };
    expect(estimateInPlanWords(plan, plain)).toBe(plain);
  });

  it("is built with its plan level when that level alone is asked for", () => {
    expect(resolvePlan(plan, bundledPalettes(), { levels: ["g"] }).levels.map((l) => l.id)).toEqual([
      "g",
      "g~s1",
    ]);
  });
});
