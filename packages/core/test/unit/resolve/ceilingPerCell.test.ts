/**
 * The level above or below a cell, asked cell by cell (generator 8, `ceilingPerCell`, resolve/levelGrid.ts levelOver
 * and levelUnder): a level stacked over part of another is over only the cells it covers, at the height its floor
 * stands there, and a sparse level between two plan levels (a building's upper storeys, each at its own floor height)
 * is the ceiling only where it has floor. The three readers: the ceiling things are lifted under (headroomAt), what a
 * floor opening looks into, and what a piece pokes into (verify).
 */
import { describe, expect, it } from "vitest";
import { realize, verifyBuild } from "../../../src/compile";
import type { Area, Level, MapPlan, TerrainOp } from "../../../src/contracts/plan";
import { bundledPalettes, loadPalettes } from "../../../src/palette";
import { resolveView } from "../../../src/palette/view";
import { generatorProfile } from "../../../src/plan/generator";
import { resolvePlan } from "../../../src/resolve";
import { runPhase1 } from "../../../src/resolve/level";
import { ResolveLevelState } from "../../../src/resolve/level/state";
import {
  type FloorStack,
  floorUndersideOf,
  LevelGrid,
  levelOver,
  levelUnder,
} from "../../../src/resolve/levelGrid";
import { themeDefaults } from "../../../src/resolve/themes";
import { loadPlan } from "../../fixtures";

/** A synthetic level: floor where `floor` says, at the height it says (tiles over the elevation). */
function stack(
  name: string,
  elevation: number,
  floor: (x: number) => number | null,
): FloorStack & { name: string } {
  return {
    name,
    elevation,
    floorHeightAt: (x) => floor(x) ?? 0,
    hasFloorAt: (x) => floor(x) !== null,
    floorFootAt: (x) => floor(x) ?? 0,
  };
}

describe("levelOver and levelUnder, cell by cell", () => {
  // a street at 0, raised by a tile east of x = 10; a sparse storey level at 3 with floor only over x 2..7, its floor
  // a tile higher over x 5..7 (another building's storey at its own floor); a plan level at 6 over everything
  const street = stack("street", 0, (x) => (x >= 10 ? 1 : 0));
  const storeys = stack("storeys", 3, (x) => (x < 2 || x > 7 ? null : x >= 5 ? 1 : 0));
  const top = stack("top", 6, () => 0);
  const all = [street, storeys, top];
  const name = (l: { name: string } | null): string | null => l?.name ?? null;

  it("the level over a cell is the nearest floor over it there, not the next level by elevation", () => {
    expect(name(levelOver(street, all, 3, 0))).toBe("storeys");
    expect(name(levelOver(street, all, 6, 0))).toBe("storeys");
    // no storey floor over x = 0 or x = 12: the plan level above them is the ceiling
    expect(name(levelOver(street, all, 0, 0))).toBe("top");
    expect(name(levelOver(street, all, 12, 0))).toBe("top");
    expect(levelOver(top, all, 3, 0)).toBeNull();
  });

  it("the level under a cell is the nearest floor under it there", () => {
    expect(name(levelUnder(top, all, 3, 0))).toBe("storeys");
    expect(name(levelUnder(top, all, 0, 0))).toBe("street");
    expect(name(levelUnder(storeys, all, 6, 0))).toBe("street");
    expect(levelUnder(street, all, 6, 0)).toBeNull();
  });

  it("a floor standing over the cell's own floor top is not over it", () => {
    // the street raised 4 tiles at x 20 reaches past the storey level's floor there (were it to have one)
    const high = stack("high", 0, (x) => (x === 20 ? 4 : 0));
    const mid = stack("mid", 3, () => 0);
    expect(name(levelOver(high, [high, mid, top], 20, 0))).toBe("top");
    expect(name(levelOver(high, [high, mid, top], 19, 0))).toBe("mid");
  });
});

/** A room level of one rectangle (plus more areas), void around it. */
function level(id: string, elevation: number, areas: Area[], terrain: TerrainOp[] = []): Level {
  return {
    id,
    name: id,
    elevation,
    bounds: { x: 0, y: 0, w: 20, h: 10 },
    base: { type: "void" },
    areas,
    openings: [],
    walls: [],
    features: [],
    terrain,
    labels: [],
  };
}

