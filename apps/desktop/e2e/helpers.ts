/**
 * Shared launch helpers for the e2e specs that drive the real app. Every launch is hidden
 * (SLABYRINTH_E2E=1: no window shown, no dialogs, memory clipboard, no TaleSpire lookup or launch),
 * uses a throwaway userData folder and the scripted provider instead of Anthropic.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, type ElectronApplication, type Page } from "@playwright/test";
import type { IpcRequests, Result } from "../src/shared/ipc";

export const mainEntry = fileURLToPath(new URL("../out-test/main/index.js", import.meta.url));

export interface Run {
  dir: string;
  userData: string;
  script: string;
  log: string;
}

/**
 * Every scripted create_plan carries a numeric seed: without one the app draws a random seed, and the build (what a
 * spec copies and checks) would change from run to run.
 */
function assertSeeded(steps: unknown[]): void {
  for (const s of steps) {
    const parts = (s as { parts?: unknown[] }).parts ?? [];
    for (const p of parts) {
      const c = p as { type?: string; name?: string; input?: { plan?: { seed?: unknown } } };
      if (c.type === "tool_call" && c.name === "create_plan" && typeof c.input?.plan?.seed !== "number")
        throw new Error("e2e script: a create_plan without a fixed plan.seed makes the build differ per run");
    }
  }
}

export function newRun(prefix: string, steps: unknown[]): Run {
  assertSeeded(steps);
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  const run = {
    dir,
    userData: path.join(dir, "userData"),
    script: path.join(dir, "steps.json"),
    log: path.join(dir, "requests.jsonl"),
  };
  writeFileSync(run.script, JSON.stringify(steps));
  return run;
}

export function cleanRun(run: Run): void {
  // the app may still be letting go of its folder
  rmSync(run.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

export async function launch(
  run: Run,
  extraEnv: Record<string, string> = {},
): Promise<{ app: ElectronApplication; page: Page }> {
  expect(
    existsSync(mainEntry),
    `${mainEntry} missing: run npm run build:test -w @slabyrinth/desktop first`,
  ).toBe(true);
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  delete env["ANTHROPIC_API_KEY"];
  // SLAB_E2E_SOFTWARE_GL=1 (local runs only, never set by CI): draw as Chromium does without a usable graphics card,
  // which CI's runners lack, to reproduce their results on a machine with one (naming SwiftShader instead, by
  // --use-angle, is not the same: that has a timer for its frames, and this has none)
  const gl = process.env["SLAB_E2E_SOFTWARE_GL"] === "1" ? ["--disable-gpu"] : [];
  const app = await electron.launch({
    args: [...gl, mainEntry],
    env: {
      ...env,
      SLABYRINTH_E2E: "1",
      SLABYRINTH_USER_DATA: run.userData,
      SLABYRINTH_E2E_PROVIDER_SCRIPT: run.script,
      SLABYRINTH_E2E_PROVIDER_LOG: run.log,
      ...extraEnv,
    },
    timeout: 30_000,
  });
  const page = await app.firstWindow();
  // The theme follows the system by default: pin the system scheme so runs (and screenshots) match on any machine.
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-slabyrinth-ready", "true");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  return { app, page };
}

/** The first-run setup, to an open workspace (a test key, no TaleSpire). */
export async function finishSetup(page: Page): Promise<void> {
  const setup = page.getByRole("dialog", { name: "Welcome to Slabyrinth" });
  await setup.getByLabel("Anthropic API key").fill("sk-ant-e2e-test-0000000000000000");
  await setup.getByRole("button", { name: "Check key" }).click();
  await expect(setup.getByText(/Key works/)).toBeVisible({ timeout: 15_000 });
  await setup.getByRole("button", { name: "Next" }).click();
  await setup.getByRole("button", { name: "Continue without it" }).click({ timeout: 15_000 });
  await setup.getByRole("button", { name: "Start mapping" }).click();
  await expect(setup).toBeHidden();
}

export const unwrap = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
};

export function invoke<C extends keyof IpcRequests>(
  page: Page,
  channel: C,
  req: IpcRequests[C]["req"],
): Promise<Result<IpcRequests[C]["res"]>> {
  return page.evaluate(([c, r]) => window.slabyrinth.invoke(c as never, r as never), [channel, req] as const);
}
