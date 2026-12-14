/**
 * A seeded family of shape-helper designs for the property test (shapeHelpersFamily.test.ts) and for wider runs by
 * hand: revolves on random profiles (convex, concave, S-shaped, with upright and level stretches, touching the axis at
 * either end or both) and lofts on random outlines (triangles to 32-gons, convex and not, either winding, insets that
 * lean in or out, 1 to 12 courses, with and without a top, rounded corners or not), over bundled props and tiles of
 * different proportions. Each case is one assembly placed alone on open ground, so a finding on it is its own.
 */
import type { AssemblyPart, AssemblyPiece, MapPlan } from "../../../src/contracts/plan";
import { paletteSnapshot } from "../../../src/agent/toolRun/writeAssembly";
import type { PaletteCatalog } from "../../../src/contracts/compiler";
import { createPrng, type Prng } from "../../../src/util/prng";

/** Bundled props and tiles of different proportions (all measured in the committed tables). */
export const FAMILY_PIECES = {
  stone: "4e8c2ded-fd67-4c63-890e-8c655d445d1d", // a panel 1.98 x 1.0 x 0.43
  fence: "b86102fa-7c63-461b-a1e9-6529e3495eec", // a long low panel 2.0 x 0.68 x 0.18
  banner: "4e6ea0bb-509c-4cfd-b8d1-0bcfd952b857", // a tall panel 1.22 x 3.31 x 0.37
  railing: "538f748b-19ba-496e-87df-10618a931874", // a block 1.99 x 0.99 x 0.5
  beam: "09cbc9b9-6947-449f-b971-e0d4fb2fc645", // a long thin member 2.0 x 0.16 x 0.13
  pallet: "a28a145c-9009-4f95-98e7-4dfc79bd52c9", // a flat slab 1.0 x 0.26 x 1.0
  brick: "1072c6a5-c5b0-4dab-bab8-b0ba63474b4b", // a wall tile 1 x 2 x 0.5
  brick2: "bc45f985-92aa-42de-8bea-9f5e9ed26060", // a wall tile 2 x 2 x 0.5
  gravel: "01a05c16-e23c-4d23-9b6e-c9ac81736ca2", // a floor tile 1 x 0.5 x 1
} as const;
export type FamilyKey = keyof typeof FAMILY_PIECES;

const SHELL_PROPS: FamilyKey[] = ["stone", "fence", "banner", "railing"];
const r2 = (v: number): number => Math.round(v * 100) / 100;

/** One case: its words, the part and the keys it names. */
export interface FamilyCase {
  readonly name: string;
  readonly part: AssemblyPart;
  readonly keys: readonly FamilyKey[];
}

/** A random revolve: a profile of one of the families, a prop, sometimes a band. */
function revolveCase(g: Prng, k: number): FamilyCase {
  const R = r2(1.5 + g.next() * 3.5);
  const H = r2(1 + g.next() * 4);
  const kind = g.pick(["convex", "concave", "s", "steps", "axis-start", "axis-end", "axis-both", "cone", "flare"]);
  const n = 6;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const h = r2(H * t);
    const r =
      kind === "convex"
        ? R * Math.cos((t * Math.PI) / 2) + 0.6
        : kind === "concave"
          ? R * (0.4 + 0.6 * t * t)
          : kind === "s"
            ? R * (0.75 + 0.25 * Math.sin(t * 2 * Math.PI))
            : kind === "steps"
              ? R * (i < 3 ? 1 : 0.6)
              : kind === "axis-start"
                ? R * Math.sin((t * Math.PI) / 2)
                : kind === "axis-end"
                  ? R * Math.cos((t * Math.PI) / 2)
                  : kind === "axis-both"
                    ? R * Math.sin(t * Math.PI)
                    : kind === "cone"
                      ? R * (1 - 0.7 * t)
                      : R * (0.6 + 0.4 * t);
    pts.push([r2(Math.max(0, r)), h]);
  }
  // (a level stretch where the profile steps: the same height twice)
  if (kind === "steps") pts.splice(3, 0, [r2(R * 0.6), pts[2]?.[1] ?? 0]);
  const piece = g.pick(SHELL_PROPS);
  const band = g.chance(0.25);
  const face = g.chance(0.2) ? "in" : "out";
  return {
    name: `revolve ${String(k)} ${kind} ${piece}${band ? " band" : ""} face ${face}`,
    part: {
      op: "revolve",
      id: "p",
      piece,
      centre: [0, 0],
      profile: pts,
      face,
      ...(band ? { band: "beam" } : {}),
    } as AssemblyPart,
    keys: band ? [piece, "beam"] : [piece],
  };
}

