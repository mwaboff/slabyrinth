import type { MeshCacheInfo } from "../../../shared/ipc";
import type { Logger } from "../../logger";
import { AppFailure } from "../../util/errors";
import type { MeshWorkerRequest, MeshWorkerResponse } from "../../workers/meshProtocol";
import type { EmitEvent } from "../events";
import { cacheStats, clearMeshCache, type ClearResult } from "./diskCache";
import type { WorkerPort } from "./workerPort";

/**
 * MeshService: the 3D piece cache (design render-tools §2.4, §4.6). Scenes are laid out from the cache alone (the scene
 * worker never reads the game cold); pieces not in it are boxes ("not read yet") while this service reads their
 * shapes from the user's TaleSpire install in its own worker, one job at a time, and says so ("meshes:status").
 * With 3D turned off in Settings, or no install found, nothing is read and every piece is a box of its real size.
 * The cache lives in the app's data folder (userData/meshes), is never sent anywhere and never bundled.
 */
export const MESH_CACHE_LIMIT_BYTES = 512 * 1024 * 1024;

/** Where a scene's pieces' shapes come from. */
export type SceneMeshes =
  | { mode: "cache"; installPath: string; cacheDir: string; limitBytes: number }
  | { mode: "boxes"; reason: "boxes-requested" | "no-install" };

export interface MeshServiceDeps {
  cacheDir: string;
  /** Where the reader keeps each read piece's measured facts (userData/pieces); absent: none are kept. */
  factsDir?: string;
  limitBytes?: number;
  /** The TaleSpire install in use (settings or found), or null. */
  installPath: () => Promise<string | null>;
  /** 3D on in Settings (AppSettings.agent.view3d). */
  enabled: () => boolean;
  spawn: () => WorkerPort<MeshWorkerRequest, MeshWorkerResponse>;
  emit: EmitEvent;
  logger: Logger;
  /** How long a reader may go without progress before it is stopped (default READ_IDLE_MS). */
  readIdleMs?: number;
}

/** Where the facts pass is: family `family` of `families`, and of that family's read, `read` bundles of `of`. */
export interface FactsProgress {
  family: number;
  families: number;
  read: number;
  of: number;
}

/**
 * A reader reports progress after every bundle; a bundle takes seconds (LZMA), so two minutes of silence means it is
 * stuck (a decode looping on a malformed file).
 */
export const READ_IDLE_MS = 120_000;

const WORDS = {
  off: "3D is turned off in Settings, so every piece shows as a box of its real size and nothing is read from TaleSpire.",
  noInstall:
    "TaleSpire isn't installed on this PC (or Slabyrinth can't find it), so every piece shows as a box of its real size.",
  reading:
    "Reading TaleSpire's pieces (once after each game update). Pieces show as boxes until they're read.",
  measuring: (p: FactsProgress): string =>
    `Measuring TaleSpire's pieces for Claude's piece search (once after each game update): kit ${String(p.family)} of ${String(p.families)}. Clear stops it.`,
};

export class MeshService {
  private readonly limitBytes: number;
  private tail: Promise<void> = Promise.resolve();
  private generation = 0;
  private running: { worker: WorkerPort<MeshWorkerRequest, MeshWorkerResponse>; stop: () => void } | null =
    null;
  private pending = 0;
  private seq = 0;
  /** Settles once every reader stopped so far has really ended. */
  private stopping: Promise<void> = Promise.resolve();
  private lastBoxes = 0;
  private lastUuids: string[] = [];

  constructor(private readonly deps: MeshServiceDeps) {
    this.limitBytes = deps.limitBytes ?? MESH_CACHE_LIMIT_BYTES;
  }

  /** Where the facts pass is (measureFamilies), or null when none runs. */
  private facts: FactsProgress | null = null;

  /** Reading, for a scene or for the facts pass (which counts as reading between its families too). */
  get extracting(): boolean {
    return this.pending > 0 || this.facts !== null;
  }

  /** Where the next scene's shapes come from. */
  async sceneMeshes(): Promise<SceneMeshes> {
    if (!this.deps.enabled()) return { mode: "boxes", reason: "boxes-requested" };
    const installPath = await this.deps.installPath();
    if (installPath === null) return { mode: "boxes", reason: "no-install" };
    return { mode: "cache", installPath, cacheDir: this.deps.cacheDir, limitBytes: this.limitBytes };
  }

  /** A scene was laid out: how many pieces it showed as boxes, and which asset ids it holds (for "Read again"). */
  noteScene(boxes: number, uuids: readonly string[]): void {
    this.lastBoxes = boxes;
    this.lastUuids = [...uuids];
    void this.announce();
  }

