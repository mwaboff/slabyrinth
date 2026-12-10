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

/** Where the facts pass is: reading (a bundle a unit) or measuring (kit folders a unit), unit `unit` of `units`. */
export interface FactsProgress {
  phase: "reading" | "measuring";
  unit: number;
  units: number;
}

/** The most pieces one measuring unit of the facts pass takes (whole families; a larger family is a unit alone). */
export const MEASURE_UNIT = 400;

/** Families packed into units of at most `max` pieces each, in name order; a family over `max` is a unit alone. */
export function familyUnits(
  families: Readonly<Record<string, readonly string[]>>,
  max: number,
): Array<Record<string, string[]>> {
  const units: Array<Record<string, string[]>> = [];
  let unit: Record<string, string[]> = {};
  let size = 0;
  for (const name of Object.keys(families).sort()) {
    const ids = [...(families[name] ?? [])];
    if (size > 0 && size + ids.length > max) {
      units.push(unit);
      unit = {};
      size = 0;
    }
    unit[name] = ids;
    size += ids.length;
  }
  if (Object.keys(unit).length > 0) units.push(unit);
  return units;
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
    `Measuring TaleSpire's pieces for Claude's piece search (once after each game update): ${p.units === 0 ? "starting" : `${p.phase}, part ${String(p.unit)} of ${String(p.units)}`}. Turning 3D off in Settings stops it.`,
};

