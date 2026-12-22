/**
 * Pictures of approving, in every state the plan check can be in. A camera, not a test (like uxpass.shots.ts): run
 * `npm run capture:ux -w @slabyrinth/desktop -- approve`. Output: docs/internal/v080/p2-shots/ (git-ignored).
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { approveSteps, cleanSteps } from "./approveScript";
import { cleanRun, finishSetup, launch, newRun, type Run } from "./helpers";

const outDir = fileURLToPath(new URL("../../../docs/internal/v080/p2-shots/", import.meta.url));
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
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(outDir, `${name}-${size.name}-${theme}.png`) });
    }
  }
  await page.setViewportSize(SIZES[0] as { width: number; height: number });
}

let run: Run;
test.afterEach(() => {
  cleanRun(run);
});

/** The map is drawn with `sealed` problems and `shelves` warnings (and the crypt's own), and the popover is open. */
async function drawn(sealed: number, shelves: number): Promise<{ app: ElectronApplication; page: Page }> {
  run = newRun("slabyrinth-approve-shots-", approveSteps(sealed, shelves));
  const { app, page } = await launch(run);
  await page.setViewportSize(SIZES[0] as { width: number; height: number });
  await finishSetup(page);
  await page.waitForTimeout(1000);
  await page.getByLabel("Message Slabyrinth").fill("A crypt under a ruined abbey");
  await page.getByLabel("Message Slabyrinth").press("Enter");
  await expect(page.locator(".issuechip")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/The vault is walled in on purpose/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Approve plan v1" }).click();
  await expect(page.getByRole("dialog", { name: "Approve v1" })).toBeVisible();
  await page.waitForTimeout(800);
  return { app, page };
}

test("a clean plan", async () => {
  run = newRun("slabyrinth-approve-shots-", cleanSteps);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(SIZES[0] as { width: number; height: number });
    await finishSetup(page);
    await page.waitForTimeout(1000);
    await page.getByLabel("Message Slabyrinth").fill("A hermit's cell");
    await page.getByLabel("Message Slabyrinth").press("Enter");
    await expect(page.getByText("A small cell, with one door.")).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: "Approve plan v1" }).click();
    await expect(page.getByRole("heading", { name: "Approve v1 for building?" })).toBeVisible();
    await page.waitForTimeout(800);
    await shoot(page, "0-clean");
  } finally {
    await app.close();
  }
});

/** The saved maps of this run's own data folder. */
const maps = (): string[] =>
  readdirSync(run.userData, { recursive: true, encoding: "utf8" })
    .map((f) => path.join(run.userData, f))
    .filter((f) => statSync(f).isFile() && readFileSync(f, "utf8").includes('"ossuary"'));

test("a plan that can't be built", async () => {
  // Claude's tools refuse such a plan, so a map that is saved already gets a door to a room it doesn't have
  let { app, page } = await drawn(2, 1);
  try {
    await page.keyboard.press("Escape");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 15_000 });
    await app.close();
    const saved = maps();
    expect(saved.length).toBeGreaterThan(0);
    for (const f of saved)
      writeFileSync(
        f,
        readFileSync(f, "utf8").replace(/("between":\s*\[\s*"hall",\s*)"ossuary"/g, '$1"nowhere"'),
      );
    ({ app, page } = await launch(run));
    await page.setViewportSize(SIZES[0] as { width: number; height: number });
    const home = page.getByRole("region", { name: "Continue" });
    await home.getByRole("button", { name: /Continue/ }).click();
    await page.getByRole("button", { name: "Approve plan v1" }).click();
    await page.waitForTimeout(3000);
    await shoot(page, "10-cannot-be-built");
  } finally {
    await app.close();
  }
});

test("only smaller notes", async () => {
  const { app, page } = await drawn(0, 1);
  try {
    await shoot(page, "1-smaller-notes");
  } finally {
    await app.close();
  }
});

test("a sealed vault", async () => {
  const { app, page } = await drawn(1, 1);
  try {
    await shoot(page, "2-one-problem");
    await page.getByRole("button", { name: "Approve anyway and build" }).click();
    await expect(page.getByRole("heading", { name: "Built from v1" })).toBeVisible({ timeout: 90_000 });
    await expect(page.getByText("Approved with 1 known problem.")).toBeVisible();
    await shoot(page, "5-built");
    await page.getByRole("button", { name: "Show it", exact: true }).click();
    await shoot(page, "6-built-list-open");
    await page.getByLabel("Message Slabyrinth").fill("Write notes for the guardroom");
    await page.getByLabel("Message Slabyrinth").press("Enter");
    const rebuild = page.getByRole("button", { name: "Approve v2 & rebuild" });
    await expect(rebuild).toBeEnabled({ timeout: 60_000 });
    await shoot(page, "7-plan-moved-on");
    await rebuild.click();
    await expect(page.getByRole("heading", { name: "v2 has 1 problem" })).toBeVisible();
    await shoot(page, "8-asked-again");
  } finally {
    await app.close();
  }
});

test("seven problems", async () => {
  const { app, page } = await drawn(7, 2);
  try {
    await shoot(page, "3-seven-problems");
    await page.getByRole("button", { name: /Show on the map: Room 24/ }).click();
    await shoot(page, "3b-one-shown");
    await page.getByText(/smaller notes/).click();
    await shoot(page, "4-notes-open");
    await page.keyboard.press("Escape");
    await page.locator(".issuechip").click();
    await shoot(page, "9-plan-check");
  } finally {
    await app.close();
  }
});

test("stopped, compared, built, and the key", async () => {
  const usage = { inputTokens: 9000, outputTokens: 400, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const half = "I'll pull the east wall out by two squares and";
  run = newRun("slabyrinth-approve-shots-", [
    ...approveSteps(0, 0),
    { kind: "hang", usage, stream: [{ type: "text_delta", text: half }] },
  ]);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(SIZES[0] as { width: number; height: number });
    await finishSetup(page);
    await page.waitForTimeout(1000);
    const composer = page.getByLabel("Message Slabyrinth");
    for (const [text, answer] of [
      ["A crypt under a ruined abbey", "The vault is walled in on purpose"],
      ["Write notes for the guardroom", "Added notes for the guardroom."],
      ["Make the hall bigger", half],
    ] as const) {
      await composer.fill(text);
      await composer.press("Enter");
      await expect(page.getByText(answer)).toBeVisible({ timeout: 60_000 });
      if (answer !== half) await expect(page.locator(".working")).toHaveCount(0, { timeout: 60_000 });
    }
    await page.getByRole("button", { name: "Stop (Esc)" }).click();
    await expect(page.getByText(/A partial plan is never applied/)).toBeVisible();
    await page.mouse.move(900, 5);
    await shoot(page, "11-stopped");
    await page.getByRole("button", { name: "Compare with v1" }).click();
    await expect(page.getByRole("button", { name: "Stop comparing" })).toBeVisible();
    await shoot(page, "12-comparing");
    await page.getByRole("button", { name: "Stop comparing" }).click();
    await page.getByRole("button", { name: "Approve plan v2" }).click();
    await page.getByRole("button", { name: "Approve & build" }).click();
    await expect(page.getByRole("heading", { name: "Built from v2" })).toBeVisible({ timeout: 90_000 });
    await page.mouse.move(900, 5);
    await shoot(page, "13-stopped-then-built");
    await page.keyboard.press("Control+,");
    const settings = page.getByRole("dialog", { name: "Settings" });
    await settings.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await shoot(page, "14-remove-key");
  } finally {
    await app.close();
  }
});
