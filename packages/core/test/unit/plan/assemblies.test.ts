/**
 * Generator 8's assemblies and their placements in validation: refused below generator 8 (the plan fields by the
 * vocabulary, a placement as stamp_unsupported exactly as before), and at 8 the structural rules (plan/assemblies.ts),
 * the expansion's refusals through the resolver's checks (arrange/assembly.ts), and the two byte budgets.
 */
import { describe, expect, it } from "vitest";
import type { Assembly, AssemblyPiece, MapPlan, PlanIssue, StampRef } from "../../../src/contracts/plan";
import { PLAN_LIMITS } from "../../../src/contracts/plan";
import { bundledPalettes } from "../../../src/palette";
import { STRUCTURE_ONLY, parsePlan, validatePlan } from "../../../src/plan";
import { planRules } from "../../../src/resolve/index";
import { loadPlan } from "../../fixtures";

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PIECE: AssemblyPiece = {
  id: uuid(1),
  name: "a crate",
  kind: "prop",
  size: { x: 1, y: 1, z: 1 },
  originAt: "center",
  boundsCenter: { x: 0, y: 0.5, z: 0 },
};
const TILE: AssemblyPiece = { ...PIECE, id: uuid(2), name: "a block", kind: "tile", originAt: "minCorner" };

const crates: Assembly = {
  id: "crates",
  name: "Stacked crates",
  pieces: { crate: PIECE.id, block: TILE.id },
  parts: [{ op: "stack", rise: 1, count: 2, parts: [{ piece: "crate", at: [0, 0, 0] }] }],
};

/** single-room at `generator` with the crates design and `stamps` on its level. */
function planWith(generator: number, stamps: StampRef[] = [], extra: Partial<MapPlan> = {}): MapPlan {
  const plan = structuredClone<MapPlan>(loadPlan("single-room"));
  plan.generator = generator as MapPlan["generator"];
  plan.assemblies = [structuredClone(crates)];
  plan.pieces = { [PIECE.id]: PIECE, [TILE.id]: TILE };
  const level = plan.levels[0] as MapPlan["levels"][number];
  level.stamps = stamps;
  return { ...plan, ...extra };
}
const placed: StampRef = { id: "pile", assembly: "crates", at: [4, 6], rot: 0 };

/** Until the build places assemblies, every placement is refused so none is dropped unbuilt (tested on its own). */
const NOT_BUILT = /assemblies are not built yet in this build/;
const checked = (plan: MapPlan): PlanIssue[] =>
  validatePlan(plan, STRUCTURE_ONLY).issues.filter((i) => !NOT_BUILT.test(i.message));
const issues = (plan: MapPlan): Array<{ severity: string; code: string; path: string | undefined }> =>
  checked(plan).map((i) => ({
    severity: i.severity,
    code: i.code,
    path: i.path,
  }));
const errors = (plan: MapPlan): string[] =>
  checked(plan)
    .filter((i) => i.severity === "error")
    .map((i) => `${i.code} ${i.path ?? ""}`);

describe("below generator 8", () => {
  it("generator 7 refuses the plan's assemblies, pieces and kits, code schema", () => {
    const plan = planWith(7, [], { kits: {} });
    expect(errors(plan)).toEqual(["schema /assemblies", "schema /pieces", "schema /kits"]);
    const issue = validatePlan(plan, STRUCTURE_ONLY).issues[0];
    expect(issue?.message).toBe("the plan: assemblies needs generator 8; this plan is generator 7");
  });

  it("generator 7 refuses every placement as before (stamp_unsupported)", () => {
    const plan = planWith(7, [placed]);
    delete plan.assemblies;
    delete plan.pieces;
    const found = validatePlan(plan, STRUCTURE_ONLY).issues;
    expect(found.map((i) => i.code)).toEqual(["stamp_unsupported"]);
    expect(found[0]?.message).toBe('level "l1" has 1 stamp(s); stamps are reserved and not supported in v1');
  });

  it("an empty stamps list is still valid on every generator", () => {
    for (const g of [1, 7, 8]) {
      const plan = planWith(g);
      delete plan.assemblies;
      delete plan.pieces;
      expect(validatePlan(plan, STRUCTURE_ONLY).ok, `generator ${g}`).toBe(true);
    }
  });
});

