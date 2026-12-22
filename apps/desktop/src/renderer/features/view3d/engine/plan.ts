/**
 * The frame planner: which chunks to draw, at which level of detail, as which draw calls. Pure (no GL): it reads the
 * store, the camera's frustum and eye, the filters, which meshes are resident, and asks a `ChunkBuffers` for each
 * visible chunk's packed buffers. Its output is a DrawList the GL backend executes as it is.
 *
 * A chunk is drawn, by how many pixels one tile covers at its nearest point (so one rule serves any window and zoom):
 *  0 shapes — one instanced draw per mesh per chunk (a mesh not resident yet draws as boxes in the same range);
 *  1 boxes  — every piece of the chunk as its box, one draw;
 *  2 summary — the chunk's coarse boxes (pack.ts), one draw.
 * Shapes far away are drawn as lighter copies (simplify.ts): each chunk takes the lightest whose corners moved by no
 * more than the frame's allowed error, in pixels. When the shapes in view would pass the triangle budget, that error
 * grows for the whole frame, so the farthest ease off first and none turns to a box. Only when the lightest copies do
 * not fit either, or the draw calls run out, do the farthest chunks drop to boxes and summaries ("detail limited").
 * Pieces smaller than a pixel are skipped in the vertex shader. The budgets are the "3D detail" setting's (detail.ts).
 */
import type { MeshResidency } from "./residency";
import { LIGHTEST, LOD_CELLS, type ShapeTable } from "./simplify";
import { boxInFrustum, distanceToBox } from "./math";
import type { FilterMasks } from "./filters";
import type { PackedGroups } from "./pack";
import { ChunkState, type Chunk, type Region, type SceneStore } from "./store";

export const DRAW_MESH = 0;
export const DRAW_BOXES = 1;
export const DRAW_SUMMARY = 2;
export const BOX_TRIANGLES = 12;

export interface PlanBudgets {
  maxTriangles: number;
  maxDrawCalls: number;
  /** A chunk whose tile covers at least this many pixels draws its pieces' shapes ... */
  shapesPx: number;
  /** ... when it is no farther than this many tiles. */
  shapesWithin: number;
  /** Without its shapes, a chunk whose tile covers at least this many pixels draws boxes; below: its summary. */
  boxPx: number;
  /** How far a lighter copy's corners may be from the shape's, in pixels, while the triangles fit (0: no copies). */
  errorPx: number;
  /** ... and how far while they do not: past it the farthest chunks draw boxes instead. */
  maxErrorPx: number;
  /** A chunk smaller than this on screen (pixels across its box) is not drawn. */
  cullPx: number;
}

export const DEFAULT_BUDGETS: PlanBudgets = {
  maxTriangles: 3_000_000,
  maxDrawCalls: 6_000,
  shapesPx: 0.5,
  shapesWithin: Infinity,
  boxPx: 1.25,
  errorPx: 1,
  maxErrorPx: 40,
  cullPx: 1,
};

/** The allowed error grows by this factor at a time, from SOME_ERROR_PX. */
const EASE = 1.35;
const SOME_ERROR_PX = 0.5;
/** The error shrinks again only into this share of the budget, so a shape does not swap to and fro while turning. */
const ROOM = 0.8;

const pixelsPerTile = (dist: number, pxK: number): number => pxK / Math.max(dist, 1e-3);

/** How a chunk whose nearest point is `dist` away is drawn (pxK: pixels per tile at distance 1). */
export function chooseLod(dist: number, pxK: number, b: PlanBudgets): 0 | 1 | 2 {
  const px = pixelsPerTile(dist, pxK);
  if (px >= b.shapesPx && dist <= b.shapesWithin) return 0;
  return px >= b.boxPx ? 1 : 2;
}

/** The lightest copy (0: the shape itself) whose corners moved by at most `errorPx` where a tile covers `px` pixels. */
export function levelFor(px: number, errorPx: number): number {
  let level = 0;
  while (level < LIGHTEST && (LOD_CELLS[level] ?? 1) * px <= errorPx) level++;
  return level;
}

/** A packed chunk's GPU state as the planner needs it. */
export interface ChunkGpuView {
  buffer: number;
  groups: PackedGroups;
  records: number;
}

/**
 * The chunks' buffers. Each answer is the buffer, "later" (not built yet: this frame's packing time is spent; draw
 * again next frame) or "budget" (it cannot fit the GPU budget: draw a lighter level of detail).
 */