/** A random outline: a regular polygon, or one of random radii round its middle (not convex), either winding. */
function outline(g: Prng): Array<[number, number]> {
  const n = g.pick([3, 4, 5, 6, 8, 12, 32]);
  const R = 2 + g.next() * 3;
  const star = g.chance(0.35) && n >= 5;
  const pts: Array<[number, number]> = [];
  const turn0 = g.next() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const a = turn0 + (i / n) * Math.PI * 2;
    const r = star ? R * (i % 2 === 0 ? 1 : 0.6 + g.next() * 0.3) : R;
    pts.push([r2(r * Math.cos(a)), r2(r * Math.sin(a))]);
  }
  return g.chance(0.5) ? pts.reverse() : pts;
}

/** A random loft of props: an outline, 1 to 12 courses leaning in or out, sometimes rounded, a top, a band. */
function loftCase(g: Prng, k: number): FamilyCase {
  const courses = g.range(1, 12);
  const step = r2(g.next() * 0.3);
  const leanIn = g.chance(0.7);
  const insets = Array.from({ length: courses }, (_, i) => r2((leanIn ? i : courses - 1 - i) * step));
  const piece = g.pick(SHELL_PROPS);
  const top = g.chance(0.4);
  const corner = g.chance(0.5) ? r2(g.next() * 1.5) : undefined;
  return {
    name: `loft ${String(k)} ${courses} courses ${leanIn ? "in" : "out"} ${String(step)} ${piece}${top ? " top" : ""}`,
    part: {
      op: "loft",
      id: "p",
      piece,
      outline: { points: outline(g), ...(corner !== undefined ? { corner } : {}) },
      courses: insets,
      ...(top ? { top: "pallet" } : {}),
    } as AssemblyPart,
    keys: top ? [piece, "pallet"] : [piece],
  };
}

/** A random loft of tiles: a rectangle or an L on the half-tile grid, 1 to 3 courses, sometimes a tile top. */
function tileCase(g: Prng, k: number): FamilyCase {
  const piece = g.pick<FamilyKey>(["brick", "brick2"]);
  const w = g.range(4, 12) / 2 + 2;
  const d = g.range(4, 10) / 2 + 2;
  const L = g.chance(0.4);
  const pts: Array<[number, number]> = L
    ? [
        [0, 0],
        [w, 0],
        [w, d / 2],
        [w / 2, d / 2],
        [w / 2, d],
        [0, d],
      ]
    : [
        [0, 0],
        [w, 0],
        [w, d],
        [0, d],
      ];
  const top = g.chance(0.3);
  return {
    name: `tile loft ${String(k)} ${L ? "L" : "rect"} ${String(w)}x${String(d)} ${piece}${top ? " top" : ""}`,
    part: {
      op: "loft",
      id: "p",
      piece,
      at: [r2(-w / 2), r2(-d / 2)],
      outline: { points: g.chance(0.5) ? pts.reverse() : pts },
      courses: Array.from({ length: g.range(1, 3) }, () => 0),
      ...(top ? { top: "gravel" } : {}),
    } as AssemblyPart,
    keys: top ? [piece, "gravel"] : [piece],
  };
}

/** `count` cases from `seed`: revolves, prop lofts and tile lofts in turn. */
export function familyCases(seed: number, count: number): FamilyCase[] {
  const g = createPrng(seed);
  return Array.from({ length: count }, (_, k) =>
    k % 3 === 0 ? revolveCase(g, k) : k % 3 === 1 ? loftCase(g, k) : tileCase(g, k),
  );
}

/** A plan placing one case alone on open ground (generator 8, bundled pieces only). */
export function familyPlan(c: FamilyCase, palettes: PaletteCatalog): MapPlan {
  const pieces: Record<string, AssemblyPiece> = {};
  for (const key of c.keys) {
    const s = paletteSnapshot(palettes, FAMILY_PIECES[key]);
    if (s === null) throw new Error(`no snapshot for ${key}`);
    pieces[s.id] = s;
  }
  return {
    schema: "slabyrinth/plan@1",
    generator: 8,
    id: "5d7c2e90-31a4-4b8f-8e62-9f0b1a3c7d77",
    title: "Family",
    summary: "one shape",
    kind: "outdoor",
    seed: 4242,
    theme: "wood_town",
    levels: [
      {
        id: "court",
        name: "Court",
        elevation: 0,
        bounds: { x: 0, y: 0, w: 24, h: 24 },
        base: { type: "ground", material: "grass" },
        areas: [],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
        stamps: [{ id: "s0", assembly: "a0", at: [12, 12], rot: 0 }],
      },
    ],
    links: [],
    assemblies: [
      {
        id: "a0",
        name: c.name.slice(0, 60),
        pieces: Object.fromEntries(c.keys.map((k) => [k, FAMILY_PIECES[k]])),
        parts: [c.part],
      },
    ],
    pieces,
  } as unknown as MapPlan;
}
