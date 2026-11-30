import { defineConfig } from "@playwright/test";

/**
 * The UX review walk (e2e/uxpass.shots.ts): a screenshot of every screen, kept out of `npm run test:e2e`.
 * Run `npm run capture:ux -w @slabyrinth/desktop`; it builds the test bundle (out-test/) first.
 * UXPASS_LABEL names the folder under docs/internal/ux-pass/ (git-ignored), e.g. "before" and "after".
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.shots.ts",
  timeout: 420_000,
  workers: 1,
  reporter: "list",
});