const room = (id: string, x: number, w: number, extra: Partial<Area> = {}): Area => ({
  id,
  kind: "room",
  name: id,
  shape: { type: "rect", x, y: 0, w, h: 10 },
  ...extra,
});

/**
 * A street at 0 (raised a tile from x 14 on), a gallery at 3 stacked over x 6..13 (its floor half a tile higher over x
 * 10..13, flush: nothing under it) and a loft over x 15..17 a tile and a half up (fill under its edges, down to the
 * ground beside them, and air under its middle), and a top level at 6 over the whole street, with a shaft cut through
 * it over x 2..11.
 */
function stacked(generator: 7 | 8): MapPlan {
  return {
    schema: "slabyrinth/plan@1",
    generator,
    id: "ceiling-per-cell",
    title: "Ceiling per cell",
    kind: "dungeon",
    seed: 7,
    theme: "stone_dungeon",
    entryLevel: "street",
    levels: [
      level("street", 0, [room("lane", 0, 14), room("dais", 14, 6, { floorHeight: 1 })]),
      level("gallery", 3, [
        room("walk", 6, 4),
        room("walk_high", 10, 4, { floorHeight: 0.5 }),
        room("loft", 15, 3, { floorHeight: 1.5 }),
      ]),
      level(
        "top",
        6,
        [room("hall", 0, 20)],
        [
          {
            id: "shaft",
            op: "floor_opening",
            kind: "shaft",
            shape: { type: "rect", x: 2, y: 4, w: 10, h: 2 },
          },
        ],
      ),
    ],
    links: [],
  };
}

/** The plan's level states after phase 1, linked as resolvePlan links them. */
function states(plan: MapPlan): ResolveLevelState[] {
  const palette = resolveView(plan, bundledPalettes());
  const out = plan.levels.map(
    (_, levelIndex) =>
      new ResolveLevelState({
        plan,
        levelIndex,
        themeDefaults: (theme) => themeDefaults(theme, palette, generatorProfile(plan)),
        issues: [],
        palette,
        complex: { plainDeadEnds: 0 },
      }),
  );
  for (const s of out) runPhase1(s);
  const byElev = [...out].sort((a, b) => a.grid.level.elevation - b.grid.level.elevation);
  for (const s of out) {
    s.grid.above = byElev.find((o) => o.grid.level.elevation > s.grid.level.elevation)?.grid ?? null;
    s.grid.levels = out.map((o) => o.grid);
  }
  return out;
}

describe("the ceiling over a cell (ResolveGrid.headroomAt)", () => {
  const headroom = (generator: 7 | 8, x: number): number => {
    const street = states(stacked(generator))[0];
    if (!street) throw new Error("no street");
    return street.grid.headroomAt(x, 2);
  };

  it("generator 8: the gallery where it is, at its own floor there; the top level elsewhere", () => {
    expect(headroom(8, 7)).toBe(2.5); // gallery underside 3, street floor top 0.5
    expect(headroom(8, 11)).toBe(3); // the gallery's floor raised half a tile there: underside 3.5
    expect(headroom(8, 2)).toBe(5.5); // no gallery over it: the top level at 6
    expect(headroom(8, 14)).toBe(4.5); // the dais's floor top 1.5, no gallery floor over it: the top level at 6
  });

  it("generator 8: under a raised floor's edge the fill under it is the ceiling, under its middle its own floor", () => {
    expect(headroom(8, 16)).toBe(3); // the loft's middle: its floor 1.5 up, air under it (underside 4.5)
    expect(headroom(8, 15)).toBe(1.5); // its edge beside the gallery's void: fill down to the gallery's base (3)
  });

  it("the undersides read are where the build lays the loft's floor and fill", () => {
    // the lowest floor, fill or ledge piece of the gallery over each cell, against the finished level's reading
    const plan = stacked(8);
    const palettes = loadPalettes();
    const r = resolvePlan(plan, palettes);
    const set = realize(r, palettes, {});
    const gallery = r.levels.find((l) => l.id === "gallery");
    const built = set.levels.find((l) => l.levelId === "gallery");
    if (!gallery || !built) throw new Error("no gallery");
    const g = new LevelGrid(gallery);
    // (world z runs north: a plan cell's centre is at z = h - y - 0.5)
    const h = gallery.bounds.h;
    for (const x of [7, 11, 15, 16, 17]) {
      const y = 2;
      const bottoms = built.placements
        .filter((p) => p.role === "floor" || p.role === "fill" || p.role === "ledge")
        .map((p) => set.placed.get(p)?.box)
        .filter((b) => b !== undefined)
        .filter(
          (b) => b.min.x < x + 0.5 && b.max.x > x + 0.5 && b.min.z < h - y - 0.5 && b.max.z > h - y - 0.5,
        )
        .map((b) => b.min.y);
      expect(Math.min(...bottoms), `x ${String(x)}`).toBeCloseTo(floorUndersideOf(g, x, y), 2);
    }
  });

  it("generator 7: the next level up map-wide, at its elevation", () => {
    expect(headroom(7, 7)).toBe(2.5);
    expect(headroom(7, 11)).toBe(2.5);
    // the gallery has no floor there, and the top level above it is not asked
    expect(headroom(7, 2)).toBe(Infinity);
  });
});

