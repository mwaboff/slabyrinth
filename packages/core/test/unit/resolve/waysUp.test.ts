/**
 * Ways up a rise (generator 7). Measured on a 0.5.0 town on base ground: three terraces 3 tiles apart (two ragged
 * polygon height ops), a jittered dirt road climbing through them and a stairs op over each cliff; the built edge sat up
 * to 3 cells from the drawn polygon, the model put each stairs op's top end on the drawn edge, so both ends stood at one
 * height: no stair piece, two sheer 3-tile cliffs across the road, and the plan checks said "clean" (the town has no
 * areas, so no reach check ran). ragged-tiers-town-v1 is an original plan in those conditions.
 *   - stairsFindRise: a stairs op is laid across the rise it was meant for, as one straight flight;
 *   - pathWaysUp: a path that meets a rise gets a slope, steps or a ladder there, chosen by the rise, room and route;
 *   - laddersOnTallSteps: a stair edge too tall for a stair piece is built as a ladder against the face;
 *   - groundWalkCheck: the open ground is walked from where people come onto the map.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { MapPlan, Side, TerrainOp } from "../../../src/contracts/plan";
import { EDGE, type ResolvedLevel, type ResolvedPlan } from "../../../src/contracts/resolved";
import { realize } from "../../../src/compile";
import { bandOffsets } from "../../../src/gen/shapes";
import { bundledPalettes } from "../../../src/palette";
import { GENERATOR_PROFILES, type GeneratorProfile } from "../../../src/plan/generator";
import { checkPlayability, resolvePlan } from "../../../src/resolve";
import { sideEdgeIndex } from "../../../src/resolve/levelGrid";
import { WAYS_UP, wayUpKind } from "../../../src/resolve/level/waysUp";
import { loadPlan, STORED_PLANS, GENERATOR_TEST_PLANS } from "../../fixtures";

const pal = bundledPalettes();
const P7 = GENERATOR_PROFILES[7] as { -readonly [K in keyof GeneratorProfile]: GeneratorProfile[K] };
const saved = { ...P7 };
afterEach(() => Object.assign(P7, saved));

const town = (): MapPlan => loadPlan("ragged-tiers-town-v1");

/** The stair edges of a level: the lower cell, the side it climbs toward and the rise (tiles). */
function stairEdges(L: ResolvedLevel): Array<{ x: number; y: number; side: Side; rise: number }> {
  const out: Array<{ x: number; y: number; side: Side; rise: number }> = [];
  const { w, h } = L.bounds;
  for (let ly = 0; ly < h; ly++)
    for (let lx = 0; lx < w; lx++)
      for (const side of ["S", "E"] as const) {
        const e = sideEdgeIndex({ w, h }, lx, ly, side);
        const grid = side === "S" ? L.hEdges : L.vEdges;
        if (grid.kind[e] !== EDGE.STAIR) continue;
        const j = side === "S" ? (ly + 1) * w + lx : ly * w + lx + 1;
        const here = L.cells.height[ly * w + lx] as number;
        const there = L.cells.height[j] as number;
        const lowerHere = here < there;
        const [x, y] = lowerHere ? [lx, ly] : side === "S" ? [lx, ly + 1] : [lx + 1, ly];
        out.push({
          x: L.bounds.x + x,
          y: L.bounds.y + y,
          side: lowerHere ? side : side === "S" ? "N" : "W",
          rise: grid.height[e] as number,
        });
      }
  return out;
}

const warningsFor = (r: ResolvedPlan, id: string): string[] =>
  r.issues
    .filter((i) => i.severity === "warning" && i.elementId === id)
    .map((i) => `${i.code}: ${i.message}`);

