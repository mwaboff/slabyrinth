/**
 * The chat's line about a 3D look, over the captions main's own scene worker writes for every kind of picture Claude
 * can ask for: each kind is understood, and none of its labels, ids or measurements reaches the GM. A new kind of
 * picture, or another wording of a caption, fails here first.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { MapPlan } from "@slabyrinth/core";
import { picturesContent, type Render3dRequest } from "@slabyrinth/core/agent";
import { createSceneHandler } from "../main/workers/sceneHandler";
import type { SceneWorkerRequest, SceneWorkerResponse } from "../main/workers/sceneProtocol";
import { Look3dRow, look3dOf } from "../renderer/features/chat/Look3dRow";
import { useProject } from "../renderer/stores/project";

type Shot = NonNullable<Render3dRequest["shots"]>[number];

const PLANS = import.meta.glob<string>("../../../../packages/core/test/fixtures/plans/*.json", {
  query: "?raw",
  import: "default",
});
async function loadPlan(name: string): Promise<MapPlan> {
  const read = PLANS[`../../../../packages/core/test/fixtures/plans/${name}.json`];
  if (!read) throw new Error(`no plan ${name}`);
  return JSON.parse(await read()) as MapPlan;
}

afterEach(() => {
  cleanup();
  useProject.setState({ snap: null });
});

/** Main's pictures of `plan` (boxes for the game's pieces): what the chat says of the ones asked for. */
async function looks(
  plan: MapPlan,
  previous: MapPlan | null = null,
): Promise<(...shots: Shot[]) => Promise<string>> {
  const handle = createSceneHandler();
  const ask = async (msg: SceneWorkerRequest): Promise<SceneWorkerResponse | undefined> => {
    const posted: SceneWorkerResponse[] = [];
    await handle(msg, (r) => posted.push(r));
    return posted.at(-1);
  };
  await ask({
    type: "build",
    id: 1,
    job: {
      sceneId: "s1",
      plan,
      previous,
      userPalettes: [],
      orientationOverride: null,
      catalog: null,
      meshes: { mode: "boxes", reason: "boxes-requested" },
      meshBudgetBytes: 0,
    },
  });
  useProject.setState({ snap: { plan } as never });
  return async (...shots) => {
    const r = await ask({ type: "pictures", id: 2, sceneId: "s1", ...(shots.length > 0 ? { shots } : {}) });
    if (r?.type !== "pictures") throw new Error(`no pictures: ${JSON.stringify(r)}`);
    const look = look3dOf({
      callId: "v",
      name: "view_build_3d",
      isError: false,
      content: picturesContent(1, r, "asked"),
    });
    if (!look) throw new Error("no look");
    expect(look.captions.length).toBe(r.captions.length);
    expect(look.captions).not.toEqual([]);
    cleanup();
    render(<Look3dRow look={look} />);
    const line = document.querySelector(".look3d__line")?.textContent ?? "";
    expect(line).toMatch(/\. Show picture$/);
    return line.replace(/ Show picture$/, "");
  };
}

describe("what Claude looked at in 3D, in the chat", () => {
  it("a design up close: its name, never its id, its angles or its measurements", async () => {
    const say = await looks(await loadPlan("assembly-ground"));
    const upClose = "Claude looked at the Brick-backed shelter up close, from three sides.";
    expect(await say("close:shelter_west")).toBe(upClose);
    expect(await say("design:shelter")).toBe(upClose);
  });

  it("the whole map, its levels, and a building from outside and inside", async () => {
    const town = await looks(await loadPlan("upper-storeys-v1"));
    expect(await town("overview")).toBe("Claude looked at the whole map in 3D.");
    expect(await town("front:inn")).toBe("Claude looked at the map in 3D: The Lantern Inn from the north.");
    // (three storeys, one place)
    expect(await town("interior:inn")).toBe("Claude looked at the map in 3D: The Lantern Inn from inside.");
    expect(await town("overview", "front:inn", "interior:inn")).toBe(
      "Claude looked at the map in 3D: the whole map and The Lantern Inn from outside and inside.",
    );
    const keep = await looks(await loadPlan("keep-dungeon-v8"));
    expect(await keep("overview", "level:l1", "level:l2")).toBe(
      "Claude looked at the map in 3D: the whole map, Keep undercroft and Crypt and cells.",
    );
  });

  it("several places with one name are counted, never said as one place seen from several sides", async () => {
    const plan = await loadPlan("upper-storeys-v1");
    for (const s of plan.levels[0]?.structures ?? []) delete s.name;
    const town = await looks(plan);
    expect(await town("front:inn", "front:merchant", "front:keep", "front:watch")).toBe(
      "Claude looked at the map in 3D: four buildings.",
    );
    expect(await town("front:inn", "interior:merchant")).toBe(
      "Claude looked at the map in 3D: two buildings.",
    );
    expect(await town("front:inn", "interior:inn")).toBe(
      "Claude looked at the map in 3D: the building from outside and inside.",
    );
    const yard = await looks(await loadPlan("assembly-ground"));
    expect(await yard("front:shelter_west", "front:shelter_east")).toBe(
      "Claude looked at the map in 3D: the Brick-backed shelter in two places.",
    );
  });

  it("the spots the review points at, and what changed last", async () => {
    const before = await loadPlan("keep-dungeon-v8");
    const plan = structuredClone(before);
    const altar = plan.levels[2]?.features.find((f) => f.id === "al1");
    if (!altar) throw new Error("no altar");
    altar.rot = 90;
    const say = await looks(plan, before);
    expect(await say("flagged")).toMatch(
      /^Claude looked at the map in 3D: (one spot|(two|three|four) spots) that may need work\.$/,
    );
    expect(await say("changed")).toBe("Claude looked at the map in 3D: what changed last.");
  });

  it("the views the app chooses, on maps of every kind: only names and plain words", async () => {
    const said: Record<string, string> = {};
    for (const name of ["assembly-ground", "cave", "inn-interior-v1", "multi-level-stairs"])
      said[name] = await (await looks(await loadPlan(name)))();
    expect(said).toEqual({
      // (one design, placed twice)
      "assembly-ground":
        "Claude looked at the map in 3D: the whole map, the Brick-backed shelter in two places and one spot that may need work.",
      // (the pieces of the walls are a view of their own, "wall.cave_rock", which has no name)
      cave: "Claude looked at the whole map in 3D.",
      "inn-interior-v1":
        "Claude looked at the map in 3D: the whole map and Tavern common room from the south.",
      "multi-level-stairs":
        "Claude looked at the map in 3D: the whole map, the stairs from the west and one spot that may need work.",
    });
  });
});
