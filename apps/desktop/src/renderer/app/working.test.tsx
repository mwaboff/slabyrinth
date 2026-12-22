/**
 * Before the first map: from the moment a message is sent, every place that shows a run says so, and they all say the
 * same (chat card, the card where the map will be, stepper, status bar). With a plan, e2e/revising.spec.ts looks at the
 * map badge too.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ChatEvent, ProjectSnapshot, SlabyrinthApi } from "../../shared/ipc";
import { setBridge } from "../bridge/client";
import { Stage } from "../features/stage/Stage";
import { ChatPane } from "../features/chat/ChatPane";
import { THINKING_LINES } from "../features/chat/thinkingLines";
import { useApp } from "../stores/app";
import { useChat } from "../stores/chat";
import { useProject } from "../stores/project";
import { useSettings } from "../stores/settings";
import { TitleBar } from "./TitleBar";

const sel = { providerId: "anthropic", modelId: "m", effort: null };
const snap = {
  projectId: "p",
  name: "Crypt",
  plan: null,
  head: 0,
  versions: [],
  undone: [],
  approvedVersion: null,
  brief: { mapType: { value: "Crypt", source: "user" } },
  builds: [],
  conversation: {
    id: "c",
    selection: sel,
    items: [],
    meta: {},
    totals: { usage: {}, cost: null, turns: 0 },
  },
  ui: { tab: "map" },
} as unknown as ProjectSnapshot;

beforeEach(() => {
  setBridge({
    invoke: () => Promise.resolve({ ok: true, value: { turnId: "t1" } }),
    on: () => () => undefined,
    send: () => undefined,
  } as unknown as SlabyrinthApi);
  useProject.setState({ snap });
  useApp.setState({ route: "workspace" });
  useChat.getState().hydrate([], {}, sel, null);
});
afterEach(() => {
  useChat.getState().hydrate([], {}, sel, null);
  useProject.setState({ snap: null });
  useSettings.setState({ settings: null });
});

const show = (): void => {
  render(
    <>
      <TitleBar />
      <ChatPane />
      <Stage />
    </>,
  );
};
const text = (selector: string): string => document.querySelector(selector)?.textContent ?? "";
const play = (...events: ChatEvent[]): void => {
  act(() => {
    for (const e of events) useChat.getState().dispatch(e);
  });
};
/** The word in the stepper and the status bar, and the line on the two cards. */
const said = () => ({
  stepper: text(".step__live"),
  bar: text(".statusbar__live"),
  chat: text(".working__step"),
  stage: text(".empty__now"),
});