describe("a stairs op finds the real rise (stairsFindRise)", () => {
  it("lays one straight flight for its whole width across the built edge, which wandered off the drawn one", () => {
    const L = resolvePlan(town(), pal).levels[0] as ResolvedLevel;
    // west_steps: from [12,40] to [12,37], width 3: the columns x 11, 12, 13
    const cols = [11, 12, 13].map((x) => stairEdges(L).filter((s) => s.x === x && s.y >= 30 && s.y <= 46));
    for (const col of cols) {
      expect(col.length).toBeGreaterThanOrEqual(3);
      expect(col.reduce((t, s) => t + s.rise, 0)).toBe(3);
      for (const s of col) expect(s.rise).toBeLessThanOrEqual(1);
    }
    // one straight band: every column steps at the same rows
    const rows = cols.map((col) => col.map((s) => s.y).join(","));
    expect(new Set(rows).size).toBe(1);
  });

  it("without the switch, both ends stand on the low ground: nothing is built and nothing is said", () => {
    P7.stairsFindRise = false;
    const r = resolvePlan(town(), pal);
    const L = r.levels[0] as ResolvedLevel;
    expect(stairEdges(L).filter((s) => s.x >= 11 && s.x <= 13 && s.y >= 30 && s.y <= 46)).toEqual([]);
    expect(warningsFor(r, "west_steps")).toEqual([]);
  });

  const flat = (extra: TerrainOp[]): MapPlan => ({
    ...town(),
    levels: [
      {
        id: "g",
        name: "Flat",
        elevation: 0,
        bounds: { x: 0, y: 0, w: 30, h: 20 },
        base: { type: "ground", material: "grass" },
        areas: [],
        openings: [],
        walls: [],
        features: [],
        labels: [],
        terrain: [{ id: "steps", op: "stairs", from: [4, 4], to: [4, 8], width: 2 }, ...extra],
      },
    ],
  });

  it("with no rise in reach it warns no_effect, naming the nearest rise and a from and to across it", () => {
    const none = resolvePlan(flat([]), pal);
    expect(warningsFor(none, "steps")).toEqual([
      expect.stringMatching(/^no_effect: .*no rise lies along its line/),
    ]);
    expect(none.issues.find((i) => i.elementId === "steps")?.hint).toMatch(/no rise lies near it/);
    const far = flat([
      {
        id: "shelf",
        op: "height",
        shape: { type: "rect", x: 16, y: 0, w: 14, h: 20 },
        set: 2,
        edge: "clean",
      },
    ]);
    const hint = resolvePlan(far, pal).issues.find((i) => i.elementId === "steps")?.hint ?? "";
    expect(hint).toMatch(/2-tile edge between 15,\d+ and 16,\d+/);
    // a cell of run per tile, the edge in the middle: 15 -> 16 -> 17
    expect(hint).toMatch(/from \[15,\d+\] and to \[17,\d+\]/);
    P7.stairsFindRise = false;
    expect(warningsFor(resolvePlan(flat([]), pal), "steps")).toEqual([]);
  });
});

describe("a path that meets a rise gets a way up (pathWaysUp)", () => {
  it("the kind follows the rise, the room and the route", () => {
    // a road with run: a cart's graded slope, 2.5 cells per tile
    expect(wayUpKind(12, 10, 1, true)).toEqual({ way: "slope", n: 8 });
    // less run: steps, a cell per tile; none: a ladder
    expect(wayUpKind(12, 5, 1, true)).toEqual({ way: "steps", n: 3 });
    expect(wayUpKind(12, 2, 1, true)).toEqual({ way: "ladder", n: 1 });
    // a foot path climbs a cliff by steps even with run for a slope, and a bank by a slope
    expect(wayUpKind(12, 10, 1, false)).toEqual({ way: "steps", n: 3 });
    expect(wayUpKind(4, 10, 1, false)).toEqual({ way: "slope", n: 2 });
    // never shorter than the ragged edge's own spread
    expect(wayUpKind(12, 10, 5, false).n).toBe(5);
  });

  it("the road climbs the lower cliff on a graded slope and the squeezed back lane on a ladder", () => {
    const r = resolvePlan(town(), pal);
    const L = r.levels[0] as ResolvedLevel;
    const slope = (L.ramps ?? []).find((p) => p.id.startsWith("road~") && p.from[1] > 30);
    expect(slope).toBeDefined();
    // a walkable grade: along the slope no step is more than half a tile, and it climbs the 3 tiles
    const hAt = (x: number, y: number): number => L.cells.height[y * L.bounds.w + x] as number;
    const [x0, y0] = slope?.from ?? [0, 0];
    const [, y1] = slope?.to ?? [0, 0];
    const dy = Math.sign(y1 - y0);
    for (let y = y0; y !== y1; y += dy) expect(Math.abs(hAt(x0, y + dy) - hAt(x0, y))).toBeLessThanOrEqual(2);
    expect(Math.abs(hAt(x0, y1) - hAt(x0, y0))).toBe(12);
    // the back lane (width 1) between the well and the barrels: one ladder up the 3-tile face
    const tall = stairEdges(L).filter((s) => s.rise > 1.25);
    expect(tall.map((s) => `${s.x},${s.y} ${s.side} ${s.rise}`)).toEqual(["9,15 N 3"]);
    // ... and nothing is cut off
    expect(checkPlayability(town(), r).filter((i) => i.code === "unreachable")).toEqual([]);
  });

  it("without the switch the road meets both cliffs as sheer drops", () => {
    P7.pathWaysUp = false;
    const L = resolvePlan(town(), pal).levels[0] as ResolvedLevel;
    expect((L.ramps ?? []).filter((p) => p.id.startsWith("road~"))).toEqual([]);
    expect(stairEdges(L).filter((s) => s.rise > 1.25)).toEqual([]);
  });
});