describe("what a floor opening looks into", () => {
  const shaft = (generator: 7 | 8): { below?: string; floorBelow: number } => {
    const top = resolvePlan(stacked(generator), bundledPalettes()).levels.find((l) => l.id === "top");
    const fo = top?.floorOpenings?.[0];
    if (!fo) throw new Error("no opening");
    return fo;
  };

  it("generator 8: the level under each of its cells (gallery and street), so every cell looks onto floor", () => {
    // 20 cells: x 6..11 over the gallery (12), x 2..5 over the street (8)
    expect(shaft(8)).toMatchObject({ below: "gallery", floorBelow: 20 });
  });

  it("generator 7: only the next level down, whose floor lies under 12 of its 20 cells", () => {
    expect(shaft(7)).toMatchObject({ below: "gallery", floorBelow: 12 });
  });
});

describe("what a piece pokes into (verify_pokes_into_level_above)", () => {
  // a statue on a pillar of the street at 4 tiles (x 2, no gallery over it) reaches the top level's floor at 6
  const poking = (generator: 7 | 8): string[] => {
    const plan = stacked(generator);
    const street = plan.levels[0] as Level;
    street.areas.push(
      room("pillar", 2, 1, { floorHeight: 4, shape: { type: "rect", x: 2, y: 2, w: 1, h: 1 } }),
    );
    street.features.push({ id: "tall", type: "statue", at: [2, 2] });
    const palettes = loadPalettes();
    const r = resolvePlan(plan, palettes);
    const set = realize(r, palettes, {});
    // (the rooms' own walls poke into the gallery too, where its raised floor and the dais leave them short)
    return verifyBuild(r, set, palettes)
      .diagnostics.filter(
        (d) => d.code === "verify_pokes_into_level_above" && /^\d+ pieces? on level street/.test(d.message),
      )
      .map((d) => d.message);
  };

  it("generator 8 finds the pillar's pieces against the level over its own cell", () => {
    expect(poking(8).filter((m) => m.includes("floor of level top"))).toHaveLength(1);
  });

  it("generator 7 asked only the gallery, which has no floor there", () => {
    expect(poking(7).filter((m) => m.includes("floor of level top"))).toEqual([]);
  });

  it("a piece wholly above the floor over its cell stands over it, not through it", () => {
    // a moored barge's rail and fenders overhang the river beside its hull: built on its keel's level, they stand in
    // the air over the river's bed on the quay's level, never through it
    const palettes = loadPalettes();
    const r = resolvePlan(loadPlan("reed-ferry-crossing-v1", { generator: 8 }), palettes);
    const pokes = verifyBuild(r, realize(r, palettes, {}), palettes).diagnostics.filter(
      (d) => d.code === "verify_pokes_into_level_above",
    );
    expect(pokes.map((d) => d.message)).toEqual([]);
  });
});
