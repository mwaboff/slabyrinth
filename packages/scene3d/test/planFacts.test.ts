/**
 * The checks' plan facts read the build through core's own walks (the world frame and its inverse, the side steps,
 * resolvedLinkCells), so they agree with core under either row convention.
 */
import { WorldFrame, loadOrientation, loadPalettes, resolvedLinkCells } from "@slabyrinth/core";
import { describe, expect, it } from "vitest";
import { boxMeshSource, pieceLookup, planFacts, sceneFromBuild } from "../src/index";
import { buildPlan, fixturePlan } from "./helpers";

describe("plan facts", () => {
  it.each([true, false])(
    "find each planned cell at its own square and its links' cells (flipZ %s)",
    async (flipZ) => {
      const orientation = { ...loadOrientation().orientation, flipZ };
      const b = buildPlan(fixturePlan("multi-level-stairs"));
      const scene = await sceneFromBuild(
        b.resolved,
        b.set,
        pieceLookup(loadPalettes().palettes, null),
        boxMeshSource(),
      );
      const plan = planFacts(b.resolved, scene, {
        orientation,
        objects: [{ id: "o", heading: 90 }],
      });
      const cells = [...plan.cells];
      expect(cells.length).toBeGreaterThan(0);
      for (const c of cells) expect(plan.cellAt(c.levelIndex, c.x0 + 0.5, c.z0 + 0.5)).toEqual(c);
      // the cells are made as they are walked (typed arrays per level), the same every walk
      expect(Array.isArray(plan.cells)).toBe(false);
      expect([...plan.cells]).toEqual(cells);
      // a link's cells, as core lays them out, are link cells here
      for (const level of b.resolved.levels) {
        const li = scene.levels.find((l) => l.id === level.id)?.index ?? -1;
        for (const link of b.resolved.links)
          for (const [x, y] of resolvedLinkCells(link, level.id)) {
            const c = cells.find((p) => p.levelIndex === li && p.cell[0] === x && p.cell[1] === y);
            if (c) expect(c.link).toBe(true);
          }
      }
      // a heading of 90 (clockwise from plan north) is plan east, which is world +x either way
      expect(plan.objects[0]?.heading.x).toBeCloseTo(1);
      expect(plan.objects[0]?.heading.z).toBeCloseTo(0);
      // and plan north is world +z only when rows flip
      const north = planFacts(b.resolved, scene, { orientation, objects: [{ id: "o", heading: 0 }] })
        .objects[0];
      expect(north?.heading.z).toBeCloseTo(flipZ ? 1 : -1);
    },
  );

  it("read a gap the plan left between two wall runs as a wall gap, and a whole planned wall as none", async () => {
    // a stone wall in two runs along y=5 with one cell left out at x=6, and one whole run along y=10
    const plan = {
      schema: "slabyrinth/plan@1",
      generator: 8,
      id: "gaps",
      title: "Gaps",
      kind: "outdoor",
      theme: "outdoor",
      links: [],
      seed: 5,
      levels: [
        {
          id: "g",
          name: "G",
          elevation: 0,
          bounds: { x: 0, y: 0, w: 14, h: 14 },
          base: { type: "ground", material: "grass" },
          areas: [],
          openings: [],
          features: [],
          labels: [],
          structures: [],
          terrain: [],
          walls: [
            {
              id: "w1",
              op: "add",
              points: [
                [2, 5],
                [6, 5],
              ],
              style: "stone",
              height: 1,
            },
            {
              id: "w2",
              op: "add",
              points: [
                [7, 5],
                [12, 5],
              ],
              style: "stone",
              height: 1,
            },
            {
              id: "w3",
              op: "add",
              points: [
                [2, 10],
                [12, 10],
              ],
              style: "stone",
              height: 1,
            },
          ],
        },
      ],
    } as unknown as Parameters<typeof buildPlan>[0];
    const b = buildPlan(plan);
    const scene = await sceneFromBuild(
      b.resolved,
      b.set,
      pieceLookup(loadPalettes().palettes, null),
      boxMeshSource(),
    );
    const gaps = planFacts(b.resolved, scene).wallGaps ?? [];
    expect(gaps.map((g) => [g.id, g.width])).toEqual([["gap h 6,5", 1]]);
  });

  it("read no gap where the space between two aligned walls is rock nobody can stand in", async () => {
    // two rooms in solid rock, one cell of rock between them: their north and south walls lie on one line each, with
    // an unwalled edge between (rock on both sides), and the rooms' shared line holds no gap either
    const plan = {
      schema: "slabyrinth/plan@1",
      generator: 8,
      id: "rock-gap",
      title: "Rock between rooms",
      kind: "dungeon",
      theme: "stone_dungeon",
      links: [],
      seed: 5,
      levels: [
        {
          id: "l1",
          name: "L1",
          elevation: 0,
          bounds: { x: 0, y: 0, w: 14, h: 8 },
          base: { type: "solid" },
          areas: [
            { id: "a", kind: "room", shape: { type: "rect", x: 1, y: 1, w: 5, h: 5 } },
            { id: "b", kind: "room", shape: { type: "rect", x: 7, y: 1, w: 5, h: 5 } },
          ],
          openings: [],
          features: [],
          labels: [],
          structures: [],
          terrain: [],
          walls: [],
        },
      ],
    } as unknown as Parameters<typeof buildPlan>[0];
    const b = buildPlan(plan);
    const scene = await sceneFromBuild(
      b.resolved,
      b.set,
      pieceLookup(loadPalettes().palettes, null),
      boxMeshSource(),
    );
    expect(planFacts(b.resolved, scene).wallGaps).toEqual([]);
  });

  it("core's frame turns a world point back into its plan cell", () => {
    for (const flipZ of [true, false]) {
      const f = new WorldFrame({ ...loadOrientation().orientation, flipZ }, 12);
      for (let y = 0; y < 12; y++) {
        const m = f.rectMin(3, y, 1, 1);
        expect(f.cellAt(m.x + 0.5, m.z + 0.5)).toEqual([3, y]);
      }
    }
  });
});