export interface ChunkBuffers {
  instances(chunk: Chunk): ChunkGpuView | "later" | "budget";
  /** Summary boxes of a region (all its loaded chunks) or of one chunk, one buffer. */
  summary(target: Region | Chunk): { buffer: number; records: number } | "later" | "budget";
}

/** Draw calls of one frame, in typed arrays reused from frame to frame. */
export class DrawList {
  kind = new Uint8Array(256);
  buffer = new Int32Array(256);
  mesh = new Int32Array(256);
  first = new Uint32Array(256);
  count = new Uint32Array(256);
  n = 0;
  triangles = 0;
  instances = 0;
  boxes = 0;
  chunksVisible = 0;
  readonly lodChunks = new Uint32Array(3);
  /** Chunks drawn as shapes, by the copy they took (0: the shapes themselves). */
  readonly levelChunks = new Uint32Array(LIGHTEST + 1);
  /** The error this frame allowed, pixels. The next frame starts from it, so `reset` leaves it. */
  errorPx = 0;
  /** A budget made chunks drop a level this frame. */
  limited = false;
  /** Some visible chunk had no buffer yet (draw again next frame). */
  incomplete = false;
  /** Visible chunks whose data has not arrived (marked wanted). */
  missing = 0;

  reset(): void {
    this.missing = 0;
    this.n = 0;
    this.triangles = 0;
    this.instances = 0;
    this.boxes = 0;
    this.chunksVisible = 0;
    this.lodChunks.fill(0);
    this.levelChunks.fill(0);
    this.limited = false;
    this.incomplete = false;
  }

  push(kind: number, buffer: number, mesh: number, first: number, count: number): void {
    if (count === 0) return;
    if (this.n === this.kind.length) this.grow();
    const i = this.n++;
    this.kind[i] = kind;
    this.buffer[i] = buffer;
    this.mesh[i] = mesh;
    this.first[i] = first;
    this.count[i] = count;
  }

  private grow(): void {
    const cap = this.kind.length * 2;
    const g = <T extends Uint8Array | Int32Array | Uint32Array>(a: T, make: (n: number) => T): T => {
      const b = make(cap);
      b.set(a);
      return b;
    };
    this.kind = g(this.kind, (c) => new Uint8Array(c));
    this.buffer = g(this.buffer, (c) => new Int32Array(c));
    this.mesh = g(this.mesh, (c) => new Int32Array(c));
    this.first = g(this.first, (c) => new Uint32Array(c));
    this.count = g(this.count, (c) => new Uint32Array(c));
  }
}

export interface PlanInput {
  store: SceneStore;
  residency: MeshResidency;
  shapes: ShapeTable;
  masks: FilterMasks;
  frame: number;
  eye: { x: number; y: number; z: number };
  /** Frustum planes (math.frustumInto). */
  planes: Float64Array;
  /** Pixels one tile covers at distance 1 (viewport height / (2 tan(fov/2))). */
  pxK: number;
  budgets: PlanBudgets;
  buffers: ChunkBuffers;
}

/** Scratch for the visible-chunk sort, reused. */
export class PlanScratch {
  keys = new Float64Array(0);
  lod = new Uint8Array(0);
  dist = new Float32Array(0);
  idx = new Int32Array(0);
  /** The buffers' answer for each chunk in view, nearest first (null: none asked for). */
  gpu: (ReturnType<ChunkBuffers["instances"]> | null)[] = [];
  /** The least triangles that the chunks behind each one take without a summary, nearest first. */
  behind = new Float64Array(0);
  ensure(n: number): void {
    if (this.keys.length >= n) return;
    const c = Math.max(n, this.keys.length * 2, 64);
    this.keys = new Float64Array(c);
    this.lod = new Uint8Array(c);
    this.dist = new Float32Array(c);
    this.idx = new Int32Array(c);
    this.behind = new Float64Array(c);
  }
}

/** A chunk's triangles at a level (a mesh that is not here yet draws as boxes). */
function chunkTriangles(g: PackedGroups, level: number, shapes: ShapeTable, r: MeshResidency): number {
  let n = g.boxOnlyEnd * BOX_TRIANGLES;
  for (let j = 0; j < g.groups; j++) {
    const m = g.mesh[j] ?? 0;
    n += (g.count[j] ?? 0) * (r.isResident(m) ? shapes.triangles(level, m) : BOX_TRIANGLES);
  }
  return n;
}

/** The sort keys carry a chunk's slot below its distance. */
const SLOTS = 1_048_576;

