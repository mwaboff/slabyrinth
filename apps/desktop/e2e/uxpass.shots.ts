/**
 * A walk through every screen of the app for a UX review: one screenshot per screen and state, at the default
 * window size and (for the workspace) at the smallest one. NOT part of `npm run test:e2e` (playwright.config.ts only
 * matches *.spec.ts); run `npm run capture:ux -w @slabyrinth/desktop` (it builds the test bundle first).
 *
 * Same safety as the e2e specs: hidden window, throwaway userData, scripted provider instead of Anthropic (no network,
 * no API cost), memory clipboard, no TaleSpire lookup or launch (SLABYRINTH_E2E=1).
 * Output: docs/internal/ux-pass/<UXPASS_LABEL, default "shots">/*.png (git-ignored) plus walk-log.txt, which names
 * every screen the walk could not reach. A step that fails is logged and the walk goes on: this is a camera, not a test.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { agentSettings } from "../src/shared/agentSettings";
import { cleanRun, invoke, launch, newRun, unwrap, type Run } from "./helpers";
import { UI_EDIT, UI_PLAN } from "./uiScript";

const label = process.env["UXPASS_LABEL"] ?? "shots";
const outDir = fileURLToPath(new URL(`../../../docs/internal/ux-pass/${label}/`, import.meta.url));
const logFile = path.join(outDir, "walk-log.txt");
mkdirSync(outDir, { recursive: true });

const DEFAULT = { width: 1440, height: 900 };
const SMALLEST = { width: 1280, height: 760 };

const call = (callId: string, name: string, input: unknown) => ({ type: "tool_call", callId, name, input });
const say = (text: string) => ({ type: "text", text });
const usage = { inputTokens: 1400, outputTokens: 700, cacheReadTokens: 9000, cacheWriteTokens: 300 };
const reply = (parts: unknown[], delayMs = 0) => ({ kind: "reply", usage, delayMs, parts });

async function grab(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: path.join(outDir, `${name}.png`), animations: "disabled" });
}
async function grabOf(target: Locator, name: string): Promise<void> {
  await target.screenshot({ path: path.join(outDir, `${name}.png`), animations: "disabled" });
}
/** One screen of the walk: logged, never fatal. */
async function step(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    const first = (e instanceof Error ? e.message : String(e)).split("\n")[0] ?? "";
    appendFileSync(logFile, `MISSED ${name}: ${first}\n`);
  }
}
const SHORT = { timeout: 6000 };

async function setupWithKey(page: Page, shots: boolean): Promise<void> {
  const setup = page.getByRole("dialog", { name: "Welcome to Slabyrinth" });
  await expect(setup.getByRole("heading", { name: "Connect Claude" })).toBeVisible();
  if (shots) await grab(page, "01-setup-1-key-empty");
  await setup.getByLabel("Anthropic API key").fill("sk-ant-e2e-test-0000000000000000");
  await setup.getByRole("button", { name: "Check key" }).click();
  await expect(setup.getByText(/Key works/)).toBeVisible({ timeout: 15_000 });
  if (shots) await grab(page, "01-setup-2-key-works");
  await setup.getByRole("button", { name: "Next" }).click();
  await expect(setup.getByRole("button", { name: "Continue without it" })).toBeVisible({ timeout: 15_000 });
  if (shots) await grab(page, "01-setup-3-talespire-not-found");
  await setup.getByRole("button", { name: "Continue without it" }).click();
  await expect(setup.getByRole("heading", { name: "How you play" })).toBeVisible();
  if (shots) await grab(page, "01-setup-4-how-you-play");
  await setup.getByRole("button", { name: "Start mapping" }).click();
  await expect(setup).toBeHidden();
}

let run: Run;
test.beforeAll(() => {
  writeFileSync(logFile, `ux walk "${label}" ${new Date().toISOString()}\n`);
});
test.afterEach(() => {
  cleanRun(run);
});

