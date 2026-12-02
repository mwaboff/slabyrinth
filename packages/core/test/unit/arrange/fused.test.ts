/**
 * The shared fused-run rules (arrange/fused.ts): a run reaches its length with no hole, only its tail overlaps, every
 * piece shows at least MIN_SHOW of itself, a whole number of modules lies edge to edge, and overlapping neighbours never
 * share a plane.
 */
import { describe, expect, it } from "vitest";
import { MIN_SHOW, PROUD, fusedRun, planeOffset } from "../../../src/arrange/fused";

describe("a fused run", () => {
  it("covers any length with no hole, every piece showing", () => {
    for (let len = 0.8; len <= 9; len += 0.07) {
      const r = fusedRun(0, len, [2, 1]);
      const ps = [...r.pieces].sort((a, b) => a.centre - b.centre);
      let reach = 0;
      ps.forEach((p, i) => {
        const a = p.centre - p.size / 2;
        expect(a, `len ${len.toFixed(2)}: hole before piece ${i}`).toBeLessThanOrEqual(reach + 1e-6);
        const next = ps[i + 1];
        const shows =
          (next ? Math.min(p.centre + p.size / 2, next.centre - next.size / 2) : p.centre + p.size / 2) -
          Math.max(a, reach);
        expect(shows / p.size, `len ${len.toFixed(2)}: piece ${i} hidden`).toBeGreaterThanOrEqual(
          MIN_SHOW - 1e-6,
        );
        reach = Math.max(reach, p.centre + p.size / 2);
      });
      // laid short only by less than a small module's least showing share
      expect(len - r.length).toBeLessThan(MIN_SHOW * 1 + 1e-6);
    }
  });

  it("lays whole modules edge to edge: nothing overlaps on a whole length", () => {
    const r = fusedRun(0, 6, [2, 1]);
    expect(r.pieces.map((p) => p.centre)).toEqual([1, 3, 5]);
  });

  it("puts overlapping neighbours on different planes, along, across and diagonally", () => {
    for (const [a, b] of [
      [planeOffset(0, 0), planeOffset(0, 1)],
      [planeOffset(0, 0), planeOffset(1, 0)],
      [planeOffset(0, 0), planeOffset(1, 1)],
      [planeOffset(0, 1), planeOffset(1, 0)],
    ] as const)
      expect(Math.abs(a - b)).toBeGreaterThanOrEqual(PROUD - 1e-9);
  });
});
