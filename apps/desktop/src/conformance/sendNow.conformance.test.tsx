/**
 * "Send now" through main's real engine and the window's real stores and chat (liveApp.ts): it stops the reply and
 * sends the message as soon as the stop is through, in every state a run can be in; Claude is told of the reply it
 * stopped; and the GM sees the work go on, without an empty moment.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Render3dResult } from "@slabyrinth/core/agent";
import { call, say, type ScriptedStep } from "../main/agent/testing/scriptedProvider";
import { thought, type Beat } from "../main/agent/testing/thoughts";
import { ChatPane } from "../renderer/features/chat/ChatPane";
import { useChat } from "../renderer/stores/chat";
import { draft, rename } from "./innScript";
import { liveApp, type LiveApp } from "./liveApp";

const reply = (...parts: Extract<ScriptedStep, { kind: "reply" }>["parts"]): ScriptedStep => ({
  kind: "reply",
  parts,
});
const hang = (...stream: Beat[]): ScriptedStep => ({ kind: "hang", stream });
const words = (text: string): Beat => ({ type: "text_delta", text });

let app: LiveApp | null = null;
/** What the chat showed at any moment after `Send now` that it should not have. */
let wrongMoments: string[] = [];
let observer: MutationObserver | null = null;

beforeEach(() => {
  wrongMoments = [];
});
afterEach(async () => {
  observer?.disconnect();
  observer = null;
  cleanup();
  await app?.close();
  app = null;
});

async function start(...args: Parameters<typeof liveApp>): Promise<LiveApp> {
  app = await liveApp(...args);
  render(<ChatPane />);
  return app;
}

const chat = () => useChat.getState();
const box = () => screen.getByLabelText<HTMLTextAreaElement>("Message Slabyrinth");
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
function queue(...texts: string[]): void {
  for (const t of texts) {
    type(t);
    fireEvent.keyDown(box(), { key: "Enter" });
  }
}

/** Until Claude has the next request the working card is there at every moment, and nothing looks like an error or an end. */
function watchTheGap(): void {
  const before = app?.requests.length ?? 0;
  const look = (): void => {
    if ((app?.requests.length ?? 0) > before) return;
    if (document.querySelector(".working") === null) wrongMoments.push("no working card");
    if (document.querySelector('[role="alert"]') !== null) wrongMoments.push("an error");
    if (screen.queryByText(/A partial plan is never applied/)) wrongMoments.push("the end of a run");
  };
  look();
  observer = new MutationObserver(look);
  observer.observe(document.body, { childList: true, subtree: true });
}
function pressSendNow(): void {
  fireEvent.keyDown(box(), { key: "Enter", ctrlKey: true });
  watchTheGap();
}

/** Waits until Claude got the request number `n`. */
async function asked(a: LiveApp, n: number): Promise<void> {
  await vi.waitFor(() => {
    expect(a.requests.length).toBeGreaterThanOrEqual(n);
  });
}
const userTexts = (a: LiveApp): string[] =>
  (a.requests.at(-1)?.transcript ?? []).flatMap((i) => (i.type === "user" ? [i.text] : []));
/** The notes about stopped replies in the last request. */
const notes = (a: LiveApp): string[] =>
  (a.requests.at(-1)?.transcript ?? []).flatMap((i) =>
    i.type === "context" && i.reason === "resumed" ? [i.text] : [],
  );
/** The chat from top to bottom: what the GM and Claude said. */
const thread = (): string[] =>
  [...document.querySelectorAll(".msg-user, .msg-ai__body")].map((e) => e.textContent);

