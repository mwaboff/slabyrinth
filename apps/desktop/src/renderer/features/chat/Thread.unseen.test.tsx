/**
 * The end of a turn that changed what Claude builds from pieces after its last look at it (ChatEvent
 * turn_finished.unseen): one plain line naming them (signed, 02-contract-text §6), and nothing when every change was
 * looked at.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import type { SlabyrinthApi } from "../../../shared/ipc";
import { setBridge } from "../../bridge/client";
import { useChat } from "../../stores/chat";
import { Thread, namesWord } from "./Thread";

const sel = { providerId: "anthropic", modelId: "m", effort: null };

beforeEach(() => {
  setBridge({
    invoke: () => Promise.resolve({ ok: true, value: undefined }),
    on: () => () => undefined,
    send: () => undefined,
  } as unknown as SlabyrinthApi);
  useChat.getState().hydrate([], {}, sel, null);
});
afterEach(() => {
  useChat.getState().hydrate([], {}, sel, null);
});

function finish(unseen?: string[]): void {
  act(() => {
    useChat.getState().dispatch({ type: "turn_started", turnId: "t1", selection: sel });
    useChat.getState().dispatch({
      type: "turn_finished",
      turnId: "t1",
      stopReason: "end_turn",
      canContinue: false,
      canRetry: true,
      ...(unseen ? { unseen } : {}),
    });
  });
}

describe("the unseen-change line at the end of a turn", () => {
  it("names what Claude did not look at after its last change", () => {
    render(<Thread />);
    finish(["Hay cart", "Well"]);
    expect(
      screen.getByText("Claude did not look at the last change to Hay cart and Well."),
    ).toBeInTheDocument();
  });

  it("says nothing when every change was looked at", () => {
    render(<Thread />);
    finish();
    expect(screen.queryByText(/did not look at the last change/)).toBeNull();
  });

  it("joins names as a sentence does", () => {
    expect(namesWord(["a"])).toBe("a");
    expect(namesWord(["a", "b"])).toBe("a and b");
    expect(namesWord(["a", "b", "c"])).toBe("a, b and c");
  });
});
