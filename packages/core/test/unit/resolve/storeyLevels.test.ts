/**
 * A building's upper storeys as levels of their own (generator 8, `storeyLevels`, resolve/building/storeys.ts): one
 * level per storey index, `<level>~s<n>`, holding storey n of every building on that plan level at its own floor height,
 * a room and a ladder up from the storey below; the level lays the storey's floor (no shell floor, no fill under it),
 * the building's pieces of that storey are pasted with it, and it folds into its plan level for chunks, the paste guide,
 * estimates and every word said about it.
 */
import { describe, expect, it } from "vitest";
import { compileResolved, estimate, realize, verifyBuild } from "../../../src/compile";
import { WorldFrame } from "../../../src/compile/geometry";
import { loadOrientation } from "../../../src/palette/load";
import { CELL_FLAG, type ResolvedLevel, type ResolvedPlan } from "../../../src/contracts/resolved";
import type { Level, MapPlan } from "../../../src/contracts/plan";
import { storeyLevelOf } from "../../../src/objects/siteIds";
import { loadPalettes } from "../../../src/palette";
import { LEAST_LEVEL_GAP } from "../../../src/plan/levels";
import { resolvePlan } from "../../../src/resolve";
import { generatorProfile } from "../../../src/plan/generator";
import { floorTopOf, floorUndersideOf, LevelGrid, levelOver } from "../../../src/resolve/levelGrid";
import { buildingStorey, volumesOf } from "../../../src/resolve/structureFaces";
import { reviewDesign } from "../../../src/review";
import { outlineView } from "../../../src/text/outline";
import { loadPlan } from "../../fixtures";
import { townPlan } from "../../fixtures/planBuilder";

const palettes = loadPalettes();
const plan = (generator: 7 | 8 = 8): MapPlan => ({ ...loadPlan("upper-storeys-v1"), generator });
const resolved = resolvePlan(plan(), palettes);
const street = resolved.levels.find((l) => l.id === "g") as ResolvedLevel;
const storeyLevels = resolved.levels.filter((l) => storeyLevelOf(l.id) !== null);

/** A level of void with these areas over the fixture's board (or a square board of `size`). */
const level = (id: string, elevation: number, areas: Level["areas"], size?: number): Level => ({
  id,
  name: id,
  elevation,
  bounds: { x: 0, y: 0, w: size ?? 56, h: size ?? 30 },
  base: { type: "void" },
  areas,
  openings: [],
  walls: [],
  features: [],
  terrain: [],
  labels: [],
});

/** The floor top of building `b`'s storey `n` over each of its cells ("x,y"), from its volumes. */
function storeyTops(b: string, n: number): Map<string, number> {
  const st = street.structures?.find((s) => s.id === b);
  if (!st) throw new Error(`no building ${b}`);
  const vols = volumesOf(st);
  const out = new Map<string, number>();
  for (const v of vols)
    v.storeys.forEach((sp, s) => {
      if (buildingStorey(vols, v.id, s) === n)
        for (const [x, y] of sp.cells) out.set(`${x},${y}`, sp.floorTop);
    });
  return out;
}

/** The cells of an area of a resolved level with their floor tops. */
function roomTops(L: ResolvedLevel, areaId: string): Map<string, number> {
  const k = L.areaIds.indexOf(areaId) + 1;
  const g = new LevelGrid(L);
  const out = new Map<string, number>();
  for (let i = 0; i < L.cells.area.length; i++)
    if (L.cells.area[i] === k) {
      const x = L.bounds.x + (i % L.bounds.w);
      const y = L.bounds.y + Math.floor(i / L.bounds.w);
      out.set(`${x},${y}`, g.top(x, y));
    }
  return out;
}

/** The cells of all of building `b`'s rooms on a storey level, with their floor tops. */
function storeyRoomTops(L: ResolvedLevel, b: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const a of L.areas) if (a.building === b) for (const [k, t] of roomTops(L, a.id)) out.set(k, t);
  return new Map([...out].sort(([p], [q]) => (p < q ? -1 : 1)));
}

