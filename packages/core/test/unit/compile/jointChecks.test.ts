/**
 * Generator 8's seam and connection checks over declared parts (compile/verify/joints.ts; switches `surfaceSeams`
 * and `partsConnected`), on the pieces' measured shapes: a surface with a hole in its run ("verify_surface_open"), a
 * member whose sections stand apart ("verify_member_broken"), a part that touches nothing of its element
 * ("verify_part_detached"); the review turns each into its note ("surface_open", "member_broken", "part_detached").
 * The same pieces built at generator 7 report none (no generator-7 stage declares groups, and the checks are 8's).
 */
import { describe, expect, it } from "vitest";
import { toInstance, type PieceGroup, type Placed } from "../../../src/arrange";
import { realize } from "../../../src/compile";
import { verifyBuild } from "../../../src/compile/verify/verify";
import type { GeneratorVersion } from "../../../src/contracts/plan";
import { composed, composedParamsOf } from "../../../src/objects/composed";
import { createKit } from "../../../src/objects/kit";
import { buildObject } from "../../../src/objects/recipe";
import { loadPalettes, measuredShape } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { jointNotes } from "../../../src/review/review";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";
import { handLevel, handPlan } from "./handResolved";

const cat = loadPalettes();
const kit = createKit(createPlanRoles(cat, 8), "generic");
const pieceOf = (asset: string) => {
  const p = kit.byAsset(asset);
  if (!p) throw new Error(`no palette piece ${asset}`);
  return p;
};
const BEAM = "554030ee-573a-46f4-bba0-7f176dd88818";
const WALL = "64b2846b-2f02-4595-9f17-013ad7ca612e";

function build(generator: GeneratorVersion) {
  const beam = pieceOf(BEAM);
  const wall = pieceOf(WALL);
  const len = (measuredShape(BEAM, beam.variant.geom)?.visible[3] ?? 0) * 2;
  const w = wall.variant.geom.size.x;
  const g = (path: string, role: PieceGroup["role"]): PieceGroup => ({ path, role });
  const pieces: Placed[] = [
    // a run of two walls with a whole wall's hole between them
    { piece: wall, x: -4, y: 0, z: 2, yaw: 0, group: g("run", "surface") },
    { piece: wall, x: -4 + 2 * w, y: 0, z: 2, yaw: 0, group: g("run", "surface") },
    // a beam of two sections 0.4 apart, lying on the floor
    { piece: beam, x: -2, y: 0, z: -2, yaw: 0, group: g("beam", "member") },
    { piece: beam, x: -2 + len + 0.4, y: 0, z: -2, yaw: 0, group: g("beam", "member") },
    // another 0.2 off the end of the beam, touching nothing of the thing
    { piece: beam, x: -2 + 2 * len + 0.6, y: 0, z: -2, yaw: 0, group: g("loose", "part") },
    // a course of another part stood half a tile over a wall's top: a slit between two parts
    { piece: wall, x: 2, y: 0, z: -4, yaw: 0, group: g("base", "surface") },
    { piece: wall, x: 2, y: 2.5, z: -4, yaw: 0, group: g("top", "surface") },
  ];
  const level = handLevel({
    id: "g",
    rows: ["############", ...Array.from({ length: 10 }, () => "#..........#"), "############"],
    theme: "generic",
  });
  level.arrangements = [
    toInstance(pieces, { id: "thing", recipe: "test", anchor: { at: [6, 6], base: 0.5 } }),
  ];
  const r = { ...handPlan([level]), generator };
  const set = realize(r, cat);
  return verifyBuild(r, set, cat).diagnostics;
}

