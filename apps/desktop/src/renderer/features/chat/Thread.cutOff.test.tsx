/**
 * A reply cut off at its longest (stop reason max_tokens): the chat says so after the run, with the Continue button
 * the run's own notice names ("Press Continue for the rest.").
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SlabyrinthApi } from "../../../shared/ipc";
import { setBridge } from "../../bridge/client";
import { useChat } from "../../stores/chat";
import { Thread } from "./Thread";

const sel = { providerId: "anthropic", modelId: "m", effort: null };
let asked: Array<[string, unknown]>;

beforeEach(() => {
  asked = [];
  setBridge({
    invoke: (channel: string, req: unknown) => {
      asked.push([channel, req]);
      return Promise.resolve({ ok: true, value: undefined });
    },
    on: () => () => undefined,
    send: () => undefined,
  } as unknown as SlabyrinthApi);
  useChat.getState().hydrate([], {}, sel, null);
});
afterEach(() => {
  useChat.getState().hydrate([], {}, sel, null);
});

function finish(stopReason: "max_tokens" | "end_turn", canContinue: boolean): void {
  act(() => {
    useChat.getState().dispatch({ type: "turn_started", turnId: "t1", selection: sel });
    useChat.getState().dispatch({
      type: "turn_finished",
      turnId: "t1",
      stopReason,
      canContinue,
      canRetry: true,
    });
  });
}

describe("a reply that was cut off", () => {
  it("offers Continue, which asks main for the rest", async () => {
    render(<Thread />);
    finish("max_tokens", true);
    expect(screen.getByRole("status", { name: "Claude's reply was cut off" })).toHaveTextContent(
      "Claude's reply got too long and was cut off.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(asked).toContainEqual(["chat:continue", undefined]);
    // on its way: not asked twice
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });

  it("offers nothing after a whole reply, or one that can't go on", () => {
    render(<Thread />);
    finish("end_turn", false);
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    finish("max_tokens", false);
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });
});
