/**
 * A building's storeys counted across the whole building (generator 8, `buildingStoreyTags`,
 * resolve/structureFaces.ts buildingStorey and storeyLayer): a volume standing on another carries on from the storeys
 * under it, so a stacked tower's stages are storey 0, 1, 2 ... from the ground up in their paste layers, not each
 * stage "storey:0" as each volume counted its own.
 */
import { describe, expect, it } from "vitest";
import { realize } from "../../../src/compile";
import type { MapPlan } from "../../../src/contracts/plan";
import type { ResolvedLevel, ResolvedStructure, ResolvedVolume } from "../../../src/contracts/resolved";
import { SIDE_STEP } from "../../../src/gen/gridGeometry";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { sideEdgeIndex, sideOrient } from "../../../src/resolve/levelGrid";
import {
  buildingStorey,
  mainVolumeId,
  structureClaims,
  volumesOf,
  volumeTag,
} from "../../../src/resolve/structureFaces";
import { townPlan } from "../../fixtures/planBuilder";

const storey = (floorTop: number): ResolvedVolume["storeys"][number] => ({
  floorTop,
  wallTop: floorTop + 2.5,
  cells: [],
  rect: { x: 0, y: 0, w: 1, h: 1 },
  footing: null,
  walls: null,
  floor: "wood_plank",
  seam: null,
});
const volume = (id: string, on: string | null, floors: number[]): ResolvedVolume => ({
  id,
  on,
  corners: "square",
  rects: [],
  storeys: floors.map(storey),
  roof: { layers: [], deck: false, broken: 0 },
});

describe("buildingStorey", () => {
  // a two-storey base, a one-storey stage on it, a two-storey crown on that; a one-storey lean-to beside the base
  const vols = [
    volume("base", null, [0.5, 3.5]),
    volume("stage", "base", [6.5]),
    volume("crown", "stage", [9.5, 12.5]),
    volume("lean", null, [0.5]),
  ];

  it("counts on from every storey of the volumes under a stacked one", () => {
    expect(buildingStorey(vols, "base", 1)).toBe(1);
    expect(buildingStorey(vols, "stage", 0)).toBe(2);
    expect(buildingStorey(vols, "crown", 0)).toBe(3);
    expect(buildingStorey(vols, "crown", 1)).toBe(4);
  });

  it("a volume on the ground counts its own", () => {
    expect(buildingStorey(vols, "lean", 0)).toBe(0);
  });
});

