/**
 * Pictures of a run that makes several versions, at the moment after each one, at two window sizes, dark and light. A
 * camera, not a test (like uxpass.shots.ts): run `npm run capture:ux -w @slabyrinth/desktop -- versions`. Output:
 * docs/internal/v080/p2c-shots/ (git-ignored). The real engine and window with the scripted provider, which thinks long
 * enough after each step for the camera.
 */
import { mkdirSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { cleanRun, finishSetup, launch, newRun, type Run } from "./helpers";
import { design, draft, edit, say, step } from "./versionScript";

const outDir = fileURLToPath(new URL("../../../docs/internal/v080/p2c-shots/", import.meta.url));
mkdirSync(outDir, { recursive: true });

const HOLD = 14_000;
const SIZES = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "960x600", width: 960, height: 600 },
];

async function shoot(page: Page, name: string): Promise<void> {
  for (const theme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(outDir, `${name}-${size.name}-${theme}.png`) });
    }
  }
  await page.setViewportSize(SIZES[0] as { width: number; height: number });
}

let run: Run;
test.afterEach(() => {
  cleanRun(run);
});

test("a run with several versions", async () => {
  run = newRun("slabyrinth-version-shots-", [
    step([say("I'll start with the two levels under the abbey."), draft], 1500),
    step([say("The altar needs something of its own."), design(2, "Bone altar")], HOLD, "Choosing pieces"),
    step(
      [edit(3, "Moved the wardens to ④", ["The three wardens sit at their dice", "One candle burns"])],
      HOLD,
      "Placing the wardens",
    ),
    step(
      [
        design(4, "Drowned bell"),
        design(5, "Rotten rowing boat with a lantern on its bow"),
        design(6, "Bell rope"),
        design(7, "Broken oar"),
      ],
      HOLD,
      "Thinking about what floats",
    ),
    step([say("The crypt is ready: the wardens wait in ④, and the bell hangs over the water.")], HOLD),
    // (the app asks once more, about the designs nobody has looked at)
    step([say("The bell is yours to place.")]),
  ]);
  const { app, page } = await launch(run);
  try {
    await page.setViewportSize(SIZES[0] as { width: number; height: number });
    await finishSetup(page);
    await page.waitForTimeout(1000);
    const composer = page.getByLabel("Message Slabyrinth");
    await composer.fill("A crypt under a ruined abbey, half flooded");
    await composer.press("Enter");
    for (const n of [1, 2, 3, 7]) {
      await expect(page.locator(".upd")).toHaveCount(n, { timeout: 40_000 });
      await expect(page.locator(".working .playful__in")).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(600);
      await shoot(page, `v${String(n)}`);
    }
    await expect(page.locator(".working")).toHaveCount(0, { timeout: 60_000 });
    await shoot(page, "end");
    await page.getByRole("button", { name: "More about v7" }).click();
    await shoot(page, "end-more");
  } finally {
    await app.close();
  }
});