describe("one level per storey index, each building at its own floor", () => {
  it("generator 8: g~s1 holds the first upper storey of every building that gets one, at that building's floor", () => {
    // (the keep states 4 storeys: generator 8 builds 4, `statedStoreys`)
    expect(storeyLevels.map((l) => l.id)).toEqual(["g~s1", "g~s2", "g~s3"]);
    const s1 = storeyLevels[0] as ResolvedLevel;
    // (generator 8's `upperRooms` splits a storey into rooms "<building>~s<n>room<k>": together they are the storey)
    expect([...new Set(s1.areas.map((a) => a.building))]).toEqual(["inn", "keep", "merchant", "watch"]);
    for (const a of s1.areas) expect(a.id.startsWith(`${String(a.building)}~s1room`), a.id).toBe(true);
    for (const b of ["inn", "merchant", "keep", "watch"])
      expect(storeyRoomTops(s1, b), b).toEqual(storeyTops(b, 1));
    // the keep's top storey (its fourth) at its own floor
    expect(storeyRoomTops(storeyLevels[2] as ResolvedLevel, "keep")).toEqual(storeyTops("keep", 3));
  });

  it("a ruin, a one-storey workshop and a storey with no standing room get none", () => {
    const ids = storeyLevels.flatMap((l) => l.areas.map((a) => a.id));
    expect(ids.some((id) => id.startsWith("shell~") || id.startsWith("workshop~"))).toBe(false);
    // the watch house's attic (a knee wall half a tile high) and the inn's and merchant's: no storey 2/3 room there
    expect(ids.filter((id) => id.startsWith("watch~"))).toEqual(["watch~s1room1"]);
  });

  it("every level's elevation is its own", () => {
    const es = resolved.levels.map((l) => l.elevation);
    expect(new Set(es).size).toBe(es.length);
  });

  it("the level over a cell is asked cell by cell across storey levels, by floor top", () => {
    const grids = resolved.levels.map((l) => new LevelGrid(l, undefined, generatorProfile(8)));
    const [g, s1, s2] = ["g", "g~s1", "g~s2"].map((id) => grids.find((q) => q.level.id === id) as LevelGrid);
    if (!g || !s1 || !s2) throw new Error("levels");
    // inside the inn: storey 1 over its ground floor, storey 2 over storey 1; the lane: nothing over it
    expect(levelOver(g, grids, 6, 7)?.level.id).toBe("g~s1");
    expect(levelOver(s1, grids, 6, 7)?.level.id).toBe("g~s2");
    expect(levelOver(g, grids, 6, 15)).toBeNull();
    // the merchant's tall storey 1 (its floor at 4, walls to 7.5): no storey 2 over it, nothing over its storey 1
    expect(levelOver(s1, grids, 18, 7)).toBeNull();
    // and its ground floor's ceiling is that storey's floor underside, over the ground floor top
    expect(floorUndersideOf(s1, 18, 7) - floorTopOf(g, 18, 7)).toBeCloseTo(3, 6);
  });

  it("generator 7 builds no storey level", () => {
    expect(resolvePlan(plan(7), palettes).levels.map((l) => l.id)).toEqual(["g"]);
  });
});

