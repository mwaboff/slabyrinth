/**
 * The golden of the NEWEST generator (GENERATOR_VERSION): it pins what that generator builds today, so a refactor can
 * prove "no output change" on CI, and a deliberate change shows up as a reviewable diff instead of slipping through
 * property tests. While the generator is open its builds may move, on purpose; once it is released (RELEASED_GENERATOR
 * in runs.ts names it) every run's build is frozen and only the design review and the detail lines it carries may move
 * (review policy, src/plan/generator.ts).
 *
 * Two kinds of golden live in test/golden/:
 * - Frozen goldens (every older generator's, from generator 4 through ../frozen.ts; resolve/, compile/, text/, gen/) pin
 *   released output. They are read, never written, and never updated: a failure there means a released map changed, and
 *   the fix is in the code.
 * - This one.
 *
 * What it covers (runs.ts): every plan in test/fixtures/plans/ and test/unit/gen/fixtures/ at its own generator, and
 * every plan of an older generator forced to the newest. Each run goes through the CLI's pipeline (resolve against the
 * compile palettes, compile, design review with and without the build: ../goldenRecord.ts) and is reduced to one line in
 * ../generator<n>/__golden__/generator<n>.txt: resolved hash, asset count, diagnostic counts, and short sha256 hashes of
 * the slabs, the diagnostics and both reviews. Beside it, generator<n>.detail.txt says what each run built, one fact per
 * line (pieces per level by role, layer and structure part; features by type; diagnostic and review codes with counts:
 * see goldenRecord.ts runDetail), so a diff of it reads "the apothecary's chimney went" rather than "the slab hash
 * changed". Third, generator<n>.quality.txt is the quality meter's baseline for every run at the newest generator
 * (src/review/qualityMetrics.ts: `<run> <metric> <value>`; the CLI's `quality` command prints the same with targets), so
 * a change that adds a technique shows what it moved.
 *
 * This test never writes. If it fails:
 * - You meant to change the open generator's output: run `npm run test:golden:newest:update`. It prints the per-plan
 *   before/after diff (hash fields and detail lines) and rewrites the files; commit them with the change and give
 *   one line of reason per changed plan in the message.
 * - You did not (a refactor): the diff is a bug in the refactor. Do not update the golden.
 * - A run at a released generator changed its build: that output is frozen; the update script refuses it. Put the
 *   change behind a switch of the open generator (src/plan/generator.ts).
 * - You added or removed a fixture plan: run the update script; it adds or drops the plan's lines.
 *
 * Releasing and opening a generator: CONTRIBUTING.md "Opening and releasing a generator".
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GENERATOR_VERSION, GENERATOR_VERSIONS } from "../../../src/contracts/plan";
import { detailDiff, goldenRecord, lineDiff } from "../goldenRecord";
import {
  changesReleasedOutput,
  goldenRuns,
  metered,
  RELEASED_GENERATOR,
  readDetail,
  readGolden,
  readQuality,
} from "./runs";

const RUNS = goldenRuns();
const GOLDEN = readGolden();
const DETAIL = readDetail();
const QUALITY = readQuality();
/** Detail lines shown in a failure message (the update script prints them all). */
const SHOWN = 30;
const UPDATE = "npm run test:golden:newest:update";

describe(`generator ${String(GENERATOR_VERSION)} (the newest) output matches the committed golden`, () => {
  it("every older generator has its frozen test, and the newest released one is this generator or the one before", () => {
    // (generator 1 is pinned by the resolve, compile, text and gen goldens, 2 and 3 by tests of their own)
    const pins = (v: number): boolean => {
      const file = new URL(`../generator${String(v)}/generator${String(v)}.test.ts`, import.meta.url);
      if (!existsSync(file)) return false;
      const call = new RegExp(
        `^pinReleasedGenerator\\(${String(v)}, "\\d+\\.\\d+\\.\\d+", [1-9]\\d*\\);$`,
        "m",
      );
      return v < 4 || call.test(readFileSync(file, "utf8"));
    };
    const unpinned = GENERATOR_VERSIONS.filter((v) => v > 1 && v < GENERATOR_VERSION && !pins(v));
    expect(
      unpinned,
      'a new generator opened: the one before\'s frozen test calls pinReleasedGenerator(<n>, "<release>", <runs>) (../frozen.ts)',
    ).toEqual([]);
    expect([GENERATOR_VERSION - 1, GENERATOR_VERSION], "RELEASED_GENERATOR in runs.ts").toContain(
      RELEASED_GENERATOR,
    );
  });

  it("the golden lists exactly the runs, in order", () => {
    expect(
      [...GOLDEN.keys()],
      `the fixture plans changed: run \`${UPDATE}\` to add or drop their lines, and commit the golden`,
    ).toEqual(RUNS.map((r) => r.name));
    expect([...DETAIL.keys()], `the detail file is out of step: run \`${UPDATE}\``).toEqual(
      RUNS.map((r) => r.name),
    );
    expect([...QUALITY.keys()], `the quality baseline is out of step: run \`${UPDATE}\``).toEqual(
      RUNS.filter(metered).map((r) => r.name),
    );
  });

  // one test per run, so a failure names the plan and one slow build cannot time out the others
  it.each(RUNS.map((r) => [r.name, r] as const))("%s", (name, run) => {
    const { line: now, detail, quality = [] } = goldenRecord(run, { quality: metered(run) });
    const was = GOLDEN.get(name);
    // the quality meter's baseline moves with the build: it is a measure of it, read as part of the detail
    const moved = [
      ...detailDiff(DETAIL.get(name), detail),
      ...detailDiff(QUALITY.get(name), quality).map((d) => `${d} (quality)`),
    ];
    if (now === was && moved.length === 0) return;
    const shown = moved.slice(0, SHOWN).join("\n  ");
    const more = moved.length > SHOWN ? `\n  ... ${String(moved.length - SHOWN)} more` : "";
    const diff = `${lineDiff(was, now).join("; ")}${moved.length ? `\n  ${shown}${more}\n` : ""}`;
    const advice =
      was !== undefined && changesReleasedOutput(was, now)
        ? `a released generator's build changed (${diff}). That output is frozen: put the change behind a switch ` +
          `of the open generator (src/plan/generator.ts). Do not update the golden.`
        : `generator-${String(GENERATOR_VERSION)} output changed (${diff}). If you meant it, run \`${UPDATE}\`, check the printed diff and ` +
          `commit the golden with the change. If this is a refactor, the change is a bug: do not update the golden.`;
    expect([now, ...detail, ...quality], advice).toEqual([
      was,
      ...(DETAIL.get(name) ?? []),
      ...(QUALITY.get(name) ?? []),
    ]);
  });
});
