/**
 * The shared joint closer (arrange/joints.ts, generator 8 `jointsClosed`) on parts that are not any one kind of thing:
 * a beam made of sections end to end (a member), a wall run with a hole in it, a wall course over another with a slit
 * (surfaces), each built of bundled palette pieces read through their measured shapes; and a part whose joints already
 * close passes unchanged. Each case fails without the closer: the open joint is still found by the same readings the
 * build's checks use (memberBreaks, surfaceGaps).
 */
import { describe, expect, it } from "vitest";
import {
  closeJoints,
  memberBreaks,
  noJointReport,
  surfaceGaps,
  type PieceGroup,
  type Placed,
  type Pose,
} from "../../../src/arrange";
import { createKit } from "../../../src/objects/kit";
import { bundledPalettes, jointBetween, kitOf, measuredKit, measuredShape } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

const kit = createKit(createPlanRoles(bundledPalettes(), 8), "generic");
const pieceOf = (asset: string) => {
  const p = kit.byAsset(asset);
  if (!p) throw new Error(`no palette piece ${asset}`);
  return p;
};
const pose = (p: Placed): Pose => ({
  asset: p.piece.variant.wanted,
  geom: p.piece.variant.geom,
  x: p.x,
  y: p.y,
  z: p.z,
  yaw: p.yaw,
});
const grouped = (ps: Placed[], group: PieceGroup): Placed[] => ps.map((p) => ({ ...p, group }));

const BEAM = "554030ee-573a-46f4-bba0-7f176dd88818"; // a long roof beam, straight along x
const CASTLE_2 = "64b2846b-2f02-4595-9f17-013ad7ca612e";
const CONCRETE_WALL = "a185afd8-7d4f-40da-952c-0be1418d3cf1";

describe("the joint closer", () => {
  it("seats a member's sections on each other's measured ends: a beam of three sections laid apart and stepped", () => {
    const beam = pieceOf(BEAM);
    const len = (measuredShape(BEAM, beam.variant.geom)?.visible[3] ?? 0) * 2;
    // laid by a stage that spaced them 0.3 too far and stepped each 0.2 up
    const laid = grouped(
      [0, 1, 2].map((k) => ({ piece: beam, x: k * (len + 0.3), y: k * 0.2, z: 0, yaw: 0 })),
      { path: "beam", role: "member" },
    );
    expect(memberBreaks(laid.map(pose)).length).toBe(2);
    const report = noJointReport();
    const [closed = []] = closeJoints([laid], pieceOf, report);
    expect(memberBreaks(closed.map(pose))).toEqual([]);
    expect(report.seated).toBe(2);
    // each section overlaps the one before along the beam and stands at its height
    for (let k = 1; k < closed.length; k++) {
      const a = closed[k - 1];
      const b = closed[k];
      expect((b?.x ?? 0) - (a?.x ?? 0)).toBeLessThan(len);
      expect(b?.y).toBeCloseTo(a?.y ?? 0, 2);
    }
    // nothing added, nothing else moved
    expect(closed).toHaveLength(3);
    expect(closed[0]).toBe(laid[0]);
  });

  it("fills a hole in a wall run with the kit's own shorter pieces of its height", () => {
    const wall = pieceOf(CASTLE_2);
    const w = wall.variant.geom.size.x;
    const k = measuredKit(kitOf(CASTLE_2) ?? "");
    const shorter = (k?.surfaces.straight ?? [])
      .map((id) => kit.byAsset(id))
      .filter((p) => p && Math.abs(p.variant.geom.size.y - wall.variant.geom.size.y) < 0.02)
      .map((p) => p?.variant.geom.size.x ?? 0)
      .filter((x) => x < w - 0.01);
    expect(shorter.length).toBeGreaterThan(0);
    const hole = Math.min(...shorter);
    // two walls on the run's pitch with a hole between them as long as the kit's shortest wall
    const laid = grouped(
      [
        { piece: wall, x: 0, y: 0, z: 0, yaw: 0 },
        { piece: wall, x: w + hole, y: 0, z: 0, yaw: 0 },
      ],
      { path: "run", role: "surface" },
    );
    expect(surfaceGaps(laid.map(pose)).filter((g) => g.kind === "hole")).toHaveLength(1);
    const report = noJointReport();
    const [closed = []] = closeJoints([laid], pieceOf, report);
    expect(report.added).toBeGreaterThan(0);
    const added = closed.slice(2);
    expect(added.reduce((s, p) => s + p.piece.variant.geom.size.x, 0)).toBeCloseTo(hole, 2);
    for (const p of added) expect(kitOf(p.piece.variant.wanted)).toBe(kitOf(CASTLE_2));
    expect(surfaceGaps(closed.map(pose)).filter((g) => g.kind === "hole")).toEqual([]);
  });

  it("closes a slit between two wall courses with the kit's joint piece the kit table lists, where it fills it", () => {
    const wall = pieceOf(CONCRETE_WALL);
    const fits = jointBetween(CONCRETE_WALL, CONCRETE_WALL, "straight") ?? [];
    const fit = fits[0];
    if (!fit) throw new Error("the concrete kit lists a straight course joint");
    const strip = pieceOf(fit.piece);
    const sv = measuredShape(fit.piece, strip.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    const wv = measuredShape(CONCRETE_WALL, wall.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    const slit = sv[4] - sv[1];
    // a second course stood one strip's height over the first: the slit the strip closes
    const laid = grouped(
      [
        { piece: wall, x: 0, y: 0, z: 0, yaw: 0 },
        { piece: wall, x: 0, y: wv[4] - wv[1] + slit, z: 0, yaw: 0 },
      ],
      { path: "storeys", role: "surface" },
    );
    expect(surfaceGaps(laid.map(pose)).filter((g) => g.kind === "slit")).toHaveLength(1);
    const report = noJointReport();
    const [closed = []] = closeJoints([laid], pieceOf, report);
    expect(report.added).toBe(1);
    const added = closed[2];
    expect(added?.piece.variant.wanted.toLowerCase()).toBe(fit.piece);
    expect(added?.y).toBeCloseTo(fit.offset[1], 6);
  });

  it("leaves a part whose joints already close unchanged, and parts of other roles alone", () => {
    const wall = pieceOf(CASTLE_2);
    const w = wall.variant.geom.size.x;
    const run = grouped(
      [0, 1, 2].map((k) => ({ piece: wall, x: k * w, y: 0, z: 0, yaw: 0 })),
      { path: "run", role: "surface" },
    );
    const apart = grouped([{ piece: wall, x: 10, y: 3, z: 10, yaw: 0 }], { path: "loose", role: "rests" });
    const report = noJointReport();
    const [a = [], b = []] = closeJoints([run, apart], pieceOf, report);
    expect(a).toEqual(run);
    expect(b).toEqual(apart);
    expect(report).toEqual(noJointReport());
  });
});
