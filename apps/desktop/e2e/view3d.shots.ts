/**
 * Pictures of the 3D tab while a version loads (for the first time, and in place of the one on screen), when a load is
 * stopped and when it fails, dark and light, and of the "3D detail" setting. A camera, not a test (like
 * uxpass.shots.ts): run `npm run capture:ux -w @slabyrinth/desktop -- view3d`. Output: docs/internal/v080/v1-shots/
 * and v3-shots/ (git-ignored). The real engine and window with the scripted provider; main's answer to view3d:open is held here so the camera has time.
 */
import { mkdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { cleanRun, finishSetup, launch, newRun, type Run } from "./helpers";

const outDir = fileURLToPath(new URL("../../../docs/internal/v080/v1-shots/", import.meta.url));
const v3Dir = fileURLToPath(new URL("../../../docs/internal/v080/v3-shots/", import.meta.url));
for (const dir of [outDir, v3Dir]) mkdirSync(dir, { recursive: true });

const usage = { inputTokens: 1000, outputTokens: 400, cacheReadTokens: 0, cacheWriteTokens: 0 };
const say = (text: string) => ({ kind: "reply", usage, parts: [{ type: "text", text }] });
const town = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL("../../../packages/core/test/fixtures/plans/two-quarters-v1.json", import.meta.url),
    ),
    "utf8",
  ),
) as Record<string, unknown>;
const planCall = (callId: string, seed: number, replace: boolean) => {
  const plan: Record<string, unknown> = { ...town, seed };
  for (const k of ["schema", "generator", "id"]) Reflect.deleteProperty(plan, k);
  const input = { replace, summary: "A town and its woods", changes: ["The town"], plan };
  return { kind: "reply", usage, parts: [{ type: "tool_call", callId, name: "create_plan", input }] };
};

const SIZES = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1280x720", width: 1280, height: 720 },
];

async function shoot(page: Page, name: string, dir = outDir): Promise<void> {
  for (const theme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(dir, `${name}-${size.name}-${theme}.png`) });
    }
  }
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize(SIZES[0] as { width: number; height: number });
}

type Mode = "hold" | "fail" | "stop" | "go";
/** Main's view3d:open from now on: held until the next mode, failing, stopped, or as it is. */
const opens = (app: ElectronApplication, mode: Mode): Promise<void> =>
  app.evaluate(({ ipcMain }, m) => {
    type Handler = (e: unknown, req: unknown) => unknown;
    const g = globalThis as unknown as { __open?: Handler; __mode?: Mode; __wake?: () => void };
    const real = (g.__open ??= (
      ipcMain as unknown as { _invokeHandlers: Map<string, Handler> }
    )._invokeHandlers.get("view3d:open") as Handler);
    g.__mode = m;
    g.__wake?.();
    ipcMain.removeHandler("view3d:open");
    ipcMain.handle("view3d:open", async (e, req: unknown) => {
      if (g.__mode === "hold") await new Promise<void>((r) => (g.__wake = r));
      if (g.__mode === "fail")
        return { ok: false, error: { code: "internal", message: "The 3D view didn't answer in time." } };
      if (g.__mode === "stop") return { ok: false, error: { code: "cancelled", message: "Stopped." } };
      return real(e, req);
    });
  }, mode);

let run: Run;
test.afterEach(() => {
  cleanRun(run);
});

test("the 3D tab while a version loads", async () => {
  run = newRun("slabyrinth-view3d-shots-", [
    planCall("a", 11, false),
    say("A first town."),
    planCall("b", 12, true),
    say("Another one."),
  ]);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(SIZES[0] as { width: number; height: number });
    await finishSetup(page);
    const composer = page.getByLabel("Message Slabyrinth");
    await composer.fill("A town and its woods");
    await composer.press("Enter");
    await expect(page.getByRole("button", { name: /Approve plan v1/ })).toBeVisible({ timeout: 60_000 });

    await opens(app, "hold");
    await page.getByRole("tablist", { name: "Stage" }).getByRole("tab").nth(1).click();
    const card = page.locator(".v3centre__card");
    await expect(card).toContainText("Building the 3D view of v1");
    await shoot(page, "1-first-load");
    // the mark walking itself, a moment at a time
    for (let i = 0; i < 8; i++) {
      await card.screenshot({ path: path.join(outDir, `mark-${String(i)}.png`), animations: "allow" });
      await page.waitForTimeout(450);
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    await card.screenshot({ path: path.join(outDir, "mark-reduced-motion.png"), animations: "allow" });
    await page.emulateMedia({ reducedMotion: null });

    await opens(app, "fail");
    await expect(card).toContainText("couldn't be loaded");
    await shoot(page, "2-first-load-failed");
    await opens(app, "go");
    await card.getByRole("button", { name: "Try again" }).click();
    const bar = page.getByRole("toolbar", { name: "3D view" });
    await expect(bar).toContainText("v1 as TaleSpire will get it", { timeout: 60_000 });
    await shoot(page, "3-v1");
    await page.getByRole("button", { name: "Got it" }).click();

    await opens(app, "hold");
    await composer.fill("Another one");
    await composer.press("Enter");
    const strip = page.locator(".v3next");
    await expect(strip).toContainText("Building the 3D view of v2", { timeout: 60_000 });
    await shoot(page, "4-loading-v2-over-v1");
    await opens(app, "fail");
    await expect(strip).toContainText("v2 couldn't be loaded");
    await shoot(page, "5-v2-failed");
    await opens(app, "stop");
    await strip.getByRole("button", { name: "Try again" }).click();
    await expect(strip).toContainText("Stopped loading v2");
    await shoot(page, "6-v2-stopped");
    await opens(app, "go");
    await strip.getByRole("button", { name: "Load v2" }).click();
    await expect(bar).toContainText("v2 as TaleSpire will get it", { timeout: 60_000 });
    await shoot(page, "7-v2");
  } finally {
    await app.close();
  }
});

test("the 3D detail setting, each choice with what it says", async () => {
  run = newRun("slabyrinth-view3d-shots-", []);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(SIZES[0] as { width: number; height: number });
    await finishSetup(page);
    await page.getByRole("button", { name: /^Settings/ }).click();
    const settings = page.getByRole("dialog", { name: "Settings" });
    const detail = settings.getByRole("radiogroup", { name: "3D detail" });
    await detail.scrollIntoViewIfNeeded();
    await shoot(page, "setting-automatic", v3Dir);
    for (const name of ["High", "Medium", "Low"]) {
      await detail.getByRole("radio", { name }).click();
      await expect(detail.getByRole("radio", { name })).toBeChecked();
      await settings.screenshot({ path: path.join(v3Dir, `setting-${name.toLowerCase()}.png`) });
    }
  } finally {
    await app.close();
  }
});
