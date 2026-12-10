/**
 * The chat's measuring line in the real window, through the real preload: main's `meshes:info` handler answers as it
 * does while the measuring pass runs (the test window has no TaleSpire install, so the pass itself can't run here),
 * and main pushes `meshes:status` at each step. The line shows on the composer's rule, follows the parts, moves nothing
 * in the chat, and goes when the pass ends. Screenshots for the owner under docs/internal/renders/gen8-measuring-line/.
 */
import { mkdirSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type ElectronApplication } from "@playwright/test";
import type { MeshCacheInfo } from "../src/shared/ipc";
import { cleanRun, invoke, launch, newRun, type Run } from "./helpers";
import { UI_PLAN } from "./uiScript";

const outDir = fileURLToPath(new URL("../../../docs/internal/renders/gen8-measuring-line/", import.meta.url));
const usage = { inputTokens: 1000, outputTokens: 400, cacheReadTokens: 0, cacheWriteTokens: 0 };
const STEPS = [
  {
    kind: "reply",
    usage,
    parts: [
      {
        type: "tool_call",
        callId: "tc",
        name: "create_plan",
        input: { replace: false, summary: "First draft", changes: ["Two levels"], plan: UI_PLAN },
      },
    ],
  },
  { kind: "reply", usage, parts: [{ type: "text", text: "Here is a first draft of the crypt." }] },
];

/** main's sentence while the pass runs (meshService.ts measuringWords; conformance pins the fake's copy to it). */
const words = (where: string): string =>
  `Measuring TaleSpire's pieces for Claude's piece search (once after each game update): ${where}. Turning 3D off in Settings stops it.`;

/** Main answers meshes:info with `info` from now on and pushes meshes:status, as its mesh service does at each step. */
async function mainSays(app: ElectronApplication, info: MeshCacheInfo): Promise<void> {
  await app.evaluate(({ ipcMain, BrowserWindow }, i) => {
    ipcMain.removeHandler("meshes:info");
    ipcMain.handle("meshes:info", () => ({ ok: true, value: i }));
    BrowserWindow.getAllWindows()[0]?.webContents.send("meshes:status", {
      read: i.read,
      boxes: 0,
      extracting: i.extracting,
      bytes: 0,
    });
  }, info);
}

const reading = (where: string): MeshCacheInfo => ({
  state: "reading",
  read: 120,
  boxes: 0,
  extracting: true,
  bytes: 0,
  limitBytes: 512 * 1024 * 1024,
  message: words(where),
});

let run: Run;
test.beforeEach(() => {
  run = newRun("slabyrinth-e2e-measuring-", STEPS);
});
test.afterEach(() => {
  cleanRun(run);
});

test("the measuring line shows on the chat while the pass runs and goes when it ends", async () => {
  test.setTimeout(120_000);
  mkdirSync(outDir, { recursive: true });
  const { app, page } = await launch(run);
  try {
    const setup = page.getByRole("dialog", { name: "Welcome to Slabyrinth" });
    await setup.getByLabel("Anthropic API key").fill("sk-ant-e2e-test-0000000000000000");
    await setup.getByRole("button", { name: "Check key" }).click();
    await expect(setup.getByText(/Key works/)).toBeVisible({ timeout: 15_000 });
    await setup.getByRole("button", { name: "Next" }).click();
    await setup.getByRole("button", { name: "Continue without it" }).click({ timeout: 15_000 });
    await setup.getByRole("button", { name: "Start mapping" }).click();
    await expect(setup).toBeHidden();
    await expect.poll(async () => (await invoke(page, "project:snapshot", undefined)).ok).toBe(true);

    const composer = page.getByLabel("Message Slabyrinth");
    await composer.fill("A crypt under a ruined abbey");
    await composer.press("Enter");
    await expect(page.getByText("Here is a first draft of the crypt.")).toBeVisible({ timeout: 30_000 });
    await composer.focus();

    const line = page.getByTestId("measuring-line");
    await expect(line).toHaveCount(0);
    const chat = page.getByRole("complementary", { name: "Chat" });
    const before = await chat.locator(".thread").boundingBox();

    await mainSays(app, reading("reading, part 3 of 40"));
    await expect(line).toHaveText(/^Measuring TaleSpire's pieces: reading, part 3 of 40\./);
    await expect(line).toHaveAttribute("title", words("reading, part 3 of 40"));
    // nothing in the chat moved, and the composer kept the focus
    expect(await chat.locator(".thread").boundingBox()).toEqual(before);
    await expect(composer).toBeFocused();
    await page.screenshot({ path: path.join(outDir, "window.png"), animations: "disabled" });
    await chat.screenshot({ path: path.join(outDir, "chat.png"), animations: "disabled" });

    await mainSays(app, reading("measuring, part 7 of 9"));
    await expect(line).toHaveText(/^Measuring TaleSpire's pieces: measuring, part 7 of 9\./);

    await mainSays(app, {
      ...reading("x"),
      state: "ready",
      extracting: false,
      message: "1200 pieces read from TaleSpire. Kept on this PC only.",
    });
    await expect(line).toHaveCount(0);
    expect(await chat.locator(".thread").boundingBox()).toEqual(before);
  } finally {
    await app.close();
  }
});