test("walk 1: setup, the empty workspace, Home, settings, menus", async () => {
  test.setTimeout(240_000);
  run = newRun("slabyrinth-ux-walk1-", []);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(DEFAULT);
    await setupWithKey(page, true);
    const composer = page.getByLabel("Message Slabyrinth");
    await expect(composer).toBeVisible();
    await page.waitForTimeout(500);
    await grab(page, "02-workspace-empty");
    await step("workspace empty, smallest window", async () => {
      await page.setViewportSize(SMALLEST);
      await page.waitForTimeout(300);
      await grab(page, "02-workspace-empty-1280");
      await page.setViewportSize(DEFAULT);
    });
    await step("starter fills the composer", async () => {
      await page.getByRole("button", { name: /Drowned crypt/ }).click(SHORT);
      await page.waitForTimeout(600);
      await grab(page, "03-composer-with-draft");
    });
    await step("model popover", async () => {
      await page
        .getByRole("button", { name: /Opus|Sonnet|Haiku/ })
        .first()
        .click(SHORT);
      await expect(page.getByRole("dialog", { name: /Model and effort/ })).toBeVisible(SHORT);
      await grab(page, "03-model-popover");
      await page.keyboard.press("Escape");
    });
    await step("brief card expanded", async () => {
      await page.keyboard.press("Control+Shift+B");
      await page.waitForTimeout(300);
      await grab(page, "03-brief-expanded");
      await page.keyboard.press("Control+Shift+B");
    });
    await step("app menu", async () => {
      await page.getByRole("button", { name: /menu/i }).first().click(SHORT);
      await page.waitForTimeout(200);
      await grab(page, "04-app-menu");
      await page.keyboard.press("Escape");
    });
    await step("shortcut sheet", async () => {
      await page.locator("body").click({ position: { x: 900, y: 500 } });
      await page.keyboard.press("?");
      await expect(page.getByRole("dialog", { name: /shortcuts/i })).toBeVisible(SHORT);
      await grab(page, "04-shortcut-sheet");
      await page.keyboard.press("Escape");
    });
    await step("project name rename", async () => {
      await page
        .getByRole("button", { name: /Untitled map/ })
        .first()
        .click(SHORT);
      await page.waitForTimeout(200);
      await grabOf(page.locator(".titlebar"), "04-titlebar-rename");
      await page.keyboard.press("Escape");
    });
    await step("title bar", async () => {
      await grabOf(page.locator(".titlebar"), "04-titlebar");
    });

    const settings = page.getByRole("dialog", { name: "Settings" });
    await step("settings sections", async () => {
      await page.getByRole("button", { name: /^Settings/ }).click(SHORT);
      await expect(settings).toBeVisible(SHORT);
      const nav = settings.getByRole("navigation", { name: "Settings sections" });
      const names = await nav.getByRole("button").allInnerTexts();
      for (const [i, n] of names.entries()) {
        await nav.getByRole("button", { name: n, exact: true }).click(SHORT);
        await page.waitForTimeout(250);
        const slug = n.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        await grab(page, `05-settings-${String(i + 1)}-${slug}`);
        // long sections: also the bottom
        const scroll = settings.locator(".sscroll");
        const more = await scroll.evaluate((el) => el.scrollHeight - el.clientHeight);
        if (more > 40) {
          await scroll.evaluate((el) => {
            el.scrollTop = el.scrollHeight;
          });
          await page.waitForTimeout(150);
          await grab(page, `05-settings-${String(i + 1)}-${slug}-bottom`);
        }
      }
    });
    await step("settings in light", async () => {
      const nav = settings.getByRole("navigation", { name: "Settings sections" });
      await nav.getByRole("button", { name: "Appearance" }).click(SHORT);
      await settings.getByRole("radio", { name: "Light" }).click(SHORT);
      await nav.getByRole("button", { name: "AI provider" }).click(SHORT);
      await page.waitForTimeout(250);
      await grab(page, "05-settings-ai-light");
      await settings.getByRole("button", { name: "Done" }).click(SHORT);
      await page.waitForTimeout(250);
      await grab(page, "02-workspace-empty-light");
      await page.getByRole("button", { name: /^Settings/ }).click(SHORT);
      await nav.getByRole("button", { name: "Appearance" }).click(SHORT);
      await settings.getByRole("radio", { name: "Dark" }).click(SHORT);
    });
    await step("close settings", async () => {
      if (await settings.isVisible()) await settings.getByRole("button", { name: "Done" }).click(SHORT);
    });

    await step("home with one map", async () => {
      await page.getByRole("button", { name: /^Slabyrinth$/ }).click(SHORT);
      await expect(page.getByRole("region", { name: "Continue" })).toBeVisible(SHORT);
      await page.waitForTimeout(400);
      await grab(page, "06-home-one-map");
    });
    await step("home card menu", async () => {
      await page
        .getByRole("button", { name: /More|actions|menu for/i })
        .first()
        .click(SHORT);
      await page.waitForTimeout(200);
      await grab(page, "06-home-card-menu");
      await page.keyboard.press("Escape");
    });
    await step("home with several maps", async () => {
      for (let i = 0; i < 3; i++) {
        await page
          .getByRole("button", { name: /New map/ })
          .first()
          .click(SHORT);
        await expect(composer).toBeVisible(SHORT);
        await page.getByRole("button", { name: /^Slabyrinth$/ }).click(SHORT);
        await expect(page.getByRole("region", { name: "Continue" })).toBeVisible(SHORT);
      }
      await page.waitForTimeout(400);
      await grab(page, "06-home-several-maps");
      await page.setViewportSize(SMALLEST);
      await page.waitForTimeout(300);
      await grab(page, "06-home-several-maps-1280");
      await page.setViewportSize(DEFAULT);
    });
    await step("home: delete confirm", async () => {
      const card = page.locator(".pcard").first();
      await card.focus(SHORT);
      await page.keyboard.press("Delete");
      await page.waitForTimeout(250);
      await grab(page, "06-home-delete-confirm");
      await page.keyboard.press("Escape");
    });
  } finally {
    await app.close();
  }
});

