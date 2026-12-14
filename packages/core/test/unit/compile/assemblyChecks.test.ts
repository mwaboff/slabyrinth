/**
 * Generator 8: the floating and flicker checks of an assembly's pieces on their measured shapes
 * (compile/verify/assemblies.ts: "verify_assembly_floating", "verify_assembly_flicker"), in the build and on posed
 * pieces in any frame, for pieces of any kind: the bundled fixture's and measured pieces no committed table holds (the
 * plan's own snapshots). The game's assumed rules are read from util/tileGrid.ts TILE_GRID_ASSUMED. What the builder
 * lays by construction is not flagged; what the model placed is, and following the hint clears it. The floating
 * reading's cost is bounded (counted readings) and it agrees with the full reading.
 */
import { describe, expect, it } from "vitest";
import type { Placement } from "../../../src/contracts/compiler";
import type { Assembly, AssemblyPiece, MapPlan } from "../../../src/contracts/plan";
import type { Pose } from "../../../src/arrange/jointsShape";
import { realize, verifyBuild } from "../../../src/compile";
import {
  assemblyFindings,
  flickerPairs,
  floatingGroups,
  type PosedPiece,
} from "../../../src/compile/verify/assemblies";
import { bundledPalettes } from "../../../src/palette";
import { forgetPairReadings, measuredSilhouette, PAIR_READINGS } from "../../../src/palette/pieceShape";
import { withPlanMeasures } from "../../../src/palette/planMeasures";
import { resolvePlan } from "../../../src/resolve";
import { ENVELOPE_BUILDS } from "../../../src/palette/silhouette";
import { createPrng } from "../../../src/util/prng";
import { TILE_GRID_ASSUMED } from "../../../src/util/tileGrid";
import { loadPlan } from "../../fixtures";
import { movePlaced } from "./placedSet";

const palettes = bundledPalettes();

/**
 * A measured prop or tile no committed table holds: a box of `x` × `y` × `z`, its drawn shape its collider grown by
 * `over` on each side (a kit tile's overhang).
 */
function snapshot(
  id: string,
  kind: "prop" | "tile",
  x: number,
  y: number,
  z: number,
  over = 0,
): AssemblyPiece {
  const ns = { lo: 0, hi: y, across: [-x / 2 - over, x / 2 + over] as const };
  const ew = { lo: 0, hi: y, across: [-z / 2 - over, z / 2 + over] as const };
  return {
    id,
    name: `measured ${kind} ${String(x)}x${String(y)}x${String(z)}`,
    kind,
    size: { x, y, z },
    originAt: kind === "tile" ? "minCorner" : "center",
    boundsCenter: kind === "tile" ? { x: x / 2, y: y / 2, z: z / 2 } : { x: 0, y: y / 2, z: 0 },
    visible: {
      min: { x: -x / 2 - over, y: 0, z: -z / 2 - over },
      max: { x: x / 2 + over, y, z: z / 2 + over },
    },
    ends: { N: ns, E: ew, S: ns, W: ew },
    like: ["block", "grey"],
  };
}

const BLOCK = snapshot("abcdef01-0000-4000-8000-0000000000b1", "prop", 1, 1, 1);
const POST = snapshot("abcdef01-0000-4000-8000-0000000000b2", "prop", 0.5, 1, 0.5);
const LID = snapshot("abcdef01-0000-4000-8000-0000000000b3", "prop", 1.2, 0.2, 1.2);
const BEAM = snapshot("abcdef01-0000-4000-8000-0000000000b4", "prop", 2, 0.5, 0.5);
const SLAB = snapshot("abcdef01-0000-4000-8000-0000000000c1", "tile", 1, 0.5, 1);
const FLAG = snapshot("abcdef01-0000-4000-8000-0000000000c2", "tile", 0.5, 0.5, 0.5);
const KIT = snapshot("abcdef01-0000-4000-8000-0000000000c3", "tile", 1, 2, 0.5, 0.1);
const PIECES = Object.fromEntries([BLOCK, POST, LID, BEAM, SLAB, FLAG, KIT].map((s) => [s.id, s]));

