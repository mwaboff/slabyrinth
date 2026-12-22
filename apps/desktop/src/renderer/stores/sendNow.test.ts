/**
 * "Send now" where something goes wrong: the message is never lost, never sent twice, never sent into another map, and
 * the queue is what it was. (That it works in every state of a run: src/conformance/sendNow.conformance.test.tsx.)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatEvent, Result, SlabyrinthApi } from "../../shared/ipc";
import { setBridge } from "../bridge/client";
import { useApp } from "./app";
import { isBusy, useChat } from "./chat";
import { switchProject, useProject } from "./project";

const sel = { providerId: "anthropic", modelId: "claude-opus-5-6", effort: "medium" as const };
const hall = { type: "room" as const, id: "hall", levelId: "l1", label: "Hall", key: "2" };
const ok: Result<unknown> = { ok: true, value: { turnId: "sent" } };
const no = (code: string, message: string) => ({ ok: false, error: { code, message } }) as Result<unknown>;
const busy = no("busy", "A reply is still being written.");

let calls: Array<[string, unknown]>;
/** What main answers to chat:send, in order (the last one repeats), and to chat:cancel. */
let sends: Array<Result<unknown> | Promise<Result<unknown>>>;
let cancel: Result<unknown>;
let mainProject: string;

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  sends = [ok];
  cancel = { ok: true, value: undefined };
  mainProject = "map-a";
  setBridge({
    invoke: (channel: string, req: unknown) => {
      calls.push([channel, req]);
      if (channel === "project:snapshot")
        return Promise.resolve({ ok: true, value: { projectId: mainProject } });
      if (channel === "chat:cancel") return Promise.resolve(cancel);
      return Promise.resolve(sends.length > 1 ? sends.shift() : sends[0]);
    },
    on: () => () => undefined,
    send: () => undefined,
  } as unknown as SlabyrinthApi);
  useProject.setState({ snap: { projectId: "map-a" } as never });
  useApp.setState({ chatCollapsed: false, toasts: [] });
  chat().hydrate([], {}, sel, null);
});
afterEach(() => {
  chat().hydrate([], {}, sel, null);
  vi.useRealTimers();
  useProject.setState({ snap: null });
});

const chat = () => useChat.getState();
const sent = (): string[] =>
  calls.filter((c) => c[0] === "chat:send").map((c) => (c[1] as { text: string }).text);
const cancels = (): number => calls.filter((c) => c[0] === "chat:cancel").length;
const waiting = (): string[] => chat().queue.map((m) => m.text);
const toasts = () => useApp.getState().toasts.map((t) => `${t.lead} ${t.body ?? ""}`);
const flush = () => vi.advanceTimersByTimeAsync(0);
const later = () => vi.advanceTimersByTimeAsync(5000);

function start(turnId: string): void {
  chat().dispatch({ type: "turn_started", turnId, selection: sel });
}
function finish(turnId: string, stopReason: string): void {
  chat().dispatch({
    type: "turn_finished",
    turnId,
    stopReason,
    canContinue: false,
    canRetry: true,
  } as ChatEvent);
}
function queueUp(...texts: string[]): void {
  for (const t of texts) {
    chat().setDraft(t);
    expect(chat().enqueueDraft()).toBe(true);
  }
}
const id = (text: string): string => chat().queue.find((m) => m.text === text)?.id ?? "";

