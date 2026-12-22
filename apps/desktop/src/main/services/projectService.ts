import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import {
  approvalGate,
  approve as approveHistory,
  parseBriefPatch,
  parsePlan,
  patchBrief,
  planGate,
  TEXT_EDIT_FIELDS,
  textEditPlan,
} from "@slabyrinth/core";
import type { ApplyResult, DesignBrief, LevelId, MapPlan, PlanDiff, PlanOp } from "@slabyrinth/core";
import type { ChatItem, Cost, ModelSelection, Usage } from "../agent/provider/types";
import type { IpcEvents, IpcRequests, ProjectSnapshot } from "../../shared/ipc";
import { firstFreeName, nameProblem, sanitizeFileName, tidyName } from "../../shared/mapName";
import type { BuildRecord, ChatMessageMeta, Conversation, ProjectFile } from "../../shared/project";
import type { Logger } from "../logger";
import type { PlanCorePort } from "../ports/core";
import type { CommitVersionInput } from "../ports/engine";
import { moveFile, nodeAtomicFs, writeFileAtomic } from "../util/atomicWrite";
import { FileSteps, orTimeOut } from "../util/deadline";
import { checkLocalPath, pathKey } from "../util/safePath";
import { AppFailure, fileTrouble, isFileError, isNodeError } from "../util/errors";
import { mapPart } from "./cardPicture";
import { PROJECT_FILTER, type Dialogs } from "./dialogs";
import type { EmitEvent } from "./events";
import * as history from "./history";
import {
  activeConversation,
  buildSnapshot,
  countRooms,
  derivePhase,
  newConversation,
  newProjectFile,
  parseProject,
  readProjectBytes,
  serializeProject,
  UNKNOWN_CONVERSATION_DEFAULTS,
  versionSummary,
  type ConversationDefaults,
} from "./projectFile";
import { ProjectLock, defaultLockEnv, type AcquireResult, type LockEnv } from "./projectLock";
import type { SettingsStore } from "./settingsStore";

/**
 * ProjectService (architecture §6.1, §6.4): owns the authoritative state of the ONE open project.
 * The engine (through EngineHost) and the UI (through IPC) mutate it only through this class.
 *  - autosave: every mutation schedules a write (debounced 1 s); `flush()` writes now;
 *  - a write that fails is tried again by itself, ever more slowly, and with the next change. One that goes on failing
 *    is told to the window (`saveFailed`); a map that is left with it asks the GM first (`saveOrAsk`);
 *  - crash-safe writes (temp + fsync + rename, `.bak` of the previous good copy), serialized;
 *  - single-writer lock (`<file>.lock`), migration hook (core migrateProject), recent index.
 */
export const PROJECT_EXT = ".slabyrinth";
/** Largest plan JSON file accepted by Import plan. */
const PLAN_FILE_MAX_BYTES = 16 * 1024 * 1024;
/** The pause after a save that failed; each further one doubles it, up to the longest. */
const RETRY_MS = 2000;
const RETRY_LONGEST_MS = 60_000;
/** How long one file step may take (a drive that is gone may never answer): less than half of a quit's SAVE_LIMIT_MS. */
const STEP_LIMIT_MS = 8000;

export interface ProjectServiceDeps {
  settings: SettingsStore;
  core: PlanCorePort;
  dialogs: Dialogs;
  emit: EmitEvent;
  logger: Logger;
  appVersion: string;
  trashItem: (file: string) => Promise<void>;
  showItemInFolder: (file: string) => void;
  /** The top left part of a picture (both PNG, base64). */
  cropPng: (pngBase64: string, part: { width: number; height: number }) => string;
  lockEnv?: LockEnv;
  autosaveDelayMs?: number;
  /** For tests: RETRY_MS and STEP_LIMIT_MS. */
  retryMs?: number;
  stepLimitMs?: number;
  /** Injected for crash tests; default writeFileAtomic with `.bak` rotation. */
  writeFile?: (file: string, data: string) => Promise<void>;
  /** Injected for tests of a file that can't be moved, or moves slowly; default moveFile. */
  moveFile?: (from: string, to: string) => Promise<void>;
  now?: () => Date;
}

type Thumbnail = NonNullable<ProjectFile["thumbnail"]>;

interface OpenState {
  project: ProjectFile;
  filePath: string;
  lock: ProjectLock | null;
  revision: number;
  savedRevision: number;
  /** Its writes, one after the other (another object once it moved: what still waits for the old place is dropped). */
  writes: { tail: Promise<void> };
  /** Since when its saves fail, how often, and whether the window was told; null: the last one went well. */
  failing: { since: number; times: number; told: boolean } | null;
  busy: { turnId: string } | null;
  planCache: Map<number, MapPlan>;
  lastEmitted: IpcEvents["project:changed"] | null;
}

export interface ProjectListEntry {
  path: string;
  name: string;
  updatedAt: string;
  exists: boolean;
  levels: number;
  rooms: number;
  phase: "brief" | "plan" | "build";
  thumbnailPng?: string;
}

export interface EngineHooks {
  onClosing(): Promise<void>;
  onOpened(): void;
  conversationDefaults(selection: ModelSelection): ConversationDefaults;
}

/** The file a map called `name` has in `folder`. */
const projectFileFor = (folder: string, name: string): string =>
  path.join(folder, `${sanitizeFileName(name)}${PROJECT_EXT}`);
/** What a map is called after its file. */
const nameOfFile = (file: string): string => path.basename(file, PROJECT_EXT);

export class ProjectService {
  private state: OpenState | null = null;
  private timer: NodeJS.Timeout | null = null;
  /** A question about a map that can't be saved: on screen now, and when the last one was answered (0: never). */
  private asking = false;
  private answeredAt = 0;
  private mayAsk = true;
  private hooks: EngineHooks | null = null;
  private readonly listCache = new Map<string, { mtimeMs: number; size: number; entry: ProjectListEntry }>();
  /** The project whose snapshot the renderer was last handed (`handedToRenderer`): its view-state saves are for it. */
  private rendererProjectId: string | null = null;
  /** Project paths main has handed to the renderer (list, recents, dialogs, create/duplicate results). */
  private readonly knownPaths = new Set<string>();
  /** Where a rename took a map's file, by its old path: a list drawn before the rename still opens the map. */
  private readonly movedTo = new Map<string, string>();
  /**
   * open/new/close/rename/duplicate/trash/import run one at a time: a lock is never replaced without release(), and no
   * two maps are given the same free name.
   */
  private lifecycleChain: Promise<unknown> = Promise.resolve();