/** A piece posed in a frame (its footprint centre and bottom at x, y, z), as the checks read it. */
const posed = (
  s: AssemblyPiece,
  x: number,
  y: number,
  z: number,
  more: Partial<PosedPiece> = {},
  yaw = 0,
): PosedPiece => {
  const pose: Pose = {
    asset: s.id,
    geom: { size: s.size, originAt: s.originAt, boundsCenter: s.boundsCenter },
    x,
    y,
    z,
    yaw,
  };
  return { pose, tile: s.kind === "tile", ...more };
};

const measured = <T>(run: () => T): T => withPlanMeasures({ pieces: PIECES }, run);

/** The floating hints, as signed. */
const PLAIN_HINT =
  "Rest the part on what is below or sink it into it; mark it apart if it hangs free on purpose.";
const LIFT_HINT =
  "Lower the placement's lift until it stands on what is under it; mark its parts apart if it flies or hangs free on purpose.";

/** The fixture, built: what verify says, after `seed` changes the realized set. */
function build(
  seed?: (set: ReturnType<typeof realize>) => void,
  plan: MapPlan = loadPlan("assembly-ground"),
) {
  const r = resolvePlan(plan, palettes);
  const set = realize(r, palettes);
  seed?.(set);
  return verifyBuild(r, set, palettes, { plan }).diagnostics;
}

/** The fixture's placed pieces of placement `id` whose group path starts `path`. */
const partOf = (set: ReturnType<typeof realize>, id: string, path: string): Placement[] =>
  set.levels
    .flatMap((l) => l.placements)
    .filter((p) => p.source.elementId === id && (set.groups.get(p)?.path ?? "").startsWith(path));

