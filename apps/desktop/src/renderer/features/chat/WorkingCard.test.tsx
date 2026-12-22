/**
 * What the app says while a run goes on. Events are played through the real store, so each case is what a GM would see
 * after them: the card's line and the one word of the small places (stepper, map badge, status bar).
 */
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ChatEvent, SlabyrinthApi } from "../../../shared/ipc";
import { retryNotice } from "../../../shared/retryNotice";
import { setBridge } from "../../bridge/client";
import { useChat } from "../../stores/chat";
import { useProject } from "../../stores/project";
import { RunAnnouncer, WorkingCard } from "./WorkingCard";
import { LOST_MS, PLAYFUL_MS, QUIET_MS, headline, runAnnouncement, runView } from "./activity";
import { THINKING_LINES } from "./thinkingLines";

const sel = { providerId: "anthropic", modelId: "m", effort: null };
const T0 = 1_000_000;

type Body<E = ChatEvent> = E extends ChatEvent ? Omit<E, "turnId"> : never;
function play(...events: Body[]): void {
  for (const e of events) useChat.getState().dispatch({ ...e, turnId: "t1" });
}
const started: Body = { type: "turn_started", selection: sel };
const step = (n = 0): Body => ({ type: "step_started", step: n, servedBy: sel });
const thinking = (title?: string): Body => ({ type: "thinking", step: 0, ...(title ? { title } : {}) });
const call = (name: string, callId = name): Body => ({ type: "tool_call_started", step: 0, callId, name });
const done = (name: string, newVersion?: number): Body => ({
  type: "tool_call_finished",
  callId: name,
  name,
  ok: true,
  summary: "",
  ...(newVersion !== undefined ? { newVersion } : {}),
});
const usage: Body = {
  type: "usage",
  usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
  cost: null,
  totals: {
    usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
    cost: null,
  },
};
const ended = (stopReason: "end_turn" | "cancelled"): Body => ({
  type: "turn_finished",
  stopReason,
  canRetry: true,
  canContinue: false,
});

let head = 3;
function setHead(n: number): void {
  head = n;
  useProject.setState({ snap: { head: n } as never });
}
const view = () => runView(useChat.getState(), head, Date.now());

let invoke: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  invoke = vi.fn(() => Promise.resolve({ ok: true, value: { turnId: "t1" } }));
  setBridge({ invoke, on: () => () => undefined, send: () => undefined } as unknown as SlabyrinthApi);
  useChat.getState().hydrate([], {}, sel, null);
  setHead(3);
});
afterEach(() => {
  useChat.getState().hydrate([], {}, sel, null);
  useProject.setState({ snap: null });
  vi.useRealTimers();
});

