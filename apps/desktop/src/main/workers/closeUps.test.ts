/**
 * Generator 8: the scene worker's close-ups (design §5.1) and its checks on meshes (§5.2), through its own handler as
 * main posts to it: close:<placement id> on the held scene and design:<assembly id> on the design laid out alone, each
 * on a sheet of its own (three views and the measured panel, the figure and the door beside the thing), the other
 * names asked offered as other views; the 3D view's still picture of a close-up; and checkAssembly, measured on
 * meshes, holding nothing after. Boxes stand for the game's pieces here (no install in tests).
 */
import { describe, expect, it } from "vitest";
import type { MapPlan } from "@slabyrinth/core";
import { loadPlan } from "../../../../../packages/core/test/fixtures";
import { createSceneHandler } from "./sceneHandler";
import type { SceneJob, SceneWorkerRequest, SceneWorkerResponse } from "./sceneProtocol";

const job = (plan: MapPlan, sceneId = "s1"): SceneJob => ({
  sceneId,
  plan,
  previous: null,
  userPalettes: [],
  orientationOverride: null,
  catalog: null,
  meshes: { mode: "boxes", reason: "boxes-requested" },
  meshBudgetBytes: 0,
});

/** The handler, and one request's reply (the last thing it posts). */
function worker(): (msg: SceneWorkerRequest) => Promise<SceneWorkerResponse> {
  const handle = createSceneHandler();
  return async (msg) => {
    const posted: SceneWorkerResponse[] = [];
    await handle(msg, (r) => {
      posted.push(r);
    });
    const last = posted.at(-1);
    if (last === undefined) throw new Error("no reply");
    return last;
  };
}

/** A PNG's width and height (its IHDR). */
const sizeOf = (png: Uint8Array): [number, number] => {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return [v.getUint32(16), v.getUint32(20)];
};

describe("the scene worker's close-ups", () => {
  it("close:<placement id>: three views and the measured panel on a sheet of their own, the other names offered", async () => {
    const ask = worker();
    expect((await ask({ type: "build", id: 1, job: job(loadPlan("assembly-ground")) })).type).toBe("built");
    const r = await ask({
      type: "pictures",
      id: 2,
      sceneId: "s1",
      shots: ["overview", "close:shelter_west"],
    });
    if (r.type !== "pictures") throw new Error(`no pictures: ${JSON.stringify(r)}`);
    expect(sizeOf(r.png)).toEqual([1024, 768]);
    expect(r.views).toBe(4);
    // (every piece in view is a box here, its surroundings' too)
    expect(
      r.captions.map((c) => c.replace(/ from the [a-z-]+/, "").replace(/\(boxes: \d+\)/, "(boxes)")),
    ).toEqual([
      "1. close:shelter_west front three-quarter (boxes)",
      "2. close:shelter_west side (boxes)",
      "3. close:shelter_west high back three-quarter (boxes)",
      expect.stringMatching(
        /^4\. Measured: Brick-backed shelter: 28 pieces \(20 tiles, 8 props\); [\d.]+ x [\d.]+ x [\d.]+ tiles \([\d.]+ x [\d.]+ x [\d.]+ ft\); lowest [\d.]+, highest [\d.]+; a 1\.2-tile figure and a 1 x 2 door beside it; tiles moved to the game's grid: 0; pieces drawn as boxes: 28; findings in view: \d+$/,
      ),
    ]);
    // (the map view asked with it is offered, not drawn)
    expect(r.suggestions).toMatch(/Other views: overview\.$/);
  });

  it("design:<assembly id>: the design laid out alone, the same sheet; a name that shows nothing says so", async () => {
    const ask = worker();
    await ask({ type: "build", id: 1, job: job(loadPlan("assembly-ground")) });
    const r = await ask({ type: "pictures", id: 2, sceneId: "s1", shots: ["design:shelter"] });
    if (r.type !== "pictures") throw new Error(`no pictures: ${JSON.stringify(r)}`);
    expect(r.captions[0]).toMatch(/^1\. design:shelter front three-quarter from the /);
    expect(r.captions[3]).toMatch(/^4\. Measured: Brick-backed shelter: 28 pieces /);
    for (const shot of ["design:nowhere", "close:nowhere"] as const) {
      const none = await ask({ type: "pictures", id: 3, sceneId: "s1", shots: [shot] });
      expect(none).toMatchObject({
        type: "error",
        code: "not_found",
        message: `Nothing to show for ${shot}.`,
      });
    }
  });

  it("the 3D view's still picture of a close-up is the same sheet at the size it asks", async () => {
    const ask = worker();
    await ask({ type: "build", id: 1, job: job(loadPlan("assembly-ground")) });
    const r = await ask({
      type: "shot",
      id: 2,
      sceneId: "s1",
      shot: "close:shelter_east",
      width: 800,
      height: 600,
    });
    if (r.type !== "shot") throw new Error(`no shot: ${JSON.stringify(r)}`);
    expect(sizeOf(r.png)).toEqual([800, 600]);
    expect(r.caption).toMatch(/^1\. close:shelter_east front three-quarter/);
  });
});

describe("the scene worker's checks of an assembly on meshes", () => {
  it("lays the design out alone, measures on meshes and holds no scene after", async () => {
    const ask = worker();
    const plan = loadPlan("assembly-ground");
    const r = await ask({ type: "checkAssembly", id: 1, job: job(plan, "c1"), assembly: "shelter" });
    if (r.type !== "checked") throw new Error(`not checked: ${JSON.stringify(r)}`);
    expect(r.report).toMatchObject({ measuredOn: "meshes", pieces: 28, size: { we: 4, ns: 3.57, tall: 4 } });
    expect(await ask({ type: "checkAssembly", id: 2, job: job(plan, "c2"), assembly: "nowhere" })).toEqual({
      type: "checked",
      id: 2,
      report: null,
    });
    expect((await ask({ type: "chunks", id: 3, sceneId: "c1", ids: [], capBytes: 1 })).type).toBe("error");
  });
});
