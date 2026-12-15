/**
 * technique_cards in the engine: a card is sent once per conversation (the engine reads the cards sent back from the
 * conversation's stored results and the step's earlier ones), a refused call sends nothing, and a conversation on a
 * released tool list is not offered the tool.
 */
import { describe, expect, it } from "vitest";
import { SlabyrinthConversationEngine } from "./engine";
import { DefaultProviderRegistry } from "./provider/registry";
import { MemoryHost, newProject } from "./testing/memoryHost";
import { ScriptedProvider, call, say, type ScriptedStep } from "./testing/scriptedProvider";

function setup(toolsVersion: string, script: ScriptedStep[]) {
  const provider = new ScriptedProvider(script);
  const host = new MemoryHost(
    newProject(undefined, {
      systemPromptVersion: "sp-1.18.0",
      toolsVersion,
      imageToolEnabled: true,
      toolMode: "native",
    }),
  );
  let n = 0;
  const engine = new SlabyrinthConversationEngine(host, {
    registry: new DefaultProviderRegistry([provider]),
    newId: () => `id${String(++n)}`,
    sleep: () => Promise.resolve(),
    random32: () => 42,
  });
  const results = (): string[] =>
    host
      .conv()
      .items.flatMap((i) => (i.type === "tool_results" ? i.results : []))
      .map((r) => r.content.map((c) => (c.type === "text" ? c.text : "")).join("\n"));
  return { engine, results, provider };
}

const ROUND = { ids: ["shape.round-shell"] };

describe("technique_cards in the engine", () => {
  it("sends a card once: again in the same step and in a later step it is named as given", async () => {
    const s = setup("tools-1.14.0", [
      {
        kind: "reply",
        parts: [call("technique_cards", ROUND, "c1"), call("technique_cards", ROUND, "c2")],
      },
      { kind: "reply", parts: [call("technique_cards", ROUND, "c3")] },
      { kind: "reply", parts: [say("Done.")] },
    ]);
    await s.engine.send({ text: "a dome" });
    await s.engine.whenIdle();
    const [first, second, third] = s.results();
    expect(first).toMatch(/^shape\.round-shell · A round surface from rings of one piece\nWhen: /);
    expect(second).toBe("Given above, not sent again: shape.round-shell.");
    expect(third).toBe("Given above, not sent again: shape.round-shell.");
  });

  it("sends a card again after a server compaction, and once only after that", async () => {
    const s = setup("tools-1.14.0", [
      { kind: "reply", parts: [call("technique_cards", ROUND, "c1")] },
      {
        kind: "reply",
        parts: [
          { type: "notice", kind: "compaction", text: "summarized" },
          call("technique_cards", ROUND, "c2"),
        ],
      },
      { kind: "reply", parts: [call("technique_cards", ROUND, "c3")] },
      { kind: "reply", parts: [say("Done.")] },
    ]);
    await s.engine.send({ text: "a dome" });
    await s.engine.whenIdle();
    const [before, after, again] = s.results();
    expect(before).toMatch(/^shape\.round-shell · /);
    expect(after).toBe(before);
    expect(again).toBe("Given above, not sent again: shape.round-shell.");
  });

  it("counts nothing from a refused call: the card is sent by the next good one", async () => {
    const s = setup("tools-1.14.0", [
      { kind: "reply", parts: [call("technique_cards", { ids: ["shape.round-shell", "shape.nope"] }, "c1")] },
      { kind: "reply", parts: [call("technique_cards", ROUND, "c2")] },
      { kind: "reply", parts: [say("Done.")] },
    ]);
    await s.engine.send({ text: "a dome" });
    await s.engine.whenIdle();
    const [refused, sent] = s.results();
    expect(refused).toContain('no card has the id \\"shape.nope\\"');
    expect(sent).toMatch(/^shape\.round-shell · /);
  });

  it("is not offered to a conversation on tools-1.13.0, and a made-up call is answered as an unknown tool", async () => {
    const s = setup("tools-1.13.0", [
      { kind: "reply", parts: [call("technique_cards", ROUND, "c1")] },
      { kind: "reply", parts: [say("Done.")] },
    ]);
    await s.engine.send({ text: "a dome" });
    await s.engine.whenIdle();
    expect(s.provider.requests[0]?.tools.map((t) => t.name)).not.toContain("technique_cards");
    expect(s.results()[0]).toContain('there is no tool \\"technique_cards\\"');
  });
});