describe("the typed message", () => {
  it("stays in the box until main has it, and takes its references along", async () => {
    start("t1");
    chat().setDraft("smaller");
    chat().addRef(hall);
    void chat().sendNow();
    await flush();
    expect(cancels()).toBe(1);
    expect(chat()).toMatchObject({ draft: "smaller", refs: [hall], stopping: true });
    // (Enter now would queue the same words a second time)
    expect(chat().enqueueDraft()).toBe(false);
    finish("t1", "cancelled");
    expect(isBusy(chat())).toBe(true);
    await flush();
    expect(calls.at(-1)).toMatchObject([
      "chat:send",
      { text: "smaller", selection: { levelId: "l1", areaIds: ["hall"] } },
    ]);
    expect(chat()).toMatchObject({ draft: "", refs: [], urgent: null });
  });

  it("is still in the box, with the reason, when the stop fails; the reply goes on", async () => {
    cancel = no("internal", "The app is stuck.");
    start("t1");
    queueUp("first");
    chat().setDraft("smaller");
    await chat().sendNow();
    expect(chat()).toMatchObject({ draft: "smaller", urgent: null, stopping: false, queueWait: null });
    expect(toasts()).toEqual(["Couldn't send it now. The app is stuck. Your message is still in the box."]);
    // the reply ends in its own time, and the queue goes on as if nothing had been pressed
    finish("t1", "end_turn");
    await flush();
    expect(sent()).toEqual(["first"]);
    expect(chat().draft).toBe("smaller");
  });

  it("is still in the box, with the reason, when the send fails; the queue waits for the GM", async () => {
    sends = [no("no_api_key", "Add your key.")];
    start("t1");
    queueUp("first");
    chat().setDraft("smaller");
    void chat().sendNow();
    finish("t1", "cancelled");
    await later();
    expect(chat()).toMatchObject({ draft: "smaller", urgent: null, queueWait: "send_failed" });
    expect(isBusy(chat())).toBe(false);
    expect(toasts()).toEqual(["Couldn't send it now. Add your key. Your message is still in the box."]);
    expect(sent()).toEqual(["smaller"]);
  });

  it("is tried again while main lets go of the stopped reply", async () => {
    sends = [busy, busy, ok];
    start("t1");
    chat().setDraft("smaller");
    void chat().sendNow();
    finish("t1", "cancelled");
    await flush();
    expect(sent()).toHaveLength(1);
    expect(isBusy(chat())).toBe(true);
    await later();
    expect(sent()).toHaveLength(3);
    expect(chat()).toMatchObject({ draft: "", urgent: null });
  });

  it("goes also when the message before it never became a reply", async () => {
    let answer: (r: Result<unknown>) => void = () => undefined;
    sends = [new Promise((r) => (answer = r)), ok];
    const first = chat().send({ text: "Draw the crypt" });
    chat().setDraft("a tower instead");
    void chat().sendNow();
    answer(no("provider", "Anthropic is down."));
    await expect(first).rejects.toThrow("Anthropic is down.");
    await flush();
    expect(sent()).toEqual(["Draw the crypt", "a tower instead"]);
    expect(chat().urgent).toBeNull();
  });

  it("an empty box sends nothing and stops nothing", async () => {
    start("t1");
    chat().setDraft("  ");
    await chat().sendNow();
    expect(cancels()).toBe(0);
    expect(chat().urgent).toBeNull();
  });
});

describe("a queued message", () => {
  it("is still in its place when the stop fails, and goes in its turn", async () => {
    cancel = no("internal", "The app is stuck.");
    start("t1");
    queueUp("first", "second", "third");
    await chat().sendNow(id("second"));
    expect(waiting()).toEqual(["first", "second", "third"]);
    expect(chat().queueWait).toBeNull();
    expect(toasts()[0]).toContain("Your message is still in the queue.");
  });

  it("is still in its place when the send fails, and the queue says why", async () => {
    sends = [no("no_api_key", "Add your key.")];
    start("t1");
    queueUp("first", "second", "third");
    void chat().sendNow(id("second"));
    finish("t1", "cancelled");
    await later();
    expect(waiting()).toEqual(["first", "second", "third"]);
    expect(chat()).toMatchObject({
      urgent: null,
      queueWait: "send_failed",
      queueWaitDetail: "Add your key.",
    });
  });

  it("can't be opened for editing once it is on its way", () => {
    start("t1");
    queueUp("first");
    void chat().sendNow(id("first"));
    chat().openQueueEdit(id("first"));
    expect(chat().queueEdit).toBeNull();
  });

  it("leaves what the GM types into the box meanwhile alone", async () => {
    let answer: (r: Result<unknown>) => void = () => undefined;
    sends = [new Promise((r) => (answer = r))];
    start("t1");
    queueUp("first");
    void chat().sendNow(id("first"));
    finish("t1", "cancelled");
    await flush();
    expect(sent()).toEqual(["first"]);
    chat().setDraft("and a balcony");
    answer(ok);
    await flush();
    expect(chat()).toMatchObject({ draft: "and a balcony", queue: [] });
  });

  it("that the queue is handing to main at that moment simply goes: its own reply is not stopped", async () => {
    let answer: (r: Result<unknown>) => void = () => undefined;
    sends = [new Promise((r) => (answer = r)), ok];
    start("t1");
    queueUp("first", "second");
    finish("t1", "end_turn");
    await flush();
    expect(sent()).toEqual(["first"]);
    void chat().sendNow(id("first"));
    start("t2");
    answer(ok);
    await flush();
    expect(cancels()).toBe(0);
    expect(chat()).toMatchObject({ urgent: null, stopping: false, queueWait: null });
    finish("t2", "end_turn");
    await flush();
    expect(sent()).toEqual(["first", "second"]);
  });
});