describe("verify_assembly_floating", () => {
  it("a sound design reports nothing floating", () => {
    expect(build().filter((d) => d.code === "verify_assembly_floating")).toEqual([]);
  });

  it("a part lifted off what holds it is reported once per placement it floats in, by the part's id", () => {
    const found = build((set) => {
      // the lintel (parts/3) lifted half a tile off its posts in the west placement
      for (const p of partOf(set, "shelter_west", "/parts/3")) movePlaced(set, p, 0, 0.5, 0);
    }).filter((d) => d.code === "verify_assembly_floating");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ severity: "warning", elementId: "shelter_west", count: 2 });
    expect(found[0]?.message).toMatch(
      /^2 pieces of shelter_west hang with nothing holding them at part "lintel", 0\.4\d? tiles above what is under them$/,
    );
  });

  it("one piece is said in the singular", () => {
    const found = build((set) => {
      for (const p of partOf(set, "shelter_west", "/parts/5")) movePlaced(set, p, 0, 0.5, 0);
    }).filter((d) => d.code === "verify_assembly_floating");
    expect(found.map((d) => d.message)).toEqual([
      expect.stringMatching(
        /^1 piece of shelter_west hangs with nothing holding it at part "crate", 0\.\d\d? tiles above what is under it$/,
      ),
    ]);
  });

  it("a placement lifted off the ground with nothing under it floats whole, and its lift is named", () => {
    const plan = loadPlan("assembly-ground");
    const west = plan.levels[0]?.stamps?.find((s) => s.id === "shelter_west");
    if (!west) throw new Error("the fixture has no shelter_west");
    west.lift = 1;
    const found = build(undefined, plan).filter((d) => d.code === "verify_assembly_floating");
    expect(found.map((d) => d.elementId)).toEqual(["shelter_west"]);
    // (a tile lift, less how far the lowest brick's drawn shape reaches below its collider)
    expect(found[0]?.message).toBe(
      "shelter_west hangs whole with nothing holding it, 0.97 tiles above what is under it: its lift is 1",
    );
    expect(found[0]?.hint).toBe(LIFT_HINT);
  });

  it("every group that would stand on the ground but for the lift names the lift; one that would float anyway does not", () => {
    const plan = loadPlan("assembly-ground");
    const west = plan.levels[0]?.stamps?.find((s) => s.id === "shelter_west");
    const design = plan.assemblies?.[0];
    if (!west || !design) throw new Error("the fixture has no shelter_west");
    west.lift = 1;
    // two posts standing apart, the same size (a tie), and a crate up in the air touching nothing
    design.parts = [
      { id: "post_a", piece: "log", at: [-1.5, 0, 0] },
      { id: "post_b", piece: "log", at: [1.5, 0, 0] },
      { id: "high_crate", piece: "crate", at: [0, 1.5, 0] },
    ];
    delete design.meant;
    const found = build(undefined, plan).filter(
      (d) => d.code === "verify_assembly_floating" && d.elementId === "shelter_west",
    );
    const lifted = LIFT_HINT;
    const plain = PLAIN_HINT;
    // (nothing of the placement is held: every group the lift alone lifts names it)
    expect(found.map((d) => [/ at part "(\S+?)",/.exec(d.message)?.[1], d.hint]).sort()).toEqual([
      ["high_crate", plain],
      ["post_a", lifted],
      ["post_b", lifted],
    ]);
    expect(found.filter((d) => d.hint === lifted).every((d) => d.message.endsWith(": its lift is 1"))).toBe(
      true,
    );
  });

  it("a lifted placement with a loose part too: its main group names the lift, the loose part its own fault", () => {
    const plan = loadPlan("assembly-ground");
    const west = plan.levels[0]?.stamps?.find((s) => s.id === "shelter_west");
    const design = plan.assemblies?.[0];
    if (!west || !design) throw new Error("the fixture has no shelter_west");
    west.lift = 1;
    // a crate set up off to the side, touching nothing
    design.parts.push({ id: "loose_crate", piece: "crate", at: [3.5, 1.5, 0] });
    const found = build(undefined, plan).filter(
      (d) => d.code === "verify_assembly_floating" && d.elementId === "shelter_west",
    );
    // (nothing of the placement is held: the main group names the lift)
    expect(found.map((d) => [d.count, d.hint])).toEqual([
      [28, LIFT_HINT],
      [1, PLAIN_HINT],
    ]);
    expect(found[0]?.message).toMatch(
      /^28 pieces of shelter_west hang with nothing holding them at part \S+, 0\.97 tiles above what is under them: its lift is 1$/,
    );
    expect(found[1]?.message).toMatch(
      /^1 piece of shelter_west hangs with nothing holding it at part "loose_crate", /,
    );
  });

  /** The fixture with its crate part changed by `edit`, built: the west placement's floating findings. */
  const withCrate = (
    edit: (crate: Record<string, unknown>) => void,
  ): Array<{ message: string; hint: string }> => {
    const plan = loadPlan("assembly-ground");
    const crate = plan.assemblies?.[0]?.parts.find((p) => "id" in p && p.id === "crate");
    if (!crate) throw new Error("the fixture has no crate");
    edit(crate as unknown as Record<string, unknown>);
    return build(undefined, plan)
      .filter((d) => d.code === "verify_assembly_floating" && d.elementId === "shelter_west")
      .map((d) => ({ message: d.message, hint: d.hint ?? "" }));
  };

  it("following the floating hint clears it: rest the part on what is below, sink it into it, or mark it apart", () => {
    // the crate set half a tile above the paving it rests on
    const up = withCrate((c) => {
      c["at"] = [-1.1, 0.75, 0.5];
    });
    expect(up.map((f) => f.hint)).toEqual([PLAIN_HINT]);
    expect(up[0]?.message).toMatch(
      /^1 piece of shelter_west hangs with nothing holding it at part "crate", /,
    );
    // rest it on what is below (where the fixture has it), sink it into it, or mark it apart where it is
    expect(withCrate(() => undefined)).toEqual([]);
    expect(
      withCrate((c) => {
        c["at"] = [-1.1, 0.15, 0.5];
      }),
    ).toEqual([]);
    expect(
      withCrate((c) => {
        c["at"] = [-1.1, 0.75, 0.5];
        c["role"] = "apart";
      }),
    ).toEqual([]);
  });

  it("following the lift hint clears it: lower the lift, or mark the placement's parts apart", () => {
    const lifted = (lift: number, apart: boolean): Array<{ message: string; hint: string }> => {
      const plan = loadPlan("assembly-ground");
      const west = plan.levels[0]?.stamps?.find((s) => s.id === "shelter_west");
      const design = plan.assemblies?.[0];
      if (!west || !design) throw new Error("the fixture has no shelter_west");
      west.lift = lift;
      // (every part the author wrote at the top marked apart: the parts under them with no role of their own follow)
      if (apart) design.parts = design.parts.map((p) => ({ ...p, role: "apart" as const }));
      return build(undefined, plan)
        .filter((d) => d.code === "verify_assembly_floating" && d.elementId === "shelter_west")
        .map((d) => ({ message: d.message, hint: d.hint ?? "" }));
    };
    expect(lifted(1, false).map((f) => f.hint)).toEqual([LIFT_HINT]);
    expect(lifted(0, false)).toEqual([]);
    expect(lifted(1, true)).toEqual([]);
  });

  it("a lifted placement whose body something else holds: a part over the edge is its own fault, not the lift's", () => {
    measured(() => {
      const part = (k: number): Partial<PosedPiece> => ({
        group: { path: `/parts/${String(k)}`, role: "part" },
      });
      // the body lifted a tile onto another thing's deck (its box under it), one part set out past the deck's edge
      const body = [posed(BLOCK, 0, 1, 0, part(0)), posed(BLOCK, 1, 1, 0, part(0))];
      const over = posed(BLOCK, 4, 1, 0, part(1));
      const deck = { min: [-1, 0, -1] as const, max: [1.5, 1, 1] as const };
      const found = assemblyFindings(
        "stall_a",
        [...body, over],
        0,
        [{ min: [...deck.min], max: [...deck.max] }],
        {
          lift: 1,
        },
      );
      expect(found.map((f) => [f.message, f.hint])).toEqual([
        [
          // (one tile is "1 tile": every height through words.ts tilesWord)
          "1 piece of stall_a hangs with nothing holding it at part /parts/1, 1 tile above what is under it",
          PLAIN_HINT,
        ],
      ]);
      // with nothing under the body either, the lift is what lifts it all
      expect(assemblyFindings("stall_a", [...body, over], 0, [], { lift: 1 }).map((f) => f.hint)).toEqual([
        LIFT_HINT,
        LIFT_HINT,
      ]);
    });
  });

  it("reads measured pieces no table holds, and spares a group meant to hang free (apart)", () => {
    measured(() => {
      const top = posed(BLOCK, 0, 1.3, 0, { group: { path: "/parts/1", role: "part" } });
      const base = posed(BLOCK, 0, 0, 0, { group: { path: "/parts/0", role: "part" } });
      expect(floatingGroups([base, top], 0).map((g) => [g.path, g.pieces.length])).toEqual([["/parts/1", 1]]);
      // resting on it (within the float gap) it is held
      expect(floatingGroups([base, posed(BLOCK, 0, 1.04, 0)], 0)).toEqual([]);
      const free = posed(BLOCK, 0, 1.3, 0, { group: { path: "/parts/1", role: "apart" } });
      expect(floatingGroups([base, free], 0)).toEqual([]);
    });
  });

  it("another thing's piece under it holds it; in the air the largest group holds itself", () => {
    measured(() => {
      const hung = posed(BLOCK, 0, 1, 0);
      expect(floatingGroups([hung], 0)).toHaveLength(1);
      expect(floatingGroups([hung], 0, [{ min: [-1, 0, -1], max: [1, 1, 1] }])).toEqual([]);
      const body = [posed(BLOCK, 0, 3, 0), posed(BLOCK, 1, 3, 0)];
      const loose = posed(BLOCK, 4, 3, 0);
      expect(floatingGroups([...body], null)).toEqual([]);
      expect(floatingGroups([...body, loose], null).map((g) => g.pieces)).toEqual([[2]]);
    });
  });
});

