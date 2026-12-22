import { beforeAll, describe, expect, it } from "vitest";
import type { Scene } from "@slabyrinth/scene3d";
import {
  memorySceneSource,
  packScene,
  type MemoryBuild,
  type MemorySourceOptions,
  type PackedScene,
} from "../memorySceneSource";
import { SceneSourceError, type SceneProgress, type SceneSource, type SceneTarget } from "../sceneSource";
import { syntheticTown } from "../synthetic";
import { FRAMES_AHEAD } from "./backend";
import { View3dEngine, type EngineOptions } from "./engine";
import { fakeBackend, type FakeBackend } from "./fakeBackend";

const W = 1600;
const H = 900;

/** An engine on the fake backend with frames run by hand. */
function rig(opts: EngineOptions = {}): {
  engine: View3dEngine;
  backend: FakeBackend;
  queued: () => number;
  settle: (ticks?: number) => Promise<void>;
} {
  const queue: ((t: number) => void)[] = [];
  const backend = fakeBackend();
  const canvas = {
    clientWidth: W,
    clientHeight: H,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }) as DOMRect,
  };
  const engine = new View3dEngine(backend, canvas, {
    schedule: (fn) => queue.push(fn),
    cancelSchedule: () => undefined,
    reducedMotion: () => true,
    ...opts,
  });
  engine.resize(W, H);
  const settle = async (ticks = 400): Promise<void> => {
    let quiet = 0;
    for (let i = 0; i < ticks && quiet < 4; i++) {
      const fns = queue.splice(0);
      for (const f of fns) f(performance.now());
      await new Promise((r) => setTimeout(r, 0));
      quiet = fns.length === 0 && queue.length === 0 ? quiet + 1 : 0;
    }
  };
  return { engine, backend, queued: () => queue.length, settle };
}

let town: Scene;
let townBoxes: Scene;
beforeAll(async () => {
  town = await syntheticTown({ side: 192 });
  townBoxes = await syntheticTown({ side: 192, boxes: true });
});

const source = (b: MemoryBuild, o?: MemorySourceOptions): SceneSource =>
  memorySceneSource(new Map([["b1", b]]), o);

/**
 * A source scripted step by step, keeping every scene until it is closed (as main does): `scene(n)` says what the
 * n-th open lays out and how many pieces wait for detail; chunk replies can be held, and layouts (`laying(true)`: an
 * open waits until `laid()`, or fails with `laid(error)`; a newer open or a cancel stops it, as in main); layout
 * steps, detail and lost scenes are sent by hand.
 */
function scripted(scene: (n: number) => { scene: Scene; pending: number; detailBeforeReply?: boolean }): {
  src: SceneSource;
  opens: () => number;
  asked: SceneTarget[];
  cancels: () => number;
  held: () => number;
  closed: string[];
  hold: (on: boolean) => void;
  release: () => void;
  laying: (on: boolean) => void;
  laid: (error?: SceneSourceError) => void;
  layoutStep: (done: number) => void;
  detail: (sceneId: string) => void;
  lose: (sceneId: string) => void;
} {
  const scenes = new Map<string, PackedScene>();
  const listeners = new Set<(p: SceneProgress) => void>();
  const held: Array<() => void> = [];
  const closed: string[] = [];
  const asked: SceneTarget[] = [];
  let n = 0;
  let holding = false;
  let layingOn = false;
  let cancels = 0;
  let layout: ((error?: SceneSourceError) => void) | null = null;
  const laid = (error?: SceneSourceError): void => {
    const end = layout;
    layout = null;
    end?.(error);
  };
  const detail = (sceneId: string): void => {
    for (const fn of listeners) fn({ sceneId, stage: "detail", done: 1, total: 1 });
  };
  const answer = <T>(fn: () => T): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const go = (): void => {
        try {
          resolve(fn());
        } catch (e) {
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      };
      if (holding) held.push(go);
      else setTimeout(go, 0);
    });
  const get = (sceneId: string): PackedScene => {
    const s = scenes.get(sceneId);
    if (!s) throw new SceneSourceError("not-found", "That 3D view was closed.");
    return s;
  };
  const src: SceneSource = {
    label: "scripted",
    open: (target) => {
      const k = n++;
      const sceneId = `s${String(k + 1)}`;
      const what = scene(k);
      const p = packScene(what.scene, sceneId, "b1", what.pending);
      asked.push(target);
      laid(new SceneSourceError("cancelled", "Stopped."));
      if (layingOn)
        return new Promise((resolve, reject) => {
          layout = (error) => {
            if (error) {
              reject(error);
              return;
            }
            scenes.set(sceneId, p);
            resolve(p.header);
          };
        });
      scenes.set(sceneId, p);
      if (what.detailBeforeReply === true) detail(sceneId);
      return new Promise((r) =>
        setTimeout(() => {
          r(p.header);
        }, 0),
      );
    },
    chunks: (sceneId, ids) =>
      answer(() => {
        const s = get(sceneId);
        return { chunks: ids.flatMap((id) => s.chunks.get(id) ?? []), more: [] };
      }),
    meshes: (sceneId, keys) =>
      answer(() => {
        const s = get(sceneId);
        return { meshes: keys.flatMap((k) => s.meshes.get(k) ?? []), more: [] };
      }),
    cancel: () => {
      cancels++;
      laid(new SceneSourceError("cancelled", "Stopped."));
    },
    close: (sceneId) => {
      closed.push(sceneId);
      scenes.delete(sceneId);
    },
    onProgress: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  return {
    src,
    opens: () => n,
    asked,
    cancels: () => cancels,
    held: () => held.length,
    closed,
    laying: (on) => {
      layingOn = on;
    },
    laid,
    layoutStep: (done) => {
      for (const fn of listeners) fn({ sceneId: `s${String(n)}`, stage: "layout", done, total: 3 });
    },
    hold: (on) => {
      holding = on;
    },
    release: () => {
      for (const go of held.splice(0)) go();
    },
    detail,
    lose: (sceneId) => scenes.delete(sceneId),
  };
}

