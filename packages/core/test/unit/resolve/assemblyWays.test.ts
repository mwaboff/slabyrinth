/**
 * Generator 9 (`assemblyWays`): a placement with no claim takes what its pieces take (resolve/level/assemblies.ts,
 * arrange/walkCells.ts, resolve/playability.ts): the plan's walk goes through its gaps and ways and stops at its pieces,
 * what the plan sets on a low floor it lays stands on that floor, and it is warned about where it blocks a road or runs
 * through a wall or another design. "solid" takes every covered cell, "none" nothing.
 */
import { describe, expect, it } from "vitest";
import type {
  Assembly,
  AssemblyPart,
  AssemblyPiece,
  Feature,
  MapPlan,
  StampRef,
} from "../../../src/contracts/plan";
import { CELL_FLAG } from "../../../src/contracts/resolved";
import { bundledPalettes } from "../../../src/palette";
import { validatePlan } from "../../../src/plan";
import { planRules, resolvePlan, WalkGraph } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const palettes = bundledPalettes();
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const snap = (n: number, name: string, x: number, y: number, z: number): AssemblyPiece => ({
  id: uuid(n),
  name,
  kind: "prop",
  size: { x, y, z },
  originAt: "center",
  boundsCenter: { x: 0, y: y / 2, z: 0 },
});
const PIECES = {
  block: snap(1, "block", 1, 2.5, 0.5),
  half: snap(2, "half", 0.5, 2.5, 0.5),
  low: snap(3, "low", 1, 1, 0.5),
  panel: snap(4, "panel", 3, 2, 0.1),
  board: snap(5, "board", 1, 0.25, 1),
  arch: snap(6, "arch", 3, 3, 0.4),
  beam: snap(7, "beam", 9, 0.4, 0.4),
  crate: snap(8, "crate", 0.6, 0.6, 0.6),
};
type Vec = [number, number];
const W = 18;
const H = 14;

/** A yard of open grass with designs `a`, `b`… and their placements. */
function yard(
  designs: Record<string, AssemblyPart[] | Partial<Assembly>>,
  stamps: Array<Partial<StampRef> & { at: Vec }>,
  level: object = {},
): MapPlan {
  // prettier-ignore
  const ids = Object.keys(designs);
  return {
    schema: "slabyrinth/plan@1",
    generator: 9,
    id: "5d7c2e90-31a4-4b8f-8e62-9f0b1a3c7d11",
    title: "Yard",
    summary: "Shapes on open ground.",
    kind: "outdoor",
    seed: 7,
    theme: "wood_town",
    levels: [
      {
        id: "yard",
        name: "Yard",
        elevation: 0,
        bounds: { x: 0, y: 0, w: W, h: H },
        base: { type: "ground", material: "grass" },
        areas: [],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
        stamps: stamps.map((s, i) => ({ id: `p${i}`, assembly: ids[i] ?? ids[0], rot: 0, ...s })),
        ...level,
      },
    ],
    links: [],
    assemblies: ids.map((id) => {
      const d = designs[id];
      return {
        id,
        name: id,
        pieces: Object.fromEntries(Object.entries(PIECES).map(([k, p]) => [k, p.id])),
        ...(Array.isArray(d) ? { parts: d } : d),
      };
    }),
    pieces: Object.fromEntries(Object.values(PIECES).map((p) => [p.id, p])),
  } as unknown as MapPlan;
}

/** Does somebody get from one cell to another? */
function route(plan: MapPlan, from: Vec, to: Vec): boolean {
  const g = new WalkGraph(resolvePlan(plan, palettes));
  const cell = ([x, y]: Vec): number => y * W + x;
  return g.flood([[0, cell(from)]], { secret: true })[0]?.[cell(to)] === 1;
}
const overlaps = (plan: MapPlan): string[] =>
  validatePlan(plan, planRules(palettes))
    .issues.filter((i) => i.code === "assembly_overlaps")
    .map((i) => i.message.replace(/^.* stands over /, ""));

