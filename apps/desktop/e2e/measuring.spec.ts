/**
 * The chat's measuring line in the real window, through the real preload: main's `meshes:info` handler answers as it
 * does while the measuring pass runs (the test window has no TaleSpire install, so the pass itself can't run here),
 * and main pushes `meshes:status` at each step. The line shows on the composer's rule, follows the parts, moves nothing
 * in the chat, and goes when the pass ends. Screenshots for the owner under docs/internal/renders/gen8-measuring-line/.
 */
import { mkdirSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { measuringWords, type FactsProgress } from "../src/main/services/meshes/meshWords";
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

/** Main's own sentence while the pass is at `p`. */
const words = (p: FactsProgress): string => measuringWords(p);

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

const reading = (p: FactsProgress): MeshCacheInfo => ({
  state: "reading",
  read: 120,
  boxes: 0,
  extracting: true,
  bytes: 0,
  limitBytes: 512 * 1024 * 1024,
  message: words(p),
});
const PART_3_OF_40: FactsProgress = { phase: "reading", unit: 3, units: 40 };

/** The line's later sentences that show (whole, on the line's row); the others are wrapped out of sight. */
async function restShown(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const line = document.querySelector<HTMLElement>(".measuring");
    if (!line) return [];
    const l = line.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>(".measuring__rest")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.top >= l.top && r.bottom <= l.bottom && r.right <= l.right;
      })
      .map((e) => e.textContent);
  });
}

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

    await mainSays(app, reading(PART_3_OF_40));
    await expect(line).toHaveText(/^Measuring TaleSpire's pieces: reading, part 3 of 40\./);
    await expect(line).toHaveAttribute("title", words(PART_3_OF_40));
    // nothing in the chat moved, and the composer kept the focus
    expect(await chat.locator(".thread").boundingBox()).toEqual(before);
    await expect(composer).toBeFocused();
    console.log(`measuring line at the default chat width: ${JSON.stringify(await restShown(page))}`);
    await page.screenshot({ path: path.join(outDir, "window.png"), animations: "disabled" });
    await chat.screenshot({ path: path.join(outDir, "chat.png"), animations: "disabled" });

    // the widest chat
    const resizer = page.getByRole("separator", { name: "Resize chat" });
    for (let i = 0; i < 8; i++) await resizer.press("ArrowRight");
    await expect(resizer).toHaveAttribute("aria-valuenow", "520");
    const wide = await chat.locator(".thread").boundingBox();
    console.log(`measuring line at the widest chat: ${JSON.stringify(await restShown(page))}`);
    await chat.screenshot({ path: path.join(outDir, "chat-wide.png"), animations: "disabled" });

    await mainSays(app, reading({ phase: "measuring", unit: 7, units: 9 }));
    await expect(line).toHaveText(/^Measuring TaleSpire's pieces: measuring, part 7 of 9\./);

    await mainSays(app, {
      ...reading(PART_3_OF_40),
      state: "ready",
      extracting: false,
      message: "1200 pieces read from TaleSpire. Kept on this PC only.",
    });
    await expect(line).toHaveCount(0);
    expect(await chat.locator(".thread").boundingBox()).toEqual(wide);
  } finally {
    await app.close();
  }
});
