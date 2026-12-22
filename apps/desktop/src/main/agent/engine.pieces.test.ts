/**
 * The user's pieces in the engine: find_pieces is given the host's piece index only for a call the conversation's tool
 * list offers, so a made-up call in a conversation on a released tool list never starts reading the catalog; a plan
 * create_plan makes remembers the pieces of the install the host names (MapPlan.relatives).
 */
import { describe, expect, it } from "vitest";
import { createPieceIndex } from "@slabyrinth/core/agent";
import type { MapPlan } from "@slabyrinth/core/contracts/plan";
import { TWINS } from "../../../../../packages/core/test/fixtures/relatives";
import { SlabyrinthConversationEngine } from "./engine";
import { DefaultProviderRegistry } from "./provider/registry";
import { MemoryHost, newProject } from "./testing/memoryHost";
import { ScriptedProvider, call, say } from "./testing/scriptedProvider";

function setup(toolsVersion: string) {
  const provider = new ScriptedProvider([
    { kind: "reply", parts: [call("find_pieces", { words: "wheel" }, "c1")] },
    { kind: "reply", parts: [say("Done.")] },
  ]);
  const host = new MemoryHost(
    newProject(undefined, {
      systemPromptVersion: "sp-1.18.0",
      toolsVersion,
      imageToolEnabled: true,
      toolMode: "native",
    }),
  );
  let asked = 0;
  const index = createPieceIndex({
    assets: [
      {
        uuid: "eeeeeeee-0000-4000-8000-000000000001",
        name: "Spoked Wheel",
        kind: "prop",
        pack: "P",
        packId: "p",
        folder: "K",
        groupTag: "",
        tags: [],
        deprecated: false,
        interactable: false,
        size: { x: 1, y: 1, z: 0.2 },
        footprintCells: { x: 1, z: 1 },
        boundsCenter: { x: 0, y: 0.5, z: 0 },
        boundsMin: { x: -0.5, y: 0, z: -0.1 },
        originAt: "center",
      },
    ],
  });
  const withIndex = Object.assign(host, {
    getPieceIndex: () => {
      asked++;
      return Promise.resolve(index);
    },
  });
  let n = 0;
  const engine = new SlabyrinthConversationEngine(withIndex, {
    registry: new DefaultProviderRegistry([provider]),
    newId: () => `id${String(++n)}`,
    sleep: () => Promise.resolve(),
    random32: () => 42,
  });
  const result = (): string =>
    host
      .conv()
      .items.flatMap((i) => (i.type === "tool_results" ? i.results : []))
      .flatMap((r) => r.content.map((c) => (c.type === "text" ? c.text : "")))
      .join("\n");
  return { engine, asked: () => asked, result };
}

describe("find_pieces in the engine", () => {
  it("gives an offered call the host's piece index", async () => {
    const s = setup("tools-1.14.0");
    await s.engine.send({ text: "find a wheel" });
    await s.engine.whenIdle();
    expect(s.asked()).toBe(1);
    expect(s.result()).toContain("eeeeeeee | Spoked Wheel | prop | 1 × 1 × 0.2 | not measured");
  });

  it("never asks for the index for a call the conversation was not offered", async () => {
    const s = setup("tools-1.13.0");
    await s.engine.send({ text: "find a wheel" });
    await s.engine.whenIdle();
    expect(s.asked()).toBe(0);
    expect(s.result()).toContain('there is no tool \\"find_pieces\\"');
  });
});

describe("create_plan in the engine", () => {
  const plan = {
    title: "Tiny",
    kind: "dungeon",
    theme: "stone_dungeon",
    levels: [
      {
        id: "l1",
        name: "One",
        elevation: 0,
        bounds: { x: 0, y: 0, w: 8, h: 8 },
        base: { type: "solid" },
        areas: [{ id: "r1", kind: "room", shape: { type: "rect", x: 1, y: 1, w: 4, h: 4 } }],
      },
    ],
    links: [],
  };
  const id = "11111111-0000-4000-8000-000000000000";
  const relatives = { [id]: TWINS[id] } as NonNullable<MapPlan["relatives"]>;

  const made = async (getRelatives: () => Promise<typeof relatives>): Promise<MapPlan | null> => {
    const provider = new ScriptedProvider([
      { kind: "reply", parts: [call("create_plan", { replace: false, summary: "Draft", plan }, "c1")] },
      { kind: "reply", parts: [say("Done.")] },
    ]);
    const host = Object.assign(new MemoryHost(newProject()), { getRelatives });
    let n = 0;
    const engine = new SlabyrinthConversationEngine(host, {
      registry: new DefaultProviderRegistry([provider]),
      newId: () => `id${String(++n)}`,
      sleep: () => Promise.resolve(),
      random32: () => 42,
    });
    await engine.send({ text: "a tiny dungeon" });
    await engine.whenIdle();
    return host.getPlan();
  };

  it("writes the pieces the host knows into the new plan", async () => {
    expect((await made(() => Promise.resolve(relatives)))?.relatives).toEqual(relatives);
  });

  it("makes the plan without them when the host cannot say", async () => {
    const got = await made(() => Promise.reject(new Error("unreadable")));
    expect(got?.title).toBe("Tiny");
    expect(got).not.toHaveProperty("relatives");
  });
});
