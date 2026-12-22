/**
 * The message queue in the real app (real engine, IPC and UI; scripted provider in place of Anthropic; hidden window):
 *  (a) while Claude works, Enter queues instead of being blocked; a queued message is edited and the queue reordered;
 *      each clean reply sends the next one, one per turn; a reply the GM stops pauses the queue, and it stays paused
 *      (through a later clean reply too) until the GM presses "Resume queue".
 *  (b) "Send now" stops the reply and sends the typed message, or a queued one out of turn; the rest of the queue goes
 *      on after the new reply.
 *  (c) leaving the project sends nothing: the queued words are in that project's message box when the GM comes back.
 *  (d) leaving it while Claude works stops the reply, and the app says so.
 */
import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { cleanRun, finishSetup, invoke, launch, newRun, unwrap, type Run } from "./helpers";

const say = (text: string) => ({ type: "text", text });
const usage = { inputTokens: 1000, outputTokens: 400, cacheReadTokens: 0, cacheWriteTokens: 0 };
const reply = (text: string, delayMs = 0) => ({ kind: "reply", usage, delayMs, parts: [say(text)] });

/** The conversation as the provider saw it in its latest request. */
function transcript(run: Run): Array<{ type: string; text?: string }> {
  if (!existsSync(run.log)) return [];
  const lines = readFileSync(run.log, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "");
  const last = lines.at(-1);
  if (last === undefined) return [];
  return (JSON.parse(last) as { transcript: Array<{ type: string; text?: string }> }).transcript;
}
/** The user messages the model was sent. */
const userTexts = (run: Run): string[] =>
  transcript(run)
    .filter((i) => i.type === "user")
    .map((i) => i.text ?? "");
const requests = (run: Run): number =>
  existsSync(run.log)
    ? readFileSync(run.log, "utf8")
        .split("\n")
        .filter((l) => l.trim() !== "").length
    : 0;

let run: Run;
test.afterEach(() => {
  cleanRun(run);
});