describe("the way up: a ladder from the storey below", () => {
  it("each storey is reached from the one under it, its rise the building's own floor-to-floor height, never under 2.5", () => {
    for (const L of storeyLevels)
      for (const a of L.areas) {
        const n = storeyLevelOf(L.id)?.storey ?? 0;
        const b = a.building ?? "";
        const lk = resolved.links.find((l) => l.id === `${b}~s${String(n)}ladder`);
        expect(lk, a.id).toBeDefined();
        if (!lk) continue;
        expect(lk.fromLevel).toBe(n === 1 ? "g" : `g~s${String(n - 1)}`);
        expect(lk.toLevel).toBe(L.id);
        const [x, y] = lk.lowerCells[0] as [number, number];
        const below =
          n === 1 ? new LevelGrid(street).top(x, y) : (storeyTops(b, n - 1).get(`${x},${y}`) ?? NaN);
        expect(lk.rise, lk.id).toBeCloseTo((storeyTops(b, n).get(`${x},${y}`) ?? NaN) - below, 6);
        expect(lk.rise).toBeGreaterThanOrEqual(LEAST_LEVEL_GAP);
      }
  });

  it("the cells kept clear are the ladder's: its foot is a link cell nothing generated stands in, its head a stairwell", () => {
    for (const lk of resolved.links) {
      const lower = resolved.levels.find((l) => l.id === lk.fromLevel) as ResolvedLevel;
      const upper = resolved.levels.find((l) => l.id === lk.toLevel) as ResolvedLevel;
      const [x, y] = lk.lowerCells[0] as [number, number];
      const at = (L: ResolvedLevel): number =>
        L.cells.flags[(y - L.bounds.y) * L.bounds.w + (x - L.bounds.x)] ?? 0;
      expect(at(lower) & CELL_FLAG.LINK, lk.id).toBeTruthy();
      expect(at(upper) & CELL_FLAG.STAIRWELL, lk.id).toBeTruthy();
      expect(
        lower.features.filter((f) => f.at[0] === x && f.at[1] === y && f.blocking),
        lk.id,
      ).toEqual([]);
    }
  });
});

describe("the build of storey levels", () => {
  const set = realize(resolved, palettes, {});
  const placements = (id: string) => set.levels.find((l) => l.levelId === id)?.placements ?? [];

  it("the storey level lays the floor of its rooms: no shell floor of those storeys, no fill under them", () => {
    const all = set.levels.flatMap((l) => l.placements.map((p) => ({ level: l.levelId, p })));
    for (const L of storeyLevels)
      for (const a of L.areas) {
        const n = storeyLevelOf(L.id)?.storey ?? 0;
        expect(
          all.filter(({ p }) => p.source.elementId === `${a.building ?? ""}~floor${String(n)}`),
          a.id,
        ).toEqual([]);
      }
    for (const L of storeyLevels)
      expect(
        placements(L.id).filter((p) => p.role === "fill"),
        L.id,
      ).toEqual([]);
  });

  it("a building's pieces of storey n are pasted with its storey level", () => {
    expect(placements("g~s1").some((p) => p.source.elementId === "inn~wall" && p.layer === "storey:1")).toBe(
      true,
    );
    expect(
      placements("g").filter((p) => p.layer === "storey:1" && p.source.elementId?.startsWith("inn~")),
    ).toEqual([]);
  });

  it("every piece of a storey level is pasted with that storey: its floor, rooms and furniture too", () => {
    for (const L of storeyLevels) {
      const n = storeyLevelOf(L.id)?.storey ?? -1;
      const pieces = placements(L.id);
      expect(
        pieces.some((p) => p.role === "floor"),
        L.id,
      ).toBe(true);
      expect(
        pieces.some((p) => p.role === "feature"),
        L.id,
      ).toBe(true);
      expect(
        pieces.filter((p) => p.layer !== `storey:${String(n)}`).map((p) => `${p.role} ${p.layer ?? "none"}`),
        L.id,
      ).toEqual([]);
    }
  });

  it("the build says nothing generator 7 does not: no piece through a storey floor, no gap, no closed stairwell", () => {
    const at8 = verifyBuild(resolved, set, palettes).diagnostics.filter((d) => d.severity !== "info");
    expect(at8.map((d) => `${d.code}: ${d.message}`)).toEqual([]);
  });
});