describe("viewer engine", () => {
  it("opens a scene, pulls the chunks in view and draws them", async () => {
    const { engine, backend, settle } = rig();
    const states: string[] = [];
    engine.on("state", (s) => states.push(s.kind));
    engine.open(source(town), { buildId: "b1" });
    await settle();
    expect(states[0]).toBe("loading");
    expect(states.at(-1)).toBe("ready");
    const st = engine.stats();
    expect(st.instancesDrawn).toBeGreaterThan(0);
    expect(st.firstFrameMs).not.toBeNull();
    expect(st.chunksLoaded).toBeGreaterThan(0);
    expect(backend.last.instances).toBeGreaterThan(0);
    // framed on the whole map: every chunk is in view, so all were pulled
    expect(st.instancesLoaded).toBe(town.instances.length);
  });

  it("draws only when something changed (no idle loop)", async () => {
    const { engine, backend, queued, settle } = rig();
    engine.open(source(town), { buildId: "b1" });
    await settle();
    const draws = backend.draws;
    expect(queued()).toBe(0);
    await settle(20);
    expect(backend.draws).toBe(draws);
    engine.orbit(10, 0);
    engine.orbit(10, 0);
    expect(queued()).toBe(1);
    await settle();
    expect(backend.draws).toBeGreaterThan(draws);
  });

  it("near the ground, swaps boxes for meshes as they arrive, under the budget", async () => {
    const { engine, backend, settle } = rig();
    engine.open(source(town), { buildId: "b1" });
    await settle();
    const cam = engine.getCamera();
    engine.setCamera({ ...cam, target: { x: 96, y: 0, z: 96 }, distance: 25, elevation: 30 });
    await settle();
    expect(backend.last.meshCalls).toBeGreaterThan(0);
    const st = engine.stats();
    expect(st.meshesResident).toBeGreaterThan(0);
    expect(st.gpuBytes).toBeLessThanOrEqual(st.gpuBudgetBytes);
  });

  it("only pulls the chunks a close view needs", async () => {
    const { engine, settle } = rig();
    engine.open(source(town), { buildId: "b1" });
    // set a close camera as soon as the header arrives (before any chunk)
    engine.on("header", () => {
      engine.setCamera({ target: { x: 10, y: 0, z: 10 }, distance: 12, bearing: 225, elevation: 30 });
    });
    await settle();
    const st = engine.stats();
    expect(st.chunksLoaded).toBeGreaterThan(0);
    expect(st.chunksLoaded).toBeLessThan(st.chunks);
  });

  it("swaps to the detailed scene when the shapes are read, keeping the camera", async () => {
    const { engine, backend, settle } = rig();
    const headers: number[] = [];
    engine.on("header", (h) => headers.push(h.pendingDetail));
    engine.open(source({ boxes: townBoxes, detail: town }, { detailAfterMs: 5 }), { buildId: "b1" });
    await settle(30);
    expect(headers[0]).toBeGreaterThan(0);
    const cam = { target: { x: 96, y: 0, z: 96 }, distance: 25, bearing: 200, elevation: 30 };
    engine.setCamera(cam);
    await new Promise((r) => setTimeout(r, 20));
    await settle();
    expect(headers).toHaveLength(2);
    expect(headers[1]).toBe(0);
    expect(engine.getCamera()).toEqual(cam);
    expect(backend.last.meshCalls).toBeGreaterThan(0);
  });

  it("hands over to the detailed scene: the boxes scene is drawn and served until the new header is here", async () => {
    const { engine, settle } = rig();
    const t = scripted((n) => (n === 0 ? { scene: townBoxes, pending: 5 } : { scene: town, pending: 0 }));
    const closedAtHeader: string[][] = [];
    engine.on("header", () => closedAtHeader.push([...t.closed]));
    const states: string[] = [];
    engine.on("state", (s) => states.push(s.kind));
    t.hold(true);
    engine.open(t.src, { buildId: "b1" });
    await settle(10);
    // the boxes scene's chunk requests are on their way (held) when its detail is done
    expect(t.held()).toBe(2);
    t.detail("s1");
    await settle(10);
    expect(t.opens()).toBe(2);
    expect(engine.header?.sceneId).toBe("s2");
    // the late replies for s1 arrive after the hand-over: dropped, and they hold no request slot of s2
    t.hold(false);
    t.release();
    await settle();
    expect(closedAtHeader).toEqual([[], []]);
    expect(t.closed).toEqual(["s1"]);
    expect(engine.stats().instancesLoaded).toBe(town.instances.length);
    expect(states).not.toContain("error");
  });

  it("swaps only while fewer pieces wait: pieces that can never be read do not lay the map out again and again", async () => {
    const { engine, settle } = rig();
    const t = scripted(() => ({ scene: townBoxes, pending: 5 }));
    engine.open(t.src, { buildId: "b1" });
    await settle(20);
    for (let i = 0; i < 5; i++) {
      t.detail(engine.header?.sceneId ?? "");
      await settle(20);
    }
    expect(t.opens()).toBe(2);
    expect(engine.state.kind).toBe("ready");
  });

  it("detail that finishes before the open's reply still brings the detailed scene", async () => {
    const { engine, settle } = rig();
    const t = scripted((n) =>
      n === 0 ? { scene: townBoxes, pending: 5, detailBeforeReply: true } : { scene: town, pending: 0 },
    );
    engine.open(t.src, { buildId: "b1" });
    await settle();
    expect(t.opens()).toBe(2);
    expect(engine.header?.pendingDetail).toBe(0);
  });

  it("a scene the source lost (its worker restarted) is opened again in place, keeping the camera", async () => {
    const { engine, backend, settle } = rig();
    const t = scripted(() => ({ scene: town, pending: 0 }));
    engine.open(t.src, { buildId: "b1" });
    await settle();
    const cam = { target: { x: 96, y: 0, z: 96 }, distance: 25, bearing: 200, elevation: 30 };
    engine.setCamera(cam);
    await settle();
    t.lose("s1");
    await settle();
    // (every shape is here since the first view, so nothing is asked for and nothing is missed)
    expect(t.opens()).toBe(1);
    // the graphics card is reset: the view asks for the shapes again, and the source answers "not found"
    backend.lose();
    engine.contextLost();
    backend.restore();
    engine.contextRestored();
    await settle();
    expect(t.opens()).toBe(2);
    expect(engine.header?.sceneId).toBe("s2");
    expect(engine.state.kind).toBe("ready");
    expect(engine.getCamera()).toEqual(cam);
    expect(backend.last.meshCalls).toBeGreaterThan(0);
  });

  it("survives losing the GPU context and draws again when it returns", async () => {
    const { engine, backend, settle } = rig();
    engine.open(source(town), { buildId: "b1" });
    await settle();
    backend.lose();
    engine.contextLost();
    expect(engine.state.kind).toBe("lost");
    engine.orbit(5, 0);
    await settle();
    backend.restore();
    engine.contextRestored();
    await settle();
    expect(engine.state.kind).toBe("ready");
    expect(backend.buffers.size).toBeGreaterThan(0);
    expect(backend.last.instances).toBeGreaterThan(0);
  });

  it("a first load that failed still says so after the GPU context was lost, and can be tried again", async () => {
    const { engine, backend, settle } = rig();
    const t = scripted(() => ({ scene: town, pending: 0 }));
    t.laying(true);
    engine.open(t.src, { version: 1 });
    t.laid(new SceneSourceError("failed", "The 3D view didn't answer in time."));
    await settle();
    expect(engine.state.kind).toBe("error");
    backend.lose();
    engine.contextLost();
    backend.restore();
    engine.contextRestored();
    await settle();
    expect(engine.state.kind).toBe("error");
    t.laying(false);
    engine.show({ version: 1 });
    await settle();
    expect(engine.state).toEqual({ kind: "ready" });
    expect(backend.last.instances).toBeGreaterThan(0);
  });

  it("degrades instead of failing when the GPU budget is tiny", async () => {
    const { engine, backend, settle } = rig({ gpuBudgetBytes: 256 * 1024 });
    const limited: boolean[] = [];
    engine.on("limited", (l) => limited.push(l));
    engine.open(source(town), { buildId: "b1" });
    await settle();
    engine.setCamera({ target: { x: 96, y: 0, z: 96 }, distance: 25, bearing: 225, elevation: 30 });
    await settle();
    expect(limited).toContain(true);
    expect(backend.heldBytes()).toBeLessThanOrEqual(256 * 1024);
    expect(backend.last.instances).toBeGreaterThan(0);
  });

  it("reports a missing scene as a typed error", async () => {
    const { engine, settle } = rig();
    engine.open(source(town), { buildId: "nope" });
    await settle();
    expect(engine.state).toMatchObject({ kind: "error", error: { code: "source", sourceCode: "not-found" } });
  });

  it("picks what is under the cursor and frames it", async () => {
    const { engine, settle } = rig();
    engine.open(source(town), { buildId: "b1" });
    await settle();
    const picks: (number | null)[] = [];
    engine.on("pick", (p) => picks.push(p ? p.id : null));
    // look straight down on a floor tile: it is at the picture's centre
    const floor = town.instances.find((i) => i.role === "floor" && i.layer !== "roof");
    expect(floor).toBeDefined();
    const at = floor ? { x: floor.at.x + 0.5, y: 0, z: floor.at.z + 0.5 } : { x: 0, y: 0, z: 0 };
    engine.setCamera({ target: at, distance: 30, bearing: 180, elevation: 89.5 });
    const p = engine.clickAt(W / 2, H / 2);
    expect(p).not.toBeNull();
    expect(picks).toEqual([p?.id]);
    expect(p?.levelName).toMatch(/^Level/);
    expect(engine.frameSelection()).toBe(true);
    await settle();
    expect(engine.getCamera().distance).toBeLessThan(40);
    if (p?.elementId) expect(engine.frameElement(p.elementId)).toBe(true);
    engine.select(null);
    expect(engine.selection).toBeNull();
  });

  it("says a picked piece's role, and hides pieces by role", async () => {
    const { engine, settle } = rig();
    engine.open(source(town), { buildId: "b1" });
    await settle();
    const floor = town.instances.find((i) => i.role === "floor" && i.layer !== "roof");
    if (!floor) throw new Error("the synthetic town has a floor piece");
    engine.setCamera({
      target: { x: floor.at.x + 0.5, y: 0, z: floor.at.z + 0.5 },
      distance: 30,
      bearing: 180,
      elevation: 89.5,
    });
    const p = engine.pickAt(W / 2, H / 2);
    expect(p?.role).toBe("floor");
    // the synthetic town's pieces come from no plan cell
    expect(p?.cell).toBeNull();
    // every floor hidden: the ray goes through to what is under it, never a floor
    engine.setHiddenRoles(["floor"]);
    expect(engine.getFilters().hiddenRoles.has("floor")).toBe(true);
    expect(engine.pickAt(W / 2, H / 2)?.role).not.toBe("floor");
    engine.setHiddenRoles([]);
    expect(engine.pickAt(W / 2, H / 2)?.role).toBe("floor");
  });

  it("never lets the camera under the ground or out of reach", async () => {
    const { engine, settle } = rig();
    engine.open(source(town), { buildId: "b1" });
    await settle();
    engine.setCamera({ target: { x: 1e6, y: -100, z: -1e6 }, distance: 1e7, bearing: 0, elevation: -45 });
    const c = engine.getCamera();
    const lim = engine.getLimits();
    expect(c.distance).toBeLessThanOrEqual(lim.maxDistance);
    expect(c.elevation).toBeGreaterThan(0);
    expect(c.target.y).toBeGreaterThanOrEqual(lim.ground);
    expect(c.target.x).toBeLessThanOrEqual(lim.box.max.x);
  });

  it("frees everything on close", async () => {
    const { engine, backend, settle } = rig();
    engine.open(source(town), { buildId: "b1" });
    await settle();
    engine.close();
    expect(backend.heldBytes()).toBe(0);
    expect(engine.header).toBeNull();
  });
});

