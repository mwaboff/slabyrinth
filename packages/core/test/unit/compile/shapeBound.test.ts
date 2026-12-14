/**
 * The floating check passes over a pair whose shapes' bounding boxes, turned as they stand, are farther apart than the
 * gap (compile/verify/assemblies.ts boundOf, turnedGap). That is sound only if every point a reading measures lies in
 * the box: the drawn box grown to the silhouette's own station box (a silhouette is read in hundredths of a tile, the
 * drawn box in thousandths, so a station may stand up to half a hundredth past the drawn box; for two pieces apart
 * along one side that is up to 0.01, which the drawn box alone missed). Every envelope point is a blend of station
 * corners, so it lies in the station box; these tests hold it on the points themselves, and hold the verdicts the
 * same with the pass-over off.
 */
import { describe, expect, it } from "vitest";
import type { Pose } from "../../../src/arrange/jointsShape";
import { BOX_FILTER, boundOf, floatingGroups, type PosedPiece } from "../../../src/compile/verify/assemblies";
import { measuredShape, measuredSilhouette } from "../../../src/palette/pieceShape";
import { MEASURED_SILHOUETTES } from "../../../src/palette/pieceSilhouettes";
import { envelopePointsAt } from "../../../src/palette/silhouette";
import { createPrng } from "../../../src/util/prng";
import { rotateXZ } from "../../../src/util/turn";

/** Every bundled piece with a measured shape and silhouette, posed at the origin. */
const PIECES = Object.entries(MEASURED_SILHOUETTES).flatMap(([asset, m]) => {
  const geom = {
    size: { x: m.size[0], y: m.size[1], z: m.size[2] },
    originAt: "center" as const,
    boundsCenter: { x: 0, y: 0, z: 0 },
  };
  const shape = measuredShape(asset, geom);
  const silhouette = measuredSilhouette(asset, geom);
  return shape && silhouette ? [{ asset, geom, shape, silhouette }] : [];
});

const pose = (p: (typeof PIECES)[number], yaw: number, x = 0, y = 0, z = 0): Pose => ({
  asset: p.asset,
  geom: p.geom,
  x,
  y,
  z,
  yaw,
});

/** How far a set of points stands outside a box turned by `yaw` about the origin (0 when inside). */
function outside(pts: readonly number[], box: readonly number[], yaw: number): number {
  let worst = 0;
  for (let i = 0; i + 2 < pts.length; i += 3) {
    // (each point back into the piece's own axes)
    const l = rotateXZ(pts[i] ?? 0, pts[i + 2] ?? 0, -yaw);
    const y = pts[i + 1] ?? 0;
    worst = Math.max(
      worst,
      (box[0] ?? 0) - l.x,
      l.x - (box[3] ?? 0),
      (box[1] ?? 0) - y,
      y - (box[4] ?? 0),
      (box[2] ?? 0) - l.z,
      l.z - (box[5] ?? 0),
    );
  }
  return worst;
}

describe("the bound a pair is passed over on holds every point a reading measures", () => {
  it("every bundled silhouette at turn 0: its envelope lies in its bound, and how far past the drawn box alone", () => {
    expect(PIECES.length).toBeGreaterThan(500);
    let past = 0;
    for (const p of PIECES) {
      const pts = envelopePointsAt(p.silhouette, 0);
      expect([p.asset, outside(pts, boundOf(pose(p, 0), p.shape), 0) <= 1e-9]).toEqual([p.asset, true]);
      past = Math.max(past, outside(pts, p.shape.visible, 0));
    }
    // (the drawn box alone misses by the stations' rounding, half a hundredth, and no more)
    expect(past).toBeGreaterThan(0.001);
    expect(past).toBeLessThanOrEqual(0.0051);
  }, 120_000);

  it("a sample of them at all 24 turns: the turned envelope lies in the turned bound", () => {
    const prng = createPrng(17);
    for (let k = 0; k < 12; k++) {
      const p = PIECES[prng.int(PIECES.length)];
      if (!p) continue;
      for (let t = 0; t < 24; t++) {
        const yaw = 15 * t;
        const pts = envelopePointsAt(p.silhouette, yaw);
        expect([p.asset, yaw, outside(pts, boundOf(pose(p, yaw), p.shape), yaw) <= 1e-9]).toEqual([
          p.asset,
          yaw,
          true,
        ]);
      }
    }
  }, 120_000);

  it("600 seeded pairs of bundled pieces near the gap: the verdicts are the same with the pass-over off", () => {
    const prng = createPrng(29);
    const sample = Array.from({ length: 60 }, () => PIECES[prng.int(PIECES.length)]).filter(
      (p): p is (typeof PIECES)[number] => p !== undefined,
    );
    const pairs: Array<[PosedPiece, PosedPiece]> = Array.from({ length: 600 }, () => {
      const a = sample[prng.int(sample.length)] ?? sample[0];
      const b = sample[prng.int(sample.length)] ?? sample[0];
      if (!a || !b) throw new Error("no pieces");
      const ya = 90 * prng.int(4);
      const yb = 15 * prng.int(24);
      // b set beside a, about its size away, so some pairs touch, some are just apart
      const reach = (a.shape.visible[3] - a.shape.visible[0] + b.shape.visible[3] - b.shape.visible[0]) / 2;
      const d = reach * prng.range(0.85, 1.15);
      const dir = prng.range(0, 2 * Math.PI);
      return [
        // a on the ground, b up in the air beside it: b floats unless the two touch
        { pose: pose(a, ya), tile: false },
        { pose: pose(b, yb, Math.cos(dir) * d, 0.5, Math.sin(dir) * d), tile: false },
      ];
    });
    const verdicts = (): number[] => pairs.map((pair) => floatingGroups(pair, 0).length);
    const on = verdicts();
    try {
      BOX_FILTER.on = false;
      expect(verdicts()).toEqual(on);
    } finally {
      BOX_FILTER.on = true;
    }
    // (both answers occur: the sample tests the edge)
    expect(new Set(on).size).toBe(2);
  }, 300_000);
});
