/**
 * A new map's chat: the welcome and the four starting points are there (they were only drawn after a first reply, so
 * nobody ever saw them in the chat), a starter fills the message box without sending, and they leave once the GM writes.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SlabyrinthApi } from "../../../shared/ipc";
import type { ChatItem } from "../../../main/agent/provider/types";
import { setBridge } from "../../bridge/client";
import { useChat } from "../../stores/chat";
import { STARTERS } from "./starters";
import { Thread } from "./Thread";

const sel = { providerId: "anthropic", modelId: "m", effort: null };
let sent = 0;

beforeEach(() => {
  sent = 0;
  setBridge({
    invoke: (channel: string) => {
      if (channel === "chat:send") sent += 1;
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

describe("the chat of a new map", () => {
  it("shows the welcome and the starting points", () => {
    render(<Thread />);
    expect(screen.getByText("Let's build a map.")).toBeInTheDocument();
    const starters = within(screen.getByRole("group", { name: "Starting points" })).getAllByRole("button");
    expect(starters).toHaveLength(STARTERS.length);
    expect(starters[0]).toHaveTextContent("Drowned crypt");
  });

  it("a starting point fills the message box and sends nothing", async () => {
    render(<Thread />);
    const tick = useChat.getState().focusTick;
    await userEvent.click(screen.getByRole("button", { name: /Wizard's tower/ }));
    expect(useChat.getState().draft).toBe(STARTERS[1].prompt);
    expect(useChat.getState().focusTick).toBe(tick + 1);
    expect(sent).toBe(0);
  });

  it("the starting points leave once the GM has written, and while the first reply is on its way", () => {
    render(<Thread />);
    act(() => {
      useChat.getState().dispatch({ type: "turn_started", turnId: "t1", selection: sel });
    });
    expect(screen.queryByRole("group", { name: "Starting points" })).toBeNull();
    const user: ChatItem = { type: "user", id: "u1", text: "A crypt", createdAt: "2026-11-29T10:00:00.000Z" };
    act(() => {
      useChat.getState().dispatch({ type: "item_appended", turnId: "t1", item: user });
      useChat.getState().dispatch({
        type: "turn_finished",
        turnId: "t1",
        stopReason: "end_turn",
        canContinue: false,
        canRetry: true,
      });
    });
    expect(screen.queryByRole("group", { name: "Starting points" })).toBeNull();
    expect(screen.queryByText("Let's build a map.")).toBeNull();
  });
});
