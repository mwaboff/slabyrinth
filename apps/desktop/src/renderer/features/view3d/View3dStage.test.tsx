/** The 3D tab against the fake main (real box scenes of the fixture plan): every state, every control, the readout. */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { MapPlan } from "@slabyrinth/core";
import { call, setBridge } from "../../bridge/client";
import { createFakeBridge, type FakeScenario } from "../../bridge/fake/fakeBridge";
import { useApp } from "../../stores/app";
import { useChat } from "../../stores/chat";
import { useMap } from "../../stores/map";
import { useSettings } from "../../stores/settings";
import { useView3d } from "../../stores/view3d";
import { openProject } from "../../app/actions";
import { COMMANDS, useShortcuts } from "../../app/commands";
import { levelShort, orderedLevels, useProject } from "../../stores/project";
import { Stage } from "../stage/Stage";
import { fakeBackend, type FakeBackend } from "./engine/fakeBackend";
import type { PickInfo, View3dApi } from "./engine/engine";
import { memorySceneSource } from "./memorySceneSource";
import { assembleScene, type MeshLookup, type MeshSource } from "@slabyrinth/scene3d";
import { syntheticLookup, syntheticMeshSource, townPieces } from "./synthetic";
import { SceneSourceError, type SceneHeader, type SceneProgress, type SceneSource } from "./sceneSource";
import { Readout } from "./View3dPanels";
import { View3dStage, boxesNote, coloursNote, onlyByKind } from "./View3dStage";

let plan: MapPlan;
let abbeyPath = "";

async function openAbbey(scenario: FakeScenario = {}): Promise<void> {
  setBridge(createFakeBridge({ speed: 0, scenario }));
  const list = await call("project:list", undefined);
  const abbey = list.find((p) => p.name === "The Drowned Abbey");
  if (!abbey) throw new Error("fixture project missing");
  abbeyPath = abbey.path;
  const snap = await call("project:open", { path: abbey.path });
  if (!snap?.plan) throw new Error("the fixture has a plan");
  plan = snap.plan;
}

/** The tab's viewer, as the test-mode hook exposes it. */
const viewer = (): View3dApi | null =>
  (window as unknown as { __slabyrinthView3dTab?: { api: View3dApi | null } }).__slabyrinthView3dTab?.api ??
  null;

const masks = (b: FakeBackend) => b.last.uniforms?.masks;

beforeEach(() => {
  useApp.getState().closeSettings();
  useApp.getState().setRoute("boot");
  useApp.setState({
    banners: { tsMissing: false, offline: false, saveFailed: null },
    tsBannerDismissed: false,
  });
  useMap.getState().reset();
  useView3d.getState().resetView();
  useView3d.setState({ hintDismissed: false, realColours: true });
});

/** The synthetic pieces' meshes with colours read for every surface (a plain stone grey). */
function colouredSource(): MeshSource {
  const inner = syntheticMeshSource();
  return {
    label: "synthetic, coloured",
    async load(uuids) {
      const got = await inner.load(uuids);
      const out = new Map<string, MeshLookup>();
      for (const [k, h] of got) {
        if (h.kind !== "mesh") {
          out.set(k, h);
          continue;
        }
        const n = h.mesh.positions.length / 3;
        const rgb = new Uint8Array(n * 3).fill(120);
        out.set(k, {
          ...h,
          mesh: {
            ...h.mesh,
            colours: {
              vertex: rgb,
              submesh: rgb,
              alpha: new Uint8Array(n).fill(255),
              fallback: new Uint8Array(n),
              rgb: [120, 120, 120],
              area: 1,
              fallbackArea: 0,
            },
          },
        });
      }
      return out;
    },
  };
}

async function ready(backend: FakeBackend): Promise<void> {
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Frame all" })).toBeEnabled();
  });
  await waitFor(() => {
    expect(backend.last.uniforms).not.toBeNull();
  });
}

