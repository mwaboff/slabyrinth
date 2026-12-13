/**
 * A build is a pure function of its plan, palettes and seed, whatever the process built before it: no store, cache
 * or memo anywhere in core may carry a reading from one build into another's answer. Each plan is built ALONE in a
 * fresh copy of core (Vitest's module registry reset, the whole core imported again: every module-level store starts
 * empty, whatever it is and wherever it lives), and again after the others in forward and in reverse order in one
 * copy; the resolved plan's hash, the slabs and the diagnostics must agree. The plans are the stored fixtures whose
 * builds read the most pair gaps (two ships at generator 8 and the pieces of `assembly-ground`), with others built
 * before them to fill whatever a build keeps.
 */
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { MapPlan } from "../../../src/contracts/plan";
import { loadPlan } from "../../fixtures";

const sha = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 16);

/** A fresh copy of the parts of core a build runs through: nothing kept from any earlier import. */
async function freshCore() {
  vi.resetModules();
  const [resolve, compile, palette, slab] = await Promise.all([
    import("../../../src/resolve"),
    import("../../../src/compile"),
    import("../../../src/palette"),
    import("../../../src/slab"),
  ]);
  const palettes = palette.bundledPalettes();
  return (plan: MapPlan): string => {
    const resolved = resolve.resolvePlan(plan, palettes);
    const bundle = compile.compileResolved(resolved, palettes, slab.slabCodec, { createdAt: "t", plan });
    return [
      resolved.hash,
      sha(bundle.chunks.map((c) => c.slab).join("\n")),
      sha(JSON.stringify(bundle.diagnostics)),
    ].join(" ");
  };
}

/** The plans, in their forward order. */
const PLANS: ReadonlyArray<readonly [string, () => MapPlan]> = [
  ["round-ends-mooring-v1@8", () => loadPlan("round-ends-mooring-v1", { generator: 8 })],
  ["reed-ferry-crossing-v1@8", () => loadPlan("reed-ferry-crossing-v1", { generator: 8 })],
  ["tern-cove-landing-v1@8", () => loadPlan("tern-cove-landing-v1", { generator: 8 })],
  ["gull-wharf-natural-v1@8", () => loadPlan("gull-wharf-natural-v1", { generator: 8 })],
  ["assembly-ground", () => loadPlan("assembly-ground")],
];

describe("a build does not depend on what the process built before it", () => {
  it("each plan alone in a fresh core builds as it does after the others, in forward and in reverse order", async () => {
    const alone = new Map<string, string>();
    for (const [name, plan] of PLANS) alone.set(name, (await freshCore())(plan()));
    const forward = await freshCore();
    const inOrder = PLANS.map(([name, plan]) => [name, forward(plan())] as const);
    const reverse = await freshCore();
    const reversed = [...PLANS].reverse().map(([name, plan]) => [name, reverse(plan())] as const);
    for (const [name, built] of [...inOrder, ...reversed])
      expect([name, built]).toEqual([name, alone.get(name)]);
  }, 300_000);
});