const NORTH: Vec = [9, 2];
const SOUTH: Vec = [9, 11];
/** Pieces side by side along x from x0 to x1 at z, their middles half a tile in. */
const wall = (x0: number, x1: number, z = 0, piece = "block"): AssemblyPart[] =>
  Array.from({ length: Math.round(x1 - x0) }, (_, i) => ({
    piece,
    at: [x0 + 0.5 + i, 0, z] as [number, number, number],
  }));
/** Right across the yard (its middle on the cell [9, 6]), with a gap from g0 to g1 and a beam over it. */
const across = (g0: number, g1: number): AssemblyPart[] => [
  ...wall(-10, -2),
  ...(g0 > -1.5 ? [{ piece: "half", at: [(g0 - 2) / 2, 0, 0] as [number, number, number] }] : []),
  { op: "run", step: [0.5, 0, 0], length: g0 + 2, parts: [{ piece: "half", at: [-1.75, 0, 0] }] },
  { op: "run", step: [-0.5, 0, 0], length: 2 - g1, parts: [{ piece: "half", at: [1.75, 0, 0] }] },
  ...wall(2, 9),
  { piece: "beam", at: [0, 2.5, 0] },
];

/** A hut 4 by 4 with a door `tall` high in its south side (0: none) on a floor a step up. */
const hut = (tall: number): AssemblyPart[] => [
  { op: "grid", step: [1, 1], counts: [4, 4], parts: [{ piece: "board", at: [-1.5, 0, -1.5] }] },
  ...wall(-2, 2, 1.75),
  ...([-1, 1] as const).map((s): AssemblyPart => ({
    op: "group",
    at: [1.75 * s, 0, 0],
    turn: 90,
    parts: wall(-1.5, 1.5),
  })),
  { piece: "block", at: [-1.5, 0, -1.75] },
  { piece: "block", at: [1.5, 0, -1.75] },
  { piece: "half", at: [-0.75, 0, -1.75] },
  { piece: "half", at: [0.75, 0, -1.75] },
  ...(tall >= 2.5
    ? []
    : [{ piece: "block", at: [0, tall === 0 ? 0 : 0.25 + tall, -1.75] as [number, number, number] }]),
];

