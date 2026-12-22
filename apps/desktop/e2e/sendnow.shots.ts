/**
 * Pictures of "Send now": the composer and the queue while Claude works, the message on its way, and the chat after it.
 * A camera, not a test (like uxpass.shots.ts): run `npm run capture:ux -w @slabyrinth/desktop -- sendnow`. Output:
 * docs/internal/v080/p2d-shots/ (git-ignored). The run is played into the window by hand, so main has no turn to stop
 * and "Sending…" stands still for the camera; the chat afterwards is the real engine's.
 */
import { mkdirSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserWindow } from "electron";
import { expect, test, type Page } from "@playwright/test";
import type { ChatEvent } from "../src/shared/ipc";
import { cleanRun, finishSetup, launch, newRun, type Run } from "./helpers";

const outDir = fileURLToPath(new URL("../../../docs/internal/v080/p2d-shots/", import.meta.url));
mkdirSync(outDir, { recursive: true });

const SIZES = [
  { name: "1280x800", width: 1280, height: 800 },
  { name: "960x600", width: 960, height: 600 },
];

async function shoot(page: Page, name: string): Promise<void> {
  for (const theme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(outDir, `${name}-${size.name}-${theme}.png`) });
    }
  }
  await page.setViewportSize(SIZES[0] as { width: number; height: number });
}

const asks = "I can take the hall out to the abbey's north wall. Shall I make it 12 squares wide?";
let run: Run;
test.afterEach(() => {
  cleanRun(run);
});

test("on its way", async () => {
  run = newRun("slabyrinth-sendnow-shots-", []);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(SIZES[0] as { width: number; height: number });
    await finishSetup(page);
    // (the new map arrives a moment after the setup has closed)
    await page.waitForTimeout(2000);
    const window = await app.browserWindow(page);
    const by = { providerId: "anthropic", modelId: "claude-sonnet-5-6" };
    const events: ChatEvent[] = [
      { type: "turn_started", turnId: "shots", selection: { ...by, effort: "medium" } },
      {
        type: "item_appended",
        turnId: "shots",
        item: { type: "user", id: "u", text: "Make the hall bigger", createdAt: new Date().toISOString() },
      },
      { type: "step_started", turnId: "shots", step: 0, servedBy: by },
      { type: "text_delta", turnId: "shots", step: 0, text: asks },
    ];
    await window.evaluate((w: BrowserWindow, list) => {
      for (const e of list) w.webContents.send("chat:event", e);
    }, events);
    const composer = page.getByLabel("Message Slabyrinth");
    await shoot(page, "1-empty-box");
    await composer.fill("yes, but smaller");
    await shoot(page, "2-typed");
    for (const text of [
      "Add a balcony over the nave",
      "Light the braziers in the hall, all of them, and the two by the door",
    ]) {
      await composer.fill(text);
      await composer.press("Enter");
    }
    await composer.fill("yes, but smaller");
    await shoot(page, "3-typed-and-queued");
    await page.getByRole("button", { name: "Send queued message 2 now" }).hover();
    await shoot(page, "4-row-hovered");
    await page.getByRole("button", { name: "Send now (Ctrl+Enter)" }).click();
    await expect(page.getByText("Sending…")).toBeVisible();
    await shoot(page, "5-typed-on-its-way");
  } finally {
    await app.close();
  }
});

test("a queued one on its way", async () => {
  run = newRun("slabyrinth-sendnow-shots-", []);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(SIZES[0] as { width: number; height: number });
    await finishSetup(page);
    await page.waitForTimeout(2000);
    const window = await app.browserWindow(page);
    const started: ChatEvent = {
      type: "turn_started",
      turnId: "shots",
      selection: { providerId: "anthropic", modelId: "claude-sonnet-5-6", effort: "medium" },
    };
    await window.evaluate((w: BrowserWindow, e) => {
      w.webContents.send("chat:event", e);
    }, started);
    const composer = page.getByLabel("Message Slabyrinth");
    for (const text of ["Add a balcony over the nave", "Light the braziers", "A stair down to the cistern"]) {
      await composer.fill(text);
      await composer.press("Enter");
    }
    await page.getByRole("button", { name: "Send queued message 2 now" }).click();
    await shoot(page, "6-queued-on-its-way");
  } finally {
    await app.close();
  }
});

test("afterwards", async () => {
  const usage = { inputTokens: 9000, outputTokens: 400, cacheReadTokens: 0, cacheWriteTokens: 0 };
  run = newRun("slabyrinth-sendnow-shots-", [
    { kind: "hang", usage, stream: [{ type: "text_delta", text: asks }] },
    { kind: "hang", usage, stream: [{ type: "thinking", title: "Measuring the hall" }] },
    { kind: "hang", usage, stream: [{ type: "thinking", title: "Choosing the braziers" }] },
  ]);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(SIZES[0] as { width: number; height: number });
    await finishSetup(page);
    await page.waitForTimeout(1000);
    const composer = page.getByLabel("Message Slabyrinth");
    await composer.fill("Make the hall bigger");
    await composer.press("Enter");
    await expect(page.getByText(asks)).toBeVisible();
    await composer.fill("Add a balcony over the nave");
    await composer.press("Enter");
    await composer.fill("yes, but smaller");
    await composer.press("Control+Enter");
    await expect(page.locator(".working")).toContainText("Measuring the hall");
    await shoot(page, "7-after-words");
    await composer.fill("and light the braziers");
    await composer.press("Control+Enter");
    await expect(page.locator(".working")).toContainText("Choosing the braziers");
    await shoot(page, "8-after-a-thought");
    await page.getByRole("button", { name: "Stop (Esc)" }).click();
    await expect(page.getByText("Queue paused", { exact: true })).toBeVisible();
    await shoot(page, "9-stopped");
  } finally {
    await app.close();
  }
});