  private lifecycle<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lifecycleChain.catch(() => undefined).then(fn);
    this.lifecycleChain = run;
    return run;
  }

  private remember(p: string): string {
    this.knownPaths.add(pathKey(p));
    // (a map is here now: once its file is gone, the path must not lead to the one that was here before)
    this.movedTo.delete(pathKey(p));
    return p;
  }

  /**
   * A project path from the renderer: local, absolute, normalised `.slabyrinth` (checkLocalPath) AND
   * one main handed out (project:list, recents, a native dialog pick, a create/duplicate/copy result).
   */
  acceptProjectPath(raw: string): string {
    const p = checkLocalPath(raw, { ext: PROJECT_EXT });
    const key = pathKey(p);
    const known =
      this.knownPaths.has(key) ||
      this.deps.settings.get().projects.recent.some((r) => pathKey(r) === key) ||
      (this.state !== null && pathKey(this.state.filePath) === key);
    if (!known) throw new AppFailure("validation", "That map isn't one Slabyrinth listed.");
    return p;
  }

  /** Every step on a map's file is taken here: nothing in the queue below waits for a drive without a limit. */
  private readonly files: FileSteps;

  constructor(private readonly deps: ProjectServiceDeps) {
    this.files = new FileSteps(deps.stepLimitMs ?? STEP_LIMIT_MS);
  }

  setEngineHooks(hooks: EngineHooks | null): void {
    this.hooks = hooks;
  }

  // ───────────────────────────── lifecycle ─────────────────────────────

  get isOpen(): boolean {
    return this.state !== null;
  }

  get filePath(): string | null {
    return this.state?.filePath ?? null;
  }

  private now(): Date {
    return this.deps.now ? this.deps.now() : new Date();
  }

  private projectsFolder(): string {
    return this.deps.settings.get().projects.folder;
  }

  private convDefaults(selection: ModelSelection): ConversationDefaults {
    return this.hooks?.conversationDefaults(selection) ?? UNKNOWN_CONVERSATION_DEFAULTS;
  }

  create(req: IpcRequests["project:new"]["req"]): Promise<ProjectSnapshot> {
    return this.lifecycle(() => this.createInner(req));
  }

  private async createInner(req: IpcRequests["project:new"]["req"]): Promise<ProjectSnapshot> {
    // (its file first: when it can't be made, the map that is open stays open)
    const { project, file, lock } = await this.newFile(req).catch((err: unknown) => {
      if (!isFileError(err)) throw err;
      this.deps.logger.error("new project not written", { error: err });
      throw new AppFailure(
        "io",
        `${fileTrouble(err, "your maps folder")} You can choose another folder in Settings › Maps & storage.`,
      );
    });
    await this.closeInner({});
    this.state = this.openState(project, file, lock);
    await this.recent("touchRecent", file);
    this.deps.logger.info("project created", { file, projectId: project.id });
    this.hooks?.onOpened();
    this.emitChanged();
    return this.snapshot();
  }

  /** A new map's file, written and locked. */
  private async newFile(
    req: IpcRequests["project:new"]["req"],
  ): Promise<{ project: ProjectFile; file: string; lock: ProjectLock }> {
    const settings = this.deps.settings.get();
    const folder = this.projectsFolder();
    await this.files.take(folder, () => fsp.mkdir(folder, { recursive: true }));
    const name = await this.freeName(folder, tidyName(req.name ?? "") || "Untitled map");
    const selection = req.selection ?? settings.defaultSelection;
    const project = newProjectFile({
      name,
      selection,
      appVersion: this.deps.appVersion,
      conversation: this.convDefaults(selection),
    });
    // The default game system from settings (UX setup step 3) starts the brief as the GM's own value.
    if (settings.defaultSystem !== null)
      project.brief.system = { value: settings.defaultSystem.system, source: "user" };
    const file = projectFileFor(folder, name);
    const got = await this.lock(file);
    if (!got.ok) throw new AppFailure("busy", "That project file is in use by another Slabyrinth window.");
    try {
      await this.write(file, project);
    } catch (err) {
      await this.unlock(got.lock);
      throw err;
    }
    this.remember(file);
    return { project, file, lock: got.lock };
  }

  /** (A settings file that can't be written, which the store logs, never keeps a map from being opened or saved.) */
  private async recent(what: "touchRecent" | "removeRecent", file: string): Promise<void> {
    await orTimeOut(this.deps.settings[what](file), this.files.limitMs).catch(() => undefined);
  }

  /** One file step on a map's file, in its folder's turn and with a time limit: nothing here waits for a drive without. */
  private step<T>(file: string, step: () => Promise<T>, undo?: (late: T) => Promise<unknown>): Promise<T> {
    return this.files.take(path.dirname(file), step, undo);
  }

  private lock(file: string, opts?: Parameters<typeof ProjectLock.acquire>[2]): Promise<AcquireResult> {
    return this.step(
      file,
      () => ProjectLock.acquire(file, this.deps.lockEnv ?? defaultLockEnv(), opts),
      async (late) => (late.ok ? late.lock.release() : undefined),
    );
  }

  private async unlock(lock: ProjectLock | null): Promise<void> {
    lock?.leave();
    if (lock) await this.step(lock.path, () => lock.release()).catch(() => undefined);
  }

  /**
   * Opens a project; no path → native open dialog. Returns null when the user cancels. A given path
   * must pass acceptProjectPath (renderer-supplied); `trusted` is for paths main itself found
   * (file association, last project on launch).
   */
  open(req: { path?: string | undefined }, trusted = false): Promise<ProjectSnapshot | null> {
    return this.lifecycle(() => this.openInner(req, trusted));
  }

  private async openInner(
    req: { path?: string | undefined },
    trusted: boolean,
  ): Promise<ProjectSnapshot | null> {
    let file = req.path === undefined || trusted ? req.path : this.acceptProjectPath(req.path);
    if (file === undefined) {
      const picked = await this.deps.dialogs.openFile({
        title: "Open map",
        filters: [PROJECT_FILTER],
        defaultPath: this.projectsFolder(),
      });
      if (picked === null) return null;
      file = picked;
    }
    file = path.resolve(file);
    for (let to = this.movedTo.get(pathKey(file)); to !== undefined; to = this.movedTo.get(pathKey(file))) {
      if (await this.exists(file)) break; // another map has the old name now
      file = to;
    }
    if (this.state && samePath(this.state.filePath, file)) return this.snapshot();

    const loaded = await this.readForOpen(file);
    if (loaded === null) return null;

    // (its lock first: when it can't be had, the map that is open stays open)
    let lock = await this.lock(file);
    if (!lock.ok) {
      const other = lock.holder.host !== (this.deps.lockEnv ?? defaultLockEnv()).host;
      const go = await this.deps.dialogs.confirm({
        title: "Project in use",
        message: other
          ? `This map seems to be open on another computer (${lock.holder.host}).`
          : "This map is open in another Slabyrinth window.",
        detail: "Opening it here as well can lose changes made in the other window. Open it anyway?",
        okLabel: "Open anyway",
        cancelLabel: "Cancel",
      });
      if (!go) throw new AppFailure("busy", "That map is open somewhere else.");
      lock = await this.lock(file, { force: true });
      if (!lock.ok) throw new AppFailure("busy", "That map is open somewhere else.");
    }
    await this.closeInner({});
    this.state = this.openState(loaded.project, file, lock.lock);
    this.remember(file);
    if (loaded.migratedFrom !== null || loaded.dirty) {
      this.state.revision = 1; // write the upgraded/recovered file back
      if (loaded.migratedFrom !== null) {
        const before = `${file}.v${String(loaded.migratedFrom)}.bak`;
        await this.step(file, () => fsp.copyFile(file, before)).catch(() => undefined);
      }
      this.scheduleSave();
    }
    this.verifyHead();
    await this.recent("touchRecent", file);
    this.deps.logger.info("project opened", {
      file,
      projectId: loaded.project.id,
      migratedFrom: loaded.migratedFrom,
    });
    this.hooks?.onOpened();
    this.emitChanged();
    return this.snapshot();
  }

  private async readForOpen(
    file: string,
  ): Promise<{ project: ProjectFile; migratedFrom: number | null; dirty: boolean } | null> {
    let bytes: Buffer;
    try {
      bytes = await this.step(file, () => readProjectBytes(file));
    } catch (err) {
      if (isNodeError(err) && err.code === "ENOENT") {
        await this.recent("removeRecent", file);
        throw new AppFailure("not_found", "That map file no longer exists.");
      }
      throw err;
    }
    const migrate = (json: unknown): unknown => this.deps.core.migrateProject(json);
    const outcome = parseProject(bytes, migrate);
    if (outcome.ok) return { project: outcome.project, migratedFrom: outcome.migratedFrom, dirty: false };
    if (outcome.reason !== "corrupt" && outcome.reason !== "invalid")
      throw new AppFailure("validation", outcome.message);

    // Damaged file: offer the previous good copy (architecture §6.4).
    const bak = `${file}.bak`;
    let bakBytes: Buffer | null;
    try {
      bakBytes = await this.step(bak, () => readProjectBytes(bak));
    } catch {
      bakBytes = null;
    }
    const bakOutcome = bakBytes ? parseProject(bakBytes, migrate) : null;
    if (!bakOutcome?.ok) throw new AppFailure("validation", outcome.message);
    const useBak = await this.deps.dialogs.confirm({
      title: "Damaged map file",
      message: "This map file is damaged. Open the last good copy instead?",
      detail: `The backup was saved ${bakOutcome.project.updatedAt}. The damaged file is kept next to it as .damaged.`,
      okLabel: "Open backup",
      cancelLabel: "Cancel",
    });
    if (!useBak) return null;
    await this.step(file, () => fsp.copyFile(file, `${file}.damaged`)).catch(() => undefined);
    this.deps.logger.warn("project recovered from .bak", { file });
    return { project: bakOutcome.project, migratedFrom: bakOutcome.migratedFrom, dirty: true };
  }

  private openState(project: ProjectFile, filePath: string, lock: ProjectLock | null): OpenState {
    return {
      project,
      filePath,
      lock,
      revision: 0,
      savedRevision: 0,
      writes: { tail: Promise.resolve() },
      failing: null,
      busy: null,
      planCache: new Map(),
      lastEmitted: null,
    };
  }

  /** Head plan must equal reconstruct(history, head); the denormalized copy wins if replay is impossible. */
  private verifyHead(): void {
    const s = this.state;
    if (!s || s.project.history.head === 0) return;
    try {
      const rebuilt = history.reconstruct(
        s.project.history,
        s.project.history.head,
        this.deps.core.rules(),
        s.planCache,
      );
      if (JSON.stringify(rebuilt) !== JSON.stringify(s.project.plan)) {
        this.deps.logger.warn("head plan differs from history replay; keeping the stored plan", {
          head: s.project.history.head,
        });
      }
    } catch (err) {
      this.deps.logger.warn("history replay unavailable on open", { error: err });
    }
    if (s.project.plan) s.planCache.set(s.project.history.head, s.project.plan);
  }

  close(req: { discardUnsaved?: boolean | undefined }): Promise<{ closed: boolean }> {
    return this.lifecycle(() => this.closeInner(req));
  }

  private async closeInner(req: { discardUnsaved?: boolean | undefined }): Promise<{ closed: boolean }> {
    const s = this.state;
    if (!s) return { closed: true };
    if (this.hooks)
      await orTimeOut(this.hooks.onClosing(), this.files.limitMs).catch((err: unknown) => {
        this.deps.logger.warn("engine onClosing failed", { error: err });
      });
    if (req.discardUnsaved !== true) await this.saveOrAsk(s);
    this.clearTimer();
    await s.writes.tail.catch(() => undefined);
    await this.unlock(s.lock);
    this.state = null;
    this.deps.logger.info("project closed", { file: s.filePath });
    return { closed: true };
  }

  /**
   * The save before a map is left. When it can't be written the GM decides: try again, save it somewhere else, or close
   * it without its last changes. Nothing is lost without an answer, and the last one always ends it.
   */
  private async saveOrAsk(s: OpenState): Promise<void> {
    /** Null once saved; else why not, naming the folder that was written to. */
    const tried = (saving: Promise<void>, file: string): Promise<string | null> =>
      saving.then(
        () => null,
        (err: unknown) => (err instanceof AppFailure ? err.message : fileTrouble(err, path.dirname(file))),
      );
    let why = await tried(this.flushPatiently(s), s.filePath);
    while (why !== null) {
      if (!this.mayAsk) {
        this.deps.logger.error("closed without its last changes: the system is shutting down", {
          file: s.filePath,
        });
        return;
      }
      const question = {
        title: "Map not saved",
        message: `Your last changes to "${s.project.name}" aren't saved.`,
        detail: `${why} If you close the map without saving, those changes are lost.`,
        buttons: ["Try again", "Save somewhere else…", "Close without saving"],
      };
      const answer = await this.ask(() => this.deps.dialogs.choose(question));
      if (answer === 2) {
        this.deps.logger.warn("closed without its last changes: the GM chose so", { file: s.filePath });
        return;
      }
      if (answer === 0) why = await tried(this.flushPatiently(s), s.filePath);
      else {
        const target = await this.askElsewhere(s);
        if (target !== null) why = await tried(this.goOnIn(s, target), target);
      }
    }
  }

  /** Where a map whose own file can't be written goes on. (No folder is named: its own is the one that fails.) */
  private askElsewhere(s: OpenState): Promise<string | null> {
    return this.askWhere("Save the map somewhere else", `${sanitizeFileName(s.project.name)}${PROJECT_EXT}`);
  }

  /**
   * The file a map is to be saved as. It always ends in the map extension, without which it would be listed but never
   * open again: a name typed with another one gets it added, and the question about a file that is already there, which
   * the dialog asked for the typed name, is asked for the real one.
   */
  private askWhere(title: string, defaultPath: string): Promise<string | null> {
    return this.ask(async () => {
      const typed = await this.deps.dialogs.saveFile({ title, defaultPath, filters: [PROJECT_FILTER] });
      if (typed === null || typed.toLowerCase().endsWith(PROJECT_EXT)) return typed;
      const file = `${typed}${PROJECT_EXT}`;
      if (!(await this.exists(file).catch(() => false))) return file;
      const replace = await this.deps.dialogs.confirm({
        title,
        message: `"${path.basename(file)}" already exists. Replace it?`,
        okLabel: "Replace",
        cancelLabel: "Cancel",
      });
      return replace ? file : null;
    });
  }

  private exists(file: string): Promise<boolean> {
    return this.step(file, () => nodeAtomicFs.exists(file));
  }

  /** Shows a question, and keeps when it was last on screen (`askedAt`). */
  private async ask<T>(question: () => Promise<T>): Promise<T> {
    this.asking = true;
    try {
      return await question();
    } finally {
      this.asking = false;
      this.answeredAt = Date.now();
    }
  }

  /** When the GM was last asked about a map that can't be saved: now while the question is on screen, 0 if never. */
  get askedAt(): number {
    return this.asking ? Date.now() : this.answeredAt;
  }

  /** The system is shutting down: a question now would only hold it up. */
  stopAsking(): void {
    this.mayAsk = false;
  }

  /** Releases the lock synchronously (process exit after a failed flush). */
  releaseLockSync(unlinkSync: (p: string) => void): void {
    this.state?.lock?.releaseSync(unlinkSync);
  }

  snapshot(): ProjectSnapshot {
    const s = this.require();
    return buildSnapshot(s.project, s.filePath, s.revision !== s.savedRevision, s.busy);
  }

  getProject(): Readonly<ProjectFile> | null {
    return this.state?.project ?? null;
  }

  // ───────────────────────────── persistence ─────────────────────────────

  private require(): OpenState {
    if (!this.state) throw new AppFailure("no_project", "No map is open.");
    return this.state;
  }

  /** Applies a mutation to the open project and schedules an autosave. */
  mutate<T>(fn: (p: ProjectFile) => T): T {
    const s = this.require();
    const result = fn(s.project);
    s.project.updatedAt = this.now().toISOString();
    s.revision += 1;
    this.scheduleSave();
    this.emitChanged();
    return result;
  }

  private scheduleSave(afterMs = this.deps.autosaveDelayMs ?? 1000): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush().catch((err: unknown) => {
        this.deps.logger.error("autosave failed", { error: err });
      });
    }, afterMs);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Writes the open project now if it changed. Writes are serialized; the latest state wins. */
  flush(): Promise<void> {
    this.clearTimer();
    const s = this.state;
    if (!s) return Promise.resolve();
    const { writes } = s;
    const current = (): boolean => this.state === s && s.writes === writes;
    const run = async (): Promise<void> => {
      if (!current() || s.revision === s.savedRevision) return;
      const revision = s.revision;
      const begun = Date.now();
      s.project.appVersion = this.deps.appVersion;
      try {
        await this.write(s.filePath, s.project);
      } catch (err) {
        if (current()) this.saveFailed(s, begun);
        throw err;
      }
      if (!current()) return;
      // (two saves of one size within a tick of the clock look like the same file to the list)
      this.listCache.delete(s.filePath);
      s.savedRevision = Math.max(s.savedRevision, revision);
      s.failing = null;
      this.emitChanged();
    };
    writes.tail = writes.tail.catch(() => undefined).then(run);
    return writes.tail;
  }

  private write(file: string, project: ProjectFile): Promise<void> {
    const write = this.deps.writeFile ?? ((f: string, d: string) => writeFileAtomic(f, d, { backup: true }));
    const data = serializeProject(project);
    return this.step(file, () => write(file, data));
  }

  /**
   * A save that was `begun` then failed: it is tried again after a pause (sooner when the map changes). The first
   * failure alone is not told, unless it took long: OneDrive or a virus scanner may hold the file for a moment, and the
   * map only stays "Saving…" then. A later one is told to the window by the same "project:changed" again, still dirty
   * (stores/project.ts reads it).
   */
  private saveFailed(s: OpenState, begun: number): void {
    const now = Date.now();
    const first = this.deps.retryMs ?? RETRY_MS;
    const f = (s.failing ??= { since: begun, times: 0, told: false });
    f.times += 1;
    if (now - f.since >= first / 2) {
      f.told = true;
      this.emitChanged(true);
    }
    // (a change made meanwhile has its own save coming, sooner)
    if (this.timer === null) this.scheduleSave(Math.min(first * 2 ** (f.times - 1), RETRY_LONGEST_MS));
  }

  /** `flush()` for someone who waits for it: patient with a file held for a moment, never with a drive that is gone. */
  private async flushPatiently(s: OpenState): Promise<void> {
    for (;;) {
      try {
        await this.flush();
        return;
      } catch (err) {
        // (`saveFailed` tells of it once it lasts)
        if (s.failing?.told !== false) throw err;
        await new Promise((r) => setTimeout(r, (this.deps.retryMs ?? RETRY_MS) / 2));
      }
    }
  }

  /**
   * Writes a map as the file the GM picked, and returns that file's lock: the one way in for every "save as". A file
   * that is a map in use is refused, never written over: the open map, the one about to be opened or made (its lock is
   * this process's own), and one that is open in another window or on another computer.
   */
  private async writeAs(target: string, project: ProjectFile): Promise<ProjectLock> {
    const name = nameOfFile(target);
    const inUse = (): AppFailure =>
      new AppFailure(
        "busy",
        `"${name}" is open in Slabyrinth, here or on another computer. Choose another file.`,
      );
    if (this.state && samePath(target, this.state.filePath)) throw inUse();
    const got = await this.lock(target, { own: "taken" });
    if (!got.ok) throw inUse();
    try {
      await this.write(target, { ...project, name });
    } catch (err) {
      await this.unlock(got.lock);
      throw err;
    }
    this.remember(target);
    return got.lock;
  }

  /**
   * The open map goes on in `target`, with all it holds now and the name the GM gave that file: for a map whose own file
   * can't be written. That one stays as it was last saved.
   */
  private async goOnIn(s: OpenState, target: string): Promise<void> {
    const revision = s.revision;
    const lock = await this.writeAs(target, s.project);
    this.clearTimer();
    void this.unlock(s.lock);
    s.lock = lock;
    s.writes = { tail: Promise.resolve() };
    s.project.name = nameOfFile(target);
    s.filePath = target;
    s.savedRevision = revision;
    s.failing = null;
    this.deps.logger.info("project saved somewhere else", { file: target });
    await this.recent("touchRecent", target);
    if (s.revision !== s.savedRevision) this.scheduleSave();
    this.emitChanged();
  }

  /** Tells the window what changed about the open map's file; `again`: also when nothing did (`saveFailed`). */
  private emitChanged(again = false): void {
    const s = this.state;
    if (!s) return;
    const e = { dirty: s.revision !== s.savedRevision, filePath: s.filePath, name: s.project.name };
    const last = s.lastEmitted;
    if (!again && last?.dirty === e.dirty && last.filePath === e.filePath && last.name === e.name) return;
    s.lastEmitted = e;
    this.deps.emit("project:changed", e);
  }

  /**
   * The names of the maps Home lists that still exist, without the map at `except`. The open map counts with the name
   * it has now, saved or not; the others come from the list's cache, so only files that changed are read.
   */
  private async mapNames(except?: string): Promise<string[]> {
    const names: string[] = [];
    for (const p of await this.listedPaths()) {
      if (except !== undefined && samePath(p, except)) continue;
      if (this.state && samePath(p, this.state.filePath)) {
        names.push(this.state.project.name);
        continue;
      }
      const entry = await this.describe(p);
      if (entry.exists) names.push(entry.name);
    }
    return names;
  }

  /** `wanted`, numbered when a map or a file in `folder` already has it: a name the app gives is also the file's. */
  private async freeName(folder: string, wanted: string): Promise<string> {
    const names = await this.mapNames();
    return firstFreeName(
      wanted,
      async (name) => nameProblem(name, names) === null && !(await this.exists(projectFileFor(folder, name))),
    );
  }

  // ───────────────────────────── file commands ─────────────────────────────

  /**
   * The copy is called what the GM calls its file. While the map's own file can't be written (the banner's button), the
   * map goes on in the copy instead: a copy beside a map that is still not saved would help nobody.
   */
  async saveCopyAs(): Promise<{ path: string } | null> {
    const s = this.require();
    if (s.failing?.told === true) {
      const place = await this.askElsewhere(s);
      if (place === null) return null;
      return this.lifecycle(async () => {
        if (this.state !== s) throw new AppFailure("no_project", "That map isn't open any more.");
        await this.goOnIn(s, place);
        return { path: place };
      });
    }
    const folder = path.dirname(s.filePath);
    const free = projectFileFor(folder, await this.freeName(folder, `${s.project.name} copy`));
    const target = await this.askWhere("Save a copy as", free);
    if (target === null) return null;
    // (in turn with opening and closing: the map that is open then is the one it must not write over)
    return this.lifecycle(async () => {
      await this.unlock(await this.writeAs(target, s.project));
      return { path: target };
    });
  }

  /**
   * Renames the open map, also while a turn runs. A name another map has is refused, and nothing changes; so is a name
   * that can't be written, which the next start of the app would not know.
   */
  async rename(name: string): Promise<void> {
    const s = this.require();
    const clean = tidyName(name);
    await this.lifecycle(async () => {
      // the GM named the map that was open then: never one opened while this waited its turn
      if (this.state !== s) throw new AppFailure("no_project", "That map isn't open any more.");
      const problem = nameProblem(clean, await this.mapNames(s.filePath));
      if (problem !== null) throw new AppFailure("validation", problem);
      const old = s.project.name;
      const { revision } = s;
      const wasSaved = revision === s.savedRevision;
      const call = async (to: string): Promise<void> => {
        this.mutate((p) => {
          p.name = to;
        });
        await this.moveFileToName(s);
        this.emitChanged();
      };
      await call(clean);
      const trouble = await this.flushPatiently(s).then(
        () => null,
        (err: unknown) => err,
      );
      if (trouble === null) return;
      await call(old);
      if (wasSaved && s.failing && s.revision === revision + 2) {
        // (the name went there and back and nothing else changed: the file has all there is)
        s.savedRevision = s.revision;
        s.failing = null;
        this.clearTimer();
        this.emitChanged();
      }
      throw new AppFailure(
        "io",
        `The new name couldn't be saved. ${fileTrouble(trouble, path.dirname(s.filePath))}`,
      );
    });
  }

  /**
   * Keeps the file name in step with the map's, when the map lives in the projects folder. The move is a link of the
   * write chain: a save asked for meanwhile waits for it and then goes to the new file, so the old one never comes
   * back. A file that can't have the new name (it is open elsewhere, or another file has that name) keeps its own, and
   * the map goes on being saved there: the new name stands either way.
   */
  private async moveFileToName(s: OpenState): Promise<void> {
    const old = s.filePath;
    const folder = path.dirname(old);
    const target = projectFileFor(folder, s.project.name);
    if (!samePath(folder, this.projectsFolder()) || samePath(target, old)) return;
    const move = this.deps.moveFile ?? moveFile;
    const run = async (): Promise<void> => {
      await this.step(
        old,
        () => move(old, target),
        () => move(target, old),
      );
      s.filePath = target;
      this.remember(target);
      this.movedTo.set(pathKey(old), target);
      this.listCache.delete(old);
      // (replaces a .bak whose map is gone, as this map's next save would)
      await this.step(old, () => nodeAtomicFs.rename(`${old}.bak`, `${target}.bak`)).catch(() => undefined);
      await this.step(old, async () => s.lock?.moveTo(target));
      await this.recent("removeRecent", old);
      await this.recent("touchRecent", target);
    };
    s.writes.tail = s.writes.tail
      .catch(() => undefined)
      .then(run)
      .catch((err: unknown) => {
        this.deps.logger.warn("a renamed map's file did not follow", {
          file: s.filePath,
          target,
          error: err,
        });
      });
    await s.writes.tail;
  }

  async duplicate(file: string): Promise<{ path: string }> {
    const src = this.acceptProjectPath(file);
    return this.lifecycle(() => this.duplicateInner(src));
  }

  private async duplicateInner(src: string): Promise<{ path: string }> {
    let project: ProjectFile;
    if (this.state && samePath(this.state.filePath, src)) {
      project = structuredClone(this.state.project);
    } else {
      const bytes = await this.step(src, () => readProjectBytes(src));
      const outcome = parseProject(bytes, (j) => this.deps.core.migrateProject(j));
      if (!outcome.ok) throw new AppFailure("validation", outcome.message);
      project = outcome.project;
    }
    project.id = randomUUID();
    const folder = path.dirname(src);
    project.name = await this.freeName(folder, `${project.name} (copy)`);
    const now = this.now().toISOString();
    project.createdAt = now;
    project.updatedAt = now;
    const target = projectFileFor(folder, project.name);
    await this.step(target, () => writeFileAtomic(target, serializeProject(project)));
    return { path: this.remember(target) };
  }

  /** Moves an accepted project file to the OS trash; the only other file touched is its `.bak`. */
  async trash(file: string): Promise<void> {
    const target = this.acceptProjectPath(file);
    return this.lifecycle(async () => {
      if (this.state && samePath(this.state.filePath, target)) await this.closeInner({});
      await this.step(target, () => this.deps.trashItem(target));
      await this.step(target, () => fsp.unlink(`${target}.bak`)).catch(() => undefined);
      await this.recent("removeRecent", target);
      this.listCache.delete(target);
      this.knownPaths.delete(pathKey(target));
    });
  }

  revealInFolder(file: string): void {
    this.deps.showItemInFolder(this.acceptProjectPath(file));
  }

  /** The maps Home shows: the recent index and a scan of the projects folder. (A recent one may be gone from disk.) */
  private async listedPaths(): Promise<string[]> {
    const settings = this.deps.settings.get();
    const seen = new Map<string, string>();
    const add = (p: string): void => {
      const key = process.platform === "win32" ? p.toLowerCase() : p;
      if (!seen.has(key)) seen.set(key, p);
    };
    for (const p of settings.projects.recent) add(path.resolve(p));
    // (every folder is asked at once: where one doesn't answer, that is one time limit, and its maps fail at once after)
    const { folder } = settings.projects;
    const others = new Set([...seen.values()].map((p) => path.dirname(p)));
    const answers = [...others].map((f) => this.files.take(f, () => fsp.access(f)).catch(() => undefined));
    // (none: the folder is not created yet)
    const names = await this.files.take(folder, () => fsp.readdir(folder)).catch(() => []);
    await Promise.all(answers);
    for (const name of names) if (name.toLowerCase().endsWith(PROJECT_EXT)) add(path.join(folder, name));
    return [...seen.values()];
  }

  async list(): Promise<ProjectListEntry[]> {
    // (a save that fails has its own message; the list is of what is on disk)
    if (this.state) await this.flush().catch(() => undefined);
    const out: ProjectListEntry[] = [];
    for (const p of await this.listedPaths()) out.push(await this.describe(this.remember(p)));
    out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
    return out;
  }

  private async describe(file: string): Promise<ProjectListEntry> {
    const missing: ProjectListEntry = {
      path: file,
      name: nameOfFile(file),
      updatedAt: "",
      exists: false,
      levels: 0,
      rooms: 0,
      phase: "brief",
    };
    let st;
    try {
      st = await this.step(file, () => fsp.stat(file));
    } catch {
      return missing;
    }
    const cached = this.listCache.get(file);
    if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) return cached.entry;
    // Unreadable (too large, gzip bomb, damaged, not a project): listed by file name, never parsed again
    // until the file changes.
    const unreadable: ProjectListEntry = { ...missing, exists: true, updatedAt: st.mtime.toISOString() };
    let outcome: ReturnType<typeof parseProject>;
    try {
      const bytes = await this.step(file, () => readProjectBytes(file));
      outcome = parseProject(bytes, (j) => this.deps.core.migrateProject(j));
    } catch (err) {
      this.deps.logger.warn("project unreadable in list", { file, error: err });
      if (isFileError(err)) return unreadable; // (it may be read the next time)
      this.listCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, entry: unreadable });
      return unreadable;
    }
    if (!outcome.ok) {
      this.listCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, entry: unreadable });
      return unreadable;
    }
    const p = outcome.project;
    const entry: ProjectListEntry = {
      path: file,
      name: p.name,
      updatedAt: p.updatedAt,
      exists: true,
      levels: p.plan?.levels.length ?? 0,
      rooms: countRooms(p),
      phase: derivePhase(p),
    };
    if (p.thumbnail) entry.thumbnailPng = this.cardPicture(p, p.thumbnail);
    this.listCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, entry });
    return entry;
  }

  /** A map's picture for its card: the map alone, also where the file still has it with the legend. */
  private cardPicture(p: ProjectFile, { levelId, version, pngBase64 }: Thumbnail): string {
    // (the plan at hand is the head's: an older version's picture may be of a level that had another size)
    const level = version === p.history.head ? p.plan?.levels.find((l) => l.id === levelId) : undefined;
    const part = level ? mapPart(pngBase64, level.bounds) : null;
    return part ? this.deps.cropPng(pngBase64, part) : pngBase64;
  }

  /** Creates a project from a plan JSON file the user picks in the native dialog. */
  async importPlan(): Promise<ProjectSnapshot | null> {
    const src = await this.deps.dialogs.openFile({
      title: "Import map plan",
      filters: [{ name: "Map plan (JSON)", extensions: ["json"] }],
    });
    if (src === null) return null;
    let json: unknown;
    try {
      const st = await fsp.stat(src);
      if (st.size > PLAN_FILE_MAX_BYTES) throw new Error("too large");
      json = JSON.parse(await fsp.readFile(src, "utf8"));
    } catch {
      throw new AppFailure("validation", "That file isn't a map plan (JSON).");
    }
    if (
      typeof json !== "object" ||
      json === null ||
      (json as { schema?: unknown }).schema !== "slabyrinth/plan@1"
    )
      throw new AppFailure("validation", "That file isn't a Slabyrinth map plan (slabyrinth/plan@1).");
    // core's plan schema (parsePlan: for untrusted JSON), then the plan checks below
    const parsed = parsePlan(json);
    if (!parsed.ok) {
      const first = parsed.issues[0];
      throw new AppFailure(
        "validation",
        `That map plan is damaged${first ? ` (${first.path ?? ""} ${first.message})` : ""}.`,
      );
    }
    const plan = parsed.plan;
    // an imported plan is a new version like the model's create_plan: the edit gate decides
    const errors = planGate(this.deps.core.validatePlan(plan), "edit").blocking;
    if (errors.length > 0) {
      throw new AppFailure(
        "validation",
        `The plan has ${String(errors.length)} error(s): ${errors[0]?.message ?? ""}`,
      );
    }
    return this.lifecycle(async () => {
      await this.createInner({
        name: typeof plan.title === "string" && plan.title ? plan.title : path.basename(src, ".json"),
      });
      this.commitVersion({ plan, author: "user", summary: "Imported plan", cause: { type: "create" } });
      // (the map is open either way: a save that fails is tried again, and told as any other)
      await this.flush().catch(() => undefined);
      return this.snapshot();
    });
  }

  /** Writes the head plan to a file the user picks in the native save dialog. */
  async exportPlan(): Promise<{ path: string } | null> {
    const s = this.require();
    if (!s.project.plan) throw new AppFailure("validation", "There's no plan to export yet.");
    const target = await this.deps.dialogs.saveFile({
      title: "Export map plan",
      defaultPath: `${sanitizeFileName(s.project.name)}.plan.json`,
      filters: [{ name: "Map plan (JSON)", extensions: ["json"] }],
    });
    if (target === null) return null;
    await writeFileAtomic(target, `${JSON.stringify(s.project.plan, null, 2)}\n`);
    return { path: target };
  }

  // ───────────────────────────── plan & history ─────────────────────────────

  setBusy(turn: { turnId: string } | null): void {
    const s = this.require();
    s.busy = turn;
  }

  private ensureNotBusy(): void {
    if (this.require().busy)
      throw new AppFailure("busy", "Slabyrinth is revising the map. Wait for it to finish or stop it.");
  }

  getPlan(version?: number): MapPlan | null {
    const s = this.require();
    const h = s.project.history;
    const n = version ?? h.head;
    if (n === 0) return null;
    if (n === h.head && s.project.plan) return s.project.plan;
    return history.reconstruct(h, n, this.deps.core.rules(), s.planCache);
  }

  commitVersion(input: CommitVersionInput): { version: number; plan: MapPlan } {
    const s = this.require();
    if (input.baseVersion !== undefined && input.baseVersion !== s.project.history.head) {
      throw new AppFailure("busy", `The plan moved to v${String(s.project.history.head)}.`);
    }
    const version = this.mutate((p) => {
      const nv: history.NewVersionInput = {
        plan: input.plan,
        author: input.author,
        summary: input.summary,
        cause: input.cause,
        createdAt: this.now().toISOString(),
      };
      if (input.changeSummary !== undefined) nv.changeSummary = input.changeSummary.slice(0, 6);
      if (input.messageId !== undefined) nv.messageId = input.messageId;
      if (input.cost !== undefined) nv.cost = input.cost;
      const v = history.commit(p.history, nv, this.deps.core.rules(), s.planCache);
      p.plan = structuredClone(input.plan);
      return v;
    });
    s.planCache.set(version.number, s.project.plan as MapPlan);
    this.emitPlanChanged();
    return { version: version.number, plan: s.project.plan as MapPlan };
  }

  /**
   * `from`: the head before a move. When the head moves back to 0 (no plan: Undo or Retry of the turn that
   * drew the first plan) the event still goes out, with `plan: null` and the version just left.
   */
  private emitPlanChanged(from?: number): void {
    const s = this.require();
    const h = s.project.history;
    const shown = h.head !== 0 ? h.head : from;
    if (shown === undefined || shown === 0) return;
    this.deps.emit("plan:changed", {
      head: h.head,
      plan: h.head === 0 ? null : s.project.plan,
      version: versionSummary(history.findVersion(h, shown)),
    });
  }

  applyOps(req: IpcRequests["plan:applyOps"]["req"]): ApplyResult & { version?: number } {
    this.ensureNotBusy();
    const s = this.require();
    if (req.baseVersion !== s.project.history.head) {
      throw new AppFailure(
        "validation",
        `The map changed (now v${String(s.project.history.head)}). Try again.`,
      );
    }
    const base = this.getPlan();
    if (!base) throw new AppFailure("validation", "There's no plan to edit yet.");
    // Playability findings never reject an edit: only what blocks an edit does (core's edit gate).
    const result = this.deps.core.applyChecked(base, req.ops);
    if (!result.ok) return result;
    const { version } = this.commitVersion({
      plan: result.plan,
      author: "user",
      summary: req.label,
      cause: { type: "ops", ops: req.ops },
    });
    return { ...result, version };
  }

  undo(): { head: number } {
    this.ensureNotBusy();
    const from = this.require().project.history.head;
    const head = this.moveTo((h) => history.undo(h));
    this.emitPlanChanged(from);
    return { head };
  }

  redo(): { head: number } {
    this.ensureNotBusy();
    const from = this.require().project.history.head;
    const head = this.moveTo((h) => history.redo(h));
    this.emitPlanChanged(from);
    return { head };
  }

  /**
   * Engine port (Retry, architecture §3.2): moves head back to `version`, an ancestor of head. Recorded
   * as undos (the skipped versions join `undone`), so Redo can bring the discarded turn back.
   */
  moveHead(version: number): { head: number } {
    const from = this.require().project.history.head;
    const head = this.moveTo((h) => history.moveHeadBack(h, version));
    this.emitPlanChanged(from);
    return { head };
  }

  /**
   * Head moves (undo/redo/moveHead): the new history and the new head plan are computed on copies
   * first; only if both succeed are they assigned together. A failed replay changes nothing.
   */
  private moveTo(step: (h: ProjectFile["history"]) => number): number {
    const s = this.require();
    const nextHistory = structuredClone(s.project.history);
    const n = step(nextHistory);
    const plan =
      n === 0
        ? null
        : structuredClone(history.reconstruct(nextHistory, n, this.deps.core.rules(), s.planCache));
    return this.mutate((p) => {
      p.history = nextHistory;
      p.plan = plan;
      return n;
    });
  }

  restore(version: number): { head: number } {
    this.ensureNotBusy();
    const plan = this.getPlan(version);
    if (!plan) throw new AppFailure("not_found", `Version ${String(version)} doesn't exist.`);
    const r = this.commitVersion({
      plan,
      author: "restore",
      summary: `Restored v${String(version)}`,
      cause: { type: "restore", from: version },
    });
    return { head: r.version };
  }

  getVersion(version: number): MapPlan {
    const plan = this.getPlan(version);
    if (!plan) throw new AppFailure("not_found", `Version ${String(version)} doesn't exist.`);
    return plan;
  }

  diff(from: number, to: number): PlanDiff {
    const after = this.getPlan(to);
    if (!after) throw new AppFailure("not_found", `Version ${String(to)} doesn't exist.`);
    return this.deps.core.diffPlans(from === 0 ? null : this.getPlan(from), after);
  }

  /** UX §7.5: what blocks approval is core's `approvalGate`; `acceptProblems` is the GM's "Approve anyway". */
  approve(
    version: number,
    acceptProblems = false,
  ): { approved: boolean; blocking: string[]; warnings: string[] } {
    this.ensureNotBusy();
    const plan = this.getPlan(version);
    if (!plan) throw new AppFailure("not_found", `Version ${String(version)} doesn't exist.`);
    const gate = approvalGate(this.deps.core.validatePlan(plan), acceptProblems);
    const blocking = gate.blocking.map((i) => i.message);
    const warnings = [...gate.checks.errors, ...gate.checks.warnings].map((i) => i.message);
    if (blocking.length > 0) return { approved: false, blocking, warnings };
    const r = approveHistory(this.require().project.history, version);
    if (!r.ok) throw new AppFailure("not_found", `Version ${String(version)} doesn't exist.`);
    this.mutate((p) => {
      p.history = r.history;
    });
    this.emitPlanChanged();
    return { approved: true, blocking, warnings };
  }

  /**
   * Direct text edits. Consecutive edits of the same element within 2 minutes join into one version (core
   * textEditPlan), which takes a NEW number: a version is never rewritten under its number. Versions something outside
   * history refers to (the model's last seen version, a build) are never joined.
   */
  editText(req: IpcRequests["plan:editText"]["req"]): { head: number } {
    this.ensureNotBusy();
    for (const k of Object.keys(req.set)) {
      if (!TEXT_EDIT_FIELDS.has(k)) throw new AppFailure("validation", `"${k}" isn't a text field.`);
    }
    const s = this.require();
    if (!this.getPlan()) throw new AppFailure("validation", "There's no plan to edit yet.");
    const project = s.project;
    const pinned = new Set<number>([
      ...project.conversations.map((c) => c.modelSeen.head),
      ...project.builds.map((b) => b.versionNumber),
    ]);
    const edit = textEditPlan(project.history, req, this.now().getTime(), pinned);
    const basePlan = this.getPlan(edit.base);
    if (!basePlan) throw new AppFailure("validation", "There's no plan to edit yet.");
    const plan = this.applyTextOp(basePlan, edit.op);
    const input: CommitVersionInput = {
      plan,
      author: "user",
      summary: `You edited ${Object.keys(edit.op.set).join(", ")} of ${req.id}`,
      cause: { type: "ops", ops: [edit.op] },
    };
    if (edit.supersedes === null) return { head: this.commitVersion(input).version };
    const version = this.mutate((p) => {
      const v = history.supersede(
        p.history,
        { ...input, createdAt: this.now().toISOString() },
        this.deps.core.rules(),
        s.planCache,
      );
      p.plan = structuredClone(plan);
      return v.number;
    });
    s.planCache.set(version, s.project.plan as MapPlan);
    this.emitPlanChanged();
    return { head: version };
  }

  private applyTextOp(plan: MapPlan, op: Extract<PlanOp, { op: "update" }>): MapPlan {
    const r = this.deps.core.applyChecked(plan, [op]);
    if (!r.ok) {
      const msg = r.opErrors[0]?.message ?? r.issues[0]?.message ?? "The edit was rejected.";
      throw new AppFailure("validation", msg);
    }
    return r.plan;
  }

  /** brief:update: values are held to what update_brief accepts (core parseBriefPatch); null clears a field. */
  updateBrief(set: IpcRequests["brief:update"]["req"]["set"]): DesignBrief {
    const parsed = parseBriefPatch(set);
    if (!parsed.ok) throw new AppFailure("validation", parsed.message);
    return this.mutate((p) => {
      p.brief = patchBrief(p.brief, parsed.patch);
      return p.brief;
    });
  }

  setBrief(brief: DesignBrief): void {
    this.mutate((p) => {
      p.brief = structuredClone(brief);
    });
  }

  // ───────────────────────────── conversation (EngineHost) ─────────────────────────────

  appendItems(conversationId: string, items: ChatItem[], meta?: Record<string, ChatMessageMeta>): void {
    this.mutate((p) => {
      const c = p.conversations.find((x) => x.id === conversationId);
      if (!c) throw new AppFailure("not_found", "Unknown conversation.");
      if (c.archived) throw new AppFailure("validation", "That conversation is read-only.");
      c.items.push(...structuredClone(items));
      if (meta) Object.assign(c.meta, structuredClone(meta));
    });
  }

  updateConversation(conversationId: string, fn: (c: Conversation) => void): void {
    this.mutate((p) => {
      const c = p.conversations.find((x) => x.id === conversationId);
      if (!c) throw new AppFailure("not_found", "Unknown conversation.");
      fn(c);
    });
  }

  newConversation(selection: ModelSelection | undefined): ProjectSnapshot {
    this.ensureNotBusy();
    this.mutate((p) => {
      const current = activeConversation(p);
      current.archived = true;
      const c = newConversation(
        selection ?? current.selection,
        this.convDefaults(selection ?? current.selection),
        this.now().toISOString(),
      );
      p.conversations.push(c);
      p.activeConversationId = c.id;
    });
    return this.snapshot();
  }

  addSpend(usage: Usage, cost: Cost | null): void {
    this.mutate((p) => {
      const u = p.spend.usage;
      u.inputTokens += usage.inputTokens;
      u.outputTokens += usage.outputTokens;
      u.cacheReadTokens += usage.cacheReadTokens;
      u.cacheWriteTokens += usage.cacheWriteTokens;
      if (cost)
        p.spend.cost = {
          currency: "USD",
          amount: (p.spend.cost?.amount ?? 0) + cost.amount,
          estimated: true,
        };
    });
  }

  // ───────────────────────────── builds, export state, resume state ─────────────────────────────

  addBuild(record: BuildRecord): void {
    this.mutate((p) => {
      p.builds.push(record);
      if (p.builds.length > 20) p.builds.splice(0, p.builds.length - 20);
    });
  }

  setPasted(buildId: string, chunkId: string, pasted: boolean): void {
    this.mutate((p) => {
      const build = p.builds.find((b) => b.id === buildId);
      const chunk = build?.levels.flatMap((l) => l.chunks).find((c) => c.id === chunkId);
      if (!build || !chunk) throw new AppFailure("not_found", "That chunk isn't part of this build.");
      chunk.pasted = pasted;
      if (pasted && chunk.copiedAt === undefined) chunk.copiedAt = this.now().toISOString();
    });
  }

  /** Copy tracking (clipboard:writeText / talespire:copyAndOpen with `chunk`). False when the chunk is unknown. */
  markCopied(buildId: string, chunkId: string): boolean {
    const build = this.require().project.builds.find((b) => b.id === buildId);
    if (!build?.levels.some((l) => l.chunks.some((c) => c.id === chunkId))) return false;
    this.mutate(() => {
      for (const l of build.levels)
        for (const c of l.chunks) if (c.id === chunkId) c.copiedAt = this.now().toISOString();
    });
    return true;
  }

  findBuild(buildId: string): BuildRecord {
    const b = this.require().project.builds.find((x) => x.id === buildId);
    if (!b) throw new AppFailure("not_found", "That build no longer exists.");
    return b;
  }

  /**
   * IPC: the renderer is handed this snapshot (project:new, project:open, project:snapshot): from now on its view-state
   * saves are for that project. A project main opens on its own (a file opened from the OS) is not the renderer's
   * until it asks for its snapshot.
   */
  handedToRenderer<T extends ProjectSnapshot | null>(snap: T): T {
    if (snap !== null) this.rendererProjectId = snap.projectId;
    return snap;
  }

  /**
   * Channel project:setUiState. The request names no project, so it is for the project the renderer was last handed:
   * a save that arrives after another project opened (main opened one on its own, or the renderer's save was on its way
   * while the switch happened) is dropped rather than written into the wrong project. The renderer sends no save while
   * its own switch is in flight (stores/project.ts), so a save sent before the switch is handled before it.
   */
  setUiStateFromRenderer(patch: Parameters<ProjectService["setUiState"]>[0]): void {
    const open = this.state?.project.id ?? null;
    if (open === null || open !== this.rendererProjectId) {
      this.deps.logger.info("view state for another project dropped", {
        open,
        renderer: this.rendererProjectId,
      });
      return;
    }
    this.setUiState(patch);
  }

  /** Resume state (UX §8.9), channel project:setUiState: ui is shallow-merged; pasteGuide null clears it. */
  setUiState(patch: {
    ui?: Partial<ProjectFile["ui"]>;
    pasteGuide?: ProjectFile["pasteGuide"] | null;
    pngExport?: NonNullable<ProjectFile["pngExport"]>;
  }): void {
    this.mutate((p) => {
      if (patch.pngExport !== undefined) p.pngExport = structuredClone(patch.pngExport);
      if (patch.ui) p.ui = { ...p.ui, ...patch.ui, lastActivityAt: this.now().toISOString() };
      if (patch.pasteGuide === null) delete p.pasteGuide;
      else if (patch.pasteGuide !== undefined) p.pasteGuide = patch.pasteGuide;
    });
  }

  setPngExport(value: NonNullable<ProjectFile["pngExport"]>): void {
    this.mutate((p) => {
      p.pngExport = value;
    });
  }

  setThumbnail(levelId: LevelId, version: number, pngBase64: string): void {
    this.mutate((p) => {
      p.thumbnail = { levelId, version, pngBase64 };
    });
  }

  thumbnailTarget(): { levelId: LevelId; version: number } | null {
    const p = this.state?.project;
    if (!p?.plan || p.history.head === 0) return null;
    if (p.thumbnail && p.thumbnail.version === p.history.head) return null;
    const levelId = p.ui.levelId ?? p.plan.entryLevel ?? p.plan.levels[0]?.id;
    return levelId === undefined ? null : { levelId, version: p.history.head };
  }
}

export function samePath(a: string, b: string): boolean {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return process.platform === "win32" ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}
