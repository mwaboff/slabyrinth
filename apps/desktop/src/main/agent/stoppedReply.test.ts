/**
 * What Claude is told after the GM stopped a reply (Stop or "Send now", main knows no difference): one note before the
 * next message, with the words it had written, what it was in the middle of and the map's version; and none otherwise.
 */
import { describe, expect, it, vi } from "vitest";
import { SlabyrinthConversationEngine } from "./engine";
import { BetaFlags } from "./provider/anthropic/betas";
import { modelSpec } from "./provider/anthropic/models";
import { buildRequest } from "./provider/anthropic/render";
import { DefaultProviderRegistry } from "./provider/registry";
import type { ChatItem } from "./provider/types";
import { QUOTE_LIMIT, stoppedReplyNote } from "./stoppedReply";
import { requestShapeViolations } from "./testing/invariants";
import { MemoryHost, newProject } from "./testing/memoryHost";
import { ScriptedProvider, call, say, type ScriptedStep } from "./testing/scriptedProvider";
import { thought, type Beat } from "./testing/thoughts";

const FIRST = "The GM stopped your last reply before it was finished, then sent their newest message.";
const LAST =
  "Go by the newest message: it may add to, change, replace or carry on what you were doing. If it leaves that open, do only what it asks and say in a line what is not done yet.";
const ok: ScriptedStep = { kind: "reply", parts: [say("ok")] };
const hang = (...stream: Beat[]): ScriptedStep => ({ kind: "hang", stream });
const words = (text: string): Beat => ({ type: "text_delta", text });
const writes = (name: string): Beat => ({ type: "tool_call_start", callId: "cut", name });

const PLAN = {
  title: "Inn",
  kind: "building",
  theme: "stone_dungeon",
  levels: [
    {
      id: "l1",
      name: "Ground",
      elevation: 0,
      bounds: { x: 0, y: 0, w: 16, h: 10 },
      base: { type: "solid" },
      areas: [{ id: "tap", kind: "room", name: "Taproom", shape: { type: "rect", x: 1, y: 1, w: 6, h: 5 } }],
      openings: [],
      features: [],
    },
  ],
  links: [],
};
/** v1, and a version after it. */
const draft = call("create_plan", { replace: false, summary: "Inn", plan: PLAN });
const rename = call("edit_plan", {
  baseVersion: 1,
  summary: "Renamed",
  changes: ["The taproom is now the Boar"],
  ops: [{ op: "update", id: "tap", set: { name: "The Boar" } }],
});

function setup(
  steps: ScriptedStep[],
  sleep: (ms: number, signal: AbortSignal) => Promise<void> = () => Promise.resolve(),
) {
  const provider = new ScriptedProvider(steps);
  const host = new MemoryHost(newProject());
  let n = 0;
  const open = () =>
    new SlabyrinthConversationEngine(host, {
      registry: new DefaultProviderRegistry([provider]),
      newId: () => `id${String(++n)}`,
      sleep,
      random32: () => 42,
    });
  let engine = open();
  const items = (): ChatItem[] => host.conv().items;
  return {
    host,
    provider,
    items,
    /** Every note of a stopped reply in the conversation. */
    notes: () => items().flatMap((i) => (i.type === "context" && i.reason === "resumed" ? [i.text] : [])),
    /** Sends a message and waits for the reply's end. */
    say: async (text: string) => {
      await engine.send({ text });
      await engine.whenIdle();
    },
    /** Sends a message and stops the reply once `seen` holds. */
    stop: async (text: string, seen: () => boolean) => {
      const { turnId } = await engine.send({ text });
      await vi.waitFor(() => {
        expect(seen()).toBe(true);
      });
      await engine.cancel(turnId);
    },
    retry: async () => {
      await engine.retry({});
      await engine.whenIdle();
    },
    /** The app is closed and opened again. */
    reopen: () => {
      engine = open();
      engine.onProjectOpened();
    },
  };
}

