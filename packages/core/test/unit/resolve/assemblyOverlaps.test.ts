/**
 * Generator 8: a solid assembly placement keeps off what it may not stand over (`assembly_overlaps`: a road's
 * carriageway, a stair, a wall, a composed object's ground, another solid placement), and the walk goes round it,
 * still reaching everything it reached without it.
 */
import { describe, expect, it } from "vitest";
import type { MapPlan, StampRef } from "../../../src/contracts/plan";
import { bundledPalettes } from "../../../src/palette";
import { validatePlan } from "../../../src/plan";
import { planRules, resolvePlan, walkReachability } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const palettes = bundledPalettes();

/** `base` at generator 8 with the fixture's shelter design and `stamps` on its level `levelId`. */
function withShelter(base: MapPlan, levelId: string, stamps: StampRef[]): MapPlan {
  const design = loadPlan("assembly-ground");
  const plan: MapPlan = {
    ...base,
    generator: 8,
    ...(design.assemblies ? { assemblies: design.assemblies } : {}),
    ...(design.pieces ? { pieces: design.pieces } : {}),
    ...(design.kits ? { kits: design.kits } : {}),
  };
  const level = plan.levels.find((l) => l.id === levelId);
  if (!level) throw new Error("fixture");
  level.stamps = stamps;
  return plan;
}

const overlaps = (plan: MapPlan): string[] =>
  validatePlan(plan, planRules(palettes))
    .issues.filter((i) => i.code === "assembly_overlaps")
    .map((i) => i.message);

/** What the resolve stage itself reports (for a stored plan whose other checks have their own findings). */
const resolvedOverlaps = (plan: MapPlan): string[] =>
  resolvePlan(plan, palettes)
    .issues.filter((i) => i.code === "assembly_overlaps")
    .map((i) => i.message);

const shelter = (at: [number, number], id = "probe_shelter"): StampRef => ({
  id,
  assembly: "shelter",
  at,
  rot: 0,
});

describe("assembly_overlaps", () => {
  it("over a road's carriageway", () => {
    const base = loadPlan("assembly-ground");
    const yard = base.levels[0] as MapPlan["levels"][number];
    yard.terrain = [
      {
        id: "lane",
        op: "path",
        points: [
          [0, 6],
          [17, 6],
        ],
        width: 3,
        material: "cobble",
        style: "straight",
        sidewalk: { width: 1, material: "flagstone" },
      },
    ];
    yard.stamps = [shelter([5, 6])];
    expect(overlaps(base)).toEqual([expect.stringMatching(/stands over a road's carriageway/)]);
  });

  it("over a stair", () => {
    const plan = withShelter(loadPlan("ragged-tiers-town-v1"), "g", [shelter([12, 38])]);
    expect(overlaps(plan)).toEqual([expect.stringMatching(/a stair or a link/)]);
  });

  it("over a level link", () => {
    const plan = withShelter(loadPlan("multi-level-stairs"), "ground", [shelter([7, 5])]);
    expect(resolvedOverlaps(plan)).toEqual([expect.stringMatching(/a stair or a link/)]);
  });

  it("through a wall", () => {
    const base = loadPlan("assembly-ground");
    const yard = base.levels[0] as MapPlan["levels"][number];
    yard.walls = [
      {
        id: "fence",
        op: "add",
        points: [
          [5, 2],
          [5, 10],
        ],
      },
    ];
    yard.stamps = [shelter([5, 6])];
    expect(overlaps(base)).toEqual([expect.stringMatching(/stands over a wall/)]);
  });

  it("over a composed object's ground", () => {
    const plan = withShelter(loadPlan("round-ends-mooring-v1"), "jetty", [shelter([20, 12])]);
    expect(resolvedOverlaps(plan)).toEqual([expect.stringMatching(/composed object "hulk"/)]);
  });

  it("over another solid placement; none on open ground", () => {
    const base = loadPlan("assembly-ground");
    const yard = base.levels[0] as MapPlan["levels"][number];
    expect(overlaps(base)).toEqual([]);
    yard.stamps = [...(yard.stamps ?? []), shelter([6, 6], "over")];
    expect(overlaps(base)).toEqual([expect.stringMatching(/stands over stamp "shelter_west"/)]);
  });
});

describe("a feature the plan places on a solid placement's cells", () => {
  it("a blocking one is refused (feature_blocked), naming the placement; a flat one may lie there", () => {
    const base = loadPlan("two-rooms-door");
    const levelId = (base.levels[0] as MapPlan["levels"][number]).id;
    const plan = withShelter(base, levelId, [shelter([3, 3])]);
    (plan.levels[0] as MapPlan["levels"][number]).features.push({ id: "box1", type: "chest", at: [3, 2] });
    const found = validatePlan(plan, planRules(palettes)).issues.filter((i) => i.code === "feature_blocked");
    expect(found.map((i) => [i.severity, i.elementId])).toEqual([["error", "box1"]]);
    expect(found[0]?.message).toMatch(/taken by stamp "probe_shelter" \(a solid assembly placement\)/);
    // the fixture's rug at [3, 3] lies under it without a word
    expect(found.some((i) => i.elementId === "rug")).toBe(false);
  });
});

describe("the walk round a solid placement", () => {
  it("its cells are not walked; every other cell reached before is reached still", () => {
    const base = loadPlan("two-rooms-door");
    (base.levels[0] as MapPlan["levels"][number]).features = [];
    const without = withShelter(base, (base.levels[0] as MapPlan["levels"][number]).id, []);
    const levelId = (without.levels[0] as MapPlan["levels"][number]).id;
    const placed = withShelter(base, levelId, [shelter([3, 3])]);
    const r0 = resolvePlan(without, palettes);
    const r1 = resolvePlan(placed, palettes);
    const before = walkReachability(without, r0).get(levelId);
    const after = walkReachability(placed, r1).get(levelId);
    const inst = r1.levels[0]?.arrangements?.find((a) => a.assembly !== undefined);
    if (!before || !after || !inst) throw new Error("fixture");
    const w = r1.levels[0]?.bounds.w ?? 0;
    const taken = new Set(inst.cells.map(([x, y]) => y * w + x));
    expect(taken.size).toBeGreaterThan(0);
    for (const i of taken) expect(after[i], `cell ${i} is taken`).toBe(0);
    for (let i = 0; i < before.length; i++)
      if (before[i] === 1 && !taken.has(i)) expect(after[i], `cell ${i}`).toBe(1);
  });
});
