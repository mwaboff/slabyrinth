/**
 * The course round a curved run (arrange/jointsCurve.ts; the owner's decision of 2026-12-10): the kit's true-arc pieces
 * close a curve's seam as one whole course, standing up to CURVE_COURSE_PROUD proud along the whole arc, stopping where
 * the curve ends, and only where no top shares a plane with another piece (an assumption, both answers tested). Built of
 * bundled palette pieces read through their measured shapes: two quarter-round walls making a half round, two courses
 * of them a joint piece's height apart.
 */
import { describe, expect, it } from "vitest";
import { JOINT, closeJoints, noJointReport, type CarriedAt, type Placed } from "../../../src/arrange";
import { judgeCourses } from "../../../src/arrange/jointsCurve";
import { arcOf, poseOf } from "../../../src/arrange/jointsShape";
import { createKit } from "../../../src/objects/kit";
import { CURVE_COURSE_PROUD, bundledPalettes, measuredShape } from "../../../src/palette";
import { MEASURED_KITS } from "../../../src/palette/kitJoints";
import { createPlanRoles } from "../../../src/palette/planRoles";

const kit = createKit(createPlanRoles(bundledPalettes(), 8), "generic");
const pieceOf = (asset: string) => {
  const p = kit.byAsset(asset);
  if (!p) throw new Error(`no palette piece ${asset}`);
  return p;
};
const AIR: CarriedAt = () => false;
const CURVE_4 = "fc97447a-03a8-45fa-9bf4-94d8670830ff"; // a quarter-round wall tile on a 4 x 4 square, 2 tall
const KIT_LIMIT = 0.06; // scene3d KIT.proud: the fit limit every other joint keeps

/** Two quarter-round walls making a half round about (0, -9), a course of them at each lift. */
const halfRound = (lifts: readonly number[]): Placed[] =>
  lifts.flatMap((y) => [
    { piece: pieceOf(CURVE_4), x: 2, y, z: -11, yaw: 90 },
    { piece: pieceOf(CURVE_4), x: -2, y, z: -11, yaw: 180 },
  ]);
const surface = (ps: Placed[]): Placed[] =>
  ps.map((p) => ({ ...p, group: { path: "ring", role: "surface" } }));

describe("the course round a curved run", () => {
  it("lays the kit's true-arc pieces as one course round the curve, within the allowance all along its arc", () => {
    const ring = surface(halfRound([0, 2.5]));
    for (const shared of [true, false]) {
      const report = noJointReport();
      const [closed = []] = closeJoints(
        [ring],
        pieceOf,
        report,
        AIR,
        [],
        undefined,
        undefined,
        true,
        undefined,
        shared,
      );
      const course = closed.filter((p) => p.curved === true);
      // one piece over each quarter, true arcs, at one height, meeting at the half round's middle
      expect(course).toHaveLength(2);
      for (const p of course)
        expect(measuredShape(p.piece.variant.wanted, p.piece.variant.geom)?.rounded).toBeDefined();
      expect(new Set(course.map((p) => p.y)).size).toBe(1);
      expect(report.open).toBe(0);
      // standing proud of the wall by more than the joint limit, within the owner's allowance
      const wall = arcOf(poseOf(ring[2] as Placed));
      const own = arcOf(poseOf(course[0] as Placed));
      const proud = (own?.r ?? 0) + (own?.half ?? 0) - ((wall?.r ?? 0) + (wall?.half ?? 0));
      expect(proud).toBeGreaterThan(KIT_LIMIT);
      expect(proud).toBeLessThanOrEqual(CURVE_COURSE_PROUD + JOINT.touch + JOINT.reading);
    }
  });

  it("takes up a course that stands too proud, misses the curve's end, or runs on past it", () => {
    const ring = surface(halfRound([0, 2.5]));
    const [closed = []] = closeJoints(
      [ring],
      pieceOf,
      noJointReport(),
      AIR,
      [],
      undefined,
      undefined,
      true,
      undefined,
      false,
    );
    const course = closed.filter((p) => p.curved === true);
    const walls = closed.filter((p) => p.curved !== true);
    expect(course).toHaveLength(2);
    // too proud: the whole course stepped out 0.2 more from the curve's middle (each piece along its own bisector)
    const out = course.map((p) => {
      const a = arcOf(poseOf(p));
      const [ux, uz] = a
        ? [(a.ends[0][0] + a.ends[1][0]) / Math.SQRT2, (a.ends[0][1] + a.ends[1][1]) / Math.SQRT2]
        : [0, 0];
      return { ...p, x: p.x + ux * 0.2, z: p.z + uz * 0.2 };
    });
    const tooProud = [[...walls, ...out]];
    expect(judgeCourses(tooProud, false).removed).toBe(2);
    // half a course: one quarter of the half round left open beside it
    const half = [[...walls, course[0] as Placed]];
    expect(judgeCourses(half, false).removed).toBe(1);
    // run on past the curve: a third quarter where no curved wall stands
    const past = {
      ...(course[0] as Placed),
      x: (course[0] as Placed).x,
      z: (course[0] as Placed).z + 4,
      yaw: ((course[0] as Placed).yaw + 270) % 360,
    };
    const extra = [[...walls, ...course, past]];
    expect(judgeCourses(extra, false).removed).toBe(3);
    // the whole course as laid stays
    expect(judgeCourses([[...walls, ...course]], false).removed).toBe(0);
  });

  it("keeps no course whose top shares a plane with another tile over it while that flickers", () => {
    const ring = surface(halfRound([0, 2.5]));
    const [closed = []] = closeJoints(
      [ring],
      pieceOf,
      noJointReport(),
      AIR,
      [],
      undefined,
      undefined,
      true,
      undefined,
      false,
    );
    const course = closed.filter((p) => p.curved === true);
    const top = Math.max(
      ...course.map(
        (p) => p.y + (measuredShape(p.piece.variant.wanted, p.piece.variant.geom)?.visible[4] ?? 0),
      ),
    );
    // a floor the stage paves later at the course's top, over the half round
    const floor = [
      {
        y: top,
        polygon: [
          [-4, -13],
          [4, -13],
          [4, -9],
          [-4, -9],
        ] as Array<[number, number]>,
        paved: 0.5,
      },
    ];
    const parts = [[...closed]];
    expect(judgeCourses(parts, true, floor).removed).toBe(2);
    expect(judgeCourses([[...closed]], false, floor).removed).toBe(0);
  });

  it("gives the allowance to no piece but a true-arc one on a curve", () => {
    const allowed = Object.values(MEASURED_KITS).flatMap((k) =>
      k.joints.curve.filter((fit) => Math.abs(fit.gap) > KIT_LIMIT),
    );
    // (the measured table has such a fit: the rounded end's course)
    expect(allowed.length).toBeGreaterThan(0);
    for (const fit of allowed) expect(roundedPiece(fit.piece)).toBe(true);
  });
});

/** Is a palette piece measured as a true-arc tile (its rounded corner)? */
function roundedPiece(asset: string): boolean {
  const p = kit.byAsset(asset);
  return p !== null && measuredShape(asset, p.variant.geom)?.rounded !== undefined;
}
