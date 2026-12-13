/**
 * A pair reading is a pure function of its key (palette/pieceShape.ts measuredPairGap, the one store of pair gaps):
 * read in a canonical frame, so the same two pieces at the same turns and relative offset read exactly the same
 * wherever they stand and whatever was read before; and so a build is the same whatever was built before it in the
 * process. The envelopes the readings use are kept within a bound (palette/silhouette.ts ENVELOPE_BUDGET), and
 * dropping them changes no reading.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { MapPlan } from "../../../src/contracts/plan";
import { compileResolved } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { forgetPairReadings, measuredPairGap, PAIR_READINGS } from "../../../src/palette/pieceShape";
import { MEASURED_SILHOUETTES } from "../../../src/palette/pieceSilhouettes";
import { ENVELOPE_BUDGET, envelopesKept, LOCAL_PRUNE } from "../../../src/palette/silhouette";
import { resolvePlan } from "../../../src/resolve";
import { slabCodec } from "../../../src/slab";
import { createPrng } from "../../../src/util/prng";
import { loadPlan } from "../../fixtures";

/** Bundled pieces of up to a tile or so with a committed silhouette: their ids and the colliders they were read on. */
const PIECES = Object.entries(MEASURED_SILHOUETTES)
  .filter(([, m]) => Math.max(...m.size) <= 1.2)
  .slice(0, 30)
  .map(([asset, m]) => ({ asset, geom: { size: { x: m.size[0], y: m.size[1], z: m.size[2] } } }));

/** The turns the pairs take (a few, as a build's pieces do; each a turn of a kept envelope). */
const TURNS = [0, 15, 90, 180, 255];

interface Pair {
  a: (typeof PIECES)[number];
  b: (typeof PIECES)[number];
  ta: number;
  tb: number;
  d: [number, number, number];
}

/** Seeded pairs near enough to read: two pieces, their turns, the second's offset. */
function pairs(n: number, seed: number): Pair[] {
  const prng = createPrng(seed);
  const rnd = (): number => prng.next();
  const pick = () => PIECES[Math.floor(rnd() * PIECES.length)] ?? PIECES[0];
  return Array.from({ length: n }, () => {
    const a = pick();
    const b = pick();
    if (!a || !b) throw new Error("no measured pieces");
    return {
      a,
      b,
      ta: TURNS[Math.floor(rnd() * TURNS.length)] ?? 0,
      tb: TURNS[Math.floor(rnd() * TURNS.length)] ?? 0,
      d: [(rnd() - 0.5) * 1.4, (rnd() - 0.5) * 0.8, (rnd() - 0.5) * 1.4],
    };
  });
}

/** A pair's reading with its first piece at `at` (out to 0.3, as the connection check reads; stopping at 0.03). */
const read = (p: Pair, at: readonly [number, number, number], stop = true) =>
  measuredPairGap(
    { asset: p.a.asset, geom: p.a.geom, pose: { turn: p.ta, at: { x: at[0], y: at[1], z: at[2] } } },
    {
      asset: p.b.asset,
      geom: p.b.geom,
      pose: { turn: p.tb, at: { x: at[0] + p.d[0], y: at[1] + p.d[1], z: at[2] + p.d[2] } },
    },
    0.3,
    stop ? 0.03 : undefined,
  );

