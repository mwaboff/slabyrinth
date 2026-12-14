/**
 * Generator 8: a shape helper's shell reads the same placed in a level as checked alone, and its own joints are not
 * reported (compile/verify/assemblies.ts: the overlaps a helper lays by construction, stated on each piece as
 * Placed.shell and spared by arrange/piece.ts shellJoint). The fixture `shape-helpers-yard`'s three designs and a
 * sample of the seeded family (shapeFamily.ts), each placed at the four quarter turns: the build's flicker and floating
 * findings for every placement equal the design's own alone, and there are none. A piece the author wrote that lies
 * in one plane with a shell's piece is still reported: it is in no shell.
 */
import { describe, expect, it } from "vitest";
import type { AssemblyPart, MapPlan, StampRef } from "../../../src/contracts/plan";
import { checkAssemblyOnProbes } from "../../../src/agent/assemblyCheck";
import { expandAssembly, libraryOf } from "../../../src/arrange";
import { realize, verifyBuild } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { validatePlan } from "../../../src/plan";
import { planRules, resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";
import { familyCases, familyPlan } from "../arrange/shapeFamily";

const palettes = bundledPalettes();
const CODES = new Set(["verify_assembly_flicker", "verify_assembly_floating"]);
const ROTS = [0, 90, 180, 270] as const;

/** A plan holding design `id` of `base` alone, placed at the four turns, 16 cells apart. */
function atFourTurns(base: MapPlan, id: string): MapPlan {
  const p = structuredClone(base);
  const level = p.levels[0];
  if (!level) throw new Error("no level");
  level.bounds = { x: 0, y: 0, w: 16 * ROTS.length + 4, h: 18 };
  level.stamps = ROTS.map((rot, i): StampRef => ({
    id: `p${String(i)}`,
    assembly: id,
    at: [8 + 16 * i, 9],
    rot,
  }));
  return p;
}

/** The build's flicker and floating findings, by placement. */
function built(plan: MapPlan): Map<string, string[]> {
  const r = resolvePlan(plan, palettes);
  const set = realize(r, palettes);
  const out = new Map<string, string[]>((plan.levels[0]?.stamps ?? []).map((s) => [s.id, []]));
  for (const d of verifyBuild(r, set, palettes, { plan }).diagnostics)
    if (CODES.has(d.code) && d.elementId !== undefined) out.get(d.elementId)?.push(`${d.code}: ${d.message}`);
  return out;
}

/** The design's own flicker and floating findings, checked alone. */
const alone = (plan: MapPlan, id: string): string[] =>
  (checkAssemblyOnProbes(plan, id)?.findings ?? [])
    .filter((f) => f.code === "flicker" || f.code === "floating")
    .map((f) => `${f.code}: ${f.text}`);

describe("a shell's own joints are the builder's, placed as alone", () => {
  it("the fixture's three designs at four turns: no flicker, no floating, as alone", () => {
    const fixture = loadPlan("shape-helpers-yard");
    for (const a of fixture.assemblies ?? []) {
      const plan = atFourTurns(fixture, a.id);
      expect(alone(plan, a.id), a.id).toEqual([]);
      for (const [where, found] of built(plan)) expect(found, `${a.id} ${where}`).toEqual([]);
    }
  }, 240_000);

  it("a sample of the family at four turns: every design the helpers build reads the same, with none", () => {
    for (const c of familyCases(7, 9)) {
      const plan = atFourTurns(familyPlan(c, palettes), "a0");
      if (validatePlan(plan, planRules(palettes)).issues.some((i) => i.severity === "error")) continue;
      expect(alone(plan, "a0"), c.name).toEqual([]);
      for (const [where, found] of built(plan)) expect(found, `${c.name} ${where}`).toEqual([]);
    }
  }, 240_000);

  it("a piece the author wrote in one plane with a shell's piece is reported", () => {
    const part: AssemblyPart = {
      op: "loft",
      id: "wall",
      piece: "stone",
      outline: { we: 6, ns: 4 },
      courses: [0],
    };
    const base = familyPlan({ name: "loft", part, keys: ["stone"] }, palettes);
    const shell = expandAssembly("a0", libraryOf(base)).pieces.find((p) => p.yaw === 0);
    if (!shell) throw new Error("no shell piece at turn 0");
    // the same piece, at the same turn, moved half a tile along its own face: its faces in the shell piece's planes
    const design = base.assemblies?.[0];
    if (!design) throw new Error("no design");
    design.parts = [part, { id: "extra", piece: "stone", at: [shell.x + 0.5, shell.y, shell.z], turn: 0 }];
    const found = alone(base, "a0");
    expect(found.some((f) => f.startsWith("flicker"))).toBe(true);
  }, 60_000);
});