describe("the plan's walk through a placement with no claim", () => {
  it("goes through a gap and under what is over it; not through the same wall whole, or claimed solid", () => {
    const open = across(-1, 1);
    expect(route(yard({ a: open }, [{ at: [9, 6] }]), NORTH, SOUTH)).toBe(true);
    expect(route(yard({ a: open }, [{ at: [9, 6], claim: "solid" }]), NORTH, SOUTH)).toBe(false);
    expect(route(yard({ a: across(0, 0) }, [{ at: [9, 6] }]), NORTH, SOUTH)).toBe(false);
    expect(route(yard({ a: across(0, 0) }, [{ at: [9, 6], claim: "none" }]), NORTH, SOUTH)).toBe(true);
  });

  it("finds a gap 1.0 or 1.2 wide wherever it falls on the cells, not one 0.4 wide", () => {
    for (const [wide, goes] of [
      [1, true],
      [1.2, true],
      [0.4, false],
    ] as const)
      // prettier-ignore
      for (const dx of [0, 0.25, 0.5]) {
        const plan = yard({ a: across(-wide / 2, wide / 2) }, [{ at: [9, 6], shift: [dx, 0.1] }]);
        expect(route(plan, NORTH, SOUTH), `${wide} wide, ${dx} on`).toBe(goes);
      }
  });

  it("stops at a fence thinner than a cell's side, wherever it runs", () => {
    const fence: AssemblyPart[] = [
      { op: "run", step: [2.95, 0, 0], count: 7, parts: [{ piece: "panel", at: [-8.85, 0, 0] }] },
    ];
    for (const dz of [0, 0.3, 0.5])
      expect(route(yard({ a: fence }, [{ at: [9, 6], shift: [0, dz] }]), NORTH, SOUTH), `${dz} on`).toBe(
        false,
      );
  });

  it("goes through one closed piece only where a way says so", () => {
    const parts: AssemblyPart[] = [...wall(-10, -1.4), { piece: "arch", at: [0, 0, 0] }, ...wall(1.4, 9.4)];
    const way = { from: [0, 0, -1] as [number, number, number], to: [0, 0, 1] as [number, number, number] };
    expect(route(yard({ a: parts }, [{ at: [9, 6] }]), NORTH, SOUTH)).toBe(false);
    expect(route(yard({ a: { parts, ways: [way] } }, [{ at: [9, 6] }]), NORTH, SOUTH)).toBe(true);
  });

  it("goes into a hut by its door; not without one, nor by one too low", () => {
    for (const rot of [0, 90, 180, 270] as const) {
      const at: Vec = [9, 6];
      expect(route(yard({ a: hut(2.5) }, [{ at, rot }]), [2, 2], at), `turned ${rot}`).toBe(true);
      expect(route(yard({ a: hut(0) }, [{ at, rot }]), [2, 2], at), `no door, turned ${rot}`).toBe(false);
      expect(route(yard({ a: hut(1.2) }, [{ at, rot }]), [2, 2], at), `low door, turned ${rot}`).toBe(false);
    }
  });

  it("stops at a wall made of copies end to end, and goes through where one is left out", () => {
    const section = wall(-2, 2);
    const along = [1, 5, 9, 13, 17];
    for (const dz of [0, 0.25, 0.5]) {
      const row = (xs: number[]) =>
        xs.map((x) => ({ at: [x, 6] as Vec, assembly: "a", shift: [0, dz] as const }));
      expect(route(yard({ a: section }, row(along)), NORTH, SOUTH), `whole, ${dz} on`).toBe(false);
      expect(route(yard({ a: section }, row([1, 5, 13, 17])), NORTH, SOUTH), `a gap, ${dz} on`).toBe(true);
      const down = along.slice(0, 4).map((y) => ({ at: [9, y] as Vec, assembly: "a", rot: 90 as const, shift: [dz, 0] as const })); // prettier-ignore
      expect(route(yard({ a: section }, down), [2, 6], [15, 6]), `turned, ${dz} on`).toBe(false);
    }
  });

  it("stops at a gap too narrow between two designs, not at a wider one, and uses a way beside a neighbour", () => {
    for (const [gap, goes] of [
      [0.4, false],
      [1.2, true],
    ] as const) {
      // prettier-ignore
      const [west, east] = [wall(-10, 0), wall(0, 10)];
      const plan = yard({ a: west, b: east }, [
        { at: [8, 6], shift: [0.5 - gap / 2, 0] },
        { at: [9, 6], shift: [-0.5 + gap / 2, 0] },
      ]);
      expect(route(plan, NORTH, SOUTH), `${gap} wide`).toBe(goes);
    }
    const way = { from: [0, 0, -1] as [number, number, number], to: [0, 0, 1] as [number, number, number] };
    const parts: AssemblyPart[] = [{ piece: "arch", at: [0, 0, 0] }];
    const flanked = (gate: AssemblyPart[] | Partial<Assembly>): MapPlan =>
      yard({ a: gate, b: wall(-10, -1.4), c: wall(1.4, 9.4) }, [
        { at: [9, 6] },
        { at: [9, 6] },
        { at: [9, 6] },
      ]);
    expect(route(flanked(parts), NORTH, SOUTH)).toBe(false);
    expect(route(flanked({ parts, ways: [way] }), NORTH, SOUTH)).toBe(true);
  });
});

