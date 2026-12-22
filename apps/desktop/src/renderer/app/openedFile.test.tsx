/**
 * A map's file is double-clicked while the app runs: main opens it on its own and tells of it as of any change to the
 * open map. The window shows it, from the home screen and from another map, and is left alone by its own switches.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setBridge } from "../bridge/client";
import { createFakeBridge } from "../bridge/fake/fakeBridge";
import { useApp } from "../stores/app";
import { useChat } from "../stores/chat";
import { useProject } from "../stores/project";
import { goHome, openProject, renameClosedProject, renameProject } from "./actions";
import { subscribeEvents } from "./boot";

const ABBEY = "The Drowned Abbey";
const TOWER = "Wizard's Tower";

let fake: ReturnType<typeof createFakeBridge>;
const pathOf = (name: string): string => [...fake.projects.values()].find((p) => p.name === name)?.path ?? "";
/** What main does with the file: no request of this window's. */
const doubleClick = (name: string) => fake.invoke("project:open", { path: pathOf(name) });
const screen = () => ({ route: useApp.getState().route, map: useProject.getState().snap?.name ?? null });
/** Whatever is still on its way has had the time to arrive. */
const settled = () => new Promise((r) => setTimeout(r, 30));

beforeEach(async () => {
  fake = createFakeBridge({ speed: 0 });
  setBridge(fake);
  subscribeEvents();
  await goHome();
});
afterEach(() => {
  useProject.setState({ snap: null, list: null });
  useApp.setState({ route: "home", toasts: [] });
});

describe("a map file opened outside the app", () => {
  it("is shown from the home screen", async () => {
    expect(screen()).toEqual({ route: "home", map: null });
    await doubleClick(ABBEY);
    await vi.waitFor(() => {
      expect(screen()).toEqual({ route: "workspace", map: ABBEY });
    });
  });

  it("is shown in place of the open map", async () => {
    await openProject(pathOf(ABBEY));
    const before = useProject.getState().snap?.projectId;
    await doubleClick(TOWER);
    await vi.waitFor(() => {
      expect(screen()).toEqual({ route: "workspace", map: TOWER });
      expect(useProject.getState().snap?.projectId).not.toBe(before);
    });
  });

  it("is never what a map renamed here is taken for", async () => {
    await openProject(pathOf(ABBEY));
    useChat.getState().setDraft("Add a well");
    await renameProject("The Sunken Abbey");
    await settled();
    // the same map, as it was: opening it anew would have emptied the message box
    expect(screen().map).toBe("The Sunken Abbey");
    expect(useChat.getState().draft).toBe("Add a well");
    // on the home screen a rename opens and closes the map in main, and the home screen stays
    await goHome();
    expect(await renameClosedProject(pathOf(TOWER), "Mage's Tower")).toBeNull();
    await settled();
    expect(screen()).toEqual({ route: "home", map: null });
  });
});
