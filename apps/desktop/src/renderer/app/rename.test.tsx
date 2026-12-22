/**
 * Renaming a map through the real screens and actions, against the fake main (which answers as main does: see
 * conformance/ipc.conformance.test.ts): in the title bar, also while Claude works, and on a card of the home screen.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { setBridge } from "../bridge/client";
import { createFakeBridge } from "../bridge/fake/fakeBridge";
import { Home } from "../features/projects/Home";
import { useApp } from "../stores/app";
import { useProject } from "../stores/project";
import { TitleBar } from "./TitleBar";
import { newProject, openProject, renameClosedProject } from "./actions";
import { subscribeEvents } from "./boot";

const ABBEY = "The Drowned Abbey";
const TOWER = "Wizard's Tower";
const taken = (name: string): string => `You already have a map called "${name}". Try another name.`;

let fake: ReturnType<typeof createFakeBridge>;
function connect(speed: number): void {
  fake = createFakeBridge({ speed });
  setBridge(fake);
  subscribeEvents();
}
beforeEach(() => {
  connect(0);
});
afterEach(() => {
  useProject.setState({ snap: null, list: null });
  useApp.setState({ route: "home", toasts: [] });
});

const field = (): HTMLElement => screen.getByRole("textbox", { name: "Map name" });
const names = (): string[] => [...fake.projects.values()].map((p) => p.name);
const abbey = (): string => [...fake.projects.values()].find((p) => p.name === ABBEY)?.path ?? "";

describe("renaming in the title bar", () => {
  it("works while Claude works; a taken name stays in the field with the reason", async () => {
    // (slow enough that the run is still going when the map has its new name)
    connect(5);
    await openProject(abbey());
    render(<TitleBar />);
    const turn = await fake.invoke("chat:send", { text: "Make the hall wider", intent: "plan" });

    await userEvent.click(screen.getByRole("button", { name: ABBEY }));
    await userEvent.clear(field());
    await userEvent.type(field(), "wizard's  tower{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(taken(TOWER));
    expect(field()).toHaveValue("wizard's  tower");
    expect(names()).toContain(ABBEY);

    await userEvent.clear(field());
    await userEvent.type(field(), "The Sunken Abbey{Enter}");
    expect(await screen.findByRole("button", { name: "The Sunken Abbey" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(names()).toContain("The Sunken Abbey");
    expect(useApp.getState().toasts).toEqual([]);
    const running = turn.ok ? turn.value : null;
    expect(await fake.invoke("project:snapshot", undefined)).toMatchObject({ value: { busy: running } });
    if (running) await fake.invoke("chat:cancel", running);
  });

  it("a name being typed is not taken along to the next map", async () => {
    await openProject(abbey());
    render(<TitleBar />);
    await userEvent.click(screen.getByRole("button", { name: ABBEY }));
    await userEvent.clear(field());
    await userEvent.type(field(), `${TOWER}{Enter}`);
    await screen.findByRole("alert");
    await newProject();
    expect(await screen.findByRole("button", { name: "Untitled map" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Map name" })).toBeNull();
    expect(names()).toContain(ABBEY);
  });
});

describe("renaming on the home screen", () => {
  it("a taken name stays in the card's field with the reason, and no map is left open", async () => {
    render(<Home />);
    const card = await screen.findByRole("group", { name: new RegExp(`^${ABBEY}`) });
    card.focus();
    await userEvent.keyboard("{F2}");
    await userEvent.clear(field());
    await userEvent.type(field(), `${TOWER}{Enter}`);
    expect(await within(card).findByRole("alert")).toHaveTextContent(taken(TOWER));
    expect(await fake.invoke("project:snapshot", undefined)).toMatchObject({
      ok: false,
      error: { code: "no_project" },
    });

    await userEvent.type(field(), " II{Enter}");
    expect(await screen.findByRole("group", { name: /^Wizard's Tower II/ })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("textbox", { name: "Map name" })).toBeNull();
    });
    expect(names()).not.toContain(ABBEY);
  });

  /** Types `name` on the abbey's card and clicks the card of `next` before main has answered anything. */
  async function renameAndOpen(name: string, next: string): Promise<void> {
    connect(0);
    slowly(fake);
    render(<Home />);
    (await screen.findByRole("group", { name: new RegExp(`^${ABBEY}`) })).focus();
    await userEvent.keyboard("{F2}");
    await userEvent.clear(field());
    await userEvent.type(field(), name);
    const card = screen.getByRole("group", { name: new RegExp(`^${next}`) });
    await userEvent.click(card.querySelector(".pcard__open") as Element);
    await waitFor(() => {
      expect(useApp.getState().route).toBe("workspace");
    });
    cleanup(); // (the app shows the workspace instead)
  }
  /** Main answers after a moment, as it does when it has files to read and write. */
  function slowly(bridge: ReturnType<typeof createFakeBridge>): void {
    setBridge({
      ...bridge,
      invoke: async (channel, req) => {
        await new Promise((r) => setTimeout(r, 5));
        return bridge.invoke(channel, req);
      },
    });
  }
  const openInMain = async (): Promise<unknown> => {
    const r = await fake.invoke("project:snapshot", undefined);
    return r.ok ? r.value.name : r.error.code;
  };

  it("opening another map at once keeps the new name, and the other map is the open one", async () => {
    await renameAndOpen("The Sunken Abbey", TOWER);
    expect(names()).toContain("The Sunken Abbey");
    expect(useProject.getState().snap?.name).toBe(TOWER);
    expect(await openInMain()).toBe(TOWER);
    expect(useApp.getState().toasts).toEqual([]);
  });

  it("opening the renamed map itself at once opens it, under its new name", async () => {
    await renameAndOpen("The Sunken Abbey", ABBEY);
    expect(useProject.getState().snap?.name).toBe("The Sunken Abbey");
    expect(await openInMain()).toBe("The Sunken Abbey");
    expect(useApp.getState().toasts).toEqual([]);
  });

  it("a name that is refused after the GM went on to another map is not dropped in silence", async () => {
    await renameAndOpen(TOWER, TOWER);
    expect(await openInMain()).toBe(TOWER);
    expect(names()).toContain(ABBEY);
    expect(useApp.getState().toasts).toMatchObject([
      { lead: `"${ABBEY}" keeps its name.`, body: taken(TOWER) },
    ]);
  });

  it("a map the GM is picking in the Open dialog stays open when a card's name is left for the dialog", async () => {
    connect(0);
    let pick: () => void = () => undefined;
    const picked = new Promise<void>((r) => (pick = r));
    const tower = [...fake.projects.values()].find((p) => p.name === TOWER)?.path ?? "";
    setBridge({
      ...fake,
      invoke: async (channel, req) => {
        const dialog = channel === "project:open" && (req as { path?: string }).path === undefined;
        if (dialog) await picked;
        return fake.invoke(channel, dialog ? { path: tower } : req);
      },
    });
    const opening = openProject();
    const renaming = renameClosedProject(abbey(), "The Sunken Abbey");
    pick();
    await opening;
    expect(await renaming).toBe("Another map was opened first. Rename this one from the home screen.");
    expect(await openInMain()).toBe(TOWER);
    expect(names()).toContain(ABBEY);
  });
});
