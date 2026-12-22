/**
 * One build of core (a resolve, a realize, a verify, a compile, an estimate, a review: core's entry points run as one)
 * and what lives only as long as it. A build reads its inputs (a plan, palettes) and never changes them; between builds
 * a caller may (an edit applied to a draft plan, a test editing a plan before building it again), so nothing keyed by
 * an input object outlives the build that made it: what a build keeps is its scratch, released when the outermost
 * build ends (nested builds release with the outer one; a build that throws releases too). A host that lives long
 * (the app's main process, the seat harness, the render CLI, the sweep, a reused worker) gets this without knowing it.
 */

/** How many builds are running (nested: a compile resolves, verifies and reviews inside it). */
let running = 0;
const releases: Array<() => void> = [];

/** Runs `run` as one build: when the outermost build ends, everything kept for it is released. */
export function asOneBuild<T>(run: () => T): T {
  running++;
  try {
    return run();
  } finally {
    running--;
    if (running === 0) for (const release of releases) release();
  }
}

/** Calls `release` each time the outermost build ends (a store of build scratch registers it once, at load). */
export function onBuildEnd(release: () => void): void {
  releases.push(release);
}

/**
 * A table a build's stages write and its later stages read, keyed by an object of the build (a link of the plan copy a
 * stage generated): kept while the build runs, emptied when it ends. Writing outside a build is a mistake (nothing
 * would read it) and throws; reading outside one finds nothing.
 */
export function buildTable<K extends object, V>(
  what: string,
): { get: (key: K) => V | undefined; set: (key: K, value: V) => void } {
  let kept = new WeakMap<K, V>();
  onBuildEnd(() => {
    kept = new WeakMap<K, V>();
  });
  return {
    get: (key) => (running === 0 ? undefined : kept.get(key)),
    set: (key, value) => {
      if (running === 0)
        throw new Error(`${what} is written only while a build runs (util/build.ts asOneBuild)`);
      kept.set(key, value);
    },
  };
}

/**
 * What a build works out from one of its input objects (a plan's design library, say), kept while the build runs and
 * worked out again in the next: so an input object changed in place between two builds is read as it is now. Outside
 * every build nothing is kept (each call works it out).
 */
export function buildCache<V>(): (key: object, make: () => V) => V {
  let kept = new WeakMap<object, { v: V }>();
  onBuildEnd(() => {
    kept = new WeakMap<object, { v: V }>();
  });
  return (key, make) => {
    if (running === 0) return make();
    const had = kept.get(key);
    if (had) return had.v;
    const v = make();
    kept.set(key, { v });
    return v;
  };
}

/**
 * What follows from content alone, kept from one build to the next: the last `most` used. The key is the content, all
 * of it that `make` reads, so nothing stale is ever found. For what takes long to work out; a value is shared by all who
 * ask, and never changed.
 */
export function contentCache<V extends object>(most: number): (key: string, make: () => V) => V {
  /** Last used last. */
  const kept = new Map<string, V>();
  return (key, make) => {
    const v = kept.get(key) ?? make();
    kept.delete(key);
    kept.set(key, v);
    const oldest = kept.keys().next();
    if (kept.size > most && oldest.done !== true) kept.delete(oldest.value);
    return v;
  };
}
