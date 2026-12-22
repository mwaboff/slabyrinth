/**
 * Whatever the detail, the window and the camera: every piece in the picture is drawn in some form, as itself, as its
 * box or in a summary's box. Read back from the bytes the graphics card gets.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { Scene } from "@slabyrinth/scene3d";
import { VIEW3D_DETAILS } from "../../../../shared/view3dDetail";
import { memorySceneSource } from "../memorySceneSource";
import { syntheticTown } from "../synthetic";
import type { FrameUniforms } from "./backend";
import { View3dEngine } from "./engine";
import { fakeBackend } from "./fakeBackend";
import { INSTANCE_STRIDE, SUMMARY_ID_BASE } from "./pack";
import { DRAW_SUMMARY, type DrawList } from "./plan";

let town: Scene;
beforeAll(async () => {
  town = await syntheticTown({ side: 320 });
});

/** An engine on a window of this size whose backend keeps the bytes of every buffer, and the last frame shown. */
function rig(width: number, height: number) {
  const queue: ((t: number) => void)[] = [];
  const backend = fakeBackend();
  const bytes = new Map<number, ArrayBuffer>();
  const create = backend.createInstanceBuffer.bind(backend);
  backend.createInstanceBuffer = (b, byteLength) => {
    const handle = create(b, byteLength);
    bytes.set(handle, b.slice(0, byteLength).buffer);
    return handle;
  };
  let shown: { u: FrameUniforms; list: DrawList } | null = null;
  const draw = backend.draw.bind(backend);
  backend.draw = (u, list) => {
    draw(u, list);
    if (u.show) shown = { u, list };
  };
  const canvas = { clientWidth: width, clientHeight: height, getBoundingClientRect: () => new DOMRect() };
  const engine = new View3dEngine(backend, canvas, {
    schedule: (fn) => queue.push(fn),
    cancelSchedule: () => undefined,
    reducedMotion: () => true,
  });
  engine.resize(width, height);
  const settle = async (): Promise<void> => {
    for (let quiet = 0; quiet < 3;) {
      const due = queue.splice(0);
      for (const f of due) f(performance.now());
      await new Promise((r) => setTimeout(r, 0));
      quiet = due.length === 0 && queue.length === 0 ? quiet + 1 : 0;
    }
  };

  /** The pieces in the last picture, and how many of them nothing drawn covers. */
  const look = (): { inPicture: number; missing: number } => {
    const store = engine["store"];
    if (!shown || !store) return { inPicture: 0, missing: Infinity };
    const { u, list } = shown;
    const drawn = new Uint8Array(store.n);
    const summaries = store.chunks.map((): Float32Array[] => []);
    const cells = 64;
    for (let i = 0; i < list.n; i++) {
      const buffer = bytes.get(list.buffer[i] ?? -1) ?? new ArrayBuffer(0);
      const f32 = new Float32Array(buffer);
      const u32 = new Uint32Array(buffer);
      const first = list.first[i] ?? 0;
      for (let r = first; r < first + (list.count[i] ?? 0); r++) {
        const f = (r * INSTANCE_STRIDE) / 4;
        const id = u32[f + 12] ?? 0;
        if (list.kind[i] !== DRAW_SUMMARY) drawn[id] = 1;
        else summaries[Math.floor((id - SUMMARY_ID_BASE) / cells)]?.push(f32.subarray(f + 4, f + 10));
      }
    }
    const m = (i: number): number => u.viewProj[i] ?? 0;
    let inPicture = 0;
    let missing = 0;
    for (const c of store.chunks)
      for (let k = 0; k < c.count; k++) {
        const at = (j: number): number => ((c.aabb?.[k * 6 + j] ?? 0) + (c.aabb?.[k * 6 + 3 + j] ?? 0)) / 2;
        const [x, y, z] = [at(0), at(1), at(2)];
        const w = m(3) * x + m(7) * y + m(11) * z + m(15);
        const right = m(0) * x + m(4) * y + m(8) * z + m(12);
        const up = m(1) * x + m(5) * y + m(9) * z + m(13);
        // (a piece less than a tile from the eye may be cut off)
        if (w <= 1 || Math.abs(right) > w || Math.abs(up) > w) continue;
        inPicture++;
        const depth = m(2) * x + m(6) * y + m(10) * z + m(14);
        const clipped = Math.abs(depth) > w;
        const inside = (b: Float32Array): boolean =>
          [x, y, z].every((v, j) => v >= (b[j] ?? 0) - 1e-3 && v <= (b[3 + j] ?? 0) + 1e-3);
        if (clipped || (drawn[c.base + k] !== 1 && !summaries[c.index]?.some(inside))) missing++;
      }
    return { inPicture, missing };
  };
  return { engine, settle, look };
}

describe("every piece in the picture is drawn in some form", () => {
  it.each(VIEW3D_DETAILS)("at %s, in any window, from every corner, near and far", async (detail) => {
    const windows = [
      [556, 380],
      [380, 800],
      [1000, 240],
    ] as const;
    const holes: string[] = [];
    for (const [width, height] of windows) {
      const { engine, settle, look } = rig(width, height);
      engine.setDetail(detail);
      engine.open(memorySceneSource(new Map([["b", town]])), { buildId: "b" });
      await settle();
      const check = (view: string): void => {
        const { inPicture, missing } = look();
        expect(inPicture).toBeGreaterThan(0);
        if (missing > 0) holes.push(`${width} x ${height}, ${view}: ${missing} of ${inPicture}`);
      };
      check("first picture");
      for (let turn = 90; turn <= 270; turn += 90) {
        engine.orbit(90, 0);
        await settle();
        check(`turned ${turn}`);
      }
      for (const zoom of [0.3, 0.1, 40]) {
        engine.zoom(zoom);
        await settle();
        check(`zoomed by ${zoom}`);
      }
      engine.dispose();
    }
    expect(holes).toEqual([]);
  });
});