  /**
   * Reads these pieces' shapes into the cache in the background (after any read already queued). Resolves when they
   * are read (or could not be); never rejects. Nothing happens with 3D off or no install. Their colours are read in
   * the same pass (mesh worker), and a piece whose shape is cached but whose colours are not is read again once.
   */
  warm(uuids: readonly string[], onProgress?: (done: number, total: number) => void): Promise<void> {
    return this.queue(uuids, onProgress, undefined);
  }

  /**
   * The whole-catalog facts pass: reads every piece of `families` (a family's name to its pieces' asset ids: the
   * catalog's kit folders) like `warm`, then measures each family's pieces, once each, and its kits into the facts
   * folder, family by family (written as it goes, with progress after each family). Resolves when all is measured.
   * One job: it holds the read queue until it ends, and its worker holds every piece it reads. The piece search uses
   * `measureFamilies`, which runs it one family at a time.
   */
  measureCatalog(
    families: Readonly<Record<string, readonly string[]>>,
    onProgress?: (done: number, total: number) => void,
  ): Promise<void> {
    if (this.deps.factsDir === undefined) return this.tail;
    const copy = Object.fromEntries(Object.entries(families).map(([k, v]) => [k, [...v]]));
    void this.queue(Object.values(families).flat(), onProgress, copy);
    return this.tail;
  }

  /**
   * The whole-catalog facts pass in small units: one family (kit folder) per job, each read and measured in its own
   * worker (so a worker holds one family's pieces, released when it ends), each queued only when the one before has
   * ended. A read asked for meanwhile (the 3D tab, the model's pictures) is queued ahead of the next family, so it waits
   * for one family at most. Stops ("stopped") when reading is cancelled (Clear, Read again, quitting) or 3D is turned
   * off; `progress` says which family it is on and how far its read is.
   */
  async measureFamilies(
    families: Readonly<Record<string, readonly string[]>>,
    progress?: (p: FactsProgress) => void,
  ): Promise<"done" | "stopped"> {
    if (this.deps.factsDir === undefined) return "done";
    const gen = this.generation;
    const names = Object.keys(families).sort();
    try {
      for (const [i, name] of names.entries()) {
        if (gen !== this.generation || !this.deps.enabled()) return "stopped";
        const tell = (read: number, of: number): void => {
          this.facts = { family: i + 1, families: names.length, read, of };
          progress?.(this.facts);
        };
        tell(0, 0);
        void this.announce();
        await this.measureCatalog({ [name]: families[name] ?? [] }, tell);
      }
      return gen === this.generation ? "done" : "stopped";
    } finally {
      this.facts = null;
      void this.announce();
    }
  }

  private queue(
    uuids: readonly string[],
    onProgress: ((done: number, total: number) => void) | undefined,
    families: Record<string, string[]> | undefined,
  ): Promise<void> {
    const list = [...new Set(uuids)].sort();
    // nothing to read: resolves when the reads already queued are done
    if (list.length === 0) return this.tail;
    const gen = this.generation;
    this.pending++;
    void this.announce();
    // the caller waits for the shapes only; the reader's facts pass after them keeps the queue (one writer at a time)
    let shapesRead = (): void => undefined;
    const shapes = new Promise<void>((resolve) => {
      shapesRead = () => {
        resolve();
      };
    });
    let counted = true;
    const read = (): void => {
      if (counted) {
        counted = false;
        this.pending--;
        void this.announce();
      }
      shapesRead();
    };
    // one failed job (the install lookup, the reader) never stops the reads queued after it
    const job = this.tail.then(async () => {
      if (gen !== this.generation) return;
      try {
        const where = await this.sceneMeshes();
        if (where.mode !== "cache") return;
        await this.run(where, list, onProgress, read, families);
      } catch (err) {
        this.deps.logger.warn("reading pieces' shapes failed", { error: err });
      }
    });
    this.tail = job.finally(read);
    return shapes;
  }