describe("storey levels fold into their plan level", () => {
  it("building level g alone builds its storeys with it", () => {
    expect(resolvePlan(plan(), palettes, { levels: ["g"] }).levels.map((l) => l.id)).toEqual(
      resolved.levels.map((l) => l.id),
    );
  });

  it("chunks, the paste guide and the estimate name only plan levels", () => {
    const bundle = compileResolved(resolved, palettes, undefined, { plan: plan() });
    expect(new Set(bundle.chunks.flatMap((c) => c.levelIds))).toEqual(new Set(["g"]));
    expect(bundle.stats.perLevel.map((l) => l.levelId)).toEqual(["g"]);
    expect(bundle.instructions).not.toMatch(/~s\d/);
    expect(estimate(resolved, palettes, { plan: plan() }).perLevel.map((l) => l.levelId)).toEqual(["g"]);
  });

  it("no storey level's id, nor a storey's room or ladder, reaches what the GM and the model read", () => {
    const p = plan();
    const said: string[] = [];
    const bundle = compileResolved(resolved, palettes, undefined, { plan: p });
    for (const d of bundle.diagnostics)
      said.push(d.levelId ?? "", d.message, d.hint ?? "", d.elementId ?? "");
    for (const c of bundle.chunks) said.push(c.label, c.pasteNote);
    said.push(bundle.instructions);
    for (const d of estimate(resolved, palettes, { plan: p }).diagnostics) said.push(d.message, d.hint ?? "");
    for (const is of resolved.issues)
      said.push(is.levelId ?? "", is.message, is.hint ?? "", is.elementId ?? "");
    for (const n of reviewDesign(p, resolved, palettes)) said.push(JSON.stringify(n));
    said.push(outlineView(p, resolved));
    expect(said.filter((t) => /~s\d/.test(t))).toEqual([]);
  });
});

describe("one build is the same build", () => {
  const hash = (r: ResolvedPlan): string => r.hash;

  it("alone, after other plans and in reverse order", () => {
    const other = loadPlan("varied-street-v1", { generator: 8 });
    const a = hash(resolvePlan(plan(), palettes));
    resolvePlan(other, palettes);
    const b = hash(resolvePlan(plan(), palettes));
    const c = [plan(), other].reverse().map((q) => hash(resolvePlan(q, palettes)))[1];
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(a).toBe(resolved.hash);
  });

  it("the app's compile of a resolved plan it was sent gives the same slab", () => {
    const here = compileResolved(resolved, palettes, undefined, { plan: plan() });
    const sent = JSON.parse(JSON.stringify(resolved)) as ResolvedPlan;
    const there = compileResolved(sent, palettes, undefined, { plan: plan() });
    expect(there.chunks.map((c) => c.slab)).toEqual(here.chunks.map((c) => c.slab));
  });
});

describe("a sparse storey level over a large town (design 09 §3.2: the measurement)", () => {
  // two-storey cottages at the four corners of a 320 x 320 board: the storey level's box spans nearly the whole board,
  // its rooms a few dozen cells
  const town = (): MapPlan => {
    const corner = (id: string, x: number, y: number) => ({
      id,
      style: "cottage",
      seed: 5,
      volumes: [{ id: "main", x, y, w: 8, h: 7, storeys: 2 }],
    });
    return {
      ...plan(),
      id: "big-town",
      levels: [
        {
          ...level("g", 0, [], 320),
          base: { type: "ground", material: "grass" },
          structures: [corner("a", 4, 4), corner("b", 306, 4), corner("c", 4, 307), corner("d", 306, 307)],
        },
      ],
    };
  };

  it("is split into one bounded storey level per cluster of buildings, each named as storey 1 of the town", () => {
    // measured (U2): one storey level over the whole board cost about as much as the plan level itself (1.8 s plain,
    // 6 s with it), far over the design's 25 %; the clusters cost a few small levels
    const p = town();
    const t0 = performance.now();
    resolvePlan(p, palettes, { storeys: false });
    const t1 = performance.now();
    const r = resolvePlan(p, palettes);
    const t2 = performance.now();
    const s1 = r.levels.filter((l) => storeyLevelOf(l.id)?.storey === 1);
    // (each at its own elevation, a quarter tile apart: the levels sort by it)
    expect(s1.map((l) => l.id).sort()).toEqual(["g~s1", "g~s1b", "g~s1c", "g~s1d"]);
    for (const L of s1) {
      // (one cottage's storey a cluster: its rooms, generator 8's `upperRooms`)
      expect(new Set(L.areas.map((a) => a.building)).size, L.id).toBe(1);
      expect(L.bounds.w * L.bounds.h, L.id).toBeLessThan(200);
      expect(L.name).toBe("g, storey 1");
    }
    console.info(
      `big town: plain ${(t1 - t0).toFixed(0)} ms, with its storey levels ${(t2 - t1).toFixed(0)} ms`,
    );
    expect(t2 - t1).toBeLessThan((t1 - t0) * 3 + 2000);
  });
});

