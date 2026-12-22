import { describe, expect, it, vi } from "vitest";
import { memoryLogger } from "../logger";
import { outsideWorld } from "./outsideWorld";

const showSaveDialog = vi.hoisted(() =>
  vi.fn(() => Promise.resolve({ canceled: false, filePath: "/maps/Abbey.slabyrinth" })),
);
vi.mock("electron", () => ({ clipboard: {}, dialog: { showSaveDialog }, globalShortcut: {}, shell: {} }));

describe("the native dialogs", () => {
  it("the save dialog asks before a file is replaced, on Linux too", async () => {
    const world = outsideWorld({ safeMode: false, userData: "", logger: memoryLogger() }, () => null);
    const picked = await world.dialogs.saveFile({ title: "Save", defaultPath: "Abbey", filters: [] });
    expect(picked).toBe("/maps/Abbey.slabyrinth");
    expect(showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({ properties: ["showOverwriteConfirmation"] }),
    );
  });
});
