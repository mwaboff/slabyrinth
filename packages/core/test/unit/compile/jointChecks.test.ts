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
import { SEAT } from "../../../src/arrange/jointsSeat";
import { buildObject, roleOf } from "../../../src/objects/recipe";
import { loadPalettes, measuredShape } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { jointNotes } from "../../../src/review/review";
import { resolvePlan } from "../../../src/resolve";
import { TILE_STEP_UP } from "../../../src/util/tileGrid";
import { STORED_PLANS, loadPlan, type StoredPlan } from "../../fixtures";
import { handLevel, handPlan } from "./handResolved";

const cat = loadPalettes();
const kit = createKit(createPlanRoles(cat, 8), "generic");
const pieceOf = (asset: string) => {
  const p = kit.byAsset(asset);
  if (!p) throw new Error(`no palette piece ${asset}`);
  return p;
};
/**
 * Less than this between a tile's height at 7 and at 8: generator 7's deck-margin drop and flicker lift, which 8 leaves
 * out, never add up to a whole grid step (the most on the stored plans is 0.24), so a tile moved a step fails.
 */
const UNDER_A_STEP = TILE_STEP_UP - 1e-6;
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

  /**
   * A stored plan's composed objects built at a generator, seeded as resolve seeds them and told what their decks and
   * rooms are paved with, as resolve/objectSite.ts tells a body (planks, in the theme the plan's wood walls are in).
   */
  const objectsOf = (name: StoredPlan, generator: 7 | 8) => {
    const plan = loadPlan(name, { generator });
    const kit = createKit(createPlanRoles(cat, generator), plan.theme);
    const plank = { material: "wood_plank" as const };
    return plan.levels
      .flatMap((l) => l.objects ?? [])
      .map((o) => ({
        id: o.id,
        built: buildObject(
          composed,
          {
            ...composedParamsOf(o, `${String(plan.seed)}:${o.id}`),
            paving: { surface: plank, space: plank },
          },
          kit,
        ),
      }));
  };

  it("report a maker's own member that will not lie on one line, as the closer counts it (reported, never hidden)", () => {
    // its sections are cut to slopes of their own: seated on one another's axis at each join, the second still leaves
    // the first one's line, which no move of a prop's 15° turns can fix
    const plan = loadPlan("tern-cove-landing-v1", { generator: 8 });
    const r = resolvePlan(plan, cat);
    const d = verifyBuild(r, realize(r, cat), cat, { plan }).diagnostics;
    const broken = d.filter((x) => x.code === "verify_member_broken");
    expect(broken.map((x) => x.severity)).toEqual(["warning"]);
    expect(broken[0]?.message).toMatch(/is not one straight line/);
    const tern = objectsOf("tern-cove-landing-v1", 8).find((o) => o.id === "tern");
    expect(tern?.built.joints.offAxis).toBeGreaterThan(0);
  });

  it("never move a floor, a deck or a storey: at 8 every piece of every part but a member stands where 7 has it", () => {
    // decisions 2026-12-10: the 2.5 storey pitch is fixed; a joint between parts is filled, never closed by moving one.
    // The closer only adds pieces (a member's sections are seated on their axis, so members are left out here)
    const withObjects = STORED_PLANS.filter((n) =>
      loadPlan(n).levels.some((l) => (l.objects ?? []).length > 0),
    );
    expect(withObjects.length).toBeGreaterThan(0);
    let between = 0;
    for (const name of withObjects) {
      const seven = objectsOf(name, 7);
      const eight = objectsOf(name, 8);
      expect(
        eight.map((o) => o.id),
        name,
      ).toEqual(seven.map((o) => o.id));
      seven.forEach((o7, k) => {
        const o8 = eight[k]?.built;
        between += o8?.joints.between ?? 0;
        expect(o8?.joints.spans, `${name} ${o7.id}`).toEqual([]);
        expect(o8?.surfaces, `${name} ${o7.id}`).toEqual(o7.built.surfaces);
        expect(o8?.spaces, `${name} ${o7.id}`).toEqual(o7.built.spaces);
        for (const p7 of o7.built.parts) {
          if (p7.role === "member") continue;
          const p8 = o8?.parts.find((p) => p.name === p7.name);
          const got = p8?.pieces.slice(0, p7.pieces.length) ?? [];
          // (a resting prop just short of what carries it is seated on it, straight down or up by less than a grid
          // step, arrange/jointsSeat.ts; nothing else of it moves)
          if (roleOf(p7) === "rests") {
            const flat = (ps: readonly Placed[]) => ps.map((q) => [q.x, q.z, q.yaw]);
            expect(flat(got), `${name} ${o7.id} ${p7.name}`).toEqual(flat(p7.pieces));
            got.forEach((q, i) => {
              const y7 = p7.pieces[i]?.y ?? q.y;
              // (a tile without generator 7's drop or lift: see below)
              if (q.piece.variant.geom.originAt === "minCorner") {
                expect(Math.abs(q.y - y7), `${name} ${o7.id} ${p7.name}`).toBeLessThan(UNDER_A_STEP);
                return;
              }
              const dy = Math.abs(q.y - y7);
              expect(dy, `${name} ${o7.id} ${p7.name}`).toBeLessThanOrEqual(SEAT.reach + 1e-9);
              if (dy > 0) expect(q.piece.measures.kind).toBe("prop");
            });
            continue;
          }
          // (a tile at 8 takes no margin drop and no flicker lift, objects/deck.ts and recipe.ts unflicker: the game
          // draws a tile on its grid, never at the fraction, so it stands where 7 has it across and within that of its
          // height. Where the game draws it, level with its floor, is held in the world: tilesLevel.test.ts)
          const tile = (q: Placed): boolean => q.piece.variant.geom.originAt === "minCorner";
          const across = (ps: readonly Placed[]) =>
            ps.map((q) => (tile(q) ? [q.x, q.z, q.yaw] : [q.x, q.y, q.z, q.yaw]));
          expect(across(got), `${name} ${o7.id} ${p7.name}`).toEqual(across(p7.pieces));
          got.forEach((q, i) => {
            if (tile(q))
              expect(Math.abs(q.y - (p7.pieces[i]?.y ?? q.y)), `${name} ${o7.id} ${p7.name}`).toBeLessThan(
                UNDER_A_STEP,
              );
          });
          expect(p8?.footFree, `${name} ${o7.id} ${p7.name}`).toBeUndefined();
        }
      });
      const levels = (g: 7 | 8) => {
        const r = resolvePlan(loadPlan(name, { generator: g }), cat);
        return realize(r, cat).levelInfo.map((l) => [l.levelId, l.elevation]);
      };
      expect(levels(8), name).toEqual(levels(7));
    }
    expect(between).toBeGreaterThan(0);
  });

  it("read the joints between an object's parts over all its levels, as the closer leaves them", () => {
    // a stored fixture's body: a course over its bottom, stood on the deck's top a deck's thickness over it; the closer
    // fills the stretch its kit's strip may close (inside the shape, its depth inside a floor's layer or a solid) and leaves
    // the rest (the curved and unmeasured end pieces, and where a strip's depth would stand in the open); verify reads
    // the same joints and says so, as many as the closer left
    const plan = loadPlan("tern-cove-landing-v1", { generator: 8 });
    const r = resolvePlan(plan, cat);
    const d = verifyBuild(r, realize(r, cat), cat, { plan }).diagnostics;
    const open = d.filter((x) => x.code === "verify_surface_open" && x.elementId === "tern");
    const tern = objectsOf("tern-cove-landing-v1", 8).find((o) => o.id === "tern")?.built;
    expect(tern?.joints.between).toBeGreaterThan(0);
    // (a run's remainder is closed by a strip stepped back over its neighbour: only the joints no strip fits stay open)
    expect(open.map((x) => x.message)).toEqual([
      expect.stringMatching(/^\d+ open seam\(s\) on tern between raised sides and hull under it/),
    ]);
    // (the joints between parts: as many as the closer left open)
    const between = open.filter((x) => x.message.includes(" between "));
    const said = between.reduce((n, x) => n + Number(/^(\d+)/.exec(x.message)?.[1] ?? 0), 0);
    expect(said).toBe(tern?.joints.open);
  });

  it("report nothing on a generator-7 build of the same pieces (the checks are generator 8's)", () => {
    const codes = build(7).map((x) => x.code);
    expect(codes).not.toContain("verify_surface_open");
    expect(codes).not.toContain("verify_member_broken");
    expect(codes).not.toContain("verify_part_detached");
  });
});
