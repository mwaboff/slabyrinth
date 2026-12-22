/** Switching the model in the composer's popover: everything the switch means for the conversation is said. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SlabyrinthApi } from "../../../shared/ipc";
import type { ChatItem } from "../../../main/agent/provider/types";
import { FAKE_MODELS } from "../../bridge/fake/models";
import { setBridge } from "../../bridge/client";
import { useChat } from "../../stores/chat";
import { useProject } from "../../stores/project";
import { useSettings } from "../../stores/settings";
import { Composer } from "./Composer";

const from = { providerId: "anthropic", modelId: "claude-sonnet-5-6", effort: "medium" as const };
const TWO = [
  "The next message re-reads the conversation without the cache.",
  "The new model sees the conversation, but not the reasoning behind earlier replies.",
];
const reply: ChatItem = {
  type: "assistant",
  id: "a1",
  turnId: "t0",
  parts: [{ type: "text", text: "First take." }],
  stopReason: "end_turn",
  servedBy: from,
  createdAt: "2026-12-21T10:00:00Z",
};
let messages: string[];

beforeEach(() => {
  messages = TWO;
  setBridge({
    invoke: (channel: string, req: { selection?: unknown }) =>
      Promise.resolve({
        ok: true,
        value:
          channel === "chat:previewSwitch"
            ? { cacheReset: true, reasoningDropped: true, estimatedExtraCost: null, messages }
            : { selection: req.selection },
      }),
    on: () => () => undefined,
    send: () => undefined,
  } as unknown as SlabyrinthApi);
  useProject.setState({ snap: { projectId: "map-a" } as never });
  useSettings.setState({ models: FAKE_MODELS });
  useChat.getState().hydrate([reply], {}, from, null);
});
afterEach(() => {
  useChat.getState().hydrate([], {}, from, null);
  useProject.setState({ snap: null });
  useSettings.setState({ models: [] });
});

async function pick(name: RegExp): Promise<void> {
  await userEvent.click(screen.getByRole("radio", { name }));
}

describe("the notice after a model switch", () => {
  it("shows every message, and none of them after a switch that has none", async () => {
    render(<Composer />);
    await userEvent.click(screen.getByRole("button", { name: /Sonnet/ }));
    await userEvent.click(screen.getByRole("button", { name: /Show other models/ }));
    await pick(/Opus 5\.5/);
    for (const m of TWO) expect(await screen.findByText(m)).toBeInTheDocument();
    messages = [];
    await pick(/Haiku/);
    for (const m of TWO) expect(screen.queryByText(m)).toBeNull();
  });

  it("says nothing before the first reply: there is nothing to lose yet", async () => {
    useChat.getState().hydrate([], {}, from, null);
    render(<Composer />);
    await userEvent.click(screen.getByRole("button", { name: /Sonnet/ }));
    await pick(/Haiku/);
    expect(screen.getByRole("radio", { name: /Haiku/ })).toHaveAttribute("aria-checked", "true");
    for (const m of TWO) expect(screen.queryByText(m)).toBeNull();
  });
});