describe("what the plan sets on a floor a placement lays", () => {
  const features = (at: Vec): { features: Feature[] } => ({
    features: [
      { id: "start", type: "spawn_point", at },
      { id: "box", type: "chest", at: [at[0], at[1] - 1] },
    ] as Feature[],
  });
  it("stands on it, at every quarter turn; on the ground beside it and under a claim of none", () => {
    for (const rot of [0, 90, 180, 270] as const) {
      const plan = yard({ a: hut(2.5) }, [{ at: [9, 6], rot }], features([9, 6]));
      const issues = validatePlan(plan, planRules(palettes)).issues.filter((i) => i.severity === "error");
      expect(
        issues.map((i) => i.message),
        `turned ${rot}`,
      ).toEqual([]);
      const [level] = resolvePlan(plan, palettes).levels;
      const ground = resolvePlan(yard({ a: hut(2.5) }, [{ at: [3, 3] }], features([14, 11])), palettes)
        .levels[0];
      const high = (l: typeof level, id: string): number =>
        l?.features.find((f) => f.id === id)?.baseHeight ?? NaN;
      for (const id of ["start", "box"]) expect(high(level, id) - high(ground, id), id).toBeCloseTo(0.25, 6);
    }
    const none = yard({ a: hut(2.5) }, [{ at: [9, 6], claim: "none" }], features([9, 6]));
    const flat = yard({ a: hut(2.5) }, [{ at: [3, 3] }], features([14, 11]));
    const base = (p: MapPlan): unknown =>
      resolvePlan(p, palettes).levels[0]?.features.map((f) => f.baseHeight);
    expect(base(none)).toEqual(base(flat));
  });

  it("is all that stands there: what is generated keeps out of it and off its doorstep", () => {
    const terrain = ["tree", "bush", "rock"].map((feature) => ({ id: feature, op: "scatter", feature, density: 0.7, minSpacing: 0 })); // prettier-ignore
    for (const seed of [1, 2, 3]) {
      const plan = { ...yard({ a: hut(2.5) }, [{ at: [9, 6] }], { terrain, ...features([9, 6]) }), seed };
      const [level] = resolvePlan(plan, palettes).levels;
      const hut4 = level?.arrangements?.find((a) => a.assembly === "a");
      // (the hut and the cell before its door)
      const kept = new Set([...(hut4?.cells ?? []), [9, 8]].map(String));
      const inside = level?.features.filter((f) => kept.has(String(f.at))).map((f) => f.id);
      expect(inside?.sort(), `seed ${seed}`).toEqual(["box", "start"]);
      expect(level?.features.length).toBeGreaterThan(30);
      expect(route(plan, SOUTH, [9, 6]) || route(plan, [9, 8], [9, 6]), `seed ${seed}`).toBe(true);
      // the cells people walk in it read as open, not as a feature's
      const flags = level?.cells.flags[7 * W + 9] ?? 0;
      expect(flags & CELL_FLAG.FEATURE).toBe(0);
    }
  });

  it("is refused where its pieces are", () => {
    const plan = yard({ a: wall(-2, 2) }, [{ at: [9, 6] }], features([9, 7]));
    const found = validatePlan(plan, planRules(palettes)).issues.filter((i) => i.code === "feature_blocked");
    expect(found.map((i) => i.message)).toEqual([
      expect.stringMatching(/taken by stamp "p0" \(an assembly placement\)/),
    ]);
  });
});

