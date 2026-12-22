/**
 * The window at its smallest (960x600, main/window.ts) in the real app: every control of the bars, the message box and
 * the approve popover is in the window and can be pressed, and nothing scrolls the page away. The map stays whole while
 * its space changes. And Home: a card shows the map without its legend, also for a file an older version saved, and a
 * map file that is double-clicked comes on the screen.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { approveSteps, towerSteps } from "./approveScript";
import { cleanRun, finishSetup, launch, newRun, type Run } from "./helpers";
import { UI_PLAN } from "./uiScript";

const SMALLEST = { width: 960, height: 600 };
const LAPTOP = { width: 1280, height: 640 };

let run: Run;
test.beforeEach(() => {
  run = newRun("slabyrinth-e2e-layout-", approveSteps(7, 4));
});
test.afterEach(() => {
  cleanRun(run);
});

/** The controls of the bars, the message box and an open popover that the GM can't get at: outside the window, or under something. */
const outOfReach = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const places = [".titlebar", ".stagebar", ".toolbar", ".statusbar", ".cfoot", ".approvepop__acts"];
    const out: string[] = [];
    for (const place of places)
      for (const el of document.querySelectorAll<HTMLElement>(`${place} :is(button, select, [role="tab"])`)) {
        if (el.closest(".approvepop__rows")) continue; // (a list that scrolls)
        const r = el.getBoundingClientRect();
        const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
        const inside =
          r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
        const top = document.elementFromPoint(x, y);
        // (an open popover stands over the bars on purpose)
        const covered = !el.contains(top) && top?.closest(".popover") === null;
        if (!inside || covered) out.push(`${place}: ${el.getAttribute("aria-label") ?? el.innerText}`);
      }
    return out;
  });

/** The page itself stands still: the title bar is at the top, whatever has the focus. */
async function tabThrough(page: Page, presses: number): Promise<void> {
  for (let i = 0; i < presses; i++) await page.keyboard.press("Tab");
  expect(await page.locator(".titlebar").evaluate((el) => el.getBoundingClientRect().top)).toBe(0);
}

test("everything is in reach in the smallest window, and the map stays whole", async () => {
  test.setTimeout(180_000);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(SMALLEST);
    await finishSetup(page);
    // the page started anew: the setup's answer about TaleSpire was for that time, so the banner takes its room too
    await page.reload();
    await expect(page.getByText("TaleSpire wasn't found.")).toBeVisible({ timeout: 15_000 });
    const composer = page.getByLabel("Message Slabyrinth");
    await expect(composer).toBeInViewport({ ratio: 1 });
    expect(await outOfReach(page)).toEqual([]);
    await tabThrough(page, 25);
    await composer.fill("A crypt under a ruined abbey for four players");
    await composer.press("Enter");
    const approve = page.getByRole("button", { name: "Approve plan v1" });
    await expect(approve).toBeEnabled({ timeout: 30_000 });
    await expect(approve).toBeInViewport({ ratio: 1 });
    await expect(composer).toBeInViewport({ ratio: 1 });
    expect(await outOfReach(page)).toEqual([]);
    await tabThrough(page, 40);

    // ── the map follows its space until it is moved by hand ──
    const zoom = page.getByRole("button", { name: /^\d+%$/ });
    const small = await zoom.innerText();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(async () => parseInt(await zoom.innerText(), 10)).toBeGreaterThan(parseInt(small, 10));
    await page.setViewportSize(SMALLEST);
    await expect(zoom).toHaveText(small);

    // ── the approve popover: its ways on are in view, and Show brings the room beside it ──
    for (const size of [LAPTOP, SMALLEST]) {
      await page.setViewportSize(size);
      await approve.click();
      const pop = page.getByRole("dialog", { name: "Approve v1" });
      await expect(pop.getByRole("heading")).toHaveText("v1 has 7 problems");
      expect(await outOfReach(page)).toEqual([]);
      const row = pop.getByRole("listitem").filter({ hasText: "Charnel House" });
      const cell = (await row.locator(".issue__where").innerText()).split(" · ").at(-1) ?? "?";
      await row.getByRole("button").click();
      const map = await page.getByRole("application", { name: /Map of L1/ }).boundingBox();
      const over = await pop.boundingBox();
      if (!map || !over) throw new Error("no map, or no popover");
      // (the popover leaves the map's left part free)
      const middle = [map.x + (over.x - map.x) / 2, map.y + map.height / 2] as const;
      await expect
        .poll(async () => {
          await page.mouse.move(middle[0], middle[1] + 1);
          await page.mouse.move(middle[0], middle[1]);
          return page.locator(".coords").innerText();
        })
        .toContain(`${cell} · `);
      await page.keyboard.press("Escape");
      await expect(pop).toHaveCount(0);
    }

    // ── 3D and the build page ──
    await page.getByRole("tab", { name: "3D" }).click();
    await expect(page.getByRole("toolbar", { name: "3D view" })).toBeVisible();
    expect(await outOfReach(page)).toEqual([]);
    await page.getByRole("tab", { name: "Map", exact: true }).click();
    await approve.click();
    await page.getByRole("button", { name: "Approve anyway and build" }).click();
    await expect(page.getByRole("heading", { name: "Built from v1" })).toBeVisible({ timeout: 60_000 });
    expect(await outOfReach(page)).toEqual([]);
    await tabThrough(page, 40);
  } finally {
    await app.close();
  }
});