/**
 * The error a frame allows: the least that keeps the triangles of the `v` chunks in view in the budget, starting from
 * the last frame's (`last`).
 */
function allowedError(p: PlanInput, s: PlanScratch, v: number, last: number): number {
  const { budgets, store, residency, shapes } = p;
  /** Do the triangles stay within `limit`? */
  const fits = (errorPx: number, limit: number): boolean => {
    let total = 0;
    for (let k = 0; k < v; k++) {
      const slot = (s.keys[k] ?? 0) % SLOTS;
      const c = store.chunks[s.idx[slot] ?? 0];
      const gpu = s.gpu[k];
      if (!c || !gpu || gpu === "later" || gpu === "budget") continue;
      if (s.lod[slot] === 1) total += c.count * BOX_TRIANGLES;
      else {
        const px = pixelsPerTile(s.dist[slot] ?? 0, p.pxK);
        total += chunkTriangles(gpu.groups, levelFor(px, errorPx), shapes, residency);
      }
      if (total > limit) return false;
    }
    return true;
  };
  const most = budgets.maxErrorPx;
  let error = Math.min(most, Math.max(budgets.errorPx, last));
  while (error < most && !fits(error, budgets.maxTriangles))
    error = Math.min(most, Math.max(SOME_ERROR_PX, error * EASE));
  while (error > budgets.errorPx) {
    const less = error / EASE;
    const next = less < Math.max(SOME_ERROR_PX, budgets.errorPx) ? budgets.errorPx : less;
    if (!fits(next, budgets.maxTriangles * ROOM)) break;
    error = next;
  }
  return error;
}

