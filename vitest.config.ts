import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

/**
 * One Vitest run for the whole monorepo (`npm test`). Vitest 4+ replaced vitest.workspace.ts
 * with `test.projects`. Run one project with `npx vitest run --project <name>` or
 * `npm test -w <workspace>`.
 */

/**
 * A test builds whole maps, and the run shares the PC with the game, the app and other checkouts: under that load a
 * build that takes a second alone has passed Vitest's default of 5 s and failed as a timeout, a different test each
 * run. The limit is for a hung test, so it is set well clear of a slow one.
 */
const TEST_TIMEOUT_MS = 30_000;
export default defineConfig({
  test: {
    passWithNoTests: false,
    projects: [
      {
        test: {
          name: "core",
          root: "./packages/core",
          environment: "node",
          testTimeout: TEST_TIMEOUT_MS,
          include: ["test/**/*.test.ts", "src/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "render-canvas",
          root: "./packages/render-canvas",
          environment: "node",
          testTimeout: TEST_TIMEOUT_MS,
          include: ["test/**/*.test.ts", "src/**/*.test.ts"],
        },
      },
      ...["scene3d", "render-cli"].map((name) => ({
        test: {
          name,
          root: `./packages/${name}`,
          environment: "node" as const,
          testTimeout: TEST_TIMEOUT_MS,
          include: ["test/**/*.test.ts"],
        },
      })),
      {
        // Main-process build flag (electron.vite.config.ts): tests may load test-only code.
        define: { __SLABYRINTH_TEST_BUILD__: "true" },
        test: {
          name: "desktop-main",
          root: "./apps/desktop",
          environment: "node",
          testTimeout: TEST_TIMEOUT_MS,
          include: [
            "src/main/**/*.test.ts",
            "src/preload/**/*.test.ts",
            "src/shared/**/*.test.ts",
            // main and the renderer's fake bridge, side by side
            "src/conformance/**/*.test.ts",
            "scripts/**/*.test.ts",
          ],
        },
      },
      {
        plugins: [react()],
        // as above, for the conformance tests that put main behind the window
        define: { __SLABYRINTH_TEST_BUILD__: "true" },
        test: {
          name: "desktop-renderer",
          root: "./apps/desktop",
          environment: "jsdom",
          testTimeout: TEST_TIMEOUT_MS,
          include: ["src/renderer/**/*.test.{ts,tsx}", "src/conformance/**/*.test.tsx"],
          setupFiles: ["./src/renderer/test/setup.ts"],
          css: true,
        },
      },
      {
        // TaleSpire symbiotes: plain browser scripts, tested by loading them as the game does.
        test: {
          name: "symbiotes",
          root: "./symbiotes",
          environment: "node",
          testTimeout: TEST_TIMEOUT_MS,
          include: ["test/**/*.test.js"],
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**", "apps/desktop/src/**"],
      reporter: ["text", "html"],
      reportsDirectory: "coverage",
    },
  },
});
