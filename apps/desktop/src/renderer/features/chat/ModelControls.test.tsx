import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ModelDescriptor } from "../../../main/agent/provider/types";
import { FAKE_MODELS } from "../../bridge/fake/models";
import { EffortControl, ModelList, capsOf, effortLevels, snapEffort } from "./ModelControls";

const opus = FAKE_MODELS.find((m) => m.modelId === "claude-opus-5-6") as ModelDescriptor;
const limited: ModelDescriptor = {
  ...opus,
  modelId: "claude-limited",
  displayName: "Limited 1",
  effort: { supported: true, levels: ["medium", "high"], default: "high" },
};
const noEffort: ModelDescriptor = {
  ...opus,
  modelId: "local-qwen",
  displayName: "qwen2.5-32b",
  effort: { supported: false },
  costTier: undefined,
  speedTier: undefined,
  guidance: undefined,
  pricing: null,
} as unknown as ModelDescriptor;

describe("ModelList", () => {
  it("shows guidance, Recommended and the speed with screen-reader text, and no price marks", () => {
    render(
      <ModelList
        models={FAKE_MODELS}
        value="claude-sonnet-5-6"
        onPick={() => undefined}
        caps={{ hasSpeed: true }}
      />,
    );
    const row = screen.getByRole("radio", { name: /Sonnet/ });
    expect(row).toHaveAttribute("aria-checked", "true");
    expect(within(row).getByText("Recommended")).toBeInTheDocument();
    expect(screen.getAllByText("Recommended")).toHaveLength(1);
    expect(within(row).getByRole("img", { name: "Speed: medium" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Cost/ })).toBeNull();
    expect(row).not.toHaveTextContent("$");
  });

  it("orders the models cheapest to dearest, the earlier ones under Other models by their full name", async () => {
    const names = () => screen.getAllByRole("radio").map((r) => r.getAttribute("data-model"));
    render(
      <ModelList
        models={FAKE_MODELS}
        value="claude-sonnet-5-6"
        onPick={() => undefined}
        caps={{ hasSpeed: true }}
      />,
    );
    const curated = ["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6", "claude-fable-5-2"];
    expect(names()).toEqual(curated);
    await userEvent.click(screen.getByRole("button", { name: "Show other models (2)" }));
    expect(names()).toEqual([...curated, "claude-opus-5-5", "claude-sonnet-5-5"]);
    expect(screen.getByRole("radio", { name: /Sonnet 5\.5/ })).toBeInTheDocument();
  });

  it("hides the speed when the provider has none (not applicable, never disabled)", () => {
    render(
      <ModelList
        models={FAKE_MODELS}
        value="claude-opus-5-6"
        onPick={() => undefined}
        caps={capsOf({ hasSpeedGuidance: false })}
      />,
    );
    expect(screen.queryByRole("img", { name: /Speed/ })).toBeNull();
  });

  it("collapses models without guidance behind a toggle and shows full name plus model id", async () => {
    const onPick = vi.fn();
    render(
      <ModelList
        models={[opus, noEffort]}
        value="claude-opus-5-6"
        onPick={onPick}
        caps={{ hasSpeed: true }}
      />,
    );
    expect(screen.queryByText("qwen2.5-32b")).toBeNull();
    const toggle = screen.getByRole("button", { name: /Show other models/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(screen.getByText("qwen2.5-32b")).toBeInTheDocument();
    expect(screen.getByText("local-qwen")).toBeInTheDocument();
    expect(screen.queryByText("No guidance yet")).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: /qwen2.5-32b/ }));
    expect(onPick).toHaveBeenLastCalledWith(expect.objectContaining({ modelId: "local-qwen" }));
  });

  it("keeps the selected other model visible while collapsed, with no button when nothing else is hidden", () => {
    render(
      <ModelList
        models={[opus, noEffort]}
        value="local-qwen"
        onPick={() => undefined}
        caps={{ hasSpeed: true }}
      />,
    );
    expect(screen.getByRole("radio", { name: /qwen2.5-32b/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("button", { name: /other models/ })).toBeNull();
  });

  it("Hide other models hides them while one of them is selected, and keeps that one", async () => {
    render(
      <ModelList
        models={FAKE_MODELS}
        value="claude-opus-5-5"
        onPick={() => undefined}
        caps={{ hasSpeed: true }}
      />,
    );
    const others = () =>
      screen
        .getAllByRole("radio")
        .map((r) => r.getAttribute("data-model"))
        .filter((id) => id?.endsWith("5-5") && id !== "claude-haiku-5-5");
    expect(others()).toEqual(["claude-opus-5-5"]);
    await userEvent.click(screen.getByRole("button", { name: "Show other models (1)" }));
    expect(others()).toEqual(["claude-opus-5-5", "claude-sonnet-5-5"]);
    await userEvent.click(screen.getByRole("button", { name: "Hide other models" }));
    expect(others()).toEqual(["claude-opus-5-5"]);
    expect(screen.getByRole("radio", { name: /Opus 5\.5/ })).toHaveAttribute("aria-checked", "true");
  });

  it("picks with the mouse and with arrow keys", async () => {
    const onPick = vi.fn();
    render(
      <ModelList models={FAKE_MODELS} value="claude-opus-5-6" onPick={onPick} caps={{ hasSpeed: true }} />,
    );
    await userEvent.click(screen.getByRole("radio", { name: /Haiku/ }));
    expect(onPick).toHaveBeenLastCalledWith(expect.objectContaining({ modelId: "claude-haiku-5-5" }));
    screen.getByRole("radio", { name: /Opus/ }).focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(onPick).toHaveBeenLastCalledWith(expect.objectContaining({ modelId: "claude-fable-5-2" }));
  });
});

describe("EffortControl", () => {
  it("names every supported level as Claude Code does, and saves the API's own values", async () => {
    const onChange = vi.fn();
    render(<EffortControl model={opus} value="high" onChange={onChange} />);
    const group = screen.getByRole("radiogroup", { name: "Effort" });
    expect(
      within(group)
        .getAllByRole("radio")
        .map((b) => b.textContent),
    ).toEqual(["Low", "Medium", "High", "xHigh", "Max"]);
    expect(within(group).getByRole("radio", { name: "High" })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(within(group).getByRole("radio", { name: "xHigh" }));
    expect(onChange).toHaveBeenCalledWith("xhigh");
    expect(screen.getByText(/Worth it for a first plan/)).toBeInTheDocument();
  });

  it("hides levels the model does not offer", () => {
    render(<EffortControl model={limited} value="medium" onChange={() => undefined} />);
    expect(screen.getAllByRole("radio").map((b) => b.textContent)).toEqual(["Medium", "High"]);
  });

  it("renders nothing when the model has no effort control", () => {
    const { container } = render(<EffortControl model={noEffort} value={null} onChange={() => undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("says when an effort snapped to the model's default", () => {
    render(<EffortControl model={limited} value="high" snappedFrom="low" onChange={() => undefined} />);
    expect(screen.getByRole("status")).toHaveTextContent("Limited doesn't offer Low — using High.");
  });

  it("moves with arrow keys", async () => {
    const onChange = vi.fn();
    render(<EffortControl model={opus} value="medium" onChange={onChange} />);
    screen.getByRole("radio", { name: "Medium" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenCalledWith("high");
  });
});

describe("capability helpers", () => {
  it("snaps an unsupported effort to the model default and keeps a supported one", () => {
    expect(snapEffort(limited, "low")).toEqual({ effort: "high", snapped: true });
    expect(snapEffort(limited, "medium")).toEqual({ effort: "medium", snapped: false });
    expect(snapEffort(noEffort, "high")).toEqual({ effort: null, snapped: false });
    expect(effortLevels(noEffort)).toEqual([]);
  });
});
