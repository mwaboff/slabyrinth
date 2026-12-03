/**
 * The 3D view's scenes and the model's pictures through the real scene-worker handler run in-process: chunks and
 * meshes on demand under the reply cap, the mesh budget (boxes past it), cancellation and the out-of-memory retry
 * with boxes, deterministic pictures, and the large synthetic map's numbers. Temp dirs, synthetic meshes only.
 */
import * as fsp from "node:fs/promises";
import type { MapPlan } from "@slabyrinth/core";
import { installMeshSource, legible, type BundleExtractor } from "@slabyrinth/scene3d";
import { afterEach, describe, expect, it } from "vitest";
import type { IpcEvents, View3dHeader, View3dMesh } from "../../../shared/ipc";
import type { ProjectFile } from "../../../shared/project";
import { FIXTURE_PLAN } from "../../fixturePlan";
import { memoryLogger } from "../../logger";
import { createMeshHandler } from "../../workers/meshHandler";
import type { MeshWorkerRequest, MeshWorkerResponse } from "../../workers/meshProtocol";
import { createSceneHandler } from "../../workers/sceneHandler";
import { sceneWorkerLoop } from "../../workers/sceneLoop";
import type {
  SceneWorkerMessage,
  SceneWorkerRequest,
  SceneWorkerResponse,
} from "../../workers/sceneProtocol";
import { DiskMeshCache, cacheStats } from "../meshes/diskCache";
import { MeshService } from "../meshes/meshService";
import type { ScenePort } from "./sceneLane";
import {
  gridPlan,
  inProcessPort,
  oomError,
  syntheticInstall,
  SYNTH_COLOUR,
  SYNTH_INSTALL,
  tempDir,
} from "../testing/view3dRig";
import { TOO_BIG, View3dService, type SceneOwner } from "./view3dService";

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await fsp.rm(d, { recursive: true, force: true });
});

type TestPort = ScenePort & { terminated: boolean; posted: SceneWorkerMessage[] };
type Handler = (msg: SceneWorkerRequest, post: (r: SceneWorkerResponse) => void) => Promise<void>;

/** A scene worker in-process: the real queue (sceneLoop) over `handle` (a fresh scene keeper per worker). */
const scenePort = (handle: Handler): TestPort =>
  inProcessPort<SceneWorkerMessage, SceneWorkerResponse>(sceneWorkerLoop(handle));