describe("the seam and connection checks (generator 8)", () => {
  it("find a hole in a surface, a broken member and a detached part, each on measured shapes", () => {
    const d = build(8);
    const codes = d.map((x) => x.code);
    expect(codes).toContain("verify_surface_open");
    expect(codes).toContain("verify_member_broken");
    expect(codes).toContain("verify_part_detached");
    const broken = d.find((x) => x.code === "verify_member_broken");
    // (0.4 between the sections' boxes; their drawn ends a hundredth or so less)
    expect(broken?.message).toMatch(/beam of thing breaks between pieces 1 and 2, 0\.(39|40|41) apart/);
    expect(broken?.elementId).toBe("thing");
    // the slit between two parts, read as the closer reads it
    expect(d.map((x) => x.message)).toContainEqual(
      expect.stringMatching(
        /^1 open seam\(s\) on thing between top and base under it, the widest 0\.4\d tiles/,
      ),
    );
    // the review gives each its note, worded over the pieces and their part, never a kind of thing
    const notes = jointNotes(d).map((n) => n.code);
    expect(notes).toEqual(expect.arrayContaining(["surface_open", "member_broken", "part_detached"]));
  });

  it("leave a maker's own member to the closer: a stored fixture's spar is counted there, not warned on every seed", () => {
    // its sections are cut to slopes of their own: seated on one another's axis at each join, the second still leaves
    // the first one's line, which no move of a prop's 15° turns can fix and the plan's author cannot reach
    const plan = loadPlan("tern-cove-landing-v1", { generator: 8 });
    const r = resolvePlan(plan, cat);
    const d = verifyBuild(r, realize(r, cat), cat, { plan }).diagnostics;
    expect(d.map((x) => x.code)).not.toContain("verify_member_broken");
    const obj = plan.levels.flatMap((l) => l.objects ?? []).find((o) => o.id === "tern");
    if (!obj) throw new Error("no tern object");
    const built = buildObject(
      composed,
      composedParamsOf(obj, plan.seed),
      createKit(createPlanRoles(cat, 8), plan.theme),
    );
    expect(built.joints.offAxis).toBeGreaterThan(0);
  });

  it("never move a level's floor or a storey pitch: the closer at 8 leaves every level, deck and space where 7 has it", () => {
    // decisions 2026-12-10: the 2.5 storey pitch is fixed; a joint between storeys is filled, never closed by moving one
    for (const name of ["tern-cove-landing-v1", "gull-wharf-natural-v1"] as const) {
      const at = (generator: 7 | 8) => {
        const plan = loadPlan(name, { generator });
        const r = resolvePlan(plan, cat);
        const kit = createKit(createPlanRoles(cat, generator), plan.theme);
        const objects = plan.levels
          .flatMap((l) => l.objects ?? [])
          .map((o) => buildObject(composed, composedParamsOf(o, plan.seed), kit));
        return {
          levels: realize(r, cat).levelInfo.map((l) => [l.levelId, l.elevation]),
          decks: objects.map((o) => [o.surfaces, o.spaces]),
          free: objects.flatMap((o) => o.parts.filter((p) => p.footFree).map((p) => p.name)),
          spans: objects.flatMap((o) => o.joints.spans),
          between: objects.reduce((t, o) => t + o.joints.between, 0),
        };
      };
      const [seven, eight] = [at(7), at(8)];
      expect(eight.levels, name).toEqual(seven.levels);
      expect(eight.decks, name).toEqual(seven.decks);
      // no maker states a part's height free, and no span changed; the joints were filled instead
      expect(eight.free, name).toEqual([]);
      expect(eight.spans, name).toEqual([]);
      expect(eight.between, name).toBeGreaterThan(0);
      expect(seven.between, name).toBe(0);
    }
  });

  it("read the joints between an object's parts over all its levels, as the closer leaves them", () => {
    // a stored fixture's body: a course over the bottom and a rail over the course, each stood on the deck's top a
    // deck's thickness over the part under it; the closer fills both with the kit's joint piece. What its kit table
    // lists no piece for (two pieces of the stern no table measures) is left, and verify says so between those parts
    const plan = loadPlan("tern-cove-landing-v1", { generator: 8 });
    const r = resolvePlan(plan, cat);
    const d = verifyBuild(r, realize(r, cat), cat, { plan }).diagnostics;
    const open = d.filter((x) => x.code === "verify_surface_open" && x.elementId === "tern");
    expect(open.map((x) => x.message)).toEqual([
      expect.stringMatching(/^2 open seam\(s\) on tern between raised sides and hull under it/),
    ]);
  });

  it("report nothing on a generator-7 build of the same pieces (the checks are generator 8's)", () => {
    const codes = build(7).map((x) => x.code);
    expect(codes).not.toContain("verify_surface_open");
    expect(codes).not.toContain("verify_member_broken");
    expect(codes).not.toContain("verify_part_detached");
  });
});
