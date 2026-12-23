/**
 * The outside world of the site capture's own build (electron.vite.config.ts beside this file): the e2e runs' inert
 * doubles, except that the capture answers the app's file dialogs. Never part of the app, nor of its tests.
 */
import * as path from "node:path";
import { outsideWorld as appWorld, type OutsideWorld } from "../../src/main/wiring/outsideWorld";

/**
 * What the capture answers in the app's file dialogs, set with electronApp.evaluate: the file to open, the folder to
 * save in. Unset, a dialog is cancelled, as in every e2e run.
 */
export interface CaptureFiles {
  open?: string;
  saveIn?: string;
}

export function outsideWorld(...args: Parameters<typeof appWorld>): OutsideWorld {
  if (!args[0].safeMode) throw new Error("only the site capture runs this build (SLABYRINTH_E2E)");
  const world = appWorld(...args);
  const files: CaptureFiles = {};
  (globalThis as { __slabyrinthCaptureFiles?: CaptureFiles }).__slabyrinthCaptureFiles = files;
  return {
    ...world,
    dialogs: {
      ...world.dialogs,
      openFile: () => Promise.resolve(files.open ?? null),
      chooseFolder: () => Promise.resolve(files.saveIn ?? null),
      saveFile: (o) =>
        Promise.resolve(
          files.saveIn === undefined ? null : path.join(files.saveIn, path.basename(o.defaultPath)),
        ),
    },
  };
}