test("Queue: Enter queues while Claude works, an edit and a reorder stick, clean replies send one each, Stop pauses until Resume", async () => {
  test.setTimeout(180_000);
  run = newRun("slabyrinth-e2e-queue-", [
    reply("A crypt under the abbey: tell me more when you like.", 6000),
    reply("The hall is bigger now.", 8000),
    { kind: "hang" },
    reply("The braziers stay as they are."),
    reply("A balcony over the nave."),
  ]);
  const { app, page } = await launch(run);
  try {
    await finishSetup(page);
    const composer = page.getByLabel("Message Slabyrinth");
    const tray = page.getByRole("region", { name: "Queued messages" });
    const rows = tray.getByRole("listitem");
    const thread = page.getByRole("log", { name: "Conversation" });

    // ── one message, nothing running: sent at once, no queue ──
    await composer.fill("A crypt under a ruined abbey");
    await composer.press("Enter");
    await expect(page.getByRole("button", { name: "Stop (Esc)" })).toBeVisible();
    await expect(tray).toHaveCount(0);

    // ── Claude is working: Enter queues, the composer is free again ──
    await composer.fill("Make the hall biger");
    await composer.press("Enter");
    await expect(composer).toHaveValue("");
    await composer.fill("Add a balcony");
    await page.getByRole("button", { name: "Add to queue (Enter)" }).click();
    await expect(tray.getByText("2 messages queued")).toBeVisible();
    await expect(rows).toHaveText(["1Make the hall biger", "2Add a balcony"]);
    expect(requests(run)).toBe(1);

    // ── edit the first one in place, by keyboard ──
    await tray.getByRole("button", { name: "Edit queued message 1" }).click();
    const edit = tray.getByRole("textbox", { name: "Edit queued message 1" });
    await expect(edit).toBeFocused();
    await edit.fill("Make the hall bigger");
    await edit.press("Enter");
    await expect(rows).toHaveText(["1Make the hall bigger", "2Add a balcony"]);

    // ── the first reply finishes cleanly: the first queued message goes, alone ──
    await expect(thread.getByText("A crypt under the abbey: tell me more when you like.")).toBeVisible({
      timeout: 30_000,
    });
    await expect(thread.getByText("Make the hall bigger", { exact: true })).toBeVisible();
    await expect(tray.getByText("1 message queued")).toBeVisible();
    await expect(tray.getByText("It sends when this reply finishes.")).toBeVisible();
    await expect.poll(() => userTexts(run)).toEqual(["A crypt under a ruined abbey", "Make the hall bigger"]);

    // ── queue another while that one runs and move it to the front ──
    await composer.fill("Light the braziers");
    await composer.press("Enter");
    await expect(rows).toHaveText(["1Add a balcony", "2Light the braziers"]);
    await tray.getByRole("button", { name: "Move queued message 2 earlier" }).click();
    await expect(rows).toHaveText(["1Light the braziers", "2Add a balcony"]);

    // ── the second reply finishes: "Light the braziers" goes next (the new order), and that reply hangs ──
    await expect(thread.getByText("The hall is bigger now.")).toBeVisible({ timeout: 30_000 });
    await expect(thread.getByText("Light the braziers", { exact: true })).toBeVisible();
    await expect(rows).toHaveText(["1Add a balcony"]);
    await expect
      .poll(() => userTexts(run))
      .toEqual(["A crypt under a ruined abbey", "Make the hall bigger", "Light the braziers"]);

    // ── the GM stops it: the queue pauses and says why; nothing more is sent ──
    await page.getByRole("button", { name: "Stop (Esc)" }).click();
    await expect(tray.getByText("Queue paused")).toBeVisible();
    await expect(tray.getByText("You stopped a reply. Nothing more is sent until you resume.")).toBeVisible();
    const before = requests(run);
    await page.waitForTimeout(1500);
    expect(requests(run)).toBe(before);
    await expect(rows).toHaveText(["1Add a balcony"]);

    // ── a message sent directly goes at once; its clean reply does not restart the paused queue ──
    await expect(page.getByRole("button", { name: "Send (Enter)" })).toBeVisible();
    await composer.fill("Never mind the braziers");
    await composer.press("Enter");
    await expect(thread.getByText("The braziers stay as they are.")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Send (Enter)" })).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(tray.getByText("Queue paused")).toBeVisible();
    await expect(rows).toHaveText(["1Add a balcony"]);
    expect(userTexts(run)).toEqual([
      "A crypt under a ruined abbey",
      "Make the hall bigger",
      "Light the braziers",
      "Never mind the braziers",
    ]);

    // ── "Resume queue" is the way on ──
    await tray.getByRole("button", { name: "Resume queue" }).click();
    await expect(thread.getByText("A balcony over the nave.")).toBeVisible({ timeout: 30_000 });
    await expect(tray).toHaveCount(0);
    expect(userTexts(run)).toEqual([
      "A crypt under a ruined abbey",
      "Make the hall bigger",
      "Light the braziers",
      "Never mind the braziers",
      "Add a balcony",
    ]);
  } finally {
    await app.close();
  }
});

test("Send now: Ctrl+Enter interrupts Claude with the typed message, a row's button with a queued one, and the rest follows", async () => {
  test.setTimeout(120_000);
  const asks = "Shall I make the hall 12 squares wide?";
  run = newRun("slabyrinth-e2e-send-now-", [
    { kind: "hang", usage, stream: [{ type: "text_delta", text: asks }] },
    { kind: "hang", usage, stream: [{ type: "thinking", title: "Measuring the hall" }] },
    reply("Lit, and the hall is 10 wide."),
    reply("A balcony over the nave."),
  ]);
  const { app, page } = await launch(run);
  try {
    await finishSetup(page);
    const composer = page.getByLabel("Message Slabyrinth");
    const tray = page.getByRole("region", { name: "Queued messages" });
    const rows = tray.getByRole("listitem");
    const thread = page.getByRole("log", { name: "Conversation" });
    const working = page.locator(".working");

    await composer.fill("Make the hall bigger");
    await composer.press("Enter");
    await expect(thread.getByText(asks)).toBeVisible();
    await composer.fill("Add a balcony");
    await composer.press("Enter");
    await composer.fill("Light the braziers");
    await composer.press("Enter");

    // ── the typed message: the reply stops and it goes, past the two that wait ──
    await composer.fill("yes, but smaller");
    // (the three buttons fit beside the model's name)
    const box = await page.locator(".cbox").boundingBox();
    const queue = await page.getByRole("button", { name: "Add to queue (Enter)" }).boundingBox();
    if (box === null || queue === null) throw new Error("no composer");
    expect(queue.x + queue.width).toBeLessThan(box.x + box.width);
    await composer.press("Control+Enter");
    await expect(working).toContainText("Measuring the hall");
    await expect(composer).toHaveValue("");
    await expect(rows).toHaveText(["1Add a balcony", "2Light the braziers"]);
    await expect(tray.getByText("2 messages queued")).toBeVisible();
    expect(userTexts(run)).toEqual(["Make the hall bigger", "yes, but smaller"]);
    // the app's note goes with it; the stopped reply stays in the chat, above the new message
    expect(transcript(run).at(-2)?.type).toBe("context");
    await expect(thread.locator(".msg-user, .meta")).toHaveText([
      "Make the hall bigger",
      /^Stopped/,
      "yes, but smaller",
    ]);

    // ── a queued one, out of turn: Claude was thinking ──
    await tray.getByRole("button", { name: "Send queued message 2 now" }).click();
    await expect(thread.getByText("Lit, and the hall is 10 wide.")).toBeVisible();
    await expect(thread.getByText("Cut off while thinking.")).toBeVisible();

    // ── that reply ends cleanly, and the message that waited goes by itself ──
    await expect(thread.getByText("A balcony over the nave.")).toBeVisible();
    await expect(tray).toHaveCount(0);
    expect(userTexts(run)).toEqual([
      "Make the hall bigger",
      "yes, but smaller",
      "Light the braziers",
      "Add a balcony",
    ]);
  } finally {
    await app.close();
  }
});

test("a map left while Claude works: the app says that the reply was stopped", async () => {
  test.setTimeout(120_000);
  run = newRun("slabyrinth-e2e-left-", [{ kind: "hang" }, { kind: "hang" }]);
  const { app, page } = await launch(run);
  try {
    await finishSetup(page);
    const ask = async (text: string): Promise<string> => {
      await page.getByLabel("Message Slabyrinth").fill(text);
      await page.getByLabel("Message Slabyrinth").press("Enter");
      await expect(page.getByRole("button", { name: "Stop (Esc)" })).toBeVisible();
      const { filePath } = unwrap(await invoke(page, "project:snapshot", undefined));
      if (filePath === null) throw new Error("no map file");
      return filePath;
    };
    const told = page.getByText(/^Claude's reply on ".+" was stopped, because you left that map\.$/);

    // ── by going Home ──
    const first = await ask("A crypt under a ruined abbey");
    await page.getByRole("button", { name: /^Slabyrinth$/ }).click();
    await expect(told).toHaveText(`Claude's reply on "Untitled map" was stopped, because you left that map.`);
    // (nothing was used, so nothing is said of money)
    await page.getByRole("button", { name: /Continue/ }).click();
    await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
    await expect(page.getByTitle("Spent on this map")).toHaveCount(0);
    await expect(told).toHaveCount(0, { timeout: 15_000 });

    // ── by another map's file, double-clicked ──
    await page.keyboard.press("Control+n");
    await expect(page.getByText("Stopped", { exact: true })).toHaveCount(0);
    const second = await ask("A tower");
    expect(second).not.toBe(first);
    await app.evaluate(({ app: main }, f) => {
      main.emit("second-instance", {}, ["slabyrinth.exe", f], "");
    }, first);
    await expect(page.getByText("A crypt under a ruined abbey")).toBeVisible();
    await expect(told).toHaveCount(1);
    await expect(told).not.toContainText(`"Untitled map"`);
  } finally {
    await app.close();
  }
});

test("Queue: leaving the project sends nothing and keeps the queued words in its message box", async () => {
  test.setTimeout(120_000);
  run = newRun("slabyrinth-e2e-queue-leave-", [{ kind: "hang" }, reply("Never asked for.")]);
  const { app, page } = await launch(run);
  try {
    await finishSetup(page);
    const composer = page.getByLabel("Message Slabyrinth");
    const tray = page.getByRole("region", { name: "Queued messages" });

    await composer.fill("A crypt under a ruined abbey");
    await composer.press("Enter");
    await expect(page.getByRole("button", { name: "Stop (Esc)" })).toBeVisible();
    await composer.fill("Add a balcony");
    await composer.press("Enter");
    await composer.fill("Light the braziers");
    await composer.press("Enter");
    await composer.fill("and a half-written thought");
    await expect(tray.getByText("2 messages queued")).toBeVisible();
    await page.getByRole("button", { name: "Stop (Esc)" }).click();
    await expect(tray.getByText("Queue paused")).toBeVisible();

    // Home: the project closes; the queue is not sent, and the app says so
    await page.getByRole("button", { name: /^Slabyrinth$/ }).click();
    const cont = page.getByRole("region", { name: "Continue" });
    await expect(cont.getByRole("heading", { name: "Untitled map" })).toBeVisible();
    await expect(page.getByText("2 queued messages weren't sent.", { exact: true })).toBeVisible();
    const before = requests(run);
    expect(before).toBe(1);

    // back in: no queue, the words are in the message box
    await cont.getByRole("button", { name: /Continue/ }).click();
    await expect(page.getByLabel("Message Slabyrinth")).toHaveValue(
      "Add a balcony\n\nLight the braziers\n\nand a half-written thought",
    );
    await expect(tray).toHaveCount(0);
    await page.waitForTimeout(1000);
    expect(requests(run)).toBe(before);
  } finally {
    await app.close();
  }
});
