import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRef } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MapPlan } from "@slabyrinth/core";
import { planGate } from "@slabyrinth/core/plan";
import type { ProjectSnapshot, SlabyrinthApi } from "../../../shared/ipc";
import type { UiIssue } from "../../../shared/resolveCore";
import { setBridge } from "../../bridge/client";
import { useChat } from "../../stores/chat";
import { useMap } from "../../stores/map";
import { useProject } from "../../stores/project";
import { ApprovePopover, RebuildButton } from "./ApprovePopover";
import { IssuesChip } from "./Issues";
import { issueWords } from "./issueWords";

const plan = {
  levels: [
    {
      id: "l1",
      name: "Crypt",
      bounds: { x: 0, y: 0, w: 10, h: 10 },
      areas: [{ id: "vault", kind: "room", name: "Vault" }],
      features: [],
      openings: [],
    },
  ],
  links: [],
} as unknown as MapPlan;

const sealed: UiIssue = {
  severity: "error",
  code: "area_sealed",
  message: "Vault has no door, opening or stairs: it is walled in.",
  levelId: "l1",
  elementId: "vault",
};
const cutOff: UiIssue = { severity: "warning", code: "unreachable", message: "Ossuary can't be reached." };
const smaller: UiIssue = { severity: "warning", code: "feature_overlap", message: "Two crates overlap." };
const note: UiIssue = { severity: "info", code: "unreachable", message: "The harbour is water." };
const broken: UiIssue = { severity: "error", code: "ref_unknown", message: "A door leads to no room." };
/** The sentence on screen for a finding. */
const said = issueWords(plan);

let approvals: unknown[];
/** What main answers to plan:approve, in order (the last one repeats). */
let answers: Array<{ approved: boolean; blocking: string[] }>;

function show(issues: UiIssue[], of = 1): ReturnType<typeof render> {
  useMap.setState({ issues, issuesOf: of });
  return render(<ApprovePopover version={1} anchor={createRef<HTMLButtonElement>()} />);
}
const button = (name: string) => screen.queryByRole("button", { name });

beforeEach(() => {
  approvals = [];
  answers = [{ approved: true, blocking: [] }];
  setBridge({
    invoke: (channel: string, req: unknown) => {
      if (channel === "plan:approve") {
        approvals.push(req);
        const a = answers.length > 1 ? answers.shift() : answers[0];
        return Promise.resolve({ ok: true, value: { ...a, warnings: [] } });
      }
      return Promise.resolve({ ok: true, value: { estimatedChunks: 1 } });
    },
    on: () => () => undefined,
    send: () => undefined,
  } as unknown as SlabyrinthApi);
  useProject.setState({ snap: { plan, head: 1, approvedVersion: null } as unknown as ProjectSnapshot });
});

afterEach(() => {
  useProject.setState({ snap: null });
  useMap.getState().reset();
  useChat.getState().setDraft("");
  useChat.getState().clearRefs();
});

