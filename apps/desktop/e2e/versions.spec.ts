/**
 * Every version Claude makes comes on screen as it is made and stays where it came in, in the real window with its real
 * fonts and layout (src/conformance/versions.conformance.test.tsx holds the order of main's events): the page is
 * measured in every frame of a run. A GM who reads further up is left there; one at the end is taken along.
 */
import { expect, test, type Page } from "@playwright/test";
import { cleanRun, finishSetup, launch, newRun, type Run } from "./helpers";
import { design, draft, edit, say, step } from "./versionScript";

/** `thinkMs`: how long Claude thinks between v1 and the others. */
const steps = (thinkMs: number) => [
  step([say("I'll start with the two levels under the abbey."), draft], 300),
  step([say("Two things for the altar."), design(2, "Bone altar"), design(3, "Drowned bell")], thinkMs),
  step([
    edit(4, "Set the wardens at their dice", ["The guardroom has three wardens", "They still play"]),
    edit(5, "Darker guardroom", ["Only one candle burns"]),
  ]),
  step([say("The crypt is ready to look at.")], 1500),
  // (the app asks once more, about the designs nobody has looked at)
  step([say("Both are yours to place.")]),
];

let run: Run;
test.afterEach(() => {
  cleanRun(run);
});

interface Frames {
  /** Every place each card has had in the thread, from its first frame on. */
  tops: Record<string, number[]>;
  /** The versions on screen, one list per change. */
  shown: string[][];
  /** How far the thread's end was from being in view, at most, in the frames after the first. */
  behind: number;
  /** Frames in which the working card was not below every version. */
  working: number;
}

/** Measures the chat in every frame from now on. */
async function watchFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const f: Frames = { tops: {}, shown: [], behind: 0, working: 0 };
    (window as unknown as { frames: Frames }).frames = f;
    const thread = document.querySelector<HTMLElement>(".thread");
    if (!thread) throw new Error("no thread");
    const place = (el: HTMLElement): number => {
      // in the thread, which moves itself when the brief above it grows; and where the layout puts it: a card that
      // comes in is moved by its animation, not by the layout
      let y = -thread.offsetTop;
      for (
        let e: HTMLElement | null = el;
        e && e !== thread.offsetParent;
        e = e.offsetParent as HTMLElement | null
      )
        y += e.offsetTop;
      return y;
    };
    const look = (): void => {
      const cards = [...document.querySelectorAll<HTMLElement>(".upd")];
      const names = cards.map((c) => c.querySelector(".vbadge")?.textContent ?? "");
      if (names.join() !== (f.shown.at(-1) ?? []).join()) f.shown.push(names);
      cards.forEach((c, i) => {
        const was = (f.tops[names[i] ?? ""] ??= []);
        const top = place(c);
        if (was.at(-1) !== top) was.push(top);
      });
      const working = document.querySelector<HTMLElement>(".working");
      const newest = cards.at(-1);
      if (working && newest && place(working) < place(newest) + newest.offsetHeight) f.working += 1;
      f.behind = Math.max(f.behind, thread.scrollHeight - thread.scrollTop - thread.clientHeight);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}
const frames = (page: Page): Promise<Frames> =>
  page.evaluate(() => (window as unknown as { frames: Frames }).frames);

test("five versions in one run: each comes as it is made, once, and stays where it came in", async () => {
  test.setTimeout(120_000);
  run = newRun("slabyrinth-e2e-versions-", steps(1500));
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await finishSetup(page);
    await page.waitForTimeout(1000);
    await watchFrames(page);
    const composer = page.getByLabel("Message Slabyrinth");
    await composer.fill("A crypt under a ruined abbey, half flooded");
    await composer.press("Enter");

    // while Claude still works, and long before its reply: the version, and what it changed
    const chat = page.getByRole("log", { name: "Conversation" });
    await expect(chat.getByText("Two levels under the abbey", { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator(".working")).toBeVisible();
    await expect(chat.getByText("Built Drowned bell")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".working")).toBeVisible();

    await expect(chat.getByText("The crypt is ready to look at.")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".working")).toHaveCount(0, { timeout: 15_000 });
    const first = await frames(page);
    expect(first.shown.at(-1)).toEqual(["v1", "v2", "v3", "v4", "v5"]);
    // never one twice, never one gone again, none before the one it follows
    first.shown.forEach((names, i) => {
      expect(names).toEqual(["v1", "v2", "v3", "v4", "v5"].slice(0, names.length));
      if (i > 0) expect(names.length).toBeGreaterThan(first.shown[i - 1]?.length ?? 0);
    });
    for (const [v, tops] of Object.entries(first.tops)) expect(tops, `places of ${v}`).toHaveLength(1);
    expect(first.working).toBe(0);
    // whoever is at the end stays at the end
    expect(first.behind).toBeLessThan(2);
    await expect(chat.getByRole("button", { name: "Undo" })).toHaveCount(1);
    await expect(chat.getByRole("alert")).toHaveCount(0);

    // comparing with an older one: its strip closes, and it goes by itself when another version is on the map
    const strip = page.locator(".comparechip");
    const compare = chat.getByRole("button", { name: "Compare with v4" });
    await compare.click();
    await expect(strip).toHaveText(/added · .* changed · .* removed/);
    await strip.getByRole("button", { name: "Stop comparing" }).click();
    await expect(strip).toHaveCount(0);
    await compare.click();
    await expect(strip).toBeVisible();
    await chat.getByRole("button", { name: "Undo" }).click();
    await expect(page.locator(".toast", { hasText: "Undid that change · back to v4" })).toBeVisible();
    await expect(strip).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("a GM who reads further up stays there while versions come in", async () => {
  test.setTimeout(120_000);
  run = newRun("slabyrinth-e2e-versions-", steps(8000));
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize({ width: 1440, height: 720 });
    await finishSetup(page);
    await page.waitForTimeout(1000);
    const composer = page.getByLabel("Message Slabyrinth");
    // (a long message: with v1 below it, the chat is longer than its pane)
    await composer.fill("A crypt under a ruined abbey, half flooded. ".repeat(12));
    await composer.press("Enter");
    const thread = page.locator(".thread");
    await expect(page.locator(".upd")).toHaveCount(1, { timeout: 30_000 });
    const beyond = (): Promise<number> => thread.evaluate((el) => el.scrollHeight - el.clientHeight);
    await expect.poll(beyond, { timeout: 30_000 }).toBeGreaterThan(80);
    await expect(page.locator(".working")).toBeVisible();
    const scrolled = (): Promise<number> => thread.evaluate((el) => el.scrollTop);
    await thread.hover();
    await page.mouse.wheel(0, -2000);
    await expect.poll(scrolled).toBe(0);
    await expect(page.locator(".upd")).toHaveCount(1);
    await expect(page.locator(".upd")).toHaveCount(5, { timeout: 30_000 });
    await expect(page.locator(".working")).toHaveCount(0, { timeout: 15_000 });
    expect(await scrolled()).toBe(0);
    expect(await beyond()).toBeGreaterThan(200);
  } finally {
    await app.close();
  }
});