describe("what the storey stage does not take for its own", () => {
  const withLevel = (level: Level): MapPlan => {
    const p = plan();
    return { ...p, levels: [...p.levels, level] };
  };
  const room = (id: string, x: number, y: number, w: number, h: number) => ({
    id,
    kind: "room" as const,
    name: id,
    shape: { type: "rect" as const, x, y, w, h },
  });
  it("a storey whose floor a room of the plan lies at is the plan's: no storey room for it", () => {
    // the merchant's storey 1 floor top is 4: a plan level at 3.5 with a room over its footprint
    const r = resolvePlan(withLevel(level("loft", 3.5, [room("attic", 16, 5, 5, 4)])), palettes);
    const ids = r.levels.flatMap((l) => l.areas.map((a) => a.id));
    expect(ids).toContain("attic");
    expect(ids.some((id) => id.startsWith("merchant~s"))).toBe(false);
    expect(r.issues.filter((i) => i.code === "structure_invalid" && i.elementId === "merchant")).toEqual([]);
  });

  it("a storey another level's floor runs through stays closed, and a warning says the height to set", () => {
    // a deck at 5 (its floor top 5.5) inside the merchant's storey 1 (floor 4, walls to 7.5)
    const r = resolvePlan(withLevel(level("deck", 5, [room("boards", 16, 5, 5, 4)])), palettes);
    expect(r.levels.flatMap((l) => l.areas.map((a) => a.id)).some((id) => id.startsWith("merchant~s"))).toBe(
      false,
    );
    const warning = r.issues.find((i) => i.code === "structure_invalid" && i.elementId === "merchant");
    expect(warning?.severity).toBe("warning");
    expect(warning?.message).toBe(
      'building "merchant": its storey 1 (floor at 4) and any storey over it get no rooms: the floor of level deck runs through it',
    );
    expect(warning?.hint).toBe(
      "to make that level's floor this storey's floor, put it at 4 there (elevation 3.5 where it has no floorHeight; the whole level moves), or keep that level's floor out of the building's cells",
    );
  });

  // (the merchant's ground storey: floor top 0.5, walls to 3.5, storey 1's floor at 4)
  const merchantRooms = (r: ResolvedPlan): string[] =>
    r.levels.flatMap((l) => l.areas.map((a) => a.id)).filter((id) => id.startsWith("merchant~s"));
  const merchantWarning = (r: ResolvedPlan) =>
    r.issues.find((i) => i.code === "structure_invalid" && i.elementId === "merchant");

  it("a floor in the ground storey's air, over part of it, is the same mistake: warned, and no storey room over it", () => {
    // a level at 1.5 (its floor top 2) over part of the merchant's ground storey: one storey asked for at the wrong height
    const r = resolvePlan(withLevel(level("upstairs", 1.5, [room("gallery", 16, 5, 3, 4)])), palettes);
    expect(merchantRooms(r)).toEqual([]);
    const warning = merchantWarning(r);
    expect(warning?.severity).toBe("warning");
    expect(warning?.message).toBe(
      'building "merchant": its storey 1 (floor at 4) and any storey over it get no rooms: the floor of level upstairs runs through the storey under it',
    );
    expect(warning?.hint).toBe(
      "to make that level's floor this storey's floor, put it at 4 there (elevation 3.5 where it has no floorHeight; the whole level moves); keep that level's floor out of the building's cells; or, if it is meant to be inside the storey under it (a gallery), leave it: this storey and every storey over it stay empty",
    );
    // following the hint: the level at the elevation it names is the storey, with no warning and no storey room
    const moved = resolvePlan(withLevel(level("upstairs", 3.5, [room("gallery", 16, 5, 3, 4)])), palettes);
    expect(merchantWarning(moved)).toBeUndefined();
    expect(merchantRooms(moved)).toEqual([]);
    expect(moved.levels.flatMap((l) => l.areas.map((a) => a.id))).toContain("gallery");
  });

  it("a cellar under a building, a floor at its ground floor and a gallery in a one-storey hall are not it", () => {
    const before = merchantRooms(resolved);
    expect(before.length).toBeGreaterThan(0);
    for (const extra of [
      // a cellar under the merchant's house
      level("cellar", -3, [room("vault", 16, 5, 5, 4)]),
      // a floor laid at the ground storey's floor (within a quarter of it)
      level("boards", 0.25, [room("dais", 16, 5, 3, 3)]),
      // a gallery over part of the one-storey workshop (its walls to 3.5): no storey over it to double
      level("gallery", 1.5, [room("loft", 16, 20, 3, 3)]),
    ]) {
      const r = resolvePlan(withLevel(extra), palettes);
      expect(r.issues.filter((i) => i.code === "structure_invalid")).toEqual([]);
      expect(merchantRooms(r)).toEqual(before);
    }
  });
});

