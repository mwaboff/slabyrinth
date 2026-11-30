/**
 * The queue in the chat store: a message sent while a turn runs waits; a clean end sends the next one, one per turn, with
 * its own references; every other end leaves the queue waiting; nothing is sent across a project switch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatEvent, Result, SlabyrinthApi } from "../../shared/ipc";
import type { ChatItem } from "../../main/agent/provider/types";
import { setBridge } from "../bridge/client";
import { useApp } from "./app";
import { useChat } from "./chat";
import { switchProject, useProject } from "./project";

const sel = { providerId: "anthropic", modelId: "claude-opus-5-5", effort: "medium" as const };
const hall = { type: "room" as const, id: "hall", levelId: "l1", label: "Hall", key: "2" };

let calls: Array<[string, unknown]>;
/** What chat:send (and the other turn-starting calls) answer, in order; the last one repeats. */
let answers: Array<Result<unknown>>;
/** The project main holds (what project:snapshot answers); null: none is open. */
let mainProject: string | null;
let turn = 0;

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  turn = 0;
  answers = [{ ok: true, value: { turnId: "sent" } }];
  mainProject = "map-a";
  setBridge({
    invoke: (channel: string, req: unknown) => {
      calls.push([channel, req]);
      if (channel === "project:snapshot")
        return Promise.resolve(
          mainProject === null
            ? { ok: false, error: { code: "not_found", message: "No project is open." } }
            : { ok: true, value: { projectId: mainProject } },
        );
      const next = answers.length > 1 ? answers.shift() : answers[0];
      return Promise.resolve(next);
    },
    on: () => () => undefined,
    send: () => undefined,
  } as unknown as SlabyrinthApi);
  // the open project, as this window knows it
  useProject.setState({ snap: { projectId: "map-a" } as never });
  useApp.setState({ chatCollapsed: false });
  useChat.getState().hydrate([], {}, sel, null);
});
afterEach(() => {
  vi.useRealTimers();
  useProject.setState({ snap: null });
});

const chat = () => useChat.getState();
const sent = (): Array<{ text: string; selection?: { areaIds: string[] } }> =>
  calls.filter((c) => c[0] === "chat:send").map((c) => c[1] as { text: string });
const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

/** A turn starts (as main would report it). */
function start(): string {
  turn += 1;
  const turnId = `t${String(turn)}`;
  chat().dispatch({ type: "turn_started", turnId, selection: sel });
  return turnId;
}
function finish(turnId: string, stopReason = "end_turn", canContinue = false): void {
  chat().dispatch({ type: "turn_finished", turnId, stopReason, canContinue, canRetry: true } as ChatEvent);
}
function queueUp(text: string, refs: (typeof hall)[] = []): void {
  chat().setDraft(text);
  for (const r of refs) chat().addRef(r);
  expect(chat().enqueueDraft()).toBe(true);
}

describe("queueing", () => {
  it("moves the composer's text and references into the queue and empties the composer", () => {
    start();
    queueUp("Make the hall bigger", [hall]);
    expect(chat().queue).toMatchObject([{ text: "Make the hall bigger", refs: [hall] }]);
    expect(chat()).toMatchObject({ draft: "", refs: [] });
    expect(sent()).toHaveLength(0);
  });

  it("has nothing to add from an empty composer", () => {
    start();
    chat().setDraft("   ");
    expect(chat().enqueueDraft()).toBe(false);
    expect(chat().queue).toHaveLength(0);
  });
});