describe("budgets on a 1024 × 1024 map (synthetic town, ≥ 300,000 pieces)", () => {
  it("first frame, frame time while moving, memory, and degradation", async () => {
    const t0 = performance.now();
    const big = await syntheticTown({ side: 1024 });
    const buildMs = performance.now() - t0;
    expect(big.instances.length).toBeGreaterThanOrEqual(300_000);
    const { engine, backend, settle } = rig();
    const open0 = performance.now();
    engine.open(source(big), { buildId: "b1" });
    const first = { ms: -1 };
    engine.on("frame", (s) => {
      if (first.ms < 0 && s.instancesDrawn > 0) first.ms = performance.now() - open0;
    });
    await settle(2000);
    const loadMs = performance.now() - open0;
    const overview = engine.stats();
    const heapMb = overview.sceneBytes / 1e6;
    // moving: orbit and fly over the map, one frame each (CPU side: planning + submission)
    const times: number[] = [];
    engine.on("frame", (s) => times.push(s.frameMs));
    for (let i = 0; i < 60; i++) {
      engine.orbit(3, 0);
      await settle(5);
    }
    engine.setCamera({ target: { x: 512, y: 0, z: 512 }, distance: 30, bearing: 225, elevation: 25 });
    await settle(200);
    for (let i = 0; i < 60; i++) {
      engine.pan(8, 0);
      await settle(5);
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)] ?? 0;
    const p95 = times[Math.floor(times.length * 0.95)] ?? 0;
    const close = engine.stats();
    console.log(
      `viewer budget: ${big.instances.length} pieces, ${overview.chunks} chunks; scene build ${buildMs.toFixed(0)} ms; ` +
        `first frame ${first.ms.toFixed(0)} ms, all loaded ${loadMs.toFixed(0)} ms; ` +
        `scene data in the viewer ${heapMb.toFixed(1)} MB; overview ${overview.drawCalls} calls ${overview.triangles} tris lod ${overview.lodChunks.join("/")}; ` +
        `moving frame median ${median.toFixed(2)} ms p95 ${p95.toFixed(2)} ms; close ${close.drawCalls} calls ${close.triangles} tris ` +
        `meshes ${close.meshesResident}/${close.meshesWithDetail}; GPU ${(close.gpuBytes / 1e6).toFixed(1)} MB`,
    );
    expect(first.ms).toBeGreaterThanOrEqual(0);
    expect(first.ms).toBeLessThan(5000);
    expect(overview.triangles).toBeLessThanOrEqual(3_000_000 + overview.chunks * 64 * 12);
    expect(overview.drawCalls).toBeLessThanOrEqual(6_000);
    expect(median).toBeLessThan(16);
    expect(close.gpuBytes).toBeLessThanOrEqual(close.gpuBudgetBytes);
    expect(backend.heldBytes()).toBeLessThan(384 * 1024 * 1024);
    // about 60 bytes per piece (the wire's arrays and a world box)
    expect(overview.sceneBytes / big.instances.length).toBeLessThan(80);
    // a tiny budget on the same map: detail is limited, nothing fails
    // (at a chosen detail: Automatic's first step draws this map as summaries alone, which do not even fit)
    const tiny = rig({ gpuBudgetBytes: 4 * 1024 * 1024 });
    tiny.engine.setDetail("medium");
    tiny.engine.open(source(big), { buildId: "b1" });
    await tiny.settle(2000);
    expect(tiny.backend.heldBytes()).toBeLessThanOrEqual(4 * 1024 * 1024);
    expect(tiny.engine.stats().instancesDrawn + tiny.backend.last.instances).toBeGreaterThan(0);
    expect(tiny.engine.state.kind).toBe("ready");
    // and it comes to rest: what does not fit is not tried again at every frame
    const draws = tiny.backend.draws;
    await tiny.settle(50);
    expect(tiny.backend.draws).toBe(draws);
  }, 120_000);
});

