/**
 * The course round a curved run (arrange/jointsCurve.ts; the owner's decision of 2026-12-10): the kit's true-arc pieces
 * close a curve's seam as one whole course, through the same laying test as every joint piece (shape, hidden depth,
 * proud), standing up to CURVE_COURSE_PROUD proud along the whole arc, stopping where the curve ends, and only where no
 * top shares a plane with another piece (an assumption, both answers tested). Built of bundled palette pieces read
 * through their measured shapes: two quarter-round walls making a half round, two courses of them a joint piece's
 * height apart, in one part.
 */
import { describe, expect, it } from "vitest";
import { JOINT, closeJoints, mayLay, noJointReport, type CarriedAt, type Placed } from "../../../src/arrange";
import { judgeCourses } from "../../../src/arrange/jointsCurve";
import { arcOf, drawnBox, floorLayers, poseOf, type DeclaredFloor } from "../../../src/arrange/jointsShape";
import { buildObject, closeParts, composed, composedParamsOf } from "../../../src/objects";
import { createKit } from "../../../src/objects/kit";
import {
  CURVE_COURSE_PROUD,
  bundledPalettes,
  fitAllowed,
  loadPalettes,
  measuredShape,
} from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { loadPlan } from "../../fixtures";

const kit = createKit(createPlanRoles(bundledPalettes(), 8), "generic");
const pieceOf = (asset: string) => {
  const p = kit.byAsset(asset);
  if (!p) throw new Error(`no palette piece ${asset}`);
  return p;
};
const AIR: CarriedAt = () => false;
const CURVE_4 = "fc97447a-03a8-45fa-9bf4-94d8670830ff"; // a quarter-round wall tile on a 4 x 4 square, 2 tall
const KIT_LIMIT = 0.06; // the fit limit every other joint keeps (palette/measured.ts JOINT_FIT_PROUD)

/** Two quarter-round walls making a half round about (0, -9), a course of them at each lift, in one surface part. */
const halfRound = (): Placed[] =>
  [0, 2.5].flatMap((y) => [
    { piece: pieceOf(CURVE_4), x: 2, y, z: -11, yaw: 90, group: { path: "ring", role: "surface" as const } },
    {
      piece: pieceOf(CURVE_4),
      x: -2,
      y,
      z: -11,
      yaw: 180,
      group: { path: "ring", role: "surface" as const },
    },
  ]);
