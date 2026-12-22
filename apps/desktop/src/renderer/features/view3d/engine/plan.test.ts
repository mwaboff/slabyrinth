import { beforeAll, describe, expect, it } from "vitest";
import type { Scene } from "@slabyrinth/scene3d";
import { packScene } from "../memorySceneSource";
import type { MeshGeometry } from "../sceneSource";
import { syntheticTown } from "../synthetic";
import { FOV_DEG, eyeOf, frameView } from "./camera";
import { ChunkCache } from "./chunkCache";
import { fakeBackend } from "./fakeBackend";
import { defaultFilters, filterMasks, type ViewFilters } from "./filters";
import { basisInto, frustumInto, viewProjInto } from "./math";
import { pickRay, rayThrough } from "./pick";
import {
  DEFAULT_BUDGETS,
  DRAW_MESH,
  DRAW_SUMMARY,
  DrawList,
  PlanScratch,
  chooseLod,
  levelFor,
  planFrame,
  type PlanBudgets,
} from "./plan";
import { AutoDetail, budgetsFor } from "./detail";
import { MeshResidency, MeshState } from "./residency";
import { ShapeTable, shapeLevels } from "./simplify";
import { ChunkState, SceneStore } from "./store";

let scene: Scene;
beforeAll(async () => {
  scene = await syntheticTown({ side: 128 });
});

interface Rig {
  store: SceneStore;
  residency: MeshResidency;
  shapes: ShapeTable;
  cache: ChunkCache;
}

function setup(load = true): Rig {
  const { header, chunks } = packScene(scene, "s", "b");
  const store = new SceneStore(header);
  if (load) for (const c of chunks.values()) store.load(c);
  const residency = new MeshResidency(
    header.meshes.map((m) => m.box),
    { budgetBytes: 1e9 },
  );
  const cache = new ChunkCache(store, fakeBackend(), 1e9, () => 0);
  return { store, residency, shapes: new ShapeTable(header.meshes.length), cache };
}

/** A round shape of 484 triangles: the game's pieces have about 470 on our maps. */
function roundShape(key: string): MeshGeometry {
  const rings = 11;
  const row = rings * 2 + 1;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rings; i++)
    for (let j = 0; j < row; j++) {
      const up = (Math.PI * i) / rings;
      const round = (Math.PI * j) / rings;
      positions.push(
        0.5 + 0.5 * Math.sin(up) * Math.cos(round),
        0.5 - 0.5 * Math.cos(up),
        0.5 + 0.5 * Math.sin(up) * Math.sin(round),
      );
      if (i < rings && j < row - 1) {
        const a = i * row + j;
        indices.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
  return { key, positions: Float32Array.from(positions), indices: Uint16Array.from(indices) };
}

/** The town with a real map's triangles: every piece a round shape, all of them on the GPU with their copies. */
async function realDensity(side: number): Promise<Rig> {
  const { header: h, chunks } = packScene(await syntheticTown({ side }), "s", "b");
  const header = { ...h, meshes: h.meshes.map((m) => ({ ...m, box: false })) };
  const store = new SceneStore(header);
  for (const c of chunks.values()) store.load(c);
  const residency = new MeshResidency(
    header.meshes.map(() => false),
    { budgetBytes: 1e9 },
  );
  const shapes = new ShapeTable(header.meshes.length);
  header.meshes.forEach((m, i) => {
    residency.state[i] = MeshState.Resident;
    shapes.set(i, shapeLevels(roundShape(m.key)), () => undefined);
  });
  return { store, residency, shapes, cache: new ChunkCache(store, fakeBackend(), 1e9, () => 0) };
}

interface Cam {
  view: { target: { x: number; y: number; z: number }; distance: number; bearing: number; elevation: number };
  height: number;
  aspect: number;
}

function plan(
  s: Rig,
  cam: Cam,
  frame = 1,
  budgets: Partial<PlanBudgets> = {},
  filters: ViewFilters = defaultFilters(),
  list = new DrawList(),
): DrawList {
  const eye = eyeOf(cam.view, { x: 0, y: 0, z: 0 });
  const b = new Float64Array(9);
  const t = cam.view.target;
  basisInto(b, eye.x, eye.y, eye.z, t.x, t.y, t.z);
  const m = new Float32Array(16);
  viewProjInto(m, b, eye.x, eye.y, eye.z, FOV_DEG, cam.aspect, 0.05, 5000);
  const planes = new Float64Array(24);
  frustumInto(planes, m);
  const masks = filterMasks(s.store, filters);
  s.cache.beginFrame(frame, Infinity, masks, 1);
  planFrame(
    {
      store: s.store,
      residency: s.residency,
      shapes: s.shapes,
      masks,
      frame,
      eye,
      planes,
      pxK: cam.height / (2 * Math.tan((FOV_DEG * Math.PI) / 360)),
      budgets: { ...DEFAULT_BUDGETS, ...budgets },
      buffers: s.cache,
    },
    list,
    new PlanScratch(),
  );
  return list;
}

const overview: Cam = {
  view: { target: { x: 64, y: 0, z: 64 }, distance: 220, bearing: 225, elevation: 35 },
  height: 900,
  aspect: 16 / 9,
};

/** The whole map in view, as a map is first shown. */
function firstView(s: Rig): Cam {
  const { bounds } = s.store.header;
  if (!bounds) throw new Error("the town has pieces");
  const [x0, y0, z0] = bounds.min;
  const [x1, y1, z1] = bounds.max;
  const box = { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } };
  const view = frameView(box, 225, 35, 14 / 9, { ...overview.view, target: { x: 0, y: 0, z: 0 } });
  return { view, height: 900, aspect: 14 / 9 };
}