test("a tower's levels are all in reach in the smallest window", async () => {
  test.setTimeout(120_000);
  const tall = newRun("slabyrinth-e2e-tower-", towerSteps(6));
  const { app, page } = await launch(tall);
  try {
    await page.setViewportSize(SMALLEST);
    await finishSetup(page);
    await page.getByLabel("Message Slabyrinth").fill("A hermit's tower");
    await page.getByLabel("Message Slabyrinth").press("Enter");
    await expect(page.getByRole("button", { name: "Approve plan v1" })).toBeEnabled({ timeout: 30_000 });
    const row = page.getByRole("tablist", { name: "Levels" });
    const level = (n: number) => row.getByRole("tab").nth(n - 1);
    // (a row scrolls by whole pixels, so its last tab may miss a part of one)
    const whole = { ratio: 0.97 };
    const inView = async (n: number): Promise<void> => {
      await expect(level(n)).toHaveAttribute("aria-selected", "true");
      await expect(level(n)).toBeInViewport(whole);
    };
    await inView(1);
    await expect(level(6)).not.toBeInViewport(whole);
    await expect(page.getByRole("button", { name: /^Add a level/ })).toBeInViewport({ ratio: 1 });

    // ── the wheel moves the row, and the levels it brings can be pressed ──
    await level(1).hover();
    await page.mouse.wheel(0, 600);
    await expect(level(6)).toBeInViewport(whole);
    await level(6).click();
    await inView(6);

    // ── a level picked by the keys comes into view, on the Map and in 3D ──
    for (let n = 0; n < 5; n++) await page.keyboard.press("PageUp");
    await inView(1);
    for (let n = 0; n < 5; n++) await page.keyboard.press("PageDown");
    await inView(6);
    await page.getByRole("tab", { name: "3D" }).click();
    const cut = page.getByRole("tablist", { name: "Levels shown in 3D" });
    await expect(cut.getByRole("tab", { name: "All levels" })).toBeInViewport(whole);
    for (let n = 0; n < 6; n++) await page.keyboard.press("PageDown");
    await expect(cut.getByRole("tab", { selected: true })).toContainText("L6");
    await expect(cut.getByRole("tab", { selected: true })).toBeInViewport(whole);
  } finally {
    await app.close();
    cleanRun(tall);
  }
});

test("Home shows the map on its card, and a double-clicked file opens", async () => {
  test.setTimeout(180_000);
  const folder = path.join(run.userData, "Projects");
  const level = (UI_PLAN.levels as unknown as Array<{ id: string; bounds: { w: number; h: number } }>)[0];
  if (!level) throw new Error("the plan has no level");
  /** A picture of the map alone is as wide and tall as the level, with half a square around it. */
  const shape = (level.bounds.w + 1) / (level.bounds.h + 1);
  const cardShape = (page: Page): Promise<number> =>
    page
      .locator(".cont__thumb")
      .evaluate((el) => (el instanceof HTMLImageElement ? el.naturalWidth / el.naturalHeight : 0));
  const home = async (page: Page): Promise<void> => {
    await page.getByRole("button", { name: /^Slabyrinth$/ }).click();
    await expect(page.getByRole("region", { name: "Continue" })).toBeVisible();
  };
  const file = (): string => {
    const name = readdirSync(folder).find((f) => f.endsWith(".slabyrinth"));
    if (name === undefined) throw new Error("no map file");
    return path.join(folder, name);
  };
  const saved = () =>
    JSON.parse(readFileSync(file(), "utf8")) as { thumbnail?: { pngBase64: string; version: number } };

  let legendPicture: string;
  {
    const { app, page } = await launch(run);
    try {
      await finishSetup(page);
      await page.getByLabel("Message Slabyrinth").fill("A crypt under a ruined abbey for four players");
      await page.getByLabel("Message Slabyrinth").press("Enter");
      await expect(page.getByRole("button", { name: "Approve plan v1" })).toBeEnabled({ timeout: 30_000 });
      // (drawn once the plan has stood still for a moment, and saved with the map)
      await expect.poll(() => saved().thumbnail?.version ?? null, { timeout: 20_000 }).toBe(1);
      await home(page);
      await expect.poll(() => cardShape(page)).toBeCloseTo(shape, 2);

      // ── the file is double-clicked: main opens it, and the window shows it ──
      await app.evaluate(({ app: main }, f) => {
        main.emit("second-instance", {}, ["slabyrinth.exe", f], "");
      }, file());
      await expect(page.getByRole("button", { name: "Approve plan v1" })).toBeVisible({ timeout: 15_000 });
      await expect(
        page.locator(".titlebar").getByRole("button", { name: "Untitled map", exact: true }),
      ).toBeVisible();

      // what version 0.7.0 kept: the map, and its legend below it
      legendPicture = await page.evaluate(
        ([w, h]) => {
          const cv = document.createElement("canvas");
          Object.assign(cv, { width: w * 10, height: h * 10 + 800 });
          return cv.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
        },
        [level.bounds.w + 1, level.bounds.h + 1] as const,
      );
    } finally {
      await app.close();
    }
  }
  const kept = saved();
  if (!kept.thumbnail) throw new Error("no picture in the file");
  kept.thumbnail.pngBase64 = legendPicture;
  writeFileSync(file(), JSON.stringify(kept));
  {
    const { app, page } = await launch(run);
    try {
      if (await page.locator(".workspace").isVisible()) await home(page);
      await expect.poll(() => cardShape(page)).toBeCloseTo(shape, 2);
    } finally {
      await app.close();
    }
  }
});