/** A scene keeper whose builds take `ms` longer (a big map's layout). */
function slowBuilds(ms: number): Handler {
  const handle = createSceneHandler();
  return async (msg, post) => {
    if (msg.type === "build") await sleep(ms);
    await handle(msg, post);
  };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** A scene keeper that starts every job and never finishes it. */
const hung: Handler = () => new Promise<void>(() => undefined);

interface Rig {
  svc: View3dService;
  meshes: MeshService;
  events: Array<{ c: string; p: unknown }>;
  ports: Array<TestPort & { owner: SceneOwner }>;
  install: ReturnType<typeof syntheticInstall>;
  cacheDir: string;
}

/** A project of `plans` (v1..vn); a synthetic install that knows `uuids` (none: no install). */
async function rig(
  plans: MapPlan[],
  o: {
    uuids?: string[];
    budget?: number;
    scenePort?: (n: number, owner: SceneOwner) => TestPort | null;
    deadlines?: { buildMs?: number; requestMs?: number };
    /** The reader's decoder (default: the synthetic install's, which reads every piece). */
    extract?: BundleExtractor;
    /** A piece reader that takes its job and never answers (a very slow first read). */
    stuckReader?: boolean;
  } = {},
): Promise<Rig> {
  const cacheDir = await tempDir("slab-v3d-");
  dirs.push(cacheDir);
  const install = syntheticInstall(o.uuids ?? []);
  const events: Rig["events"] = [];
  const emit = (c: string, p: unknown): void => {
    events.push({ c, p });
  };
  const meshHandler = createMeshHandler({ fs: install.fs, extract: o.extract ?? install.extract });
  const meshes = new MeshService({
    cacheDir,
    installPath: () => Promise.resolve(o.uuids ? SYNTH_INSTALL : null),
    enabled: () => true,
    spawn: () =>
      inProcessPort<MeshWorkerRequest, MeshWorkerResponse>(meshHandler, { never: o.stuckReader === true }),
    emit: emit,
    logger: memoryLogger(),
  });
  const ports: Rig["ports"] = [];
  const project = {
    history: {
      head: plans.length,
      versions: plans.map((_, i) => ({ number: i + 1, parentNumber: i })),
    },
    builds: [{ id: "b1", versionNumber: 1 }],
  } as unknown as ProjectFile;
  const svc = new View3dService({
    spawn: (owner) => {
      const p = o.scenePort?.(ports.length, owner) ?? scenePort(createSceneHandler({ fs: install.fs }));
      ports.push(Object.assign(p, { owner }));
      return p;
    },
    ...(o.deadlines ? { deadlines: o.deadlines } : {}),
    projects: {
      isOpen: true,
      getProject: () => project,
      getPlan: (v) => plans[(v ?? plans.length) - 1] ?? null,
    },
    inputs: () => ({ userPalettes: [], orientationOverride: null, catalog: null }),
    meshes,
    emit: emit,
    logger: memoryLogger(),
    ...(o.budget !== undefined ? { meshBudgetBytes: o.budget } : {}),
  });
  return { svc, meshes, events, ports, install, cacheDir };
}

/** The asset ids of a plan's scene (laid out once with boxes). */
async function uuidsOf(plan: MapPlan): Promise<string[]> {
  const r = await rig([plan]);
  const h = await r.svc.open({});
  const keys = h.meshes.map((m) => m.key.replace(/^box:/, ""));
  r.svc.dispose();
  return keys.filter((k) => k !== "?");
}

describe("3D view scenes", () => {
  it("lays out a plan in the worker; chunks and meshes come as typed arrays; boxes without an install", async () => {
    const r = await rig([FIXTURE_PLAN]);
    const h = await r.svc.open({});
    expect(h).toMatchObject({ version: 1, buildId: null, pendingDetail: 0, limited: null });
    expect(h.counts.instances).toBeGreaterThan(20);
    expect(h.counts.boxes).toBe(h.counts.instances);
    expect(h.boxes.reasons).toEqual([{ reason: "no-install", pieces: h.counts.instances }]);
    expect(r.events.some((e) => e.c === "view3d:progress")).toBe(true);
    const all = await r.svc.chunks({ sceneId: h.sceneId, chunkIds: h.chunks.map((c) => c.id) });
    expect(all.chunks.reduce((n, c) => n + c.count, 0)).toBe(h.counts.instances);
    expect(all.chunks[0]?.transform).toBeInstanceOf(Float32Array);
    const m = await r.svc.meshes({ sceneId: h.sceneId, keys: h.meshes.map((x) => x.key) });
    expect(m.meshes.length).toBe(h.meshes.length);
    // by build id: the build's plan version
    const b = await r.svc.open({ buildId: "b1" });
    expect(b).toMatchObject({ version: 1, buildId: "b1" });
    // hand-over: the scene the window showed is still served until the window closes it
    const ids = [h.chunks[0]?.id ?? ""];
    expect((await r.svc.chunks({ sceneId: h.sceneId, chunkIds: ids })).chunks).toHaveLength(1);
    // one scene per window: the next open releases every view scene but the one shown (b)
    const c = await r.svc.open({});
    await expect(r.svc.chunks({ sceneId: h.sceneId, chunkIds: ids })).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await r.svc.chunks({ sceneId: b.sceneId, chunkIds: ids })).chunks).toHaveLength(1);
    await r.svc.close(b.sceneId);
    await expect(r.svc.chunks({ sceneId: b.sceneId, chunkIds: ids })).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await r.svc.chunks({ sceneId: c.sceneId, chunkIds: ids })).chunks).toHaveLength(1);
    await expect(r.svc.open({ version: 9 })).rejects.toMatchObject({ code: "not_found" });
    r.svc.dispose();
  });

  it("game shapes come from the cache: boxes until read, then the detailed scene on opening again", async () => {
    const ids = await uuidsOf(FIXTURE_PLAN);
    const r = await rig([FIXTURE_PLAN], { uuids: ids });
    const first = await r.svc.open({});
    expect(first.pendingDetail).toBe(ids.length);
    expect(first.boxes.reasons[0]?.reason).toBe("not-read-yet");
    await r.meshes.warm([]); // the background read
    const done = r.events
      .filter((e) => e.c === "view3d:progress")
      .map((e) => e.p as IpcEvents["view3d:progress"])
      .filter((p) => p.sceneId === first.sceneId && p.stage === "detail");
    expect(done.at(-1)).toEqual({
      sceneId: first.sceneId,
      stage: "detail",
      done: ids.length,
      total: ids.length,
    });
    const second = await r.svc.open({});
    expect(second.pendingDetail).toBe(0);
    expect(second.counts.boxes).toBe(0);
    expect(second.meshes.every((m) => !m.box)).toBe(true);
    r.svc.dispose();
  });

  it("pieces that cannot be read are tried once: opening again reads nothing and waits for no detail", async () => {
    const ids = await uuidsOf(FIXTURE_PLAN);
    // a reader that decodes nothing (a game update our reader does not handle)
    const r = await rig([FIXTURE_PLAN], { uuids: ids, extract: () => new Map() });
    const bundleReads = (): number => r.install.reads.filter((x) => x.includes("/Assets/")).length;
    const first = await r.svc.open({});
    expect(first.pendingDetail).toBe(ids.length);
    await r.meshes.warm([]);
    const read = bundleReads();
    expect(read).toBeGreaterThan(0);
    // the window's swap after "detail" (or reopening the tab): nothing new to read, so no detail to wait for
    const second = await r.svc.open({});
    expect(second.pendingDetail).toBe(0);
    await r.meshes.warm([]);
    expect(bundleReads()).toBe(read);
    const detail = r.events
      .map((e) => e.p as IpcEvents["view3d:progress"])
      .filter((p) => p.sceneId === second.sceneId && p.stage === "detail");
    expect(detail).toEqual([]);
    // clearing the cache starts over
    await r.svc.meshesApi.clear();
    expect((await r.svc.open({})).pendingDetail).toBe(ids.length);
    r.svc.dispose();
  });

  it("past the mesh budget pieces are boxes and the header says detail was limited", async () => {
    const ids = await uuidsOf(FIXTURE_PLAN);
    const r = await rig([FIXTURE_PLAN], { uuids: ids, budget: 3 * 500 });
    await r.svc.open({});
    await r.meshes.warm([]);
    const h = await r.svc.open({});
    expect(h.limited).toMatch(/Detail limited/);
    expect(h.boxes.reasons.map((x) => x.reason)).toContain("budget");
    expect(h.meshes.filter((m) => !m.box).length).toBeGreaterThan(0);
    expect(h.meshes.filter((m) => !m.box).reduce((n, m) => n + m.bytes, 0)).toBeLessThan(3 * 500 + 2000);
    r.svc.dispose();
  });

  it("view3d:cancel stops the layout: the open fails 'cancelled' and the worker is stopped", async () => {
    const r = await rig([FIXTURE_PLAN], {
      // the first worker starts the layout and never finishes it
      scenePort: (n) => (n === 0 ? scenePort(hung) : null),
    });
    const opening = r.svc.open({});
    await new Promise((res) => setTimeout(res, 10));
    r.svc.cancel(undefined);
    await expect(opening).rejects.toMatchObject({ code: "cancelled" });
    expect(r.ports[0]?.terminated).toBe(true);
    // the next request starts a new worker
    const h = await r.svc.open({});
    expect(h.counts.instances).toBeGreaterThan(0);
    r.svc.dispose();
  });

  it("a worker out of memory lays the scene out once more with boxes only, and says so", async () => {
    const r = await rig([FIXTURE_PLAN], {
      scenePort: (n) =>
        n === 0
          ? inProcessPort<SceneWorkerMessage, SceneWorkerResponse>(() => undefined, { failWith: oomError() })
          : null,
    });
    const h = await r.svc.open({});
    expect(h.limited).toBe(TOO_BIG);
    expect(h.counts.boxes).toBe(h.counts.instances);
    r.svc.dispose();
  });

  it("a large synthetic map: layout, chunks under the 8 MB cap, a picture, within budget", async () => {
    // 24 × 24 walled rooms of 8 × 8 on a 242 × 242 level
    const plan = gridPlan(24);
    const r = await rig([plan]);
    const heap0 = process.memoryUsage().heapUsed;
    const t0 = performance.now();
    const h = await r.svc.open({});
    const layoutMs = performance.now() - t0;
    const ids = h.chunks.map((c) => c.id);
    let fetched = 0;
    let replies = 0;
    let pending = ids;
    while (pending.length > 0) {
      const got = await r.svc.chunks({ sceneId: h.sceneId, chunkIds: pending });
      replies++;
      fetched += got.chunks.reduce((n, c) => n + c.count, 0);
      pending = got.more;
    }
    const t1 = performance.now();
    const pic = await r.svc.render3d({ shots: ["overview"] });
    const pictureMs = performance.now() - t1;
    const heapMb = (process.memoryUsage().heapUsed - heap0) / 1e6;
    console.info(
      `large map: ${String(h.counts.instances)} pieces in ${String(h.chunks.length)} chunks, layout ${String(Math.round(layoutMs))} ms, ` +
        `${String(replies)} chunk replies, picture ${String(Math.round(pictureMs))} ms, heap +${String(Math.round(heapMb))} MB`,
    );
    expect(h.counts.instances).toBeGreaterThan(20_000);
    expect(fetched).toBe(h.counts.instances);
    expect(h.chunks.every((c) => c.bytes < 8 * 1024 * 1024)).toBe(true);
    expect([...pic.png.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    expect(layoutMs).toBeLessThan(60_000);
    expect(pictureMs).toBeLessThan(20_000);
    r.svc.dispose();
  }, 120_000);
});

