/**
 * Envelopes are a build's scratch (palette/silhouette.ts asOneBuild): every build entry point of core releases them
 * when the outermost build ends, so a long-lived host (the app's main process resolving for the outline, a reused
 * worker) keeps none between builds; the pair store answers what a later build repeats, so a second build reads
 * nothing again.
 */
import { describe, expect, it } from "vitest";
import { compileResolved, createCompilePlan, estimate, realize, verifyBuild } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { forgetPairReadings, PAIR_READINGS } from "../../../src/palette/pieceShape";
import { ENVELOPE_BUILDS, envelopesKept } from "../../../src/palette/silhouette";
import { resolvePlan } from "../../../src/resolve";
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