/** A floor the stage paves later over the half round's square, its top at the upper course's foot. */
const floorOver = (ring: readonly Placed[]): DeclaredFloor => {
  const up = ring[2] as Placed;
  const v = measuredShape(CURVE_4, up.piece.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
  return {
    y: up.y + v[1],
    polygon: [
      [-4, -13],
      [4, -13],
      [4, -9],
      [-4, -9],
    ],
    paved: 0.5,
  };
};
/** The ring through the closer: a floor over it or open air, two different tiles in one plane flickering or not. */
const closeRing = (floor: boolean, shared: boolean): { closed: Placed[]; open: number } => {
  const ring = halfRound();
  const floors = floor ? [floorOver(ring)] : [];
  const report = noJointReport();
  const [closed = []] = closeJoints(
    [ring],
    pieceOf,
    report,
    AIR,
    [],
    floor ? floorLayers(floors, [ring]) : undefined,
    undefined,
    true,
    undefined,
    shared,
    floors,
  );
  return { closed, open: report.open };
};

describe("the course round a curved run", () => {
  it("lays no course in open air: its depth must be hidden, as any joint piece's, even within one part", () => {
    for (const shared of [true, false])
      expect(closeRing(false, shared).closed.filter((p) => p.curved)).toEqual([]);
  });

  it("lays the kit's true-arc pieces as one course round the curve over a floor, within the allowance all along it", () => {
    const { closed, open } = closeRing(true, false);
    const course = closed.filter((p) => p.curved === true);
    // one piece over each quarter, true arcs, at one height, meeting at the half round's middle
    expect(course).toHaveLength(2);
    for (const p of course)
      expect(measuredShape(p.piece.variant.wanted, p.piece.variant.geom)?.rounded).toBeDefined();
    expect(new Set(course.map((p) => p.y)).size).toBe(1);
    expect(open).toBe(0);
    // standing proud of the wall by more than the joint limit, within the owner's allowance
    const wall = arcOf(poseOf(closed[2] as Placed));
    const own = arcOf(poseOf(course[0] as Placed));
    const proud = (own?.r ?? 0) + (own?.half ?? 0) - ((wall?.r ?? 0) + (wall?.half ?? 0));
    expect(proud).toBeGreaterThan(KIT_LIMIT);
    expect(proud).toBeLessThanOrEqual(CURVE_COURSE_PROUD + JOINT.touch + JOINT.reading);
    // the same floor paved at its top: two different tiles in one plane, which are taken to flicker: none laid
    expect(closeRing(true, true).closed.filter((p) => p.curved)).toEqual([]);
  });

  it("takes up a course that stands too proud, misses the curve's end, or runs on past it", () => {
    const { closed } = closeRing(true, false);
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
    expect(judgeCourses([[...walls, ...out]], false).removed).toBe(2);
    // half a course: one quarter of the half round left open beside it
    expect(judgeCourses([[...walls, course[0] as Placed]], false).removed).toBe(1);
    // run on past the curve: a third quarter where no curved wall stands
    const first = course[0] as Placed;
    const past = { ...first, z: first.z + 4, yaw: (first.yaw + 270) % 360 };
    expect(judgeCourses([[...walls, ...course, past]], false).removed).toBe(3);
    // the whole course as laid stays
    expect(judgeCourses([[...walls, ...course]], false).removed).toBe(0);
  });

  it("lets a neighbour overlap a course piece only within its own overhang at its edge, never through its middle", () => {
    const ring = halfRound();
    const floors = [floorOver(ring)];
    const { closed } = closeRing(true, false);
    const q = closed.find((p) => p.curved === true);
    if (!q) throw new Error("no course piece");
    const pose = poseOf(q);
    const qb = drawnBox(pose);
    const walls = ring.map(poseOf);
    const hidden = floorLayers(floors, [ring]);
    // (no other piece's solid hides anything here: only the overhang band is asked)
    const noSolid = (): boolean => false;
    const proud = 0.1;
    const box = (
      x0: number,
      x1: number,
    ): { min: [number, number, number]; max: [number, number, number] } => ({
      min: [x0, qb.min[1] - 1, qb.min[2]],
      max: [x1, qb.max[1] + 1, qb.max[2]],
    });
    expect(mayLay(pose, proud, walls, walls, [], hidden, noSolid)).toBe(true);
    // a thin neighbour (0.06 across) standing through the middle of the piece: refused
    const mid = (qb.min[0] + qb.max[0]) / 2;
    expect(mayLay(pose, proud, walls, walls, [box(mid - 0.03, mid + 0.03)], hidden, noSolid)).toBe(false);
    // one meeting it within its overhang past its square, at the box's edge: they meet there
    const half = (pose.yaw % 180 === 0 ? pose.geom.size.x : pose.geom.size.z) / 2;
    const square = pose.x + half;
    expect(qb.max[0]).toBeGreaterThan(square);
    expect(mayLay(pose, proud, walls, walls, [box(square + 0.005, square + 0.3)], hidden, noSolid)).toBe(
      true,
    );
  });

  it("gives the allowance only to a true-arc piece round a curve, proud only", () => {
    const arc = { rounded: "NE" as const };
    const plain = {};
    // a non-arc piece about 0.09 proud on a curve: refused; within the fit limit: laid
    expect(fitAllowed("curve", plain, 0.09)).toBe(false);
    expect(fitAllowed("curve", plain, 0.05)).toBe(true);
    // a true-arc piece on a straight run (or a corner): refused, however close
    expect(fitAllowed("straight", arc, 0.03)).toBe(false);
    expect(fitAllowed("outer", arc, 0)).toBe(false);
    // a true-arc piece round a curve: proud up to the allowance, set back no more than the fit limit
    expect(fitAllowed("curve", arc, 0.09)).toBe(true);
    expect(fitAllowed("curve", arc, CURVE_COURSE_PROUD + 0.03)).toBe(false);
    expect(fitAllowed("curve", arc, -0.09)).toBe(false);
  });

  it("stops each course at its curve's end: the straight band beside it keeps its own end piece", () => {
    // a stored body with rounded ends over three storeys, its decks paved with planks as its site paves them
    const plan = loadPlan("round-ends-mooring-v1", { generator: 8 });
    const k = createKit(createPlanRoles(loadPalettes(), 8), plan.theme);
    const o = plan.levels.flatMap((l) => l.objects ?? [])[0];
    if (!o) throw new Error("no object");
    const plank = { material: "wood_plank" as const };
    const params = {
      ...composedParamsOf(o, `${String(plan.seed)}:${o.id}`),
      paving: { surface: plank, space: plank },
    };
    const built = buildObject(composed, params, k);
    const draft = composed.build(params, k, built.lod);
    const kept = draft.parts.filter((p) => !built.cut.includes(p.name));
    // (as if two different tiles in one plane did not flicker: the course is laid)
    const parts = closeParts(kept, k, noJointReport(), draft, params.paving, undefined, true, false);
    const all = parts.flatMap((p) => p.pieces);
    const course = all.filter((p) => p.curved === true);
    const walls = all.filter((p) => p.curved !== true && arcOf(poseOf(p)) !== undefined && !p.curved);
    expect(course.length).toBeGreaterThan(0);
    for (const c of course) {
      const arc = arcOf(poseOf(c));
      // on a curved wall's own arc (a copy carried along, turned the wrong way, has another centre)
      const on = walls.filter(
        (w) =>
          Math.hypot(
            (arcOf(poseOf(w))?.cx ?? 0) - (arc?.cx ?? 0),
            (arcOf(poseOf(w))?.cz ?? 0) - (arc?.cz ?? 0),
          ) <= 0.1,
      );
      expect(on.length).toBeGreaterThan(0);
      // within that curve's square, never past its end into the straight run
      const b = drawnBox(poseOf(c));
      const square = on.map((w) => drawnBox(poseOf(w)));
      const minZ = Math.min(...square.map((s) => s.min[2]));
      const maxZ = Math.max(...square.map((s) => s.max[2]));
      expect(b.min[2]).toBeGreaterThanOrEqual(minZ - 0.06);
      expect(b.max[2]).toBeLessThanOrEqual(maxZ + 0.06);
      // the straight band beside it, at its height, keeps its own closing piece (not a true-arc one) at the curve's end
      const end = Math.abs(maxZ) < Math.abs(minZ) ? maxZ : minZ;
      const own = all.filter((p) => {
        const pb = drawnBox(poseOf(p));
        return (
          p.curved !== true &&
          Math.abs(pb.min[1] - b.min[1]) <= 0.05 &&
          pb.max[1] - pb.min[1] < 1 &&
          (Math.abs(pb.min[2] - end) <= 0.06 || Math.abs(pb.max[2] - end) <= 0.06) &&
          measuredShape(p.piece.variant.wanted, p.piece.variant.geom)?.rounded === undefined
        );
      });
      expect(own.length).toBeGreaterThan(0);
    }
  });
});
