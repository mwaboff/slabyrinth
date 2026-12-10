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
  surfaceGaps,
  type PieceGroup,
  type Placed,
  type Pose,
} from "../../../src/arrange";
import { createKit } from "../../../src/objects/kit";
import { bundledPalettes, jointBetween, kitOf, measuredKit, measuredShape } from "../../../src/palette";
import { MEASURED_KITS } from "../../../src/palette/kitJoints";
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
 * not. Three unlike cases, none a vessel, each built of bundled palette pieces: each slit is found by the reading the
 * build's check uses (partSlits) before, and is gone after; the same parts with the closer's between step left out
 * (a part alone) keep it.
 */
describe("the joint closer between parts", () => {
  const POST = "2a52687e-6a6b-4330-a96d-6db8a5be540b"; // an upright beam 2 tall
  const FLOOR = "4d8ee8ef-2afc-4472-a088-cc8b4158faed"; // a floor tile 2 x 1, 0.5 thick
  const EDGE_WALL = "a25e97f9-6cee-47fb-89b7-d924791a7ae8"; // a plain-kit wall 2 tall (its kit lists a 0.5 strip on it)
  const LOW_RAIL = "a07cef93-5b9f-477e-aa9a-b66a1c76c471"; // the same family's low fence (a kit lower than the main one)
  const views = (parts: Placed[][]) =>
    parts.map((ps) => ({ poses: ps.map(pose), upper: ps[0]?.group?.role === "surface" }));

  it("closes a raised upper course of a stacked wall with the kit's joint piece, along the whole run", () => {
    const wall = pieceOf(CASTLE_2);
    const w = wall.variant.geom.size.x;
    const lower = grouped(
      [0, 1, 2].map((k) => ({ piece: wall, x: k * w, y: 0, z: 0, yaw: 0 })),
      { path: "lower course", role: "surface" },
    );
    // the upper course stands a joint piece's height over the lower one's top: a slit all along
    const upper = grouped(
      [0, 1, 2].map((k) => ({ piece: wall, x: k * w, y: 2.5, z: 0, yaw: 0 })),
      { path: "upper course", role: "surface" },
    );
    expect(partSlits(views([lower, upper]))).toHaveLength(3);
    const report = noJointReport();
    const closed = closeJoints([lower, upper], pieceOf, report);
    expect(partSlits(views(closed))).toEqual([]);
    expect(report.between).toBe(3);
    expect(report.open).toBe(0);
    // the kit's own piece, on the grid, touching end to end (never standing into one another), no course moved
    const added = closed.flat().filter((p) => p.piece.variant.wanted !== CASTLE_2);
    expect(new Set(added.map((p) => p.piece.variant.wanted)).size).toBe(1);
    expect(kitOf(CASTLE_2)).toBe(kitOf(added[0]?.piece.variant.wanted ?? "") ?? kitOf(CASTLE_2));
    for (const p of added) expect(Math.abs(p.y / 0.25 - Math.round(p.y / 0.25))).toBeLessThan(1e-9);
    const xs = added.map((p) => p.x).sort((a, b) => a - b);
    for (let k = 1; k < xs.length; k++) expect((xs[k] ?? 0) - (xs[k - 1] ?? 0)).toBeCloseTo(w, 6);
    expect(closed[0]?.slice(0, 3)).toEqual(lower);
    expect(closed[1]?.slice(0, 3)).toEqual(upper);
    // read as one part, the two courses' slit is the part's own (part 1's reading): the between step is what closes it
    expect(partSlits(views([lower, upper]).map((v) => ({ ...v, upper: false })))).toEqual([]);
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
    // the rail along the edge, lifted a strip's height off its top; a railing is a surface meant to have gaps (open)
    const railing = grouped(
      [0, 1, 2].map((k) => ({ piece: rail, x: 0, y: 2.5, z: k * d, yaw: 0 })),
      { path: "rail", role: "surface", open: true },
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