test("walk 2: the conversation, the queue, the map, 3D, the build", async () => {
  test.setTimeout(420_000);
  run = newRun("slabyrinth-ux-walk2-", [
    reply(
      [
        say("A crypt beneath a ruined abbey, with a flooded level below. Two quick questions first."),
        call("tb", "update_brief", { set: { mapType: "Dungeon", system: "daggerheart" } }),
        call("tq", "ask_questions", {
          questions: [
            {
              id: "q1",
              text: "Which tier are the players?",
              default: "Tier 2",
              options: ["Tier 1", "Tier 2", "Tier 3"],
            },
            {
              id: "q2",
              text: "How should the lower level feel?",
              default: "Flooded cistern",
              options: ["Flooded cistern", "Dry catacombs", "Natural caves"],
            },
          ],
        }),
      ],
      3500,
    ),
    reply(
      [
        call("tc", "create_plan", {
          replace: false,
          summary: "First draft",
          changes: ["Upper crypts with a pillared hall", "Flooded cistern and drowned chapel below"],
          plan: UI_PLAN,
        }),
      ],
      9000,
    ),
    reply([
      say(
        "Here's a first draft: four rooms in the upper crypts, and a flooded cistern below reached by the ossuary stairs.",
      ),
    ]),
    // the first queued message
    reply(
      [
        call("te", "edit_plan", {
          baseVersion: 1,
          summary: "Guardroom notes",
          changes: ["Wrote notes for the guardroom"],
          ops: [UI_EDIT],
        }),
      ],
      6000,
    ),
    reply([say("Added notes for the guardroom.")]),
    // the second queued message: stopped by the GM
    { kind: "hang" },
  ]);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(DEFAULT);
    await setupWithKey(page, false);
    const composer = page.getByLabel("Message Slabyrinth");
    const tray = page.getByRole("region", { name: "Queued messages" });

    await composer.fill("A crypt under a ruined abbey for four players, with a flooded level below");
    await composer.press("Enter");
    await step("working: first reply", async () => {
      await expect(page.getByRole("button", { name: "Stop (Esc)" })).toBeVisible(SHORT);
      await page.waitForTimeout(1200);
      await grab(page, "10-chat-working");
    });
    const card = page.getByRole("group", { name: "Clarifying questions" });
    await expect(card.getByText("Which tier are the players?")).toBeVisible({ timeout: 30_000 });
    await step("question card", async () => {
      await card.getByRole("button", { name: "Tier 2" }).click(SHORT);
      await page.waitForTimeout(200);
      await grab(page, "11-question-card");
    });
    await card.getByRole("button", { name: "Send answers" }).click();
    await expect(page.getByRole("button", { name: "Stop (Esc)" })).toBeVisible();
    await step("drafting the first plan", async () => {
      await page.waitForTimeout(800);
      await grab(page, "12-drafting-first-plan");
    });
    await step("queue: two messages waiting", async () => {
      await composer.fill("Write notes for the guardroom");
      await composer.press("Enter");
      await composer.fill("Add a secret door from the ossuary to the hall, behind the bookshelf");
      await composer.press("Enter");
      await expect(tray.getByText("2 messages queued")).toBeVisible(SHORT);
      await grab(page, "13-queue-two-waiting");
      await page.setViewportSize(SMALLEST);
      await page.waitForTimeout(300);
      await grab(page, "13-queue-two-waiting-1280");
      await page.setViewportSize(DEFAULT);
    });
    await step("queue: editing a message", async () => {
      await tray.getByRole("button", { name: "Edit queued message 2" }).click(SHORT);
      await page.waitForTimeout(200);
      await grab(page, "13-queue-editing");
      await page.keyboard.press("Escape");
    });
    await step("queue: composer with a draft while working", async () => {
      await composer.fill("And light the braziers");
      await page.waitForTimeout(500);
      await grabOf(page.locator(".composer"), "13-queue-composer-typing");
      await composer.fill("");
    });

    // first plan lands; the first queued message goes by itself
    await expect(page.getByRole("button", { name: /Approve plan v2/ })).toBeVisible({ timeout: 90_000 });
    await step("queue paused after Stop", async () => {
      await expect(page.getByRole("button", { name: "Stop (Esc)" })).toBeVisible({ timeout: 20_000 });
      // the second queued message is the reply now running: one more waits behind it when the GM stops
      await composer.fill("Light the braziers in the hall");
      await composer.press("Enter");
      await expect(tray.getByText("1 message queued")).toBeVisible(SHORT);
      await page.getByRole("button", { name: "Stop (Esc)" }).click(SHORT);
      await expect(tray.getByText("Queue paused")).toBeVisible(SHORT);
      await page.waitForTimeout(400);
      await grab(page, "14-queue-paused-after-stop");
    });
    await step("chat collapsed with a queue", async () => {
      await page.keyboard.press("Control+\\");
      await page.waitForTimeout(300);
      await grab(page, "14-chat-collapsed");
      await page.keyboard.press("Control+\\");
    });
    await step("clear the queue", async () => {
      await tray.getByRole("button", { name: "Clear queue" }).click(SHORT);
    });

    // ── the map ──
    await page.waitForTimeout(600);
    await grab(page, "20-plan-map");
    await step("plan at the smallest window", async () => {
      await page.setViewportSize(SMALLEST);
      await page.waitForTimeout(400);
      await grab(page, "20-plan-map-1280");
      await page.setViewportSize(DEFAULT);
      await page.waitForTimeout(300);
    });
    await step("thread: plan update cards", async () => {
      await grabOf(page.locator(".chat"), "20-chat-after-plan");
    });
    await step("room selected", async () => {
      const canvas = page.getByRole("application", { name: /Map of L1/ });
      const box = await canvas.boundingBox();
      if (!box) throw new Error("no canvas");
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.getByRole("toolbar", { name: "Selection" })).toBeVisible(SHORT);
      await page.waitForTimeout(300);
      await grab(page, "21-room-selected");
    });
    await step("reference chip in the composer", async () => {
      await page
        .getByRole("toolbar", { name: "Selection" })
        .getByRole("button", { name: /Reference/ })
        .click(SHORT);
      await composer.fill("Make this room two squares wider");
      await page.waitForTimeout(500);
      await grabOf(page.locator(".composer"), "21-composer-with-reference");
      await composer.fill("");
      await composer.press("Backspace");
    });
    await step("level 2", async () => {
      await page.getByRole("tab", { name: /L2 Cistern Depths/ }).click(SHORT);
      await page.waitForTimeout(500);
      await grab(page, "22-level-2");
      await page.getByRole("tab", { name: /L1 Upper Crypts/ }).click(SHORT);
    });
    await step("layers menu", async () => {
      await page.getByRole("button", { name: /Layers/ }).click(SHORT);
      await page.waitForTimeout(200);
      await grab(page, "22-layers-menu");
      await page.keyboard.press("Escape");
    });
    await step("issues", async () => {
      await page
        .getByRole("button", { name: /warning/ })
        .first()
        .click(SHORT);
      await expect(page.getByRole("dialog", { name: "Plan issues" })).toBeVisible(SHORT);
      await grab(page, "23-issues");
      await page.keyboard.press("Escape");
    });
    await step("history", async () => {
      await page.getByRole("button", { name: /History · / }).click(SHORT);
      await expect(page.getByRole("complementary", { name: "Version history" })).toBeVisible(SHORT);
      await page.waitForTimeout(300);
      await grab(page, "24-history");
      await page.getByRole("button", { name: "Close history (H)" }).click(SHORT);
    });
    await step("compare", async () => {
      await page
        .getByRole("button", { name: /^Compare/ })
        .first()
        .click(SHORT);
      await page.waitForTimeout(500);
      await grab(page, "25-compare");
      await page
        .getByRole("button", { name: /^Compare/ })
        .first()
        .click(SHORT);
    });
    await step("export PNG", async () => {
      await page.getByRole("button", { name: /Export PNG/ }).click(SHORT);
      await expect(page.getByRole("dialog", { name: "Export PNG" })).toBeVisible(SHORT);
      await grab(page, "26-export-png");
      await page.getByRole("dialog", { name: "Export PNG" }).getByRole("button", { name: "Cancel" }).click();
    });
    await step("3D tab", async () => {
      await page.getByRole("tablist", { name: "Stage" }).getByRole("tab", { name: /3D/ }).click(SHORT);
      await page.waitForTimeout(4000);
      await grab(page, "27-3d");
      const hint = page.getByRole("region", { name: "About the 3D view" });
      if (await hint.isVisible()) await hint.getByRole("button", { name: "Got it" }).click(SHORT);
      await page.waitForTimeout(500);
      await grab(page, "27-3d-after-hint");
    });
    await step("3D controls", async () => {
      await page
        .getByRole("toolbar", { name: "3D view" })
        .getByRole("button", { name: "Controls" })
        .click(SHORT);
      await page.waitForTimeout(200);
      await grab(page, "27-3d-controls");
      await page.keyboard.press("Escape");
    });
    await step("build tab before approving", async () => {
      await page.getByRole("tab", { name: "Map", exact: true }).click(SHORT);
      await grabOf(page.locator(".stagebar"), "28-stagebar-build-disabled");
    });
    await step("approve popover", async () => {
      await page.getByRole("button", { name: /Approve plan v2/ }).click(SHORT);
      await expect(page.getByRole("dialog", { name: "Approve v2" })).toBeVisible(SHORT);
      await grab(page, "29-approve");
    });
    await step("built", async () => {
      await page
        .getByRole("dialog", { name: "Approve v2" })
        .getByRole("button", { name: "Approve & build" })
        .click();
      await expect(page.getByRole("heading", { name: "Built from v2" })).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(500);
      await grab(page, "30-build");
      await page.setViewportSize(SMALLEST);
      await page.waitForTimeout(300);
      await grab(page, "30-build-1280");
      await page.setViewportSize(DEFAULT);
    });
    await step("build: bottom of the page", async () => {
      await page.getByRole("heading", { name: "Built from v2" }).hover(SHORT);
      await page.mouse.wheel(0, 4000);
      await page.waitForTimeout(300);
      await grab(page, "30-build-bottom");
      await page.mouse.wheel(0, -4000);
      await page.waitForTimeout(200);
    });
    await step("build: copied", async () => {
      await page
        .getByRole("button", { name: /^Copy( slab)?$/ })
        .first()
        .click(SHORT);
      await page.waitForTimeout(300);
      await grab(page, "31-build-copied-toast");
    });
    await step("build: add-on dialog", async () => {
      await page
        .locator(".statusbar")
        .getByRole("button", { name: /TaleSpire|add-on|Helper/i })
        .first()
        .click(SHORT);
      await page.waitForTimeout(300);
      await grab(page, "32-addon-dialog");
      const dialog = page.getByRole("dialog", { name: "TaleSpire add-on" });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      if (await dialog.isVisible()) {
        appendFileSync(logFile, "NOTE the add-on dialog did not close on Escape\n");
        await dialog.getByRole("button", { name: "Done" }).click(SHORT);
      }
    });
    await step("stale build", async () => {
      await page.getByRole("tab", { name: "Map", exact: true }).click(SHORT);
      await page.getByRole("button", { name: /History · / }).click(SHORT);
      await page
        .getByRole("complementary", { name: "Version history" })
        .getByRole("button", { name: "Undo" })
        .click();
      await page.getByRole("button", { name: "Close history (H)" }).click(SHORT);
      await page.getByRole("tab", { name: "Build", exact: true }).click(SHORT);
      await page.waitForTimeout(400);
      await grab(page, "33-build-stale");
    });
    await step("light theme: map and build", async () => {
      const cur = unwrap(await invoke(page, "settings:get", undefined));
      unwrap(await invoke(page, "settings:update", { ui: { ...cur.ui, theme: "light" } }));
      await page.waitForTimeout(600);
      await grab(page, "34-build-stale-light");
      await page.getByRole("tab", { name: "Map", exact: true }).click(SHORT);
      await page.waitForTimeout(600);
      await grab(page, "34-plan-map-light");
    });
  } finally {
    await app.close();
  }
});

