/** Several calls in one step, one of them refused: what was written on top of it is not run, and says why. */
import { describe, expect, it } from "vitest";
import { SlabyrinthConversationEngine } from "./engine";
import { DefaultProviderRegistry } from "./provider/registry";
import { MemoryHost, newProject } from "./testing/memoryHost";
import { ScriptedProvider, call, say } from "./testing/scriptedProvider";

const PLAN = {
  title: "Yard",
  summary: "A yard.",
  kind: "outdoor",
  seed: 7,
  theme: "wood_town",
  levels: [
    {
      id: "yard",
      name: "Yard",
      elevation: 0,
      bounds: { x: 0, y: 0, w: 12, h: 12 },
      base: { type: "ground", material: "grass" },
      areas: [],
      openings: [],
      walls: [],
      features: [],
      terrain: [],
      labels: [],
    },
  ],
  links: [],
};

/** An edit of the yard: one more zone; at "nowhere" it is refused. */
const zone = (baseVersion: number, id: string, level = "yard") => ({
  baseVersion,
  summary: `Zone ${id}`,
  changes: [`Added ${id}`],
  ops: [
    {
      op: "add",
      element: {
        kind: "area",
        level,
        value: { id, kind: "zone", shape: { type: "rect", x: 1, y: 1, w: 3, h: 3 } },
      },
    },
  ],
});

async function run(step: ReturnType<typeof call>[]) {
  const provider = new ScriptedProvider([
    {
      kind: "reply",
      parts: [
        call("create_plan", { replace: false, summary: "Yard", changes: ["A yard"], plan: PLAN }, "c1"),
      ],
    },
    { kind: "reply", parts: step },
    { kind: "reply", parts: [say("Done.")] },
  ]);
  const host = new MemoryHost(newProject());
  let n = 0;
  const engine = new SlabyrinthConversationEngine(host, {
    registry: new DefaultProviderRegistry([provider]),
    newId: () => `id${String(++n)}`,
    sleep: () => Promise.resolve(),
    random32: () => 42,
  });
  await engine.send({ text: "A yard", intent: "plan" });
  await engine.whenIdle();
  const said = (callId: string): string =>
    host
      .conv()
      .items.flatMap((i) => (i.type === "tool_results" ? i.results : []))
      .filter((r) => r.callId === callId)
      .flatMap((r) => r.content.map((c) => (c.type === "text" ? c.text : "")))
      .join("\n");
  return { said, head: host.project?.history.head };
}

describe("calls after a refused one in the same step", () => {
  it("a change written on top of it and a look are not run, and say which call was refused", async () => {
    const s = await run([
      call("edit_plan", zone(1, "lawn", "nowhere"), "a"),
      call("edit_plan", zone(2, "beds"), "b"),
      call("view_plan", { format: "outline" }, "v"),
    ]);
    expect(s.said("a")).toContain("REJECTED");
    for (const id of ["b", "v"])
      expect(s.said(id)).toMatch(
        /^Not run: the call before it was refused \(edit_plan\), and the plan is still v1\./,
      );
    expect(s.said("b")).not.toContain("stale_version");
    expect(s.head).toBe(1);
  });

  it("a change that names the version the map is at still runs, and so does what follows it", async () => {
    const s = await run([
      call("edit_plan", zone(1, "lawn", "nowhere"), "a"),
      call("edit_plan", zone(1, "beds"), "b"),
      call("view_plan", { format: "outline" }, "v"),
    ]);
    expect(s.head).toBe(2);
    expect(s.said("v")).toContain("beds");
  });
});