describe("the 3D tab", () => {
  it("says what it is and how to move, and the hint stays dismissed", async () => {
    await openAbbey();
    const backend = fakeBackend();
    const { unmount } = render(<View3dStage plan={plan} version={4} createBackend={() => backend} />);
    const canvas = screen.getByRole("application", { name: "3D view of v4" });
    expect(canvas).toHaveAccessibleDescription(/Drag to turn, right-drag to move, wheel to zoom/);
    await ready(backend);
    expect(screen.getByRole("toolbar", { name: "3D view" })).toHaveTextContent("v4 as TaleSpire will get it");
    const hint = screen.getByRole("region", { name: "About the 3D view" });
    expect(hint).toHaveTextContent("This is what TaleSpire will get");
    expect(hint).toHaveTextContent(
      /Drag to turn.*Right-drag to move.*Wheel to zoom.*Click a piece to see what it is/,
    );
    await userEvent.click(within(hint).getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("region", { name: "About the 3D view" })).toBeNull();
    unmount();
    // back on the tab later in the session: no hint
    render(<View3dStage plan={plan} version={4} createBackend={() => fakeBackend()} />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Frame all" })).toBeEnabled();
    });
    expect(screen.queryByRole("region", { name: "About the 3D view" })).toBeNull();
  });

  it("the Controls card lists every move and key, and the hint opens it", async () => {
    await openAbbey();
    const backend = fakeBackend();
    render(<View3dStage plan={plan} version={4} createBackend={() => backend} />);
    await ready(backend);
    await userEvent.click(screen.getByRole("button", { name: "Keyboard controls" }));
    const card = screen.getByRole("dialog", { name: "3D controls" });
    expect(card).toHaveTextContent("W A S D");
    expect(card).toHaveTextContent("Roofs on or off");
    expect(card).toHaveTextContent("Right-drag or Shift+drag");
    const btn = screen.getByRole("button", { name: "Controls" });
    expect(btn).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(btn);
    expect(screen.queryByRole("dialog", { name: "3D controls" })).toBeNull();
  });

  it("says once why pieces are boxes, with a way to fix it unless the banner already offers one", async () => {
    await openAbbey();
    const backend = fakeBackend();
    const { unmount } = render(<View3dStage plan={plan} version={4} createBackend={() => backend} />);
    const status = await screen.findByRole("status", { name: "3D view status" });
    await waitFor(() => {
      expect(status).toHaveTextContent(
        /TaleSpire wasn't found, so every piece is a plain box of its real size/,
      );
    });
    await userEvent.click(within(status).getByRole("button", { name: "Locate TaleSpire…" }));
    expect(useApp.getState().settingsOpen).toBe("talespire");
    unmount();

    // with the app's "TaleSpire wasn't found" banner on screen: the consequence only, no second button
    act(() => {
      useApp.getState().closeSettings();
      useApp.getState().setRoute("workspace");
      useApp.getState().setBanner({ tsMissing: true });
    });
    render(<View3dStage plan={plan} version={4} createBackend={() => fakeBackend()} />);
    const again = await screen.findByRole("status", { name: "3D view status" });
    await waitFor(() => {
      expect(again).toHaveTextContent(
        "Every piece is a plain box of its real size, coloured by kind, until TaleSpire is found.",
      );
    });
    expect(within(again).queryByRole("button")).toBeNull();
  });

  it("says when 3D pieces are turned off, with the setting to turn them on", async () => {
    await openAbbey({ meshes: "off" });
    render(<View3dStage plan={plan} version={4} createBackend={() => fakeBackend()} />);
    expect(await screen.findByText(/plain box because 3D pieces are turned off/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Turn on in Settings" }));
    expect(useApp.getState().settingsOpen).toBe("ai");
  });

  it("says TaleSpire's pieces are still being read, then shows the detailed scene", async () => {
    await openAbbey({ meshes: "reading" });
    render(<View3dStage plan={plan} version={4} createBackend={() => fakeBackend()} />);
    expect(await screen.findByText(/Reading TaleSpire's pieces/)).toBeInTheDocument();
    await waitFor(
      () => {
        expect(screen.queryByText(/Reading TaleSpire's pieces/)).toBeNull();
      },
      { timeout: 5000 },
    );
  });

  it("says plainly when there is no such version, and can try again", async () => {
    await openAbbey();
    render(<View3dStage plan={plan} version={99} createBackend={() => fakeBackend()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "There's no 3D view of this version of the map.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/no 3D view of this version/);
  });

  /** The real source with every open held until `release`, or until its Stop; `step` sends a layout step of it. */
  async function heldSource(): Promise<{
    source: SceneSource;
    asked: number[];
    release: () => void;
    fail: (message: string) => void;
    step: (done: number) => void;
  }> {
    const real = (await import("./ipcSceneSource")).ipcSceneSource();
    const listeners = new Set<(p: SceneProgress) => void>();
    const asked: number[] = [];
    let go: ((e?: SceneSourceError) => void) | null = null;
    const end = (e?: SceneSourceError): void => {
      const g = go;
      go = null;
      act(() => {
        g?.(e);
      });
    };
    return {
      asked,
      source: {
        ...real,
        open: (t) => {
          asked.push(t.version ?? 0);
          return new Promise((resolve, reject) => {
            go = (e) => {
              if (e) reject(e);
              else resolve(real.open(t));
            };
          });
        },
        cancel: () => {
          end(new SceneSourceError("cancelled", "Stopped."));
        },
        onProgress: (fn) => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
      },
      release: () => {
        end();
      },
      fail: (message) => {
        end(new SceneSourceError("failed", message));
      },
      step: (done) => {
        act(() => {
          for (const fn of listeners) fn({ sceneId: "on-its-way", stage: "layout", done, total: 3 });
        });
      },
    };
  }

  it("the first load says which step it is at, with a Stop; a stopped one can be loaded again", async () => {
    await openAbbey();
    const held = await heldSource();
    render(<View3dStage plan={plan} version={4} source={held.source} createBackend={() => fakeBackend()} />);
    const card = await screen.findByText("Building the 3D view of v4");
    expect(card.closest("[role=status]")).not.toBeNull();
    // nothing is on screen: the header does not say it is
    const bar = screen.getByRole("toolbar", { name: "3D view" });
    expect(bar).toHaveTextContent("Loading v4…");
    expect(bar).not.toHaveTextContent("as TaleSpire will get it");
    expect(screen.getByRole("button", { name: "Frame all" })).toBeDisabled();
    // steps, never a count of pieces
    const steps = screen.getByRole("progressbar", { name: "Building the 3D view" });
    expect(steps).toHaveAttribute("aria-valuetext", "Working out the rooms and walls…");
    held.step(1);
    expect(steps).toHaveAttribute("aria-valuetext", "Placing the pieces…");
    held.step(3);
    expect(steps).toHaveAttribute("aria-valuetext", "Drawing it…");
    expect(screen.queryByText(/of 3 pieces/)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("3D view stopped");
    await userEvent.click(within(alert).getByRole("button", { name: "Load it again" }));
    held.release();
    await waitFor(() => {
      expect(bar).toHaveTextContent("v4 as TaleSpire will get it");
    });
    expect(screen.queryByText("Building the 3D view of v4")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a load that fails says that the map is fine, and keeps the program's own words under Details", async () => {
    await openAbbey();
    const held = await heldSource();
    render(<View3dStage plan={plan} version={4} source={held.source} createBackend={() => fakeBackend()} />);
    await screen.findByText("Building the 3D view of v4");
    held.fail("worker exited with code 1");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The 3D view couldn't be loaded");
    expect(alert).toHaveTextContent("Your map is fine, and you can still build it.");
    const why = within(alert).getByText("worker exited with code 1");
    expect(why).not.toHaveAttribute("open");
    await userEvent.click(within(alert).getByText("Details"));
    expect(why).toHaveAttribute("open");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
    const bar = screen.getByRole("toolbar", { name: "3D view" });
    expect(bar).toHaveTextContent("v4 isn't loaded");
    expect(bar).not.toHaveTextContent("as TaleSpire will get it");
  });

  it("another version: the map on screen stays, named and usable, under a strip, until the new one is in", async () => {
    await openAbbey();
    const held = await heldSource();
    const backend = fakeBackend();
    const at = (version: number) => (
      <View3dStage plan={plan} version={version} source={held.source} createBackend={() => backend} />
    );
    const { rerender } = render(at(3));
    held.release();
    await ready(backend);
    const bar = screen.getByRole("toolbar", { name: "3D view" });
    const status = screen.getByRole("status", { name: "3D view status" });
    await waitFor(() => {
      expect(bar).toHaveTextContent("v3 as TaleSpire will get it");
    });

    rerender(at(4));
    await waitFor(() => {
      expect(status).toHaveTextContent("Building the 3D view of v4");
    });
    held.step(1);
    expect(status).toHaveTextContent("Placing the pieces…");
    // the header names the version on screen, and its tools work
    expect(bar).toHaveTextContent("v3 (an older version)");
    expect(screen.getByRole("application", { name: "3D view of v3" })).toBeInTheDocument();
    const before = viewer()?.getCamera();
    expect(screen.getByRole("button", { name: "Top-down" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Turn left (←)" }));
    expect(viewer()?.getCamera().bearing).not.toBe(before?.bearing);

    // stopped: the old map stays, and the strip says which one it is
    await userEvent.click(within(status).getByRole("button", { name: "Stop" }));
    await waitFor(() => {
      expect(status).toHaveTextContent("Stopped loading v4This is still v3.");
    });
    expect(bar).toHaveTextContent("v3 (an older version)");
    await userEvent.click(within(status).getByRole("button", { name: "Load v4" }));
    await waitFor(() => {
      expect(status).toHaveTextContent("Building the 3D view of v4");
    });
    held.fail("The 3D view didn't answer in time.");
    await waitFor(() => {
      expect(status).toHaveTextContent(
        "v4 couldn't be loaded in 3DThis is still v3.DetailsThe 3D view didn't answer in time.",
      );
    });
    await userEvent.click(within(status).getByRole("button", { name: "Try again" }));
    held.release();
    await waitFor(() => {
      expect(bar).toHaveTextContent("v4 as TaleSpire will get it");
    });
    expect(status).not.toHaveTextContent("v3");
    expect(held.asked).toEqual([3, 4, 4, 4]);
  });

  it("names the version drawn, also when another is asked for before a new one's first picture", async () => {
    await openAbbey();
    const held = await heldSource();
    let holding = false;
    let waiting = 0;
    // v4's pieces do not come: its header is here, and its first picture waits for them for a moment
    const slow: SceneSource = {
      ...held.source,
      chunks: (id, ids) => {
        if (!holding) return held.source.chunks(id, ids);
        waiting++;
        return new Promise(() => undefined);
      },
    };
    const backend = fakeBackend();
    const at = (version: number) => (
      <View3dStage plan={plan} version={version} source={slow} createBackend={() => backend} />
    );
    const { rerender } = render(at(3));
    held.release();
    await ready(backend);
    const bar = screen.getByRole("toolbar", { name: "3D view" });
    const status = screen.getByRole("status", { name: "3D view status" });

    holding = true;
    rerender(at(4));
    held.release();
    await waitFor(() => {
      expect(waiting).toBeGreaterThan(0);
    });
    expect(bar).toHaveTextContent("v3 (an older version)");
    rerender(at(3));
    await waitFor(
      () => {
        expect(screen.getByRole("application", { name: "3D view of v4" })).toBeInTheDocument();
      },
      { timeout: 5000 },
    );
    expect(bar).toHaveTextContent("v4");
    expect(bar).not.toHaveTextContent("v3");
    expect(status).toHaveTextContent("Building the 3D view of v3");
    holding = false;
    held.release();
    await waitFor(() => {
      expect(bar).toHaveTextContent("v3 as TaleSpire will get it");
    });
    expect(status).not.toHaveTextContent("Building");
  });

  it("follows the 3D detail setting at once: Low draws far parts as blocks, and says so with the way back", async () => {
    await openAbbey();
    await useSettings.getState().load();
    // (jsdom lays nothing out: how much of a tile can be made out needs a window's size)
    const size = [
      vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1400),
      vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(900),
    ];
    onTestFinished(() => {
      for (const s of size) s.mockRestore();
    });
    const backend = fakeBackend();
    // a town far larger than Low's distance, with real shapes, and more than Automatic's least step has room for
    const { pieces, levels } = townPieces({ side: 384 });
    const town = await assembleScene("build", pieces, levels, syntheticLookup, syntheticMeshSource());
    const memory = memorySceneSource(new Map([["b", town]]));
    const source: SceneSource = { ...memory, open: () => memory.open({ buildId: "b" }) };
    render(<View3dStage plan={plan} version={1} source={source} createBackend={() => backend} />);
    await ready(backend);
    const status = screen.getByRole("status", { name: "3D view status" });
    await waitFor(() => {
      expect(viewer()?.stats().lodChunks[0]).toBeGreaterThan(0);
    });
    expect(viewer()?.stats().lodChunks.slice(1)).toEqual([0, 0]);
    expect(status).not.toHaveTextContent(/far parts/i);
    await act(() => useSettings.getState().update({ ui: { view3dDetail: "low" } }));
    await waitFor(() => {
      expect(viewer()?.stats().lodChunks[0]).toBe(0);
    });
    await waitFor(() => {
      expect(status).toHaveTextContent("3D detail is set to Low, so far parts are plain blocks.");
    });
    await userEvent.click(within(status).getByRole("button", { name: "Change in Settings" }));
    expect(useApp.getState().settingsOpen).toBe("ai");
    // Automatic on a card that is far too slow draws blocks too, on a map of any size: it says so without a cause
    backend.cardMs = (list) => list.triangles / 1000;
    await act(() => useSettings.getState().update({ ui: { view3dDetail: "auto" } }));
    await waitFor(
      () => {
        viewer()?.orbit(1, 0);
        expect(status).toHaveTextContent("Far parts are simplified to keep the 3D view smooth.");
      },
      { timeout: 10_000 },
    );
    await act(() => useSettings.getState().update({ ui: { view3dDetail: "high" } }));
    await waitFor(() => {
      expect(viewer()?.stats().lodChunks.slice(1)).toEqual([0, 0]);
    });
    expect(status).not.toHaveTextContent(/far parts/i);
  });

  it("without 3D on this PC shows a still picture, in plain words", async () => {
    await openAbbey();
    // jsdom has no WebGL: the canvas cannot start, so the tab asks main for a picture
    render(<View3dStage plan={plan} version={4} />);
    expect(await screen.findByText(/graphics card can't show the 3D view on this PC/)).toBeInTheDocument();
    const img = await screen.findByRole("img", {}, { timeout: 5000 });
    expect(img.getAttribute("src")).toMatch(/^blob:/);
    expect(img).toHaveAttribute("alt", expect.stringMatching(/./));
    expect(screen.getByRole("button", { name: "Hide roofs" })).toBeDisabled();
    expect(screen.queryByRole("complementary", { name: "Colour key" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Move the view" })).toBeNull();
  });

  it("the colour key lists the kinds on this map and hides one; the status line says what is hidden", async () => {
    await openAbbey();
    const backend = fakeBackend();
    render(<View3dStage plan={plan} version={4} createBackend={() => backend} />);
    await ready(backend);
    const key = screen.getByRole("complementary", { name: "Colour key" });
    const wall = await within(key).findByRole("checkbox", { name: /Wall/ });
    expect(wall).toBeChecked();
    // the crypt has no roofs, alignment markers aside: nothing it does not have is listed
    expect(within(key).queryByRole("checkbox", { name: /Unknown piece/ })).toBeNull();
    await userEvent.click(wall);
    expect(wall).not.toBeChecked();
    expect(useView3d.getState().hiddenClasses).toEqual(["wall"]);
    await waitFor(() => {
      expect(masks(backend)?.classMask ?? 0).not.toBe(0);
    });
    const status = screen.getByRole("status", { name: "3D view status" });
    expect(status).toHaveTextContent("Hidden: wall.");
    await userEvent.click(within(status).getByRole("button", { name: "Show everything" }));
    expect(useView3d.getState().hiddenClasses).toEqual([]);
    await waitFor(() => {
      expect(masks(backend)?.classMask).toBe(0);
    });
    // a map without roofs: nothing to hide
    expect(screen.getByRole("button", { name: "Hide roofs" })).toBeDisabled();
    // collapsing the key leaves a rail that opens it again
    await userEvent.click(within(key).getByRole("button", { name: /Collapse colour key/ }));
    await userEvent.click(screen.getByRole("button", { name: /Show colour key/ }));
    expect(screen.getByRole("complementary", { name: "Colour key" })).toBeInTheDocument();
  });

  it("shows up to a level: the levels above are hidden, framed, and named in the status line", async () => {
    await openAbbey();
    const backend = fakeBackend();
    render(<View3dStage plan={plan} version={4} createBackend={() => backend} />);
    await ready(backend);
    if (plan.levels.length < 2) throw new Error("the fixture has two levels");
    const byElevation = [...plan.levels].sort((a, b) => a.elevation - b.elevation);
    const lowest = byElevation[0];
    const upper = byElevation[1];
    if (!lowest || !upper) throw new Error("two levels");
    const before = viewer()?.getCamera();
    act(() => {
      useView3d.getState().setCutLevel(lowest.id);
    });
    await waitFor(() => {
      expect([...(masks(backend)?.levelShown ?? [])]).toEqual([1, 0]);
    });
    await waitFor(() => {
      expect(viewer()?.getCamera()).not.toEqual(before);
    });
    expect(screen.getByRole("status", { name: "3D view status" })).toHaveTextContent(upper.name);
    act(() => {
      useView3d.getState().setCutLevel(null);
    });
    await waitFor(() => {
      expect([...(masks(backend)?.levelShown ?? [])]).toEqual([1, 1]);
    });
  });

  it("the move buttons and the toolbar move the camera", async () => {
    await openAbbey();
    const backend = fakeBackend();
    render(<View3dStage plan={plan} version={4} createBackend={() => backend} />);
    await ready(backend);
    const cam = () => viewer()?.getCamera();
    const nav = screen.getByRole("group", { name: "Move the view" });
    const c0 = cam();
    await userEvent.click(within(nav).getByRole("button", { name: "Zoom in (+)" }));
    expect(cam()?.distance).toBeLessThan(c0?.distance ?? 0);
    const c1 = cam();
    await userEvent.click(within(nav).getByRole("button", { name: "Turn left (←)" }));
    expect(cam()?.bearing).not.toBe(c1?.bearing);
    await userEvent.click(screen.getByRole("button", { name: "Top-down" }));
    await userEvent.click(screen.getByRole("button", { name: "Frame all" }));
  });
});

describe("roofs and cut height", () => {
  // jsdom lays nothing out: give the viewer a real size, so it wants (and loads) the town's pieces
  beforeEach(() => {
    const w = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    const h = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    return () => {
      w.mockRestore();
      h.mockRestore();
    };
  });

  it("hides the roofs (button and colour key agree) and then offers a cut height", async () => {
    await openAbbey();
    // the synthetic town, every storey on one level: a level taller than a storey and its roof
    const { pieces, levels } = townPieces({ side: 64, levels: 3 });
    for (const p of pieces) p.levelId = "l0";
    const town = await assembleScene(
      "build",
      pieces,
      levels.slice(0, 1),
      syntheticLookup,
      syntheticMeshSource(),
    );
    const mem = memorySceneSource(new Map([["town", town]]));
    const source: SceneSource = { ...mem, open: () => mem.open({ buildId: "town" }) };
    const backend = fakeBackend();
    render(<View3dStage plan={plan} version={4} source={source} createBackend={() => backend} />);
    await ready(backend);
    const roofs = screen.getByRole("button", { name: "Hide roofs" });
    await waitFor(() => {
      expect(roofs).toBeEnabled();
    });
    expect(roofs).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(roofs);
    expect(roofs).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => {
      expect(masks(backend)?.hideRoofs).toBe(true);
    });
    const key = screen.getByRole("complementary", { name: "Colour key" });
    const roofRow = within(key).getByRole("checkbox", { name: /Roof/ });
    expect(roofRow).not.toBeChecked();
    expect(screen.getByRole("status", { name: "3D view status" })).toHaveTextContent("Hidden: roofs.");
    // the town's top level is three storeys tall: a cut height is offered once the roofs are off
    const slider = screen.getByRole("slider", { name: /Cut height/ });
    expect(slider).toHaveAttribute("aria-valuetext", "Off");
    fireEvent.change(slider, { target: { value: String(Number(slider.getAttribute("min"))) } });
    expect(useView3d.getState().cutHeight).not.toBeNull();
    await waitFor(() => {
      expect(Number.isFinite(masks(backend)?.cutHeight ?? Infinity)).toBe(true);
    });
    await userEvent.click(roofRow);
    expect(roofs).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("slider", { name: /Cut height/ })).toBeNull();
    await waitFor(() => {
      expect(masks(backend)?.cutHeight).toBe(Infinity);
    });
  });
});

describe("the clicked piece", () => {
  const pickIn = (p: MapPlan, over: Partial<PickInfo> = {}): PickInfo => {
    const level = p.levels[0];
    const room = level?.areas.find((a) => a.name !== undefined);
    if (!level || !room) throw new Error("the fixture has a named room");
    return {
      id: 1,
      name: "iron_door_02",
      meshKey: "box:x",
      colourClass: "opening",
      classLabel: "Door, window, gate",
      levelId: level.id,
      levelIndex: 0,
      levelName: level.name,
      layer: "site",
      elementId: room.id,
      role: "opening",
      cell: [level.bounds.x + 7, level.bounds.y + 11],
      stand: "box",
      point: { x: 0, y: 0, z: 0 },
      box: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
      ...over,
    };
  };

  it("says its kind, name, level, room and square", async () => {
    await openAbbey();
    const level = plan.levels[0];
    const room = level?.areas.find((a) => a.name !== undefined);
    let cleared = false;
    render(
      <Readout
        plan={plan}
        pick={pickIn(plan)}
        allBoxes={false}
        onClear={() => {
          cleared = true;
        }}
      />,
    );
    const r = screen.getByRole("region", { name: "Selected piece" });
    // the kind as the colour key names it, and the piece's name in words
    expect(r).toHaveTextContent("Door, window, gate");
    expect(r).toHaveTextContent("Iron door");
    expect(r).not.toHaveTextContent("iron_door");
    expect(r).toHaveTextContent(
      `${levelShort(plan, level?.id ?? "")} ${level?.name ?? ""} · ${room?.name ?? ""} · square H12`,
    );
    expect(r).toHaveTextContent("Shown as a box of its real size");
    await userEvent.click(screen.getByRole("button", { name: "Clear (Esc)" }));
    expect(cleared).toBe(true);
  });

  it("says nothing about boxes when every piece is one", async () => {
    await openAbbey();
    render(<Readout plan={plan} pick={pickIn(plan)} allBoxes onClear={() => undefined} />);
    expect(screen.getByRole("region", { name: "Selected piece" })).not.toHaveTextContent("Shown as a box");
  });

  it("Show on map selects its room on the Map; Mention in chat puts the room in the composer", async () => {
    await openAbbey();
    await openProject(abbeyPath);
    const pick = pickIn(plan);
    useMap.getState().setTab("3d");
    useChat.getState().clearRefs();
    render(<Readout plan={plan} pick={pick} allBoxes={false} onClear={() => undefined} />);
    await userEvent.click(screen.getByRole("button", { name: "Mention in chat" }));
    expect(useChat.getState().refs.map((r) => r.id)).toEqual([pick.elementId]);
    await userEvent.click(screen.getByRole("button", { name: "Show on map" }));
    expect(useMap.getState().tab).toBe("map");
    expect(useMap.getState().levelId).toBe(pick.levelId);
    expect(useMap.getState().sel.areaIds).toEqual([pick.elementId]);
  });

  it("a piece of no named element is mentioned by its kind and square", async () => {
    await openAbbey();
    useChat.getState().setDraft("");
    useChat.getState().clearRefs();
    render(
      <Readout
        plan={plan}
        pick={pickIn(plan, { elementId: null, role: "floor", colourClass: "floor", classLabel: "Floor" })}
        allBoxes={false}
        onClear={() => undefined}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Mention in chat" }));
    expect(useChat.getState().refs).toEqual([]);
    expect(useChat.getState().draft).toMatch(/^the floor at L\d square H12: $/);
  });

  it("a piece on a building's storey is mentioned on its plan level as that storey of the building", async () => {
    await openAbbey();
    useChat.getState().setDraft("");
    useChat.getState().clearRefs();
    const [first, ...rest] = plan.levels;
    if (!first) throw new Error("the fixture has levels");
    // a building whose footprint holds the picked cell, and a piece on its storey 1 (a level the plan does not have)
    const inn = { id: "inn", kind: "building", style: "cottage" } as const;
    const withInn = {
      ...plan,
      levels: [
        {
          ...first,
          structures: [
            { ...inn, wings: [{ x: first.bounds.x + 5, y: first.bounds.y + 9, w: 5, h: 5 }] },
          ] as never,
        },
        ...rest,
      ],
    } as MapPlan;
    render(
      <Readout
        plan={withInn}
        pick={pickIn(withInn, {
          levelId: `${first.id}~s1`,
          levelName: `${first.name}, storey 1`,
          elementId: "inn~s1room1",
          role: "floor",
          colourClass: "floor",
          classLabel: "Floor",
        })}
        allBoxes={false}
        onClear={() => undefined}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Mention in chat" }));
    expect(useChat.getState().refs).toEqual([]);
    expect(useChat.getState().draft).toMatch(/^the floor at L\d \(storey 1 of building inn\) square H12: $/);
    expect(useChat.getState().draft).not.toContain("~");
  });
});

function Keys() {
  useShortcuts();
  return null;
}

describe("close-ups in the 3D tab", () => {
  /** The fixture with a cart placed once and a statue not placed yet. */
  const withBuilt = (p: MapPlan): MapPlan => {
    const [first, ...rest] = p.levels;
    if (!first) throw new Error("the fixture has levels");
    return {
      ...p,
      assemblies: [
        { id: "cart", name: "Cart", pieces: {}, parts: [] },
        { id: "statue", name: "Statue", pieces: {}, parts: [] },
      ],
      levels: [{ ...first, stamps: [{ id: "cart_1", assembly: "cart", at: [2, 2], rot: 0 }] }, ...rest],
    };
  };

  it("offers each placement and each design not placed, and asks main for the one picked over the canvas", async () => {
    await openAbbey();
    const asked: string[] = [];
    const real = (await import("../../bridge/client")).bridge();
    setBridge({
      ...real,
      invoke: (channel: string, req: unknown) => {
        if (channel === "view3d:shot") asked.push((req as { shot: string }).shot);
        return real.invoke(channel as never, req as never);
      },
    } as typeof real);
    render(<View3dStage plan={withBuilt(plan)} version={4} />);
    const pick = screen.getByRole("combobox", { name: "Close-up" });
    expect(
      within(pick)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["No close-up", "Cart (cart_1)", "Statue (not placed)"]);
    await userEvent.selectOptions(pick, "Cart (cart_1)");
    const region = await screen.findByRole("region", { name: "Close-up" });
    await waitFor(() => {
      expect(asked).toContain("close:cart_1");
    });
    // (the fake main has no such placement in its build: the failure names the thing as the GM picked it)
    const alert = await within(region).findByRole("alert");
    expect(alert).toHaveTextContent("Cart (cart_1)");
    expect(alert.textContent).not.toContain("close:cart_1");
    await userEvent.click(within(region).getByRole("button", { name: "Back to the 3D view" }));
    expect(screen.queryByRole("region", { name: "Close-up" })).toBeNull();
    expect(pick).toHaveValue("");
  });

  it("a map with nothing built from pieces has no close-up control", async () => {
    await openAbbey();
    render(<View3dStage plan={plan} version={4} />);
    expect(screen.queryByRole("combobox", { name: "Close-up" })).toBeNull();
  });
});

describe("the stage's 3D tab", () => {
  it("sits between Map and Build, opens with Ctrl+3, and leaves Build as it was", async () => {
    await openAbbey();
    await openProject(abbeyPath);
    const approved = useProject.getState().snap?.approvedVersion !== null;
    const ctrl3 = COMMANDS.find((c) => c.keys === "Ctrl+3");
    expect(ctrl3?.enabled?.()).toBe(true);
    act(() => {
      ctrl3?.run();
    });
    expect(useMap.getState().tab).toBe("3d");
    render(<Stage />);
    const tabs = within(screen.getByRole("tablist", { name: "Stage" })).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Map", "3D", "Build"]);
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveAttribute("title", "The map in 3D, as TaleSpire will get it (Ctrl+3)");
    expect(tabs[2]).toHaveAttribute("aria-disabled", String(!approved));
    expect(screen.getByRole("toolbar", { name: "3D view" })).toBeInTheDocument();
    // the status bar's main action is still there
    expect(
      screen.getByRole("button", { name: /Approve plan v|Build for TaleSpire|Open build/ }),
    ).toBeInTheDocument();
  });

  it("its level tabs are the one 'show up to' control, and PgUp/PgDn, Alt+n and R work on it", async () => {
    await openAbbey();
    await openProject(abbeyPath);
    act(() => {
      useApp.getState().setRoute("workspace");
      useMap.getState().setTab("3d");
    });
    render(
      <>
        <Keys />
        <Stage />
      </>,
    );
    const ordered = orderedLevels(plan);
    const levels = screen.getByRole("tablist", { name: "Levels shown in 3D" });
    const tabs = within(levels).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual([
      "All levels",
      ...ordered.map((l, i) => `L${String(i + 1)}${l.name}`),
    ]);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("combobox")).toBeNull();
    const second = ordered[1];
    if (!second) throw new Error("two levels");
    await userEvent.click(tabs[2] as HTMLElement);
    expect(useView3d.getState().cutLevelId).toBe(second.id);
    expect(useMap.getState().levelId).toBe(second.id);
    expect(within(levels).getAllByRole("tab")[2]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(window, { key: "PageUp" });
    expect(useView3d.getState().cutLevelId).toBe(ordered[0]?.id);
    fireEvent.keyDown(window, { key: "PageUp" });
    expect(useView3d.getState().cutLevelId).toBeNull();
    fireEvent.keyDown(window, { key: "PageDown" });
    expect(useView3d.getState().cutLevelId).toBe(ordered[0]?.id);
    fireEvent.keyDown(window, { key: "2", altKey: true });
    expect(useView3d.getState().cutLevelId).toBe(second.id);
    fireEvent.keyDown(window, { key: "r" });
    expect(useView3d.getState().roofsHidden).toBe(true);
    fireEvent.keyDown(window, { key: "r" });
    expect(useView3d.getState().roofsHidden).toBe(false);
    // the Map tab keeps its own level tabs
    act(() => {
      useMap.getState().setTab("map");
    });
    expect(screen.getByRole("tablist", { name: "Levels" })).toBeInTheDocument();
  });
});

describe("the colours of the 3D view", () => {
  it("opens in real colours; By kind swaps the same scene in place, and the key shows colours only by kind", async () => {
    await openAbbey();
    const { pieces, levels } = townPieces({ side: 32, levels: 1 });
    for (const p of pieces) p.levelId = "l0";
    const kind = await assembleScene("build", pieces, levels, syntheticLookup, syntheticMeshSource());
    const colour = await assembleScene("build", pieces, levels, syntheticLookup, colouredSource(), {
      colour: "true",
    });
    const mem = memorySceneSource(new Map([["town", { kind, colour }]]));
    const asked: boolean[] = [];
    const source: SceneSource = {
      ...mem,
      open: (t) => {
        asked.push(t.colour === true);
        return mem.open({ buildId: "town", ...(t.colour === true ? { colour: true } : {}) });
      },
    };
    const backend = fakeBackend();
    render(<View3dStage plan={plan} version={4} source={source} createBackend={() => backend} />);
    await ready(backend);
    const group = screen.getByRole("radiogroup", { name: "Piece colours" });
    const real = within(group).getByRole("radio", { name: "Real colours" });
    const byKind = within(group).getByRole("radio", { name: "By kind" });
    // the default: real colours, asked of main on the first open, drawn with the meshes' own colours
    expect(real).toBeChecked();
    expect(byKind).not.toBeChecked();
    expect(asked).toEqual([true]);
    // the scene drawn is the colour one: its meshes carry 4 bytes of colour per vertex
    const h0 = viewer()?.header;
    // (the synthetic town's stand-ins have no colours: they are counted)
    expect(h0?.trueColour?.fallbackPieces).toBe(h0?.counts.boxes);
    expect(h0?.counts.boxes).toBeLessThan(h0?.counts.instances ?? 0);
    const ms = await source.meshes(
      h0?.sceneId ?? "",
      (h0?.meshes ?? []).map((m) => m.key),
    );
    expect(ms.meshes.length).toBeGreaterThan(0);
    // a game mesh with 4 bytes per vertex; a stand-in box with none (it draws its class colour)
    for (const m of ms.meshes)
      expect(m.colour?.length).toBe(m.key.startsWith("box:") ? undefined : (m.positions.length / 3) * 4);
    expect(ms.meshes.some((m) => m.colour !== undefined)).toBe(true);
    expect(backend.last.uniforms?.trueColour).toBe(true);
    const kinds = screen.getByRole("complementary", { name: "Kinds of piece" });
    await waitFor(() => {
      expect(within(kinds).getByText("Wall", { exact: true })).toBeInTheDocument();
    });
    expect(kinds.querySelector(".v3sw")).toBeNull();
    expect(kinds).toHaveTextContent("Untick a kind of piece to hide it.");
    const hint = screen.getByRole("region", { name: "About the 3D view" });
    expect(hint).toHaveTextContent("in its real colours from the game");
    // hiding a kind still works in real colours
    await userEvent.click(within(kinds).getByText("Wall", { exact: true }));
    expect(useView3d.getState().hiddenClasses).toContain("wall");
    const cam = viewer()?.getCamera();

    // By kind: the same target opened again in place (the camera stays), the key with its swatches
    await userEvent.click(byKind);
    expect(byKind).toBeChecked();
    expect(useView3d.getState().realColours).toBe(false);
    await waitFor(() => {
      expect(screen.getByRole("complementary", { name: "Colour key" })).toBeInTheDocument();
    });
    expect(asked).toEqual([true, false]);
    expect(backend.last.uniforms?.trueColour).toBe(false);
    await waitFor(() => {
      expect(screen.getByRole("complementary", { name: "Colour key" }).querySelector(".v3sw")).not.toBeNull();
    });
    expect(viewer()?.getCamera()).toEqual(cam);
    expect(useView3d.getState().hiddenClasses).toContain("wall");

    // the arrow keys move the choice, as the app's other segmented choices do
    byKind.focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(real).toBeChecked();
    expect(real).toHaveFocus();
    expect(real).toHaveAttribute("tabindex", "0");
    expect(byKind).toHaveAttribute("tabindex", "-1");
    await waitFor(() => {
      expect(backend.last.uniforms?.trueColour).toBe(true);
    });
    expect(asked).toEqual([true, false, true]);
    // the rest of a radio group's keys: Down and Up move (and wrap), End and Home go to the last and the first
    await userEvent.keyboard("{ArrowDown}");
    expect(byKind).toBeChecked();
    expect(byKind).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(real).toBeChecked();
    await userEvent.keyboard("{End}");
    expect(byKind).toBeChecked();
    expect(byKind).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(real).toBeChecked();
    await userEvent.keyboard("{End}");
    await userEvent.keyboard("{Home}");
    expect(real).toBeChecked();
    expect(real).toHaveFocus();
  });

  it("without TaleSpire one note says it, and the switch shows the colours drawn: by kind", async () => {
    await openAbbey();
    const backend = fakeBackend();
    render(<View3dStage plan={plan} version={4} createBackend={() => backend} />);
    await ready(backend);
    const status = screen.getByRole("status", { name: "3D view status" });
    await waitFor(() => {
      expect(status).toHaveTextContent(/plain box of its real size, coloured by kind/);
    });
    expect(status).not.toHaveTextContent(/real colours/i);
    expect(screen.getByRole("radio", { name: "By kind" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Real colours" })).toBeDisabled();
    // the GM's choice is kept for a map that has them
    expect(useView3d.getState().realColours).toBe(true);
    // drawn by kind, so the key is the colour key with its swatches
    await waitFor(() => {
      expect(screen.getByRole("complementary", { name: "Colour key" }).querySelector(".v3sw")).not.toBeNull();
    });
  });

  it("the choice lasts the session: another project keeps it, nothing is saved", () => {
    expect(useView3d.getState().realColours).toBe(true);
    useView3d.getState().setRealColours(false);
    useView3d.getState().resetView(); // a project opens
    expect(useView3d.getState().realColours).toBe(false);
  });
});

describe("the colours note", () => {
  const header = (o: Partial<SceneHeader>): SceneHeader =>
    ({
      pendingDetail: 0,
      counts: { instances: 10, boxes: 0, triangles: 0 },
      boxes: { pieces: 0, reasons: [], note: "" },
      ...o,
    }) as unknown as SceneHeader;

  it("says what real colours could not show, and nothing when every piece is in its own colours", () => {
    const tc = (fallbackPieces: number) => ({
      fallbackPieces,
      waterSheets: 0,
      note: `${String(fallbackPieces)} by kind.`,
    });
    expect(coloursNote(header({ trueColour: tc(0) }), true)).toBeNull();
    expect(coloursNote(header({}), false)).toBeNull();
    expect(coloursNote(header({ trueColour: tc(3) }), true)?.text).toBe("3 by kind.");
    expect(coloursNote(header({ trueColour: tc(10), pendingDetail: 10 }), true)).toMatchObject({
      busy: true,
    });
    expect(coloursNote(header({ trueColour: tc(10) }), true)?.text).toMatch(/couldn't be read/);
    // the scene drawn is not in the colours chosen yet
    expect(coloursNote(header({}), true)?.text).toBe("Switching to real colours…");
    expect(coloursNote(header({ trueColour: tc(0) }), false)?.text).toBe("Switching to colours by kind…");
  });

  it("leaves a scene of boxes to the boxes note, and knows when there are no real colours to choose", () => {
    const boxes: SceneHeader["boxes"] = { pieces: 10, kinds: 1, reasons: [], note: "" };
    const unread = { fallbackPieces: 10, waterSheets: 0, note: "" };
    expect(coloursNote(header({ boxes }), true)).toBeNull();
    expect(coloursNote(header({ boxes, trueColour: unread }), true)).toBeNull();
    expect(onlyByKind(header({ boxes }))).toBe(true);
    expect(onlyByKind(header({ trueColour: unread }))).toBe(true);
    // still being read, or some of them there: the choice stands
    expect(onlyByKind(header({ boxes, pendingDetail: 10 }))).toBe(false);
    expect(onlyByKind(header({ trueColour: { ...unread, fallbackPieces: 3 } }))).toBe(false);
    expect(onlyByKind(header({}))).toBe(false);
  });
});

describe("the boxes note", () => {
  const header = (pendingDetail: number): SceneHeader =>
    ({
      pendingDetail,
      boxes: { pieces: 4, reasons: [{ reason: "not-read-yet", pieces: 4 }], note: "4 pieces are boxes." },
    }) as unknown as SceneHeader;

  it("says 'reading' only while main reads: pieces it already tried and could not read are plain boxes", () => {
    expect(boxesNote(header(4), () => undefined, false)?.id).toBe("reading");
    expect(boxesNote(header(0), () => undefined, false)).toMatchObject({
      id: "boxes",
      text: "4 pieces are boxes.",
    });
  });
});