describe("a stacked tower's paste layers", () => {
  const tower = (generator: 7 | 8): { st: ResolvedStructure; layers: Map<string, Set<string>> } => {
    const plan: MapPlan = townPlan({
      generator,
      id: "tower",
      seed: 3,
      theme: "stone_dungeon",
      w: 20,
      h: 20,
      structures: [{ id: "spire", style: "wizard_tower", seed: 11, wings: [{ x: 7, y: 7, w: 4, h: 4 }] }],
    });
    const palettes = loadPalettes();
    const r = resolvePlan(plan, palettes);
    const st = r.levels[0]?.structures?.find((s) => s.id === "spire");
    if (!st) throw new Error("no tower");
    const vols = volumesOf(st);
    const main = mainVolumeId(vols);
    // each volume's own floor and wall pieces ("spire~s2~wall"; the main volume's "spire~wall"), by their layers
    const layers = new Map<string, Set<string>>();
    // (every level: generator 8 pastes a stage's pieces with its storey level)
    for (const p of realize(r, palettes, {}).levels.flatMap((l) => l.placements)) {
      const id = p.source.elementId ?? "";
      const v = vols.find((q) => new RegExp(`^${volumeTag(st, main, q.id)}~(floor\\d+|wall)$`).test(id));
      if (!v) continue;
      const set = layers.get(v.id) ?? new Set<string>();
      set.add(p.layer ?? "site");
      layers.set(v.id, set);
    }
    return { st, layers };
  };

  it("the tower is drawn as stacked one-storey stages", () => {
    const vols = volumesOf(tower(8).st).filter((v) => v.id !== "turret");
    expect(vols.length).toBeGreaterThanOrEqual(3);
    expect(vols.filter((v) => v.on !== null).length).toBeGreaterThanOrEqual(2);
  });

  it("generator 8: each stage is the building's storey its height makes it, 0, 1, 2 ... up the stack", () => {
    const { st, layers } = tower(8);
    const vols = volumesOf(st);
    for (const v of vols.filter((q) => q.id !== "turret")) {
      const want = v.storeys.map((_, s) => `storey:${String(buildingStorey(vols, v.id, s))}`);
      expect([...(layers.get(v.id) ?? [])].sort(), v.id).toEqual([...new Set(want)].sort());
    }
    const all = new Set([...layers.values()].flatMap((s) => [...s]));
    for (let n = 0; n < 3; n++) expect(all.has(`storey:${String(n)}`), `storey:${String(n)}`).toBe(true);
  });

  it("a storey level claims the outline of its buildings' storey for their shells", () => {
    // no storey level is built yet (U2): one stands in, the plan level's grid with a storey level's id and no structure
    const plan: MapPlan = townPlan({
      generator: 8,
      id: "tower",
      seed: 3,
      theme: "stone_dungeon",
      w: 20,
      h: 20,
      structures: [{ id: "spire", style: "wizard_tower", seed: 11, wings: [{ x: 7, y: 7, w: 4, h: 4 }] }],
    });
    const r = resolvePlan(plan, loadPalettes());
    const L = r.levels[0];
    const st = L?.structures?.[0];
    if (!L || !st) throw new Error("no tower");
    const storeyLevel: ResolvedLevel = { ...L, id: `${L.id}~s2` };
    delete storeyLevel.structures;
    // the building's storey 2: the third stage of the stack
    const vols = volumesOf(st);
    const cells = vols.flatMap((v) =>
      v.storeys.flatMap((sp, s) => (buildingStorey(vols, v.id, s) === 2 ? sp.cells : [])),
    );
    const own = new Set(cells.map(([x, y]) => `${String(x)},${String(y)}`));
    const want = new Set<string>();
    for (const [x, y] of cells)
      for (const side of ["N", "E", "S", "W"] as const) {
        const [dx, dy] = SIDE_STEP[side];
        if (!own.has(`${String(x + dx)},${String(y + dy)}`))
          want.add(
            `${sideOrient(side)}${String(sideEdgeIndex(L.bounds, x - L.bounds.x, y - L.bounds.y, side))}`,
          );
      }
    expect(want.size).toBeGreaterThan(0);
    expect(structureClaims(storeyLevel, r.levels).edges).toEqual(want);
    // (the plan level's own claims are its ground outline, not the stage's)
    expect(structureClaims(storeyLevel).edges.size).toBe(0);
  });

  it("generator 7: every stage counted its own storeys from 0", () => {
    const { st, layers } = tower(7);
    for (const v of volumesOf(st).filter((q) => q.on !== null))
      expect([...(layers.get(v.id) ?? [])], v.id).toEqual(["storey:0"]);
  });
});

describe("a keep's stacked volumes: every piece is pasted with the storey it stands in", () => {
  // a two-storey hall with a tower on it flush with its corner, a shed and a lantern, and a three-storey wing beside it
  const plan = (generator: 7 | 8): MapPlan =>
    townPlan({
      generator,
      id: "keep-tags",
      w: 26,
      h: 18,
      theme: "wood_town",
      structures: [
        {
          id: "keep",
          style: "keep",
          seed: 5,
          volumes: [
            { id: "hall", x: 4, y: 4, w: 12, h: 8, storeys: 2 },
            { id: "tower", x: 4, y: 4, w: 4, h: 4, on: "hall", storeys: 2 },
            { id: "shed", x: 12, y: 8, w: 3, h: 3, on: "hall", storeys: 1 },
            { id: "lantern", x: 5, y: 5, w: 2, h: 2, on: "tower", storeys: 1 },
            { id: "wing", x: 16, y: 4, w: 4, h: 8, storeys: 3, storeyHeight: 2 },
          ],
        },
      ],
    });

  it("generator 8: no piece tagged storey n stands wholly below that storey's floor", () => {
    const palettes = loadPalettes();
    const r = resolvePlan(plan(8), palettes);
    const st = r.levels[0]?.structures?.[0];
    if (!st) throw new Error("no keep");
    const vols = volumesOf(st);
    // the lowest floor top of each building storey
    const floorOf = new Map<number, number>();
    for (const v of vols)
      v.storeys.forEach((sp, s) => {
        const n = buildingStorey(vols, v.id, s);
        floorOf.set(n, Math.min(floorOf.get(n) ?? Infinity, sp.floorTop));
      });
    const set = realize(r, palettes, {});
    const low: string[] = [];
    for (const p of set.levels[0]?.placements ?? []) {
      const n = Number(/^storey:(\d+)$/.exec(p.layer ?? "")?.[1] ?? NaN);
      const box = set.placed.get(p)?.box;
      const floor = floorOf.get(n);
      // (a band course hangs just under its storey's floor line: a tile of slack)
      if (n > 0 && box && floor !== undefined && box.max.y < floor - 1)
        low.push(
          `${p.source.elementId ?? ""} ${p.layer ?? ""} ${box.min.y.toFixed(2)}..${box.max.y.toFixed(2)}`,
        );
    }
    expect(low).toEqual([]);
  });
});
