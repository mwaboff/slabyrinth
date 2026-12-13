/**
 * Generator 8: a design reads the same placed in a level as checked alone (agent/assemblyCheck.ts
 * checkAssemblyOnProbes): the flicker and floating findings of the build's verify for each placement equal the
 * design's own, whatever order the build's pieces arrive in and however the placement is turned. A path's sections are
 * ordered by the design's own expansion (compile/verify/assemblies.ts inPathOrder), matched by where each piece stands
 * in its placement's frame (RealizedSet.laidAt), so a bent, a U-shaped and a closed `along` close their own joints
 * placed as they do alone.
 */
import { describe, expect, it } from "vitest";
import type { AssemblyPart, MapPlan, StampRef } from "../../../src/contracts/plan";
import { checkAssemblyOnProbes } from "../../../src/agent/assemblyCheck";
import { realize, verifyBuild } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { createPrng } from "../../../src/util/prng";
import { loadPlan } from "../../fixtures";

const palettes = bundledPalettes();
const BEAM = "554030ee-573a-46f4-bba0-7f176dd88818";
const CRATE = "d9dcd448-2c03-4b16-a67e-54d8f4b11a04";
const BARREL = "6b834055-c529-4c15-a3e1-eaf72d7aef4b";
const LOG = "320267c9-03ee-4490-9782-462effe25bb1";

const CODES = ["verify_assembly_flicker", "verify_assembly_floating"] as const;
const WORD: Record<(typeof CODES)[number], string> = {
  verify_assembly_flicker: "flicker",
  verify_assembly_floating: "floating",
};

/** The fixture with its one design replaced by `parts`, placed at each turn in `rots` on open ground. */
function placed(parts: AssemblyPart[], rots: ReadonlyArray<0 | 90 | 180 | 270>): MapPlan {
  const p = loadPlan("assembly-ground");
  const design = p.assemblies?.[0];
  const level = p.levels[0];
  if (!design || !level) throw new Error("the fixture has no design");
  design.pieces = { beam: BEAM, crate: CRATE, barrel: BARREL, log: LOG };
  design.parts = parts;
  delete design.meant;
  level.bounds = { x: 0, y: 0, w: 12 * rots.length + 4, h: 14 };
  level.stamps = rots.map((rot, i): StampRef => ({
    id: `p${String(i)}`,
    assembly: design.id,
    at: [6 + 12 * i, 7],
    rot,
  }));
  return p;
}

/**
 * What one finding says that the two must share: its kind, its count (the leading number) and its part (after "at").
 * Not its height above what is under it: the build stores every piece at the slab's hundredths of a tile and the
 * design alone does not, so that figure may differ in its last place.
 */
const said = (code: string, text: string, name: string): string => {
  const count = /^\d+/.exec(text)?.[0] ?? (text.startsWith(name) ? "whole" : "?");
  const part = / at ([^\s,]+)/.exec(text)?.[1] ?? "";
  return `${code} ${count} ${part}`;
};

/** Findings in one order (the build reads its pieces in the level's order, the design alone in its own). */
const sorted = (l: string[]): string[] => [...l].sort();

/** The flicker and floating findings the build's verify gives each placement, as said. */
function built(plan: MapPlan): Map<string, string[]> {
  const r = resolvePlan(plan, palettes);
  const set = realize(r, palettes);
  const out = new Map<string, string[]>();
  for (const s of plan.levels[0]?.stamps ?? []) out.set(s.id, []);
  for (const d of verifyBuild(r, set, palettes, { plan }).diagnostics) {
    const code = CODES.find((c) => c === d.code);
    if (!code || d.elementId === undefined) continue;
    out.get(d.elementId)?.push(said(WORD[code], d.message, d.elementId));
  }
  return new Map([...out].map(([id, l]) => [id, sorted(l)]));
}

/** The same findings of the design checked alone. */
function alone(plan: MapPlan): string[] {
  const id = plan.assemblies?.[0]?.id ?? "";
  return sorted(
    (checkAssemblyOnProbes(plan, id)?.findings ?? [])
      .filter((f) => f.code === "flicker" || f.code === "floating")
      .map((f) => said(f.code, f.text, id)),
  );
}

const along = (path: Array<readonly [number, number]>, closed = false): AssemblyPart[] => [
  { op: "along", id: "beam", piece: "beam", path, y: 0, ...(closed ? { closed: true } : {}) },
];

describe("a design's path closes its own joints placed as it does alone", () => {
  const shapes: Array<[string, AssemblyPart[]]> = [
    [
      "bent",
      along([
        [-2, 0],
        [2, 0],
        [2, 3],
      ]),
    ],
    [
      "U",
      along([
        [-2, 3],
        [-2, 0],
        [2, 0],
        [2, 3],
      ]),
    ],
    [
      "closed",
      along(
        [
          [-2, -2],
          [2, -2],
          [2, 2],
          [-2, 2],
        ],
        true,
      ),
    ],
  ];
  for (const [name, parts] of shapes)
    it(`${name}: every placement, at every turn, reads as the design does alone (no flicker at its own joints)`, () => {
      const plan = placed(parts, [0, 90, 180, 270]);
      const own = alone(plan);
      expect(own.filter((f) => f.startsWith("flicker"))).toEqual([]);
      for (const [id, found] of built(plan)) expect([id, found]).toEqual([id, own]);
    });
});

describe("flicker and floating agree between the build and the design alone", () => {
  /** A seeded design of single pieces the author set: some resting, some hung, some overlapping. */
  const seeded = (seed: number): AssemblyPart[] => {
    const prng = createPrng(seed);
    const keys = ["crate", "barrel", "log"] as const;
    const at = (v: number): number => Math.round(v * 100) / 100;
    return Array.from({ length: 9 }, (_, i) => ({
      id: `p${String(i)}`,
      piece: keys[prng.int(keys.length)] ?? "crate",
      at: [
        at(prng.range(-2, 2)),
        prng.chance(0.3) ? at(prng.range(0.3, 1.5)) : 0,
        at(prng.range(-2, 2)),
      ] as const,
      turn: 15 * prng.int(24),
    }));
  };

  it("the fixture's design, and seeded designs, placed once unlifted on the ground", () => {
    const fixture = loadPlan("assembly-ground");
    const plans: MapPlan[] = [
      { ...fixture, levels: fixture.levels.map((l) => ({ ...l, stamps: (l.stamps ?? []).slice(0, 1) })) },
      ...[3, 7, 11, 19].map((seed) => placed(seeded(seed), [0])),
    ];
    let compared = 0;
    for (const plan of plans) {
      const own = alone(plan);
      for (const [id, found] of built(plan)) {
        expect([id, found]).toEqual([id, own]);
        compared += found.length;
      }
    }
    // (the seeded designs do hang and overlap: the comparison is not of empty lists only)
    expect(compared).toBeGreaterThan(3);
  });
});