describe("the composer's own message, sent with Enter, while main has not answered", () => {
  let answer: (r: Result<unknown>) => void;
  let sending: Promise<unknown>;
  beforeEach(() => {
    sends = [new Promise((r) => (answer = r)), ok];
    chat().setDraft("Bigger");
    chat().addRef(hall);
    sending = chat().send();
  });

  it("goes once, whatever else is pressed", async () => {
    expect(chat().enqueueDraft()).toBe(false);
    await chat().sendNow();
    start("t1");
    answer(ok);
    await sending;
    await later();
    expect(sent()).toEqual(["Bigger"]);
    expect(cancels()).toBe(0);
    expect(chat()).toMatchObject({ draft: "", refs: [], queue: [], urgent: null });
  });

  it("does not take other words with it that the GM types meanwhile", async () => {
    chat().setDraft("and a balcony");
    answer(ok);
    await sending;
    expect(chat().draft).toBe("and a balcony");
  });

  it("lets other words go at once: its reply is stopped for them", async () => {
    chat().setDraft("smaller");
    void chat().sendNow();
    start("t1");
    answer(ok);
    await flush();
    expect(cancels()).toBe(1);
    finish("t1", "cancelled");
    await flush();
    expect(sent()).toEqual(["Bigger", "smaller"]);
    expect(chat().draft).toBe("");
  });

  it("is back in the box when it fails after other words were queued from there", async () => {
    chat().setDraft("smaller");
    expect(chat().enqueueDraft()).toBe(true);
    answer(no("no_api_key", "Add your key."));
    await expect(sending).rejects.toThrow("Add your key.");
    expect(chat()).toMatchObject({ draft: "Bigger", refs: [hall], queueWait: "send_failed" });
    expect(waiting()).toEqual(["smaller"]);
  });
});

describe("the other queued messages", () => {
  it("wait for the new reply, not for the GM", async () => {
    start("t1");
    queueUp("first", "second");
    chat().setDraft("smaller");
    void chat().sendNow();
    finish("t1", "cancelled");
    await flush();
    expect(chat().queueWait).toBeNull();
    start("t2");
    await later();
    expect(sent()).toEqual(["smaller"]);
    finish("t2", "end_turn");
    await flush();
    expect(sent()).toEqual(["smaller", "first"]);
    expect(waiting()).toEqual(["second"]);
  });

  it("are paused when the GM had pressed Stop itself first", async () => {
    start("t1");
    queueUp("first");
    void chat().stop();
    chat().setDraft("smaller");
    void chat().sendNow();
    finish("t1", "cancelled");
    await flush();
    expect(sent()).toEqual(["smaller"]);
    expect(chat().queueWait).toBe("stopped");
  });
});

describe("another map", () => {
  it("opened meanwhile gets none of it; the words are still in the first map's box when it is left", async () => {
    start("t1");
    chat().setDraft("smaller");
    void chat().sendNow();
    let done: () => void = () => undefined;
    const switching = switchProject(() => new Promise<void>((r) => (done = r)));
    finish("t1", "cancelled");
    await later();
    expect(sent()).toEqual([]);
    expect(chat().draft).toBe("smaller");
    // the GM picked map B: main holds it before this window has drawn it
    mainProject = "map-b";
    chat().hydrate([], {}, sel, null);
    done();
    await switching;
    await later();
    expect(sent()).toEqual([]);
    expect(isBusy(chat())).toBe(false);
  });

  it("that main holds and this window does not know of yet gets none of it either", async () => {
    start("t1");
    chat().setDraft("smaller");
    void chat().sendNow();
    mainProject = "map-b";
    finish("t1", "cancelled");
    await later();
    expect(sent()).toEqual([]);
    expect(chat()).toMatchObject({ draft: "smaller", urgent: null });
  });

  it("not opened after all (the Open dialog was cancelled): the message goes", async () => {
    start("t1");
    chat().setDraft("smaller");
    void chat().sendNow();
    let done: () => void = () => undefined;
    const switching = switchProject(() => new Promise<void>((r) => (done = r)));
    finish("t1", "cancelled");
    await later();
    done();
    await switching;
    await flush();
    expect(sent()).toEqual(["smaller"]);
  });
});
