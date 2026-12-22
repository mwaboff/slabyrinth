/**
 * The outside world of the site capture's own build (electron.vite.config.ts beside this file): the e2e runs' inert
 * doubles, except that the files of one folder can be looked at: the TaleSpire install the capture names
 * (SLABYRINTH_CAPTURE_INSTALL), so the app draws the pieces' real shapes. Reading only (`ReadonlyFs` cannot write), and
 * no command, no registry, no process list: the game is never looked for, started or asked. Everything outside that
 * folder reads as missing, the user's Symbiotes folder above all: the app updates an add-on it finds there.
 * Never part of the app, nor of its tests.
 */
import * as path from "node:path";
import { nodeReadonlyFs } from "../../src/main/services/talespire/steamLocator";
import { outsideWorld as appWorld, type OutsideWorld } from "../../src/main/wiring/outsideWorld";

type Fs = OutsideWorld["locator"]["fs"];

/** `nodeReadonlyFs` for `root` and what is in it; nothing else is there. */
function only(root: string): Fs {
  const inside = (p: string): boolean => {
    const rel = path.relative(root, path.resolve(p));
    return !rel.startsWith("..") && !path.isAbsolute(rel);
  };
  const missing = (p: string): Promise<never> =>
    Promise.reject(new Error(`the site capture reads only the TaleSpire install, not ${p}`));
  return {
    stat: (p) => (inside(p) ? nodeReadonlyFs.stat(p) : Promise.resolve(null)),
    listDir: (p) => (inside(p) ? nodeReadonlyFs.listDir(p) : Promise.resolve([])),
    readFile: (p) => (inside(p) ? nodeReadonlyFs.readFile(p) : missing(p)),
    readText: (p) => (inside(p) ? nodeReadonlyFs.readText(p) : missing(p)),
  };
}

export function outsideWorld(...args: Parameters<typeof appWorld>): OutsideWorld {
  const install = process.env["SLABYRINTH_CAPTURE_INSTALL"];
  if (!args[0].safeMode || !install)
    throw new Error("only the site capture runs this build (SLABYRINTH_E2E, SLABYRINTH_CAPTURE_INSTALL)");
  const world = appWorld(...args);
  return { ...world, locator: { ...world.locator, fs: only(path.resolve(install)) } };
}
