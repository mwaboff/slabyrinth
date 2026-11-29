/**
 * The queue tray and the composer around it: Enter queues while Claude works and sends when idle, every queued message
 * can be edited, moved and removed by keyboard with a spoken label, and a held queue says why and offers the two ways on.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ChatEvent, SlabyrinthApi } from "../../../shared/ipc";
import { setBridge } from "../../bridge/client";
import { useChat } from "../../stores/chat";
import { QUEUE_LIMIT } from "../../stores/queue";
import { Composer } from "./Composer";
import { QueueAnnouncer, QueueTray, queueStatus } from "./QueueTray";

const sel = { providerId: "anthropic", modelId: "m", effort: null };
const hall = { type: "room" as const, id: "hall", levelId: "l1", label: "Hall", key: "2" };
let calls: Array<[string, unknown]>;

beforeEach(() => {
  calls = [];
  setBridge({
    invoke: (channel: string, req: unknown) => {
      calls.push([channel, req]);
      if (channel === "chat:estimate")
        return Promise.resolve({ ok: false, error: { code: "x", message: "" } });
      return Promise.resolve({ ok: true, value: { turnId: "sent" } });
    },
    on: () => () => undefined,
    send: () => undefined,
  } as unknown as SlabyrinthApi);
  useChat.getState().hydrate([], {}, sel, null);
});
afterEach(() => {
  useChat.getState().hydrate([], {}, sel, null);
});

const chat = () => useChat.getState();
const sent = (): string[] =>
  calls.filter((c) => c[0] === "chat:send").map((c) => (c[1] as { text: string }).text);
const texts = (): string[] => chat().queue.map((m) => m.text);

function start(turnId = "t1"): void {
  act(() => {
    chat().dispatch({ type: "turn_started", turnId, selection: sel });
  });
}
function finish(turnId: string, stopReason: string, canContinue = false): void {
  act(() => {
    chat().dispatch({ type: "turn_finished", turnId, stopReason, canContinue, canRetry: true } as ChatEvent);
  });
}
function queued(...items: string[]): void {
  act(() => {
    for (const t of items) {
      chat().setDraft(t);
      chat().enqueueDraft();
    }
  });
}

describe("the composer while Claude is working", () => {
  it("Enter adds the message to the queue instead of being blocked, and the box is free again", async () => {
    render(<Composer />);
    start();
    const box = screen.getByLabelText("Message Slabyrinth");
    expect(box).toHaveAttribute("placeholder", "Write the next message. Enter adds it to the queue…");
    await userEvent.type(box, "Make the hall bigger{Enter}");
    expect(texts()).toEqual(["Make the hall bigger"]);
    expect(box).toHaveValue("");
    expect(box).toHaveFocus();
    expect(sent()).toEqual([]);
    await userEvent.type(box, "Add a balcony{Enter}");
    const tray = screen.getByRole("region", { name: "Queued messages" });
    expect(within(tray).getByText("2 messages queued")).toBeInTheDocument();
    expect(
      within(tray)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["1Make the hall bigger", "2Add a balcony"]);
  });

  it("keeps Stop, and offers a named button that queues", async () => {
    render(<Composer />);
    start();
    expect(screen.getByRole("button", { name: "Stop (Esc)" })).toBeInTheDocument();
    const add = screen.getByRole("button", { name: "Add to queue (Enter)" });
    expect(add).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Message Slabyrinth"), "Damp walls");
    expect(add).toBeEnabled();
    await userEvent.click(add);
    expect(texts()).toEqual(["Damp walls"]);
  });

  it("a queued message takes the references that were on it", async () => {
    render(<Composer />);
    start();
    act(() => {
      chat().addRef(hall);
    });
    await userEvent.type(screen.getByLabelText("Message Slabyrinth"), "Bigger{Enter}");
    expect(chat().queue[0]?.refs).toEqual([hall]);
    expect(chat().refs).toEqual([]);
    const tray = screen.getByRole("region", { name: "Queued messages" });
    expect(within(tray).getByLabelText("References on queued message 1")).toHaveTextContent("2Hall");
  });

  it("says when the queue is full and adds no more", async () => {
    render(<Composer />);
    start();
    queued(...Array.from({ length: QUEUE_LIMIT }, (_, i) => `m${String(i)}`));
    await userEvent.type(screen.getByLabelText("Message Slabyrinth"), "one more{Enter}");
    expect(chat().queue).toHaveLength(QUEUE_LIMIT);
    expect(screen.getByText("The queue is full.")).toBeInTheDocument();
    expect(screen.getByLabelText("Message Slabyrinth")).toHaveValue("one more");
  });

  it("with nothing running, Enter sends at once as it always did", async () => {
    render(<Composer />);
    expect(screen.queryByRole("button", { name: "Add to queue (Enter)" })).toBeNull();
    await userEvent.type(screen.getByLabelText("Message Slabyrinth"), "Draw the crypt{Enter}");
    expect(sent()).toEqual(["Draw the crypt"]);
    expect(chat().queue).toEqual([]);
  });

  it("Up in an empty box opens the last queued message for editing", async () => {
    render(<Composer />);
    start();
    queued("first", "second");
    await userEvent.click(screen.getByLabelText("Message Slabyrinth"));
    await userEvent.keyboard("{ArrowUp}");
    const edit = screen.getByRole("textbox", { name: "Edit queued message 2" });
    expect(edit).toHaveFocus();
    expect(edit).toHaveValue("second");
  });
});

describe("a queued message", () => {
  it("is edited in place: Enter saves, Escape leaves it as it was", async () => {
    render(<QueueTray />);
    start();
    queued("Make the hall bigger", "Add a balcony");
    await userEvent.click(screen.getByRole("button", { name: "Edit queued message 1" }));
    const box = screen.getByRole("textbox", { name: "Edit queued message 1" });
    expect(box).toHaveFocus();
    await userEvent.type(box, ", twice the size{Enter}");
    expect(texts()).toEqual(["Make the hall bigger, twice the size", "Add a balcony"]);
    expect(chat().queueEditing).toBeNull();
    expect(screen.getByRole("button", { name: "Edit queued message 1" })).toHaveFocus();

    await userEvent.click(screen.getByRole("button", { name: "Edit queued message 2" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Edit queued message 2" }), " no{Escape}");
    expect(texts()).toEqual(["Make the hall bigger, twice the size", "Add a balcony"]);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("emptied in an edit, it is removed", async () => {
    render(<QueueTray />);
    start();
    queued("first", "second");
    await userEvent.click(screen.getByRole("button", { name: "Edit queued message 1" }));
    await userEvent.clear(screen.getByRole("textbox", { name: "Edit queued message 1" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(texts()).toEqual(["second"]);
  });

  it("loses a reference only when the GM takes it off in an edit", async () => {
    render(<QueueTray />);
    start();
    act(() => {
      chat().addRef(hall);
    });
    queued("Bigger");
    expect(screen.queryByRole("button", { name: "Remove reference to Hall" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Edit queued message 1" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove reference to Hall" }));
    expect(chat().queue[0]?.refs).toEqual([]);
  });

  it("moves by button and by Alt+arrow, and focus follows it", async () => {
    render(<QueueTray />);
    start();
    queued("a", "b", "c");
    expect(screen.getByRole("button", { name: "Move queued message 1 earlier" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move queued message 3 later" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Move queued message 3 earlier" }));
    expect(texts()).toEqual(["a", "c", "b"]);
    expect(screen.getByRole("button", { name: "Move queued message 2 earlier" })).toHaveFocus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(texts()).toEqual(["c", "a", "b"]);
    // at the top "earlier" is off, so focus rests on the button that still works
    expect(screen.getByRole("button", { name: "Move queued message 1 later" })).toHaveFocus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(texts()).toEqual(["a", "c", "b"]);
  });

  it("is removed, and focus moves to the next one, then to the composer", async () => {
    render(<QueueTray />);
    start();
    queued("a", "b");
    const tick = chat().focusTick;
    await userEvent.click(screen.getByRole("button", { name: "Remove queued message 1" }));
    expect(texts()).toEqual(["b"]);
    expect(screen.getByRole("button", { name: "Remove queued message 1" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(texts()).toEqual([]);
    expect(screen.queryByRole("region", { name: "Queued messages" })).toBeNull();
    expect(chat().focusTick).toBe(tick + 1);
  });

  it("alone in the queue, it has no move buttons", () => {
    render(<QueueTray />);
    start();
    queued("only one");
    expect(screen.queryByRole("button", { name: /Move queued message/ })).toBeNull();
    expect(screen.getByText("It sends when this reply finishes.")).toBeInTheDocument();
  });
});

describe("a held queue", () => {
  it("says why and gives the two ways on: send the next one now, or clear", async () => {
    render(<QueueTray />);
    start();
    queued("Make the hall bigger", "Add a balcony");
    expect(screen.queryByRole("button", { name: "Send next now" })).toBeNull();
    finish("t1", "cancelled");
    const tray = screen.getByRole("region", { name: "Queued messages" });
    expect(within(tray).getByText("Queue paused")).toBeInTheDocument();
    expect(within(tray).getByText("You stopped the reply, so nothing more was sent.")).toBeInTheDocument();
    expect(sent()).toEqual([]);

    await userEvent.click(within(tray).getByRole("button", { name: "Send next now" }));
    expect(sent()).toEqual(["Make the hall bigger"]);
    expect(texts()).toEqual(["Add a balcony"]);

    start("t2");
    finish("t2", "revision_limit", true);
    expect(
      screen.getByText("Claude reached the changes-per-message limit and is waiting for your answer above."),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear queue" }));
    expect(texts()).toEqual([]);
    expect(screen.queryByRole("region", { name: "Queued messages" })).toBeNull();
  });

  it("does not offer to send a message that is still being edited", async () => {
    render(<QueueTray />);
    start();
    queued("Make the hall bigger");
    finish("t1", "cancelled");
    await userEvent.click(screen.getByRole("button", { name: "Edit queued message 1" }));
    expect(screen.getByRole("button", { name: "Send next now" })).toBeDisabled();
  });

  it("has words for every state", () => {
    const base = { count: 2, running: false, wait: null, detail: null, editingFirst: false };
    expect(queueStatus({ ...base, running: true })).toMatchObject({
      paused: false,
      title: "2 messages queued",
      text: "They send one at a time, each when the reply before it finishes.",
    });
    for (const wait of [
      "stopped",
      "failed",
      "limit",
      "question",
      "cut_short",
      "declined",
      "send_failed",
    ] as const) {
      const s = queueStatus({ ...base, wait });
      expect(s.paused).toBe(true);
      expect(s.text.length).toBeGreaterThan(20);
    }
    expect(queueStatus({ ...base, wait: "send_failed", detail: "No key." }).text).toBe(
      "The next message couldn't be sent. No key.",
    );
    expect(queueStatus({ ...base, count: 1, editingFirst: true })).toMatchObject({
      paused: false,
      title: "1 message queued",
      text: "The first one sends when you finish editing it.",
    });
  });
});

describe("for a screen reader", () => {
  it("announces a message added, the queue pausing with its reason, and the queue emptying", () => {
    render(<QueueAnnouncer />);
    const live = screen.getByRole("status");
    start();
    queued("Make the hall bigger");
    expect(live).toHaveTextContent("Added to the queue. 1 message queued.");
    finish("t1", "cancelled");
    expect(live).toHaveTextContent("Queue paused. You stopped the reply, so nothing more was sent.");
    act(() => {
      chat().clearQueue();
    });
    expect(live).toHaveTextContent("The queue is empty.");
  });
});