describe("the approve popover", () => {
  it("a clean plan: approve and build, or approve only; a note is no reason to stop", () => {
    show([note]);
    expect(screen.getByRole("heading")).toHaveTextContent("Approve v1 for building?");
    expect(button("Approve & build")).toHaveFocus();
    expect(button("Approve only")).toBeEnabled();
    expect(screen.queryByText(note.message)).toBeNull();
  });

  it("only smaller notes: ready, with what there is to know", async () => {
    show([smaller, note]);
    expect(screen.getByRole("heading")).toHaveTextContent("v1 is ready. 1 thing to know.");
    expect(screen.getByText(said(smaller))).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Approve only" }));
    expect(approvals).toEqual([{ version: 1 }]);
  });

  it("problems: fix them first, or approve anyway, which tells main so", async () => {
    show([cutOff, smaller, sealed]);
    expect(screen.getByRole("heading")).toHaveTextContent("v1 has 2 problems");
    expect(
      screen.getByText(
        "The party can't get everywhere as drawn. Fix this first, or build it anyway if you meant it that way.",
      ),
    ).toBeInTheDocument();
    expect(button("Approve & build")).toBeNull();
    expect(button("Approve only")).toBeNull();
    expect(button("Ask Claude to fix these")).toHaveFocus();
    expect(screen.getByText("1 smaller note")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Approve anyway and build" }));
    expect(approvals).toEqual([{ version: 1, acceptProblems: true }]);
  });

  it("Ask Claude to fix writes the problems into the box, and sends nothing", async () => {
    show([sealed, smaller]);
    await userEvent.click(screen.getByRole("button", { name: "Ask Claude to fix it" }));
    expect(useChat.getState().draft).toContain(sealed.message);
    expect(useChat.getState().draft).not.toContain(smaller.message);
    expect(approvals).toEqual([]);
  });

  it("a plan that can't be built can't be accepted; what stops it stands first", () => {
    show([sealed, broken]);
    expect(screen.getByText("This can't be built until it's fixed.")).toBeInTheDocument();
    expect(button("Approve anyway and build")).toBeNull();
    expect(button("Ask Claude to fix these")).toBeEnabled();
    expect(screen.getAllByRole("listitem")[0]).toHaveTextContent(said(broken));
  });

  it("whatever main's gate stops is on screen with its sentence, and nothing else counts as a problem", () => {
    const codes: UiIssue["code"][] = ["unreachable", "area_sealed", "opening_blocked", "feature_overlap"];
    for (const severity of ["error", "warning", "info"] as const)
      for (const code of codes) {
        const issue: UiIssue = { severity, code, message: `msg ${severity} ${code}` };
        const view = show([issue]);
        const stops = planGate([issue], "approve").blocking.length > 0;
        expect(button("Approve & build") === null).toBe(stops);
        if (stops) expect(screen.getByText(said(issue))).toBeVisible();
        view.unmount();
      }
  });

  it("says nothing of a plan that is still being checked", () => {
    show([sealed], 0);
    expect(screen.getByText("Checking the plan…")).toBeInTheDocument();
    expect(button("Approve & build")).toBeDisabled();
    expect(screen.queryByText(sealed.message)).toBeNull();
  });

  it("what main alone refuses is said in its words, and can be accepted unless it can't be built", async () => {
    answers = [
      { approved: false, blocking: ["The stair is blocked."] },
      { approved: false, blocking: ["No such room."] },
    ];
    show([]);
    await userEvent.click(screen.getByRole("button", { name: "Approve & build" }));
    expect(await screen.findByText("The stair is blocked.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Approve anyway and build" }));
    expect(await screen.findByText("No such room.")).toBeInTheDocument();
    expect(button("Approve anyway and build")).toBeNull();
    expect(approvals).toEqual([{ version: 1 }, { version: 1, acceptProblems: true }]);
  });

  it("counts what the chip counts", () => {
    useMap.setState({ issues: [cutOff, smaller, sealed, note], issuesOf: 1 });
    render(<IssuesChip plan={plan} />);
    expect(screen.getByRole("button")).toHaveTextContent("2 problems · 1 warning");
  });
});

describe("Approve vN & rebuild", () => {
  it("opens the same popover, at the map; a version that is approved already is built", async () => {
    useMap.setState({ tab: "build" });
    const snap = { plan, head: 2, approvedVersion: 1 } as unknown as ProjectSnapshot;
    const view = render(<RebuildButton snap={snap} />);
    await userEvent.click(screen.getByRole("button", { name: "Approve v2 & rebuild" }));
    expect(useMap.getState()).toMatchObject({ tab: "map", approveOpen: true });
    expect(approvals).toEqual([]);
    view.rerender(<RebuildButton snap={{ ...snap, approvedVersion: 2 }} />);
    await userEvent.click(within(view.container).getByRole("button", { name: "Build v2" }));
    await waitFor(() => {
      expect(useMap.getState().tab).toBe("build");
    });
  });
});
