/**
 * A generator is opened with no behaviour of its own: no switch starts in it, it tunes nothing and adds no word, so
 * every stored plan forced to it builds exactly as at the generator before. This test holds that for the newest
 * generator: each stored plan is built live at the one before and compared with the newest golden's run, which
 * newest.test.ts holds equal to the live build. Equal means the slab, asset count, diagnostic counts, diagnostics, both
 * reviews, every detail line and every quality line; the resolved hash differs only by the recorded generator, shown by
 * resolving both and dropping `hash` and `generator`.
 *
 * It runs only while the opening holds (the two profiles differ in nothing but their version, and no palette role starts
 * at the newest). The change that first starts a switch, a tuning, a word or a palette role (`minGenerator`) in the
 * newest generator makes it skip itself: from then on the golden alone says what that generator builds. Leave it in place: it runs again when the next generator opens.
 */
import { describe, expect, it } from "vitest";
import { GENERATOR_VERSION, type GeneratorVersion } from "../../../src/contracts/plan";
import { GENERATOR_PROFILES } from "../../../src/plan/generator";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve/index";
import { GENERATOR_TEST_PLANS, STORED_PLANS, loadPlan, type StoredPlan } from "../../fixtures";
import { goldenRecord, parseLine, type Run } from "../goldenRecord";
import { readDetail, readGolden, readQuality } from "./runs";

const NEWEST = GENERATOR_VERSION;
const BEFORE = (GENERATOR_VERSION - 1) as GeneratorVersion;
const [V, W] = [String(NEWEST), String(BEFORE)];

const OPENING = ((): boolean => {
  // the vocabulary holds Sets, which JSON drops: write each as a sorted array
  const same = (_key: string, value: unknown): unknown =>
    value instanceof Set ? [...(value as Set<string>)].sort() : value;
  const profile = (v: GeneratorVersion): string =>
    JSON.stringify({ ...GENERATOR_PROFILES[v], version: 0 }, same);
  // a palette role that starts at the newest generator is behaviour of its own too (palette/resolve.ts)
  const ownRole = Object.values(loadPalettes().palettes).some((p) =>
    Object.values(p.roles).some((r) => r.minGenerator === NEWEST),
  );
  return profile(NEWEST) === profile(BEFORE) && !ownRole;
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

/** The golden's run of a stored plan at the newest generator (forced to it unless the plan was written for it). */
const runName = (dir: string, stored: StoredPlan): string =>
  `${dir}/${stored}${loadPlan(stored).generator === NEWEST ? "" : `@${V}`}`;

describe.skipIf(!OPENING)(`generator ${V} builds like generator ${W} (no behaviour of its own yet)`, () => {
  it(`the golden holds a generator-${V} run of every stored plan`, () => {
    expect(PLANS.length).toBeGreaterThan(0);
    for (const [dir, stored] of PLANS) expect([...GOLDEN.keys()]).toContain(runName(dir, stored));
  });

  // one test per plan, so a failure names it and one slow build cannot time out the others
  it.each(PLANS.map(([dir, stored]) => [`${dir}/${stored}`, dir, stored] as const))(
    `%s at ${V} builds byte for byte as at ${W}`,
    (_name, dir, stored) => {
      const name = runName(dir, stored);
      const before: Run = { name, plan: loadPlan(stored, { generator: BEFORE }) };
      const { line, detail, quality = [] } = goldenRecord(before, { quality: true });
      // everything the run records but the generator: slab, counts, diagnostics, both reviews
      expect(withoutGenerator(line), `the build at ${W}`).toBe(withoutGenerator(GOLDEN.get(name)));
      expect(detail, `the detail lines at ${W}`).toEqual(DETAIL.get(name));
      expect(quality, `the quality lines at ${W}`).toEqual(QUALITY.get(name));
      // the resolved plan is the same but for the recorded generator (and so its hash)
      const palettes = loadPalettes();
      const strip = (generator: GeneratorVersion): string =>
        JSON.stringify({ ...resolvePlan(loadPlan(stored, { generator }), palettes), hash: "", generator: 0 });
      expect(
        strip(NEWEST) === strip(BEFORE),
        `the resolved plan at ${V} equals the one at ${W} but for hash and generator`,
      ).toBe(true);
    },
  );
});
