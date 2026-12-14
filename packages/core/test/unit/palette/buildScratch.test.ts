/**
 * Envelopes are a build's scratch (util/build.ts asOneBuild): every build entry point of core releases them
 * when the outermost build ends (a build that throws too, a nested one only with the outer; a reading outside every
 * build keeps its envelopes, within the budget, until the next build ends), so a long-lived host (the app's main process resolving for the outline, the seat harness,
 * the render CLI, the sweep, a reused worker) keeps none between builds; releasing changes no build (and no reading:
 * pairReadings.test.ts); the pair store answers what a later build repeats, so a second build reads nothing again.
 */
import { describe, expect, it } from "vitest";
import { checkAssemblyOnProbes } from "../../../src/agent/assemblyCheck";
import { compileResolved, createCompilePlan, estimate, realize, verifyBuild } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { forgetPairReadings, measuredPairGap, PAIR_READINGS } from "../../../src/palette/pieceShape";
import { MEASURED_SILHOUETTES } from "../../../src/palette/pieceSilhouettes";
import { ENVELOPE_BUILDS, envelopesKept } from "../../../src/palette/silhouette";
import { asOneBuild } from "../../../src/util/build";
import { resolvePlan, resolveWithObjects } from "../../../src/resolve";
import { reviewDesign } from "../../../src/review";
import { slabCodec } from "../../../src/slab";
import { loadPlan } from "../../fixtures";

const palettes = bundledPalettes();
/** A ship at generator 8: its build reads pair gaps, so it builds envelopes. */
const plan = loadPlan("tern-cove-landing-v1", { generator: 8 });

describe("a build keeps no envelope once it ends", () => {
  it("every entry point, run on its own, leaves none kept", () => {
    forgetPairReadings();
    const built = ENVELOPE_BUILDS.made;
    const resolved = resolvePlan(plan, palettes);
    // (the resolve read pairs and built envelopes for them, and kept none of them)
    expect(PAIR_READINGS.made).toBeGreaterThan(0);
    expect(ENVELOPE_BUILDS.made).toBeGreaterThan(built);
    expect(envelopesKept()).toEqual({ held: 0, count: 0 });
    const set = realize(resolved, palettes);
    expect(envelopesKept()).toEqual({ held: 0, count: 0 });
    verifyBuild(resolved, set, palettes, { plan });
    expect(envelopesKept()).toEqual({ held: 0, count: 0 });
    compileResolved(resolved, palettes, slabCodec, { createdAt: "t", plan });
    expect(envelopesKept()).toEqual({ held: 0, count: 0 });
    estimate(resolved, palettes, { plan });
    expect(envelopesKept()).toEqual({ held: 0, count: 0 });
    createCompilePlan({ resolvePlan })(plan, palettes, slabCodec);
    expect(envelopesKept()).toEqual({ held: 0, count: 0 });
    reviewDesign(plan, resolved, palettes);
    expect(envelopesKept()).toEqual({ held: 0, count: 0 });
    // an assembly checked alone (write_assembly's checks on probes): it reads pairs, and keeps none of their envelopes
    forgetPairReadings();
    const alone = ENVELOPE_BUILDS.made;
    expect(checkAssemblyOnProbes(loadPlan("assembly-ground"), "shelter")).not.toBeNull();
    expect(PAIR_READINGS.made).toBeGreaterThan(0);
    expect(ENVELOPE_BUILDS.made).toBeGreaterThan(alone);
    expect(envelopesKept()).toEqual({ held: 0, count: 0 });
  });

  it("a build inside another releases nothing until the outer one ends; a build that throws still releases", () => {
    forgetPairReadings();
    asOneBuild(() => {
      resolvePlan(plan, palettes);
      // (the inner resolve ended, the outer build has not: its envelopes are still there to share)
      expect(envelopesKept().count).toBeGreaterThan(0);
    });
    expect(envelopesKept()).toEqual({ held: 0, count: 0 });
    // a resolve that fails part way, after it has read pairs (its palettes throw once a reading has been made)
    forgetPairReadings();
    const failing = new Proxy(palettes, {
      get(target, key, receiver): unknown {
        if (PAIR_READINGS.made > 0) throw new Error("palettes gone mid-resolve");
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    expect(() => resolvePlan(plan, failing)).toThrow("palettes gone mid-resolve");
    expect(PAIR_READINGS.made).toBeGreaterThan(0);
    expect(envelopesKept()).toEqual({ held: 0, count: 0 });
    expect(() =>
      asOneBuild(() => {
        resolvePlan(plan, palettes);
        throw new Error("outer build fails");
      }),
    ).toThrow("outer build fails");
    expect(envelopesKept()).toEqual({ held: 0, count: 0 });
  });

  it("a reading outside every build keeps its envelopes until the next build ends; resolving with objects is one", () => {
    const [a, b] = Object.entries(MEASURED_SILHOUETTES).filter(([, m]) => Math.max(...m.size) <= 1.2);
    if (!a || !b) throw new Error("no silhouettes");
    const placed = ([asset, m]: typeof a, x: number): Parameters<typeof measuredPairGap>[0] => ({
      asset,
      geom: { size: { x: m.size[0], y: m.size[1], z: m.size[2] } },
      pose: { turn: 0, at: { x, y: 0, z: 0 } },
    });
    forgetPairReadings();
    const built = ENVELOPE_BUILDS.made;
    measuredPairGap(placed(a, 0), placed(b, 0.4), 0.5);
    expect(PAIR_READINGS.made).toBe(1);
    expect(ENVELOPE_BUILDS.made).toBeGreaterThan(built);
    expect(envelopesKept().count).toBeGreaterThan(0);
    resolveWithObjects(plan, [], palettes);
    expect(envelopesKept()).toEqual({ held: 0, count: 0 });
  });

  it("releasing changes no build: a plan built after its envelopes were kept equals one built after they were released", () => {
    const other = loadPlan("gull-wharf-natural-v1", { generator: 8 });
    const built = (): string => {
      const resolved = resolvePlan(plan, palettes);
      const out = compileResolved(resolved, palettes, slabCodec, { createdAt: "t", plan });
      return JSON.stringify([resolved, out]);
    };
    // released: the other ship built (its envelopes released), the pair store forgotten, then this ship
    forgetPairReadings();
    resolvePlan(other, palettes);
    forgetPairReadings();
    const released = built();
    // kept: the same, as one build, so this ship reads its pairs with the other's envelopes (and its own) kept
    const kept = asOneBuild(() => {
      forgetPairReadings();
      resolvePlan(other, palettes);
      forgetPairReadings();
      expect(envelopesKept().count).toBeGreaterThan(0);
      return built();
    });
    expect(kept).toBe(released);
  });

  it("a second build of the same plan reads nothing again (the pair store answers it)", () => {
    forgetPairReadings();
    resolvePlan(plan, palettes);
    const made = PAIR_READINGS.made;
    const built = ENVELOPE_BUILDS.made;
    resolvePlan(plan, palettes);
    expect(PAIR_READINGS.made).toBe(made);
    expect(ENVELOPE_BUILDS.made).toBe(built);
  });
});