  /**
   * Runs one read in a fresh worker: resolves when the worker is done (its facts measured too), calling `read` as soon
   * as the shapes are in the cache (the 3D view goes on from there).
   */
  private run(
    where: Extract<SceneMeshes, { mode: "cache" }>,
    uuids: string[],
    onProgress: ((done: number, total: number) => void) | undefined,
    read: () => void,
    families?: Record<string, string[]>,
  ): Promise<void> {
    const id = ++this.seq;
    const worker = this.deps.spawn();
    const idleMs = this.deps.readIdleMs ?? READ_IDLE_MS;
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      let idle: ReturnType<typeof setTimeout> | null = null;
      const finish = (fn: () => void): void => {
        if (settled) return;
        settled = true;
        if (idle) clearTimeout(idle);
        if (this.running?.worker === worker) this.running = null;
        // `clear` waits for the worker to be gone, so no write lands while it deletes
        const gone = worker.terminate().then(
          () => undefined,
          () => undefined,
        );
        this.stopping = this.stopping.then(() => gone);
        fn();
      };
      // a reader that says nothing for this long is stuck (a looping decode): stop it, the queue goes on
      const awake = (): void => {
        if (idle) clearTimeout(idle);
        idle = setTimeout(() => {
          finish(() => {
            reject(new Error(`reading stopped: no progress for ${String(Math.round(idleMs / 1000))} s`));
          });
        }, idleMs);
        (idle as { unref?: () => void }).unref?.();
      };
      awake();
      this.running = {
        worker,
        stop: () => {
          finish(resolve);
        },
      };
      worker.on("message", (r: MeshWorkerResponse) => {
        if (r.id !== id) return;
        if (r.type === "progress") {
          awake();
          onProgress?.(r.done, r.total);
        } else if (r.type === "read") {
          this.deps.logger.info("pieces' shapes read", { read: r.read, failed: r.failed, bytes: r.bytes });
          read();
          // with a facts folder the worker measures next and says when it is done
          if (this.deps.factsDir === undefined) finish(resolve);
          else awake();
        } else if (r.type === "measuring") awake();
        else if (r.type === "measured") {
          this.deps.logger.info("pieces' facts measured", {
            measured: r.measured,
            ...(r.kits !== undefined ? { kits: r.kits } : {}),
          });
          finish(resolve);
        } else
          finish(() => {
            reject(new Error(r.message));
          });
      });
      worker.on("error", (err: Error) => {
        finish(() => {
          reject(err);
        });
      });
      worker.on("exit", (code: number) => {
        finish(() => {
          reject(new Error(`mesh worker exit ${String(code)}`));
        });
      });
      const request: MeshWorkerRequest = {
        type: "read",
        id,
        installPath: where.installPath,
        cacheDir: where.cacheDir,
        limitBytes: where.limitBytes,
        uuids,
        ...(this.deps.factsDir !== undefined ? { factsDir: this.deps.factsDir } : {}),
        ...(families !== undefined ? { families } : {}),
      };
      worker.postMessage(request);
    });
  }

  /** Stops reading and drops queued reads (nothing is left half-written: files are renamed into place). */
  cancel(): void {
    this.generation++;
    this.running?.stop();
  }

  async info(): Promise<MeshCacheInfo> {
    const stats = await cacheStats(this.deps.cacheDir);
    const where = await this.sceneMeshes();
    const state: MeshCacheInfo["state"] =
      where.mode === "boxes"
        ? where.reason === "no-install"
          ? "no_install"
          : "off"
        : this.extracting
          ? "reading"
          : "ready";
    const message =
      state === "off"
        ? WORDS.off
        : state === "no_install"
          ? WORDS.noInstall
          : state === "reading"
            ? this.facts !== null
              ? WORDS.measuring(this.facts)
              : WORDS.reading
            : `${String(stats.files)} pieces read from TaleSpire${this.lastBoxes > 0 ? `; ${String(this.lastBoxes)} shown as boxes in the last 3D view` : ""}. Kept on this PC only.`;
    return {
      state,
      read: stats.files,
      boxes: this.lastBoxes,
      extracting: this.extracting,
      bytes: stats.bytes,
      limitBytes: this.limitBytes,
      message,
    };
  }

  private async announce(): Promise<void> {
    try {
      const stats = await cacheStats(this.deps.cacheDir);
      this.deps.emit("meshes:status", {
        read: stats.files,
        boxes: this.lastBoxes,
        extracting: this.extracting,
        bytes: stats.bytes,
      });
    } catch (err) {
      this.deps.logger.warn("piece cache status failed", { error: err });
    }
  }

  /** "Clear": stops reading, deletes the app's own cache folder (refused when it isn't plainly ours). */
  async clear(): Promise<MeshCacheInfo> {
    this.cancel();
    await this.tail.catch(() => undefined);
    // the stopped reader must be gone before deleting: a write landing mid-walk would leave files (or ENOTEMPTY)
    await this.stopping;
    const r = await clearMeshCache(this.deps.cacheDir).catch((err: unknown): ClearResult => {
      this.deps.logger.warn("piece cache clear failed", { error: err });
      return { ok: false, reason: "The piece cache couldn't be deleted completely; try again." };
    });
    if (!r.ok) {
      this.deps.logger.warn("piece cache not cleared", { reason: r.reason });
      throw new AppFailure("validation", r.reason);
    }
    this.deps.logger.info("piece cache cleared", { removed: r.removed });
    await this.announce();
    return this.info();
  }

  /** "Read again": clears the cache, then reads the last 3D view's pieces again in the background. */
  async rebuild(): Promise<MeshCacheInfo> {
    await this.clear();
    void this.warm(this.lastUuids);
    return this.info();
  }
}
