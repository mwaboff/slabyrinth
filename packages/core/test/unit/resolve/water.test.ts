/**
 * Rivers (generator 2): a water course enters on one board edge and leaves on another, winds, and keeps off the
 * border in between; still water (pond, lake, spring) keeps its drawn course.
 */
import { describe, expect, it } from "vitest";
import { checksLine } from "../../../src/agent/checks";
import type { Area, MapPlan, Opening, TerrainOp } from "../../../src/contracts/plan";
import { CELL_FLAG } from "../../../src/contracts/resolved";
import { bundledPalettes } from "../../../src/palette";
import { checkPlayability, geometryChecks, resolvePlan } from "../../../src/resolve";
import { reviewDesign } from "../../../src/review";
import { riverCourse } from "../../../src/resolve/water";
import { loadPlan } from "../../fixtures";

const W = 40;
const H = 30;
function meadow(terrain: TerrainOp[], generator: 1 | 2 | 8 | 9 = 2): MapPlan {
  return {
    schema: "slabyrinth/plan@1",
    generator,
    id: "w",
    title: "W",
    kind: "outdoor",
    theme: "outdoor",
    seed: 5,
    links: [],
    levels: [
      {
        id: "g",
        name: "G",
        elevation: 0,
        bounds: { x: 0, y: 0, w: W, h: H },
        base: { type: "ground", material: "grass" },
        areas: [],
        openings: [],
        walls: [],
        features: [],
        terrain,
        labels: [],
      },
    ],
  };
}
const waterEdges = (p: MapPlan): Set<string> => {
  const l = resolvePlan(p, bundledPalettes()).levels[0];
  const out = new Set<string>();
  if (!l) return out;
  for (let i = 0; i < W * H; i++) {
    if (((l.cells.flags[i] as number) & CELL_FLAG.WATER) === 0) continue;
    const x = i % W;
    const y = Math.floor(i / W);
    if (x === 0) out.add("W");
    if (x === W - 1) out.add("E");
    if (y === 0) out.add("N");
    if (y === H - 1) out.add("S");
  }
  return out;
};

describe("rivers cross the map", () => {
  const brook = (id: string): TerrainOp => ({
    id,
    op: "path",
    points: [
      [10, 12],
      [20, 16],
      [28, 13],
    ],
    width: 2,
    material: "water_shallow",
  });
  it("a brook drawn inside the map is carried to two different board edges", () => {
    expect(waterEdges(meadow([brook("brook")])).size).toBeGreaterThanOrEqual(2);
  });
  it("a pond keeps its drawn course, and generator 1 is unchanged", () => {
    expect(waterEdges(meadow([brook("pond")])).size).toBe(0);
    expect(waterEdges(meadow([brook("brook")], 1)).size).toBe(0);
  });
  it("inner points keep off the border; a channel drawn along one edge leaves by another", () => {
    const box = { x0: 0, y0: 0, x1: W - 1, y1: H - 1 };
    const along = riverCourse(
      [
        [0, 28],
        [20, 29],
        [39, 28],
      ],
      box,
      3,
    );
    for (const p of along.slice(1, -1)) expect(p[1]).toBeLessThanOrEqual(H - 1 - 6);
    const sameEdge = riverCourse(
      [
        [5, 0],
        [20, 10],
        [30, 0],
      ],
      box,
      2,
    );
    const last = sameEdge[sameEdge.length - 1] as [number, number];
    expect(last[1] === 0).toBe(false);
  });
});

type Points = Array<[number, number]>;
const channel = (points: Points, more: Partial<Extract<TerrainOp, { op: "chasm" }>> = {}): TerrainOp => ({
  id: "water",
  op: "chasm",
  points,
  width: 3,
  depth: 1,
  floor: "water_deep",
  ...more,
});
const waterCells = (p: MapPlan): Points => {
  const flags = resolvePlan(p, bundledPalettes()).levels[0]?.cells.flags ?? [];
  return Array.from({ length: W * H }, (_, i): [number, number] => [i % W, Math.floor(i / W)]).filter(
    (_, i) => ((flags[i] ?? 0) & CELL_FLAG.WATER) !== 0,
  );
};
/** How far a cell lies from a drawn line. */
const offLine = ([x, y]: readonly [number, number], line: Points): number =>
  Math.min(
    ...line.slice(1).map((b, k) => {
      const a = line[k] as [number, number];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
    }),
  );
const told = (p: MapPlan): string[] =>
  geometryChecks(p, bundledPalettes()).flatMap((i) => (i.code === "feature_moved" ? [i.message] : []));

