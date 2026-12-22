/**
 * What the stage knows about a plan belongs to the map that is open: opened again, or another one opened over it, it
 * is worked out again. The real Stage, stores and actions against the fake main.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Area } from "@slabyrinth/core";
import { openProject } from "../../app/actions";
import { subscribeEvents } from "../../app/boot";
import { call, setBridge } from "../../bridge/client";
import { createFakeBridge } from "../../bridge/fake/fakeBridge";
import { useApp } from "../../stores/app";
import { useMap } from "../../stores/map";
import { useProject } from "../../stores/project";
import { Stage } from "./Stage";

// (jsdom has no canvas to paint on)
vi.mock("../../map/MapView", async (original) => ({ ...(await original<object>()), MapView: () => null }));

let fake: ReturnType<typeof createFakeBridge>;
beforeEach(() => {
  fake = createFakeBridge({ speed: 0 });
  setBridge(fake);
  subscribeEvents();
});
afterEach(() => {
  useProject.setState({ snap: null, list: null });
  useMap.getState().reset();
  useApp.setState({ route: "home", toasts: [] });
});

const pathOf = (name: string): string => [...fake.projects.values()].find((p) => p.name === name)?.path ?? "";
const open = (name: string): Promise<void> => act(() => openProject(pathOf(name)));

describe("a map opened again while it is open", () => {
  it("is checked again: the approve step does not wait for ever", async () => {
    await open("The Drowned Abbey");
    render(<Stage />);
    const ways = async (): Promise<string[]> => {
      await userEvent.click(screen.getByRole("button", { name: "Approve plan v4" }));
      const ask = screen.getByRole("dialog", { name: "Approve v4" });
      await vi.waitFor(() => {
        expect(within(ask).queryByText("Checking the plan…")).toBeNull();
      });
      const buttons = within(ask).getAllByRole<HTMLButtonElement>("button");
      return buttons.filter((b) => !b.disabled).map((b) => b.textContent);
    };
    const first = await ways();
    expect(first.length).toBeGreaterThan(1);
    await open("The Drowned Abbey");
    expect(screen.queryByRole("dialog", { name: "Approve v4" })).toBeNull();
    expect(await ways()).toEqual(first);
  });
});

describe("another map opened over the build page", () => {
  it("says what is known about its own plan", async () => {
    const chapel = "Chapel in the Pines";
    const copy = `${chapel} (copy)`;
    await call("project:duplicate", { path: pathOf(chapel) });
    // the copy's built version has a walled-in room; both plans have gone on since they were built
    const sealed = {
      id: "vault",
      key: "99",
      kind: "room",
      name: "Vault",
      shape: { type: "rect", x: 2, y: 2, w: 4, h: 3 },
    } as Area;
    setBridge({
      ...fake,
      invoke: async (channel: string, req: never) => {
        const r = structuredClone(await fake.invoke(channel as "plan:getVersion", req));
        if (channel === "plan:getVersion" && r.ok && useProject.getState().snap?.name === copy)
          r.value.levels[0]?.areas.push(sealed);
        return r;
      },
    });
    for (const name of [copy, chapel]) {
      await open(name);
      const area = useProject.getState().snap?.plan?.levels[0]?.areas[0]?.id ?? "";
      await act(() => call("plan:editText", { id: area, set: { notes: "Dusty." } }));
      // (each map opens where it was left: on its build)
      await call("project:setUiState", { ui: { tab: "build" } });
    }
    await open(chapel);
    render(<Stage />);
    expect(await screen.findByRole("heading", { name: /^Built from v/ })).toBeInTheDocument();
    expect(screen.queryByText(/known problem/)).toBeNull();
    await open(copy);
    expect(await screen.findByText(/Approved with 1 known problem\./)).toBeInTheDocument();
    await open(chapel);
    expect(screen.getByRole("heading", { name: /^Built from v/ })).toBeInTheDocument();
    expect(screen.queryByText(/known problem/)).toBeNull();
  });
});