describe("what the run is doing, from its newest event", () => {
  it.each<[string, Body[], string, string]>([
    ["sent, nothing back yet", [started, step()], "Waiting for Claude", "Waiting for Claude"],
    ["a thought without a title", [started, step(), thinking()], "Thinking", "Thinking"],
    [
      "a thought with titles: the latest",
      [started, thinking(), thinking("Counting the doors"), thinking("Placing the stair")],
      "Thinking",
      "Placing the stair",
    ],
    [
      "a sign of life keeps the title",
      [started, thinking("Counting the doors"), thinking()],
      "Thinking",
      "Counting the doors",
    ],
    [
      "a new thought does not carry an old title",
      [started, thinking("Counting the doors"), call("view_plan"), done("view_plan"), step(1), thinking()],
      "Thinking",
      "Thinking",
    ],
    [
      "a summary that streams is thinking too",
      [started, step(), { type: "reasoning_delta", step: 0, text: "First the stair" }],
      "Thinking",
      "Thinking",
    ],
    ["writing a plan change", [started, call("edit_plan")], "Revising", "Writing the changes to the plan"],
    [
      "the plan, level by level",
      [started, call("edit_plan"), { type: "progress", step: "furnishing", label: "Furnishing" }],
      "Revising",
      "Furnishing",
    ],
    [
      "the app checking it",
      [started, call("edit_plan"), usage, { type: "progress", step: "checking", label: "Checking the plan" }],
      "Checking",
      "Checking the plan",
    ],
    [
      "a rejected change: Claude's turn again, not still checking",
      [
        started,
        call("edit_plan"),
        { type: "progress", step: "checking", label: "Checking the plan" },
        done("edit_plan"),
      ],
      "Waiting for Claude",
      "Waiting for Claude",
    ],
    [
      "a thought after a plan change",
      [
        started,
        call("edit_plan"),
        { type: "progress", step: "checking", label: "Checking the plan" },
        done("edit_plan", 4),
        step(1),
        thinking(),
      ],
      "Thinking",
      "Thinking",
    ],
    ["looking at the map", [started, call("view_map_image")], "Looking", "Looking at the map"],
    [
      "two calls: the one that runs",
      [started, call("view_map_image"), call("compile_preview"), usage, done("view_map_image")],
      "Checking",
      "Checking how it will build",
    ],
    [
      "writing the reply",
      [started, thinking("Summing up"), { type: "text_delta", step: 0, text: "Done." }],
      "Replying",
      "Claude is writing a reply",
    ],
    ["a call this app has no words for", [started, call("something_new")], "Working", "Working"],
  ])("%s", (_name, events, word, line) => {
    play(...events);
    expect(view()).toMatchObject({ word, line });
  });

  it("a first plan is drawn, not revised", () => {
    setHead(0);
    play(started, call("create_plan"));
    expect(view()).toMatchObject({ title: "Drawing the first plan", word: "Drawing" });
  });

  it("waiting to retry counts down, then asks again; the failed attempt's call is not still being written", () => {
    play(started, step(), call("edit_plan"), usage, {
      type: "notice",
      kind: "retrying",
      text: retryNotice({ why: "Connection lost", seconds: 4 }),
    });
    expect(view()).toMatchObject({ word: "Retrying", line: "Connection lost. Trying again in 4\u00a0s" });
    vi.advanceTimersByTime(1500);
    expect(view()?.line).toBe("Connection lost. Trying again in 3\u00a0s");
    vi.advanceTimersByTime(3000);
    expect(view()?.line).toBe("Connection lost. Trying again now");
    // the countdown is on the card alone: no line under it that goes on saying "in 4s"
    expect(useChat.getState().live?.notices).toEqual([]);
    play(step(), usage);
    expect(view()?.line).toBe("Waiting for Claude");
  });

  it("titles stay plain text: markup is shown as written, a long one is cut by the card, any language", () => {
    render(<WorkingCard />);
    for (const title of [
      "<b>Bold</b> **and** [a](https://x.y)",
      "階段の位置を確認しています",
      "x".repeat(400),
    ]) {
      act(() => {
        play(started, thinking(title));
      });
      const line = document.querySelector(".working__step");
      expect(line?.textContent).toBe(title);
      expect(line?.children).toHaveLength(0);
    }
  });
});

describe("the playful line while Claude thinks", () => {
  const playful = (): string | null => {
    const v = view();
    return v !== null && v.turn !== null ? v.title : null;
  };

  it("changes every few seconds, goes through all of them before one comes back, and is another order next time", () => {
    const round = (): string[] => {
      const lines: string[] = [];
      for (let i = 0; i < THINKING_LINES.length; i++) {
        play(thinking());
        const line = playful() ?? "";
        vi.advanceTimersByTime(PLAYFUL_MS - 1);
        expect(playful()).toBe(line);
        vi.advanceTimersByTime(1);
        expect(playful()).not.toBe(line);
        lines.push(line);
      }
      return lines;
    };
    play(started, step(), thinking());
    const first = round();
    expect(new Set(first)).toEqual(new Set(THINKING_LINES));
    play(ended("end_turn"));
    vi.advanceTimersByTime(1234);
    play(started, step(), thinking());
    const second = round();
    expect(new Set(second)).toEqual(new Set(THINKING_LINES));
    expect(second).not.toEqual(first);
  });

  it("is not restarted by titles, signs of life, or another call in between", () => {
    play(started, step(), thinking());
    vi.advanceTimersByTime(PLAYFUL_MS + 100);
    const line = playful();
    play(thinking("Counting the doors"), thinking(), call("view_plan"));
    expect(playful()).toBeNull();
    play(done("view_plan"), step(1), thinking());
    expect(playful()).toBe(line);
  });

  it("is for thinking alone: every other state, a long silence and Stop have the plain line", () => {
    const plain = "Working on plan v3";
    play(started, step());
    expect(view()).toMatchObject({ title: plain, turn: null });
    play(thinking());
    expect(THINKING_LINES).toContain(view()?.title);
    vi.advanceTimersByTime(QUIET_MS);
    expect(view()).toMatchObject({ title: plain, turn: null, line: "Thinking" });
    play(thinking());
    expect(THINKING_LINES).toContain(view()?.title);
    for (const e of [call("view_map_image"), { type: "text_delta", step: 0, text: "Done." } as const]) {
      play(e);
      expect(view()).toMatchObject({ title: plain, turn: null });
    }
    play(thinking(), call("edit_plan"));
    expect(view()?.title).toBe("Revising plan v3 → v4");
    play(thinking());
    void useChat.getState().stop();
    expect(view()?.turn).toBeNull();
  });

  it("is for the eye: a screen reader finds what it stands for, and the old line leaves as the new one comes", () => {
    render(<WorkingCard />);
    act(() => {
      play(started, step(), thinking("Counting the doors"));
    });
    const shown = (): string[] => [...document.querySelectorAll(".playful > *")].map((e) => e.textContent);
    const before = shown();
    expect(before).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(PLAYFUL_MS);
    });
    expect(shown()).toHaveLength(2);
    expect(shown()[0]).toBe(before[0]);
    expect(document.querySelector(".playful")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("Claude is thinking")).toHaveClass("sr-only");
    expect(screen.getByText("Counting the doors")).toBeInTheDocument();
  });
});