describe("water that does not cross the map (generator 9)", () => {
  const drawn: Array<[string, Points]> = [
    ["along the south edge", [[0, 29], [10, 26], [20, 29], [30, 26], [39, 29]]], // prettier-ignore
    ["along the north edge", [[0, 1], [39, 1]]], // prettier-ignore
    ["along the west edge", [[1, 0], [3, 12], [1, 29]]], // prettier-ignore
    ["along the east edge", [[38, 0], [36, 15], [38, 29]]], // prettier-ignore
    ["round a corner", [[0, 27], [28, 27], [37, 22], [38, 0]]], // prettier-ignore
    ["a bay, both ends on one edge", [[5, 29], [14, 15], [26, 15], [35, 29]]], // prettier-ignore
    ["a ring", [[12, 8], [26, 8], [26, 20], [12, 20], [12, 8]]], // prettier-ignore
  ];
  it.each(drawn)("%s stays where it is drawn, and nothing is told", (_, points) => {
    const p = meadow([channel(points)], 9);
    const cells = waterCells(p);
    expect(cells.length).toBeGreaterThan(60);
    // (half the channel, and the bend of its banks)
    expect(Math.max(...cells.map((c) => offLine(c, points)))).toBeLessThan(5);
    for (const [x, y] of points)
      expect(Math.min(...cells.map((c) => Math.hypot(c[0] - x, c[1] - y)))).toBeLessThan(5);
    expect(told(p)).toEqual([]);
  });

  it("the review does not call water along an edge a fault when it may be what was asked for", () => {
    const p = meadow([channel([[0, 28], [39, 28]])], 9); // prettier-ignore
    const notes = reviewDesign(p, resolvePlan(p, bundledPalettes()), bundledPalettes());
    expect(notes.find((n) => n.code === "water_on_edge")?.action).toMatch(/^fine for a shore/);
  });

  it("a river that crosses the map is laid as before, and says so when that is not where it was drawn", () => {
    const crossing: Points = [[0, 14], [15, 12], [28, 17], [39, 15]]; // prettier-ignore
    const bowed: Points = [[0, 14], [14, 28], [26, 27], [39, 14]]; // prettier-ignore
    for (const points of [crossing, bowed])
      expect(waterCells(meadow([channel(points)], 9))).toEqual(waterCells(meadow([channel(points)], 8)));
    expect(told(meadow([channel(crossing)], 9))).toEqual([]);
    expect(told(meadow([channel(bowed)], 8))).toEqual([]);
    expect(told(meadow([channel(bowed)], 9))).toEqual([
      `"water" is not laid as drawn: [14,28] is laid at [14,23], [26,27] is laid at [26,23], up to 5 cells away, as a river keeps off the map's edges between its ends.`,
    ]);
    const short: Points = [[10, 14], [20, 15]]; // prettier-ignore
    expect(told(meadow([channel(short)], 9))).toEqual([
      `"water" is not laid as drawn: it runs on to the edge at [0,14] and [39,15].`,
    ]);
    // (told whole in the edit's result, where other notes are a code and an id)
    const info = geometryChecks(meadow([channel(bowed)], 9), bundledPalettes());
    const line = checksLine({ errors: [], warnings: [], info });
    expect(line).toMatch(
      /^CHECKS: clean .*\[14,28\] is laid at \[14,23\].*Water along an edge stays as drawn/,
    );
    expect(line).not.toContain("feature_moved");
  });
});

describe("what the walk says of water (generator 9)", () => {
  const hall: Area = {
    id: "hall",
    kind: "room",
    key: "1",
    shape: { type: "rect", x: 4, y: 4, w: 6, h: 6 },
  };
  const door: Opening = { id: "door", kind: "door", between: ["hall", "@outside"], position: 0.5 };
  const pool = (more: Partial<Area>): Area => ({
    id: "pool",
    kind: "courtyard",
    key: "2",
    shape: { type: "rect", x: 0, y: 22, w: W, h: 8 },
    floor: "water_shallow",
    floorHeight: -1,
    walls: "none",
    ...more,
  });
  const asked = (p: MapPlan, areas: Area[], openings: Opening[]): string[] => {
    Object.assign(p.levels[0] ?? {}, { areas, openings });
    return checkPlayability(p, resolvePlan(p, bundledPalettes()))
      .filter((i) => i.severity !== "info")
      .map((i) => `${i.code}: ${i.message}`);
  };

  it("an area of water open along the map's edge is not walled in; one with walls round it is", () => {
    const [open, walled] = [pool({}), pool({ kind: "room", walls: "auto" })];
    expect(asked(meadow([], 9), [hall, open], [door])).toEqual([]);
    expect(asked(meadow([], 8), [hall, open], [door])[0]).toMatch(/^area_sealed/);
    expect(asked(meadow([], 9), [hall, walled], [door])[0]).toMatch(/^area_sealed/);
    // (a dry pit is no water: people are to get out of it)
    expect(asked(meadow([], 9), [hall, pool({ floor: "dirt" })], [door])[0]).toMatch(/^area_sealed/);
  });

  it("what only water cuts off names the water, and a wall in the way is not put down to it", () => {
    const far: Area = { ...hall, id: "far", key: "2", shape: { type: "rect", x: 26, y: 4, w: 8, h: 8 } };
    const out: Opening = { ...door, id: "out", between: ["far", "@outside"] };
    const river = channel([[18, 0], [18, 15], [18, 29]], { meander: 0 }); // prettier-ignore
    const road: TerrainOp = { id: "road", op: "path", points: [[0, 14], [12, 14]], width: 2, material: "dirt" }; // prettier-ignore
    const said = asked(meadow([river, road], 9), [hall, far], [door, out]);
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/can't be reached .*: the water of "water" cuts it off at \d+,\d+/);
    const shut = asked(meadow([river, road], 9), [hall, far], [door]);
    expect(shut.join()).toMatch(/area_sealed/);
    expect(shut.join()).not.toMatch(/cuts it off/);
  });

  it("a deck down in the water at the map's edge is not where people come onto the map", () => {
    // (a seed of the plan whose brook runs along the ragged south edge: its bridge there has no bank to stand on)
    const p = { ...loadPlan("hillside-v5", { generator: 9 }), seed: 2323661502 };
    const resolved = resolvePlan(p, bundledPalettes());
    expect(resolved.levels[0]?.bridges?.find((b) => b.id === "brook~b1")?.deck).toBe(-4);
    expect(checkPlayability(p, resolved).filter((i) => /cuts it off/.test(i.message))).toEqual([]);
  });
});