describe("assembly_overlaps, measured", () => {
  const lane = {
    terrain: [{ id: "lane", op: "path", points: [[0, 6], [17, 6]], width: 3, material: "cobble", style: "straight", sidewalk: { width: 1, material: "flagstone" } }], // prettier-ignore
  };
  it("two huts through each other, one through a wall of the plan, one on a road", () => {
    expect(overlaps(yard({ a: hut(2.5) }, [{ at: [6, 6] }, { at: [8, 7] }]))).toEqual(['stamp "p0"']);
    const walls = { walls: [{ id: "w", op: "add", points: [[9, 2], [9, 10]] }] }; // prettier-ignore
    expect(overlaps(yard({ a: hut(2.5) }, [{ at: [9, 6] }], walls))).toEqual(["a wall"]);
    expect(overlaps(yard({ a: hut(0) }, [{ at: [9, 6] }], lane))).toEqual(["a road's carriageway"]);
  });

  it("says nothing of a crate standing in a hut, two huts side by side, or an arch over a road", () => {
    const crate: AssemblyPart[] = [{ piece: "crate", at: [0, 0, 0] }];
    const inside = yard({ a: hut(2.5), b: crate }, [{ at: [9, 6] }, { at: [9, 6] }]);
    expect(overlaps(inside)).toEqual([]);
    const [house, box] = resolvePlan(inside, palettes).levels[0]?.arrangements ?? [];
    expect((box?.base ?? 0) - (house?.base ?? 0), "it stands on the hut's floor").toBeCloseTo(0.25, 6);
    expect(overlaps(yard({ a: hut(2.5) }, [{ at: [5, 6] }, { at: [9, 6] }]))).toEqual([]);
    const arch: AssemblyPart[] = [
      { op: "group", at: [-4.25, 0, 0], turn: 0, parts: [{ piece: "half", at: [0, 0, 0] }] },
      { op: "group", at: [4.25, 0, 0], turn: 0, parts: [{ piece: "half", at: [0, 0, 0] }] },
      { piece: "beam", at: [0, 2.5, 0] },
    ];
    expect(overlaps(yard({ a: arch }, [{ at: [9, 6], rot: 90 }], lane))).toEqual([]);
    expect(overlaps(yard({ a: hut(0) }, [{ at: [9, 6], claim: "none" }], lane))).toEqual([]);
  });

  /** A panel from the cell [9, 6]: its middle on the plan point (x, y), along x or (turned) along y. */
  const rail = (x: number, y: number, turned = false): AssemblyPart[] => [
    {
      op: "group",
      at: [x - 9.5, 0, 6.5 - y],
      turn: turned ? 90 : 0,
      parts: [{ piece: "panel", at: [0, 0, 0] }],
    },
  ];
  it("a rail beside a road is not on it: at the kerb, on the pavement, round a shelter there; one across it is", () => {
    // (the carriageway is rows 5 to 7, the pavement 4 and 8)
    for (const y of [8, 8.1, 8.5, 5, 4.9])
      expect(overlaps(yard({ a: rail(9, y) }, [{ at: [9, 6] }], lane)), `along ${y}`).toEqual([]);
    const shelter = [...rail(9, 8.9), ...rail(7.6, 8.1, true).concat(rail(10.4, 8.1, true)).map((p) => ({ ...p, at: [(p as { at: number[] }).at[0], 0, -3.4] })) ] as AssemblyPart[]; // prettier-ignore
    expect(overlaps(yard({ a: shelter }, [{ at: [9, 6] }], lane))).toEqual([]);
    for (const x of [9, 9.5])
      expect(overlaps(yard({ a: rail(x, 6.5, true) }, [{ at: [9, 6] }], lane)), `across at ${x}`).toEqual(["a road's carriageway"]); // prettier-ignore
  });

  it("a rail along a stair is not on it, beside it or down its middle; one across its foot is", () => {
    // (two steps at [9, 5] and [10, 5], climbed north)
    const deck = {
      terrain: [{ id: "deck", op: "platform", shape: { type: "rect", x: 6, y: 1, w: 8, h: 4 }, tiers: 1, rise: 1, material: "stone_tile", stairs: ["S"], edge: "clean" }], // prettier-ignore
    };
    for (const x of [9, 10, 11])
      expect(overlaps(yard({ a: rail(x, 6.6, true) }, [{ at: [9, 6] }], deck)), `along ${x}`).toEqual([]);
    expect(overlaps(yard({ a: rail(10, 6) }, [{ at: [9, 6] }], deck))).toEqual(["a stair or a link"]);
  });

  it("nor is one along the run of a link between levels; one across its foot is", () => {
    // (the run goes north over [7, 6], [7, 5] and [7, 4] of the ground floor)
    const found = (part: AssemblyPart[]): string[] => {
      const { assemblies, pieces } = yard({ a: part }, []);
      const plan = { ...loadPlan("multi-level-stairs"), generator: 9, assemblies, pieces } as MapPlan;
      for (const l of plan.levels)
        if (l.id === "ground") l.stamps = [{ id: "p0", assembly: "a", at: [6, 5], rot: 0 }];
      return resolvePlan(plan, palettes)
        .issues.filter((i) => i.code === "assembly_overlaps")
        .map((i) => i.message.replace(/^.* stands over /, ""));
    };
    // (from the cell [6, 5]: 3 tiles west and 1 south of the frame of `rail`)
    expect(found(rail(7 + 3, 5.5 + 1, true))).toEqual([]);
    expect(found(rail(7.5 + 3, 7 + 1))).toEqual(["a stair or a link"]);
  });
});
