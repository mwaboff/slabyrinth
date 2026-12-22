/**
 * Claude thinking is visible, and nothing else is said while it does (real engine, IPC and UI, scripted provider):
 * the first map's place shows the run from the moment the message is sent; a thought after a plan change says
 * "thinking", never "checking"; a lost connection in a thought counts down and goes on; Stop ends a silent thought.
 */
import { expect, test, type Page } from "@playwright/test";
import { thought } from "../src/main/agent/testing/thoughts";
import { THINKING_LINES } from "../src/renderer/features/chat/thinkingLines";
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

/** The line on the chat's card and the words of the stepper (`short`, where the word is too long for it) and status bar. */
async function says(page: Page, line: string | RegExp, word: string, short = word): Promise<void> {
  await expect(page.locator(".working__step")).toHaveText(line, { timeout: 15_000 });
  await expect(page.locator(".step__live")).toHaveText(`· ${short.toLowerCase()}`);
  await expect(page.locator(".statusbar__live")).toHaveText(`${word}…`);
}

/** The playful lines a card has no room for: measured on a copy of it, with a long clock and a scroll bar beside it. */
async function cutLines(page: Page, card: string): Promise<string[]> {
  return page.locator(card).evaluate((el, lines) => {
    const copy = el.cloneNode(true) as HTMLElement;
    el.after(copy);
    copy.style.width = `${el.getBoundingClientRect().width - 12}px`;
    const words = copy.querySelector(".playful__in");
    const clock = copy.querySelector(".working__time");
    if (!words || !clock) throw new Error("no playful line on this card");
    clock.textContent = "12:34";
    const cut = lines.filter((line) => {
      words.textContent = line;
      return words.scrollWidth > words.clientWidth;
    });
    copy.remove();
    return cut;
  }, THINKING_LINES);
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
    await says(page, "Waiting for Claude", "Waiting for Claude", "Working");
    await expect(stage).toContainText("Waiting for Claude");
    await expect(page.getByRole("heading", { name: "No map yet" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Draw the first plan" })).toHaveCount(0);
    await says(page, "Deciding how the levels connect", "Thinking");
    await expect(stage).toContainText("Deciding how the levels connect");
    await expect(stage.getByRole("button", { name: "Stop" })).toBeEnabled();
    // over the title a playful line, the same one on both cards; every one of them fits both
    const line = page.locator(".playful__in");
    await expect(line).toHaveCount(2);
    expect(THINKING_LINES).toContain(await line.first().textContent());
    expect(new Set(await line.allTextContents()).size).toBe(1);
    expect(await cutLines(page, ".working"), "cut in the chat's card").toEqual([]);
    expect(await cutLines(page, ".empty__card"), "cut in the first map's card").toEqual([]);

    // ── the plan is there and Claude thinks again: that is what every place says ──
    await expect(page.getByRole("button", { name: /Approve plan v1/ })).toBeVisible({ timeout: 30_000 });
    await says(page, "Thinking", "Thinking");
    await expect(page.locator(".revising")).toContainText("Thinking…");
    await expect(page.locator(".working")).toHaveCount(0, { timeout: 30_000 });

    // ── a change, then the connection breaks off in the thought after it ──
    await composer.fill("Write notes for the guardroom");
    await composer.press("Enter");
    await says(page, "Reading the notes again", "Thinking");
    // (\s: the number and its unit are held together by a no-break space)
    await says(page, /^Connection lost\. Trying again in [1-5]\ss$/, "Retrying");
    // (the change is in: the run went from v1 to v2 and still goes on)
    await expect(page.locator(".working__title")).toHaveText("Revising plan v1 → v2");
    await expect(page.getByText(/retrying in/)).toHaveCount(0);

    // ── a thought that says nothing more, stopped ──
    await page.emulateMedia({ reducedMotion: "reduce" });
    await says(page, "Looking at the guardroom door", "Thinking");
    // with reduced motion the words change and nothing moves
    const before = (await line.textContent()) ?? "";
    await expect(line).not.toHaveText(before, { timeout: 8000 });
    expect(await line.evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
    await expect(page.locator(".playful__out")).toBeHidden();
    for (const ring of await page.locator(".working .mark__maze").all())
      expect(await ring.evaluate((e) => getComputedStyle(e).transform)).toBe("none");
    await page.locator(".revising").getByRole("button", { name: "Stop" }).click();
    await expect(page.locator(".working")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator(".statusbar__live")).toHaveCount(0);
    await expect(page.locator(".step--busy")).toHaveCount(0);
    await expect(page.getByText(/^Stopped\. A partial plan is never applied/)).toBeVisible();
  } finally {
    await app.close();
  }
});
