/**
 * The build page's states a GM must be able to read: a failed build says so and offers Build again, a build the plan
 * has moved past stops offering the gold copy, build problems sit above the paste-guide button, and the loading
 * and changing-layout moments say what is happening.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MapPlan } from "@slabyrinth/core";
import type { ProjectSnapshot, SlabyrinthApi } from "../../../shared/ipc";
import type { UiIssue } from "../../../shared/resolveCore";
import { setBridge } from "../../bridge/client";
import { fakeAddonStatus, fakeLinkStatus } from "../../bridge/fake/talespireLink";
import { useApp } from "../../stores/app";
import { useBuild } from "../../stores/build";
import { useMap } from "../../stores/map";
import { useProject } from "../../stores/project";
import { useSettings } from "../../stores/settings";
import { useTaleSpireLink } from "../../stores/talespireLink";
import { BuildToolbar, BuildView } from "./BuildView";

/** What the resolve worker answers (null: not yet). */
const resolved = vi.hoisted((): { data: { issues: UiIssue[]; lists: object } | null } => ({ data: null }));
vi.mock("../../map/resolveClient", () => ({ useResolved: () => resolved }));

const plan = {
  levels: [{ id: "l1", name: "Crypt", areas: [] }],
  links: [],
} as unknown as MapPlan;

function chunk(id: string, step: number, pasted = false) {
  return {
    id,
    levelIds: ["l1"],
    index: step - 1,
    globalStep: step,
    label: `Part ${String(step)}`,
    region: { x0: step * 10, y0: 0, x1: step * 10 + 9, y1: 9 },
    sizeBytes: 1000,
    limitBytes: 30720,
    contentHash: `h${String(step)}`,
    offset: { x: 0, y: 0, z: 0 },
    pasted,
  };
}

function record(chunks: number, pasted = false) {
  return {
    id: "b1",
    versionNumber: 2,
    createdAt: "2026-11-24T10:00:00.000Z",
    catalogVersion: "c",
    assetSource: "install",
    settings: {
      stacking: "stacked",
      gapSq: 1,
      markers: "multi-chunk",
      copyFormat: "plain",
      orientationHash: "o",
      paletteHash: "p",
    },
    levels: [
      {
        levelId: "l1",
        pasteOrder: 0,
        placement: { kind: "ground" },
        chunks: Array.from({ length: chunks }, (_, i) => chunk(`c${String(i + 1)}`, i + 1, pasted)),
      },
    ],
    substitutions: [],
    unmatchedAssets: [],
    diagnosticsSummary: { errors: 0, warnings: 0 },
  };
}

function snapshot(over: { head?: number; builds?: unknown[]; approvedVersion?: number | null }) {
  return {
    plan,
    head: 2,
    approvedVersion: 2,
    builds: [],
    ...over,
  } as unknown as ProjectSnapshot;
}

beforeEach(() => {
  setBridge({
    invoke: (channel: string) =>
      Promise.resolve({ ok: true, value: channel === "plan:getVersion" ? plan : undefined }),
    on: () => () => undefined,
    send: () => undefined,
  } as unknown as SlabyrinthApi);
  useSettings.setState({ catalog: null });
});

afterEach(() => {
  resolved.data = null;
  useBuild.getState().reset();
  useSettings.setState({ settings: null });
  useProject.setState({ snap: null });
  useApp.setState({ confirm: null });
  useMap.setState({ tab: "build" });
});

