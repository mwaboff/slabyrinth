/**
 * Generator 8: an assembly's parts through the shared joint closer (resolve/level/assemblies.ts) keep each copy its
 * own: nothing is pulled across copies or buried. Each design below is a probe of how copies are grouped
 * (arrange/assembly.ts): two members in a grid, a run of [beam, post] groups, a mirror of a member, a ring and a
 * stack of courses. Every built piece stands within the closer's own reach of where the expansion laid it, and none
 * below the ground.
 */
import { describe, expect, it } from "vitest";
import type { AssemblyPart, MapPlan } from "../../../src/contracts/plan";
import { expandAssembly, libraryOf, type Placed } from "../../../src/arrange";
import { MEMBER } from "../../../src/arrange/member";
import { realize, verifyBuild } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const palettes = bundledPalettes();

/** The fixture with its one design replaced by `parts`, placed once. */
function planWith(parts: AssemblyPart[]): MapPlan {
  const plan = loadPlan("assembly-ground");
  const a = plan.assemblies?.[0];
  if (!a) throw new Error("fixture");
  a.parts = parts;
  const level = plan.levels[0] as MapPlan["levels"][number];
  level.stamps = [{ id: "probe", assembly: "shelter", at: [8, 6], rot: 0 }];
  return plan;
}

/** How many verify_member_broken the build of the probe placement reports. */
function memberBroken(plan: MapPlan): number {
  const r = resolvePlan(plan, palettes);
  const set = realize(r, palettes);
  return verifyBuild(r, set, palettes, { plan }).diagnostics.filter(
    (d) => d.code === "verify_member_broken" && d.elementId === "probe",
  ).length;
}

/** How far the closer moved each built piece from the nearest piece of the same asset the expansion laid. */
function moves(plan: MapPlan): { far: number; lowest: number; groups: number } {
  const laid = expandAssembly("shelter", libraryOf(plan)).pieces;
  const r = resolvePlan(plan, palettes);
  const inst = r.levels[0]?.arrangements?.find((a) => a.id === "probe");
  if (!inst) throw new Error("not built");
  let far = 0;
  let lowest = Infinity;
  for (const p of inst.pieces) {
    const near = laid
      .filter((q: Placed) => q.piece.variant.uuid === p.asset)
      .map((q) => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z));
    far = Math.max(far, Math.min(...near));
    lowest = Math.min(lowest, p.y);
  }
  return { far, lowest, groups: new Set(inst.pieces.map((p) => p.group?.path)).size };
}

const plank = { piece: "beam", at: [0, 0, 0] as const };
const PROBES: Record<string, AssemblyPart[]> = {
  "two members in a grid": [
    {
      op: "grid",
      step: [1, 3],
      counts: [1, 2],
      parts: [{ op: "run", step: [1.9, 0, 0], count: 3, role: "member", parts: [plank] }],
    },
  ],
  "a run of [beam, post] groups": [
    {
      op: "run",
      step: [2, 0, 0],
      length: 6,
      parts: [
        {
          op: "group",
          parts: [
            { piece: "beam", at: [0, 2, 0] },
            { piece: "log", at: [0, 0, 0] },
          ],
        },
      ],
    },
  ],
  "a mirror of a member": [
    {
      op: "mirror",
      axis: "x",
      line: 0,
      parts: [{ op: "run", step: [1.9, 0, 0], length: 4, parts: [{ piece: "beam", at: [1.2, 1, 0] }] }],
    },
  ],
  "a ring of barrels": [
    { op: "ring", centre: [0, 0], count: 6, role: "rests", parts: [{ piece: "barrel", at: [0, 0, -1.5] }] },
  ],
  "a stack of courses": [
    {
      op: "stack",
      rise: 2,
      count: 2,
      parts: [{ op: "run", step: [1, 0, 0], length: 3, parts: [{ piece: "brick", at: [0.5, 0, 0.25] }] }],
    },
  ],
};

