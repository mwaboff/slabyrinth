/**
 * The per-request spending warning: from what main counted after each step (the "usage" events), once per request,
 * while the request runs, and never stopping it.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import type { ChatEvent, SlabyrinthApi } from "../../../shared/ipc";
import type { AppSettings } from "../../../shared/project";
import { setBridge } from "../../bridge/client";
import { useApp } from "../../stores/app";
import { useChat } from "../../stores/chat";
import { useSettings } from "../../stores/settings";
import { Thread } from "./Thread";

const sel = { providerId: "anthropic", modelId: "claude-sonnet-5-5", effort: null };
const usage = { inputTokens: 1000, outputTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0 };
const usd = (amount: number) => ({ currency: "USD" as const, amount, estimated: true });
let calls: string[];

const emit = (e: ChatEvent): void => {
  act(() => {
    useChat.getState().dispatch(e);
  });
};
const start = (turnId: string): void => {
  emit({ type: "turn_started", turnId, selection: sel });
};
/** A step ended and cost `cost` (null: the model has no known price). */
const step = (turnId: string, cost: number | null): void => {
  const c = cost === null ? null : usd(cost);
  emit({ type: "usage", turnId, usage, cost: c, totals: { usage, cost: c } });
};
const finish = (turnId: string): void => {
  emit({ type: "turn_finished", turnId, stopReason: "end_turn", canContinue: false, canRetry: true });
};
const limit = (perActionWarnUsd: number | null): void => {
  useSettings.setState({
    settings: { spending: { perActionWarnUsd, perProjectWarnUsd: null } } as AppSettings,
  });
};
const toasts = (): string[] => useApp.getState().toasts.map((t) => `${t.lead} ${t.body ?? ""}`);

beforeEach(() => {
  calls = [];
  setBridge({
    invoke: (channel: string) => {
      calls.push(channel);
      return Promise.resolve({ ok: true, value: { turnId: "t2" } });
    },
    on: () => () => undefined,
    send: () => undefined,
  } as unknown as SlabyrinthApi);
  useApp.setState({ toasts: [] });
  useChat.getState().hydrate([], {}, sel, null);
  limit(1);
});

describe("the per-request spending warning", () => {
  it("warns while the request runs, once, when the counted spending passes the amount", () => {
    render(<Thread />);
    start("t1");
    step("t1", 0.6);
    expect(screen.queryByText(/over your/)).toBeNull();
    step("t1", 0.6);
    expect(toasts()).toEqual(["This request has passed your $1.00 warning. $1.20 so far."]);
    expect(screen.getByText(/over your/)).toHaveTextContent(
      "This request has cost $1.20 so far, over your $1.00 warning. Claude is still working; Stop ends it.",
    );
    step("t1", 0.5);
    expect(toasts()).toHaveLength(1);
    expect(screen.getByText(/over your/)).toHaveTextContent("$1.70 so far");
    // the work goes on: nothing was cancelled
    expect(useChat.getState().live).not.toBeNull();
    expect(calls).not.toContain("chat:cancel");
  });

  it("stays said when the last step is the one that passes it, until the next request", async () => {
    render(<Thread />);
    start("t1");
    step("t1", 1.5);
    finish("t1");
    expect(screen.getByText(/over your/)).toHaveTextContent(
      "This request has cost $1.50, over your $1.00 warning.",
    );
    await act(async () => {
      await useChat.getState().send({ text: "next" });
    });
    expect(screen.queryByText(/over your/)).toBeNull();
    start("t2");
    step("t2", 1.1);
    expect(toasts()).toHaveLength(2);
  });

  it("counts what the request cost before Keep going", () => {
    // what continueTurn carries over (chat.ts)
    useChat.setState({ carried: { changes: 4, assemblyChanges: 0, cost: usd(0.8) } });
    start("t2");
    step("t2", 0.3);
    expect(useChat.getState().spendWarning).toEqual({ limit: 1, cost: 1.1 });
  });

  it("says nothing with no amount set, or for a model with no known price", () => {
    start("t1");
    step("t1", null);
    limit(null);
    step("t1", 50);
    expect(useChat.getState().spendWarning).toBeNull();
    expect(toasts()).toEqual([]);
  });

  it("is not carried into another map", () => {
    start("t1");
    step("t1", 2);
    act(() => {
      useChat.getState().hydrate([], {}, sel, null);
    });
    expect(useChat.getState().spendWarning).toBeNull();
    // a late step of the other map's turn
    step("t1", 2);
    expect(useChat.getState().spendWarning).toBeNull();
    expect(toasts()).toHaveLength(1);
  });
});
