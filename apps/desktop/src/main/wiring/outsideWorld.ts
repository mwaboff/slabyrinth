/**
 * The app's effects on the outside world, as the services take them: dialogs, the clipboard, opening links and
 * folders, the trash, and what the TaleSpire lookup reads (the Steam locator's files and commands, the process
 * probe), and the system-wide hotkeys. `safeMode` (smoke and e2e runs) swaps every one for an inert double: no
 * TaleSpire lookup/launch/focus, memory clipboard, no dialogs, a trash folder under the user data, memory hotkeys.
 */
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { execFile } from "node:child_process";
import { clipboard, dialog, globalShortcut, shell, type BrowserWindow } from "electron";
import type { HotkeyRegistrar } from "../services/talespire/link/hotkeys";
import type { Logger } from "../logger";
import { ClipboardService, memoryClipboard } from "../services/clipboardService";
import { cancelAllDialogs, type Dialogs } from "../services/dialogs";
import { nodeReadonlyFs, type LocatorEnv } from "../services/talespire/steamLocator";
import type { ProcessProbe } from "../services/talespire/taleSpireService";

/** A command's time limit, and its output limit, when the app runs one (registry and process queries). */
const EXEC_TIMEOUT_MS = 10_000;
const EXEC_MAX_BUFFER = 4 * 1024 * 1024;
/** The Steam locator's commands get a shorter limit: a slow registry query must not hold up the start. */
const LOCATOR_TIMEOUT_MS = 5000;

export interface OutsideWorld {
  dialogs: Dialogs;
  clipboard: ClipboardService;
  openExternal: (url: string) => Promise<void>;
  /** Opens a folder in the system's file manager ("" on success, as Electron's shell.openPath). */
  openPath: (dir: string) => Promise<string>;
  trashItem: (file: string) => Promise<void>;
  showItemInFolder: (file: string) => void;
  locator: LocatorEnv;
  probe: ProcessProbe;
  /** System-wide hotkeys (Electron globalShortcut); a memory fake in safe mode, so tests never grab a real key. */
  hotkeys: HotkeyRegistrar;
}

export function outsideWorld(
  opts: { safeMode: boolean; userData: string; logger: Logger },
  getWindow: () => BrowserWindow | null,
): OutsideWorld {
  return opts.safeMode ? inertWorld(opts.userData, opts.logger) : realWorld(getWindow);
}

function realWorld(getWindow: () => BrowserWindow | null): OutsideWorld {
  return {
    dialogs: electronDialogs(getWindow),
    clipboard: new ClipboardService(clipboard),
    openExternal: (url) => shell.openExternal(url),
    openPath: (dir) => shell.openPath(dir),
    trashItem: (file) => shell.trashItem(file),
    showItemInFolder: (file) => {
      shell.showItemInFolder(file);
    },
    locator: {
      platform: process.platform,
      homedir: os.homedir(),
      execFile: (f, a) => execFileP(f, a, { timeoutMs: LOCATOR_TIMEOUT_MS }),
      fs: nodeReadonlyFs,
    },
    hotkeys: {
      register: (accelerator, callback) => globalShortcut.register(accelerator, callback),
      unregister: (accelerator) => {
        globalShortcut.unregister(accelerator);
      },
    },
    probe: {
      execFile: execFileP,
      listProcDirs: () => fsp.readdir("/proc").catch(() => []),
      readCmdline: (pid) =>
        fsp.readFile(`/proc/${pid}/cmdline`, "utf8").then(
          (s) => s.replace(/\0/g, " "),
          () => null,
        ),
      env: process.env,
    },
  };
}

function inertWorld(userData: string, logger: Logger): OutsideWorld {
  const memory = memoryClipboard();
  // Safe mode only (e2e/smoke): lets a Playwright spec read `.last` via electronApp.evaluate.
  (globalThis as { __slabyrinthClipboard?: typeof memory }).__slabyrinthClipboard = memory;
  return {
    dialogs: {
      ...cancelAllDialogs,
      choose: (o) => {
        logger.info("safe mode: question answered by itself", { title: o.title });
        return cancelAllDialogs.choose(o);
      },
    },
    clipboard: new ClipboardService(memory),
    openExternal: (url) => {
      logger.info("safe mode: openExternal suppressed", { scheme: url.split(":")[0] });
      return Promise.resolve();
    },
    openPath: () => Promise.resolve(""),
    trashItem: async (file) => {
      const dir = path.join(userData, "trash");
      await fsp.mkdir(dir, { recursive: true });
      await fsp.rename(file, path.join(dir, `${String(Date.now())}-${path.basename(file)}`));
    },
    showItemInFolder: () => undefined,
    locator: { ...inertLocator, fs: testInstallFs(process.env["SLABYRINTH_TEST_INSTALL_DIR"]) },
    probe: inertProbe,
    hotkeys: memoryHotkeys(),
  };
}

