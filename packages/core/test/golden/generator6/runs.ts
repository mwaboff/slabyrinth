/**
 * The runs the generator-6 golden pins, and where its files are. Shared by generator6.test.ts (which only reads the
 * golden) and update.ts (the one thing that writes it); the record each run is reduced to is ../goldenRecord.ts. See
 * the header of generator6.test.ts.
 */
import type { GeneratorVersion } from "../../../src/contracts/plan";
import {
  changesBuild,
  lineGenerator,
  readDetailFile,
  readGoldenFile,
  storedRuns,
  type Run,
} from "../goldenRecord";

/** The newest generator: the one this golden follows (see the header of generator6.test.ts). */
export const OPEN_GENERATOR: GeneratorVersion = 6;
/**
 * The newest released generator: runs at it or below have frozen builds (FROZEN_FIELDS in ../goldenRecord.ts), which
 * the test reports as frozen and the update script refuses to rewrite. Generator 6 was released in 0.5.0, so every
 * run here is frozen; only the review and the detail it carries may move until generator 7 opens.
 */
export const RELEASED_GENERATOR = 6;

export const GOLDEN_FILE = new URL("__golden__/generator6.txt", import.meta.url);
/** The readable sidecar: what each run built, one fact per line, each line starting with the run's name. */
export const DETAIL_FILE = new URL("__golden__/generator6.detail.txt", import.meta.url);

/**
 * The quality meter's baseline (src/review/qualityMetrics.ts): every metric of every run at the open generator, one
 * `<run> <metric> <value>` line each, so a package that changes how generator 6 builds shows what it moved as a diff.
 */
export const QUALITY_FILE = new URL("__golden__/generator6.quality.txt", import.meta.url);

/** Every stored plan at its own generator, and every plan of a released generator forced to the open one too. */
export const goldenRuns = (): Run[] => storedRuns(OPEN_GENERATOR);

/** Does the run build at the open generator (so its quality meter is in the baseline)? */
export const metered = (run: Run): boolean => run.plan.generator === OPEN_GENERATOR;

/** The committed quality lines, by run name. */
export const readQuality = (): Map<string, string[]> => readDetailFile(QUALITY_FILE);

/** The committed golden lines, by run name (empty when the file does not exist yet). */
export const readGolden = (): Map<string, string> => readGoldenFile(GOLDEN_FILE);

/** The committed detail lines, by run name. */
export const readDetail = (): Map<string, string[]> => readDetailFile(DETAIL_FILE);

/** True when the run is at a released generator and a field of its frozen output differs. */
export const changesReleasedOutput = (was: string, now: string): boolean =>
  lineGenerator(was) <= RELEASED_GENERATOR && changesBuild(was, now);
