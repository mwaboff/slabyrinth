/**
 * Generator 8: the floating and flicker checks of an assembly's pieces on their measured shapes
 * (compile/verify/assemblies.ts: "verify_assembly_floating", "verify_assembly_flicker"), in the build and on posed
 * pieces in any frame, for pieces of any kind: the bundled fixture's and measured pieces no committed table holds (the
 * plan's own snapshots). The game's assumed tile rules are read from util/tileGrid.ts TILE_GRID_ASSUMED.
 */
import { describe, expect, it } from "vitest";
import type { Placement } from "../../../src/contracts/compiler";
import type { AssemblyPiece, MapPlan } from "../../../src/contracts/plan";
import type { Pose } from "../../../src/arrange/jointsShape";
import { realize, verifyBuild } from "../../../src/compile";
import { flickerPairs, floatingGroups, type PosedPiece } from "../../../src/compile/verify/assemblies";
import { bundledPalettes } from "../../../src/palette";
import { withPlanMeasures } from "../../../src/palette/planMeasures";
import { resolvePlan } from "../../../src/resolve";
import { TILE_GRID_ASSUMED } from "../../../src/util/tileGrid";
import { loadPlan } from "../../fixtures";
import { movePlaced } from "./placedSet";

const palettes = bundledPalettes();

/** A measured prop or tile no committed table holds: a box of `x` × `y` × `z`, its drawn shape its collider. */
function snapshot(id: string, kind: "prop" | "tile", x: number, y: number, z: number): AssemblyPiece {
  const ns = { lo: 0, hi: y, across: [-x / 2, x / 2] as const };
  const ew = { lo: 0, hi: y, across: [-z / 2, z / 2] as const };
  return {
    id,
    name: `measured ${kind} ${String(x)}x${String(y)}x${String(z)}`,
    kind,
    size: { x, y, z },
    originAt: kind === "tile" ? "minCorner" : "center",
    boundsCenter: kind === "tile" ? { x: x / 2, y: y / 2, z: z / 2 } : { x: 0, y: y / 2, z: 0 },
    visible: { min: { x: -x / 2, y: 0, z: -z / 2 }, max: { x: x / 2, y, z: z / 2 } },
    ends: { N: ns, E: ew, S: ns, W: ew },
    like: ["block", "grey"],
  };
}

const BLOCK = snapshot("abcdef01-0000-4000-8000-0000000000b1", "prop", 1, 1, 1);
const POST = snapshot("abcdef01-0000-4000-8000-0000000000b2", "prop", 0.5, 1, 0.5);
const LID = snapshot("abcdef01-0000-4000-8000-0000000000b3", "prop", 1.2, 0.2, 1.2);
const SLAB = snapshot("abcdef01-0000-4000-8000-0000000000c1", "tile", 1, 0.5, 1);
const FLAG = snapshot("abcdef01-0000-4000-8000-0000000000c2", "tile", 0.5, 0.5, 0.5);
const PIECES = { [BLOCK.id]: BLOCK, [POST.id]: POST, [LID.id]: LID, [SLAB.id]: SLAB, [FLAG.id]: FLAG };

/** A piece posed in a frame (its footprint centre and bottom at x, y, z), as the checks read it. */
const posed = (
  s: AssemblyPiece,
  x: number,
  y: number,
  z: number,
  more: Partial<PosedPiece> = {},
): PosedPiece => {
  const pose: Pose = {
    asset: s.id,
    geom: { size: s.size, originAt: s.originAt, boundsCenter: s.boundsCenter },
    x,
    y,
    z,
    yaw: 0,
  };
  return { pose, tile: s.kind === "tile", ...more };
};

const measured = <T>(run: () => T): T => withPlanMeasures({ pieces: PIECES }, run);

/** The fixture, built: its realized set and what verify says, after `seed` changes the set. */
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

  it("a part lifted off what holds it is reported once per placement it floats in, at its part", () => {
    const found = build((set) => {
      // the lintel (parts/3) lifted half a tile off its posts in the west placement
      for (const p of partOf(set, "shelter_west", "/parts/3")) movePlaced(set, p, 0, 0.5, 0);
    }).filter((d) => d.code === "verify_assembly_floating");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ severity: "warning", elementId: "shelter_west", count: 2 });
    expect(found[0]?.message).toContain("/parts/3");
    expect(found[0]?.message).toMatch(/0\.4\d tiles above what is under them/);
  });

  it("a placement lifted off the ground with nothing under it floats whole; its ground is below the lift", () => {
    const plan = loadPlan("assembly-ground");
    const west = plan.levels[0]?.stamps?.find((s) => s.id === "shelter_west");
    if (!west) throw new Error("the fixture has no shelter_west");
    west.lift = 1;
    const found = build(undefined, plan).filter((d) => d.code === "verify_assembly_floating");
    expect(found.map((d) => d.elementId)).toEqual(["shelter_west"]);
    // (a tile lift, less how far the lowest brick's drawn shape reaches below its collider)
    expect(found[0]?.message).toMatch(/^28 pieces of shelter_west .*, 0\.97 tiles above what is under them$/);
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

describe("verify_assembly_flicker", () => {
  it("reports the fixture's lintel, whose two beam sections overlap end to end with their sides in one plane", () => {
    const found = build().filter((d) => d.code === "verify_assembly_flicker");
    expect(found.map((d) => `${d.elementId ?? ""} ${d.severity} ${String(d.count)}`).sort()).toEqual([
      "shelter_east info 1",
      "shelter_west info 1",
    ]);
    expect(found[0]?.message).toContain("/parts/3");
  });

  it("two pieces with large faces in one plane flicker; set apart by more than 0.02 they do not", () => {
    measured(() => {
      const a = posed(BLOCK, 0, 0, 0);
      expect(flickerPairs([a, posed(BLOCK, 0.5, 0, 0)])).toHaveLength(1);
      expect(flickerPairs([a, posed(BLOCK, 0.5, 0.05, 0.05)])).toEqual([]);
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
      const both = { sameOverlapFlickers: true, sharedPlaneFlickers: true };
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
});