describe("a written member over pieces that do not lie on one line", () => {
  it("is not chained: nothing moves past MEMBER.reach, nothing is buried, and its open joints are reported", () => {
    const plan = planWith([
      {
        op: "run",
        role: "member",
        step: [2, 0, 0],
        length: 6,
        parts: [
          {
            op: "group",
            parts: [
              { piece: "beam", at: [0, 2, 0] },
              { piece: "log", at: [0, 0, 0] },
            ],
          },
        ],
      },
    ]);
    const m = moves(plan);
    expect(m.far).toBeLessThanOrEqual(MEMBER.reach + 1e-9);
    expect(m.lowest).toBeGreaterThanOrEqual(-1e-9);
    expect(memberBroken(plan)).toBeGreaterThan(0);
  });

  it("a rising run of level sections keeps its rise: nothing seated past the joint's bound, and it is reported", () => {
    const plan = planWith([
      { op: "run", role: "member", step: [2, 0.6, 0], count: 4, parts: [{ piece: "beam", at: [0, 0.5, 0] }] },
    ]);
    const laid = expandAssembly("shelter", libraryOf(plan)).pieces.map((p) => p.y);
    const r = resolvePlan(plan, palettes);
    const ys = (r.levels[0]?.arrangements?.find((a) => a.id === "probe")?.pieces ?? []).map((p) => p.y);
    expect(ys).toEqual(laid);
    expect(memberBroken(plan)).toBeGreaterThan(0);
  });

  it("a section laid off the chain's line by more than reach is left where it is, and the break reported", () => {
    const plan = planWith([
      {
        op: "group",
        role: "member",
        parts: [
          { piece: "beam", at: [0, 1, 0] },
          { piece: "beam", at: [2, 1, 1] },
          { piece: "beam", at: [4, 1, 0] },
        ],
      },
    ]);
    const m = moves(plan);
    expect(m.far).toBeLessThanOrEqual(MEMBER.reach + 1e-9);
    const r = resolvePlan(plan, palettes);
    const set = realize(r, palettes);
    const broken = verifyBuild(r, set, palettes, { plan }).diagnostics.filter(
      (d) => d.code === "verify_member_broken" && d.elementId === "probe",
    );
    expect(broken.length).toBeGreaterThan(0);
  });

  it("a straight run of overlapping sections reads as one line however long: 2, 4, 8 and 16 report nothing", () => {
    for (const count of [2, 4, 8, 16]) {
      const plan = planWith([
        { op: "run", role: "member", step: [1.8, 0, 0], count, parts: [{ piece: "beam", at: [0, 1, 0] }] },
      ]);
      const laid = expandAssembly("shelter", libraryOf(plan)).pieces.map((p) => [p.x, p.y, p.z]);
      const r = resolvePlan(plan, palettes);
      const built = (r.levels[0]?.arrangements?.find((a) => a.id === "probe")?.pieces ?? []).map((p) => [
        p.x,
        p.y,
        p.z,
      ]);
      const moved = Math.max(
        ...built.map((b, k) => Math.max(...b.map((v, n) => Math.abs(v - (laid[k]?.[n] ?? 0))))),
      );
      expect(moved, `${String(count)} sections`).toBeLessThan(1e-6);
      expect(memberBroken(plan), `${String(count)} sections`).toBe(0);
    }
  });

  it("a real member (sections on one line) still seats", () => {
    const plan = planWith([
      { op: "run", role: "member", step: [2.1, 0, 0], count: 3, parts: [{ piece: "beam", at: [0, 1, 0] }] },
    ]);
    const r = resolvePlan(plan, palettes);
    const inst = r.levels[0]?.arrangements?.find((a) => a.id === "probe");
    const xs = (inst?.pieces ?? []).map((p) => p.x).sort((a, b) => a - b);
    // laid 2.1 apart (about 0.08 open), every section's whole move within the joint's bound, so they meet
    expect((xs[1] ?? 0) - (xs[0] ?? 0)).toBeLessThan(2.1 - 0.05);
    expect((xs[2] ?? 0) - (xs[1] ?? 0)).toBeLessThan(2.1 - 0.05);
    const set = realize(r, palettes);
    expect(
      verifyBuild(r, set, palettes, { plan }).diagnostics.filter(
        (d) => d.code === "verify_member_broken" && d.elementId === "probe",
      ),
    ).toEqual([]);
  });
});

describe("a member stays within the ends it was laid between", () => {
  it("the fixture's lintel: its two sections are seated symmetrically, inside its path's sunk ends", () => {
    const r = resolvePlan(loadPlan("assembly-ground"), palettes);
    const inst = r.levels[0]?.arrangements?.find((a) => a.id === "shelter_west");
    const beams = (inst?.pieces ?? []).filter((p) => p.group?.role === "member").map((p) => p.x);
    expect(beams).toHaveLength(2);
    const [a = 0, b = 0] = beams;
    expect(Math.abs(a + b)).toBeLessThan(0.02);
    // each section 2.02 long: the chain reaches no further than the path's ends (±1.8) and their sink (0.08)
    expect(Math.max(Math.abs(a), Math.abs(b)) + 1.01).toBeLessThanOrEqual(1.8 + 0.09);
  });
});

describe("the closer keeps an assembly's copies apart", () => {
  for (const [name, parts] of Object.entries(PROBES))
    it(`${name}: nothing pulled across copies, nothing buried`, () => {
      const m = moves(planWith(parts));
      expect(m.far, "farthest move").toBeLessThanOrEqual(MEMBER.reach);
      expect(m.lowest, "lowest piece").toBeGreaterThanOrEqual(-MEMBER.reach);
      expect(m.groups).toBeGreaterThanOrEqual(1);
    });
});