/** Plans one frame into `out`. */
export function planFrame(p: PlanInput, out: DrawList, s: PlanScratch): void {
  out.reset();
  const { store, residency, masks, eye, budgets } = p;
  const chunks = store.chunks;
  s.ensure(chunks.length);
  let v = 0;
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (!c || c.count === 0) continue;
    if (masks.levelShown[c.level] !== 1) continue;
    if ((c.box[1] ?? 0) > masks.cutHeight) continue;
    if (!boxInFrustum(p.planes, c.box, 0)) continue;
    const d = distanceToBox(c.box, 0, eye.x, eye.y, eye.z);
    const across = Math.hypot(
      (c.box[3] ?? 0) - (c.box[0] ?? 0),
      (c.box[4] ?? 0) - (c.box[1] ?? 0),
      (c.box[5] ?? 0) - (c.box[2] ?? 0),
    );
    if ((across * p.pxK) / Math.max(d, 1e-3) < budgets.cullPx) continue;
    s.dist[v] = d;
    const lod = chooseLod(d, p.pxK, budgets);
    s.lod[v] = lod;
    if (lod < 2) {
      const r = store.regions[c.region];
      if (r) r.mixedFrame = p.frame;
    }
    s.idx[v] = i;
    // sort key: distance (1/64 tile steps) then slot
    s.keys[v] = Math.floor(d * 64) * SLOTS + v;
    v++;
  }
  // sort the whole scratch (unused slots last) rather than a subarray view: no allocation per frame
  const keys = s.keys;
  keys.fill(Infinity, v);
  keys.sort();
  out.chunksVisible = v;
  for (let k = 0; k < v; k++) {
    const slot = (keys[k] ?? 0) % SLOTS;
    const c = chunks[s.idx[slot] ?? 0];
    s.gpu[k] = c?.state === ChunkState.Loaded && (s.lod[slot] ?? 2) < 2 ? p.buffers.instances(c) : null;
  }
  out.errorPx = allowedError(p, s, v, out.errorPx);
  let behind = 0;
  for (let k = v - 1; k >= 0; k--) {
    s.behind[k] = behind;
    const slot = (keys[k] ?? 0) % SLOTS;
    const gpu = s.gpu[k];
    if (!gpu || gpu === "later" || gpu === "budget") continue;
    const boxes = gpu.records * BOX_TRIANGLES;
    const level = levelFor(pixelsPerTile(s.dist[slot] ?? 0, p.pxK), out.errorPx);
    behind +=
      s.lod[slot] === 0 ? Math.min(boxes, chunkTriangles(gpu.groups, level, p.shapes, residency)) : boxes;
  }
  for (let k = 0; k < v; k++) {
    const slot = (keys[k] ?? 0) % SLOTS;
    const c = chunks[s.idx[slot] ?? 0];
    if (!c) continue;
    const d = s.dist[slot] ?? 0;
    let lod = s.lod[slot] ?? 2;
    if (c.state !== ChunkState.Loaded) {
      // not fetched yet: the engine asks for wanted chunks, nearest first, after the frame
      c.wantFrame = p.frame;
      c.wantDist = d;
      out.missing++;
      continue;
    }
    const gpu = s.gpu[k] ?? null;
    if (gpu === "later") {
      out.incomplete = true;
      continue;
    }
    if (gpu === "budget") {
      out.limited = true;
      lod = 2;
    }
    if (lod === 0 && gpu !== null && gpu !== "budget") {
      // estimate with the meshes resident now
      const g = gpu.groups;
      const level = levelFor(pixelsPerTile(d, p.pxK), out.errorPx);
      const tris = chunkTriangles(g, level, p.shapes, residency);
      const calls = g.groups + (g.boxOnlyEnd > 0 ? 1 : 0);
      // near shapes leave the chunks behind them a box a piece (as far as half the budget goes): a summary close by
      // stands taller than the walls round it
      const kept = Math.min(s.behind[k] ?? 0, budgets.maxTriangles / 2);
      if (out.triangles + tris + kept > budgets.maxTriangles || out.n + calls > budgets.maxDrawCalls) {
        out.limited = true;
        lod = 1;
      } else {
        out.lodChunks[0] = (out.lodChunks[0] ?? 0) + 1;
        out.levelChunks[level] = (out.levelChunks[level] ?? 0) + 1;
        out.push(DRAW_BOXES, gpu.buffer, -1, 0, g.boxOnlyEnd);
        let boxStart = -1;
        let boxEnd = -1;
        for (let j = 0; j < g.groups; j++) {
          const m = g.mesh[j] ?? 0;
          const first = g.first[j] ?? 0;
          const cnt = g.count[j] ?? 0;
          if (residency.want(m, d, p.frame)) {
            if (boxStart >= 0) out.push(DRAW_BOXES, gpu.buffer, -1, boxStart, boxEnd - boxStart);
            boxStart = -1;
            out.push(DRAW_MESH, gpu.buffer, p.shapes.handle(level, m), first, cnt);
            out.triangles += cnt * p.shapes.triangles(level, m);
          } else {
            if (boxStart < 0) boxStart = first;
            boxEnd = first + cnt;
            out.triangles += cnt * BOX_TRIANGLES;
            out.boxes += cnt;
          }
        }
        if (boxStart >= 0) out.push(DRAW_BOXES, gpu.buffer, -1, boxStart, boxEnd - boxStart);
        out.triangles += g.boxOnlyEnd * BOX_TRIANGLES;
        out.boxes += g.boxOnlyEnd;
        out.instances += gpu.records;
        continue;
      }
    }
    if (lod === 1 && gpu !== null && gpu !== "budget") {
      const tris = c.count * BOX_TRIANGLES;
      if (out.triangles + tris > budgets.maxTriangles || out.n + 1 > budgets.maxDrawCalls) {
        // falls through to the summary
        out.limited = true;
      } else {
        out.lodChunks[1] = (out.lodChunks[1] ?? 0) + 1;
        out.push(DRAW_BOXES, gpu.buffer, -1, 0, gpu.records);
        out.triangles += gpu.records * BOX_TRIANGLES;
        out.instances += gpu.records;
        out.boxes += gpu.records;
        continue;
      }
    }
    // far: the chunk's region, drawn once this frame for all its chunks; a region that also has nearer chunks in
    // detail draws its far chunks one by one (its summary would cover the detail)
    out.lodChunks[2] = (out.lodChunks[2] ?? 0) + 1;
    out.instances += c.count;
    const region = store.regions[c.region];
    if (!region) continue;
    const whole = region.mixedFrame !== p.frame;
    if (whole && region.drawnFrame === p.frame) continue;
    if (whole) region.drawnFrame = p.frame;
    if (out.n + 1 > budgets.maxDrawCalls) {
      out.limited = true;
      continue;
    }
    const sum = p.buffers.summary(whole ? region : c);
    if (sum === "later") {
      out.incomplete = true;
      if (whole) region.drawnFrame = 0;
      continue;
    }
    if (sum === "budget") {
      out.limited = true;
      continue;
    }
    out.push(DRAW_SUMMARY, sum.buffer, -1, 0, sum.records);
    out.triangles += sum.records * BOX_TRIANGLES;
  }
}