describe("the model's 3D pictures", () => {
  it("one numbered sheet, captions per view, the same bytes for the same request", async () => {
    const r = await rig([FIXTURE_PLAN]);
    const a = await r.svc.render3d({});
    const b = await r.svc.render3d({});
    expect(Buffer.from(a.png).equals(Buffer.from(b.png))).toBe(true);
    expect(a.captions.length).toBeGreaterThan(0);
    expect(a.captions.length).toBeLessThanOrEqual(4);
    a.captions.forEach((c, i) => {
      expect(c.startsWith(`${String(i + 1)}. `)).toBe(true);
    });
    expect(a.captions[0]).toMatch(/boxes: \d+/);
    // 1024 × 768 PNG
    const dv = new DataView(a.png.buffer, a.png.byteOffset);
    expect([dv.getUint32(16), dv.getUint32(20)]).toEqual([1024, 768]);
    const one = await r.svc.render3d({ shots: ["overview"], max: 1 });
    expect(one.captions).toHaveLength(1);
    expect(one.captions[0]).toMatch(/^1\. The whole map/);
    const lvl = await r.svc.render3d({
      shots: [`level:${FIXTURE_PLAN.levels[0]?.id ?? ""}`, "front:nowhere"],
    });
    expect(lvl.captions).toHaveLength(1);
    expect(lvl.suggestions).toMatch(/Nothing to show for: front:nowhere/);
    // the scene checks' findings for the pieces in view come first in the text
    expect(a.suggestions).toMatch(/^Measured on the pieces in view/);
    r.svc.dispose();
  });

  it("changed: frames what the last version added or changed", async () => {
    const v2: MapPlan = structuredClone(FIXTURE_PLAN);
    const l = v2.levels[0];
    if (!l) throw new Error("fixture");
    l.areas.push({ id: "annex", kind: "room", shape: { type: "rect", x: 1, y: 14, w: 5, h: 4 } } as never);
    l.bounds = { ...l.bounds, h: Math.max(l.bounds.h, 20) };
    const r = await rig([FIXTURE_PLAN, v2]);
    const p = await r.svc.render3d({ shots: ["changed"] });
    expect(p.captions).toHaveLength(1);
    expect(p.captions[0]).toMatch(/What the last change touched: annex/);
    r.svc.dispose();
  });

  it("without a wait, pieces not read yet are boxes; they are read for the next picture", async () => {
    const ids = await uuidsOf(FIXTURE_PLAN);
    const r = await rig([FIXTURE_PLAN], { uuids: ids });
    const first = await r.svc.render3d({ shots: ["overview"], max: 1 });
    expect(first.captions[0]).toMatch(/boxes: \d+/);
    await r.meshes.warm([]);
    r.svc.dispose();
  });

  it("with a wait, pieces not read yet are read first (with progress) and the picture has their shapes", async () => {
    const ids = await uuidsOf(FIXTURE_PLAN);
    const r = await rig([FIXTURE_PLAN], { uuids: ids });
    const progress: Array<[number, number]> = [];
    const pic = await r.svc.render3d({ shots: ["overview"], max: 1 }, undefined, {
      ms: 60_000,
      onProgress: (done, total) => progress.push([done, total]),
    });
    expect(pic.captions[0]).not.toMatch(/boxes/);
    expect(progress[0]).toEqual([0, 0]);
    expect(progress.at(-1)?.[0]).toBe(progress.at(-1)?.[1]);
    expect(progress.length).toBeGreaterThan(1);
    r.svc.dispose();
  });

  it("past the wait's bound the picture is taken with boxes; Stop during the wait ends it", async () => {
    const ids = await uuidsOf(FIXTURE_PLAN);
    const r = await rig([FIXTURE_PLAN], { uuids: ids, stuckReader: true });
    const pic = await r.svc.render3d({ shots: ["overview"], max: 1 }, undefined, { ms: 30 });
    expect(pic.captions[0]).toMatch(/boxes: \d+/);
    const s = await rig([FIXTURE_PLAN], { uuids: ids, stuckReader: true });
    const stop = new AbortController();
    const waiting = s.svc.render3d({ shots: ["overview"] }, stop.signal, { ms: 60_000 });
    await new Promise((res) => setTimeout(res, 30));
    stop.abort();
    await expect(waiting).rejects.toMatchObject({ code: "cancelled" });
    r.svc.dispose();
    s.svc.dispose();
  });
});

