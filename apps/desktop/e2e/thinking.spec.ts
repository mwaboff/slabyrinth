/**
 * Claude thinking is visible, and nothing else is said while it does (real engine, IPC and UI, scripted provider):
 * the first map's place shows the run from the moment the message is sent; a thought after a plan change says
 * "thinking", never "checking"; a lost connection in a thought counts down and goes on; Stop ends a silent thought.
 */
import { expect, test, type Page } from "@playwright/test";
import { thought } from "../src/main/agent/testing/thoughts";
import { cleanRun, finishSetup, launch, newRun, type Run } from "./helpers";
import { UI_EDIT, UI_PLAN } from "./uiScript";

const call = (callId: string, name: string, input: unknown) => ({ type: "tool_call", callId, name, input });
const say = (text: string) => ({ type: "text", text });

const STEPS = [
  {
    kind: "reply",
    startDelayMs: 2500,
    stream: thought("Deciding how the levels connect", 3000),
    parts: [
      call("tc", "create_plan", {
        replace: false,
        summary: "First draft",
        changes: ["Two levels"],
        plan: UI_PLAN,
      }),
    ],
  },
  { kind: "reply", stream: thought(3000), parts: [say("First take on the crypt.")] },
  {
    kind: "reply",
    parts: [
      call("te", "edit_plan", {
        baseVersion: 1,
        summary: "Guardroom notes",
        changes: ["Notes"],
        ops: [UI_EDIT],
      }),
    ],
  },
  {
    kind: "error",
    stream: thought("Reading the notes again", 1500),
    info: { kind: "network", retryable: true, message: "gone", retryAfterMs: 5000 },
  },
  { kind: "hang", stream: thought(500, "Looking at the guardroom door") },
];

let run: Run;
test.beforeEach(() => {
  run = newRun("slabyrinth-e2e-thinking-", STEPS);
});
test.afterEach(() => {
  cleanRun(run);
});

/** The line on the chat's card and the words of the stepper and the status bar. */
async function says(page: Page, line: string | RegExp, word: string): Promise<void> {
  await expect(page.locator(".working__step")).toHaveText(line, { timeout: 15_000 });
  await expect(page.locator(".step__live")).toHaveText(`· ${word.split(" ")[0]?.toLowerCase() ?? ""}`);
  await expect(page.locator(".statusbar__live")).toHaveText(`${word}…`);
}

test("a thought shows everywhere, from the first moment to Stop", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await finishSetup(page);
    const composer = page.getByLabel("Message Slabyrinth");
    await composer.fill("A crypt under a ruined abbey");
    await composer.press("Enter");

    // ── before the first map ──
    const stage = page.locator(".empty__card");
    await says(page, "Waiting for Claude", "Waiting for Claude");
    await expect(stage).toContainText("Waiting for Claude");
    await expect(page.getByRole("heading", { name: "No map yet" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Draw the first plan" })).toHaveCount(0);
    await says(page, "Thinking: Deciding how the levels connect", "Thinking");
    await expect(stage).toContainText("Thinking: Deciding how the levels connect");
    await expect(stage.getByRole("button", { name: "Stop" })).toBeEnabled();

    // ── the plan is there and Claude thinks again: that is what every place says ──
    await expect(page.getByRole("button", { name: /Approve plan v1/ })).toBeVisible({ timeout: 30_000 });
    await says(page, "Claude is thinking", "Thinking");
    await expect(page.locator(".revising")).toContainText("Thinking…");
    await expect(page.locator(".working")).toHaveCount(0, { timeout: 30_000 });

    // ── a change, then the connection breaks off in the thought after it ──
    await composer.fill("Write notes for the guardroom");
    await composer.press("Enter");
    await says(page, "Thinking: Reading the notes again", "Thinking");
    // (the change is in: the run went from v1 to v2 and still goes on)
    await expect(page.locator(".working__title")).toHaveText("Revising plan v1 → v2");
    await says(page, /^Connection lost\. Trying again in [1-4] s$/, "Retrying");
    await expect(page.getByText(/retrying in/)).toHaveCount(0);

    // ── a thought that says nothing more, stopped ──
    await says(page, "Thinking: Looking at the guardroom door", "Thinking");
    await page.locator(".revising").getByRole("button", { name: "Stop" }).click();
    await expect(page.locator(".working")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator(".statusbar__live")).toHaveCount(0);
    await expect(page.locator(".step--busy")).toHaveCount(0);
    await expect(page.getByText(/^Stopped\. A partial plan is never applied/)).toBeVisible();
  } finally {
    await app.close();
  }
});
