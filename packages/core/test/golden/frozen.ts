/**
 * The frozen golden of a released generator, from generator 4 on: one call per generator
 * (generator4/generator4.test.ts and its neighbours). A saved plan must resolve and build to exactly the same bytes in
 * every later version of the app, so each run at that generator in its golden (every stored plan of the release at that
 * generator, or forced to it: `<dir>/<plan>@<n>`) is built through the same pipeline the newest golden uses
 * (goldenRecord.ts) and must match the release in its build (resolved hash, asset count, diagnostic counts, slabs, or
 * the error: FROZEN_FIELDS) and in what it built (the detail lines: pieces, layers, parts, features and diagnostic
 * codes). The design review is advice, not the build, so the review fields and review detail lines are not compared
 * (review policy, src/plan/generator.ts). The runs at older generators in a golden file are pinned by those
 * generators' own goldens and by the newest one (newest/).
 *
 * The files (__golden__/generator<n>.txt, .detail.txt and, from generator 5, .quality.txt) were written while the
 * generator was the newest, are read and never written, and have no update script; the quality baseline is a record of
 * the release and is not compared. What else a release froze is pinned by test/unit/palette/released.test.ts (the
 * palettes), test/unit/agent/tools.test.ts (the model's texts) and test/unit/plan/generatorProfile.test.ts (switches,
 * tunings, vocabulary).
 *
 * If such a test fails you changed what a released generator produces. Do not update the golden. Put the change behind
 * a switch of the open generator (src/plan/generator.ts), off in the released profiles.
 */
import { describe, expect, it } from "vitest";
import type { GeneratorVersion } from "../../src/contracts/plan";
import { GENERATOR_TEST_PLANS, loadPlan, type StoredPlan } from "../fixtures";
import {
  changesBuild,
  goldenFiles,
  goldenRecord,
  lineDiff,
  lineGenerator,
  readDetailFile,
  readGoldenFile,
  type Run,
} from "./goldenRecord";

/** Detail lines that describe the build (the review's lines are advice and may move). */
const buildDetail = (lines: readonly string[] = []): string[] => lines.filter((l) => !/^\S+ review /.test(l));

/** Pins the `count` runs at `generator`, released in app version `release`, to its golden files. */
export function pinReleasedGenerator(generator: GeneratorVersion, release: string, count: number): void {
  const g = String(generator);
  const files = goldenFiles(generator);
  const golden = readGoldenFile(files.golden);
  const details = readDetailFile(files.detail);

  /** The run a golden line names: `<dir>/<plan>` at the plan's own generator, `<dir>/<plan>@<n>` forced to it. */
  const runNamed = (name: string): Run => {
    const [path = "", at] = name.split("@");
    const [dir, stored] = path.split("/") as [string, StoredPlan];
    if ((dir === "gen") !== (GENERATOR_TEST_PLANS as readonly string[]).includes(stored))
      throw new Error(`${name}: no stored plan ${stored} in ${dir}/`);
    return { name, plan: at === undefined ? loadPlan(stored) : loadPlan(stored, { generator }) };
  };

  const runs = [...golden]
    .filter(([, line]) => lineGenerator(line) === generator)
    .map(([name]) => runNamed(name));

  describe(`generator ${g} is frozen: every run at generator ${g} builds as released in ${release}`, () => {
    it(`the golden holds its ${String(count)} runs at generator ${g}`, () => {
      expect(runs).toHaveLength(count);
      for (const run of runs) expect(run.plan.generator, run.name).toBe(generator);
    });

    // one test per run, so a failure names the plan and one slow build cannot time out the others
    it.each(runs.map((r) => [r.name, r] as const))("%s", (name, run) => {
      const was = golden.get(name) ?? "";
      const { line: now, detail } = goldenRecord(run);
      expect(
        changesBuild(was, now),
        `generator ${g}'s build changed (${lineDiff(was, now).join("; ")}). It is frozen: put the change behind a ` +
          `switch of the open generator (src/plan/generator.ts). Never update this golden.`,
      ).toBe(false);
      expect(buildDetail(detail), `what generator ${g} built changed; it is frozen`).toEqual(
        buildDetail(details.get(name)),
      );
    });
  });
}