/** The town in real colours: every game mesh with a colour per vertex (boxes have none). */
function inColour(s: Scene): Scene {
  const meshes = new Map(
    [...s.meshes].map(([k, m]) => {
      if (k.startsWith("box:")) return [k, m] as const;
      const n = m.positions.length / 3;
      const rgb = new Uint8Array(n * 3).fill(140);
      return [
        k,
        {
          ...m,
          colours: {
            vertex: rgb,
            submesh: rgb,
            alpha: new Uint8Array(n).fill(255),
            fallback: new Uint8Array(n),
            rgb: [140, 140, 140] as [number, number, number],
            area: 1,
            fallbackArea: 0,
          },
        },
      ] as const;
    }),
  );
  return { ...s, meshes, colourMode: "true" };
}

describe("viewer engine: another version while one is drawn", () => {
  const cam = { target: { x: 96, y: 0, z: 96 }, distance: 25, bearing: 200, elevation: 30 };
  const near = (a: { bearing: number; distance: number }, b: typeof cam): boolean =>
    Math.abs(a.bearing - b.bearing) < 1e-6 && Math.abs(a.distance - b.distance) < 1e-6;

  /** v1 on screen, the camera close to the ground, and v2 asked for and still being laid out. */
  async function v2OnItsWay(second: Scene = town) {
    const r = rig();
    const t = scripted((n) => ({ scene: n === 0 ? town : second, pending: 0 }));
    r.engine.open(t.src, { version: 1 });
    await r.settle();
    expect(r.engine.state).toEqual({ kind: "ready" });
    r.engine.setCamera(cam);
    await r.settle();
    t.laying(true);
    r.engine.show({ version: 2 });
    return { ...r, t };
  }

  it("the map drawn stays, turns and says how far the next one is, until that one is here", async () => {
    const { engine, backend, settle, t } = await v2OnItsWay();
    expect(engine.state).toEqual({ kind: "ready", next: { kind: "loading", progress: null } });
    t.layoutStep(1);
    expect(engine.state).toMatchObject({ kind: "ready", next: { kind: "loading", progress: { done: 1 } } });
    const draws = backend.draws;
    engine.orbit(15, 0);
    await settle();
    expect(backend.draws).toBeGreaterThan(draws);
    expect(backend.last.instances).toBeGreaterThan(0);
    expect(engine.header?.sceneId).toBe("s1");
    expect(t.closed).toEqual([]);

    t.laid();
    await settle();
    expect(engine.header?.sceneId).toBe("s2");
    expect(engine.state).toEqual({ kind: "ready" });
    expect(t.closed).toEqual(["s1"]);
    // about the same ground: the camera stays where the GM turned it
    expect(near(engine.getCamera(), { ...cam, bearing: 215 })).toBe(true);
  });

  it("a map on other ground is framed anew", async () => {
    const { engine, settle, t } = await v2OnItsWay(await syntheticTown({ side: 64 }));
    t.laid();
    await settle();
    expect(engine.header?.sceneId).toBe("s2");
    expect(near(engine.getCamera(), cam)).toBe(false);
    expect(engine.getCamera().target.x).toBeLessThan(64);
  });

  it("a third version asked for meanwhile wins: the second never shows", async () => {
    const { engine, settle, t } = await v2OnItsWay();
    const headers: string[] = [];
    engine.on("header", (h) => headers.push(h.sceneId));
    engine.show({ version: 3 });
    await settle();
    expect(t.asked.map((x) => x.version)).toEqual([1, 2, 3]);
    expect(engine.state).toMatchObject({ kind: "ready", next: { kind: "loading" } });
    t.laid();
    await settle();
    expect(headers).toEqual(["s3"]);
    expect(engine.state).toEqual({ kind: "ready" });
  });

  it("a load that fails or is stopped leaves the map drawn, and asked again it tries again", async () => {
    for (const failure of [
      new SceneSourceError("cancelled", "Stopped."),
      new SceneSourceError("failed", "This map is too big to show in 3D on this PC."),
    ]) {
      const { engine, backend, settle, t } = await v2OnItsWay();
      t.laid(failure);
      await settle();
      expect(engine.state).toEqual({
        kind: "ready",
        next: {
          kind: "failed",
          error: { code: "source", sourceCode: failure.code, message: failure.message },
        },
      });
      const draws = backend.draws;
      engine.orbit(15, 0);
      await settle();
      expect(backend.draws).toBeGreaterThan(draws);
      expect(engine.header?.sceneId).toBe("s1");
      expect(t.closed).toEqual([]);

      t.laying(false);
      engine.show({ version: 2 });
      await settle();
      expect(engine.header?.sceneId).toBe("s3");
      expect(engine.state).toEqual({ kind: "ready" });
    }
  });

  it("shapes read while another version was on its way are taken when that one is stopped or fails", async () => {
    for (const failure of [
      new SceneSourceError("cancelled", "Stopped."),
      new SceneSourceError("failed", "The 3D view didn't answer in time."),
    ]) {
      const { engine, settle } = rig();
      const t = scripted((n) => (n === 0 ? { scene: townBoxes, pending: 100 } : { scene: town, pending: 0 }));
      engine.open(t.src, { version: 1 });
      await settle();
      t.laying(true);
      engine.show({ version: 2 });
      t.detail("s1");
      await settle();
      expect(t.opens()).toBe(2);
      t.laying(false);
      t.laid(failure);
      await settle();
      // v1 again, with its shapes; what became of v2 is still said
      expect(t.asked.map((x) => x.version)).toEqual([1, 2, 1]);
      expect(engine.header?.sceneId).toBe("s3");
      expect(engine.header?.pendingDetail).toBe(0);
      expect(engine.state).toMatchObject({ kind: "ready", next: { kind: "failed" } });
    }
  });

  it("back to the version drawn: what was on its way is stopped, nothing is laid out again", async () => {
    const { engine, settle, t } = await v2OnItsWay();
    engine.show({ version: 1 });
    await settle();
    expect(t.cancels()).toBe(1);
    expect(t.opens()).toBe(2);
    expect(engine.header?.sceneId).toBe("s1");
    expect(engine.state).toEqual({ kind: "ready" });
  });

  it("a new scene's first picture waits for its pieces, but not for ever", async () => {
    let now = 0;
    const { engine, backend, settle } = rig({ now: () => now });
    const t = scripted(() => ({ scene: town, pending: 0 }));
    engine.open(t.src, { version: 1 });
    await settle();
    const whole = backend.last.instances;
    const draws = backend.draws;
    t.hold(true);
    engine.show({ version: 2 });
    await settle();
    // the header is here, its pieces are not: the last picture stays, and the view still says "loading"
    expect(engine.header?.sceneId).toBe("s2");
    expect(backend.draws).toBe(draws);
    expect(engine.state).toMatchObject({ kind: "ready", next: { kind: "loading" } });
    t.release();
    t.hold(false);
    await settle();
    expect(backend.draws).toBeGreaterThan(draws);
    expect(backend.last.instances).toBe(whole);
    expect(engine.state).toEqual({ kind: "ready" });

    // pieces that do not come: after a moment the view draws what it has
    t.hold(true);
    engine.show({ version: 3 });
    await settle();
    const before = backend.draws;
    now += 5000;
    engine.orbit(1, 0);
    await settle();
    expect(backend.draws).toBeGreaterThan(before);
    expect(engine.state).toEqual({ kind: "ready" });
  });
});

