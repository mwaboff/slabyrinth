/**
 * Approving a plan with problems, in the real app (real engine, IPC and UI; scripted provider in place of Anthropic;
 * hidden window): a vault that is walled in on purpose is a problem everywhere the app counts them, the GM approves it
 * anyway, it is built, and the build page still says so after a restart. A later version is asked about again.
 */
import { expect, test, type Page } from "@playwright/test";
import { approveSteps } from "./approveScript";
import { cleanRun, finishSetup, invoke, launch, newRun, unwrap, type Run } from "./helpers";

let run: Run;
test.afterEach(() => {
  cleanRun(run);
});

const known = (page: Page) => page.getByText("Approved with 1 known problem.");

test("a sealed vault is approved anyway, built, and remembered", async () => {
  test.setTimeout(240_000);
  run = newRun("slabyrinth-e2e-approve-", approveSteps(1, 1));
  let { app, page } = await launch(run);
  try {
    await finishSetup(page);
    const composer = page.getByLabel("Message Slabyrinth");
    await composer.fill("A crypt with a sealed vault");
    await composer.press("Enter");

    // ── the chip, the chat and the popover say the same ──
    const chip = page.locator(".issuechip");
    await expect(chip).toHaveText(/1 problem · \d+ warnings$/, { timeout: 60_000 });
    const warnings = /(\d+) warnings/.exec(await chip.innerText())?.[1] ?? "";
    await expect(page.getByText(`Still in v1: 1 problem · ${warnings} warnings`)).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole("button", { name: "Approve plan v1" }).click();
    let ask = page.getByRole("dialog", { name: "Approve v1" });
    await expect(ask.getByRole("heading")).toHaveText("v1 has 1 problem");
    await expect(ask.getByText(/Sealed Vault.* walled in/)).toBeVisible();
    await expect(ask.getByText(`${warnings} smaller notes`)).toBeVisible();
    await expect(ask.getByRole("button", { name: "Approve & build" })).toHaveCount(0);

    // ── approve anyway: built, with a quiet word about it ──
    await ask.getByRole("button", { name: "Approve anyway and build" }).click();
    await expect(page.getByRole("heading", { name: "Built from v1" })).toBeVisible({ timeout: 90_000 });
    await expect(known(page)).toBeVisible();
    await page.getByRole("button", { name: "Show it", exact: true }).click();
    await expect(page.getByText(/Sealed Vault.* walled in/).first()).toBeVisible();
    expect(unwrap(await invoke(page, "project:snapshot", undefined)).approvedVersion).toBe(1);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 15_000 });

    // ── after a restart it is worked out again ──
    await app.close();
    ({ app, page } = await launch(run));
    // (a computer without a key store, as Linux in CI, has forgotten the test key: give it again and start the page anew)
    unwrap(
      await invoke(page, "secrets:setApiKey", {
        providerId: "anthropic",
        apiKey: "sk-ant-e2e-test-0000000000000000",
        storage: "memory_only",
      }),
    );
    await page.reload();
    const home = page.getByRole("region", { name: "Continue" });
    await home.getByRole("button", { name: /Continue/ }).click();
    await page.getByRole("tab", { name: "Build", exact: true }).click();
    await expect(known(page)).toBeVisible({ timeout: 30_000 });

    // ── a new version is asked about like the first, from the build page too ──
    await page.getByLabel("Message Slabyrinth").fill("Write notes for the guardroom");
    await page.getByLabel("Message Slabyrinth").press("Enter");
    const rebuild = page.getByRole("button", { name: "Approve v2 & rebuild" });
    await expect(rebuild).toBeEnabled({ timeout: 60_000 });
    await rebuild.click();
    ask = page.getByRole("dialog", { name: "Approve v2" });
    await expect(ask.getByRole("heading")).toHaveText("v2 has 1 problem", { timeout: 30_000 });
    expect(unwrap(await invoke(page, "project:snapshot", undefined)).approvedVersion).toBe(1);
    await ask.getByRole("button", { name: "Ask Claude to fix it" }).click();
    await expect(ask).toHaveCount(0);
    await expect(page.getByLabel("Message Slabyrinth")).toHaveValue(/Please fix this problem.*Sealed Vault/);
  } finally {
    await app.close();
  }
});
