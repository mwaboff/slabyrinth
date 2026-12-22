/**
 * A map is renamed while Claude works (real engine, IPC, files and UI, scripted provider): a name another map has is
 * refused under the field, which stays open and leaves the title bar as it was; a free one renames the map and its file
 * in the middle of the run; the plan that comes afterwards is in the new file, and the app opens it from there.
 */
import { readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { thought } from "../src/main/agent/testing/thoughts";
import { cleanRun, finishSetup, launch, newRun, type Run } from "./helpers";
import { UI_PLAN } from "./uiScript";

const STEPS = [
  {
    kind: "reply",
    stream: thought("Deciding how the levels connect", 9000),
    parts: [
      {
        type: "tool_call",
        callId: "tc",
        name: "create_plan",
        input: { replace: false, summary: "First draft", changes: ["Two levels"], plan: UI_PLAN },
      },
    ],
  },
  { kind: "reply", parts: [{ type: "text", text: "First take on the crypt." }] },
];
const TAKEN = 'You already have a map called "The Drowned Abbey". Try another name.';

let run: Run;
test.beforeEach(() => {
  run = newRun("slabyrinth-e2e-rename-", STEPS);
});
test.afterEach(() => {
  cleanRun(run);
});

const folder = (): string => path.join(run.userData, "Projects");
/** The maps on disk (their .bak and .lock files left out). */
const maps = (): string[] =>
  readdirSync(folder())
    .filter((f) => f.endsWith(".slabyrinth"))
    .sort();

const field = (page: Page) => page.getByRole("textbox", { name: "Map name" });
async function typeName(page: Page, from: string, to: string): Promise<void> {
  await page.locator(".titlebar").getByRole("button", { name: from, exact: true }).click();
  await field(page).fill(to);
}

test("a map is renamed in the middle of a run; a taken name is refused in the field", async () => {
  test.setTimeout(120_000);
  {
    const { app, page } = await launch(run);
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await finishSetup(page);
      const shown = (name: string) =>
        page.locator(".titlebar").getByRole("button", { name, exact: true }).waitFor();
      await typeName(page, "Untitled map", "The Drowned Abbey");
      await field(page).press("Enter");
      await shown("The Drowned Abbey");
      await page.keyboard.press("Control+N");
      await shown("Untitled map");

      const composer = page.getByLabel("Message Slabyrinth");
      await composer.fill("A crypt under a ruined abbey");
      await composer.press("Enter");
      await expect(page.locator(".working__step")).toHaveText("Deciding how the levels connect");

      // ── taken: the field stays, the reason is under it, and nothing in the title bar moved ──
      await typeName(page, "Untitled map", "the drowned  abbey");
      const bar = () =>
        page
          .locator(".titlebar > *")
          .evaluateAll((els) => els.map((e) => JSON.stringify(e.getBoundingClientRect())));
      const before = await bar();
      await field(page).press("Enter");
      const why = page.getByRole("alert").filter({ hasText: TAKEN });
      await expect(why).toBeVisible();
      await expect(field(page)).toHaveValue("the drowned  abbey");
      expect(await bar()).toEqual(before);
      // leaving the field doesn't lose the name either
      await composer.click();
      await expect(why).toBeVisible();
      await expect(field(page)).toHaveValue("the drowned  abbey");

      // ── free: the map and its file have the new name while Claude is still thinking ──
      await field(page).fill("Flooded Crypt");
      await expect(why).toHaveCount(0);
      await field(page).press("Enter");
      await shown("Flooded Crypt");
      expect(maps()).toEqual(["Flooded Crypt.slabyrinth", "The Drowned Abbey.slabyrinth"]);
      await expect(page.locator(".working__step")).toHaveText("Deciding how the levels connect");

      // ── the run goes on: its plan is a version of the renamed map ──
      await expect(page.getByRole("button", { name: /Approve plan v1/ })).toBeVisible({ timeout: 30_000 });
      await expect(page.locator(".working")).toHaveCount(0, { timeout: 30_000 });
      await shown("Flooded Crypt");
    } finally {
      await app.close();
    }
  }
  expect(readdirSync(folder()).filter((f) => !f.endsWith(".bak"))).toEqual(maps());
  expect(maps()).toEqual(["Flooded Crypt.slabyrinth", "The Drowned Abbey.slabyrinth"]);
  const saved = JSON.parse(readFileSync(path.join(folder(), "Flooded Crypt.slabyrinth"), "utf8")) as {
    name: string;
    history: { head: number };
  };
  expect(saved).toMatchObject({ name: "Flooded Crypt", history: { head: 1 } });

  // ── the next start finds it under its new name ──
  const { app, page } = await launch(run);
  try {
    const cont = page.getByRole("region", { name: "Continue" });
    await expect(cont.getByRole("heading", { name: "Flooded Crypt" })).toBeVisible();
    await expect(page.locator(".pcard__name")).toHaveText(["Flooded Crypt", "The Drowned Abbey"]);
    // on a card in a low window the reason would come up below the edge: it is brought into view
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole("group", { name: /^The Drowned Abbey/ }).focus();
    await page.keyboard.press("F2");
    await field(page).fill("flooded crypt");
    await field(page).press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "Flooded Crypt" })).toBeInViewport({ ratio: 0.9 });
    await expect(page.locator(".titlebar .brand")).toBeInViewport({ ratio: 1 });
    await field(page).press("Escape");
    await expect(page.locator(".pcard__name")).toHaveText(["Flooded Crypt", "The Drowned Abbey"]);
    // ── a name typed on one card and left for another map: it is saved, and the other map is open in main too ──
    await page.getByRole("group", { name: /^The Drowned Abbey/ }).focus();
    await page.keyboard.press("F2");
    await field(page).fill("The Sunken Abbey");
    await cont.getByRole("button", { name: /Continue/ }).click();
    await expect(page.getByRole("button", { name: /Approve plan v1/ })).toBeVisible({ timeout: 30_000 });
    await typeName(page, "Flooded Crypt", "Dry Crypt");
    await field(page).press("Enter");
    await page.locator(".titlebar").getByRole("button", { name: "Dry Crypt", exact: true }).waitFor();
    expect(maps()).toEqual(["Dry Crypt.slabyrinth", "The Sunken Abbey.slabyrinth"]);
  } finally {
    await app.close();
  }
});
