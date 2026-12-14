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
import {
  flickerPairs,
  inPathOrder,
  laidDesign,
  type PosedPiece,
} from "../../../src/compile/verify/assemblies";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { createPrng } from "../../../src/util/prng";
import { loadPlan } from "../../fixtures";

const palettes = bundledPalettes();
const BEAM = "554030ee-573a-46f4-bba0-7f176dd88818";
const CRATE = "d9dcd448-2c03-4b16-a67e-54d8f4b11a04";
const BARREL = "6b834055-c529-4c15-a3e1-eaf72d7aef4b";
const LOG = "320267c9-03ee-4490-9782-462effe25bb1";
const BRICK = "1072c6a5-c5b0-4dab-bab8-b0ba63474b4b";

const CODES = ["verify_assembly_flicker", "verify_assembly_floating"] as const;
const WORD: Record<(typeof CODES)[number], string> = {
  verify_assembly_flicker: "flicker",
  verify_assembly_floating: "floating",
};

/**
 * The fixture with its one design replaced by `parts`, placed at each turn in `rots` on open ground `spacing` cells
 * apart; `others` are more designs of the same pieces (`parts` may use them).
 */
function placed(
  parts: AssemblyPart[],
  rots: ReadonlyArray<0 | 90 | 180 | 270>,
  others: ReadonlyArray<readonly [id: string, parts: AssemblyPart[]]> = [],
  spacing = 12,
): MapPlan {
  const p = loadPlan("assembly-ground");
  const design = p.assemblies?.[0];
  const level = p.levels[0];
  if (!design || !level) throw new Error("the fixture has no design");
  const pieces = { beam: BEAM, crate: CRATE, barrel: BARREL, log: LOG, brick: BRICK };
  design.pieces = pieces;
  design.parts = parts;
  delete design.meant;
  p.assemblies = [design, ...others.map(([id, ps]) => ({ id, name: id, pieces, parts: ps }))];
  level.bounds = { x: 0, y: 0, w: spacing * rots.length + 4, h: spacing + 2 };
  level.stamps = rots.map((rot, i): StampRef => ({
    id: `p${String(i)}`,
    assembly: design.id,
    at: [spacing / 2 + spacing * i, spacing / 2 + 1],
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

  it("placed across a step in the ground or over a hole, at every turn: the floor is the ground finding's alone", () => {
    // (the design alone has no floor to answer for: its floating and flicker findings stay the build's)
    for (const terrain of [
      [
        {
          id: "step",
          op: "height",
          shape: { type: "rect", x: 2, y: 3, w: 3, h: 6 },
          delta: -1,
          edge: "clean",
        },
      ],
      [
        {
          id: "rift",
          op: "chasm",
          points: [
            [5, 2],
            [5, 10],
          ],
          width: 1,
          meander: 0,
          floor: "none",
        },
      ],
    ] as MapPlan["levels"][number]["terrain"][])
      for (const rot of [0, 90, 180, 270] as const) {
        const plan = loadPlan("assembly-ground");
        const lv = plan.levels[0];
        const west = lv?.stamps?.find((s) => s.id === "shelter_west");
        if (!lv || !west) throw new Error("the fixture has no shelter_west");
        lv.stamps = [{ ...west, rot }];
        lv.terrain = terrain;
        expect(built(plan).get("shelter_west"), `${String(terrain[0]?.op)} ${String(rot)}`).toEqual(
          alone(plan),
        );
      }
  });
});

describe("a path is one path wherever it sits in the design and however often it is copied", () => {
  /** The beam laid along a path with one right-angle bend (its own joint at the bend). */
  const L = (): AssemblyPart => ({
    op: "along",
    id: "beam",
    piece: "beam",
    y: 0,
    path: [
      [-2, 0],
      [2, 0],
      [2, 3],
    ],
  });
  const flickers = (l: string[]): string[] => l.filter((f) => f.startsWith("flicker"));
  const cases: Array<[string, AssemblyPart[], Array<readonly [string, AssemblyPart[]]>]> = [
    ["under a use", [{ op: "use", id: "one", assembly: "L" }], [["L", [L()]]]],
    [
      "under a use two deep",
      [{ op: "use", id: "outer", assembly: "L1" }],
      [
        ["L1", [{ op: "use", id: "inner", assembly: "L" }]],
        ["L", [L()]],
      ],
    ],
    ["under a mirror", [{ op: "mirror", id: "pair", axis: "x", line: 3, parts: [L()] }], []],
    ["under a grid", [{ op: "grid", id: "row", step: [7, 0], counts: [2, 1], parts: [L()] }], []],
    [
      "under a grid with a written role",
      [{ op: "grid", id: "row", role: "member", step: [7, 0], counts: [2, 1], parts: [L()] }],
      [],
    ],
    ["under a ring", [{ op: "ring", id: "round", centre: [0, -4], count: 3, parts: [L()] }], []],
  ];
  for (const [name, parts, others] of cases)
    it(`${name}: no flicker at its own joints, placed at every turn as alone`, () => {
      const plan = placed(parts, [0, 90, 180, 270], others, 26);
      const own = alone(plan);
      expect(flickers(own)).toEqual([]);
      for (const [id, found] of built(plan)) expect([id, found]).toEqual([id, own]);
    });

  it("copies overlapping each other: each copy's joints spared, the overlaps between copies read", () => {
    // two copies of the path a tile apart, by a grid with a written role (one group for both), and as two parts
    const copied = placed(
      [{ op: "grid", id: "row", role: "member", step: [1, 0], counts: [2, 1], parts: [L()] }],
      [0, 90],
      [],
      16,
    );
    const shifted = { ...L(), id: "beam_b" } as AssemblyPart & { path: Array<readonly [number, number]> };
    shifted.path = shifted.path.map(([x, z]) => [x + 1, z] as const);
    const written = placed([L(), shifted], [0], [], 16);
    const own = alone(copied);
    expect(flickers(own).length).toBe(1);
    // (the same count of pairs as the two paths written apart: only pairs between the two paths)
    const count = (l: string[]): string => flickers(l)[0]?.split(" ")[1] ?? "0";
    expect(count(own)).toBe(count(alone(written)));
    expect(Number(count(own))).toBeGreaterThan(0);
    for (const [id, found] of built(copied)) expect([id, found]).toEqual([id, own]);
  });

  /** What those two read before flush joints were stated (and must still). */
  const CLOSE_PAIRS = 2;
  const TWICE_PAIRS = 13;
  /** The beam laid straight, 4 tiles. */
  const straight = (): AssemblyPart => ({
    op: "along",
    id: "beam",
    piece: "beam",
    y: 0,
    path: [
      [-2, 0],
      [2, 0],
    ],
  });
  const flushCases: Array<[string, AssemblyPart[]]> = [
    [
      "a run filling a length, with the role written",
      [{ op: "run", id: "rafter", role: "member", step: [4.2, 0, 0], length: 9, parts: [straight()] }],
    ],
    [
      "a run filling a length, no role written",
      [{ op: "run", id: "rafter", step: [4.2, 0, 0], length: 9, parts: [straight()] }],
    ],
    ["a stack filling a height", [{ op: "stack", id: "pile", rise: 0.5, height: 1.3, parts: [straight()] }]],
  ];
  for (const [name, parts] of flushCases)
    it(`${name} over a path: the copy pulled flush is the operator's own joint, spared at every turn as alone`, () => {
      const plan = placed(parts, [0, 90, 180, 270], [], 16);
      const own = alone(plan);
      expect(flickers(own)).toEqual([]);
      for (const [id, found] of built(plan)) expect([id, found]).toEqual([id, own]);
      // (the operator pulled its last copy back onto the one before: the fact is stated on both copies)
      const laid = laidDesign(plan, plan.assemblies?.[0]?.id ?? "") ?? [];
      expect(laid.some((p) => p.flush?.some((f) => f.pulled))).toBe(true);
      expect(laid.some((p) => p.flush?.some((f) => !f.pulled))).toBe(true);
    });

  it("copies closer than their pieces, and one design used twice a hundredth apart: still read", () => {
    const flickerCount = (l: string[]): number => Number(flickers(l)[0]?.split(" ")[1] ?? "0");
    // a run by count stepped closer than its paths are long (no length to fill: nothing pulled flush)
    const close = placed(
      [{ op: "run", id: "rafter", role: "member", step: [3, 0, 0], count: 3, parts: [straight()] }],
      [0, 90],
      [],
      16,
    );
    const ownClose = alone(close);
    expect(flickerCount(ownClose)).toBe(CLOSE_PAIRS);
    for (const [id, found] of built(close)) expect([id, found]).toEqual([id, ownClose]);
    // the same design used twice, 0.01 apart
    const twice = placed(
      [
        { op: "use", id: "one", assembly: "L" },
        { op: "use", id: "two", assembly: "L", at: [0.01, 0, 0] },
      ],
      [0, 90],
      [["L", [L()]]],
      16,
    );
    const ownTwice = alone(twice);
    expect(flickerCount(ownTwice)).toBe(TWICE_PAIRS);
    for (const [id, found] of built(twice)) expect([id, found]).toEqual([id, ownTwice]);
  });

  it("a piece nothing laid on the path (one the joint closer adds), and a placement thinned: nothing wrongly spared", () => {
    // the bent beam as laid, and a further section of it standing between two of its sections, laid by no operator
    const plan = placed([L()], [0], [], 12);
    const laid = laidDesign(plan, plan.assemblies?.[0]?.id ?? "") ?? [];
    expect(laid.length).toBeGreaterThan(2);
    const posedOf = (q: (typeof laid)[number], dx = 0): PosedPiece => ({
      pose: {
        asset: q.piece.variant.wanted,
        geom: q.piece.variant.geom,
        x: q.x + dx,
        y: q.y,
        z: q.z,
        yaw: q.yaw,
      },
      ...(q.group ? { group: q.group } : {}),
      laid: { x: q.x + dx, y: q.y, z: q.z },
      tile: false,
    });
    const [a, b] = laid;
    if (!a || !b) throw new Error("no sections");
    const added = posedOf(a, 0.3);
    const read = inPathOrder([posedOf(a), posedOf(b), added], laid);
    expect(read.map((p) => p.section?.index)).toEqual([0, 1, undefined]);
    // (its overlaps with the sections beside it are read like any other pair, not spared as the path's joints)
    expect(flickerPairs(read).some((f) => f.a === 2 || f.b === 2)).toBe(true);
    // a placement thinned (as the map's piece cap drops pieces): every other section of the bent beam taken out
    const r = resolvePlan(plan, palettes);
    const set = realize(r, palettes);
    const lv = set.levels[0];
    if (!lv) throw new Error("no level");
    const beams = lv.placements.filter((q) => q.source.elementId === "p0" && q.asset === BEAM);
    const dropped = new Set(beams.filter((_, i) => i % 2 === 1));
    lv.placements = lv.placements.filter((q) => !dropped.has(q));
    const thinned = verifyBuild(r, set, palettes, { plan }).diagnostics.filter(
      (d) => d.code === "verify_assembly_flicker" && d.elementId === "p0",
    );
    // (the sections left are not next to each other along the path, so none of their pairs is spared as a joint:
    // whatever flickers is reported; here they no longer meet at all)
    expect(dropped.size).toBeGreaterThan(0);
    expect(thinned).toEqual([]);
  });
});
