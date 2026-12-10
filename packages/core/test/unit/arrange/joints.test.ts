/**
 * The shared joint closer (arrange/joints.ts, generator 8 `jointsClosed`) on parts that are not any one kind of thing:
 * a beam made of sections end to end (a member), a wall run with a hole in it, a wall course over another with a slit
 * (surfaces), each built of bundled palette pieces read through their measured shapes; and a part whose joints already
 * close passes unchanged. Each case fails without the closer: the open joint is still found by the same readings the
 * build's checks use (memberBreaks, surfaceGaps).
 */
import { describe, expect, it } from "vitest";
import {
  JOINT,
  closeJoints,
  memberBreaks,
  noJointReport,
  partSlits,
  partView,
  surfaceGaps,
  type HiddenAt,
  type PieceGroup,
  type Placed,
  type Pose,
} from "../../../src/arrange";
import { createKit } from "../../../src/objects/kit";
import { bundledPalettes, jointBetween, kitOf, measuredKit, measuredShape } from "../../../src/palette";
import { MEASURED_KITS } from "../../../src/palette/kitJoints";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { rotateXZ } from "../../../src/util/turn";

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
const POLE = "2a52687e-6a6b-4330-a96d-6db8a5be540b"; // a round post 2 tall, standing upright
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
      expect(b?.y).toBeCloseTo(a?.y ?? 0, 1);
    }
    // nothing added, nothing else moved
    expect(closed).toHaveLength(3);
    expect(closed[0]).toBe(laid[0]);
  });

  it("stacks an upright pole's sections on one vertical line from a foot that stays put", () => {
    const post = pieceOf(POLE);
    const h = post.variant.geom.size.y;
    // laid a little apart and a little off to the side each, as a stage's box arithmetic might
    const laid = grouped(
      [0, 1, 2].map((k) => ({ piece: post, x: 0.08 * k, y: k * (h + 0.2), z: -0.05 * k, yaw: 0 })),
      { path: "pole", role: "member" },
    );
    expect(memberBreaks(laid.map(pose)).length).toBeGreaterThan(0);
    const [closed = []] = closeJoints([laid], pieceOf, noJointReport());
    expect(memberBreaks(closed.map(pose))).toEqual([]);
    // one line: every section over the foot, which did not move; each overlapping the one under it
    expect(closed[0]).toBe(laid[0]);
    for (let k = 1; k < closed.length; k++) {
      expect(closed[k]?.x).toBeCloseTo(0, 6);
      expect(closed[k]?.z).toBeCloseTo(0, 6);
      expect(closed[k]?.y ?? 0).toBeLessThan((closed[k - 1]?.y ?? 0) + h);
      // a tile: seated on the game's quarter grid up (as its foot stands), on the overlapping side
      const steps = ((closed[k]?.y ?? 0) - (closed[0]?.y ?? 0)) / 0.25;
      expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-9);
    }
    expect(post.variant.geom.originAt).toBe("minCorner");
  });

  it("lines up a horizontal run of sections stepped sideways at each join, overlapping each into the last", () => {
    const beam = pieceOf(BEAM);
    const len = (measuredShape(BEAM, beam.variant.geom)?.visible[3] ?? 0) * 2;
    const laid = grouped(
      [0, 1, 2].map((k) => ({ piece: beam, x: k * (len + 0.15), y: 0.5, z: 0.12 * k, yaw: 0 })),
      { path: "pipe", role: "member" },
    );
    // the sideways step reads as off the line, as the build's check reports it
    expect(memberBreaks(laid.map(pose)).map((b) => b.fault)).toContain("apart");
    const report = noJointReport();
    const [closed = []] = closeJoints([laid], pieceOf, report);
    expect(memberBreaks(closed.map(pose))).toEqual([]);
    expect(report.offAxis).toBe(0);
    // (back on the first section's line: the sideways steps of 0.12 and 0.24 gone, to the beam's own drawn centreline)
    for (const p of closed) expect(Math.abs(p.z)).toBeLessThanOrEqual(0.03);
    expect(closed[1]?.x ?? 0).toBeLessThan(len);
  });

  it("reports a join that touches but steps off the line (a section laid beside the last one's axis)", () => {
    const beam = pieceOf(BEAM);
    const len = (measuredShape(BEAM, beam.variant.geom)?.visible[3] ?? 0) * 2;
    const stepped = grouped(
      [
        { piece: beam, x: 0, y: 0.5, z: 0, yaw: 0 },
        { piece: beam, x: len - 0.1, y: 0.5, z: 0.15, yaw: 0 },
      ],
      { path: "rail", role: "member" },
    );
    expect(memberBreaks(stepped.map(pose)).map((b) => b.fault)).toEqual(["off axis"]);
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

  it("closes a slit between two wall courses with the kit's joint piece, for every straight course fit the kit table lists", () => {
    // each fit as laid (sunk as the table says), the next course stood on its drawn top: the slit it is listed for
    let tried = 0;
    for (const k of Object.values(MEASURED_KITS))
      for (const fit of k.joints.straight) {
        if (fit.end !== undefined) continue;
        const wall = k.surfaces.straight.includes(fit.on) ? kit.byAsset(fit.on) : null;
        const strip = kit.byAsset(fit.piece);
        const wv = wall ? measuredShape(fit.on, wall.variant.geom)?.visible : undefined;
        const sv = strip ? measuredShape(fit.piece, strip.variant.geom)?.visible : undefined;
        if (!wall || !wv || !sv || jointBetween(fit.on, fit.on, "straight") === null) continue;
        const head = fit.offset[1] + sv[4];
        // (a fit that leaves no slit to close over the course: nothing to test)
        if (head - wv[4] <= JOINT.touch || head - wv[4] > JOINT.slit) continue;
        const laid = grouped(
          [
            { piece: wall, x: 0, y: 0, z: 0, yaw: 0 },
            { piece: wall, x: 0, y: head - wv[1], z: 0, yaw: 0 },
          ],
          { path: "storeys", role: "surface" },
        );
        expect(surfaceGaps(laid.map(pose)).filter((g) => g.kind === "slit")).toHaveLength(1);
        const report = noJointReport();
        const [closed = []] = closeJoints([laid], pieceOf, report);
        expect(report.added, `${fit.piece} on ${fit.on}`).toBe(1);
        // what the closer laid closes the slit by the closer's own reading (the one the build's check uses)
        expect(surfaceGaps(closed.map(pose)), `${fit.piece} on ${fit.on}`).toEqual([]);
        tried++;
      }
    expect(tried).toBeGreaterThan(20);
  });

  it("lays no joint piece that would leave the slit open or stand into the course over it", () => {
    const wall = pieceOf(CONCRETE_WALL);
    const wv = measuredShape(CONCRETE_WALL, wall.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    // a slit far taller than any strip: nothing fills it, it is left open and counted
    const laid = grouped(
      [
        { piece: wall, x: 0, y: 0, z: 0, yaw: 0 },
        { piece: wall, x: 0, y: wv[4] - wv[1] + 0.9, z: 0, yaw: 0 },
      ],
      { path: "storeys", role: "surface" },
    );
    const report = noJointReport();
    const [closed = []] = closeJoints([laid], pieceOf, report);
    expect(report.added).toBe(0);
    expect(report.open).toBe(1);
    expect(closed).toHaveLength(2);
  });

  it("leaves a part whose joints already close unchanged, and parts of other roles alone (nothing between them)", () => {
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

/**
 * Joints BETWEEN parts (arrange/joints.ts partSlits, closeBetween): two parts of one thing that should meet and do
 * not. Unlike cases, none a vessel, each built of bundled palette pieces: each slit is found by the reading the
 * build's check uses (partSlits) before, and is gone after where the closer may close it; where it may not (a strip
 * that would show past a face, pass through another piece, leave a curve, or clash in colour; a declared opening), it
 * lays nothing and the joint stays counted (or, for an opening, is no joint at all).
 */
describe("the joint closer between parts", () => {
  const POST = "2a52687e-6a6b-4330-a96d-6db8a5be540b"; // an upright beam 2 tall
  const FLOOR = "4d8ee8ef-2afc-4472-a088-cc8b4158faed"; // a floor tile 2 x 1, 0.5 thick
  const EDGE_WALL = "a25e97f9-6cee-47fb-89b7-d924791a7ae8"; // a plain-kit wall 2 tall (its kit lists a 0.5 strip on it)
  const LOW_RAIL = "a07cef93-5b9f-477e-aa9a-b66a1c76c471"; // the same family's low fence (a kit lower than the main one)
  const CONCRETE_PLANE = "0fa27a12-4fac-415a-8a2d-b62b1f6f715e"; // another family's wall 2 x 2, grey
  const CURVED = "fc97447a-03a8-45fa-9bf4-94d8670830ff"; // a quarter-round wall on a 4 x 4 square
  const SHIP_WALL = "c79b464e-17f9-4c0c-96ce-b9c18a71e0cb"; // the same family's straight wall 1 long
  const views = (parts: Placed[][]) => parts.map((ps) => partView(ps.map(pose), ps[0]?.group));
  const added = (closed: Placed[][], parts: Placed[][]) =>
    closed.flatMap((ps, k) => ps.slice(parts[k]?.length));
  const drawn = (p: Placed) => {
    const v = measuredShape(p.piece.variant.wanted, p.piece.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    const xs: number[] = [];
    const zs: number[] = [];
    for (const x of [v[0], v[3]])
      for (const z of [v[2], v[5]]) {
        const r = rotateXZ(x, z, p.yaw);
        xs.push(r.x + p.x);
        zs.push(r.z + p.z);
      }
    return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  };
  /** A stacked wall: three 2-long courses along x at z 0, the upper one a joint piece's height over the lower. */
  const stacked = (upperAsset = CASTLE_2): [Placed[], Placed[]] => {
    const wall = pieceOf(CASTLE_2);
    const over = pieceOf(upperAsset);
    const w = wall.variant.geom.size.x;
    return [
      grouped(
        [0, 1, 2].map((k) => ({ piece: wall, x: k * w, y: 0, z: 0, yaw: 0 })),
        { path: "lower course", role: "surface" },
      ),
      grouped(
        [0, 1, 2].map((k) => ({ piece: over, x: k * w, y: 2.5, z: 0, yaw: 0 })),
        { path: "upper course", role: "surface" },
      ),
    ];
  };
  // a floor slab on the wall's -z side, its top at the slit's top (a storey's floor behind the wall)
  const floorBehind: HiddenAt = (_x, z, y0, y1) => z < -0.22 && y0 >= 1.5 && y1 <= 2.55;

  it("closes a raised upper course with the kit's joint piece along the whole run, its extra depth behind the wall", () => {
    const [lower, upper] = stacked();
    expect(partSlits(views([lower, upper]))).toHaveLength(3);
    const report = noJointReport();
    const closed = closeJoints([lower, upper], pieceOf, report, [], floorBehind);
    expect(partSlits(views(closed))).toEqual([]);
    expect(report.between).toBe(3);
    expect(report.open).toBe(0);
    const laid = added(closed, [lower, upper]);
    // the kit's own piece, on the grid, end to end, flush with the wall's open face (+z), its depth behind (-z)
    expect(new Set(laid.map((p) => p.piece.variant.wanted)).size).toBe(1);
    for (const p of laid) {
      expect(Math.abs(p.y / 0.25 - Math.round(p.y / 0.25))).toBeLessThan(1e-9);
      expect(drawn(p).z1).toBeLessThanOrEqual(0.25 + 0.05);
    }
    const xs = laid.map((p) => p.x).sort((a, b) => a - b);
    for (let k = 1; k < xs.length; k++) expect((xs[k] ?? 0) - (xs[k - 1] ?? 0)).toBeCloseTo(2, 6);
    expect(closed[0]?.slice(0, 3)).toEqual(lower);
    expect(closed[1]?.slice(0, 3)).toEqual(upper);
  });

  it("lays nothing in the slit of a thin free-standing screen: the strip is deeper than the wall and both faces show", () => {
    const [lower, upper] = stacked();
    const report = noJointReport();
    const closed = closeJoints([lower, upper], pieceOf, report);
    expect(closed).toEqual([lower, upper]);
    expect(report.open).toBe(3);
  });

  it("lays no strip past the outer faces of an L-shaped raised course; its depth goes inside the L", () => {
    const wall = pieceOf(CASTLE_2);
    // one arm along x at z 0 (faces z ±0.25), the other along z at x -0.25 (faces x -0.5..0); the floor inside the L
    const arm = (lift: number): Placed[] => [
      ...[1, 3, 5].map((x) => ({ piece: wall, x, y: lift, z: 0, yaw: 0 })),
      ...[1.25, 3.25, 5.25].map((z) => ({ piece: wall, x: -0.25, y: lift, z, yaw: 90 })),
    ];
    const lower = grouped(arm(0), { path: "lower course", role: "surface" });
    const upper = grouped(arm(2.5), { path: "upper course", role: "surface" });
    const inside: HiddenAt = (x, z, y0, y1) => x > 0 && z > 0.25 && y0 >= 1.5 && y1 <= 2.55;
    const report = noJointReport();
    const closed = closeJoints([lower, upper], pieceOf, report, [], inside);
    const laid = added(closed, [lower, upper]);
    expect(laid.length).toBeGreaterThan(0);
    for (const p of laid) {
      const b = drawn(p);
      expect(b.z0).toBeGreaterThanOrEqual(-0.25 - 0.05);
      expect(b.x0).toBeGreaterThanOrEqual(-0.5 - 0.05);
    }
  });

  it("lays no straight strip along a curved course: an upper course over the quarter-round wall's square, off its arc", () => {
    // a ring wall's quarter (its arc about the square's south-west corner) and, on a deck over it, a straight course
    // standing in the square's middle: the straight strip that would fill the slit lies over no part of the arc
    const curve = pieceOf(CURVED);
    const straight = pieceOf(SHIP_WALL);
    const lower = grouped([{ piece: curve, x: 0, y: 0, z: 0, yaw: 0 }], { path: "ring", role: "surface" });
    const upper = grouped(
      [-0.5, 0.5].map((x) => ({ piece: straight, x, y: 2.5, z: 0, yaw: 0 })),
      { path: "course", role: "surface" },
    );
    expect(partSlits(views([lower, upper]))).toHaveLength(2);
    const report = noJointReport();
    // (a floor on both sides of the course hides any depth: only the arc under it is asked)
    const closed = closeJoints([lower, upper], pieceOf, report, [], (_x, z) => Math.abs(z) > 0.2);
    expect(added(closed, [lower, upper])).toEqual([]);
    expect(report.open).toBe(2);
    // stacked ring quarters a joint piece apart: no curved piece of the kit fits that slit, so nothing is laid
    const ring = (lift: number): Placed[] =>
      [0, 90, 180, 270].map((yaw) => {
        const c = rotateXZ(-2, -2, yaw);
        return { piece: curve, x: -c.x, y: lift, z: -c.z, yaw };
      });
    const r2 = noJointReport();
    const rings = [
      grouped(ring(0), { path: "storey 1", role: "surface" }),
      grouped(ring(2.5), { path: "storey 2", role: "surface" }),
    ];
    const closedRings = closeJoints(rings, pieceOf, r2, [], (x, z) => Math.hypot(x, z) < 3.4);
    expect(added(closedRings, rings)).toEqual([]);
    expect(r2.open).toBe(4);
  });

  /** An edge course along z, an open railing a strip's height over its top, and balusters under the given pieces. */
  const railed = (n: number, posts: readonly number[], open = true): Placed[][] => {
    const edge = pieceOf(EDGE_WALL);
    const rail = pieceOf(LOW_RAIL);
    const post = pieceOf(POST);
    const d = edge.variant.geom.size.z;
    return [
      grouped(
        Array.from({ length: n }, (_, k) => ({ piece: edge, x: 0, y: 0, z: k * d, yaw: 0 })),
        { path: "edge", role: "surface" },
      ),
      grouped(
        Array.from({ length: n }, (_, k) => ({ piece: rail, x: 0, y: 2.5, z: k * d, yaw: 0 })),
        { path: "rail", role: "surface", ...(open ? { open: true } : {}) },
      ),
      // balusters standing from inside the edge course up to the rail's foot
      grouped(
        posts.map((k) => ({ piece: post, x: 0, y: 0.5, z: k * d, yaw: 0 })),
        { path: "balusters", role: "part" },
      ),
    ];
  };
  const railD = () => pieceOf(EDGE_WALL).variant.geom.size.z;

  it("lays a strip under a lifted stretch of an open railing, never in a bay between its balusters nor through one", () => {
    // balusters under rail pieces 0 and 2 (two apart: the run's support pitch): piece 1 is a bay between seated
    // supports, its gap the railing's design; piece 3 runs on past the last baluster with nothing carrying it, lifted
    const parts = railed(4, [0, 2]);
    expect(partSlits(views(parts)).map((s) => s.upper[1])).toEqual([3]);
    const report = noJointReport();
    const closed = closeJoints(parts, pieceOf, report);
    const laid = added(closed, parts);
    expect(laid.map((p) => Math.round(p.z / railD()))).toEqual([3]);
    expect(partSlits(views(closed))).toEqual([]);
    // (the railing stays open: no strip under piece 1)
    expect(laid.some((p) => Math.round(p.z / railD()) === 1)).toBe(false);
  });

  it("leaves an open railing standing on balusters that reach the course alone: every space is a bay", () => {
    const parts = railed(5, [0, 2, 4]);
    expect(partSlits(views(parts))).toEqual([]);
    const report = noJointReport();
    expect(closeJoints(parts, pieceOf, report)).toEqual(parts);
    expect(report.open).toBe(0);
  });

  it("closes an open railing hovering over a wall top all along its run, and a stretch where a baluster is missing", () => {
    // no balusters: the whole run is lifted off the course; its openness does not excuse a missing seat
    const hovering = railed(3, []);
    expect(partSlits(views(hovering))).toHaveLength(3);
    const r1 = noJointReport();
    const closed = closeJoints(hovering, pieceOf, r1);
    expect(partSlits(views(closed))).toEqual([]);
    expect(r1.between).toBeGreaterThan(0);
    // balusters at 0, 2, 4 and 8 (most often 2 apart): the bay from 4 to 8 is wider than the span the run is laid to
    // bridge, so 5, 6 and 7 are lifted (a baluster missing)
    const gap = railed(9, [0, 2, 4, 8]);
    expect(partSlits(views(gap)).map((s) => s.upper[1])).toEqual([5, 6, 7]);
  });

  it("judges each bay by its own two balusters against the span the run bridges, never by the closest pair", () => {
    // a close pair near one end (0, 1) and regular bays after it (1-3, 3-5): every bay is the design, the railing stays
    // open
    expect(partSlits(views(railed(6, [0, 1, 3, 5])))).toEqual([]);
    // one wider bay among others (0-2, 2-5: no spacing more common than the other, the wider kept): open
    expect(partSlits(views(railed(6, [0, 2, 5])))).toEqual([]);
    // a rail held only at one end runs on past its one baluster: every stretch after it is lifted
    expect(partSlits(views(railed(4, [0]))).map((s) => s.upper[1])).toEqual([1, 2, 3]);
  });

  it("leaves an open lattice over a void alone: nothing under it, no joint", () => {
    const lattice = grouped(
      [0, 1, 2].map((k) => ({ piece: pieceOf(LOW_RAIL), x: 0, y: 4, z: k * railD(), yaw: 0 })),
      { path: "lattice", role: "surface", open: true },
    );
    const floorFar = grouped([{ piece: pieceOf(EDGE_WALL), x: 0, y: 0, z: 0, yaw: 0 }], {
      path: "far below",
      role: "surface",
    });
    expect(partSlits(views([floorFar, lattice]))).toEqual([]);
    const report = noJointReport();
    expect(closeJoints([floorFar, lattice], pieceOf, report)).toEqual([floorFar, lattice]);
    expect(report.open).toBe(0);
  });

  it("lays no joint piece whose colour clashes with a course of another kit", () => {
    // a grey course of another kit over a brown one: the brown kit's strip clashes with the grey, the grey's with the
    // brown, so nothing is laid though a floor hides the strip's depth
    const [lower, upper] = stacked(CONCRETE_PLANE);
    expect(partSlits(views([lower, upper]))).toHaveLength(3);
    const report = noJointReport();
    const closed = closeJoints([lower, upper], pieceOf, report, [], floorBehind);
    expect(closed).toEqual([lower, upper]);
    expect(report.open).toBe(3);
  });

  it("sets a platform its stage states free down onto posts that stop short; a fixed one is left and counted", () => {
    const post = pieceOf(POST);
    const floor = pieceOf(FLOOR);
    const posts = grouped(
      [
        [0, 0],
        [2, 0],
      ].map(([x = 0, z = 0]) => ({ piece: post, x, y: 0, z, yaw: 0 })),
      { path: "posts", role: "part" },
    );
    // the platform's foot 0.3 over the posts' tops; no kit piece fills a slit under a floor
    const deck = grouped(
      [0, 2].map((x) => ({ piece: floor, x, y: 2.3, z: 0, yaw: 0 })),
      { path: "platform", role: "surface" },
    );
    expect(partSlits(views([posts, deck]))).toHaveLength(2);
    const free = noJointReport();
    const closed = closeJoints([posts, deck], pieceOf, free, [undefined, { footFree: true }]);
    expect(partSlits(views(closed))).toEqual([]);
    // set down by the smallest quarter step that reaches (0.5: its foot 0.2 into the posts' tops), and said
    expect(free.spans).toEqual([{ part: "platform", by: -0.5 }]);
    for (const p of closed[1] ?? []) expect(p.y).toBeCloseTo(1.8, 9);
    expect(closed[0]).toEqual(posts);
    // not stated free (a height tied to a floor or a storey pitch): nothing moves, the joint is counted open
    const fixed = noJointReport();
    const kept = closeJoints([posts, deck], pieceOf, fixed);
    expect(kept).toEqual([posts, deck]);
    expect(fixed.spans).toEqual([]);
    expect(fixed.open).toBe(2);
  });

  it("closes the slit under a low rail over an edge course with the edge kit's strip, a kit the seam inside one part skips", () => {
    const edge = pieceOf(EDGE_WALL);
    const rail = pieceOf(LOW_RAIL);
    const d = edge.variant.geom.size.z;
    const course = grouped(
      [0, 1, 2].map((k) => ({ piece: edge, x: 0, y: 0, z: k * d, yaw: 0 })),
      { path: "edge", role: "surface" },
    );
    // the rail along the edge, lifted a strip's height off its top
    const railing = grouped(
      [0, 1, 2].map((k) => ({ piece: rail, x: 0, y: 2.5, z: k * d, yaw: 0 })),
      { path: "rail", role: "surface" },
    );
    // (the kit table has no course over a low kit: inside one part, the seam is no seam)
    expect(jointBetween(EDGE_WALL, LOW_RAIL, "straight")).toBeNull();
    expect(partSlits(views([course, railing]))).toHaveLength(3);
    const report = noJointReport();
    const closed = closeJoints([course, railing], pieceOf, report);
    expect(partSlits(views(closed))).toEqual([]);
    expect(report.between).toBeGreaterThan(0);
    // laid with the edge (the course it sits on), the rail untouched
    expect(closed[1]).toEqual(railing);
    expect((closed[0] ?? []).length).toBeGreaterThan(3);
  });

  it("never moves a part's height, a course or a level's floor: without a stated freedom it only adds pieces", () => {
    const wall = pieceOf(CASTLE_2);
    // a course a whole storey's slit over another, which nothing fills: left open, counted, neither course moved
    const a = grouped([{ piece: wall, x: 0, y: 0, z: 0, yaw: 0 }], { path: "storey 1", role: "surface" });
    const b = grouped([{ piece: wall, x: 0, y: 2.8, z: 0, yaw: 0 }], { path: "storey 2", role: "surface" });
    const report = noJointReport();
    const closed = closeJoints([a, b], pieceOf, report);
    expect(closed).toEqual([a, b]);
    expect(report.open).toBe(1);
    expect(report.spans).toEqual([]);
  });
});
