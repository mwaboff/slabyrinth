/**
 * A maps folder that can't be written (real app, files and UI, scripted provider): the run's own temporary folder is
 * made unwritable while the app is open. The title and the banner say that the map isn't saved, a new map is refused in
 * plain words, the save comes by itself once the folder is well again, and a quit with it still failing ends.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { expect, test } from "@playwright/test";
import { cleanRun, finishSetup, launch, newRun, type Run } from "./helpers";
import { UI_PLAN } from "./uiScript";

const text = (t: string): unknown => ({ kind: "reply", parts: [{ type: "text", text: t }] });
const STEPS = [
  {
    kind: "reply",
    parts: [
      {
        type: "tool_call",
        callId: "tc",
        name: "create_plan",
        input: { replace: false, summary: "First draft", changes: ["Two levels"], plan: UI_PLAN },
      },
    ],
  },
  text("First take on the crypt."),
  text("The altar is older than the abbey."),
];

let run: Run;
const folder = (): string => path.join(run.userData, "Projects");
const mapFile = (): string => path.join(folder(), "Untitled map.slabyrinth");
const headOnDisk = (): number =>
  (JSON.parse(readFileSync(mapFile(), "utf8")) as { history: { head: number } }).history.head;

/** Takes the right to write in the run's maps folder away, or gives it back (Windows: a rule for everyone). */
function setWritable(writable: boolean): void {
  if (process.platform === "win32")
    execFileSync(
      "icacls",
      writable
        ? [folder(), "/remove:d", "*S-1-1-0", "/T", "/Q"]
        : [folder(), "/deny", "*S-1-1-0:(OI)(CI)(WD,AD,DE,DC)", "/Q"], // (reading stays allowed)
      { stdio: "ignore" },
    );
  else chmodSync(folder(), writable ? 0o755 : 0o555);
}

test.beforeEach(() => {
  run = newRun("slabyrinth-e2e-save-", STEPS);
});
test.afterEach(() => {
  if (existsSync(folder())) setWritable(true);
  cleanRun(run);
});

test("a map that can't be saved is never called saved, and is saved once it can be", async () => {
  test.skip(process.getuid?.() === 0, "root may write everywhere");
  test.setTimeout(150_000);
  const { app, page } = await launch(run);
  let open = true;
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await finishSetup(page);
    const word = page.locator(".titlebar .saved");
    await expect(word).toHaveText("Saved");

    // ── the folder can't be written, and Claude draws ──
    setWritable(false);
    const composer = page.getByLabel("Message Slabyrinth");
    await composer.fill("A crypt under a ruined abbey");
    await composer.press("Enter");
    await expect(page.getByText("First take on the crypt.")).toBeVisible({ timeout: 30_000 });
    const banner = page.getByRole("alert").filter({ hasText: "aren't saved" });
    await expect(banner).toContainText('Your last changes to "Untitled map" aren\'t saved.', {
      timeout: 20_000,
    });
    await expect(banner.getByRole("button", { name: "Save somewhere else…" })).toBeVisible();
    await expect(word).toHaveText("Couldn't save");
    expect(headOnDisk()).toBe(0);

    // ── no new map there either, and the open one stays ──
    await page.keyboard.press("Control+N");
    // (the message, and the same for screen readers)
    await expect(page.getByText(/isn't allowed to write to your maps folder/).last()).toBeVisible();
    await expect(page.locator(".titlebar").getByRole("button", { name: "Untitled map" })).toBeVisible();
    expect(readdirSync(folder()).filter((f) => f.endsWith(".slabyrinth"))).toEqual([
      path.basename(mapFile()),
    ]);

    // ── the folder is well again: the save comes by itself ──
    setWritable(true);
    await expect(word).toHaveText("Saved", { timeout: 60_000 });
    await expect(banner).toBeHidden();
    expect(headOnDisk()).toBe(1);

    // ── it fails again, and the app is closed: it asks (a hidden run answers "Close without saving"), and ends ──
    setWritable(false);
    await composer.fill("How old is the altar?");
    await composer.press("Enter");
    await expect(page.getByText("The altar is older than the abbey.")).toBeVisible({ timeout: 30_000 });
    open = false;
    await app.close();
    expect(headOnDisk()).toBe(1);
    expect(readFileSync(mapFile(), "utf8")).not.toContain("How old is the altar?");
  } finally {
    if (open) await app.close();
  }
});