/** The copy each chunk of a frame took, nearest chunk first. */
function levelsDrawn(s: Rig, list: DrawList): number[] {
  const out: number[] = [];
  let buffer = -1;
  for (let i = 0; i < list.n; i++) {
    if (list.kind[i] !== DRAW_MESH || list.buffer[i] === buffer) continue;
    buffer = list.buffer[i] ?? -1;
    // (every mesh here has a copy of its own at every level it needs one: the handle says which)
    out.push(Math.floor((list.mesh[i] ?? 0) / s.shapes.meshes));
  }
  return out;
}

describe("maps with a real map's triangles", () => {
  it.each([
    [256, 28_000],
    [416, 73_000],
  ])(
    "a %i-tile town of about %i pieces is all shapes in its first view, inside the triangle budget",
    async (side, pieces) => {
      const s = await realDensity(side);
      expect(s.store.n).toBeGreaterThan(pieces * 0.95);
      const list = plan(s, firstView(s));
      expect(list.instances).toBe(s.store.n);
      expect([...list.lodChunks].slice(1)).toEqual([0, 0]);
      expect(list.boxes).toBe(0);
      expect(list.limited).toBe(false);
      expect(list.triangles).toBeLessThanOrEqual(DEFAULT_BUDGETS.maxTriangles);
      // (the shapes themselves would be ten times as many)
      expect(s.store.n * 484).toBeGreaterThan(DEFAULT_BUDGETS.maxTriangles * 4);
    },
  );

  it("over the budget the farthest ease off first: a chunk is never finer than a nearer one", async () => {
    const s = await realDensity(256);
    const low: Cam = {
      view: { target: { x: 128, y: 0, z: 128 }, distance: 60, bearing: 225, elevation: 20 },
      height: 900,
      aspect: 14 / 9,
    };
    const list = plan(s, low);
    const levels = levelsDrawn(s, list);
    expect(levels[0]).toBe(0);
    expect(levels.at(-1)).toBeGreaterThan(1);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    expect(list.limited).toBe(false);
    expect(list.triangles).toBeLessThanOrEqual(DEFAULT_BUDGETS.maxTriangles);
  });

  it("the allowed error has an end: what still does not fit falls back from the far end", async () => {
    const s = await realDensity(256);
    const list = plan(s, firstView(s), 1, { maxTriangles: 200_000 });
    expect(list.errorPx).toBeLessThanOrEqual(40);
    expect(list.limited).toBe(true);
    expect(list.lodChunks[0]).toBeGreaterThan(0);
    expect((list.lodChunks[1] ?? 0) + (list.lodChunks[2] ?? 0)).toBeGreaterThan(0);
  });

  it("shapes do not swap to and fro while the view moves a little back and forth", async () => {
    const s = await realDensity(256);
    const cam = firstView(s);
    const list = new DrawList();
    const errors = new Set<number>();
    for (let frame = 1; frame <= 40; frame++) {
      const distance = cam.view.distance * (frame % 2 === 0 ? 0.6 : 0.62);
      plan(s, { ...cam, view: { ...cam.view, distance } }, frame, {}, defaultFilters(), list);
      if (frame > 4) errors.add(list.errorPx);
    }
    expect(errors.size).toBe(1);
    // back to a light view, the shapes come back in full
    const near = { ...cam, view: { ...cam.view, distance: 12, elevation: 80 } };
    plan(s, near, 41, {}, defaultFilters(), list);
    expect(list.errorPx).toBe(DEFAULT_BUDGETS.errorPx);
  });

  it("High draws the shapes themselves everywhere, Medium copies far away, Low blocks far away", async () => {
    const s = await realDensity(256);
    const cam = firstView(s);
    const auto = new AutoDetail();
    const high = plan(s, cam, 1, budgetsFor("high", auto));
    expect(high.triangles).toBe(s.store.n * 484);
    expect(levelsDrawn(s, high).every((l) => l === 0)).toBe(true);
    const medium = plan(s, cam, 2, budgetsFor("medium", auto));
    expect(medium.boxes).toBe(0);
    expect(levelsDrawn(s, medium).at(-1)).toBeGreaterThan(0);
    expect(medium.triangles).toBeLessThan(high.triangles / 2);
    // from far off Low has blocks only; close to the ground, shapes near and blocks behind them
    const low = plan(s, cam, 3, budgetsFor("low", auto));
    expect(low.lodChunks[0]).toBe(0);
    const close = { ...cam, view: { ...cam.view, distance: 60 } };
    const lowClose = plan(s, close, 4, budgetsFor("low", auto));
    expect(lowClose.lodChunks[0]).toBeGreaterThan(0);
    expect(lowClose.boxes).toBeGreaterThan(0);
    // what is near stays real, whatever the budget: the blocks come nearer, the shapes do not get coarser
    const tight = plan(s, close, 5, { ...budgetsFor("low", auto), maxTriangles: 600_000 });
    expect(tight.errorPx).toBeLessThanOrEqual(2);
    expect(levelsDrawn(s, tight)[0]).toBe(0);
    expect(tight.lodChunks[0]).toBeLessThan(lowClose.lodChunks[0] ?? 0);
    // and they leave what is behind them its boxes: no summary, whose blocks are larger than any piece
    expect(tight.lodChunks[1]).toBeGreaterThan(0);
    expect(tight.lodChunks[2]).toBe(0);
    expect(tight.triangles).toBeLessThanOrEqual(600_000);
  });
});