describe("a stair edge too tall for a stair piece is a ladder (laddersOnTallSteps)", () => {
  const ladders = (): Array<{ cell: readonly number[]; y: number }> =>
    realize(resolvePlan(town(), pal), pal)
      .levels.flatMap((l) => l.placements)
      .filter((p) => p.source.elementId === "ladder")
      .map((p) => ({ cell: p.source.cell ?? [], y: p.y }));

  it("stacks the theme's ladder in the lower cell up the 3-tile face", () => {
    const built = ladders();
    expect(built.length).toBe(2);
    for (const p of built) expect(p.cell).toEqual([9, 15]);
    expect(new Set(built.map((p) => p.y)).size).toBe(2);
  });

  it("without the switch no ladder stands there", () => {
    P7.laddersOnTallSteps = false;
    expect(ladders()).toEqual([]);
  });
});

describe("the open ground is walked from where people come onto the map (groundWalkCheck)", () => {
  const unreachable = (): Array<{ id?: string; message: string; hint: string | undefined }> => {
    const plan = town();
    return checkPlayability(plan, resolvePlan(plan, pal))
      .filter((i) => i.code === "unreachable")
      .map((i) => ({
        ...(i.elementId !== undefined ? { id: i.elementId } : {}),
        message: i.message,
        hint: i.hint,
      }));
  };

  it("without the ways up, it names the terraces cut off and a stairs op across the built edge", () => {
    P7.stairsFindRise = false;
    P7.pathWaysUp = false;
    const found = unreachable();
    expect(found.length).toBe(2);
    const middle = found.find((i) => i.message.includes('the door of "inn"'));
    expect(middle?.message).toMatch(/3-tile rise between \d+,3\d and \d+,3\d has no way up/);
    expect(middle?.hint).toMatch(/^add a stairs op from \[\d+,\d+\] to \[\d+,\d+\]/);
    expect(found.some((i) => i.message.includes('the door of "manor"'))).toBe(true);
  });

  it("is silent once the ways are built, and without the switch nothing asks", () => {
    expect(unreachable()).toEqual([]);
    P7.stairsFindRise = false;
    P7.pathWaysUp = false;
    P7.groundWalkCheck = false;
    expect(unreachable()).toEqual([]);
  });
});

describe("every stored plan at generator 7: no stairs op is left with nothing built and nothing said", () => {
  it.each([...STORED_PLANS, ...GENERATOR_TEST_PLANS])("%s", (name) => {
    const plan = loadPlan(name, { generator: 7 });
    const r = resolvePlan(plan, pal);
    const silent: string[] = [];
    plan.levels.forEach((lvl, li) => {
      const L = r.levels[li] as ResolvedLevel;
      const steps = new Set(stairEdges(L).map((s) => `${s.x},${s.y}`));
      for (const op of lvl.terrain) {
        if (op.op !== "stairs" || op.style === "ramp") continue;
        if (r.issues.some((i) => i.elementId === op.id && i.severity !== "info")) continue;
        const dx = Math.sign(op.to[0] - op.from[0]);
        const dy = Math.sign(op.to[1] - op.from[1]);
        const n = Math.abs(op.to[0] - op.from[0]) + Math.abs(op.to[1] - op.from[1]);
        const [lo, hi] = bandOffsets(op.width ?? 1);
        let built = false;
        for (let k = -WAYS_UP.reach; k <= n + WAYS_UP.reach && !built; k++)
          for (let o = lo; o <= hi && !built; o++) {
            const x = op.from[0] + dx * k + (dx === 0 ? o : 0);
            const y = op.from[1] + dy * k + (dx === 0 ? 0 : o);
            built = steps.has(`${x},${y}`);
          }
        if (!built) silent.push(`${lvl.id}/${op.id}`);
      }
    });
    expect(silent).toEqual([]);
  });
});
