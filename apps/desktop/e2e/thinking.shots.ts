/**
 * Pictures of every state a run can show, at two window sizes, dark and light: the chat card, the card where the first
 * map will be, the stepper, the map badge and the status bar. A camera, not a test (like uxpass.shots.ts): run
 * `npm run capture:ux -w @slabyrinth/desktop -- thinking`. Output: docs/internal/v080/p2a-shots/ (git-ignored).
 *
 * The app is the real one with the scripted provider; the run's events are sent to its window by hand, so each state
 * stands still for the camera. (e2e/thinking.spec.ts plays the same states through the real engine.)
 */
import { mkdirSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserWindow } from "electron";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import type { ChatEvent } from "../src/shared/ipc";
import { retryNotice } from "../src/shared/retryNotice";
import { cleanRun, finishSetup, launch, newRun, type Run } from "./helpers";
import { UI_PLAN } from "./uiScript";

const outDir = fileURLToPath(new URL("../../../docs/internal/v080/p2a-shots/", import.meta.url));
mkdirSync(outDir, { recursive: true });

const SIZES = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "960x600", width: 960, height: 600 },
];
const T = "shots";
const by = { providerId: "anthropic", modelId: "claude-sonnet-5-6" };
const LONG =
  "Working out whether the flooded stair between the upper crypts and the cistern still leaves the party a dry way back…";

/** The GM's message starts a run. */
const started = (message: string): ChatEvent[] => [
  { type: "turn_started", turnId: T, selection: { ...by, effort: "medium" } },
  {
    type: "item_appended",
    turnId: T,
    item: { type: "user", id: "shots-user", text: message, createdAt: new Date().toISOString() },
  },
];
const step = (n: number): ChatEvent => ({ type: "step_started", turnId: T, step: n, servedBy: by });
const thinking = (title?: string): ChatEvent => ({
  type: "thinking",
  turnId: T,
  step: 0,
  ...(title !== undefined ? { title } : {}),
});
const tool = (name: string): ChatEvent => ({
  type: "tool_call_started",
  turnId: T,
  step: 0,
  callId: name,
  name,
});
const progress = (s: Extract<ChatEvent, { type: "progress" }>["step"], label: string): ChatEvent => ({
  type: "progress",
  turnId: T,
  step: s,
  label,
});
const text = (t: string): ChatEvent => ({ type: "text_delta", turnId: T, step: 0, text: t });
const retrying: ChatEvent = {
  type: "notice",
  turnId: T,
  kind: "retrying",
  text: retryNotice({ why: "Connection lost", seconds: 30 }),
};
const done: ChatEvent = {
  type: "turn_finished",
  turnId: T,
  stopReason: "end_turn",
  canContinue: false,
  canRetry: true,
};

/** (The app has hidden windows too: the page's own is asked for.) */
async function send(app: ElectronApplication, page: Page, ...events: ChatEvent[]): Promise<void> {
  const window = await app.browserWindow(page);
  await window.evaluate((w: BrowserWindow, list) => {
    for (const e of list) w.webContents.send("chat:event", e);
  }, events);
}

/** One state in every size and theme. */
async function shoot(page: Page, name: string): Promise<void> {
  await expect(page.locator(".working")).toBeVisible();
  for (const theme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(outDir, `${name}-${size.name}-${theme}.png`) });
    }
  }
}

let run: Run;
test.afterEach(() => {
  cleanRun(run);
});

test("before the first map", async () => {
  run = newRun("slabyrinth-think-shots-", []);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(SIZES[0] as { width: number; height: number });
    await finishSetup(page);
    // the new map arrives a moment after the setup has closed (a run sent before it would belong to no map)
    await page.waitForTimeout(2000);
    const states: Array<[string, ChatEvent[]]> = [
      ["first-1-waiting", [...started("A crypt under a ruined abbey, half flooded"), step(0)]],
      ["first-2-thinking", [thinking()]],
      ["first-3-title", [thinking("Deciding how the levels connect")]],
      ["first-4-long-title", [thinking(LONG)]],
      [
        "first-5-drawing",
        [tool("create_plan"), progress("laying_out_level", "Laying out Level 1 · Upper Crypts")],
      ],
      ["first-6-checking", [progress("checking", "Checking the plan")]],
      ["first-7-retrying", [retrying]],
    ];
    for (const [name, events] of states) {
      await send(app, page, ...events);
      await shoot(page, name);
    }
    await send(app, page, step(1), thinking("Deciding how the levels connect"));
    await page.waitForTimeout(48_000);
    await shoot(page, "first-8-quiet");
    await page.locator(".empty__card").getByRole("button", { name: "Stop" }).click();
    await shoot(page, "first-9-stopping");
  } finally {
    await app.close();
  }
});

test("with a map", async () => {
  run = newRun("slabyrinth-think-shots-", [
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
    { kind: "reply", parts: [{ type: "text", text: "First take on the crypt." }] },
  ]);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(SIZES[0] as { width: number; height: number });
    await finishSetup(page);
    const composer = page.getByLabel("Message Slabyrinth");
    await composer.fill("A crypt under a ruined abbey");
    await composer.press("Enter");
    await expect(page.getByRole("button", { name: /Approve plan v1/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".working")).toHaveCount(0, { timeout: 30_000 });
    const states: Array<[string, ChatEvent[]]> = [
      ["map-1-waiting", [...started("Move the stair away from the crypt door"), step(0)]],
      ["map-2-title", [thinking("Checking which rooms the new stair cuts through")]],
      ["map-3-revising", [tool("edit_plan"), progress("placing_openings", "Placing doors and stairs")]],
      ["map-4-checking", [progress("checking", "Checking the plan")]],
      [
        "map-5-thinking-after-change",
        [
          {
            type: "tool_call_finished",
            turnId: T,
            callId: "edit_plan",
            name: "edit_plan",
            ok: true,
            summary: "",
          },
          step(1),
          thinking(),
        ],
      ],
      ["map-6-looking", [tool("view_map_image")]],
      ["map-7-retrying", [retrying]],
      [
        "map-8-reply",
        [step(2), text("The stair now comes down in the **guardroom**, away from the crypt door.")],
      ],
    ];
    for (const [name, events] of states) {
      await send(app, page, ...events);
      await shoot(page, name);
    }
    await send(app, page, step(3), thinking("Checking which rooms the new stair cuts through"));
    await page.waitForTimeout(48_000);
    await shoot(page, "map-9-quiet");
    await page.locator(".working").getByRole("button", { name: "Stop" }).click();
    await shoot(page, "map-10-stopping");
    await send(app, page, done);
  } finally {
    await app.close();
  }
});
