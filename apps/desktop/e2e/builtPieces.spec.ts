/**
 * Generator 8's budgets in the real app (scripted provider in place of Anthropic, no network): Settings › AI shows the
 * three new limits as Automatic with what they derive; the GM sets "Changes to built pieces per message" to 1; Claude
 * writes a design (a version that changes only what it builds from pieces) and the chat asks with the built-pieces
 * card; Keep going continues that budget; Claude ends without looking at the design, and the chat says so.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { cleanRun, invoke, launch, newRun, unwrap, type Run } from "./helpers";

const usage = { inputTokens: 1000, outputTokens: 400, cacheReadTokens: 0, cacheWriteTokens: 0 };
const call = (callId: string, name: string, input: unknown) => ({ type: "tool_call", callId, name, input });
const say = (text: string) => ({ type: "text", text });

const FIXTURE = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL("../../../packages/core/test/fixtures/plans/assembly-ground.json", import.meta.url),
    ),
    "utf8",
  ),
) as {
  levels: Array<Record<string, unknown>>;
  assemblies: Array<{
    id: string;
    name: string;
    meant: unknown;
    pieces: Record<string, string>;
    parts: unknown[];
  }>;
} & Record<string, unknown>;
const shelter = FIXTURE.assemblies[0];
if (!shelter) throw new Error("the fixture has no design");

/** The fixture as the model authors it: no assemblies, no placements (write_assembly brings the design). */
const AUTHORED = {
  ...Object.fromEntries(
    Object.entries(FIXTURE).filter(
      ([k]) => !["schema", "generator", "id", "assemblies", "pieces", "kits"].includes(k),
    ),
  ),
  levels: FIXTURE.levels.map((l) => ({ ...l, stamps: [] })),
};

const STEPS = [
  {
    kind: "reply",
    usage,
    parts: [
      call("tc", "create_plan", { replace: false, summary: "Yard", changes: ["A yard"], plan: AUTHORED }),
    ],
  },
  {
    kind: "reply",
    usage,
    parts: [
      call("tw", "write_assembly", {
        baseVersion: 1,
        id: shelter.id,
        name: shelter.name,
        meant: shelter.meant,
        pieces: Object.entries(shelter.pieces).map(([key, id]) => ({ key, id: id.slice(0, 8) })),
        parts: shelter.parts,
      }),
    ],
  },
  // after Keep going: Claude ends without a look (and again after the app's one reminder, when it can look at all)
  { kind: "reply", usage, parts: [say("The shelter is designed.")] },
  { kind: "reply", usage, parts: [say("Done without a close-up.")] },
];

let run: Run;
test.beforeEach(() => {
  run = newRun("slabyrinth-e2e-builtpieces-", STEPS);
});
test.afterEach(() => {
  cleanRun(run);
});

test("built pieces: their own limit and card, Keep going on that budget, and the unseen change said", async () => {
  test.setTimeout(150_000);
  const { app, page } = await launch(run);
  try {
    const setup = page.getByRole("dialog", { name: "Welcome to Slabyrinth" });
    await setup.getByLabel("Anthropic API key").fill("sk-ant-e2e-test-0000000000000000");
    await setup.getByRole("button", { name: "Check key" }).click();
    await expect(setup.getByText(/Key works/)).toBeVisible({ timeout: 15_000 });
    await setup.getByRole("button", { name: "Next" }).click();
    await setup.getByRole("button", { name: "Continue without it" }).click({ timeout: 15_000 });
    await setup.getByRole("button", { name: "Start mapping" }).click();
    await expect(setup).toBeHidden();
    await expect.poll(async () => (await invoke(page, "project:snapshot", undefined)).ok).toBe(true);

    // Settings > AI: the three new limits show what they derive; one change to built pieces per message
    await page.getByRole("button", { name: /^Settings/ }).click();
    const settings = page.getByRole("dialog", { name: "Settings" });
    const built = settings.getByRole("combobox", { name: "Changes to built pieces per message" });
    await expect(built.locator("option").first()).toHaveText("Automatic (16)");
    await expect(
      settings.getByRole("combobox", { name: "Close-ups per message" }).locator("option").first(),
    ).toHaveText("Automatic (12)");
    await expect(
      settings.getByRole("combobox", { name: "Steps per message" }).locator("option").first(),
    ).toHaveText("Automatic (60)");
    await built.selectOption("1");
    await expect
      .poll(
        async () => unwrap(await invoke(page, "settings:get", undefined)).agent?.maxAssemblyRevisionsPerTurn,
      )
      .toBe(1);
    await settings.getByRole("button", { name: "Done" }).click();

    const composer = page.getByLabel("Message Slabyrinth");
    await composer.fill("A brick-backed shelter in a yard");
    await composer.press("Enter");
    const card = page.getByRole("status", { name: "Claude is waiting for you" });
    await expect(card).toContainText(
      "Claude has changed its built pieces once for this message and wants to keep going.",
      { timeout: 60_000 },
    );
    expect(unwrap(await invoke(page, "project:snapshot", undefined)).head).toBe(2);
    await expect(card.getByRole("button", { name: "Change the limit…" })).toHaveAttribute(
      "title",
      "Settings › AI › Changes to built pieces per message",
    );

    await card.getByRole("button", { name: "Keep going (up to 1 more change)" }).click();
    await expect(
      page.getByText(/^(The shelter is designed\.|Done without a close-up\.)$/).last(),
    ).toBeVisible({
      timeout: 60_000,
    });
    await expect(card).toHaveCount(0);
    await expect(
      page.getByText("Claude did not look at the last change to Brick-backed shelter."),
    ).toBeVisible({
      timeout: 30_000,
    });
  } finally {
    await app.close();
  }
});