describe("a clean end", () => {
  it("sends the next message with its own references, one per turn, in order", async () => {
    const t1 = start();
    queueUp("Make the hall bigger", [hall]);
    queueUp("Add a balcony");
    // what is in the composer now is not what goes out
    chat().setDraft("still typing");
    finish(t1);
    await flush();
    expect(sent()).toEqual([
      {
        text: "Make the hall bigger",
        selection: { levelId: "l1", areaIds: ["hall"], featureIds: [], openingIds: [], linkIds: [] },
      },
    ]);
    expect(chat().queue.map((m) => m.text)).toEqual(["Add a balcony"]);
    expect(chat().draft).toBe("still typing");

    // the second waits for the first one's reply
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toHaveLength(1);
    const t2 = start();
    finish(t2);
    await flush();
    expect(sent().map((s) => s.text)).toEqual(["Make the hall bigger", "Add a balcony"]);
    expect(chat().queue).toHaveLength(0);
  });

  it("does not send a message that is open for editing; it goes when the edit ends", async () => {
    const t1 = start();
    queueUp("Make the hall bigger");
    const id = chat().queue[0]?.id ?? "";
    chat().openQueueEdit(id);
    finish(t1);
    await flush();
    expect(sent()).toHaveLength(0);
    chat().changeQueueEdit({ text: "Make the hall much bigger" });
    chat().closeQueueEdit(true);
    await flush();
    expect(sent().map((s) => s.text)).toEqual(["Make the hall much bigger"]);
  });

  it("tries again when main is still letting go of the turn, then sends", async () => {
    answers = [
      { ok: false, error: { code: "busy", message: "A reply is still being written." } },
      { ok: true, value: { turnId: "sent" } },
    ];
    const t1 = start();
    queueUp("Make the hall bigger");
    finish(t1);
    await flush();
    expect(chat().queue).toHaveLength(1);
    expect(chat().queueWait).toBeNull();
    await vi.advanceTimersByTimeAsync(400);
    expect(sent()).toHaveLength(2);
    expect(chat().queue).toHaveLength(0);
  });

  it("waits, with the reason, when the next message can't be sent", async () => {
    answers = [{ ok: false, error: { code: "no_api_key", message: "Add your Anthropic API key to start." } }];
    const t1 = start();
    queueUp("Make the hall bigger");
    finish(t1);
    await flush();
    expect(chat().queue).toHaveLength(1);
    expect(chat()).toMatchObject({
      queueWait: "send_failed",
      queueWaitDetail: "Add your Anthropic API key to start.",
    });
  });

  it("gives up on a main that stays busy and hands the GM the control", async () => {
    answers = [{ ok: false, error: { code: "busy", message: "A reply is still being written." } }];
    const t1 = start();
    queueUp("Make the hall bigger");
    finish(t1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(chat().queueWait).toBe("send_failed");
    expect(chat().queue).toHaveLength(1);
    const tries = sent().length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toHaveLength(tries);
  });
});

describe("any other end holds the queue", () => {
  /** name, how the turn ended (a stop reason, or "failed"), whether the app offers to continue, the queue's reason */
  const ends: Array<[string, string, boolean, string]> = [
    ["stopped by the GM", "cancelled", false, "stopped"],
    ["the changes-per-message limit", "revision_limit", true, "limit"],
    ["a reply cut short", "max_tokens", true, "cut_short"],
    ["a declined message", "refusal", false, "declined"],
    ["a failed turn", "failed", false, "failed"],
  ];
  for (const [name, how, canContinue, wait] of ends)
    it(`${name}: nothing is sent and the queue says why`, async () => {
      start();
      queueUp("Make the hall bigger");
      if (how === "failed")
        chat().dispatch({
          type: "turn_failed",
          turnId: "t1",
          error: { code: "provider", message: "Connection lost." },
          canRetry: true,
        });
      else finish("t1", how, canContinue);
      await vi.advanceTimersByTimeAsync(5000);
      expect(sent()).toHaveLength(0);
      expect(chat().queue).toHaveLength(1);
      expect(chat().queueWait).toBe(wait);
    });

  it("a question card: the queued message does not answer it", async () => {
    const t1 = start();
    queueUp("Make it two levels");
    const ask: ChatItem = {
      type: "assistant",
      id: "a1",
      turnId: t1,
      parts: [
        {
          type: "tool_call",
          callId: "q",
          name: "ask_questions",
          input: { questions: [{ id: "q1", text: "Which tier?", default: "Tier 2", options: ["Tier 1"] }] },
        },
      ],
      stopReason: "tool_use",
      servedBy: { providerId: "anthropic", modelId: sel.modelId },
      createdAt: "t",
    };
    chat().dispatch({ type: "item_appended", turnId: t1, item: ask });
    finish(t1, "end_turn");
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toHaveLength(0);
    expect(chat().queueWait).toBe("question");
  });

  it("Resume sends the first one now, and the queue runs again after that reply", async () => {
    start();
    queueUp("Make the hall bigger");
    queueUp("Add a balcony");
    finish("t1", "cancelled");
    await flush();
    expect(chat().queueWait).toBe("stopped");

    await chat().resumeQueue();
    expect(sent().map((s) => s.text)).toEqual(["Make the hall bigger"]);
    expect(chat().queue.map((m) => m.text)).toEqual(["Add a balcony"]);
    expect(chat().queueWait).toBeNull();
    const t2 = start();
    finish(t2);
    await flush();
    expect(sent().map((s) => s.text)).toEqual(["Make the hall bigger", "Add a balcony"]);
  });

  it("a paused queue stays paused through later clean replies (Keep going, Retry, a new message) until Resume", async () => {
    start();
    queueUp("Add a balcony");
    finish("t1", "revision_limit", true);
    await flush();
    expect(chat().queueWait).toBe("limit");
    // "Keep going": that turn finishes cleanly, and the queue is still paused
    await chat().continueTurn(4);
    const t2 = start();
    expect(chat().queueWait).toBe("limit");
    finish(t2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(chat().queueWait).toBe("limit");
    // a message the GM sends directly goes at once (it is not queued), and changes nothing about the pause
    chat().setDraft("Something else first");
    await chat().send();
    const t3 = start();
    finish(t3);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent().map((s) => s.text)).toEqual(["Something else first"]);
    expect(chat()).toMatchObject({ queueWait: "limit" });
    expect(chat().queue.map((m) => m.text)).toEqual(["Add a balcony"]);

    await chat().resumeQueue();
    expect(sent().map((s) => s.text)).toEqual(["Something else first", "Add a balcony"]);
  });

  it("Resume during a reply lifts the pause; the first one goes when that reply finishes cleanly", async () => {
    start();
    queueUp("Add a balcony");
    finish("t1", "cancelled");
    await flush();
    // the GM retries (or sends something): a reply is running, the queue still paused
    const t2 = start();
    expect(chat().queueWait).toBe("stopped");
    await chat().resumeQueue();
    expect(chat().queueWait).toBeNull();
    expect(sent()).toHaveLength(0);
    finish(t2);
    await flush();
    expect(sent().map((s) => s.text)).toEqual(["Add a balcony"]);
  });

  it("a later reply that also ends badly gives the pause its newer reason", async () => {
    start();
    queueUp("Add a balcony");
    finish("t1", "cancelled");
    await flush();
    const t2 = start();
    chat().dispatch({
      type: "turn_failed",
      turnId: t2,
      error: { code: "provider", message: "Connection lost." },
      canRetry: true,
    });
    expect(chat().queueWait).toBe("failed");
  });

  it("messages queued while the queue is paused wait behind the pause too", async () => {
    start();
    queueUp("Add a balcony");
    finish("t1", "cancelled");
    await flush();
    const t2 = start();
    queueUp("Light the braziers");
    finish(t2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toHaveLength(0);
    expect(chat().queue).toHaveLength(2);
  });

  it("an edit that changes the references sends the message with the new ones", async () => {
    const t1 = start();
    queueUp("About these rooms", [hall]);
    const id = chat().queue[0]?.id ?? "";
    chat().editQueued(id, "About these rooms", []);
    finish(t1);
    await flush();
    expect(sent()).toEqual([{ text: "About these rooms" }]);
  });

  it("an emptied queue has nothing left to wait for", async () => {
    start();
    queueUp("Make the hall bigger");
    finish("t1", "cancelled");
    await flush();
    chat().removeQueued(chat().queue[0]?.id ?? "");
    expect(chat()).toMatchObject({ queue: [], queueWait: null });
    start();
    queueUp("Another");
    finish("t2", "cancelled");
    chat().clearQueue();
    expect(chat()).toMatchObject({ queue: [], queueWait: null, queueEdit: null, queueProjectId: null });
  });
});

describe("one edit at a time, held in the store", () => {
  /** [A, B] queued during a turn, A open with new text typed, and the turn ended cleanly: A waits for its edit. */
  async function firstOpenAndTurnOver(): Promise<[string, string]> {
    const t1 = start();
    queueUp("Make the hall bigger");
    queueUp("Add a balcony");
    const [a, b] = chat().queue.map((m) => m.id) as [string, string];
    chat().openQueueEdit(a);
    chat().changeQueueEdit({ text: "Make the hall much bigger" });
    finish(t1);
    await flush();
    expect(sent()).toHaveLength(0);
    return [a, b];
  }

  it("opening a second message saves the first edit, and the first message goes", async () => {
    const [, b] = await firstOpenAndTurnOver();
    chat().openQueueEdit(b);
    expect(chat().queueEdit).toMatchObject({ id: b, text: "Add a balcony" });
    await flush();
    // the typed text was kept, and the queue did not stall behind an edit that is no longer open
    expect(sent().map((s) => s.text)).toEqual(["Make the hall much bigger"]);
    expect(chat().queue.map((m) => m.text)).toEqual(["Add a balcony"]);
    // B is still open: it does not go when the next reply finishes
    const t2 = start();
    finish(t2);
    await flush();
    expect(sent()).toHaveLength(1);
  });

  it("opening the message that is already open keeps what was typed", async () => {
    const [a] = await firstOpenAndTurnOver();
    chat().openQueueEdit(a);
    expect(chat().queueEdit).toMatchObject({ id: a, text: "Make the hall much bigger" });
    await flush();
    expect(sent()).toHaveLength(0);
  });

  it("collapsing the chat saves the open edit, so the first message is not held by an edit nobody can see", async () => {
    await firstOpenAndTurnOver();
    useApp.getState().toggleChat(false);
    expect(chat().queueEdit).toBeNull();
    await flush();
    expect(sent().map((s) => s.text)).toEqual(["Make the hall much bigger"]);
  });

  it("removing the message being edited lets the one behind it go", async () => {
    const [a] = await firstOpenAndTurnOver();
    chat().removeQueued(a);
    expect(chat().queueEdit).toBeNull();
    await flush();
    expect(sent().map((s) => s.text)).toEqual(["Add a balcony"]);
  });

  it("moving another message in front of the one being edited lets it go", async () => {
    const [, b] = await firstOpenAndTurnOver();
    chat().moveQueued(b, -1);
    await flush();
    expect(sent().map((s) => s.text)).toEqual(["Add a balcony"]);
    expect(chat().queueEdit?.text).toBe("Make the hall much bigger");
  });

  it("a cancelled edit changes nothing and lets the message go as it was", async () => {
    await firstOpenAndTurnOver();
    chat().closeQueueEdit(false);
    await flush();
    expect(sent().map((s) => s.text)).toEqual(["Make the hall bigger"]);
  });
});

describe("the queue belongs to the map it was made in", () => {
  it("is stamped with the open project at its first message", () => {
    start();
    queueUp("Make the hall bigger");
    expect(chat().queueProjectId).toBe("map-a");
  });

  it("sends nothing when main holds another project, whatever this window believes", async () => {
    const t1 = start();
    queueUp("Make the hall bigger", [hall]);
    // main moved on (a path this window has not caught up with); the renderer still shows map A
    mainProject = "map-b";
    finish(t1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toHaveLength(0);
    expect(chat()).toMatchObject({ queueWait: "send_failed" });
    expect(chat().queueWaitDetail).toMatch(/not the open one/);
    // Resume cannot push it through either
    await chat().resumeQueue();
    expect(sent()).toHaveLength(0);
  });

  it("sends nothing when no project is open in main", async () => {
    const t1 = start();
    queueUp("Make the hall bigger");
    mainProject = null;
    finish(t1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toHaveLength(0);
  });

  it("a switch that succeeded: the message held during it is not sent when the switch ends", async () => {
    const t1 = start();
    queueUp("Make the hall bigger", [hall]);
    let done: () => void = () => undefined;
    const switching = switchProject(
      () =>
        new Promise<void>((r) => {
          done = r;
        }),
    );
    // map A's turn ends cleanly while the Open dialog is up
    finish(t1);
    await flush();
    expect(sent()).toHaveLength(0);
    // the GM picks map B: main holds B from here on, this window has not been told yet
    mainProject = "map-b";
    done();
    await switching;
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toHaveLength(0);
  });

  it("asks main once per send, not once per caller", async () => {
    const t1 = start();
    queueUp("Make the hall bigger");
    const id = chat().queue[0]?.id ?? "";
    chat().openQueueEdit(id);
    finish(t1);
    await flush();
    // two things re-evaluate the queue in the same breath
    chat().closeQueueEdit(false);
    void chat().resumeQueue();
    await flush();
    expect(sent()).toHaveLength(1);
    expect(chat().queueWait).toBeNull();
  });
});

describe("leaving the project", () => {
  it("another project opening drops the queue; the old turn ending sends nothing", async () => {
    const t1 = start();
    queueUp("Make the hall bigger");
    chat().hydrate([], {}, sel, null);
    expect(chat().queue).toHaveLength(0);
    finish(t1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toHaveLength(0);
  });

  it("sends nothing while a project switch is in flight, and moves on if the switch came to nothing", async () => {
    const t1 = start();
    queueUp("Make the hall bigger");
    let done: () => void = () => undefined;
    const switching = switchProject(
      () =>
        new Promise<void>((r) => {
          done = r;
        }),
    );
    finish(t1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toHaveLength(0);
    // the GM cancelled the Open dialog: the project is still this one
    done();
    await switching;
    await flush();
    expect(sent().map((s) => s.text)).toEqual(["Make the hall bigger"]);
  });

  it("a queued send answered after another project opened leaves that project's queue alone", async () => {
    let answer: (r: Result<unknown>) => void = () => undefined;
    setBridge({
      invoke: (channel: string, req: unknown) => {
        calls.push([channel, req]);
        if (channel === "project:snapshot")
          return Promise.resolve({ ok: true, value: { projectId: "map-a" } });
        return new Promise<Result<unknown>>((r) => {
          answer = r;
        });
      },
      on: () => () => undefined,
      send: () => undefined,
    } as unknown as SlabyrinthApi);
    const t1 = start();
    queueUp("Make the hall bigger");
    finish(t1);
    await flush();
    expect(sent()).toHaveLength(1);
    chat().hydrate([], {}, sel, null);
    start();
    queueUp("In the other project");
    answer({ ok: true, value: { turnId: "late" } });
    await flush();
    expect(chat().queue.map((m) => m.text)).toEqual(["In the other project"]);
  });
});

describe("a direct send that fails", () => {
  it("leaves messages queued behind it waiting for the GM", async () => {
    answers = [{ ok: false, error: { code: "no_api_key", message: "Add your Anthropic API key to start." } }];
    chat().setDraft("Draw the crypt");
    const sending = chat().send();
    // typed while the first message was on its way
    queueUp("Make it damp");
    await expect(sending).rejects.toThrow("Add your Anthropic API key");
    expect(chat()).toMatchObject({ queueWait: "send_failed", inFlight: false });
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toHaveLength(1);
  });
});
