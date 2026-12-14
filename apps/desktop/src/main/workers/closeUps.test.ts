/**
 * Generator 8: the scene worker's close-ups (design §5.1) and its checks on meshes (§5.2), through its own handler as
 * main posts to it: close:<placement id> on the held scene and design:<assembly id> on the design laid out alone, each
 * on a sheet of its own (three views and the measured panel, the figure and the door beside the thing), the other
 * names asked offered as other views; the colours it is told; the 3D view's still picture of a close-up; and
 * checkAssembly, which answers no report when nothing was read from the game and holds nothing after. Boxes stand for
 * the game's pieces here (no install in tests).
 */
import { describe, expect, it } from "vitest";
import type { MapPlan } from "@slabyrinth/core";
import { buildPaletteCatalog } from "@slabyrinth/core/palette";
import { boxMeshSource } from "@slabyrinth/scene3d";
import { loadPlan } from "../../../../../packages/core/test/fixtures";
import { sceneOfPlan } from "../../shared/view3dScene";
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
        /^4\. Measured: Brick-backed shelter: 28 pieces \(20 tiles, 8 props\); [\d.]+ × [\d.]+ × [\d.]+ tiles \([\d.]+ × [\d.]+ × [\d.]+ ft\); lowest [\d.]+, highest [\d.]+ tiles in the map; a 1\.2-tile figure and a 1 × 2 door beside it; tiles moved to the game's grid: 0; pieces drawn as boxes: 28; findings in view: \d+$/,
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
    // (a design's front faces south before a placement turns it: the front three-quarter is a turn on, from the
    // south-west; the side a quarter on, from the west)
    expect(r.captions[0]).toMatch(/^1\. design:shelter front three-quarter from the south-west /);
    expect(r.captions[1]).toMatch(/^2\. design:shelter side from the west /);
    expect(r.captions[3]).toMatch(/^4\. Measured: Brick-backed shelter: 28 pieces /);
    expect(r.captions[3]).toMatch(/; lowest [\d.]+, highest [\d.]+ tiles in its own frame; /);
    for (const shot of ["design:nowhere", "close:nowhere"] as const) {
      const none = await ask({ type: "pictures", id: 3, sceneId: "s1", shots: [shot] });
      expect(none).toMatchObject({
        type: "error",
        code: "not_found",
        message: `Nothing to show for ${shot}: none of its pieces is in the build.`,
      });
      // (the 3D view's still picture says the same)
      const still = await ask({ type: "shot", id: 4, sceneId: "s1", shot, width: 400, height: 300 });
      expect(still).toMatchObject({
        message: `Nothing to show for ${shot}: none of its pieces is in the build.`,
      });
    }
  });

  it("the front: close: the design's south turned by the placement (four turns, four sides); design: south", async () => {
    // the shelter with its brick wall moved to its design's front (south, -z), a façade, its open side north (so the
    // side most of it shows from is not its front): where the wall stands in the built scene says which way the front
    // faces, read from the pieces, not from the close-up
    const BRICK = "1072c6a5-c5b0-4dab-bab8-b0ba63474b4b";
    const FRONT_THREE_QUARTER = {
      south: "south-west",
      west: "north-west",
      north: "north-east",
      east: "south-east",
    };
    const SIDE = { south: "west", west: "north", north: "east", east: "south" };
    const fronts: string[] = [];
    for (const rot of [0, 90, 180, 270] as const) {
      const plan = loadPlan("assembly-ground");
      const stamp = plan.levels[0]?.stamps?.find((s) => s.id === "shelter_east");
      const wall = plan.assemblies?.[0]?.parts.find((p) => "id" in p && p.id === "back_wall");
      const course = wall && "parts" in wall ? wall.parts[0] : undefined;
      const brick = course && "parts" in course ? course.parts[0] : undefined;
      if (!stamp || !brick || !("at" in brick)) throw new Error("not the fixture's shelter");
      brick.at = [-1.5, 0, -2.25];
      stamp.rot = rot;
      const { scene } = await sceneOfPlan(
        plan,
        buildPaletteCatalog([], null),
        null,
        boxMeshSource("boxes-requested", "boxes"),
      );
      const mine = scene.instances.filter((i) => i.elementId === "shelter_east");
      const mid = (is: typeof mine, a: "x" | "z"): number =>
        is.reduce((s, i) => s + (i.aabb.min[a] + i.aabb.max[a]) / 2, 0) / is.length;
      const facade = mine.filter((i) => i.uuid === BRICK);
      const dx = mid(facade, "x") - mid(mine, "x");
      const dz = mid(facade, "z") - mid(mine, "z");
      // (the scene's north is +z, its east +x)
      const front: keyof typeof SIDE =
        Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? "east" : "west") : dz > 0 ? "north" : "south";
      fronts.push(front);
      const ask = worker();
      await ask({ type: "build", id: 1, job: job(plan) });
      const r = await ask({ type: "pictures", id: 2, sceneId: "s1", shots: ["close:shelter_east"] });
      if (r.type !== "pictures") throw new Error(JSON.stringify(r));
      expect(r.captions[0], `rot ${String(rot)}`).toMatch(
        new RegExp(`^1\\. close:shelter_east front three-quarter from the ${FRONT_THREE_QUARTER[front]} `),
      );
      expect(r.captions[1], `rot ${String(rot)}`).toMatch(
        new RegExp(`^2\\. close:shelter_east side from the ${SIDE[front]} `),
      );
      // the design alone: unturned, its front south however its placements turn it
      const d = await ask({ type: "pictures", id: 3, sceneId: "s1", shots: ["design:shelter"] });
      if (d.type !== "pictures") throw new Error(JSON.stringify(d));
      expect(d.captions[0]).toMatch(/^1\. design:shelter front three-quarter from the south-west /);
    }
    // (four turns, four sides: south, then a quarter clockwise each)
    expect(fronts).toEqual(["south", "west", "north", "east"]);
  });

  it("draws the colours it is told on a scene laid out with colours, and says when a scene has none", async () => {
    const ask = worker();
    await ask({ type: "build", id: 1, job: { ...job(loadPlan("assembly-ground")), colour: true } });
    const pick = async (colour?: "kind" | "true"): Promise<string> => {
      const r = await ask({
        type: "pictures",
        id: 2,
        sceneId: "s1",
        shots: ["close:shelter_west"],
        ...(colour ? { colour } : {}),
      });
      if (r.type !== "pictures") throw new Error(JSON.stringify(r));
      return r.captions[0] ?? "";
    };
    expect(await pick("kind")).not.toContain("colours");
    expect(await pick("true")).toContain("(game colours:");
    // (the 3D view asks nothing: the scene's own)
    expect(await pick()).toContain("(game colours:");
    // a scene laid out without colours, asked in colour: by kind, and said
    const plain = worker();
    await plain({ type: "build", id: 1, job: job(loadPlan("assembly-ground")) });
    const r = await plain({
      type: "pictures",
      id: 2,
      sceneId: "s1",
      shots: ["close:shelter_west"],
      colour: "true",
    });
    if (r.type !== "pictures") throw new Error(JSON.stringify(r));
    expect(r.captions[0]).toContain("(by kind of piece: no game colours here)");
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
  it("with nothing read from the game (boxes) answers no report, and holds no scene after", async () => {
    const ask = worker();
    const plan = loadPlan("assembly-ground");
    // (every piece a box: never a report on collider boxes; core then checks on measured ends)
    expect(await ask({ type: "checkAssembly", id: 1, job: job(plan, "c1"), assembly: "shelter" })).toEqual({
      type: "checked",
      id: 1,
      report: null,
    });
    expect(await ask({ type: "checkAssembly", id: 2, job: job(plan, "c2"), assembly: "nowhere" })).toEqual({
      type: "checked",
      id: 2,
      report: null,
    });
    expect((await ask({ type: "chunks", id: 3, sceneId: "c1", ids: [], capBytes: 1 })).type).toBe("error");
  });
});