describe("viewer engine: 3D detail", () => {
  /** The engine's clock: it stands still but for what the tests let pass. */
  let passed = 0;
  /** The town from far off, all of it here, on a quick card or on `card`; `shown`: each picture's. */
  async function farOff({ detail, card }: { detail?: "low"; card?: FakeBackend["cardMs"] } = {}) {
    const r = rig({ now: () => passed });
    if (card !== undefined) r.backend.cardMs = card;
    if (detail) r.engine.setDetail(detail);
    const shown: { max: number; blocks: number }[] = [];
    r.engine.on("frame", (s) => shown.push({ max: s.maxTriangles, blocks: s.lodChunks[1] + s.lodChunks[2] }));
    const t = scripted(() => ({ scene: town, pending: 0 }));
    r.engine.open(t.src, { version: 1 });
    await r.settle();
    return { ...r, t, shown };
  }
  /** `n` frames, the view turned a little for each: `idle` ms after the last one, drawn `waits` ms later. */
  async function turn(
    engine: View3dEngine,
    settle: (ticks?: number) => Promise<void>,
    n: number,
    { idle = 0, waits = 16 } = {},
  ) {
    for (let i = 0; i < n; i++) {
      passed += idle;
      engine.orbit(1, 0);
      passed += waits;
      await settle(1);
    }
  }

  it("another detail shows in the open view at once, with nothing loaded again", async () => {
    const { engine, settle, t } = await farOff();
    expect(engine.stats().lodChunks.slice(1)).toEqual([0, 0]);
    engine.setDetail("low");
    await settle();
    expect(engine.stats().lodChunks[0]).toBe(0);
    engine.setDetail("high");
    await settle();
    expect(engine.stats().lodChunks.slice(1)).toEqual([0, 0]);
    expect(engine.stats().errorPx).toBe(0);
    expect(t.opens()).toBe(1);
    expect(engine.header?.sceneId).toBe("s1");
  });

  it("a detail set before the first scene holds from its first picture", async () => {
    const { engine } = await farOff({ detail: "low" });
    expect(engine.stats().lodChunks[0]).toBe(0);
  });

  describe("Automatic", () => {
    /** A card that needs `ms` for a frame, and `perMillion` more for each million triangles; the clock goes on by it. */
    const card =
      (ms: number, perMillion = 0): FakeBackend["cardMs"] =>
      (list) => {
        const took = ms + (perMillion * list.triangles) / 1e6;
        passed += took;
        return took;
      };

    it("has a fast card at real shapes before its first picture, and rests when it is there", async () => {
      const { engine, backend, queued, shown } = await farOff({ card: card(2) });
      expect(backend.hidden).toBeGreaterThan(0);
      expect(shown.filter((s) => s.blocks > 0)).toEqual([]);
      expect(engine.stats().maxTriangles).toBeGreaterThan(500_000);
      // a view that nothing can be added to asks for no more frames
      expect(queued()).toBe(0);
      expect(backend.draws).toBeLessThan(40);
    });

    it("never gives a card far too slow a heavy frame, nor makes copies it will not draw", async () => {
      const { engine, backend, settle, queued, shown } = await farOff({ card: card(300, 300) });
      engine.zoom(0.3);
      await settle();
      await turn(engine, settle, 30, { waits: 0 });
      expect([...new Set(shown.map((s) => s.max))]).toEqual([500_000]);
      expect(shown.at(-1)?.blocks).toBeGreaterThan(0);
      expect(engine.stats().meshesResident).toBeGreaterThan(0);
      expect(backend.meshes.size).toBe(engine.stats().meshesResident);
      expect(queued()).toBe(0);
      // where the GM asks for more, the copies are made from the shapes that are here
      engine.setDetail("medium");
      await settle();
      expect(backend.meshes.size).toBeGreaterThan(engine.stats().meshesResident);
      expect(engine.stats().lodChunks.slice(1)).toEqual([0, 0]);
    });

    it("draws no more frames than the card can catch up with, unless it seems stuck", async () => {
      const { engine, backend, settle } = await farOff({ card: card(2) });
      backend.unfinished = FRAMES_AHEAD;
      const draws = backend.draws;
      await turn(engine, settle, 20);
      expect(backend.draws).toBe(draws);
      backend.unfinished = 0;
      await settle();
      expect(backend.draws).toBeGreaterThan(draws);
      const later = backend.draws;
      backend.unfinished = FRAMES_AHEAD;
      await turn(engine, settle, 1, { waits: 6000 });
      expect(backend.draws).toBe(later + 1);
    });

    it("does not wait for a driver that never says a frame is done, but for a moment, and draws little there", async () => {
      const { engine, backend, settle, shown } = await farOff({ card: null });
      // it has its first frames, and is waited for
      expect(backend.draws + backend.hidden).toBe(FRAMES_AHEAD);
      passed += 1000;
      await settle();
      const draws = backend.draws;
      await turn(engine, settle, 20);
      expect(backend.draws).toBe(draws + 20);
      expect([...new Set(shown.map((s) => s.max))]).toEqual([500_000]);
      // one that was only late is waited for again from its first answer on
      backend.cardMs = card(2);
      await turn(engine, settle, 2);
      backend.unfinished = FRAMES_AHEAD;
      const later = backend.draws;
      await turn(engine, settle, 20, { waits: 100 });
      expect(backend.draws).toBe(later);
    });

    it("asks less of a card that gets slow, and does not swing back", async () => {
      const { engine, backend, settle, shown } = await farOff({ card: card(1) });
      await turn(engine, settle, 60);
      expect(engine.stats().maxTriangles).toBe(8_000_000);
      shown.length = 0;
      backend.cardMs = card(0, 60);
      await turn(engine, settle, 80);
      backend.cardMs = card(1);
      await turn(engine, settle, 60);
      const seen = shown.map((s) => s.max).filter((m, i, all) => m !== all[i - 1]);
      expect(seen).toEqual([8_000_000, 3_000_000, 1_000_000, 500_000]);
      expect(engine.stats().gpuMs).toBe(1);
      // a detail the GM chose is theirs, however long the card takes
      engine.setDetail("high");
      backend.cardMs = card(400);
      await turn(engine, settle, 40);
      expect(engine.stats().maxTriangles).toBe(60_000_000);
    });

    it("does not take a card that slept between single frames (the wheel, a notch a second) for a weak one", async () => {
      const { engine, backend, settle } = await farOff({ card: card(1) });
      await turn(engine, settle, 60);
      // measured: a good card just woken
      backend.cardMs = card(40);
      await turn(engine, settle, 100, { idle: 1000 });
      expect(engine.stats().maxTriangles).toBe(8_000_000);
      // nor by the first frames of a move after a rest
      for (let move = 0; move < 10; move++) {
        passed += 3000;
        await turn(engine, settle, 6);
      }
      expect(engine.stats().maxTriangles).toBe(8_000_000);
    });

    it("helps a card so slow that its frames are far apart while the view moves", async () => {
      const { engine, backend, settle } = await farOff({ card: card(1) });
      await turn(engine, settle, 60);
      backend.cardMs = card(300);
      await turn(engine, settle, 12);
      expect(engine.stats().maxTriangles).toBeLessThan(8_000_000);
    });
  });
});

