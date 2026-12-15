/**
 * A build reads its plan as it is now (util/build.ts): what core keeps from a plan object (its design library, so its
 * expansions) lives only while one build runs, so a plan changed in place between two builds (as applyOps changes its
 * draft between the resolves its `materialize` and checks make, or a caller or test edits a plan and builds it again)
 * builds exactly as a fresh copy of it does. And a build never changes the plan it is given: each fixture plan,
 * frozen through and through, builds and is reviewed without a write to it, the same as unfrozen.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { MapPlan } from "../../../src/contracts/plan";
import { compileResolved } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { reviewDesign } from "../../../src/review";
import { slabCodec } from "../../../src/slab";
import { checkAssemblyOnProbes } from "../../../src/agent/assemblyCheck";
import { laidDesign } from "../../../src/compile/verify/assemblies";
import { asOneBuild } from "../../../src/util/build";
import { cloneJson } from "../../../src/util/canonical";
import { loadPlan } from "../../fixtures";

const palettes = bundledPalettes();
const sha = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 16);

/** The plan's build, as a hash of its resolved plan, its slabs and its diagnostics. */
function built(plan: MapPlan): string {
  const resolved = resolvePlan(plan, palettes);
  const bundle = compileResolved(resolved, palettes, slabCodec, { createdAt: "t", plan });
  return sha(JSON.stringify([resolved, bundle.chunks.map((c) => c.slab), bundle.diagnostics]));
}

/** Freezes a JSON value through and through. */
function frozen<T>(v: T): T {
  if (v !== null && typeof v === "object") {
    for (const k of Object.keys(v)) frozen((v as Record<string, unknown>)[k]);
    Object.freeze(v);
  }
  return v;
}

describe("a build reads its plan as it is now", () => {
  it("a plan whose design is changed in place between builds builds as a fresh copy of it", () => {
    const plan = loadPlan("assembly-ground");
    const before = built(plan);
    // the design's lintel moved and lengthened, in the same plan object
    const lintel = plan.assemblies?.[0]?.parts.find((p) => "id" in p && p.id === "lintel");
    if (!lintel || !("op" in lintel) || lintel.op !== "along") throw new Error("the fixture has no lintel");
    lintel.path = [
      [-2.3, -0.9],
      [2.3, -0.9],
    ];
    const after = built(plan);
    expect(after).not.toBe(before);
    expect(after).toBe(built(cloneJson(plan)));
  });

  it("a design changed in place is laid and checked alone as a fresh copy of it is (laidDesign, checkAssemblyOnProbes)", () => {
    const plan = loadPlan("assembly-ground");
    const laid = (p: MapPlan): string => JSON.stringify(asOneBuild(() => laidDesign(p, "shelter")));
    const before = laid(plan);
    const checked = JSON.stringify(checkAssemblyOnProbes(plan, "shelter"));
    // the lintel lifted off its posts, in the same plan object
    const lintel = plan.assemblies?.[0]?.parts.find((p) => "id" in p && p.id === "lintel");
    if (!lintel || !("op" in lintel) || lintel.op !== "along") throw new Error("the fixture has no lintel");
    lintel.y = 2.75;
    expect(laid(plan)).not.toBe(before);
    expect(laid(plan)).toBe(laid(cloneJson(plan)));
    const now = JSON.stringify(checkAssemblyOnProbes(plan, "shelter"));
    expect(now).not.toBe(checked);
    expect(now).toBe(JSON.stringify(checkAssemblyOnProbes(cloneJson(plan), "shelter")));
  });

  it("no build or review writes to the plan it is given", () => {
    for (const [name, generator] of [
      ["assembly-ground", undefined],
      ["tern-cove-landing-v1", 8],
      ["round-ends-mooring-v1", 8],
    ] as const) {
      const plan = frozen(loadPlan(name, generator === undefined ? {} : { generator }));
      const resolved = resolvePlan(plan, palettes);
      reviewDesign(plan, resolved, palettes);
      expect(built(plan), name).toBe(built(cloneJson(plan)));
    }
  });
});
