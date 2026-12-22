/**
 * What a GM sees when a map can't be saved, through main's real project service and the window's real stores, title bar
 * and banners (liveApp.ts), on a disk that fails as the test says: "Saved" only when it is.
 */
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Banners } from "../renderer/app/Banners";
import { TitleBar } from "../renderer/app/TitleBar";
import { say, type ScriptedStep } from "../main/agent/testing/scriptedProvider";
import { useApp } from "../renderer/stores/app";
import { useProject } from "../renderer/stores/project";
import { draft } from "./innScript";
import { liveApp, type LiveApp } from "./liveApp";

const RETRY = 30;
const drawn: ScriptedStep[] = [
  { kind: "reply", parts: [draft] },
  { kind: "reply", parts: [say("There it is.")] },
];

let app: LiveApp | null = null;
afterEach(async () => {
  cleanup();
  await app?.close();
  app = null;
  useApp.setState({ toasts: [], route: "home" });
});

/** The app with a map that Claude draws while the disk fails (`fails` writes, or all of them until `well()`). */
async function drawOnBadDisk(fails = Infinity) {
  let left = 0;
  let bad = "";
  const started = await liveApp(drawn, undefined, undefined, {
    retryMs: RETRY,
    writeFile: async (file, data) => {
      if (left > 0 && file.startsWith(bad)) {
        left -= 1;
        throw Object.assign(new Error("made by the test"), { code: "EPERM" });
      }
      await fsp.writeFile(file, data);
    },
  });
  app = started;
  bad = path.join(started.dir, "Projects");
  render(
    <>
      <TitleBar />
      <Banners />
    </>,
  );
  expect(saveWord()).toBe("Saved");
  left = fails;
  await started.run("draw it");
  return {
    app: started,
    well: () => {
      left = 0;
    },
  };
}
const saveWord = (): string => document.querySelector(".saved")?.textContent ?? "";
const banner = (): HTMLElement | null => screen.queryByRole("alert");

describe("a map that can't be saved", () => {
  it("is not called saved; the banner says what to do, and goes once a later save works", async () => {
    const { well } = await drawOnBadDisk();
    await vi.waitFor(() => {
      expect(saveWord()).toBe("Couldn't save");
    });
    expect(banner()).toHaveTextContent(
      "Your last changes to \"Live\" aren't saved. Slabyrinth can't write to the map's file and keeps trying.",
    );
    well();
    await vi.waitFor(() => {
      expect(saveWord()).toBe("Saved");
    });
    expect(banner()).toBeNull();
  });

  it("a file held for a moment shows no banner at any time", async () => {
    const seen = new Set<string>();
    const watch = useProject.subscribe((s) => seen.add(s.saveState));
    await drawOnBadDisk(1);
    await vi.waitFor(() => {
      expect(saveWord()).toBe("Saved");
    });
    watch();
    expect(seen).not.toContain("failed");
  });

  it("'Save somewhere else' takes the map there, and the banner goes", async () => {
    const { app: live } = await drawOnBadDisk();
    const place = path.join(live.dir, "On another disk.slabyrinth");
    live.dialogs.next.saveFile = place;
    fireEvent.click(await screen.findByRole("button", { name: "Save somewhere else…" }));
    await vi.waitFor(() => {
      expect(saveWord()).toBe("Saved");
    });
    expect(banner()).toBeNull();
    expect(screen.getByRole("button", { name: "On another disk" })).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(useApp.getState().toasts).toMatchObject([{ lead: "Map saved.", body: place }]);
    });
    expect(await fsp.readFile(place, "utf8")).toContain('"head":1');
  });
});
