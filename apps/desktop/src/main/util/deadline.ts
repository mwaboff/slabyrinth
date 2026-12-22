import { pathKey } from "./safePath";

/**
 * Every outbound wait in main (a provider call, a compile worker request) has a deadline and can be stopped: one
 * mechanism, so nothing can hang a turn or the Stop button. `withDeadline` gives a signal that aborts when the caller's
 * signal does, or after `ms`, whichever comes first; the abort reason says which (`DeadlineExceeded` for the timeout).
 * It uses setTimeout (fake timers in tests drive it) and never keeps the process alive.
 */
export class DeadlineExceeded extends Error {
  constructor(readonly ms: number) {
    super(`No answer within ${String(Math.round(ms / 1000))} s.`);
    this.name = "DeadlineExceeded";
  }
}

export function withDeadline(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const out = new AbortController();
  const timer = setTimeout(() => {
    out.abort(new DeadlineExceeded(ms));
  }, ms);
  (timer as { unref?: () => void }).unref?.();
  const stop = (): void => {
    clearTimeout(timer);
    out.abort(signal?.reason);
  };
  if (signal?.aborted) stop();
  else signal?.addEventListener("abort", stop, { once: true });
  out.signal.addEventListener(
    "abort",
    () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    },
    { once: true },
  );
  return out.signal;
}

/**
 * `p`, or the file system's own "took too long" (ETIMEDOUT) after `ms`: a file operation can't be stopped, and on a
 * drive that is gone it may never end. It goes on by itself; only nobody waits for it any more.
 */
export async function orTimeOut<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(Object.assign(new Error(`Not written within ${String(ms)} ms.`), { code: "ETIMEDOUT" }));
    }, ms);
  });
  try {
    return await Promise.race([p, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * File steps that someone waits for: each ends within `limitMs` (`orTimeOut`), on a drive that is gone too. The steps in
 * one folder take turns, so one that comes back late has landed before the next begins there, and never overwrites a
 * newer one. A folder that doesn't answer holds up its one step: the next ones there wait for no more than what is left
 * of that step's time, so they fail at once until it answers again, and other folders go on.
 * (Never take a step inside a step: it would wait for itself.)
 */
export class FileSteps {
  private readonly going = new Map<string, { done: Promise<void>; since: number }>();

  constructor(readonly limitMs: number) {}

  /** `undo` takes back what was done after all, when the caller was already told that it failed. */
  async take<T>(folder: string, step: () => Promise<T>, undo?: (late: T) => Promise<unknown>): Promise<T> {
    const key = pathKey(folder);
    for (let g = this.going.get(key); g; g = this.going.get(key))
      await orTimeOut(g.done, Math.max(0, g.since + this.limitMs - Date.now()));
    let late = false;
    const work = step();
    const done = work
      .then((r) => (late ? undo?.(r) : undefined))
      .then(
        () => undefined,
        () => undefined,
      );
    this.going.set(key, { done, since: Date.now() });
    void done.then(() => this.going.delete(key));
    try {
      return await orTimeOut(work, this.limitMs);
    } catch (err) {
      late = true;
      throw err;
    }
  }
}

/** How long main waits for each kind of outbound answer. */
export const DEADLINES = {
  /** The model list when a turn starts: past it the provider's bundled table is used (no turn waits on the network). */
  modelListForTurnMs: 8_000,
  /** The model list or a key check asked for by the UI. */
  providerRequestMs: 20_000,
  /** A compile estimate (compile_preview, the build view's estimate). */
  compileEstimateMs: 60_000,
  /** A whole build (the UI can also stop it). */
  compileRunMs: 10 * 60_000,
} as const;
