/**
 * The app's one look after a first draft, through the real 3D services in-process (View3dService, the scene worker's
 * handler and the piece reader over a synthetic install; temp dirs only): on a first run the piece cache is empty, so
 * the look waits for the draft's pieces to be read and shows their shapes, not boxes; a draft that shares its turn
 * with update_brief (in the same step or the one before) gets its look like any other.
 */
import * as fsp from "node:fs/promises";
import { afterEach, describe, expect, it } from "vitest";
import {
  SYSTEM_PROMPT_VERSION,
  TOOLS_VERSION,
  type Render3dRequest,
  type Render3dResult,
} from "@slabyrinth/core/agent";
import { memoryLogger } from "../logger";
import { MeshService } from "../services/meshes/meshService";
import { inProcessPort, syntheticInstall, SYNTH_INSTALL, tempDir } from "../services/testing/view3dRig";
import { View3dService, type PiecesWait } from "../services/view3d/view3dService";
import { createMeshHandler } from "../workers/meshHandler";
import type { MeshWorkerRequest, MeshWorkerResponse } from "../workers/meshProtocol";
import { createSceneHandler } from "../workers/sceneHandler";
import { sceneWorkerLoop } from "../workers/sceneLoop";
import type { SceneWorkerMessage, SceneWorkerResponse } from "../workers/sceneProtocol";
import { SlabyrinthConversationEngine } from "./engine";
import { DefaultProviderRegistry } from "./provider/registry";
import { MemoryHost, newProject } from "./testing/memoryHost";
import { ScriptedProvider, call, say, type ScriptedStep } from "./testing/scriptedProvider";

const PLAN = {
  title: "Roadside Inn",
  kind: "building",
  theme: "stone_dungeon",
  levels: [
    {
      id: "l1",
      name: "Ground",
      elevation: 0,
      bounds: { x: 0, y: 0, w: 16, h: 10 },
      base: { type: "solid" },
      areas: [
        { id: "tap", kind: "room", name: "Taproom", shape: { type: "rect", x: 1, y: 1, w: 6, h: 5 } },
        { id: "kitchen", kind: "room", name: "Kitchen", shape: { type: "rect", x: 7, y: 1, w: 6, h: 5 } },
      ],
      openings: [{ id: "d1", kind: "door", between: ["tap", "kitchen"] }],
      features: [],
    },
  ],
  links: [],
};

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await fsp.rm(d, { recursive: true, force: true });
});

/** A host whose 3D pictures come from a real View3dService (as main wires it), over `uuids` in a synthetic install. */
class ServiceHost extends MemoryHost {
  svc: View3dService | null = null;
  render3d(req: Render3dRequest, signal: AbortSignal, wait?: PiecesWait): Promise<Render3dResult> {
    if (!this.svc) return Promise.reject(new Error("no 3D service"));
    return this.svc.render3d(
      { ...(req.shots ? { shots: [...req.shots] } : {}), ...(req.max !== undefined ? { max: req.max } : {}) },
      signal,
      wait,
    );
  }
}

async function services(host: ServiceHost, uuids: string[] | null): Promise<View3dService> {
  const cacheDir = await tempDir("slab-look-");
  dirs.push(cacheDir);
  const install = syntheticInstall(uuids ?? []);
  const meshes = new MeshService({
    cacheDir,
    installPath: () => Promise.resolve(uuids ? SYNTH_INSTALL : null),
    enabled: () => true,
    spawn: () =>
      inProcessPort<MeshWorkerRequest, MeshWorkerResponse>(
        createMeshHandler({ fs: install.fs, extract: install.extract }),
      ),
    emit: () => undefined,
    logger: memoryLogger(),
  });
  return new View3dService({
    spawn: () =>
      inProcessPort<SceneWorkerMessage, SceneWorkerResponse>(
        sceneWorkerLoop(createSceneHandler({ fs: install.fs })),
      ),
    projects: { isOpen: true, getProject: () => host.project, getPlan: (v) => host.getPlan(v) },
    inputs: () => ({ userPalettes: [], orientationOverride: null, catalog: null }),
    meshes,
    emit: () => undefined,
    logger: memoryLogger(),
  });
}

async function run(steps: ScriptedStep[], uuids: string[] | null) {
  const project = newProject(undefined, {
    systemPromptVersion: SYSTEM_PROMPT_VERSION,
    toolsVersion: TOOLS_VERSION,
    imageToolEnabled: true,
    toolMode: "native",
  });
  const host = new ServiceHost(project);
  const svc = await services(host, uuids);
  host.svc = svc;
  let n = 0;
  const engine = new SlabyrinthConversationEngine(host, {
    registry: new DefaultProviderRegistry([new ScriptedProvider(steps)]),
    newId: () => `id${String(++n)}`,
    sleep: () => Promise.resolve(),
    random32: () => 42,
  });
  await engine.send({ text: "An inn by the road", intent: "auto" });
  await engine.whenIdle();
  const result = host
    .conv()
    .items.flatMap((it) => (it.type === "tool_results" ? it.results : []))
    .find((r) => r.callId === "c1");
  const text = (result?.content ?? []).map((c) => (c.type === "text" ? c.text : "[image]")).join("\n");
  return { host, svc, result, text };
}

const draft = call("create_plan", { replace: false, summary: "Inn", plan: PLAN }, "c1");
const brief = call("update_brief", { set: { mapType: "Inn", tone: "cosy" } }, "b1");
const done: ScriptedStep = { kind: "reply", parts: [say("Done.")] };

describe("the first-draft look through the real 3D services", () => {
  it("first run (empty piece cache): the look waits for the draft's pieces and shows their shapes", async () => {
    // the asset ids the draft's scene holds, from a layout without an install
    const probe = await run([{ kind: "reply", parts: [draft] }, done], null);
    const header = await probe.svc.open({});
    const uuids = header.meshes.map((m) => m.key.replace(/^box:/, "")).filter((k) => k !== "?");
    probe.svc.dispose();
    expect(uuids.length).toBeGreaterThan(0);
    // without an install every piece is a box: the look still comes
    expect(probe.text).toMatch(/boxes: \d+/);

    const { host, svc, result, text } = await run([{ kind: "reply", parts: [draft] }, done], uuids);
    svc.dispose();
    expect(result?.content.some((c) => c.type === "image")).toBe(true);
    expect(text).toContain("3D PICTURE of plan v1: the app's one look at your first draft");
    // every piece the install knows is read before the picture (the plan gets a new id, so the app's generated
    // pieces differ a little from the probe's: those few are not in the synthetic install at all)
    const boxes = (t: string): number => Number(/boxes: (\d+)/.exec(t)?.[1] ?? 0);
    expect(boxes(probe.text)).toBeGreaterThan(100);
    expect(boxes(text)).toBeLessThan(boxes(probe.text) / 4);
    expect(host.eventsOf("progress").map((e) => e.label)).toContain(
      "Reading TaleSpire's 3D pieces for the first look (once after each game update)",
    );
  });

  for (const [name, steps] of [
    ["in the same step", [{ kind: "reply", parts: [brief, draft] }]],
    [
      "in the step before",
      [
        { kind: "reply", parts: [brief] },
        { kind: "reply", parts: [draft] },
      ],
    ],
  ] as Array<[string, ScriptedStep[]]>)
    it(`a draft that shares its turn with update_brief (${name}) gets its look`, async () => {
      const { host, svc, result } = await run([...steps, done], null);
      svc.dispose();
      expect(host.project?.brief.mapType?.value).toBe("Inn");
      expect(result?.content.some((c) => c.type === "image")).toBe(true);
    });
});