describe("before the first map", () => {
  it("with nothing going on, offers to draw", () => {
    show();
    expect(screen.getByRole("heading", { name: "No map yet" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Draw the first plan" })).toHaveLength(2);
  });

  it("shows the run everywhere from the first moment, never an empty state with a dead button", async () => {
    show();
    fireEvent.click(screen.getAllByRole("button", { name: "Draw the first plan" })[0] as HTMLElement);
    // the message is on its way: no answer from main, no turn yet
    expect(useChat.getState().live).toBeNull();
    expect(screen.queryByRole("heading", { name: "No map yet" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Draw the first plan" })).toBeNull();
    // the keyboard is not left on a button that is gone
    expect(screen.getByRole("textbox", { name: "Message Slabyrinth" })).toHaveFocus();
    const line = "Waiting for Claude";
    // (the stepper has no room for who is waited for, and "waiting" alone would read as waiting for the GM)
    expect(said()).toEqual({ stepper: "· working", bar: `${line}…`, chat: line, stage: line });
    await act(async () => {
      await Promise.resolve();
    });

    play(
      { type: "turn_started", turnId: "t1", selection: sel },
      { type: "step_started", turnId: "t1", step: 0, servedBy: sel },
      { type: "thinking", turnId: "t1", step: 0, title: "Deciding how the levels connect" },
    );
    const thinking = "Deciding how the levels connect";
    expect(said()).toEqual({ stepper: "· thinking", bar: "Thinking…", chat: thinking, stage: thinking });
    // over it a playful line, the same one on both cards
    const playful = [...document.querySelectorAll(".playful__in")].map((e) => e.textContent);
    expect(playful).toHaveLength(2);
    expect(playful[0]).toBe(playful[1]);
    expect(THINKING_LINES).toContain(playful[0]);

    play(
      { type: "tool_call_started", turnId: "t1", step: 0, callId: "c1", name: "create_plan" },
      { type: "progress", turnId: "t1", step: "laying_out_level", label: "Laying out Level 1 · Crypt" },
    );
    const level = "Laying out Level 1 · Crypt";
    expect(said()).toEqual({ stepper: "· drawing", bar: "Drawing…", chat: level, stage: level });
    expect(screen.getByRole("heading", { name: "Drawing the first plan" })).toBeInTheDocument();

    // Stop on the stage's own card says so in all of them
    const card = document.querySelector<HTMLElement>(".empty__card");
    fireEvent.click(within(card as HTMLElement).getByRole("button", { name: "Stop" }));
    const stopping = "Stopping…";
    expect(said()).toEqual({ stepper: "· stopping", bar: stopping, chat: stopping, stage: stopping });
    for (const b of screen.getAllByRole("button", { name: /^Stop/ })) expect(b).toBeDisabled();
  });

  it("tells a screen reader that a run began, and leaves its changing words out of every live region", () => {
    show();
    const regions = () => screen.getAllByRole("status").map((r) => r.textContent);
    play({ type: "turn_started", turnId: "t1", selection: sel });
    expect(regions()).toContain("Slabyrinth is working.");
    play({ type: "thinking", turnId: "t1", step: 0, title: "Counting the doors" });
    expect(regions()).toContain("Claude is thinking.");
    expect(regions().join(" ")).not.toMatch(/Counting|Thinking/);
    for (const line of THINKING_LINES) expect(regions().join(" ")).not.toContain(line);
  });
});

describe("Claude's reasoning, for a GM who asked to read it", () => {
  const reasoned: ChatEvent = {
    type: "item_appended",
    turnId: "t1",
    item: {
      type: "assistant",
      id: "a1",
      turnId: "t1",
      parts: [
        { type: "reasoning", text: "First the stair, then the crypt." },
        { type: "text", text: "Done." },
      ],
      stopReason: "end_turn",
      servedBy: sel,
      createdAt: "2026-12-21T10:00:00Z",
    },
  };
  const showChat = (showReasoning: boolean): void => {
    useSettings.setState({ settings: { showReasoning } as never });
    render(<ChatPane />);
  };

  it("streams beside the working card (5.5), and stays with the reply it led to", () => {
    showChat(true);
    play(
      { type: "turn_started", turnId: "t1", selection: sel },
      { type: "reasoning_delta", turnId: "t1", step: 0, text: "First the stair" },
    );
    expect(screen.getByText("First the stair")).toBeInTheDocument();
    play(reasoned);
    expect(screen.getByText("First the stair, then the crypt.")).toBeInTheDocument();
  });

  it("a summary that comes whole at the end of the thought (5.6) can still be read after the reply", () => {
    showChat(true);
    play(
      { type: "turn_started", turnId: "t1", selection: sel },
      { type: "thinking", turnId: "t1", step: 0 },
      { type: "reasoning_delta", turnId: "t1", step: 0, text: "First the stair, then the crypt." },
      reasoned,
    );
    expect(screen.getAllByText("Claude's reasoning")).toHaveLength(1);
  });

  it("is not shown to a GM who did not", () => {
    showChat(false);
    play({ type: "turn_started", turnId: "t1", selection: sel }, reasoned);
    expect(screen.queryByText("Claude's reasoning")).toBeNull();
  });
});