describe("Send now for the typed message", () => {
  it("stops the reply, and Claude knows what 'yes' answers", async () => {
    const a = await start([hang(words("Shall I make the hall 12 squares wide?")), reply(say("10 then."))]);
    void chat().send({ text: "Make the hall bigger" });
    await screen.findByText("Shall I make the hall 12 squares wide?");
    type("yes, but smaller");
    pressSendNow();
    await asked(a, 2);
    await a.over();
    expect(wrongMoments).toEqual([]);
    expect(userTexts(a)).toEqual(["Make the hall bigger", "yes, but smaller"]);
    expect(notes(a)).toHaveLength(1);
    expect(notes(a)[0]).toContain("Shall I make the hall 12 squares wide?");
    // the stopped reply stays where it was and says so, the new message is under it
    const [first, stopped, second, answer] = thread();
    expect(first).toBe("Make the hall bigger");
    expect(stopped).toMatch(/^Shall I make the hall 12 squares wide\?Stopped/);
    expect(second).toBe("yes, but smaller");
    expect(answer).toContain("10 then.");
    expect(box()).toHaveValue("");
    expect(chat().urgent).toBeNull();
  });

  it("pressed twice sends once", async () => {
    const a = await start([hang(words("Hm")), reply(say("ok")), reply(say("never asked for"))]);
    void chat().send({ text: "Bigger" });
    await screen.findByText("Hm");
    type("smaller");
    pressSendNow();
    fireEvent.keyDown(box(), { key: "Enter", ctrlKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Send now (Ctrl+Enter)" }));
    await asked(a, 2);
    await a.over();
    expect(userTexts(a)).toEqual(["Bigger", "smaller"]);
    expect(chat().queue).toEqual([]);
  });

  it("a thought: the place is marked and Claude is told it was thinking", async () => {
    const a = await start([hang(...thought("Counting the doors")), reply(say("ok"))]);
    void chat().send({ text: "Bigger" });
    await screen.findByText("Counting the doors");
    type("smaller");
    pressSendNow();
    await asked(a, 2);
    await a.over();
    expect(wrongMoments).toEqual([]);
    expect(thread()[1]).toMatch(/^Cut off while thinking\.Stopped/);
    expect(notes(a)[0]).toContain("Cut off while thinking.");
  });

  it("before Claude's turn has even begun", async () => {
    const a = await start([hang(words("Hm")), reply(say("ok"))]);
    void chat().send({ text: "Bigger" });
    expect(chat()).toMatchObject({ live: null, inFlight: true });
    type("smaller");
    pressSendNow();
    await vi.waitFor(() => {
      expect(userTexts(a)).toEqual(["Bigger", "smaller"]);
    });
    await a.over();
    expect(wrongMoments).toEqual([]);
    expect(notes(a)).toHaveLength(1);
  });

  it("while the app takes the first look in 3D: the version stays, and Claude knows it", async () => {
    let looking = false;
    const a = await start([reply(draft), reply(say("ok"))], (_req, signal) => {
      looking = true;
      return new Promise<Render3dResult>((_, reject) => {
        signal.addEventListener("abort", () => {
          reject(new Error("stopped"));
        });
      });
    });
    void chat().send({ text: "An inn" });
    await vi.waitFor(() => {
      expect(looking).toBe(true);
    });
    type("with a cellar");
    pressSendNow();
    await asked(a, 2);
    await a.over();
    expect(wrongMoments).toEqual([]);
    expect(document.querySelectorAll(".upd")).toHaveLength(1);
    expect(notes(a)[0]).toContain("The plan is at v1.");
  });

  it("while the app waits to ask Claude again", async () => {
    const lost: ScriptedStep = { kind: "error", info: { kind: "network", retryable: true, message: "gone" } };
    const a = await start(
      [lost, reply(say("ok"))],
      undefined,
      (_ms, signal) =>
        new Promise((_, reject) => {
          signal.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }),
    );
    void chat().send({ text: "Bigger" });
    await screen.findByText(/Trying again/);
    type("smaller");
    pressSendNow();
    await asked(a, 2);
    await a.over();
    expect(wrongMoments).toEqual([]);
    expect(userTexts(a)).toEqual(["Bigger", "smaller"]);
  });

  it("the reply ends by itself at that very moment: the message goes, with no word of a stop", async () => {
    const a = await start([reply(say("Done.")), reply(say("ok"))]);
    a.watch((e) => {
      // the reply is whole; its last event is still to come
      if (chat().urgent !== null || e.channel !== "chat:event" || e.payload.type !== "item_appended") return;
      if (e.payload.item.type !== "assistant" || a.requests.length > 1) return;
      type("smaller");
      pressSendNow();
    });
    void chat().send({ text: "Bigger" });
    await asked(a, 2);
    await a.over();
    expect(wrongMoments).toEqual([]);
    expect(userTexts(a)).toEqual(["Bigger", "smaller"]);
    expect(notes(a)).toEqual([]);
    expect(thread()[1]).not.toContain("Stopped");
  });
});

describe("Send now for a queued message", () => {
  const sendRow = (n: number) =>
    fireEvent.click(screen.getByRole("button", { name: `Send queued message ${String(n)} now` }));

  it("goes out of turn; the others keep their order and follow its reply", async () => {
    const a = await start([
      reply(draft),
      hang(words("Working on it")),
      reply(rename(1, "The Boar")),
      reply(say("Renamed.")),
      reply(say("b")),
      reply(say("c")),
    ]);
    void chat().send({ text: "An inn" });
    await screen.findByText("Working on it");
    queue("first", "second", "third");
    sendRow(2);
    watchTheGap();
    await asked(a, 3);
    expect(wrongMoments).toEqual([]);
    expect(chat().queueWait).toBeNull();
    await vi.waitFor(() => {
      expect(chat().queue).toEqual([]);
      expect(userTexts(a)).toEqual(["An inn", "second", "first", "third"]);
    });
    await a.over();
  });

  it("a paused queue stays paused", async () => {
    const a = await start([hang(words("Hm")), reply(say("ok")), hang(words("Well")), reply(say("yes"))]);
    void chat().send({ text: "Bigger" });
    await screen.findByText("Hm");
    queue("first", "second", "third");
    await chat().stop();
    expect(chat().queueWait).toBe("stopped");
    // nothing runs: the message goes at once
    sendRow(2);
    await asked(a, 2);
    await a.over();
    expect(chat().queue.map((m) => m.text)).toEqual(["first", "third"]);
    expect(chat().queueWait).toBe("stopped");
    // and during a reply
    void chat().send({ text: "Something else" });
    await screen.findByText("Well");
    sendRow(2);
    await asked(a, 4);
    await a.over();
    expect(userTexts(a)).toEqual(["Bigger", "second", "Something else", "third"]);
    expect(chat().queue.map((m) => m.text)).toEqual(["first"]);
    expect(screen.getByText("Queue paused")).toBeInTheDocument();
  });

  it("with a question card open it goes as any message does: Claude gets its defaults and the words", async () => {
    const ask = call("ask_questions", {
      questions: [{ id: "q1", text: "Which tier?", default: "Tier 2", options: ["Tier 1", "Tier 2"] }],
    });
    const a = await start([{ kind: "reply", delayMs: 100, parts: [ask] }, reply(say("ok"))]);
    void chat().send({ text: "A crypt" });
    queue("two levels");
    await screen.findByText("Which tier?");
    await vi.waitFor(() => {
      expect(chat().queueWait).toBe("question");
    });
    sendRow(1);
    await asked(a, 2);
    await a.over();
    const results = a.requests[1]?.transcript.find((i) => i.type === "tool_results");
    expect(JSON.stringify(results)).toContain("two levels");
    expect(userTexts(a)).toEqual(["A crypt", "two levels"]);
    expect(notes(a)).toEqual([]);
  });
});
