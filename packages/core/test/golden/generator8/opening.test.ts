/**
 * Generator 8 was opened (2026-12-08) with no behaviour of its own: no switch starts in it, it tunes nothing and adds
 * no word, so every stored plan forced to generator 8 builds exactly as at generator 7 (the generator-5 and -6
 * openings said the same in docs/decisions.md). This test holds that: for each stored plan, the generator-7 build
 * (the plan at its own generator when that is 7, else forced to 7) is built live and compared with the committed
 * generator-8 golden's `@8` run, which generator8.test.ts holds equal to the live generator-8 build. Equal means the
 * slab, asset count, diagnostic counts, diagnostics, both reviews, every detail line and every quality line; the
 * resolved hash differs only by the recorded generator, shown by resolving both and dropping `hash` and `generator`.
 *
 * It runs only while the opening holds (generator 8's profile is generator 7's with its own version). The pull request
 * that first starts a switch, a tuning or a word in generator 8 makes it skip itself: from then on the generator-8
 * golden alone says what 8 builds, and a change to it is deliberate (generator8.test.ts). Delete this test with the
 * first behaviour change of generator 8.
 */
import { describe, expect, it } from "vitest";
import { GENERATOR_PROFILES } from "../../../src/plan/generator";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve/index";
import { GENERATOR_TEST_PLANS, STORED_PLANS, loadPlan, type StoredPlan } from "../../fixtures";
import { goldenRecord, parseLine, type Run } from "../goldenRecord";
import { readDetail, readGolden, readQuality } from "./runs";

const OPENING = ((): boolean => {
  const { version: v8, ...eight } = GENERATOR_PROFILES[8];
  const { version: v7, ...seven } = GENERATOR_PROFILES[7];
  // the vocabulary holds Sets, which JSON drops: write each as a sorted array
  const same = (_key: string, value: unknown): unknown =>
    value instanceof Set ? [...(value as Set<string>)].sort() : value;
  return v8 === 8 && v7 === 7 && JSON.stringify(eight, same) === JSON.stringify(seven, same);
})();

const GOLDEN = readGolden();
const DETAIL = readDetail();
const QUALITY = readQuality();

/** The fields a plan's recorded generator moves: the generator itself and the resolved hash that covers it. */
const RECORDED_GENERATOR = ["gen", "resolved"];
const withoutGenerator = (line: string | undefined): string =>
  [...parseLine(line ?? "").fields].filter(([k]) => !RECORDED_GENERATOR.includes(k)).join(" ");

const PLANS: Array<readonly [string, StoredPlan]> = [
  ...[...STORED_PLANS].map((p) => ["plans", p] as const),
  ...[...GENERATOR_TEST_PLANS].map((p) => ["gen", p] as const),
].sort(([, a], [, b]) => (a < b ? -1 : a > b ? 1 : 0));

describe.skipIf(!OPENING)("generator 8 builds like generator 7 (no behaviour of its own yet)", () => {
  it("the golden holds a generator-8 run of every stored plan", () => {
    expect(PLANS.length).toBeGreaterThan(0);
    for (const [dir, stored] of PLANS)
      expect(GOLDEN.has(`${dir}/${stored}@8`), `${dir}/${stored}@8`).toBe(true);
  });

  // one test per plan, so a failure names it and one slow build cannot time out the others
  it.each(PLANS.map(([dir, stored]) => [`${dir}/${stored}`, dir, stored] as const))(
    "%s forced to 8 builds byte for byte as at 7",
    (_name, dir, stored) => {
      const name = `${dir}/${stored}@8`;
      const at7: Run = { name, plan: loadPlan(stored, { generator: 7 }) };
      const { line, detail, quality = [] } = goldenRecord(at7, { quality: true });
      const was = GOLDEN.get(name);
      // everything the run records but the generator: slab, counts, diagnostics, both reviews
      expect(withoutGenerator(line), "the build at 7").toBe(withoutGenerator(was));
      expect(detail, "the detail lines at 7").toEqual(DETAIL.get(name));
      expect(quality, "the quality lines at 7").toEqual(QUALITY.get(name));
      // the resolved plan is the same but for the recorded generator (and so its hash)
      const palettes = loadPalettes();
      const strip = (generator: 7 | 8): string =>
        JSON.stringify({ ...resolvePlan(loadPlan(stored, { generator }), palettes), hash: "", generator: 0 });
      expect(
        strip(8) === strip(7),
        "the resolved plan at 8 equals the one at 7 but for hash and generator",
      ).toBe(true);
    },
  );
});