test("walk 3: the ways a turn can end", async () => {
  test.setTimeout(300_000);
  run = newRun("slabyrinth-ux-walk3-", [
    reply([
      call("tc", "create_plan", {
        replace: false,
        summary: "First draft",
        changes: ["Two levels under the abbey"],
        plan: UI_PLAN,
      }),
    ]),
    reply([say("Here's a first draft.")]),
    // a rejected key
    {
      kind: "error",
      info: { kind: "auth", retryable: false, httpStatus: 401, message: "invalid x-api-key" },
    },
    // the limit of one change per message
    reply([
      call("te", "edit_plan", {
        baseVersion: 1,
        summary: "Guardroom notes",
        changes: ["Notes"],
        ops: [UI_EDIT],
      }),
    ]),
    // a question card met with a queued message
    reply(
      [
        say("Before I change the stairs:"),
        call("tq", "ask_questions", {
          questions: [
            { id: "q1", text: "Spiral or straight?", default: "Spiral", options: ["Spiral", "Straight"] },
          ],
        }),
      ],
      5000,
    ),
  ]);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(DEFAULT);
    await setupWithKey(page, false);
    const composer = page.getByLabel("Message Slabyrinth");
    const tray = page.getByRole("region", { name: "Queued messages" });
    await composer.fill("A crypt under a ruined abbey");
    await composer.press("Enter");
    await expect(page.getByRole("button", { name: /Approve plan v1/ })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Here's a first draft.")).toBeVisible({ timeout: 30_000 });

    await step("error card", async () => {
      await composer.fill("Make the hall bigger");
      await composer.press("Enter");
      await expect(page.getByRole("alert").filter({ hasText: /key was rejected/i })).toBeVisible({
        timeout: 20_000,
      });
      await page.waitForTimeout(300);
      await grab(page, "40-error-card");
      await page.getByRole("button", { name: /Details/ }).click(SHORT);
      await page.waitForTimeout(200);
      await grabOf(page.locator(".chat"), "40-error-card-details");
    });
    await step("revision limit card", async () => {
      const cur = unwrap(await invoke(page, "settings:get", undefined));
      unwrap(
        await invoke(page, "settings:update", {
          agent: { ...agentSettings(cur), maxRevisionsPerTurn: 1 },
        }),
      );
      await composer.fill("Write notes for the guardroom");
      await composer.press("Enter");
      await expect(page.getByRole("status", { name: "Claude is waiting for you" })).toBeVisible({
        timeout: 30_000,
      });
      await page.waitForTimeout(300);
      await grab(page, "41-revision-limit-card");
      await page.getByRole("button", { name: "That's enough" }).click(SHORT);
    });
    await step("queue held by a question card", async () => {
      await composer.fill("Rework the stairs down");
      await composer.press("Enter");
      await expect(page.getByRole("button", { name: "Stop (Esc)" })).toBeVisible(SHORT);
      await composer.fill("Then add a well in the cistern");
      await composer.press("Enter");
      await expect(tray.getByText("Queue paused")).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(300);
      await grab(page, "42-queue-held-by-question");
      await grabOf(page.locator(".chat"), "42-queue-held-by-question-chat");
    });
  } finally {
    await app.close();
  }
});

test("walk 4: no key yet", async () => {
  test.setTimeout(120_000);
  run = newRun("slabyrinth-ux-walk4-", []);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(DEFAULT);
    const setup = page.getByRole("dialog", { name: "Welcome to Slabyrinth" });
    // no key is entered here: the scripted provider accepts any, and this walk is about having none
    await setup.getByRole("button", { name: "Skip for now" }).click();
    await step("through setup without a key", async () => {
      await setup.getByRole("button", { name: "Continue without it" }).click({ timeout: 15_000 });
      await setup.getByRole("button", { name: "Start mapping" }).click(SHORT);
    });
    await expect(setup).toBeHidden();
    await page.waitForTimeout(600);
    await grab(page, "51-workspace-no-key");
    await step("home, first time", async () => {
      await page.getByRole("button", { name: /^Slabyrinth$/ }).click(SHORT);
      await page.waitForTimeout(500);
      await grab(page, "52-home-no-key");
    });
  } finally {
    await app.close();
  }
});
