/**
 * A RenderBackend that records instead of drawing: the engine's tests (jsdom has no WebGL) and any host without a
 * GPU that still wants the engine's planning. It tracks the bytes it holds as a GPU would.
 */
import {
  FRAMES_AHEAD,
  meshGpuBytes,
  type FrameSample,
  type FrameUniforms,
  type RenderBackend,
} from "./backend";
import { DRAW_MESH, type DrawList } from "./plan";

export interface FakeBackend extends RenderBackend {
  readonly meshes: Map<number, number>;
  readonly buffers: Map<number, number>;
  draws: number;
  /** Meshes uploaded with per-vertex colours (real colours), over the backend's life. */
  colourUploads: number;
  /** How long the card says a frame took, ms (a quick one by default; null: it never says that one is done). */
  cardMs: ((list: DrawList) => number) | null;
  /** Frames the card has not finished yet, apart from those it never tells of. */
  unfinished: number;
  /** Frames drawn but not shown. */
  hidden: number;
  /** The last shown frame's draw calls by kind (mesh, box, summary) and instances drawn. */
  last: {
    calls: number;
    meshCalls: number;
    boxCalls: number;
    instances: number;
    uniforms: FrameUniforms | null;
  };
  /** Bytes held now (meshes and instance buffers). */
  heldBytes(): number;
  lose(): void;
  restore(): void;
}

export function fakeBackend(): FakeBackend {
  let lost = false;
  let width = 1;
  let height = 1;
  let next = 1;
  const meshes = new Map<number, number>();
  const buffers = new Map<number, number>();
  const times: { step: number; ms: number }[] = [];
  let mute = 0;
  const b: FakeBackend = {
    label: "fake",
    meshes,
    buffers,
    draws: 0,
    colourUploads: 0,
    cardMs: () => 1,
    unfinished: 0,
    hidden: 0,
    last: { calls: 0, meshCalls: 0, boxCalls: 0, instances: 0, uniforms: null },
    isLost: () => lost,
    resize(w, h) {
      width = w;
      height = h;
    },
    createInstanceBuffer(_bytes, byteLength) {
      const h = next++;
      buffers.set(h, byteLength);
      return h;
    },
    deleteInstanceBuffer(h) {
      buffers.delete(h);
    },
    uploadMesh(mesh, geom) {
      const bytes = meshGpuBytes(geom);
      if (geom.colour) b.colourUploads++;
      meshes.set(mesh, bytes);
      return bytes;
    },
    deleteMesh(mesh) {
      meshes.delete(mesh);
    },
    draw(u: FrameUniforms, list: DrawList) {
      if (b.cardMs) times.push({ step: u.step, ms: b.cardMs(list) });
      else mute = Math.min(FRAMES_AHEAD, mute + 1);
      if (!u.show) {
        b.hidden++;
        return;
      }
      b.draws++;
      let meshCalls = 0;
      let instances = 0;
      for (let i = 0; i < list.n; i++) {
        if (list.kind[i] === DRAW_MESH) meshCalls++;
        instances += list.count[i] ?? 0;
      }
      b.last = { calls: list.n, meshCalls, boxCalls: list.n - meshCalls, instances, uniforms: u };
    },
    frameTimes(each) {
      for (const t of times.splice(0)) each(t.step, t.ms);
      return b.cardMs ? b.unfinished : mute;
    },
    timedBy: () => "timer",
    framebufferBytes: () => width * height * 12,
    sample(): FrameSample {
      return { width, height, drawnPixels: b.last.instances > 0 ? 1 : 0, distinctIds: b.last.instances };
    },
    dispose() {
      meshes.clear();
      buffers.clear();
    },
    heldBytes() {
      let n = 0;
      for (const v of meshes.values()) n += v;
      for (const v of buffers.values()) n += v;
      return n;
    },
    lose() {
      lost = true;
      meshes.clear();
      buffers.clear();
    },
    restore() {
      lost = false;
    },
  };
  return b;
}