describe("a diagonal chain of houses (design 09 §3.2)", () => {
  it("is not joined into one storey level over the gaps between them", () => {
    const n = 10;
    const chain: MapPlan = townPlan({
      generator: 8,
      id: "diagonal-chain",
      seed: 3,
      theme: "wood_town",
      w: n * 7 + 4,
      h: n * 7 + 4,
      structures: Array.from({ length: n }, (_, k) => ({
        id: `h${String(k)}`,
        style: "cottage",
        seed: 100 + k,
        volumes: [{ id: "main", x: 2 + k * 7, y: 2 + k * 7, w: 5, h: 5, storeys: 2 }],
      })),
    });
    const r = resolvePlan(chain, palettes);
    const storey1 = r.levels.filter((l) => storeyLevelOf(l.id)?.storey === 1);
    expect(storey1.length).toBeGreaterThan(1);
    // each holds its houses' storeys in a box at most twice theirs (each house's box is its 5 × 5 and a cell round it)
    for (const l of storey1) {
      const houses = l.areas.filter((a) => a.building !== undefined).length;
      expect(l.bounds.w * l.bounds.h, l.id).toBeLessThanOrEqual(2 * houses * 7 * 7);
    }
  });
});

describe("a roof of one part of a building standing in another part's storey", () => {
  // three wizards' towers (bartizans hung on the shaft, a stair turret, a balcony ring) and a priory whose one-storey
  // nave roof leans against its three-storey belfry
  const towers = (generator: 7 | 8): MapPlan => ({ ...loadPlan("upper-storeys-towers-v1"), generator });
  const r8 = resolvePlan(towers(8), palettes);
  const ground = r8.levels.find((l) => l.id === "g") as ResolvedLevel;
  /** The storeys of a building that get rooms. */
  const roomed = (b: string): number[] =>
    r8.levels
      .filter((l) => storeyLevelOf(l.id) !== null && l.areas.some((a) => a.building === b))
      .map((l) => storeyLevelOf(l.id)?.storey ?? 0)
      .sort((p, q) => p - q);
  const built = realize(r8, palettes, {});
  /**
   * The lowest storey of building `b` that a roof piece of the build really stands in, measured on the realized
   * pieces: a piece of the roof layer whose box reaches more than a third of a tile into one of the storey's cells,
   * within its floor slab and air.
   */
  const firstRoofIn = (b: string): number => {
    const st = ground.structures?.find((s) => s.id === b);
    if (!st) throw new Error(`no building ${b}`);
    const vols = volumesOf(st);
    const hg = r8.levels.reduce((m, l) => Math.max(m, l.bounds.y + l.bounds.h), 0);
    const frame = new WorldFrame(loadOrientation().orientation, hg);
    const roofs = built.levels
      .flatMap((l) => l.placements)
      .filter((p) => p.layer === "roof" && (p.source.elementId ?? "").endsWith("~roof"))
      .filter((p) => (p.source.elementId ?? "").startsWith(`${b}~`))
      .map((p) => built.placed.get(p)?.box)
      .filter((x) => x !== undefined);
    let lowest = Infinity;
    for (const v of vols)
      v.storeys.forEach((sp, s) => {
        const n = buildingStorey(vols, v.id, s);
        if (n < 1) return;
        for (const [x, y] of sp.cells) {
          const z = frame.cellZ(y);
          const inside = roofs.some(
            (box) =>
              Math.min(box.max.x, x + 1) - Math.max(box.min.x, x) > 1 / 3 &&
              Math.min(box.max.z, z + 1) - Math.max(box.min.z, z) > 1 / 3 &&
              Math.min(box.max.y, sp.wallTop) - Math.max(box.min.y, sp.floorTop - 0.5) > 0.05,
          );
          if (inside) lowest = Math.min(lowest, n);
        }
      });
    return lowest;
  };

  it("that storey and every storey over it get no rooms; the storeys under it keep theirs", () => {
    for (const b of ["seer", "alembic", "warden"]) {
      const n = firstRoofIn(b);
      expect(n, b).toBeLessThan(Infinity);
      expect(roomed(b), b).toEqual(Array.from({ length: n - 1 }, (_, k) => k + 1));
    }
    // a lower wing's roof against a taller part stands under the taller part's storeys: they keep their rooms
    expect(firstRoofIn("priory")).toBe(Infinity);
    expect(roomed("priory")).toEqual([1, 2]);
  });

  it("a lower gabled wing beside a taller part closes nothing: its roof stands over its own cells", () => {
    // an inn stating three storeys whose drawn massing is a three-storey front and a two-storey gabled wing behind it
    // (seed 2), and a house whose volumes are a three-storey main block and a two-storey gabled wing
    const inn = townPlan({
      generator: 8,
      id: "inn-and-wing",
      seed: 7002,
      theme: "wood_town",
      w: 34,
      h: 17,
      structures: [
        {
          id: "inn",
          style: "cottage",
          use: "inn",
          seed: 2,
          front: "S",
          wings: [{ x: 4, y: 4, w: 12, h: 9 }],
          storeys: 3,
        },
        {
          id: "house",
          style: "cottage",
          seed: 9,
          front: "S",
          volumes: [
            { id: "main", x: 19, y: 4, w: 7, h: 8, storeys: 3, roof: { type: "gable" } },
            { id: "wing", x: 26, y: 5, w: 5, h: 6, storeys: 2, roof: { type: "gable" } },
          ],
        },
      ],
    });
    const r = resolvePlan(inn, palettes);
    const g = r.levels.find((l) => l.id === "g") as ResolvedLevel;
    for (const b of ["inn", "house"]) {
      const st = g.structures?.find((s) => s.id === b);
      const vols = st ? volumesOf(st) : [];
      // (each has a lower gabled part beside its three-storey one)
      expect(
        vols.some((v) => v.storeys.length === 2 && v.roof.layers[0]?.type === "gable"),
        b,
      ).toBe(true);
      expect(
        r.levels
          .filter((l) => storeyLevelOf(l.id) !== null && l.areas.some((a) => a.building === b))
          .map((l) => storeyLevelOf(l.id)?.storey)
          .sort(),
        b,
      ).toEqual([1, 2]);
    }
    // and no roof stands in any of their rooms upstairs
    const said = verifyBuild(r, realize(r, palettes, {}), palettes).diagnostics.filter(
      (d) => d.severity !== "info" && d.message.includes("~roof"),
    );
    expect(said.map((d) => d.message)).toEqual([]);
  });

  it("the build says nothing generator 7 does not: no roof in a room, no closed stairwell", () => {
    const codes = (g: 7 | 8): Set<string> => {
      const r = g === 8 ? r8 : resolvePlan(towers(g), palettes);
      return new Set(
        verifyBuild(r, realize(r, palettes, {}), palettes)
          .diagnostics.filter((d) => d.severity !== "info")
          .map((d) => d.code),
      );
    };
    const at7 = codes(7);
    expect([...codes(8)].filter((c) => !at7.has(c))).toEqual([]);
  });

  it("no bartizan's corbel hangs into the room of the storey under it (a seed whose room reached that wall)", () => {
    // the corbel under a hung volume is laid on its outer faces only, not on the face against the tower's storey
    const plan = { ...towers(8), seed: 4055616904 };
    const r = resolvePlan(plan, palettes);
    const said = verifyBuild(r, realize(r, palettes, {}), palettes).diagnostics.filter(
      (d) => d.severity !== "info" && d.message.includes("~lip"),
    );
    expect(said.map((d) => d.message)).toEqual([]);
  });

  it("a tower's balcony ring is laid round its shaft, never over another part of the tower at its height", () => {
    const warden = ground.structures?.find((s) => s.id === "warden");
    if (!warden) throw new Error("no warden");
    const vols = volumesOf(warden);
    const set = realize(r8, palettes, {});
    const ring = set.levels
      .flatMap((l) => l.placements)
      .filter((p) => p.source.elementId === "warden~balcony" && p.role === "floor");
    expect(ring.length).toBeGreaterThan(0);
    for (const p of ring) {
      const [x, y] = p.source.cell ?? [NaN, NaN];
      const top = p.y + 0.5;
      // (a cell of a volume whose storey stands at the ring's floor: inside the tower, a room)
      const inside = vols.some((v) =>
        v.storeys.some(
          (s) =>
            s.floorTop <= top + 1e-6 &&
            s.wallTop >= top + 1 - 1e-6 &&
            s.cells.some(([a, b]) => a === x && b === y),
        ),
      );
      expect(inside, `ring floor at ${String(x)},${String(y)}`).toBe(false);
    }
  });
});

