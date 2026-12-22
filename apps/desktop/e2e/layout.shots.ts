/**
 * Pictures of Home, the plan, 3D and the build page at the sizes the window has on small laptops and on a large
 * screen, dark and light. A camera, not a test (like uxpass.shots.ts): run
 * `npm run capture:ux -w @slabyrinth/desktop -- layout`. Output: docs/internal/v080/<SHOTS_DIR, default p4-shots>/
 * (git-ignored).
 */
import { mkdirSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { fakeLinkStatus } from "../src/renderer/bridge/fake/talespireLink";
import { approveSteps } from "./approveScript";
import { cleanRun, finishSetup, launch, newRun, type Run } from "./helpers";
import { UI_STEPS } from "./uiScript";

const outDir = fileURLToPath(
  new URL(`../../../docs/internal/v080/${process.env["SHOTS_DIR"] ?? "p4-shots"}/`, import.meta.url),
);
mkdirSync(outDir, { recursive: true });

const SIZES = [
  { name: "960x600", width: 960, height: 600 },
  { name: "1280x640", width: 1280, height: 640 },
  { name: "1440x900", width: 1440, height: 900 },
];
const LARGE = { width: 1440, height: 900 };

/** `at`: done again at every size (a page scrolled to its end is not at its end in another size). */
async function shoot(page: Page, name: string, at?: () => Promise<void>): Promise<void> {
  for (const theme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.waitForTimeout(350);
      await at?.();
      await page.screenshot({ path: path.join(outDir, `${name}-${size.name}-${theme}.png`) });
    }
  }
  await page.setViewportSize(LARGE);
  await page.waitForTimeout(200);
}

let run: Run;
test.afterEach(() => {
  cleanRun(run);
});

test("setup, an empty map, the plan, 3D, the build, Home", async () => {
  run = newRun("slabyrinth-layout-shots-", UI_STEPS);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(LARGE);
    await shoot(page, "setup");
    await finishSetup(page);
    await page.waitForTimeout(800);
    await shoot(page, "empty");
    const composer = page.getByLabel("Message Slabyrinth");
    await composer.fill("A crypt under a ruined abbey for four players");
    await composer.press("Enter");
    const card = page.getByRole("group", { name: "Clarifying questions" });
    await card.getByRole("button", { name: "Tier 2" }).click({ timeout: 20_000 });
    await shoot(page, "question");
    await card.getByRole("button", { name: "Send answers" }).click();
    await expect(page.getByRole("button", { name: /Approve plan v1/ })).toBeEnabled({ timeout: 30_000 });
    await composer.fill("Write notes for the guardroom");
    await composer.press("Enter");
    await expect(page.getByRole("button", { name: /Approve plan v2/ })).toBeEnabled({ timeout: 30_000 });
    await shoot(page, "plan");

    await page.getByRole("button", { name: /warning/ }).click();
    await shoot(page, "plan-issues");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /History/ }).click();
    await shoot(page, "plan-history");
    await page.getByRole("button", { name: "Close history (H)" }).click();
    await page.getByRole("button", { name: /Export PNG/ }).click();
    await shoot(page, "plan-png");
    await page.keyboard.press("Escape");

    await page.getByRole("tab", { name: "3D" }).click();
    await expect(page.locator(".view3d canvas, canvas").first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(6000);
    await shoot(page, "3d");
    await page.getByRole("tab", { name: "Map", exact: true }).click();

    await page.getByRole("button", { name: /Approve plan v2/ }).click();
    await page
      .getByRole("dialog", { name: "Approve v2" })
      .getByRole("button", { name: "Approve & build" })
      .click();
    await expect(page.getByRole("heading", { name: "Built from v2" })).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    await shoot(page, "build");
    await shoot(page, "build-bottom", () =>
      page.locator(".buildlist").evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      }),
    );
    // the same page with the add-on connected (its status sent as main's own event)
    await page.locator(".buildlist").evaluate((el) => {
      el.scrollTop = 0;
    });
    await app.evaluate(
      ({ BrowserWindow }, status) => {
        BrowserWindow.getAllWindows()[0]?.webContents.send("link:changed", status);
      },
      fakeLinkStatus({ helper: "connected" }),
    );
    await expect(page.locator(".tssend .btn--primary")).toBeVisible();
    await shoot(page, "build-connected");

    await page.getByRole("button", { name: /^Settings/ }).click();
    const settings = page.getByRole("dialog", { name: "Settings" });
    await expect(settings).toBeVisible();
    await shoot(page, "settings");
    await settings.getByText("Advanced", { exact: true }).click();
    await shoot(page, "settings-advanced", () =>
      settings.getByText("Show Claude's reasoning").scrollIntoViewIfNeeded(),
    );
    await page.keyboard.press("Escape");

    // (the card's picture is drawn once the plan has stood still for a moment)
    await page.waitForTimeout(3000);
    await page.getByRole("button", { name: /^Slabyrinth$/ }).click();
    await expect(page.getByRole("region", { name: "Continue" })).toBeVisible();
    await page
      .getByRole("button", { name: /New map/ })
      .first()
      .click();
    await expect(composer).toBeVisible();
    await page.getByRole("button", { name: /^Slabyrinth$/ }).click();
    await expect(page.getByRole("region", { name: "Continue" })).toBeVisible();
    await page.waitForTimeout(500);
    await shoot(page, "home");
  } finally {
    await app.close();
  }
});

test("a plan with problems: the approve popover, and Show", async () => {
  run = newRun("slabyrinth-layout-shots-", approveSteps(7, 4));
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(LARGE);
    await finishSetup(page);
    await page.getByLabel("Message Slabyrinth").fill("A crypt under a ruined abbey for four players");
    await page.getByLabel("Message Slabyrinth").press("Enter");
    const approve = page.getByRole("button", { name: /Approve plan v1/ });
    await expect(approve).toBeEnabled({ timeout: 30_000 });
    await approve.click();
    const pop = page.getByRole("dialog", { name: "Approve v1" });
    await expect(pop.getByRole("heading")).toHaveText(/problem/);
    await shoot(page, "approve");
    for (const theme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      for (const size of SIZES) {
        await page.setViewportSize(size);
        await page.waitForTimeout(300);
        await pop
          .getByRole("button", { name: /Show on the map/ })
          .nth(3)
          .click();
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(outDir, `approve-show-${size.name}-${theme}.png`) });
      }
    }
  } finally {
    await app.close();
  }
});
