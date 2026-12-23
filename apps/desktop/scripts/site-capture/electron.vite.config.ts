/**
 * The build `npm run capture:site` takes its pictures of: the test build, with one module swapped so the capture can
 * answer the app's file dialogs (world.ts). It goes to a folder of its own (out-site/), so no test ever runs it.
 */
import { fileURLToPath } from "node:url";
import { mergeConfig, type UserConfig } from "electron-vite";
import type { Plugin } from "vite";
import testBuild from "../../electron.vite.config";

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const outDir = (part: string) => ({ build: { outDir: here(`../../out-site/${part}`) } });

/** main/app.ts gets its outside world from world.ts, which wraps the app's own. */
const answeredDialogs: Plugin = {
  name: "site-capture-world",
  enforce: "pre",
  resolveId: (source, importer) =>
    source === "./wiring/outsideWorld" && importer?.replaceAll("\\", "/").endsWith("/src/main/app.ts")
      ? here("./world.ts")
      : null,
};

export default (): UserConfig =>
  mergeConfig(testBuild({ command: "build", mode: "test" }), {
    main: { ...outDir("main"), plugins: [answeredDialogs] },
    preload: outDir("preload"),
    renderer: outDir("renderer"),
  });
