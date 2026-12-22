import { beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ProjectSnapshot } from "../../shared/ipc";
import type { AppSettings } from "../../shared/project";
import type { Cost, Usage } from "../../main/agent/provider/types";
import { useApp } from "../stores/app";
import { useProject } from "../stores/project";
import { useSettings } from "../stores/settings";
import { CostMeter } from "./TitleBar";

const usd = (amount: number): Cost => ({ currency: "USD", amount, estimated: true });
const used = (inputTokens: number, outputTokens: number): Usage => ({
  inputTokens,
  outputTokens,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});

/** The open map with one reply that used `usage` and cost `cost` (null: no known price). */
function show(
  cost: Cost | null,
  usage: Usage,
  allTime: Cost | null,
  route: "workspace" | "home" = "workspace",
) {
  useApp.setState({ route });
  useProject.setState({
    snap: {
      conversation: {
        selection: { providerId: "anthropic", modelId: "claude-new-9", effort: null },
        items: [{ type: "assistant", id: "a1", createdAt: new Date().toISOString() }],
        meta: {
          a1: {
            servedBy: { providerId: "anthropic", modelId: "claude-new-9" },
            effortUsed: null,
            usage,
            cost,
          },
        },
        totals: { usage, cost, turns: 1 },
      },
    } as unknown as ProjectSnapshot,
  });
  useSettings.setState({
    settings: {
      spending: { perActionWarnUsd: 1, perProjectWarnUsd: 0.5, allTime: { usage, cost: allTime } },
    } as AppSettings,
  });
  render(<CostMeter />);
}

const open = async (): Promise<HTMLElement> => {
  await userEvent.click(screen.getByRole("button"));
  return screen.getByRole("dialog", { name: "Spending" });
};

beforeEach(() => {
  useSettings.setState({ providers: [], models: [] });
});

describe("the title bar's spending", () => {
  it("shows the all-time total as it is kept: the open map is already in it", async () => {
    // main adds every reply to both totals (wiring/engine.ts addSpend)
    show(usd(0.4), used(20_000, 2000), usd(4.12));
    const pop = await open();
    expect(pop).toHaveTextContent("This map$0.40");
    expect(pop).toHaveTextContent("All time$4.12");
  });

  it("is the money alone, with no count of tokens", () => {
    show(usd(0.4), used(20_000, 2000), usd(4.12));
    expect(screen.getByRole("button").textContent).toBe("$0.40");
  });

  it("says so when a model's price is unknown, never $0, with the tokens in the popover", async () => {
    show(null, used(20_000, 2000), null);
    expect(screen.getByRole("button").textContent).toBe("Cost not counted");
    const pop = await open();
    expect(pop).not.toHaveTextContent("$0.00");
    // this map, all time, and the reply
    expect(within(pop).getAllByText("22k tokens · cost not counted")).toHaveLength(3);
  });

  it("says the same on the home screen", () => {
    show(null, used(20_000, 2000), null, "home");
    expect(screen.getByText("Cost not counted")).toBeInTheDocument();
  });

  it("says nothing on a new install, at home and in a new map", () => {
    show(null, used(0, 0), null, "home");
    expect(document.body.textContent).toBe("");
    cleanup();
    show(usd(0), used(0, 0), usd(0), "home");
    expect(document.body.textContent).toBe("");
    cleanup();
    show(null, used(0, 0), null);
    const snap = useProject.getState().snap;
    act(() => {
      useProject.setState({
        snap: {
          ...snap,
          conversation: { ...snap?.conversation, items: [], meta: {} },
        } as unknown as ProjectSnapshot,
      });
    });
    expect(document.body.textContent).toBe("");
  });

  it("never shows $0.00 for a reply with no known price, even one saved without its tokens", async () => {
    // a reply stopped before this version kept no tokens
    show(null, used(20_000, 2000), null);
    const snap = useProject.getState().snap;
    const reply = snap?.conversation.meta.a1;
    if (!snap || !reply) throw new Error("no reply");
    const meta = { a1: { ...reply, usage: used(0, 0) } };
    act(() => {
      useProject.setState({ snap: { ...snap, conversation: { ...snap.conversation, meta } } });
    });
    const row = within(await open()).getByRole("listitem");
    expect(row).toHaveTextContent("cost not counted");
    expect(row).not.toHaveTextContent("$0.00");
  });

  it("says nothing on a map whose first reply was stopped before it used anything", () => {
    show(null, used(0, 0), null);
    expect(document.body.textContent).toBe("");
  });

  it("lists one line per reply, with the turn's cost once", async () => {
    const step = (id: string, cost: number) => ({
      item: { type: "assistant", id, turnId: "t1", createdAt: new Date().toISOString() },
      meta: {
        servedBy: { providerId: "anthropic", modelId: "claude-sonnet-5-5" },
        effortUsed: null,
        usage: used(10_000, 1000),
        // main records the turn's cost so far on each step's reply item
        cost: usd(cost),
      },
    });
    const steps = [step("a1", 0.1), step("a2", 0.3)];
    show(usd(0.3), used(20_000, 2000), usd(4.12));
    const snap = useProject.getState().snap;
    if (!snap) throw new Error("no snapshot");
    useProject.setState({
      snap: {
        ...snap,
        conversation: {
          ...snap.conversation,
          items: steps.map((s) => s.item),
          meta: Object.fromEntries(steps.map((s) => [s.item.id, s.meta])),
        },
      } as unknown as ProjectSnapshot,
    });
    const pop = await open();
    expect(within(pop).getAllByRole("listitem")).toHaveLength(1);
    expect(within(pop).getByRole("listitem")).toHaveTextContent(/\$0\.30$/);
  });

  it("warns past the map's amount, naming an amount under a dollar as it is", () => {
    show(usd(0.6), used(20_000, 2000), usd(4.12));
    expect(screen.getByRole("button")).toHaveTextContent("$0.60 · over $0.50");
  });
});