describe("the run from send to end", () => {
  it("shows from the moment the message is sent, on one clock", async () => {
    render(<WorkingCard />);
    useChat.getState().setDraft("Add a cellar");
    let sent: Promise<boolean> | undefined;
    act(() => {
      sent = useChat.getState().send();
    });
    expect(screen.getByText("Waiting for Claude")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText("3 s")).toBeInTheDocument();
    await act(async () => {
      await sent;
      play(started, step());
    });
    expect(screen.getByText("3 s")).toBeInTheDocument();
    expect(screen.getByText("Working on plan v3")).toBeInTheDocument();
  });

  it("a send that fails leaves no run behind", async () => {
    invoke.mockResolvedValue({ ok: false, error: { code: "busy", message: "busy" } });
    useChat.getState().setDraft("Add a cellar");
    await useChat.getState().send();
    expect(view()).toBeNull();
    expect(useChat.getState()).toMatchObject({ sentAt: null, stopping: false });
  });

  it("Stop answers at once and stays said until the turn has ended", () => {
    render(<WorkingCard />);
    act(() => {
      play(started, thinking("Counting the doors"));
    });
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(screen.getByText("Stopping…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeDisabled();
    expect(invoke).toHaveBeenCalledWith("chat:cancel", { turnId: "t1" });
    act(() => {
      play(thinking("Placing the stair"));
    });
    expect(view()).toMatchObject({ word: "Stopping", line: "Stopping…" });
    act(() => {
      play(ended("cancelled"));
    });
    expect(useChat.getState().stopping).toBe(false);
    expect(document.querySelector(".working")).toBeNull();
  });

  it("Stop before the turn has begun is passed on when it does", async () => {
    useChat.getState().setDraft("Add a cellar");
    const sent = useChat.getState().send();
    void useChat.getState().stop();
    expect(view()?.line).toBe("Stopping…");
    await sent;
    expect(invoke).not.toHaveBeenCalledWith("chat:cancel", expect.anything());
    play(started);
    expect(invoke).toHaveBeenCalledWith("chat:cancel", { turnId: "t1" });
    expect(view()?.line).toBe("Stopping…");
  });
});

describe("a long silence", () => {
  const quiet = (): string | null => view()?.quiet ?? null;

  it("is said calmly while Claude thinks, and goes with the next event of any kind", () => {
    render(<WorkingCard />);
    act(() => {
      play(started, step(), thinking("Counting the doors"));
    });
    act(() => {
      vi.advanceTimersByTime(QUIET_MS - 1000);
    });
    expect(screen.queryByText(/Quiet for/)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(
      screen.getByText("Quiet for 50 s. Long thoughts can do that; you can keep waiting or stop."),
    ).toBeInTheDocument();
    // the line above it still says what is true
    expect(screen.getByText("Counting the doors")).toBeInTheDocument();
    act(() => {
      play(thinking());
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText(/Quiet for/)).toBeNull();
  });

  it("counts in minutes when it is long, and says why it can happen before the first word", () => {
    play(started, step());
    vi.advanceTimersByTime(65_000);
    expect(quiet()).toBe("Quiet for over a minute. Claude may be busy; you can keep waiting or stop.");
    vi.advanceTimersByTime(80_000);
    expect(quiet()).toMatch(/^Quiet for over 2 minutes\./);
  });

  it("is no thought any more after ten minutes, or a night's sleep: it says what to do", () => {
    const lost = (how: string): string =>
      `Nothing from Claude for ${how}. The connection was probably lost: stop, then send your message again.`;
    play(started, thinking("Counting the doors"));
    vi.advanceTimersByTime(LOST_MS - 1000);
    expect(quiet()).toBe(
      "Quiet for over 9 minutes. Long thoughts can do that; you can keep waiting or stop.",
    );
    vi.advanceTimersByTime(1000);
    expect(quiet()).toBe(lost("over 10 minutes"));
    vi.advanceTimersByTime(50 * 60_000);
    expect(quiet()).toBe(lost("over an hour"));
    vi.advanceTimersByTime(7 * 60 * 60_000);
    expect(quiet()).toBe(lost("over 8 hours"));
    // it was only slow: the line goes as any other
    play(thinking());
    expect(quiet()).toBeNull();
  });

  it("is never blamed on Claude while the app works, waits to retry or stops", () => {
    play(started, call("compile_preview"), usage);
    vi.advanceTimersByTime(90_000);
    expect(quiet()).toBeNull();
    play({
      type: "notice",
      kind: "retrying",
      text: retryNotice({ why: "Anthropic is busy", seconds: 90 }),
    });
    vi.advanceTimersByTime(80_000);
    expect(quiet()).toBeNull();
    play(thinking());
    vi.advanceTimersByTime(90_000);
    expect(quiet()).not.toBeNull();
    void useChat.getState().stop();
    expect(quiet()).toBeNull();
  });
});

describe("re-rendering", () => {
  it("signs of life and streamed words leave the card alone", () => {
    let renders = 0;
    render(
      <Profiler id="card" onRender={() => renders++}>
        <WorkingCard />
      </Profiler>,
    );
    act(() => {
      play(started, step(), thinking("Counting the doors"));
    });
    const before = renders;
    const live = useChat.getState().live;
    for (let i = 0; i < 200; i++)
      act(() => {
        play(thinking());
      });
    expect(renders).toBe(before);
    // what the thread draws from is the same object too
    expect(useChat.getState().live).toBe(live);
    act(() => {
      play({ type: "text_delta", step: 0, text: "Done" });
    });
    const reply = renders;
    for (let i = 0; i < 200; i++)
      act(() => {
        play({ type: "text_delta", step: 0, text: " word" });
      });
    expect(renders).toBe(reply);
  });
});

describe("headline and announcer", () => {
  it("names the versions a run moves between", () => {
    expect(headline("working", 3, 3)).toBe("Working on plan v3");
    expect(headline("working", 0, 0)).toBe("Working on your request");
    expect(headline("writing", 3, 3)).toBe("Revising plan v3 → v4");
    // the new version has already landed: head moved to 4
    expect(headline("writing", 3, 4)).toBe("Revising plan v3 → v4");
    expect(headline("writing", 0, 0)).toBe("Drawing the first plan");
    // (in main's own order: src/conformance/run.conformance.test.tsx)
    expect(headline("writing", 0, 1)).toBe("Drawing the first plan");
  });

  it("words the start and how the run ended", () => {
    expect(runAnnouncement("writing", null, 3, true)).toBe("Slabyrinth is working on plan v3.");
    const ended = (status: "stopped" | "failed" | "finished") => ({ status, startHead: 3 });
    expect(runAnnouncement("idle", ended("stopped"), 3, true)).toBe("Stopped.");
    expect(runAnnouncement("idle", ended("failed"), 3, true)).toBe(
      "The revision failed. Nothing was changed.",
    );
    // (it had made a version before it failed)
    expect(runAnnouncement("idle", ended("failed"), 4, true)).toBe(
      "The revision failed. The map is at plan v4.",
    );
    expect(runAnnouncement("idle", ended("finished"), 4, true)).toMatch(/plan v4/);
    expect(runAnnouncement("idle", null, 4, false)).toBe("");
  });

  it("speaks at the start, at the first thought and at the end: never a title, never a playful line", () => {
    render(
      <>
        <RunAnnouncer />
        <WorkingCard />
      </>,
    );
    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toHaveTextContent("");
    const spoken: string[] = [];
    const heard = new MutationObserver(() => spoken.push(region.textContent));
    heard.observe(region, { childList: true, characterData: true, subtree: true });
    act(() => {
      play(started);
    });
    expect(region).toHaveTextContent("Slabyrinth is working on plan v3.");
    act(() => {
      play(thinking("Counting the doors"));
    });
    expect(region).toHaveTextContent("Claude is thinking.");
    heard.takeRecords();
    act(() => {
      vi.advanceTimersByTime(3 * PLAYFUL_MS);
      play(thinking("Placing the stair"), call("view_plan"), done("view_plan"));
    });
    act(() => {
      play(step(1), thinking());
    });
    expect(heard.takeRecords()).toEqual([]);
    heard.disconnect();
    act(() => {
      play(ended("cancelled"));
    });
    expect(region).toHaveTextContent("Stopped.");
  });
});