describe("the floating reading's cost is bounded and its verdicts are the full reading's", () => {
  /** A bundled crate (measured, with a committed silhouette), at a pitch of one tile. */
  const CRATE = "d9dcd448-2c03-4b16-a67e-54d8f4b11a04";
  const crateGeom = {
    size: { x: 0.943, y: 0.951, z: 0.947 },
    originAt: "center" as const,
    boundsCenter: { x: 0, y: 0.4756, z: 0 },
  };
  const crate = (x: number, y: number, z: number, yaw = 0): PosedPiece => ({
    pose: { asset: CRATE, geom: crateGeom, x, y, z, yaw },
    group: { path: "/parts/0", role: "rests" },
    tile: false,
  });

  it("a 1,024-crate design in two layers is read in a handful of readings, and its repeat in none", () => {
    expect(measuredSilhouette(CRATE, crateGeom)).toBeDefined();
    const pieces: PosedPiece[] = [];
    for (let i = 0; i < 16; i++) for (let k = 0; k < 32; k++) pieces.push(crate(i, 0, k), crate(i, 0.951, k));
    // and four crates hung over it, overlapping, one floating group (the grid's pitch leaves its crates exactly the
    // float gap apart, a reading on the knife edge: the layers hold them)
    for (let k = 0; k < 4; k++) pieces.push(crate(20 + 0.9 * k, 3, 0));
    forgetPairReadings();
    const first = floatingGroups(pieces, 0);
    expect(first.map((g) => g.pieces.length)).toEqual([4]);
    expect(PAIR_READINGS.made).toBeLessThanOrEqual(8);
    // the same design placed again elsewhere: every reading is kept
    const made = PAIR_READINGS.made;
    const moved = pieces.map((p) => crate(p.pose.x + 100.5, p.pose.y + 0.25, p.pose.z + 50));
    expect(floatingGroups(moved, 0.25).map((g) => g.pieces.length)).toEqual([4]);
    expect(PAIR_READINGS.made).toBe(made);
    // turned a quarter (x east goes to south, z north to east): read again once, no more
    const turned = pieces.map((p) => crate(p.pose.z + 100, p.pose.y, -p.pose.x + 50, 90));
    expect(floatingGroups(turned, 0).map((g) => g.pieces.length)).toEqual([4]);
    expect(PAIR_READINGS.made).toBeLessThanOrEqual(2 * made);
  });

  it("1,024 crates set by hand off the ground, every pose its own, cost about a reading a crate and an envelope a turn", () => {
    const prng = createPrng(5);
    const pieces: PosedPiece[] = [];
    for (let i = 0; i < 32; i++)
      for (let k = 0; k < 32; k++)
        pieces.push(
          crate(
            i * 0.9 + prng.range(-0.05, 0.05),
            1 + prng.range(-0.02, 0.02),
            k * 0.9 + prng.range(-0.05, 0.05),
            15 * prng.int(24),
          ),
        );
    forgetPairReadings();
    const built = ENVELOPE_BUILDS.made;
    const groups = floatingGroups(pieces, 0);
    expect(groups.reduce((n, g) => n + g.pieces.length, 0)).toBe(1024);
    expect(PAIR_READINGS.made).toBeLessThanOrEqual(1024);
    // (one envelope a turn of the one piece, at most: none again once kept)
    expect(ENVELOPE_BUILDS.made - built).toBeLessThanOrEqual(24);
  });

  it("a map of many placements of one design is read as one placement is (each turn once)", () => {
    /** `n` placements, turned 0 and 90 by turns, of a design of two courses of four by five crates. */
    const map = (n: number): MapPlan => {
      const p = loadPlan("assembly-ground");
      const snap = p.pieces?.[CRATE];
      if (!snap) throw new Error("the fixture has no crate");
      p.pieces = { [CRATE]: snap };
      delete p.kits;
      p.assemblies = [
        {
          id: "crates",
          name: "Crates",
          pieces: { crate: CRATE },
          parts: [
            {
              op: "stack",
              rise: 0.951,
              count: 2,
              parts: [
                { op: "grid", step: [1, 1], counts: [4, 5], parts: [{ piece: "crate", at: [-1.5, 0, -2] }] },
              ],
            },
          ],
        },
      ];
      const L = p.levels[0];
      if (!L) throw new Error("the fixture has no level");
      L.bounds = { x: 0, y: 0, w: 10 * 6 + 2, h: Math.ceil(n / 10) * 6 + 2 };
      L.stamps = Array.from({ length: n }, (_, i) => ({
        id: `c${String(i)}`,
        assembly: "crates",
        at: [4 + (i % 10) * 6, 4 + Math.floor(i / 10) * 6] as [number, number],
        rot: i % 2 === 0 ? 0 : 90,
      }));
      return p;
    };
    const readings = (n: number): number => {
      forgetPairReadings();
      build(undefined, map(n));
      return PAIR_READINGS.made;
    };
    const thirty = readings(30);
    expect(thirty).toBeLessThanOrEqual(20);
    expect(readings(60)).toBe(thirty);
  });

  it("the settled reading and the full reading agree on a mixed case", () => {
    measured(() => {
      const pieces: PosedPiece[] = [
        // a stack on the ground, a slit in it (the top floats), crates on crates, a turned crate leaning on one
        posed(BLOCK, 0, 0, 0),
        posed(BLOCK, 0, 1.02, 0),
        posed(BLOCK, 0, 2.3, 0, { group: { path: "/parts/2", role: "part" } }),
        crate(3, 0, 0),
        crate(3, 0.951, 0),
        crate(3.9, 0.6, 0, 45),
        // hung free, apart; hung free, not apart; two touching up in the air
        posed(BLOCK, 6, 2, 0, { group: { path: "/parts/3", role: "apart" } }),
        crate(8, 2, 0),
        posed(BLOCK, 10, 4, 0),
        posed(BLOCK, 11.03, 4, 0),
        // held by another thing
        posed(BLOCK, 13, 1, 0),
      ];
      const others = [{ min: [12.5, 0, -0.5], max: [13.5, 1, 0.5] }] as const;
      const box = others.map((b) => ({
        min: [...b.min] as [number, number, number],
        max: [...b.max] as [number, number, number],
      }));
      forgetPairReadings();
      const settled = floatingGroups(pieces, 0, box);
      // (the full reading made fresh: nothing kept from the settled one)
      forgetPairReadings();
      expect(floatingGroups(pieces, 0, box, true)).toEqual(settled);
      expect(settled.map((g) => g.pieces)).toEqual([[2], [7], [8, 9]]);
      forgetPairReadings();
      const air = floatingGroups(pieces, null, box, true);
      forgetPairReadings();
      expect(floatingGroups(pieces, null, box)).toEqual(air);
    });
  });
});