describe("a storey with no floor of its own stands nothing on it", () => {
  // a modern block of three storeys in a theme with no piece of its upper floors' material, a walkway's floor running
  // under its storey 1 (left as a gallery: the storey is closed, so the shell builds it, without a floor)
  const shop = (elevation: number): MapPlan => {
    const p = townPlan({
      generator: 8,
      id: "shop-walkway",
      seed: 41,
      theme: "wood_town",
      w: 22,
      h: 18,
      structures: [
        {
          id: "shop",
          style: "modern_block",
          use: "shop",
          seed: 1104,
          front: "S",
          wings: [{ x: 2, y: 4, w: 12, h: 10 }],
          storeys: 3,
        },
      ],
    });
    return { ...p, levels: [...p.levels, level("walkway", elevation, [room("deck", 4, 6, 6, 4)], 22)] };
  };
  const room = (id: string, x: number, y: number, w: number, h: number) => ({
    id,
    kind: "room" as const,
    name: id,
    shape: { type: "rect" as const, x, y, w, h },
  });

  it("no lit-window light floats where the closed storey has no floor: under it, through it or at its height", () => {
    for (const elevation of [4, 4.5, 5]) {
      const r = resolvePlan(shop(elevation), palettes);
      const floating = verifyBuild(r, realize(r, palettes, {}), palettes).diagnostics.filter(
        (d) => d.code === "verify_prop_floating",
      );
      expect(
        floating.map((d) => d.message),
        `walkway at ${String(elevation)}`,
      ).toEqual([]);
    }
  });
});