describe("viewer engine colours: a switch that cannot finish", () => {
  it("a colour switch that is stopped or fails says so instead of switching for good", async () => {
    for (const failure of [
      new SceneSourceError("cancelled", "Stopped."),
      new SceneSourceError("failed", "The 3D view didn't answer in time."),
    ]) {
      const { engine, settle } = rig();
      const mem = source({ kind: town, colour: inColour(town) });
      let opens = 0;
      const src: SceneSource = {
        ...mem,
        open: (t) => (++opens === 1 ? mem.open(t) : Promise.reject(failure)),
      };
      engine.open(src, { buildId: "b1" });
      await settle();
      expect(engine.state.kind).toBe("ready");
      engine.show({ buildId: "b1", colour: true });
      await settle();
      expect(opens).toBe(2);
      // the busy "switching" state ends: the view says what happened (and offers Try again on the tab), and the
      // scene in the old colours stays
      expect(engine.state).toMatchObject({
        kind: "ready",
        next: { kind: "failed", error: { code: "source", sourceCode: failure.code } },
      });
      expect(engine.colour).toBe(false);
    }
  });
});

describe("viewer engine colours", () => {
  it("draws a real-colour scene with its meshes' colours; switching swaps in place and keeps the camera", async () => {
    const { engine, backend, settle } = rig();
    const asked: boolean[] = [];
    const mem = source({ kind: town, colour: inColour(town) });
    const src: SceneSource = {
      ...mem,
      open: (t) => {
        asked.push(t.colour === true);
        return mem.open(t);
      },
    };
    const headers: boolean[] = [];
    engine.on("header", (h) => headers.push(h.trueColour != null));
    engine.open(src, { buildId: "b1", colour: true });
    await settle();
    const cam = { target: { x: 96, y: 0, z: 96 }, distance: 25, bearing: 200, elevation: 30 };
    engine.setCamera(cam);
    await settle();
    expect(engine.colour).toBe(true);
    expect(backend.last.uniforms?.trueColour).toBe(true);
    expect(backend.colourUploads).toBeGreaterThan(0);
    // the class colours the shader falls back to, in header order
    expect(Array.from(backend.last.uniforms?.classRgb.slice(0, 3) ?? [])).toEqual(
      engine.header?.classes[0]?.rgb.map((v) => Math.fround(v / 255)),
    );

    const uploads = backend.colourUploads;
    const real = { buildId: "b1", colour: true };
    engine.show({ buildId: "b1" });
    engine.show({ buildId: "b1" }); // the same again: nothing
    await settle();
    expect(asked).toEqual([true, false]);
    expect(headers).toEqual([true, false]);
    expect(engine.colour).toBe(false);
    expect(backend.last.uniforms?.trueColour).toBe(false);
    expect(backend.colourUploads).toBe(uploads); // by kind: no colours sent to the GPU
    expect(backend.last.meshCalls).toBeGreaterThan(0);
    expect(engine.getCamera()).toEqual(cam);

    // switched twice while the first switch is on its way: ends in the colours asked last
    engine.show(real);
    engine.show({ buildId: "b1" });
    engine.show(real);
    await settle();
    expect(engine.colour).toBe(true);
    expect(headers.at(-1)).toBe(true);
    expect(engine.state.kind).toBe("ready");
    expect(engine.getCamera()).toEqual(cam);
  });
});