describe("verify_assembly_flicker", () => {
  it("a design whose overlaps the operators made reports none (the fixture's lintel beams overlap end to end)", () => {
    expect(build().filter((d) => d.code === "verify_assembly_flicker")).toEqual([]);
  });

  it("two sections of one joined part do not flicker while TILE_GRID_ASSUMED says so; other overlaps do", () => {
    measured(() => {
      const member = { path: "/parts/0", role: "member" } as const;
      const a = posed(BEAM, 0, 0, 0, { group: member });
      const b = posed(BEAM, 1.6, 0, 0, { group: member });
      expect(TILE_GRID_ASSUMED.sectionOverlapFlickers).toBe(false);
      expect(flickerPairs([a, b])).toEqual([]);
      expect(flickerPairs([a, b], { ...TILE_GRID_ASSUMED, sectionOverlapFlickers: true })).toHaveLength(1);
      // the model's own placements keep the note: two single pieces it wrote, a grid stepped closer than its pieces
      const one = posed(BEAM, 0, 0, 0, { group: { path: "/parts/0", role: "part" } });
      const two = posed(BEAM, 1.6, 0, 0, { group: { path: "/parts/1", role: "part" } });
      expect(flickerPairs([one, two])).toHaveLength(1);
      const grid = { path: "/parts/2", role: "rests" } as const;
      expect(
        flickerPairs([posed(BLOCK, 0, 0, 0, { group: grid }), posed(BLOCK, 0.6, 0, 0, { group: grid })]),
      ).toHaveLength(1);
      // a section turned off its line is not a section
      const off = posed(BEAM, 1.6, 0, 0, { group: member }, 180);
      expect(flickerPairs([a, off])).toHaveLength(1);
    });
  });

  it("two pieces the model wrote into one member, a hair apart, are no joint: their faces along the offset flicker", () => {
    measured(() => {
      const member = { path: "/parts/0", role: "member" } as const;
      const pair = flickerPairs([
        posed(BLOCK, 0, 0, 0, { group: member }),
        posed(BLOCK, 0.01, 0, 0, { group: member }),
      ]);
      // (the top and the sides along the offset keep their planes and are spared; the ends facing along it are not)
      expect(pair.map((f) => f.face)).toEqual(["side"]);
      expect(Math.abs(pair[0]?.at[0] ?? 0)).toBeGreaterThan(0.4);
    });
  });

  it("consecutive sections of a path-following part meet at a joint the builder closes, at any turn; a model's corner does not", () => {
    measured(() => {
      const along = { path: "/parts/0", role: "member" } as const;
      // an along's two stretches meeting at a right angle: the beam along x, then the beam along z from its end
      const path = (index: number, p = "beam") => ({ section: { path: p, index, of: 3, closed: false } });
      const first = posed(BEAM, 0, 0, 0, { group: along, ...path(0) });
      const turned = posed(BEAM, 0.75, 0, 0.75, { group: along, ...path(1) }, 270);
      expect(flickerPairs([first, turned])).toEqual([]);
      // the same two not consecutive along it, on two paths, or laid as two parts the model wrote, are read as any pair
      expect(flickerPairs([first, { ...turned, ...path(2) }])).toHaveLength(1);
      expect(flickerPairs([first, { ...turned, ...path(1, "beam#1") }])).toHaveLength(1);
      const written = posed(BEAM, 0.75, 0, 0.75, { group: { path: "/parts/1", role: "part" } }, 270);
      expect(
        flickerPairs([posed(BEAM, 0, 0, 0, { group: { path: "/parts/0", role: "part" } }), written]),
      ).toHaveLength(1);
      // and under the other answer to the assumption, the path's joint is read too
      expect(
        flickerPairs([first, turned], { ...TILE_GRID_ASSUMED, sectionOverlapFlickers: true }),
      ).toHaveLength(1);
    });
  });

  it("a kit's tiles laid on their module, meeting only by their drawn overhang, do not flicker", () => {
    measured(() => {
      const a = posed(KIT, 0, 0, 0);
      expect(flickerPairs([a, posed(KIT, 1, 0, 0)])).toEqual([]);
      // off the module, overlapped, they do
      expect(flickerPairs([a, posed(KIT, 0.5, 0, 0)])).toHaveLength(1);
    });
  });

  it("following the hint (more than 0.02 off every shared plane, into the other or away) clears the note", () => {
    measured(() => {
      const a = posed(BLOCK, 0, 0, 0);
      // the pair shares its top and its north and south sides
      expect(flickerPairs([a, posed(BLOCK, 0.5, 0, 0)])).toHaveLength(1);
      expect(flickerPairs([a, posed(BLOCK, 0.5, -0.05, 0.05)])).toEqual([]);
      expect(flickerPairs([a, posed(BLOCK, 0.5, 0.05, -0.05)])).toEqual([]);
      // two different tiles' tops: one moved down a grid step
      expect(flickerPairs([posed(SLAB, 0, 0, 0), posed(FLAG, 0, 0, 0)])).toHaveLength(1);
      expect(flickerPairs([posed(SLAB, 0, 0, 0), posed(FLAG, 0, -0.25, 0)])).toEqual([]);
      // two beams the model wrote, one set back across the line
      const one = posed(BEAM, 0, 0, 0, { group: { path: "/parts/0", role: "part" } });
      expect(
        flickerPairs([one, posed(BEAM, 1.6, 0.05, 0.05, { group: { path: "/parts/1", role: "part" } })]),
      ).toEqual([]);
      // side by side, touching: their faces meet only at the edges they share
      expect(flickerPairs([a, posed(BLOCK, 1, 0, 0)])).toEqual([]);
    });
  });

  it("tops in one plane flicker where exposed; a third piece over them hides them", () => {
    measured(() => {
      const a = posed(BLOCK, 0, 0, 0);
      const inner = posed(POST, 0, 0, 0);
      expect(flickerPairs([a, inner]).map((f) => f.face)).toEqual(["top"]);
      expect(flickerPairs([a, inner, posed(LID, 0, 1, 0)]).filter((f) => f.b === 1)).toEqual([]);
    });
  });

  it("two tiles follow the game's assumed rules (TILE_GRID_ASSUMED), read from the one place they live", () => {
    measured(() => {
      const slab = posed(SLAB, 0, 0, 0);
      const flag = posed(FLAG, 0, 0, 0);
      const both = { ...TILE_GRID_ASSUMED, sameOverlapFlickers: true, sharedPlaneFlickers: true };
      // two different tiles, tops in one plane
      expect(flickerPairs([slab, flag], both)).toHaveLength(1);
      expect(flickerPairs([slab, flag], { ...both, sharedPlaneFlickers: false })).toEqual([]);
      // two of one tile overlapped in one plane
      const again = posed(SLAB, 0.5, 0, 0);
      expect(flickerPairs([slab, again], both)).toHaveLength(1);
      expect(flickerPairs([slab, again], { ...both, sameOverlapFlickers: false })).toEqual([]);
      // the default is the recorded assumption
      expect(flickerPairs([slab, again])).toEqual(flickerPairs([slab, again], TILE_GRID_ASSUMED));
    });
  });

  it("the note names the part by its id, says one pair in the singular, and states no assumption as fact", () => {
    const design: Assembly = {
      id: "plinth",
      name: "Plinth",
      pieces: { block: BLOCK.id },
      parts: [
        { id: "base", piece: "block", at: [0, 0, 0] },
        { id: "cap", piece: "block", at: [0.5, 0, 0] },
      ],
    };
    measured(() => {
      const found = assemblyFindings(
        "plinth_a",
        [
          posed(BLOCK, 0, 0, 0, { group: { path: "/parts/0#1", role: "part" } }),
          posed(BLOCK, 0.5, 0, 0, { group: { path: "/parts/1", role: "part" } }),
        ],
        0,
        [],
        { design },
      );
      expect(found.map((f) => [f.code, f.message, f.hint])).toEqual([
        [
          "verify_assembly_flicker",
          '1 pair of pieces of plinth_a has large faces in one plane closer than 0.02, which the game may draw flickering at part "base" and part "cap"',
          "Move one piece of each pair more than 0.02 off the plane of every face the two share, into the other or away from it (a tile by a grid step); where the two are copies of one part, change that part's step or rise instead.",
        ],
      ]);
    });
  });

  it("several pairs on pieces no part names end the note without a dangling 'the first'", () => {
    measured(() => {
      const found = assemblyFindings(
        "heap_a",
        [posed(BLOCK, 0, 0, 0), posed(BLOCK, 0.5, 0, 0), posed(BLOCK, 0, 0, 0.5)],
        0,
      );
      expect(found.map((f) => f.message)).toEqual([
        "3 pairs of pieces of heap_a have large faces in one plane closer than 0.02, which the game may draw flickering",
      ]);
    });
  });
});
