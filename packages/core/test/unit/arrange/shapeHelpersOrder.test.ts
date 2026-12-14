/**
 * The shape helpers' build does not depend on what was built before it in the process (decisions 2026-12-13: a
 * reading is a pure function of its key; no module-level cache whose value depends on first use). Each run starts from
 * a fresh module graph (vi.resetModules, every core module loaded anew), so a first-use cache anywhere under the build
 * starts empty: the fixture `shape-helpers-yard` alone, after other plans, and before them, then again after them,
 * builds the same resolved plan, slab and diagnostics.
 */
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { MapPlan } from "../../../src/contracts/plan";

const FIXTURE = "shape-helpers-yard";
/** Plans built round it: a design of pieces and a generator-8 ship (both read the shared measured shapes). */
const OTHERS = ["assembly-ground", "tern-cove-landing-v1"] as const;

/** In a fresh module graph, each plan of `order` built in turn; the fixture's builds, in order. */
async function buildsIn(order: readonly string[]): Promise<string[]> {
  vi.resetModules();
  const { bundledPalettes } = await import("../../../src/palette");
  const { resolvePlan } = await import("../../../src/resolve");
  const { compileResolved } = await import("../../../src/compile");
  const { slabCodec } = await import("../../../src/slab");
  const { loadPlan } = await import("../../fixtures");
  const palettes = bundledPalettes();
  const sha = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 16);
  const out: string[] = [];
  for (const name of order) {
    const plan: MapPlan = loadPlan(name as typeof FIXTURE, { generator: 8 });
    const resolved = resolvePlan(plan, palettes);
    const bundle = compileResolved(resolved, palettes, slabCodec, { createdAt: "t", plan });
    if (name === FIXTURE)
      out.push(
        [
          resolved.hash,
          sha(bundle.chunks.map((c) => c.slab).join("\n")),
          sha(JSON.stringify(bundle.diagnostics)),
        ].join(" "),
      );
  }
  return out;
}

describe("the shape helpers' build is the same whatever was built before it", () => {
  it("alone, after other plans, before them and again after them, in fresh module graphs", async () => {
    const [alone] = await buildsIn([FIXTURE]);
    expect(alone).toBeDefined();
    const after = await buildsIn([...OTHERS, FIXTURE]);
    const around = await buildsIn([FIXTURE, ...[...OTHERS].reverse(), FIXTURE]);
    expect(after).toEqual([alone]);
    expect(around).toEqual([alone, alone]);
  }, 180_000);
});