describe("generator 8", () => {
  it("a placement of one of the plan's assemblies on the ground has no problem of its own", () => {
    expect(issues(planWith(8, [placed]))).toEqual([]);
  });

  it("while this build places no assembly, every placement is refused rather than dropped unbuilt", () => {
    const found = validatePlan(planWith(8, [placed]), STRUCTURE_ONLY).issues;
    expect(found.map((i) => [i.severity, i.code, i.path])).toEqual([
      ["error", "stamp_unsupported", "/levels/0/stamps/0"],
    ]);
    expect(found[0]?.message).toBe('stamp "pile": assemblies are not built yet in this build');
  });

  it("a placement naming an imported slab stays stamp_unsupported; one naming nothing is a schema error", () => {
    expect(errors(planWith(8, [{ ...placed, stampId: "slab" }]))).toEqual([
      "stamp_unsupported /levels/0/stamps/0/stampId",
    ]);
    const bare: StampRef = { id: "pile", at: [4, 6], rot: 0 };
    expect(errors(planWith(8, [bare]))).toEqual(["schema /levels/0/stamps/0"]);
  });

  it("an unknown assembly, a cell off the level, and mounts and claims not yet built are refused", () => {
    expect(errors(planWith(8, [{ ...placed, assembly: "crate" }]))).toEqual([
      "ref_unknown /levels/0/stamps/0/assembly",
    ]);
    expect(errors(planWith(8, [{ ...placed, at: [40, 6] }]))).toEqual([
      "bounds_exceeded /levels/0/stamps/0/at",
    ]);
    const roof = checked(planWith(8, [{ ...placed, on: { to: "roof", building: "x" } }]));
    expect(roof.map((i) => `${i.code} ${i.path ?? ""}`)).toEqual([
      "assembly_mount_invalid /levels/0/stamps/0/on",
    ]);
    expect(roof[0]?.message).toMatch(/the roof mount is not yet built; only the ground is/);
    expect(errors(planWith(8, [{ ...placed, on: { to: "ground" }, claim: "walk" }]))).toEqual([
      "stamp_unsupported /levels/0/stamps/0/claim",
    ]);
    expect(errors(planWith(8, [{ ...placed, claim: "solid" }]))).toEqual([]);
  });

  it("a design nothing places is assembly_unplaced (info); one used inside a placed design is not", () => {
    expect(issues(planWith(8))).toEqual([
      { severity: "info", code: "assembly_unplaced", path: "/assemblies/0" },
    ]);
    const outer: Assembly = {
      id: "yard",
      name: "Yard",
      pieces: {},
      parts: [{ op: "use", assembly: "crates" }],
    };
    const plan = planWith(8, [{ ...placed, assembly: "yard" }]);
    plan.assemblies?.push(outer);
    expect(issues(plan)).toEqual([]);
  });

  it("an assembly's id is unique plan-wide, and every piece it names has a snapshot", () => {
    const plan = planWith(8, [placed]);
    (plan.assemblies as Assembly[])[0] = { ...crates, id: "cellar" };
    (plan.levels[0] as MapPlan["levels"][number]).stamps = [{ ...placed, assembly: "cellar" }];
    expect(errors(plan)).toEqual(["id_duplicate /assemblies/0/id"]);
    const missing = planWith(8, [placed]);
    missing.pieces = { [PIECE.id]: PIECE };
    expect(errors(missing)).toEqual(["assembly_invalid /assemblies/0/pieces/block"]);
  });

  it("the expansion's refusals come through the resolver's checks, at the part's path", () => {
    // every design is expanded, placed or not
    const plan = planWith(8);
    (plan.assemblies as Assembly[])[0] = {
      ...crates,
      parts: [{ op: "group", parts: [{ id: "slab", piece: "block", at: [0.5, 0, 0.5], turn: 45 }] }],
    };
    expect(validatePlan(plan, STRUCTURE_ONLY).ok).toBe(true);
    const found = validatePlan(plan, planRules(bundledPalettes())).issues.filter(
      (i) => i.code === "assembly_invalid",
    );
    expect(found.map((i) => [i.severity, i.path, i.elementId])).toEqual([
      ["error", "/assemblies/0/parts/0/parts/0", "crates"],
    ]);
    expect(found[0]?.message).toMatch(/part "slab": tile "block" \(a block\) is turned 45°/);
  });

  it("a generator-7 plan's checks never expand assemblies", () => {
    const plan = planWith(7);
    delete plan.assemblies;
    delete plan.pieces;
    expect(
      validatePlan(plan, planRules(bundledPalettes())).issues.some((i) => i.code.startsWith("assembly_")),
    ).toBe(false);
  });
});

describe("byte budgets", () => {
  /** n snapshots of about 600 bytes each. */
  const snapshots = (n: number): Record<string, AssemblyPiece> =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => {
        const p: AssemblyPiece = {
          ...PIECE,
          id: uuid(100 + i),
          name: "n".repeat(200),
          like: Array.from({ length: 8 }, () => "w".repeat(40)),
        };
        return [p.id, p];
      }),
    );
  const bytes = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v)).length;

  it("the assemblies, pieces and kits are held to their own budget, the rest of the plan to planJsonBytes", () => {
    // the rest of the plan about 300 KB, its pieces about 400 KB: over 512 KiB together, each within its own
    const plan = planWith(8, [placed]);
    plan.pieces = { ...plan.pieces, ...snapshots(650) };
    const level = plan.levels[0] as MapPlan["levels"][number];
    level.features = Array.from({ length: 2000 }, (_, i) => ({
      id: `f${i}`,
      type: "chest",
      at: [1, 1],
      notes: "x".repeat(100),
    }));
    const { assemblies, pieces, kits, ...rest } = plan;
    expect(bytes({ assemblies, pieces, kits })).toBeLessThan(PLAN_LIMITS.assembliesJsonBytes);
    expect(bytes(rest)).toBeLessThan(PLAN_LIMITS.planJsonBytes);
    expect(bytes(plan)).toBeGreaterThan(PLAN_LIMITS.planJsonBytes);
    expect(parsePlan(plan).ok).toBe(true);
  });

  it("over either budget is limit_exceeded, saying which", () => {
    const big = planWith(8, [placed]);
    big.pieces = { ...big.pieces, ...snapshots(1000) };
    const r = parsePlan(big);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues.map((i) => i.code)).toEqual(["limit_exceeded"]);
      expect(r.issues[0]?.message).toMatch(
        /the plan's assemblies, pieces and kits are \d+ bytes of JSON; the limit is 524288/,
      );
    }
    const rest = planWith(8, [placed]);
    (rest.levels[0] as MapPlan["levels"][number]).features = Array.from({ length: 2000 }, (_, i) => ({
      id: `f${i}`,
      type: "chest",
      at: [1, 1],
      notes: "x".repeat(300),
    }));
    const s = parsePlan(rest);
    expect(s.ok).toBe(false);
    if (!s.ok) expect(s.issues[0]?.message).toMatch(/^plan JSON is \d+ bytes; the limit is 524288$/);
  });
});