describe("a pair reading is a pure function of its key", () => {
  it("the same relative pair reads exactly the same at other positions, and after other readings in any order", () => {
    expect(PIECES.length).toBeGreaterThan(10);
    const list = pairs(80, 7);
    const here = list.map((p) => {
      forgetPairReadings();
      return read(p, [3.7, 1.25, -5.1]);
    });
    // elsewhere, fresh, after the others read in reverse order
    forgetPairReadings();
    const there = [...list]
      .reverse()
      .map((p) => read(p, [103.95, -7.75, 40.35]))
      .reverse();
    expect(there).toEqual(here);
    // elsewhere again, each read after a different history
    const shuffled = list.map((p, i) => {
      forgetPairReadings();
      for (const q of list.slice(i + 1, i + 4)) read(q, [-61.3, 0.5, 12.85]);
      return read(p, [17.3, 4, 999.15]);
    });
    expect(shuffled).toEqual(here);
  });

  it("passing over what the second piece's own box rules out changes no reading", () => {
    const CRATE = "d9dcd448-2c03-4b16-a67e-54d8f4b11a04";
    const geom = { size: { x: 0.943, y: 0.951, z: 0.947 } };
    const prng = createPrng(5);
    const at = Array.from({ length: 36 }, (_, n) => ({
      x: (n % 6) * 0.9 + prng.range(-0.05, 0.05),
      y: prng.range(-0.02, 0.02),
      z: Math.floor(n / 6) * 0.9 + prng.range(-0.05, 0.05),
      turn: 15 * prng.int(24),
    }));
    const readAll = (): unknown[] =>
      [
        [0.06, 0.06],
        [0.12, 0.06],
        [0.3, 0.03],
        [0.3, undefined],
      ].flatMap(([reach, stop]) =>
        at.flatMap((a, i) =>
          at
            .slice(i + 1)
            .map((b) =>
              measuredPairGap(
                { asset: CRATE, geom, pose: { turn: a.turn, at: a } },
                { asset: CRATE, geom, pose: { turn: b.turn, at: b } },
                reach,
                stop,
              ),
            ),
        ),
      );
    forgetPairReadings();
    const pruned = readAll();
    try {
      LOCAL_PRUNE.on = false;
      forgetPairReadings();
      expect(readAll()).toEqual(pruned);
    } finally {
      LOCAL_PRUNE.on = true;
    }
  }, 120_000);

  it("a value kept under one stop never answers another question", () => {
    const [p] = pairs(1, 11);
    if (!p) throw new Error("no pair");
    forgetPairReadings();
    const stopped = read(p, [0, 0, 0]);
    const full = read(p, [0, 0, 0], false);
    forgetPairReadings();
    expect(read(p, [0, 0, 0], false)).toEqual(full);
    expect(read(p, [0, 0, 0])).toEqual(stopped);
    expect(PAIR_READINGS.made).toBe(2);
  });

  it("the envelopes kept stay within their budget, and dropping them changes no reading", () => {
    const list = pairs(30, 13);
    forgetPairReadings();
    const before = list.map((p) => read(p, [0, 0, 0]));
    const was = ENVELOPE_BUDGET.numbers;
    try {
      ENVELOPE_BUDGET.numbers = 200_000;
      forgetPairReadings();
      const after = list.map((p) => {
        const g = read(p, [5, 0, 5]);
        // (past the budget only while the reading in hand holds its two)
        const kept = envelopesKept();
        expect(kept.held <= ENVELOPE_BUDGET.numbers || kept.count <= 2).toBe(true);
        return g;
      });
      expect(after).toEqual(before);
    } finally {
      ENVELOPE_BUDGET.numbers = was;
    }
  });
});

describe("a build is the same whatever was built before it in the process", () => {
  const palettes = bundledPalettes();
  const sha = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 16);
  /** Two ships and a design of pieces, at generator 8. */
  const plans: Array<[string, () => MapPlan]> = [
    ["tern-cove-landing-v1", () => loadPlan("tern-cove-landing-v1", { generator: 8 })],
    ["gull-wharf-natural-v1", () => loadPlan("gull-wharf-natural-v1", { generator: 8 })],
    ["assembly-ground", () => loadPlan("assembly-ground")],
  ];
  const build = (plan: MapPlan): string => {
    const resolved = resolvePlan(plan, palettes);
    const bundle = compileResolved(resolved, palettes, slabCodec, { createdAt: "t", plan });
    return [
      resolved.hash,
      sha(bundle.chunks.map((c) => c.slab).join("\n")),
      sha(JSON.stringify(bundle.diagnostics)),
    ].join(" ");
  };

  it("each alone with an empty store, and after the others in forward and in reverse order, builds the same", () => {
    const alone = plans.map(([, plan]) => {
      forgetPairReadings();
      return build(plan());
    });
    forgetPairReadings();
    const forward = plans.map(([, plan]) => build(plan()));
    forgetPairReadings();
    const reverse = [...plans]
      .reverse()
      .map(([, plan]) => build(plan()))
      .reverse();
    expect(forward).toEqual(alone);
    expect(reverse).toEqual(alone);
  }, 120_000);
});