describe("a build that failed", () => {
  it("is shown with the reason and a Build again button, with nothing built yet", async () => {
    const run = vi.fn(() => Promise.resolve());
    useProject.setState({ snap: snapshot({}) });
    useBuild.setState({ error: "The compiler stopped: out of memory.", run });
    render(<BuildView />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("The build didn't finish.");
    expect(alert).toHaveTextContent("out of memory");
    await userEvent.click(within(alert).getByRole("button", { name: "Build again" }));
    expect(run).toHaveBeenCalledWith(2);
  });

  it("is shown above the last good build, which stays readable", () => {
    useProject.setState({ snap: snapshot({ builds: [record(1)] }) });
    useBuild.setState({ error: "The compiler stopped: out of memory." });
    render(<BuildView />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("last one that worked");
    expect(screen.getByRole("heading", { name: "Built from v2" })).toBeTruthy();
    // one gold button on the page: the old build's copy keeps it, Build again is the plain one beside the reason
    expect(within(alert).getByRole("button", { name: "Build again" })).not.toHaveClass("btn--primary");
    expect(document.querySelectorAll(".btn--primary")).toHaveLength(1);
  });

  it("after a restart, says what the build check found in words, with the button that shows it again", async () => {
    const run = vi.fn(() => Promise.resolve());
    useBuild.setState({ run });
    useProject.setState({
      snap: snapshot({ builds: [{ ...record(1), diagnosticsSummary: { errors: 1, warnings: 2 } }] }),
    });
    render(<BuildView />);
    expect(
      await screen.findByText(/The build check found 1 problem and 2 warnings\. They aren't kept when/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\(s\)/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Build again to see them" }));
    expect(run).toHaveBeenCalledWith(2);
  });

  it("is not shown when the build worked", () => {
    useProject.setState({ snap: snapshot({ builds: [record(1)] }) });
    render(<BuildView />);
    expect(screen.queryByText("The build didn't finish.")).toBeNull();
  });
});

describe("a plan that was approved with problems", () => {
  const sealed: UiIssue = { severity: "error", code: "area_sealed", message: "The vault is walled in." };
  const smaller: UiIssue = { severity: "warning", code: "feature_overlap", message: "Two crates overlap." };

  it("says so on its build, quietly, and lists them on request", async () => {
    resolved.data = { issues: [smaller, sealed], lists: {} };
    useProject.setState({ snap: snapshot({ builds: [record(1)] }) });
    render(<BuildView />);
    expect(screen.getByText(/Approved with 1 known problem\./)).toBeInTheDocument();
    expect(screen.queryByText(sealed.message)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show it" }));
    expect(screen.getByText(sealed.message)).toBeInTheDocument();
    expect(screen.queryByText(smaller.message)).toBeNull();
  });

  it("says so before it is built too, and nothing for a plan without problems", () => {
    resolved.data = { issues: [sealed, { ...sealed, message: "So is the tomb." }], lists: {} };
    useProject.setState({ snap: snapshot({}) });
    const view = render(<BuildView />);
    expect(screen.getByText(/Approved with 2 known problems\./)).toBeInTheDocument();
    view.unmount();
    resolved.data = { issues: [smaller], lists: {} };
    render(<BuildView />);
    expect(screen.queryByText(/known problem/)).toBeNull();
  });
});

describe("a build the plan has moved past", () => {
  it("makes Approve and rebuild the main action and the copy a named second choice", async () => {
    useProject.setState({ snap: snapshot({ head: 3, builds: [record(1)] }) });
    render(<BuildView />);
    const rebuild = screen.getByRole("button", { name: "Approve v3 & rebuild" });
    expect(rebuild).toHaveClass("btn--primary");
    const copy = await screen.findByRole("button", { name: /Copy v2.* anyway/ });
    expect(copy).not.toHaveClass("btn--primary");
    expect(screen.queryByRole("button", { name: "Copy & open TaleSpire" })).toBeNull();
  });

  it("keeps the gold copy when the build is current", () => {
    useProject.setState({ snap: snapshot({ builds: [record(1)] }) });
    render(<BuildView />);
    expect(screen.getByRole("button", { name: "Copy & open TaleSpire" })).toHaveClass("btn--primary");
    expect(screen.queryByRole("button", { name: /Approve v/ })).toBeNull();
  });
});

describe("the two ways to TaleSpire", () => {
  const golds = () => [...document.querySelectorAll(".btn--primary")].map((b) => b.textContent);
  const inOrder = (first: HTMLElement, then: HTMLElement): boolean =>
    (first.compareDocumentPosition(then) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  const addon = (state: "missing" | "installed", helper: "none" | "connected") => {
    useTaleSpireLink.setState({ addon: fakeAddonStatus(state), link: fakeLinkStatus({ helper }) });
  };
  const send = () => screen.getByRole("region", { name: "Send to TaleSpire" });
  afterEach(() => {
    useTaleSpireLink.setState({ addon: null, link: null });
  });

  it("without the add-on, copying is first and gold, and the add-on a quiet row under it", async () => {
    addon("missing", "none");
    useProject.setState({ snap: snapshot({ builds: [record(1)] }) });
    render(<BuildView />);
    const title = await screen.findByRole("heading", { name: "Copy your map" });
    expect(golds()).toEqual(["Copy & open TaleSpire"]);
    expect(inOrder(title, send())).toBe(true);
    expect(within(send()).getByRole("button", { name: "Set up the TaleSpire add-on" })).toBeEnabled();
    // it fits, so its size is no news
    expect(screen.queryByRole("meter")).toBeNull();
  });

  it("with the add-on connected, sending is first and gold, and the copy one plain button", async () => {
    addon("installed", "connected");
    useProject.setState({ snap: snapshot({ builds: [record(1)] }) });
    render(<BuildView />);
    const title = await screen.findByRole("heading", { name: "Copy your map" });
    expect(golds()).toEqual(["Send to TaleSpire"]);
    expect(inOrder(send(), title)).toBe(true);
    expect(screen.getByRole("button", { name: "Copy slab" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Copy & open TaleSpire" })).toBeNull();
  });

  it("a map in several slabs goes the same way, and keeps the size of each", async () => {
    addon("missing", "none");
    useProject.setState({ snap: snapshot({ builds: [record(2)] }) });
    const view = render(<BuildView />);
    const guide = await screen.findByRole("button", { name: "Start paste guide" });
    expect(golds()).toEqual(["Start paste guide"]);
    expect(inOrder(guide, send())).toBe(true);
    expect(screen.getAllByRole("meter")).toHaveLength(2);
    view.unmount();
    addon("installed", "connected");
    render(<BuildView />);
    expect(await screen.findByRole("button", { name: "Start paste guide" })).toBeEnabled();
    expect(golds()).toEqual(["Send to TaleSpire"]);
  });

  it("never gives the gold to sending while the build has problems or the plan has moved on", async () => {
    addon("installed", "connected");
    useProject.setState({ snap: snapshot({ builds: [record(1)] }) });
    const bundle = {
      planVersion: 2,
      chunks: [],
      diagnostics: [{ code: "verify_wall_gap", stage: "verify", severity: "error", message: "A gap." }],
    };
    useBuild.setState({ bundle: bundle as never });
    const view = render(<BuildView />);
    await screen.findByRole("heading", { name: "Copy your map" });
    expect(golds()).toEqual(["Ask Claude to fix"]);
    view.unmount();
    useProject.setState({ snap: snapshot({ head: 3, builds: [record(1)] }) });
    render(<BuildView />);
    await screen.findByRole("heading", { name: "Copy your map" });
    expect(golds()).toEqual(["Approve v3 & rebuild"]);
  });
});

describe("what the build check found", () => {
  it("is said in the app's words, and the same small repair is one row with a count", async () => {
    const nudged = (id: string) => ({
      code: "verify_prop_nudged",
      stage: "verify",
      severity: "info",
      message: `Prop ${id} nudged 0.1 out of a wall.`,
      levelId: "l1",
      repaired: "nudged",
    });
    useProject.setState({ snap: snapshot({ builds: [record(1)] }) });
    useBuild.setState({
      bundle: { planVersion: 2, chunks: [], diagnostics: ["a", "b", "c"].map(nudged) } as never,
    });
    render(<BuildView />);
    const rows = await screen.findAllByText("Something had to be moved a little, out of a wall.");
    expect(rows).toHaveLength(1);
    expect(screen.getByText(/×3/)).toBeInTheDocument();
  });
});

describe("copying when TaleSpire wasn't found", () => {
  it("offers one button that copies, not two that do the same", async () => {
    useSettings.setState({ catalog: { usingBuiltInOnly: true, assets: 0 } as never });
    useProject.setState({ snap: snapshot({ builds: [record(1)] }) });
    render(<BuildView />);
    expect(await screen.findByRole("button", { name: "Copy slab" })).toHaveClass("btn--primary");
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy & open TaleSpire" })).toBeNull();
  });

  it("keeps the plain Copy beside Copy & open when TaleSpire is there", async () => {
    useSettings.setState({ catalog: { usingBuiltInOnly: false, assets: 4800 } as never });
    useProject.setState({ snap: snapshot({ builds: [record(1)] }) });
    render(<BuildView />);
    expect(await screen.findByRole("button", { name: "Copy & open TaleSpire" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
  });

  it("says a built-in build once, in the line about the build: finding TaleSpire is the status bar's", async () => {
    const builtin = { ...record(1), assetSource: "builtin" };
    useProject.setState({ snap: snapshot({ builds: [builtin] }) });
    render(<BuildView />);
    await screen.findByRole("heading", { name: "Copy your map" });
    expect(screen.getAllByText(/built-in asset set/)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Locate TaleSpire/ })).toBeNull();
  });
});

describe("loading the built version", () => {
  it("says which version is loading", () => {
    useProject.setState({ snap: snapshot({ head: 3, builds: [record(1)] }) });
    render(<BuildView />);
    expect(screen.getByRole("status", { name: "Loading v2…" })).toBeTruthy();
  });
});

describe("building", () => {
  it("shows progress as a labelled bar and a normal Cancel button", () => {
    useProject.setState({ snap: snapshot({}) });
    useBuild.setState({ building: true, progress: { stage: "realize", done: 1, total: 4 } });
    render(<BuildView />);
    expect(screen.getByRole("progressbar", { name: "Build progress" })).toHaveAttribute(
      "aria-valuenow",
      "25",
    );
    expect(screen.getByRole("button", { name: "Cancel" })).not.toHaveClass("btn--ghost");
  });
});

describe("the options bar", () => {
  const twoLevels = {
    ...snapshot({ builds: [record(1)] }),
    plan: { levels: [{ id: "l1" }, { id: "l2" }] },
  } as unknown as ProjectSnapshot;

  it("does not show a Copy as setting that cannot be changed", () => {
    useProject.setState({ snap: twoLevels });
    useSettings.setState({
      settings: { talespire: { levelLayout: "stacked" } } as never,
    });
    render(<BuildToolbar />);
    expect(screen.queryByText(/Copy as/)).toBeNull();
  });

  it("says how the levels lie in a word; the storey's height is in the Change menu", async () => {
    useProject.setState({ snap: twoLevels });
    useSettings.setState({ settings: { talespire: { levelLayout: "stacked" } } as never });
    render(<BuildToolbar />);
    expect(screen.getByRole("toolbar").querySelector(".toolbar__txt")?.textContent).toBe("Levels: Stacked");
    await userEvent.click(screen.getByRole("button", { name: /Change/ }));
    expect(screen.getByRole("menuitemradio", { name: "Stacked · 2.5 tiles per storey" })).toBeChecked();
  });

  it("asks before changing the layout when a slab is ticked as pasted", async () => {
    const update = vi.fn(() => Promise.resolve());
    useProject.setState({ snap: { ...twoLevels, builds: [record(1, true)] } as unknown as ProjectSnapshot });
    useSettings.setState({
      settings: { talespire: { levelLayout: "stacked" } } as never,
      update: update,
    });
    useBuild.setState({ run: vi.fn(() => Promise.resolve()) });
    render(<BuildToolbar />);
    await userEvent.click(screen.getByRole("button", { name: /Change/ }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Side by side" }));
    expect(update).not.toHaveBeenCalled();
    const ask = useApp.getState().confirm;
    expect(ask?.title).toMatch(/Change the layout/);
    await act(async () => {
      ask?.onConfirm();
      await Promise.resolve();
    });
    expect(update).toHaveBeenCalled();
  });

  it("changes the layout at once when nothing is ticked", async () => {
    const update = vi.fn(() => Promise.resolve());
    useProject.setState({ snap: twoLevels });
    useSettings.setState({
      settings: { talespire: { levelLayout: "stacked" } } as never,
      update: update,
    });
    render(<BuildToolbar />);
    await userEvent.click(screen.getByRole("button", { name: /Change/ }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Side by side" }));
    expect(update).toHaveBeenCalled();
    expect(useApp.getState().confirm).toBeNull();
  });
});

describe("a build in several slabs with problems", () => {
  const withErrors = () => {
    useProject.setState({ snap: snapshot({ builds: [record(2)] }) });
    useBuild.setState({
      bundle: {
        planVersion: 2,
        chunks: [],
        diagnostics: [{ code: "x", stage: "verify", severity: "error", message: "A wall has a gap." }],
      } as never,
    });
  };

  it("lists the problems above the paste guide button, and the button says anyway", () => {
    withErrors();
    render(<BuildView />);
    const problems = screen.getByText(/The build check found 1 problem/);
    const guide = screen.getByRole("button", { name: "Start paste guide anyway" });
    expect(guide).not.toHaveClass("btn--primary");
    expect(problems.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the plain button when the build is clean", () => {
    useProject.setState({ snap: snapshot({ builds: [record(2)] }) });
    render(<BuildView />);
    expect(screen.getByRole("button", { name: "Start paste guide" })).toHaveClass("btn--primary");
  });
});