describe("each owner's work stays its own (review A2)", () => {
  it("a request queued behind a long layout gets its full deadline: time queued does not count", async () => {
    const r = await rig([FIXTURE_PLAN], {
      deadlines: { requestMs: 80 },
      scenePort: () => scenePort(slowBuilds(250)),
    });
    const h = await r.svc.open({});
    // the window's swap lays the scene out again (250 ms) while it keeps pulling from the scene it shows
    const swapping = r.svc.open({});
    await sleep(20);
    const got = await r.svc.chunks({ sceneId: h.sceneId, chunkIds: [h.chunks[0]?.id ?? ""] });
    expect(got.chunks).toHaveLength(1);
    const next = await swapping;
    expect(next.sceneId).not.toBe(h.sceneId);
    expect(r.ports.filter((p) => p.owner === "view").map((p) => p.terminated)).toEqual([false]);
    r.svc.dispose();
  });

  it("opening the 3D tab again while the model's picture is made leaves the picture alone", async () => {
    const r = await rig([FIXTURE_PLAN], {
      scenePort: (_n, owner) => (owner === "model" ? scenePort(slowBuilds(200)) : null),
    });
    const picture = r.svc.render3d({ shots: ["overview"] });
    await sleep(20);
    // the GM opens the tab, then opens it again at once (the first layout is cancelled)
    const a = r.svc.open({});
    const b = r.svc.open({});
    await expect(a).rejects.toMatchObject({ code: "cancelled" });
    expect((await b).counts.instances).toBeGreaterThan(0);
    const p = await picture;
    expect(p.captions).toHaveLength(1);
    r.svc.dispose();
  });

  it("Stop in chat stops the model's picture only: the 3D tab's scene stays", async () => {
    const r = await rig([FIXTURE_PLAN], {
      scenePort: (_n, owner) => (owner === "model" ? scenePort(hung) : null),
    });
    const h = await r.svc.open({});
    const stop = new AbortController();
    const picture = r.svc.render3d({}, stop.signal);
    await sleep(20);
    stop.abort();
    await expect(picture).rejects.toMatchObject({ code: "cancelled" });
    expect(r.ports.find((p) => p.owner === "model")?.terminated).toBe(true);
    const got = await r.svc.chunks({ sceneId: h.sceneId, chunkIds: [h.chunks[0]?.id ?? ""] });
    expect(got.chunks).toHaveLength(1);
    expect(r.ports.find((p) => p.owner === "view")?.terminated).toBe(false);
    r.svc.dispose();
  });

  it("a view layout past its deadline costs the view's scenes only: they answer not_found, the model's stay", async () => {
    let views = 0;
    const r = await rig([FIXTURE_PLAN], {
      deadlines: { buildMs: 3_000 },
      // the view's first worker lays out once, then hangs on the next layout
      scenePort: (_n, owner) => {
        if (owner !== "view" || views++ > 0) return null;
        const handle = createSceneHandler();
        let builds = 0;
        return scenePort(async (msg, post) => {
          if (msg.type === "build" && builds++ > 0) return new Promise<void>(() => undefined);
          await handle(msg, post);
        });
      },
    });
    const h = await r.svc.open({});
    await r.svc.render3d({ shots: ["overview"] });
    await expect(r.svc.open({})).rejects.toMatchObject({ message: /didn't answer in time/ });
    await expect(
      r.svc.chunks({ sceneId: h.sceneId, chunkIds: [h.chunks[0]?.id ?? ""] }),
    ).rejects.toMatchObject({ code: "not_found" });
    // the model's scene was kept: the next picture lays nothing out again
    const modelPorts = r.ports.filter((p) => p.owner === "model");
    await r.svc.render3d({ shots: ["overview"] });
    expect(modelPorts.map((p) => p.terminated)).toEqual([false]);
    expect(modelPorts[0]?.posted.filter((m) => m.type === "build")).toHaveLength(1);
    // the window opens again on a new worker
    expect((await r.svc.open({})).counts.instances).toBeGreaterThan(0);
    r.svc.dispose();
  }, 20_000);
});

describe("3D view in real colours", () => {
  /** Each mesh of a scene with its colours, all of them asked for at once. */
  const meshesOf = async (r: Rig, h: View3dHeader): Promise<View3dMesh[]> =>
    (await r.svc.meshes({ sceneId: h.sceneId, keys: h.meshes.map((m) => m.key) })).meshes;

  it("one read serves both colours: a scene by kind read first, then real colours need no read", async () => {
    const ids = await uuidsOf(FIXTURE_PLAN);
    const r = await rig([FIXTURE_PLAN], { uuids: ids });
    const bundleReads = (): number => r.install.reads.filter((x) => x.includes("/Assets/")).length;
    const kind = await r.svc.open({});
    expect(kind.pendingDetail).toBe(ids.length);
    await r.meshes.warm([]); // the background read (shapes and colours, one pass)
    const read = bundleReads();
    expect(read).toBeGreaterThan(0);
    const real = await r.svc.open({ colour: true });
    expect(real.pendingDetail).toBe(0);
    expect(real.trueColour?.fallbackPieces).toBe(0);
    await r.meshes.warm([]);
    expect(bundleReads()).toBe(read);
    r.svc.dispose();
  });

  it("colours not read yet are read in the background, kept beside the shapes, then sent per vertex", async () => {
    const ids = await uuidsOf(FIXTURE_PLAN);
    const r = await rig([FIXTURE_PLAN], { uuids: ids });
    // a cache of shapes only (as an app before real colours left it): no colour file
    await installMeshSource({
      fs: r.install.fs,
      installPath: SYNTH_INSTALL,
      cache: new DiskMeshCache(r.cacheDir, 1 << 30),
      extract: r.install.extract,
    }).load(ids);
    const kind = await r.svc.open({});
    expect(kind.pendingDetail).toBe(0);
    expect(kind.trueColour).toBeUndefined();
    expect((await meshesOf(r, kind)).every((m) => m.colour === undefined)).toBe(true);
    const shapesOnly = await cacheStats(r.cacheDir);

    // real colours over that cache: every shape is there, its colours are not, so they are pending
    const first = await r.svc.open({ colour: true });
    expect(first.counts.boxes).toBe(0);
    expect(first.pendingDetail).toBe(ids.length);
    expect(first.trueColour?.fallbackPieces).toBe(first.counts.instances);
    // not read yet is said as such, never as "not known"
    expect(first.trueColour?.note).toBe(
      "The game's colours aren't read yet, so every piece keeps its colour by kind until they are.",
    );
    expect((await meshesOf(r, first)).every((m) => m.colour === undefined)).toBe(true);
    await r.meshes.warm([]); // the background read
    const done = r.events
      .filter((e) => e.c === "view3d:progress")
      .map((e) => e.p as IpcEvents["view3d:progress"])
      .filter((p) => p.sceneId === first.sceneId && p.stage === "detail");
    expect(done.at(-1)).toMatchObject({ done: ids.length, total: ids.length });
    // the side files: in the cache's bytes, not counted as pieces
    const withColours = await cacheStats(r.cacheDir);
    expect(withColours.files).toBe(shapesOnly.files);
    expect(withColours.bytes).toBeGreaterThan(shapesOnly.bytes);

    const second = await r.svc.open({ colour: true });
    expect(second.pendingDetail).toBe(0);
    expect(second.trueColour).toEqual({
      fallbackPieces: 0,
      waterSheets: 0,
      note: "Every piece is shown in its game colours.",
    });
    const meshes = await meshesOf(r, second);
    expect(meshes.length).toBeGreaterThan(0);
    for (const m of meshes) {
      const c = m.colour;
      expect(c).toBeInstanceOf(Uint8Array);
      if (!c) continue;
      expect(c.length).toBe((m.positions.length / 3) * 4);
      // opaque, and the piece's own colour as the view shows it (scene3d's legibility lift)
      expect([c[0], c[1], c[2], c[3]]).toEqual([...legible([...SYNTH_COLOUR]), 255]);
    }
    // the reply cap counts the colours
    expect(second.meshes[0]?.bytes).toBeGreaterThan(kind.meshes[0]?.bytes ?? Infinity);

    // back to by kind: the same scene without any colour
    const again = await r.svc.open({});
    expect(again.trueColour).toBeUndefined();
    expect((await meshesOf(r, again)).every((m) => m.colour === undefined)).toBe(true);
    // "Clear" removes the colour files with the shapes (they are ours)
    await r.svc.meshesApi.clear();
    expect(await cacheStats(r.cacheDir)).toEqual({ files: 0, bytes: 0 });
    r.svc.dispose();
  });

  /** A PNG's width and height (its IHDR). */
  const sizeOf = (png: Uint8Array): [number, number] => {
    const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
    return [v.getUint32(16), v.getUint32(20)];
  };

  it("the model's pictures in the game's colours, both ways side by side, and by kind unchanged", async () => {
    const ids = await uuidsOf(FIXTURE_PLAN);
    const plain = await rig([FIXTURE_PLAN], { uuids: ids });
    const wait = { ms: 60_000 };
    const kindBefore = await plain.svc.render3d({ shots: ["overview"], max: 1 }, undefined, wait);
    plain.svc.dispose();

    const r = await rig([FIXTURE_PLAN], { uuids: ids });
    // the shapes and their colours are read first (the wait), then every piece is in its own colours
    const real = await r.svc.render3d({ shots: ["overview"], max: 1, colour: "true" }, undefined, wait);
    expect(real.captions).toHaveLength(1);
    expect(real.captions[0]).toMatch(/\(game colours: every piece in its game colours\)$/);
    expect(sizeOf(real.png)).toEqual([1024, 768]);
    // by kind from the same (coloured) scene: the very picture a by-kind scene gives
    const kind = await r.svc.render3d({ shots: ["overview"], max: 1 }, undefined, wait);
    expect(kind.png).toEqual(kindBefore.png);
    expect(kind.captions).toEqual(kindBefore.captions);
    expect(kind.png).not.toEqual(real.png);
    // both: one sheet, each view a pair (by kind left, game colours right), one caption per view
    for (const max of [1, 2, 4]) {
      const both = await r.svc.render3d({ max, colour: "both" }, undefined, wait);
      expect(sizeOf(both.png)).toEqual([1024, 768]);
      expect(both.captions.length).toBeGreaterThan(0);
      expect(both.captions.length).toBeLessThanOrEqual(max);
      for (const c of both.captions) expect(c).toMatch(/\(left by kind; right in the game's colours: .+\)$/);
    }
    r.svc.dispose();
  });

  it("colours not read in time are 'not read yet: ask again', and asking again lays the scene out again", async () => {
    const ids = await uuidsOf(FIXTURE_PLAN);
    const r = await rig([FIXTURE_PLAN], { uuids: ids, stuckReader: true });
    const pic = await r.svc.render3d({ shots: ["overview"], max: 1, colour: "true" }, undefined, { ms: 30 });
    expect(pic.captions[0]).toContain("not read yet");
    expect(pic.captions[0]).toContain("ask again in a moment");
    expect(pic.captions[0]).not.toContain("could be read");
    const builds = (): number => r.ports.flatMap((p) => p.posted).filter((m) => m.type === "build").length;
    const before = builds();
    await r.svc.render3d({ shots: ["overview"], max: 1, colour: "true" }, undefined, { ms: 30 });
    expect(builds()).toBeGreaterThan(before);
    r.svc.dispose();
  });

  it("on a map at the mesh budget, a by-kind picture after a coloured one is the by-kind scene's own", async () => {
    const ids = await uuidsOf(FIXTURE_PLAN);
    const wait = { ms: 60_000 };
    // the budget the by-kind scene's shapes need exactly: with colours (which count against it) some are cut
    const sizing = await rig([FIXTURE_PLAN], { uuids: ids });
    await sizing.svc.render3d({ shots: ["overview"], max: 1 }, undefined, wait);
    const h = await sizing.svc.open({});
    const ms = await meshesOf(sizing, h);
    const budget = ms
      .filter((m) => !m.key.startsWith("box:"))
      .reduce((n, m) => n + m.positions.byteLength + m.indices.length * 4, 0);
    sizing.svc.dispose();

    const plain = await rig([FIXTURE_PLAN], { uuids: ids, budget });
    const kindAlone = await plain.svc.render3d({ shots: ["overview"], max: 1 }, undefined, wait);
    expect(kindAlone.captions[0]).not.toMatch(/boxes/);
    plain.svc.dispose();

    const r = await rig([FIXTURE_PLAN], { uuids: ids, budget });
    const real = await r.svc.render3d({ shots: ["overview"], max: 1, colour: "true" }, undefined, wait);
    expect(real.captions[0]).toMatch(/boxes: \d+/); // the colours cost detail at this budget
    const kind = await r.svc.render3d({ shots: ["overview"], max: 1 }, undefined, wait);
    expect(kind.captions).toEqual(kindAlone.captions);
    expect(kind.png).toEqual(kindAlone.png);
    r.svc.dispose();
  });

  it("asked in the game's colours without TaleSpire, the picture says plainly that it is by kind", async () => {
    const r = await rig([FIXTURE_PLAN]);
    const pic = await r.svc.render3d({ shots: ["overview"], max: 1, colour: "true" });
    expect(pic.captions[0]).toContain(
      "no game colours could be read for these pieces, so this view is by kind of piece",
    );
    const both = await r.svc.render3d({ shots: ["overview"], max: 1, colour: "both" });
    expect(both.captions[0]).toContain("so this view is by kind of piece");
    r.svc.dispose();
  });

  it("without TaleSpire every piece keeps its colour by kind, and the header says so", async () => {
    const r = await rig([FIXTURE_PLAN]);
    const h = await r.svc.open({ colour: true });
    expect(h.pendingDetail).toBe(0);
    expect(h.trueColour?.fallbackPieces).toBe(h.counts.instances);
    expect(h.trueColour?.note).toMatch(/every piece keeps its colour by kind/);
    expect((await meshesOf(r, h)).every((m) => m.colour === undefined)).toBe(true);
    r.svc.dispose();
  });
});
