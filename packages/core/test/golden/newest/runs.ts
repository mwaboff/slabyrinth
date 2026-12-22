/**
 * The runs the newest generator's golden pins, and its files (../generator<n>/__golden__/, goldenRecord.ts goldenFiles).
 * Shared by newest.test.ts (which only reads the golden) and update.ts (the one thing that writes it); the record each
 * run is reduced to is ../goldenRecord.ts. See the header of newest.test.ts.
 */
import { GENERATOR_VERSION, type GeneratorVersion } from "../../../src/contracts/plan";
import {
  changesBuild,
  goldenFiles,
  lineGenerator,
  readDetailFile,
  readGoldenFile,
  storedRuns,
  type Run,
} from "../goldenRecord";

/**
 * The newest released generator: runs at it or below have frozen builds (FROZEN_FIELDS in ../goldenRecord.ts), which
 * the test reports as frozen and the update script refuses to rewrite. While a generator is open it is the one before
 * GENERATOR_VERSION; releasing the open one sets it to that number.
 */
export const RELEASED_GENERATOR: GeneratorVersion = 9;

/**
 * The golden (one hash line per run), its readable sidecar (`detail`: what each run built, one fact per line, each
 * starting with the run's name) and the quality meter's baseline (`quality`, src/review/qualityMetrics.ts: one
 * `<run> <metric> <value>` line per metric of every run at the newest generator, so a change shows what it moved).
 */
export const FILES = goldenFiles(GENERATOR_VERSION);

/** Every stored plan at its own generator, and every plan of an older generator forced to the newest one too. */
export const goldenRuns = (): Run[] => storedRuns(GENERATOR_VERSION);

/** Does the run build at the newest generator (so its quality meter is in the baseline)? */
export const metered = (run: Run): boolean => run.plan.generator === GENERATOR_VERSION;

/** The committed golden lines, by run name (empty when the file does not exist yet). */
export const readGolden = (): Map<string, string> => readGoldenFile(FILES.golden);

/** The committed detail lines, by run name. */
export const readDetail = (): Map<string, string[]> => readDetailFile(FILES.detail);

/** The committed quality lines, by run name. */
export const readQuality = (): Map<string, string[]> => readDetailFile(FILES.quality);

/** True when the run is at a released generator and a field of its frozen output differs. */
export const changesReleasedOutput = (was: string, now: string): boolean =>
  lineGenerator(was) <= RELEASED_GENERATOR && changesBuild(was, now);