/** Safe mode: hotkeys are only remembered, never registered with the system. An e2e spec can press one. */
export interface MemoryHotkeys extends HotkeyRegistrar {
  registered: Map<string, () => void>;
}

function memoryHotkeys(): MemoryHotkeys {
  const registered = new Map<string, () => void>();
  const r: MemoryHotkeys = {
    registered,
    register: (accelerator, callback) => {
      if (registered.has(accelerator)) return false;
      registered.set(accelerator, callback);
      return true;
    },
    unregister: (accelerator) => {
      registered.delete(accelerator);
    },
  };
  // Safe mode only (e2e/smoke): lets a Playwright spec see and press the hotkeys via electronApp.evaluate.
  (globalThis as { __slabyrinthHotkeys?: MemoryHotkeys }).__slabyrinthHotkeys = r;
  return r;
}

const execFileP = (
  file: string,
  args: string[],
  opts?: { timeoutMs?: number },
): Promise<{ stdout: string }> =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { windowsHide: true, timeout: opts?.timeoutMs ?? EXEC_TIMEOUT_MS, maxBuffer: EXEC_MAX_BUFFER },
      (err, stdout) => {
        if (err) reject(new Error(err.message, { cause: err }));
        else resolve({ stdout });
      },
    );
  });

function electronDialogs(getWindow: () => BrowserWindow | null): Dialogs {
  // (a question about the last save comes after the window is gone)
  const parent = (): BrowserWindow | undefined => {
    const w = getWindow();
    return w === null || w.isDestroyed() ? undefined : w;
  };
  return {
    async openFile(o) {
      const opts = {
        title: o.title,
        filters: o.filters,
        properties: ["openFile" as const],
        ...(o.defaultPath ? { defaultPath: o.defaultPath } : {}),
      };
      const w = parent();
      const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts);
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    async saveFile(o) {
      const opts = {
        title: o.title,
        defaultPath: o.defaultPath,
        filters: o.filters,
        properties: ["showOverwriteConfirmation" as const], // (Linux only asks when told to; the others always do)
      };
      const w = parent();
      const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts);
      return r.canceled || !r.filePath ? null : r.filePath;
    },
    async chooseFolder(o) {
      const opts = {
        title: o.title,
        properties: ["openDirectory" as const, "createDirectory" as const],
        ...(o.defaultPath ? { defaultPath: o.defaultPath } : {}),
      };
      const w = parent();
      const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts);
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    async confirm(o) {
      const opts = {
        type: "question" as const,
        title: o.title,
        message: o.message,
        buttons: [o.okLabel, o.cancelLabel],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        ...(o.detail ? { detail: o.detail } : {}),
      };
      const w = parent();
      const r = w ? await dialog.showMessageBox(w, opts) : await dialog.showMessageBox(opts);
      return r.response === 0;
    },
    async choose(o) {
      const opts = { ...o, type: "warning" as const, defaultId: 0, cancelId: 0, noLink: true };
      const w = parent();
      return (w ? await dialog.showMessageBox(w, opts) : await dialog.showMessageBox(opts)).response;
    },
  };
}

const disabled = (): Promise<never> => Promise.reject(new Error("disabled in safe mode"));

const inertLocator: LocatorEnv = {
  platform: process.platform,
  homedir: os.homedir(),
  execFile: disabled,
  fs: {
    stat: () => Promise.resolve(null),
    readFile: disabled,
    readText: disabled,
    listDir: () => Promise.resolve([]),
  },
};

/** Safe mode sees no file, or only those of the made-up TaleSpire install an e2e spec wrote and named. */
function testInstallFs(install: string | undefined): LocatorEnv["fs"] {
  if (install === undefined || install === "") return inertLocator.fs;
  const real = nodeReadonlyFs;
  const inside = (p: string): boolean => {
    const rel = path.relative(install, p);
    return !path.isAbsolute(rel) && rel.split(path.sep)[0] !== "..";
  };
  return {
    stat: (p) => (inside(p) ? real.stat(p) : inertLocator.fs.stat(p)),
    readFile: (p) => (inside(p) ? real.readFile(p) : disabled()),
    readText: (p) => (inside(p) ? real.readText(p) : disabled()),
    listDir: (p) => (inside(p) ? real.listDir(p) : inertLocator.fs.listDir(p)),
  };
}

const inertProbe: ProcessProbe = {
  execFile: disabled,
  listProcDirs: () => Promise.resolve([]),
  readCmdline: () => Promise.resolve(null),
  env: {},
};