/** The measuring pass's sentence (the chat's measuring line shortens it; conformance pins the fake's copy to it). */
export const measuringWords = WORDS.measuring;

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
  /** Reads (or bundle groupings) that failed so far: a pass that saw one more ends "failed". */
  private failures = 0;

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
    keep?: MeshWorkerRequest["keep"],
  ): Promise<void> {
    if (this.deps.factsDir === undefined) return this.tail;
    const copy = Object.fromEntries(Object.entries(families).map(([k, v]) => [k, [...v]]));
    void this.queue(Object.values(families).flat(), onProgress, copy, true, keep);
    return this.tail;
  }

  /**
   * The facts pass over `families` (the whole catalog: each kit folder's asset ids), in small units, each its own job in
   * its own worker (so a worker holds one unit's pieces, released when it ends), each queued only when the one before
   * has ended: a read asked for meanwhile (the 3D tab, the model's pictures) is queued ahead of the next unit, so it
   * waits for one unit at most.
   *  0. planning: from the install's pack indexes and the facts folder only (no bundle opened), the pieces that are
   *     unmeasured, new, or whose bundles a game update changed, and the families whose kit tables are out of date
   *     (factsStore.ts staleFacts); none: "unchanged";
   *  1. reading: those pieces, one game bundle per unit, so each bundle (LZMA, seconds to unpack) is unpacked once;
   *     their shapes go to the cache, nothing is measured yet;
   *  2. measuring: the out-of-date families from the cache, as many as fit MEASURE_UNIT pieces per unit (a larger family
   *     alone), each unit measuring its pieces and kits and writing the facts files once, without the facts and kits of
   *     pieces and families the catalog no longer has.
   * Ends "stopped" when reading is cancelled (Read again, Clear, quitting) or 3D is turned off or not found, "failed"
   * when the plan or a unit's reader failed (its families stay out of date), else "done". `progress` hears at the start
   * of every unit.
   */
  async measureFamilies(
    families: Readonly<Record<string, readonly string[]>>,
    progress?: (p: FactsProgress) => void,
  ): Promise<"done" | "unchanged" | "stopped" | "failed"> {
    if (this.deps.factsDir === undefined) return "done";
    const gen = this.generation;
    const failures = this.failures;
    const stopped = (): boolean => gen !== this.generation || !this.deps.enabled();
    const tell = (p: FactsProgress): void => {
      this.facts = p;
      progress?.(p);
      void this.announce();
    };
    // reading from the start (while the pieces are grouped by bundle): units 0 of 0 until then
    this.facts = { phase: "reading", unit: 0, units: 0 };
    void this.announce();
    try {
      const all = [...new Set(Object.values(families).flat())].sort();
      const keep = { ids: all, families: Object.keys(families).sort() };
      const plan = await this.plan(all, families);
      if (plan === null) return this.failures !== failures ? "failed" : "stopped";
      if (plan.groups.length === 0 && plan.families.length === 0) return "unchanged";
      for (const [i, group] of plan.groups.entries()) {
        if (stopped()) return "stopped";
        tell({ phase: "reading", unit: i + 1, units: plan.groups.length });
        void this.queue(group, undefined, undefined, false);
        await this.tail;
      }
      const out = Object.fromEntries(plan.families.map((f) => [f, [...(families[f] ?? [])]]));
      const units = familyUnits(out, MEASURE_UNIT);
      for (const [i, unit] of units.entries()) {
        if (stopped()) return "stopped";
        tell({ phase: "measuring", unit: i + 1, units: units.length });
        await this.measureCatalog(unit, undefined, keep);
      }
      if (gen !== this.generation) return "stopped";
      return this.failures === failures ? "done" : "failed";
    } finally {
      this.facts = null;
      void this.announce();
    }
  }

  /**
   * What the pass must do (the worker's plan: pieces to read by bundle, families to measure), or null with 3D off or no
   * install (nothing can be read), or when the plan failed (counted in `failures`).
   */
  private async plan(
    uuids: string[],
    families: Readonly<Record<string, readonly string[]>>,
  ): Promise<{ groups: string[][]; families: string[] } | null> {
    const where = await this.sceneMeshes();
    if (where.mode !== "cache" || this.deps.factsDir === undefined) return null;
    const factsDir = this.deps.factsDir;
    const id = ++this.seq;
    const worker = this.deps.spawn();
    try {
      return await new Promise<{ groups: string[][]; families: string[] }>((resolve, reject) => {
        const idle = setTimeout(() => {
          reject(new Error("planning the facts pass: no answer"));
        }, this.deps.readIdleMs ?? READ_IDLE_MS);
        (idle as { unref?: () => void }).unref?.();
        const fail = (err: Error): void => {
          clearTimeout(idle);
          reject(err);
        };
        worker.on("message", (r: MeshWorkerResponse) => {
          if (r.id !== id) return;
          if (r.type === "plan") {
            clearTimeout(idle);
            resolve({ groups: r.groups, families: r.families });
          } else if (r.type === "error") fail(new Error(r.message));
        });
        worker.on("error", fail);
        worker.on("exit", (code: number) => {
          fail(new Error(`mesh worker exit ${String(code)}`));
        });
        worker.postMessage({
          type: "read",
          id,
          installPath: where.installPath,
          cacheDir: where.cacheDir,
          limitBytes: where.limitBytes,
          uuids,
          factsDir,
          families: Object.fromEntries(Object.entries(families).map(([k, v]) => [k, [...v]])),
          plan: true,
        });
      });
    } catch (err) {
      this.failures++;
      this.deps.logger.warn("planning the facts pass failed", { error: err });
      return null;
    } finally {
      void worker.terminate().catch(() => undefined);
    }
  }

  private queue(
    uuids: readonly string[],
    onProgress: ((done: number, total: number) => void) | undefined,
    families: Record<string, string[]> | undefined,
    measure = true,
    keep?: MeshWorkerRequest["keep"],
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
        await this.run(where, list, onProgress, read, families, measure, keep);
      } catch (err) {
        this.failures++;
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
    families: Record<string, string[]> | undefined,
    measure: boolean,
    keep?: MeshWorkerRequest["keep"],
  ): Promise<void> {
    const id = ++this.seq;
    const factsDir = measure ? this.deps.factsDir : undefined;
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
          if (factsDir === undefined) finish(resolve);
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
            reject(new Error(r.type === "error" ? r.message : `unexpected ${r.type} answer`));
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
        ...(factsDir !== undefined ? { factsDir } : {}),
        ...(families !== undefined ? { families } : {}),
        ...(keep !== undefined && factsDir !== undefined ? { keep } : {}),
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