describe("the next message after a stopped reply", () => {
  it("comes with what Claude had written, right before it, and only once", async () => {
    const s = setup([hang(words("Shall I make "), words("the hall 12 squares wide?")), ok, ok]);
    await s.stop("Make the hall bigger", () => s.host.eventsOf("text_delta").length === 2);
    await s.say("yes, but smaller");
    await s.say("thanks");
    expect(s.notes()).toEqual([
      `${FIRST}
What you had written of it, which the GM saw:
"""
Shall I make the hall 12 squares wide?
"""
There is no plan.
${LAST}`,
    ]);
    const sent = s.provider.requests[1]?.transcript ?? [];
    const at = sent.findIndex((i) => i.type === "user" && i.text === "yes, but smaller");
    expect(sent[at - 1]).toMatchObject({ type: "context", reason: "resumed" });
  });

  it("says that a thought was cut off, and the chat keeps the place", async () => {
    const s = setup([hang(...thought("Counting the doors")), ok]);
    await s.stop("Make the hall bigger", () => s.host.eventsOf("thinking").length > 1);
    expect(s.items().at(-1)).toMatchObject({
      type: "assistant",
      stopReason: "cancelled",
      excludedFromContext: true,
      parts: [{ type: "notice", text: "Cut off while thinking." }],
    });
    await s.say("smaller");
    expect(s.notes()).toHaveLength(1);
    expect(s.notes()[0]).toContain("Cut off while thinking.");
    expect(s.notes()[0]).not.toContain('"""');
  });

  it("says that a plan change was cut off and not saved, and where the map is", async () => {
    const s = setup([
      { kind: "reply", parts: [draft] },
      { kind: "reply", parts: [say("An inn.")] },
      { kind: "reply", parts: [rename] },
      hang(words("Now the kitchen."), writes("edit_plan")),
      ok,
    ]);
    await s.say("An inn");
    await s.stop("Call it the Boar, and a bigger kitchen", () =>
      s.host.eventsOf("tool_call_started").some((e) => e.callId === "cut"),
    );
    await s.say("leave the kitchen");
    expect(s.notes()).toHaveLength(1);
    expect(s.notes()[0]).toContain('"""\nNow the kitchen.\n"""\nCut off while writing a plan change.');
    expect(s.notes()[0]).toContain("It was not saved.\nThe plan is at v2.");
  });

  it("says no more than that when the stop came while the app waited to ask again", async () => {
    const busy: ScriptedStep = {
      kind: "error",
      stream: [words("Half a")],
      info: { kind: "network", retryable: true, message: "gone" },
    };
    const s = setup(
      [busy, ok],
      (_ms, signal) =>
        new Promise((_, reject) => {
          signal.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }),
    );
    await s.stop("Make the hall bigger", () => s.host.eventsOf("notice").length === 1);
    await s.say("smaller");
    expect(s.notes()).toEqual([`${FIRST}\nThere is no plan.\n${LAST}`]);
  });

  it("quotes the end of a long reply", async () => {
    const s = setup([hang(words(`START${"x".repeat(QUOTE_LIMIT)}END`)), ok]);
    await s.stop("Tell me all", () => s.host.eventsOf("text_delta").length === 1);
    await s.say("shorter");
    const quote = s.notes()[0]?.split('"""')[1]?.trim() ?? "";
    expect(quote.startsWith("…x")).toBe(true);
    expect(quote.endsWith("xEND")).toBe(true);
    expect(quote).toHaveLength(QUOTE_LIMIT + 1);
  });

  it("never quotes half an emoji", async () => {
    const s = setup([hang(words(`A dragon \u{1F409}${"x".repeat(QUOTE_LIMIT - 1)}`)), ok]);
    await s.stop("Tell me all", () => s.host.eventsOf("text_delta").length === 1);
    await s.say("shorter");
    const quote = s.notes()[0]?.split('"""')[1]?.trim() ?? "";
    expect(quote).toBe(`…${"x".repeat(QUOTE_LIMIT - 1)}`);
  });

  it("is told too when the app was closed in between", async () => {
    const s = setup([hang(words("A crypt")), ok]);
    await s.stop("Draw", () => s.host.eventsOf("text_delta").length === 1);
    s.reopen();
    await s.say("a tower instead");
    expect(s.notes()).toHaveLength(1);
  });

  it("makes a request the API takes, on models with and without app messages", async () => {
    const s = setup([
      { kind: "reply", parts: [draft] },
      { kind: "reply", parts: [say("An inn.")] },
      hang(words("Shall I")),
      hang(...thought()),
      ok,
    ]);
    await s.say("An inn");
    await s.stop("Bigger", () => s.host.eventsOf("text_delta").length === 1);
    await s.stop("Smaller", () => s.host.eventsOf("thinking").length === 1);
    await s.say("As it was");
    expect(s.notes()).toHaveLength(2);
    const last = s.provider.requests.at(-1);
    if (!last) throw new Error("no request");
    for (const modelId of ["claude-opus-5-6", "a-model-the-app-does-not-know"]) {
      const { params } = buildRequest(
        { ...last, selection: { ...last.selection, modelId } },
        {
          spec: modelSpec(modelId),
          flags: new BetaFlags([]),
          effortSupported: true,
          cacheTtl: "5m",
          bindingBehavior: "drop_block",
        },
      );
      expect(requestShapeViolations(params.messages), modelId).toEqual([]);
      expect(JSON.stringify(params.messages)).toContain("The GM stopped your last reply");
      // the stopped reply itself is not among Claude's own messages
      expect(JSON.stringify(params.messages.filter((m) => m.role === "assistant"))).not.toContain("Shall I");
    }
  });
});

describe("no note", () => {
  it("after a reply that finished, or failed by itself", async () => {
    const s = setup([
      ok,
      { kind: "error", info: { kind: "auth", retryable: false, message: "bad key" } },
      ok,
    ]);
    await s.say("one");
    await s.say("two");
    await s.say("three");
    expect(s.notes()).toEqual([]);
  });

  it("after Retry, which cuts the stopped reply out", async () => {
    const s = setup([hang(words("A crypt")), ok, ok]);
    await s.stop("Draw", () => s.host.eventsOf("text_delta").length === 1);
    await s.retry();
    await s.say("thanks");
    expect(s.notes()).toEqual([]);
    expect(stoppedReplyNote(s.items(), 0)).toBeNull();
  });
});