describe("frame planner", () => {
  it("draws shapes for as long as a tile can be made out, or as far as the detail says", () => {
    const pxK = 900 / (2 * Math.tan((45 * Math.PI) / 360));
    expect(chooseLod(10, pxK, DEFAULT_BUDGETS)).toBe(0);
    expect(chooseLod(1500, pxK, DEFAULT_BUDGETS)).toBe(0);
    expect(chooseLod(4000, pxK, DEFAULT_BUDGETS)).toBe(2);
    const near = { ...DEFAULT_BUDGETS, shapesWithin: 96 };
    expect(chooseLod(90, pxK, near)).toBe(0);
    expect(chooseLod(100, pxK, near)).toBe(1);
    expect(chooseLod(1500, pxK, near)).toBe(2);
  });

  it("takes the lightest copy that is off by no more than the allowed error", () => {
    expect(levelFor(100, 1)).toBe(0);
    expect(levelFor(8, 1)).toBe(1);
    expect(levelFor(1, 1)).toBe(4);
    expect(levelFor(8, 4)).toBe(3);
    // no error allowed: the shapes themselves, however far
    expect(levelFor(0.6, 0)).toBe(0);
  });

  it("draws every chunk in view, one draw per mesh per chunk", () => {
    const s = setup();
    const near: Cam = { ...overview, view: { ...overview.view, distance: 60 } };
    const list = plan(s, near);
    expect(list.chunksVisible).toBeGreaterThan(0);
    expect(list.lodChunks[0]).toBeGreaterThan(0);
    // no chunk draws the same mesh twice
    const seen = new Set<string>();
    for (let i = 0; i < list.n; i++) {
      if (list.kind[i] !== DRAW_MESH) continue;
      const key = `${list.buffer[i]}:${list.mesh[i]}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });

  it("culls what is behind the camera", () => {
    const s = setup();
    const all = plan(s, overview).chunksVisible;
    const corner: Cam = {
      view: { target: { x: 4, y: 0, z: 4 }, distance: 6, bearing: 45, elevation: 20 },
      height: 900,
      aspect: 1.5,
    };
    expect(plan(s, corner).chunksVisible).toBeLessThan(all);
  });

  it("drops a level of detail instead of passing the triangle budget", () => {
    const s = setup();
    const near: Cam = { ...overview, view: { ...overview.view, distance: 40 } };
    const free = plan(s, near);
    const tight = plan(s, near, 1, { maxTriangles: Math.floor(free.triangles / 4) });
    expect(tight.limited).toBe(true);
    // the far summaries are always drawn (a chunk never vanishes); meshes and boxes keep to the budget
    let summary = 0;
    for (let i = 0; i < tight.n; i++)
      if (tight.kind[i] === DRAW_SUMMARY) summary += (tight.count[i] ?? 0) * 12;
    expect(tight.triangles - summary).toBeLessThanOrEqual(Math.floor(free.triangles / 4));
    expect(tight.lodChunks[0]).toBeLessThan(free.lodChunks[0] ?? 0);
  });

  it("draws far chunks as their summary boxes (fewer than their pieces)", () => {
    const s = setup();
    const far: Cam = { ...overview, view: { ...overview.view, distance: 4000 } };
    const list = plan(s, far);
    expect(list.lodChunks[2]).toBeGreaterThan(0);
    let boxes = 0;
    for (let i = 0; i < list.n; i++) if (list.kind[i] === DRAW_SUMMARY) boxes += list.count[i] ?? 0;
    expect(boxes).toBeGreaterThan(0);
    expect(boxes).toBeLessThan(s.store.n / 4);
  });

  it("asks for chunks it lacks instead of drawing them", () => {
    const s = setup(false);
    const list = plan(s, overview, 7);
    expect(list.n).toBe(0);
    expect(list.missing).toBeGreaterThan(0);
    const wanted = s.store.chunks.filter((c) => c.wantFrame === 7);
    expect(wanted.length).toBe(list.missing);
    expect(wanted.every((c) => c.state === ChunkState.Absent)).toBe(true);
  });

  it("hides levels above the cut and roofs, and picking agrees", () => {
    const s = setup();
    // above a building of at least two storeys
    const tall = scene.instances.find((i) => i.levelIndex === 1 && i.role === "floor");
    expect(tall).toBeDefined();
    const tx = tall ? tall.at.x + 0.5 : 0;
    const tz = tall ? tall.at.z + 0.5 : 0;
    const top: Cam = {
      view: { target: { x: tx, y: 0, z: tz }, distance: 150, bearing: 180, elevation: 89.5 },
      height: 600,
      aspect: 1,
    };
    const cut = { ...defaultFilters(), cutLevel: 0, hideRoofs: true };
    const masks = filterMasks(s.store, cut);
    const all = plan(s, top);
    const ground = plan(s, top, 2, {}, cut);
    expect(ground.chunksVisible).toBeLessThan(all.chunksVisible);
    // straight down onto the centre of each building: with roofs and upper levels hidden, a ground-level piece
    const eye = eyeOf(top.view, { x: 0, y: 0, z: 0 });
    const b = new Float64Array(9);
    basisInto(b, eye.x, eye.y, eye.z, tx, 0, tz);
    const ray = rayThrough(b, eye, 1, 0, 0, { ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 0 });
    const hitAll = pickRay(s.store, filterMasks(s.store, defaultFilters()), ray);
    const hitCut = pickRay(s.store, masks, ray);
    expect(hitAll).not.toBeNull();
    expect(hitCut).not.toBeNull();
    if (!hitCut || !hitAll) return;
    expect(hitCut.t).toBeGreaterThan(hitAll.t);
    const levelOf = (id: number): number | undefined => {
      const c = s.store.chunkOf(id);
      return c?.data?.level[id - c.base];
    };
    expect(levelOf(hitAll.id)).toBeGreaterThan(0);
    expect(levelOf(hitCut.id)).toBe(0);
    // a cut height below the upper storeys does the same without hiding a level
    const byHeight = pickRay(s.store, filterMasks(s.store, { ...defaultFilters(), cutHeight: 2.5 }), ray);
    expect(byHeight && levelOf(byHeight.id)).toBe(0);
  });
});
