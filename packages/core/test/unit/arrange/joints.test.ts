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
  ownLineBreaks,
  noJointReport,
  partSlits,
  partView,
  snapYaw,
  surfaceGaps,
  type ArrangePiece,
  type CarriedAt,
  type HiddenAt,
  type KeptClear,
  type PieceGroup,
  type Placed,
  type Pose,
} from "../../../src/arrange";
import { seatMember } from "../../../src/arrange/joints";
import { floorLayers } from "../../../src/arrange/jointsShape";
import { MEMBER, memberAxis } from "../../../src/arrange/member";
import type { Material } from "../../../src/contracts/plan";
import { createKit } from "../../../src/objects/kit";
import { bundledPalettes, jointBetween, kitOf, measuredKit, measuredShape } from "../../../src/palette";
import { MEASURED_KITS } from "../../../src/palette/kitJoints";
import { measuredPairGap } from "../../../src/palette/pieceShape";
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
/** A pose as the pair reading takes it. */
const asPlaced = (p: Pose) => ({
  asset: p.asset,
  geom: p.geom,
  pose: { turn: p.yaw, at: { x: p.x, y: p.y, z: p.z } },
});
const grouped = (ps: Placed[], group: PieceGroup): Placed[] => ps.map((p) => ({ ...p, group }));
/** Nothing beyond the parts carries anything (a thing hung in the air): every stage says what does. */
const AIR: CarriedAt = () => false;
/** The ground at y = 0 carries what stands on it, everywhere. */
const GROUND: CarriedAt = (_x, _z, y) => Math.abs(y) <= JOINT.touch + JOINT.reading;

const BEAM = "554030ee-573a-46f4-bba0-7f176dd88818"; // a long roof beam, straight along x
const POLE = "2a52687e-6a6b-4330-a96d-6db8a5be540b"; // a round post 2 tall, standing upright
const CASTLE_2 = "64b2846b-2f02-4595-9f17-013ad7ca612e";
const CONCRETE_WALL = "a185afd8-7d4f-40da-952c-0be1418d3cf1";
const STONE_PANEL = "4e8c2ded-fd67-4c63-890e-8c655d445d1d"; // a low stone wall prop, 2 long, 1 tall, grey
const THIN_BEAM = "09cbc9b9-6947-449f-b971-e0d4fb2fc645"; // a long beam prop, 2 long, 0.16 square, brown
// a raked pole's three stock sections, each cut to its own slope
const RAKE_BASE = "278b1398-f4e7-45ac-984e-42bed47b7725";
const RAKE_MID = "af427954-e038-491e-972c-edb2f44eaa8d";
const RAKE_TOP = "f90a0a80-3151-4870-b22c-9618fc1adbaf";
const FLOOR_2X1 = "4d8ee8ef-2afc-4472-a088-cc8b4158faed"; // a floor tile 2 x 1, 0.5 thick
const LAMP = "9b776019-78a4-4f0a-abbd-db91420dfa07"; // a small lamp prop
const CRATE = "d9dcd448-2c03-4b16-a67e-54d8f4b11a04"; // a crate about a tile on a side
const BARREL = "6b834055-c529-4c15-a3e1-eaf72d7aef4b"; // a barrel 0.6 across, 0.76 tall
const CURVE_4 = "fc97447a-03a8-45fa-9bf4-94d8670830ff"; // a quarter-round wall tile on a 4 x 4 square, brown

/** Props facing round a circle of `radius` about the origin, one every `step` degrees, their long way along it. */
function facetRing(piece: ArrangePiece, radius: number, step: number, y: number): Placed[] {
  return Array.from({ length: Math.round(360 / step) }, (_, k) => {
    const phi = (k * step * Math.PI) / 180;
    // (a turn clockwise seen from above that lays the piece's own x along the circle's way at phi)
    const yaw = snapYaw(-(k * step + 90));
    return { piece, x: radius * Math.cos(phi), y, z: radius * Math.sin(phi), yaw };
  });
}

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
    const [closed = []] = closeJoints([laid], pieceOf, report, AIR);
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
    const [closed = []] = closeJoints([laid], pieceOf, noJointReport(), AIR);
    expect(memberBreaks(closed.map(pose))).toEqual([]);
    // one line: every section over the foot, which did not move; each on the one under it (tiles close by touching on
    // their module, rule 1: never a grid step into each other, where like tiles in one plane would flicker)
    expect(closed[0]).toBe(laid[0]);
    for (let k = 1; k < closed.length; k++) {
      expect(closed[k]?.x).toBeCloseTo(0, 6);
      expect(closed[k]?.z).toBeCloseTo(0, 6);
      expect(closed[k]?.y ?? 0).toBeCloseTo((closed[k - 1]?.y ?? 0) + h, 6);
      // a tile: seated on the game's quarter grid up (as its foot stands)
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
    const [closed = []] = closeJoints([laid], pieceOf, report, AIR);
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

  it("reads a member of rails and rungs like with like: rungs joined by contact are whole; a rung touching nothing is one break", () => {
    const post = pieceOf(POLE);
    const rung = pieceOf(THIN_BEAM);
    // two rails of two upright sections each, 2 apart, and rungs across between them every half tile up
    const rails = [-1, 1].flatMap((x) => [0, 2].map((y) => ({ piece: post, x, y, z: 0, yaw: 0 })));
    const rungs = [0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((y) => ({ piece: rung, x: 0, y, z: 0, yaw: 0 }));
    // (in the order the build's check reads a member: along its widest spread, then up)
    const chain = (ps: Placed[]): Pose[] => [...ps].sort((a, b) => a.x - b.x || a.y - b.y).map(pose);
    expect(memberBreaks(chain([...rails, ...rungs]))).toEqual([]);
    // a rung slid off the rails' plane touches nothing of the member: one finding, at it, apart
    const loose = [...rails, ...rungs.slice(0, 6), { piece: rung, x: 0, y: 3.5, z: 0.6, yaw: 0 }];
    const breaks = memberBreaks(chain(loose));
    expect(breaks).toHaveLength(1);
    expect(breaks[0]?.fault).toBe("apart");
    expect(breaks[0]?.gap).toBeGreaterThan(0.1);
    // two rungs touching each other off the rails' plane: touching each other is no path to the rails, both apart
    const h = (measuredShape(THIN_BEAM, rung.variant.geom)?.visible[4] ?? 0.157) - 0.001;
    const pair = [
      ...rails,
      ...rungs.slice(0, 5),
      { piece: rung, x: 0, y: 3.0, z: 0.6, yaw: 0 },
      { piece: rung, x: 0, y: 3.0 + h, z: 0.6, yaw: 0 },
    ];
    expect(memberBreaks(chain(pair)).map((b) => b.fault)).toEqual(["apart", "apart"]);
  });

  it("slides a prop section cut to another slope along its own axis until its real surface meets the last one's", () => {
    // a raked pole of three stock sections, each cut to its own slope, laid by their boxes' measured ends (as a stage's
    // arithmetic lays them): the real surfaces stand apart at the joins though the axis reading seats them
    const ids = [RAKE_BASE, RAKE_MID, RAKE_TOP];
    const ends = [
      { low: [0, 0], high: [3.38, 2.47] },
      { low: [-0.14, -0.2], high: [3.4, 2.49] },
      { low: [-0.13, -0.19], high: [3.32, 2.35] },
    ];
    let [oz, oy] = [0, 0];
    const laid = grouped(
      ids.map((id, i) => {
        const q = pieceOf(id);
        const prev = ends[i - 1];
        const e = ends[i];
        if (prev && e) {
          oz += (prev.high[0] ?? 0) - (e.low[0] ?? 0);
          oy += (prev.high[1] ?? 0) - Math.max(e.low[1] ?? 0, 0);
        }
        return { piece: q, x: 0, y: oy, z: oz + q.variant.geom.boundsCenter.z, yaw: 0 };
      }),
      { path: "raked pole", role: "member" },
    );
    const gap = (a: Placed | undefined, b: Placed | undefined): number => {
      if (!a || !b) return Infinity;
      const at = (p: Placed) => ({
        asset: p.piece.variant.wanted,
        geom: p.piece.variant.geom,
        pose: { turn: p.yaw, at: { x: p.x, y: p.y, z: p.z } },
      });
      const g = measuredPairGap(at(a), at(b), 0.5);
      // (envelopes that touch where a piece is not solid across: they touch)
      if (!g.measured) return g.reason.includes("touch") ? 0 : Infinity;
      return g.gap;
    };
    const before = [gap(laid[0], laid[1]), gap(laid[1], laid[2])];
    expect(Math.max(...before)).toBeGreaterThan(0.1);
    const [closed = []] = closeJoints([laid], pieceOf, noJointReport(), AIR);
    const after = [gap(closed[0], closed[1]), gap(closed[1], closed[2])];
    // both joins meet (each section slid along its own axis toward the one before, the foot kept)
    for (const g of after) expect(g).toBeLessThanOrEqual(0.03);
    expect(closed[0]).toBe(laid[0]);
  });

  it("seats a lamp resting 0.2 above its bracket onto it, and a lamp hung 0.2 under a beam up to it; a tile is left", () => {
    const lamp = pieceOf(LAMP);
    const beam = pieceOf(THIN_BEAM);
    const lv = measuredShape(LAMP, lamp.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    const bv = measuredShape(THIN_BEAM, beam.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    // a bracket (a beam) whose drawn top is at 1, a lamp whose drawn foot stands 0.2 above it
    const bracket = grouped([{ piece: beam, x: 0, y: 1 - bv[4], z: 0, yaw: 0 }], {
      path: "bracket",
      role: "part",
    });
    const resting = grouped([{ piece: lamp, x: 0, y: 1.2 - lv[1], z: 0, yaw: 0 }], {
      path: "lamp",
      role: "rests",
    });
    const r1 = noJointReport();
    const [, seated = []] = closeJoints([bracket, resting], pieceOf, r1, AIR);
    expect((seated[0]?.y ?? 0) + lv[1]).toBeCloseTo(1, 6);
    expect(r1.rested).toBe(1);
    // hung under a beam whose drawn foot is at 3, its drawn head 0.2 short: up to it
    const over = grouped([{ piece: beam, x: 0, y: 3 - bv[1], z: 0, yaw: 0 }], { path: "beam", role: "part" });
    const hung = grouped([{ piece: lamp, x: 0, y: 2.8 - lv[4], z: 0, yaw: 0 }], {
      path: "lamp",
      role: "rests",
    });
    const [, up = []] = closeJoints([over, hung], pieceOf, noJointReport(), AIR);
    expect((up[0]?.y ?? 0) + lv[4]).toBeCloseTo(3, 6);
    // farther than a grid step: meant apart, left
    const far = grouped([{ piece: lamp, x: 0, y: 1.5 - lv[1], z: 0, yaw: 0 }], {
      path: "lamp",
      role: "rests",
    });
    expect(closeJoints([bracket, far], pieceOf, noJointReport(), AIR)[1]).toEqual(far);
    // a tile 0.2 over a course moves only in grid steps: left, and counted short
    const wall = pieceOf(CASTLE_2);
    const course = grouped([{ piece: wall, x: 0, y: 0, z: 0, yaw: 0 }], { path: "course", role: "surface" });
    const tile = grouped([{ piece: wall, x: 0, y: 2.2, z: 0, yaw: 0 }], { path: "block", role: "rests" });
    const r3 = noJointReport();
    expect(closeJoints([course, tile], pieceOf, r3, AIR)[1]).toEqual(tile);
    expect(r3.short).toBe(1);
    // a lamp on the stage's floor (no part) with the bracket 0.2 over its head: carried by the floor, never lifted
    const onFloor = grouped([{ piece: lamp, x: 0, y: 0, z: 0, yaw: 0 }], { path: "lamp", role: "rests" });
    const shelf = grouped([{ piece: beam, x: 0, y: lv[4] + 0.2 - bv[1], z: 0, yaw: 0 }], {
      path: "shelf",
      role: "part",
    });
    const floor = (_x: number, _z: number, y: number) => Math.abs(y - lv[1]) <= 0.03;
    expect(closeJoints([shelf, onFloor], pieceOf, noJointReport(), floor)[1]).toEqual(onFloor);
    // a lamp hung beside a bracket, 0.15 off its side, nothing under or over it: drawn to it until they touch
    const side = grouped([{ piece: beam, x: 0, y: 2, z: 0, yaw: 0 }], { path: "bracket", role: "part" });
    const lampW = (lv[5] - lv[2]) / 2;
    const beside = grouped([{ piece: lamp, x: 0, y: 2, z: -(0.08 + lampW + 0.15), yaw: 0 }], {
      path: "lamp",
      role: "rests",
    });
    const r4 = noJointReport();
    const [, drawn = []] = closeJoints([side, beside], pieceOf, r4, AIR);
    expect(r4.rested).toBe(1);
    expect(drawn[0]?.z ?? 0).toBeGreaterThan(beside[0]?.z ?? 0);
    expect(Math.abs((drawn[0]?.z ?? 0) - (beside[0]?.z ?? 0))).toBeLessThanOrEqual(0.25 + 0.03);
  });

  it("leaves what stands on the stage's ground: never lifted to a shelf over it nor drawn sideways to its neighbour", () => {
    const crate = pieceOf(CRATE);
    const barrel = pieceOf(BARREL);
    const beam = pieceOf(THIN_BEAM);
    const cv = measuredShape(CRATE, crate.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    const bv = measuredShape(THIN_BEAM, beam.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    const rv = measuredShape(BARREL, barrel.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    // a crate a stage set 0.05 over the ground (a near miss of its arithmetic) with a shelf 0.2 over its head
    const lift = 0.05;
    const crateOn = grouped([{ piece: crate, x: 0, y: lift - cv[1], z: 0, yaw: 0 }], {
      path: "crate",
      role: "rests",
    });
    const shelf = grouped([{ piece: beam, x: 0, y: lift + cv[4] + 0.2 - bv[1], z: 0, yaw: 0 }], {
      path: "shelf",
      role: "part",
    });
    const r1 = noJointReport();
    expect(closeJoints([shelf, crateOn], pieceOf, r1, GROUND)[1]).toEqual(crateOn);
    expect(r1.rested).toBe(0);
    // two barrels standing 0.2 apart just over the ground: neither is pulled to the other
    const half = (rv[3] - rv[0]) / 2;
    const pair = [0, 2 * half + 0.2].map((x) =>
      grouped([{ piece: barrel, x, y: lift - rv[1], z: 0, yaw: 0 }], {
        path: `barrel ${String(x)}`,
        role: "rests",
      }),
    );
    const r2 = noJointReport();
    expect(closeJoints(pair, pieceOf, r2, GROUND)).toEqual(pair);
    expect(r2.rested).toBe(0);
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
    const [closed = []] = closeJoints([laid], pieceOf, report, AIR);
    expect(report.added).toBeGreaterThan(0);
    const added = closed.slice(2);
    expect(added.reduce((s, p) => s + p.piece.variant.geom.size.x, 0)).toBeCloseTo(hole, 2);
    for (const p of added) expect(kitOf(p.piece.variant.wanted)).toBe(kitOf(CASTLE_2));
    expect(surfaceGaps(closed.map(pose)).filter((g) => g.kind === "hole")).toEqual([]);
  });

  it("leaves a hole the stage keeps clear for walking open: an opening, not a joint, and nothing laid in it", () => {
    const wall = pieceOf(CASTLE_2);
    const w = wall.variant.geom.size.x;
    // a doorway's width between two walls of a run, and the stage keeping its walking space clear
    const laid = grouped(
      [
        { piece: wall, x: 0, y: 0, z: 0, yaw: 0 },
        { piece: wall, x: w + 1, y: 0, z: 0, yaw: 0 },
      ],
      { path: "run", role: "surface" },
    );
    const way: KeptClear = (b) => b.max[0] > w / 2 + 0.02 && b.min[0] < w / 2 + 1 - 0.02 && b.min[1] < 2;
    expect(surfaceGaps(laid.map(pose)).filter((g) => g.kind === "hole")).toHaveLength(1);
    expect(surfaceGaps(laid.map(pose), [], way)).toEqual([]);
    const report = noJointReport();
    const [closed = []] = closeJoints([laid], pieceOf, report, AIR, [], undefined, undefined, undefined, way);
    expect(closed).toHaveLength(2);
    expect(report.added).toBe(0);
    expect(report.open).toBe(0);
    // (without the way the same hole is filled: the rule above)
    const [filled = []] = closeJoints([laid], pieceOf, noJointReport(), AIR);
    expect(filled.length).toBeGreaterThan(2);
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
        const [closed = []] = closeJoints([laid], pieceOf, report, AIR);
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
    const [closed = []] = closeJoints([laid], pieceOf, report, AIR);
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
    const [a = [], b = []] = closeJoints([run, apart], pieceOf, report, AIR);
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
describe("the joint closer's bound on seating a member", () => {
  /** A member of `asset` laid `gap` apart along x (sections end to end at its measured length). */
  const laidApart = (asset: string, gap: number): Placed[] => {
    const piece = pieceOf(asset);
    const len = (measuredShape(asset, piece.variant.geom)?.visible[3] ?? 0) * 2;
    return grouped(
      [0, 1].map((k) => ({ piece, x: k * (len + gap), y: 0, z: 0, yaw: 0 })),
      { path: "m", role: "member" },
    );
  };

  it("is one joint gap for every section, not a share of its length: 0.3 is seated, 0.6 is not", () => {
    for (const asset of [BEAM, THIN_BEAM]) {
      const near = laidApart(asset, 0.3);
      const [seated = []] = closeJoints([near], pieceOf, noJointReport(), AIR);
      expect(seated[1]?.x, asset).toBeLessThan(near[1]?.x ?? 0);
      const far = laidApart(asset, 0.6);
      const report = noJointReport();
      const [left = []] = closeJoints([far], pieceOf, report, AIR);
      // (a 2-long section: a share of 0.4 of its length would have seated 0.6)
      expect(left[1], asset).toBe(far[1]);
      expect(report.offAxis, asset).toBe(1);
      expect(memberBreaks(left.map(pose)).length, asset).toBeGreaterThan(0);
    }
    expect(MEMBER.seatGap).toBe(0.4);
  });
});

describe("a section's measured axis is its body's, not a sliver's at a cut end", () => {
  // BEAM's mesh ends in height-less slivers read at different heights (a cap at one end, a tip at the other)
  it("a level section with sliver ends reads level", () => {
    const piece = pieceOf(BEAM);
    const ax = memberAxis({ asset: BEAM, geom: piece.variant.geom, x: 0, y: 0, z: 0, yaw: 0 }, [-10, 0, 0]);
    expect(ax).toBeDefined();
    expect(Math.abs((ax?.head[1] ?? 1) - (ax?.start[1] ?? 0))).toBeLessThan(0.005);
  });

  it("a member placed by box (a maker's) of 8 such sections laid level ends level: no sag a joint", () => {
    const piece = pieceOf(BEAM);
    const v = measuredShape(BEAM, piece.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    const laid = grouped(
      Array.from({ length: 8 }, (_, k) => ({ piece, x: k * (v[3] - v[0] + 0.05), y: 1, z: 0, yaw: 0 })),
      { path: "spar", role: "member" },
    );
    const seated = seatMember(laid, noJointReport(), "box");
    expect(Math.abs((seated[7]?.y ?? 0) - 1)).toBeLessThan(0.02);
    expect(seated[7]?.x ?? 0).toBeLessThan(laid[7]?.x ?? 0);
  });
});

describe("a member placed by measure: seated whole or not at all, on the foot's line", () => {
  /** `n` sections of `asset` along x, each `step` after the last and `rise` above it. */
  const run = (asset: string, n: number, step: number, rise = 0): Placed[] => {
    const piece = pieceOf(asset);
    return grouped(
      Array.from({ length: n }, (_, k) => ({ piece, x: k * step, y: k * rise, z: 0, yaw: 0 })),
      { path: "m", role: "member" },
    );
  };
  const len = (asset: string) => {
    const v = measuredShape(asset, pieceOf(asset).variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    return v[3] - v[0];
  };
  /** The joint overlap the closer seats two sections at: how far a section laid touching is moved back. */
  const overlapOf = (asset: string) => {
    const two = run(asset, 2, len(asset));
    const seated = seatMember(two, noJointReport(), "measure");
    return (two[1]?.x ?? 0) - (seated[1]?.x ?? 0);
  };
  const moves = (laid: Placed[], seated: Placed[]) =>
    seated.map((p, k) =>
      Math.hypot(p.x - (laid[k]?.x ?? 0), p.y - (laid[k]?.y ?? 0), p.z - (laid[k]?.z ?? 0)),
    );

  it("seats 4 sections laid 0.05 apart, each moved its share of the gaps (0.05 to 0.15)", () => {
    for (const asset of [BEAM, THIN_BEAM]) {
      const ov = overlapOf(asset);
      expect(ov, asset).toBeGreaterThan(0);
      const laid = run(asset, 4, len(asset) - ov + 0.05);
      const report = noJointReport();
      const seated = seatMember(laid, report, "measure");
      const m = moves(laid, seated);
      expect(m[0], asset).toBe(0);
      for (const k of [1, 2, 3]) expect(m[k], `${asset} #${k}`).toBeCloseTo(0.05 * k, 6);
      expect(report.offAxis, asset).toBe(0);
    }
  });

  it("moves nothing when 8 sections 0.35 apart would carry the last past the bound, and the open joints are found", () => {
    for (const asset of [BEAM, THIN_BEAM]) {
      const laid = run(asset, 8, len(asset) + 0.35);
      const report = noJointReport();
      const seated = seatMember(laid, report, "measure");
      expect(seated, asset).toEqual(laid);
      expect(report.offAxis, asset).toBe(1);
      expect(memberBreaks(seated.map(pose), true).length, asset).toBeGreaterThan(0);
      expect(ownLineBreaks(seated.map(pose)).length, asset).toBe(7);
    }
  });

  it("moves nothing in a run of 8 rising 0.3 a section, and finds it is not one line", () => {
    for (const asset of [BEAM, THIN_BEAM]) {
      const laid = run(asset, 8, len(asset) - overlapOf(asset), 0.3);
      const report = noJointReport();
      const seated = seatMember(laid, report, "measure");
      expect(seated, asset).toEqual(laid);
      expect(report.offAxis, asset).toBe(1);
      expect(memberBreaks(seated.map(pose), true).length, asset).toBeGreaterThan(0);
    }
  });

  it("read on its own line, a bent or rising run is whole, and a piece taken out of it is one break where it was", () => {
    for (const [asset, step] of [
      [BEAM, 1.9],
      [CRATE, 0.7],
      [BARREL, 0.5],
    ] as const) {
      const piece = pieceOf(asset);
      // five pieces east, then four north, the first of them from the last one's middle; and nine stepping up
      const bent = Array.from({ length: 9 }, (_, k) =>
        k < 5
          ? { piece, x: k * step, y: 0, z: 0, yaw: 0 }
          : { piece, x: 4 * step, y: 0, z: (k - 4.5) * step, yaw: 90 },
      );
      const rising = Array.from({ length: 9 }, (_, k) => ({ piece, x: k * step, y: k * 0.1, z: 0, yaw: 0 }));
      for (const [way, laid] of Object.entries({ bent, rising })) {
        const read = (ps: Placed[]) => ownLineBreaks(ps.map(pose)).map((b) => [b.i, b.j, b.fault]);
        expect(read(laid), `${piece.variant.name ?? asset}, ${way}`).toEqual([]);
        for (const out of [2, 6])
          expect(
            read(laid.filter((_, k) => k !== out)),
            `${piece.variant.name ?? asset}, ${way}, ${String(out)}`,
          ).toEqual([[out - 1, out, "apart"]]);
      }
    }
  });

  it("read on its own line, two rails joined by rungs laid after them are whole; a rung off both is a break", () => {
    const rail = pieceOf(THIN_BEAM);
    const rails = [0, 1.4].flatMap((z) => [0, 1.9].map((x): Placed => ({ piece: rail, x, y: 0, z, yaw: 0 })));
    const rung = (x: number, z = 0.7): Placed => ({ piece: rail, x, y: 0, z, yaw: 90 });
    expect(ownLineBreaks([...rails, rung(0), rung(1.5)].map(pose))).toEqual([]);
    expect(ownLineBreaks([...rails, rung(0), rung(1.5, 3.2)].map(pose)).map((b) => b.j)).toEqual([5]);
  });

  it("read on its own line, the order a member is written in makes no difference", () => {
    const beam = pieceOf(BEAM);
    const at = (xs: number[], z = 0): Placed[] => xs.map((x) => ({ piece: beam, x, y: 0, z, yaw: 0 }));
    const breaks = (ps: Placed[]) => ownLineBreaks(ps.map(pose)).map((b) => [b.i, b.j]);
    expect(breaks(at([-1.9, 1.9, 0]))).toEqual([]);
    expect(breaks(at([3.8, -1.9, 0, 1.9]))).toEqual([]);
    // the middle never written: the two pieces either side of the hole, whatever their places in the list
    expect(breaks(at([3.8, -3.8, 1.9, -1.9]))).toEqual([[2, 3]]);
    // ... and a hole in one rail shows though rungs join its two halves to the other
    const rung = (x: number): Placed => ({ piece: beam, x, y: 0, z: 0.9, yaw: 90 });
    const rails = [...at([0, 5.7, 7.6, 1.9]), ...at([0, 1.9, 3.8, 5.7, 7.6], 1.8)];
    expect(breaks([...rails, rung(0), rung(7.6)])).toEqual([[1, 3]]);
    // a hole another kind of piece fills is none
    const crate: Placed = { piece: pieceOf(CRATE), x: 1.35, y: 0, z: 0, yaw: 0 };
    expect(breaks(at([0, 2.7]))).toEqual([[0, 1]]);
    expect(breaks([...at([0, 2.7]), crate])).toEqual([]);
  });

  it("read on its own line, pieces no pair reading can measure still show the hole between them", () => {
    const strand = pieceOf("054f9712-f4f0-4c51-b53c-287db9fcd08f"); // a loose strand 1.8 long, no side solid
    const wide = 1.772;
    const p = (x: number): Pose => pose({ piece: strand, x, y: 0, z: 0, yaw: 0 });
    expect(measuredPairGap(asPlaced(p(0)), asPlaced(p(wide * 0.85)), 1).measured).toBe(false);
    const whole = [0, 1, 2, 3, 4].map((k) => p(k * wide * 0.85));
    expect(ownLineBreaks(whole)).toEqual([]);
    expect(ownLineBreaks(whole.filter((_, k) => k !== 2)).map((b) => [b.i, b.j])).toEqual([[1, 2]]);
  });

  it("reads 1024 pieces written out of order in well under a second", () => {
    const beam = pieceOf(BEAM);
    const line = Array.from({ length: 1024 }, (_, k) =>
      pose({ piece: beam, x: ((k * 7) % 1024) * 1.9, y: 0, z: 0, yaw: 0 }),
    );
    const start = performance.now();
    expect(ownLineBreaks(line)).toEqual([]);
    // (about 0.05 s; comparing every stretch with every other took 4 s)
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("ends the last of 8 sections level with the first (no sag a joint)", () => {
    for (const asset of [BEAM, THIN_BEAM]) {
      const laid = run(asset, 8, len(asset) - overlapOf(asset) + 0.02);
      const seated = seatMember(laid, noJointReport(), "measure");
      expect(seated[7]?.y, asset).toBeCloseTo(seated[0]?.y ?? 1, 6);
      expect(seated[7]?.z, asset).toBeCloseTo(seated[0]?.z ?? 1, 6);
      expect(seated[7]?.x, asset).toBeLessThan(laid[7]?.x ?? 0);
    }
  });
});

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
    const closed = closeJoints([lower, upper], pieceOf, report, AIR, [], floorBehind);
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

  it("hides a strip's extra depth only inside a deck's own measured solid, never in the room under a deck", () => {
    // where the strip stands when its depth is known hidden (to set the deck there)
    const [lower, upper] = stacked();
    const known = added(closeJoints([lower, upper], pieceOf, noJointReport(), AIR, [], floorBehind), [
      lower,
      upper,
    ]);
    const foot = Math.min(
      ...known.map(
        (p) => p.y + (measuredShape(p.piece.variant.wanted, p.piece.variant.geom)?.visible[1] ?? 0),
      ),
    );
    const floor = pieceOf(FLOOR);
    const fv = measuredShape(FLOOR, floor.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    // a deck of 0.5-thick floor tiles behind the wall (-z), its foot at `y`, standing a little off the wall's back face
    // (farther than the touch: the slit is still open, seen through to the deck)
    const deck = (y: number): Placed[] =>
      grouped(
        [0, 2, 4].map((x) => ({ piece: floor, x, y: y - fv[1], z: -0.25 - 0.04 - fv[5], yaw: 0 })),
        { path: "deck", role: "part" },
      );
    // the deck's own solid through the slit's heights: the strip's depth goes into it
    const inDeck = deck(foot);
    const r1 = noJointReport();
    const laidIn = added(closeJoints([lower, upper, inDeck], pieceOf, r1, AIR), [lower, upper, inDeck]);
    expect(laidIn.length).toBe(3);
    expect(r1.open).toBe(0);
    // the deck over the slit (its foot at the upper course's foot), a room under it: the strip's depth would stand in the
    // room's air, so nothing is laid and the joints stay counted
    const over = deck(2.5);
    const r2 = noJointReport();
    expect(closeJoints([lower, upper, over], pieceOf, r2, AIR)).toEqual([lower, upper, over]);
    expect(r2.open).toBe(3);
    // and with that deck declared a floor right up to the wall: the strip's foot is far below its underside, in the room
    const floorOver = floorLayers([{ y: 2.5 + fv[4] - fv[1], polygon: behind(-0.25) }], [over]);
    const r3 = noJointReport();
    expect(closeJoints([lower, upper, over], pieceOf, r3, AIR, [], floorOver)).toEqual([lower, upper, over]);
    expect(r3.open).toBe(3);
  });

  /** A floor outline behind the wall (-z) from `edge` back three tiles, along the whole run. */
  const behind = (edge: number): Array<[number, number]> => [
    [-1.1, edge],
    [5.1, edge],
    [5.1, edge - 3],
    [-1.1, edge - 3],
  ];

  it("hides a strip's extra depth in a declared floor's layer: within its outline and its pieces' measured band", () => {
    const [lower, upper] = stacked();
    const known = added(closeJoints([lower, upper], pieceOf, noJointReport(), AIR, [], floorBehind), [
      lower,
      upper,
    ]);
    const at = (p: Placed) =>
      measuredShape(p.piece.variant.wanted, p.piece.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    const foot = Math.min(...known.map((p) => p.y + at(p)[1]));
    const head = Math.max(...known.map((p) => p.y + at(p)[4]));
    const back = Math.min(...known.map((p) => drawn(p).z0));
    const floor = pieceOf(FLOOR);
    const fv = measuredShape(FLOOR, floor.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    // a deck whose tiles stop well short of the wall (a void inside the floor layer between them and the wall), their
    // band from the strip's foot to its head: a room under it
    const deck = grouped(
      [0, 2, 4].map((x) => ({ piece: floor, x, y: foot - fv[1], z: back - 0.3 - fv[5], yaw: 0 })),
      { path: "deck", role: "part" },
    );
    const top = foot + fv[4] - fv[1];
    expect(top).toBeGreaterThanOrEqual(head - 0.03);
    // (b) the floor declared right up to the wall's back face: the strip's depth lies in its layer, laid, slit closed
    const r1 = noJointReport();
    const inLayer = floorLayers([{ y: top, polygon: behind(-0.25) }], [deck]);
    const closed = closeJoints([lower, upper, deck], pieceOf, r1, AIR, [], inLayer);
    expect(added(closed, [lower, upper, deck]).length).toBe(3);
    expect(r1.open).toBe(0);
    expect(partSlits(views(closed.slice(0, 2)), deck.map(pose))).toEqual([]);
    // (c) a floor declared behind the first stretch only: the strips past its side leave the floor into open air where
    // no floor is declared, so only the first is laid
    const r2 = noJointReport();
    const side: Array<[number, number]> = [
      [-1.1, -0.25],
      [1, -0.25],
      [1, -3.25],
      [-1.1, -3.25],
    ];
    const one = added(
      closeJoints(
        [lower, upper, deck],
        pieceOf,
        r2,
        AIR,
        [],
        floorLayers([{ y: top, polygon: side }], [deck]),
      ),
      [lower, upper, deck],
    );
    expect(one.map((p) => p.x)).toEqual([0]);
    expect(r2.open).toBe(2);
    // (d) the floor's outline stopping 0.45 short of the wall's back face: the strip fills the gap at the ceiling's edge
    // between them, inside the band: laid, slits closed
    const r3 = noJointReport();
    const gap = floorLayers([{ y: top, polygon: behind(-0.25 - 0.45) }], [deck]);
    const filled = closeJoints([lower, upper, deck], pieceOf, r3, AIR, [], gap);
    expect(added(filled, [lower, upper, deck]).length).toBe(3);
    expect(r3.open).toBe(0);
    expect(partSlits(views(filled.slice(0, 2)), deck.map(pose))).toEqual([]);
    // (e) the same gap but the deck's band above the strip's foot (its underside 0.2 higher: the strip would stand
    // below it, in the room), or no floor declared at all: nothing laid
    const higher = grouped(
      deck.map((p) => ({ ...p, y: p.y + 0.2 })),
      { path: "deck", role: "part" },
    );
    const r4 = noJointReport();
    const above = floorLayers([{ y: top + 0.2, polygon: behind(-0.25 - 0.45) }], [higher]);
    expect(closeJoints([lower, upper, higher], pieceOf, r4, AIR, [], above)).toEqual([lower, upper, higher]);
    expect(r4.open).toBe(3);
    const r5 = noJointReport();
    expect(closeJoints([lower, upper, deck], pieceOf, r5, AIR, [], floorLayers([], [deck]))).toEqual([
      lower,
      upper,
      deck,
    ]);
    expect(r5.open).toBe(3);
  });

  it("reads a floor the level paves later from the piece it will be paved with, as the build's palette gives it", () => {
    const [lower, upper] = stacked();
    const known = added(closeJoints([lower, upper], pieceOf, noJointReport(), AIR, [], floorBehind), [
      lower,
      upper,
    ]);
    const head = Math.max(
      ...known.map(
        (p) => p.y + (measuredShape(p.piece.variant.wanted, p.piece.variant.geom)?.visible[4] ?? 0),
      ),
    );
    // a declared floor behind the wall, its top at the strip's head, not yet paved (no piece of the thing there), a room
    // under it: of a material the palette knows, its piece's measured thickness is its band and the strips are laid
    const plank = kit.floorThickness("wood_plank");
    expect(plank).toBeGreaterThan(0.45);
    const r1 = noJointReport();
    const paved = floorLayers([{ y: head, polygon: behind(-0.25), paved: plank }], []);
    const closed = closeJoints([lower, upper], pieceOf, r1, AIR, [], paved);
    expect(added(closed, [lower, upper]).length).toBe(3);
    expect(r1.open).toBe(0);
    // a material the palette does not know: no thickness, no band, nothing laid (never a constant)
    const unknown = kit.floorThickness("no such material" as Material);
    expect(unknown).toBeUndefined();
    const r2 = noJointReport();
    const blind = floorLayers([{ y: head, polygon: behind(-0.25), paved: unknown }], []);
    expect(closeJoints([lower, upper], pieceOf, r2, AIR, [], blind)).toEqual([lower, upper]);
    expect(r2.open).toBe(3);
  });

  it("lays nothing in the slit of a thin free-standing screen: the strip is deeper than the wall and both faces show", () => {
    const [lower, upper] = stacked();
    const report = noJointReport();
    const closed = closeJoints([lower, upper], pieceOf, report, AIR);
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
    const closed = closeJoints([lower, upper], pieceOf, report, AIR, [], inside);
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
    // (a floor on both sides of the course, at the slit's heights, hides any depth there: only the arc under it is asked;
    // a course's own piece repeated behind it would stand a storey tall in the open, so none is)
    const closed = closeJoints(
      [lower, upper],
      pieceOf,
      report,
      AIR,
      [],
      (_x, z, y0, y1) => Math.abs(z) > 0.2 && y0 >= 1.5 && y1 <= 2.55,
    );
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
    const closedRings = closeJoints(rings, pieceOf, r2, AIR, [], (x, z) => Math.hypot(x, z) < 3.4);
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
    const closed = closeJoints(parts, pieceOf, report, AIR);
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
    expect(closeJoints(parts, pieceOf, report, AIR)).toEqual(parts);
    expect(report.open).toBe(0);
  });

  it("closes an open railing hovering over a wall top all along its run, and a stretch where a baluster is missing", () => {
    // no balusters: the whole run is lifted off the course; its openness does not excuse a missing seat
    const hovering = railed(3, []);
    expect(partSlits(views(hovering))).toHaveLength(3);
    const r1 = noJointReport();
    const closed = closeJoints(hovering, pieceOf, r1, AIR);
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

  it("leaves a gate alone: one rail piece reaching from post to post over a bay wider than the rest is the design", () => {
    const edge = pieceOf(EDGE_WALL);
    const rail = pieceOf(LOW_RAIL);
    const post = pieceOf(POST);
    const gate = pieceOf(CASTLE_2);
    // posts 1 apart, then a bay of 2.2 spanned by one 2-long piece (from face to face of its posts), then 1 apart again
    const posts = [0, 1, 2, 4.2, 5.2, 6.2];
    const parts = [
      grouped(
        Array.from({ length: 7 }, (_, k) => ({ piece: edge, x: 0, y: 0, z: k, yaw: 0 })),
        { path: "edge", role: "surface" },
      ),
      grouped(
        [
          ...[0, 1, 5.2, 6.2].map((z) => ({ piece: rail, x: 0, y: 2.5, z, yaw: 0 })),
          { piece: gate, x: 0, y: 2.5, z: 3.1, yaw: 90 },
        ],
        { path: "rail", role: "surface", open: true },
      ),
      grouped(
        posts.map((z) => ({ piece: post, x: 0, y: 0.5, z, yaw: 0 })),
        { path: "posts", role: "part" },
      ),
    ];
    expect(partSlits(views(parts))).toEqual([]);
    const report = noJointReport();
    expect(closeJoints(parts, pieceOf, report, AIR)).toEqual(parts);
    // the same bay spanned by short pieces with nothing under their middle: lifted, as a missing post
    const short = [
      parts[0] ?? [],
      grouped(
        [0, 1, 2.6, 3.6, 5.2, 6.2].map((z) => ({ piece: rail, x: 0, y: 2.5, z, yaw: 0 })),
        { path: "rail", role: "surface", open: true },
      ),
      parts[2] ?? [],
    ];
    expect(partSlits(views(short)).map((s) => s.upper[1])).toEqual([2, 3]);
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
    expect(closeJoints([floorFar, lattice], pieceOf, report, AIR)).toEqual([floorFar, lattice]);
    expect(report.open).toBe(0);
  });

  it("lays no joint piece whose colour clashes with a course of another kit", () => {
    // a grey course of another kit over a brown one: the brown kit's strip clashes with the grey, the grey's with the
    // brown, so nothing is laid though a floor hides the strip's depth
    const [lower, upper] = stacked(CONCRETE_PLANE);
    expect(partSlits(views([lower, upper]))).toHaveLength(3);
    const report = noJointReport();
    const closed = closeJoints([lower, upper], pieceOf, report, AIR, [], floorBehind);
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
    const closed = closeJoints([posts, deck], pieceOf, free, AIR, [undefined, { footFree: true }]);
    expect(partSlits(views(closed))).toEqual([]);
    // set down by the smallest quarter step that reaches (0.5: its foot 0.2 into the posts' tops), and said
    expect(free.spans).toEqual([{ part: "platform", by: -0.5 }]);
    for (const p of closed[1] ?? []) expect(p.y).toBeCloseTo(1.8, 9);
    expect(closed[0]).toEqual(posts);
    // not stated free (a height tied to a floor or a storey pitch): nothing moves, the joint is counted open
    const fixed = noJointReport();
    const kept = closeJoints([posts, deck], pieceOf, fixed, AIR);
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
    const closed = closeJoints([course, railing], pieceOf, report, AIR);
    expect(partSlits(views(closed))).toEqual([]);
    expect(report.between).toBeGreaterThan(0);
    // laid with the edge (the course it sits on), the rail untouched
    expect(closed[1]).toEqual(railing);
    expect((closed[0] ?? []).length).toBeGreaterThan(3);
  });

  it("reads a slit between courses of props turned 15° at a time (a faceted ring), as it reads a straight run's", () => {
    const stone = pieceOf(STONE_PANEL);
    const ring = (lift: number, path: string): Placed[] =>
      grouped(facetRing(stone, 3.2, 30, lift), { path, role: "surface" });
    const parts = [ring(0, "lower ring"), ring(1.25, "upper ring")];
    // every facet over its facet, 0.25 apart: twelve slits, none of them at a quarter turn only
    expect(partSlits(views(parts))).toHaveLength(12);
    // stacked touching, none
    expect(partSlits(views([ring(0, "lower ring"), ring(1.0, "upper ring")]))).toEqual([]);
  });

  it("never moves a part's height, a course or a level's floor: without a stated freedom it only adds pieces", () => {
    const wall = pieceOf(CASTLE_2);
    // a course a whole storey's slit over another, which nothing fills: left open, counted, neither course moved
    const a = grouped([{ piece: wall, x: 0, y: 0, z: 0, yaw: 0 }], { path: "storey 1", role: "surface" });
    const b = grouped([{ piece: wall, x: 0, y: 2.8, z: 0, yaw: 0 }], { path: "storey 2", role: "surface" });
    const report = noJointReport();
    const closed = closeJoints([a, b], pieceOf, report, AIR);
    expect(closed).toEqual([a, b]);
    expect(report.open).toBe(1);
    expect(report.spans).toEqual([]);
  });
});

/**
 * The later steps of the closing order (arrange/jointsCover.ts), where no kit piece closes a slit: a course's own piece
 * repeated behind it where that is hidden, else a band of props, else nothing and the slit counted. Unlike cases, none
 * a vessel, each of bundled palette pieces: each slit is open by the checks' reading before and closed after (or still
 * open and counted where nothing may be laid), and no height changes.
 */
describe("the joint closer's later steps: a hidden overlap, else a band of props", () => {
  const views = (parts: Placed[][]) => parts.map((ps) => partView(ps.map(pose), ps[0]?.group));
  const added = (closed: Placed[][], parts: Placed[][]) =>
    closed.flatMap((ps, k) => ps.slice(parts[k]?.length));
  const onGrid = (v: number, step: number) => Math.abs(v / step - Math.round(v / step)) < 1e-9;
  /** A straight wall of 2-long tile courses along x at z 0 (faces z ±0.25), the upper one about `slit` over the lower. */
  const tileWall = (slit: number): Placed[][] => {
    const wall = pieceOf(CASTLE_2);
    const v = measuredShape(CASTLE_2, wall.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    // (on the game's grid, as a tile stands)
    const lift = Math.round((v[4] + slit) / 0.25) * 0.25;
    return [
      grouped(
        [0, 1, 2].map((k) => ({ piece: wall, x: 2 * k, y: 0, z: 0, yaw: 0 })),
        { path: "lower course", role: "surface" },
      ),
      grouped(
        [0, 1, 2].map((k) => ({ piece: wall, x: 2 * k, y: lift, z: 0, yaw: 0 })),
        { path: "upper course", role: "surface" },
      ),
    ];
  };
  // an earth bank behind the wall (-z), as high as the wall: the stage's closed body
  const bankBehind: HiddenAt = (_x, z, _y0, y1) => z < -0.24 && y1 <= 5;

  it("repeats the course over a 1.0 slit a grid step behind it where a bank hides its back, on the grid; none in the open", () => {
    const parts = tileWall(1);
    expect(partSlits(views(parts))).toHaveLength(3);
    const report = noJointReport();
    const closed = closeJoints(parts, pieceOf, report, AIR, [], bankBehind);
    expect(partSlits(views(closed))).toEqual([]);
    expect(report.overlaps).toBe(3);
    expect(report.bands).toEqual([]);
    expect(report.open).toBe(0);
    const copies = added(closed, parts);
    for (const p of copies) {
      // the upper course's own piece, lowered by whole quarter steps to the lower course's top, half a tile behind
      expect(p.piece.variant.wanted).toBe(CASTLE_2);
      expect(p.z).toBeCloseTo(-0.5, 9);
      expect(onGrid(p.y, 0.25)).toBe(true);
      expect(p.y + 2.01).toBeGreaterThanOrEqual((parts[1]?.[0]?.y ?? 0) - 0.02);
    }
    // nothing else moved
    expect(closed[0]?.slice(0, 3)).toEqual(parts[0]);
    expect(closed[1]?.slice(0, 3)).toEqual(parts[1]);
    // the same wall standing free (both faces seen): no copy may stand behind it, no band offered: left and counted
    const open = noJointReport();
    expect(closeJoints(parts, pieceOf, open, AIR)).toEqual(parts);
    expect(open.open).toBe(3);
  });

  it("repeats a faceted ring's upper course just behind each facet, by the slit and the overlap, round a filled core", () => {
    const stone = pieceOf(STONE_PANEL);
    const parts = [
      grouped(facetRing(stone, 3.2, 30, 0), { path: "lower ring", role: "surface" }),
      grouped(facetRing(stone, 3.2, 30, 1.25), { path: "upper ring", role: "surface" }),
    ];
    // a filled round core inside the ring (a plinth's fill): hidden inside the facets' inner faces
    // (filled up to the facets: under their inner halves too, where their ends turn out)
    const core: HiddenAt = (x, z) => Math.hypot(x, z) < 3.2;
    const report = noJointReport();
    const closed = closeJoints(parts, pieceOf, report, AIR, [], core);
    expect(partSlits(views(closed))).toEqual([]);
    expect(report.overlaps).toBe(12);
    for (const p of added(closed, parts)) {
      // a prop: lowered by the slit and the joint overlap into the course under it, set in toward the core, same turn
      expect(p.y).toBeLessThan(1.25 - 0.25);
      expect(p.y).toBeGreaterThan(1.25 - 0.25 - 0.2);
      expect(Math.hypot(p.x, p.z)).toBeCloseTo(3.2 - 0.05, 6);
      expect(p.yaw % 30).toBe(0);
    }
  });

  it("lays a band of the courses' own kit along a timber wall's slit (wood on wood), proud of both faces", () => {
    // a wall of two courses of large beams (props), the upper one 0.3 over the lower; another kit's thin beam offered too
    const beam = pieceOf(BEAM);
    const course = (y: number, path: string) =>
      grouped(
        [0, 2.05, 4.1].map((x) => ({ piece: beam, x, y, z: 0, yaw: 0 })),
        { path, role: "surface" },
      );
    const v = measuredShape(BEAM, beam.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    const parts = [course(0, "lower course"), course(v[4] - v[1] + 0.3, "upper course")];
    expect(partSlits(views(parts))).toHaveLength(3);
    const report = noJointReport();
    const closed = closeJoints(parts, pieceOf, report, AIR, [], undefined, [pieceOf(THIN_BEAM), beam]);
    expect(partSlits(views(closed))).toEqual([]);
    expect(report.bands).toHaveLength(1);
    const band = added(closed, parts);
    // the courses' own kit's beam, never the other kit's (whatever its measured colour family)
    expect(new Set(band.map((p) => p.piece.variant.wanted))).toEqual(new Set([BEAM]));
    const face = v[5];
    for (const p of band) {
      // 0.02 to 0.05 proud of the courses' face, on one side
      const out = Math.max(p.z + v[5], -(p.z + v[2]));
      expect(out - face).toBeGreaterThanOrEqual(0.02 - 1e-6);
      expect(out - face).toBeLessThanOrEqual(0.05 + 1e-6);
    }
  });

  it("lays no band of another kit: timber on a stone wall, and on wooden rings another kit's beam, stay open", () => {
    // the stone wall measures "brown/mid", as the timber beams do: the colour family alone would have let them through
    expect(measuredShape(CASTLE_2, pieceOf(CASTLE_2).variant.geom)?.colour).toBe(
      measuredShape(THIN_BEAM, pieceOf(THIN_BEAM).variant.geom)?.colour,
    );
    const pool = [pieceOf(THIN_BEAM), pieceOf(BEAM), pieceOf(STONE_PANEL)];
    for (const slit of [0.25, 1]) {
      const parts = tileWall(slit);
      const report = noJointReport();
      expect(closeJoints(parts, pieceOf, report, AIR, [], undefined, pool)).toEqual(parts);
      expect(report.open).toBe(3);
      expect(report.bands).toEqual([]);
    }
  });

  it("reads a slit open where a piece against it covers only part of its run", () => {
    // a stone panel 2 long against the wall's face over x 0..2: each 2-long course above has half its slit covered
    const parts = tileWall(0.5);
    const panel = pieceOf(STONE_PANEL);
    const pv = measuredShape(STONE_PANEL, panel.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    const against = grouped(
      [{ piece: panel, x: 1, y: 1.7 - pv[1], z: 0.253 + (pv[5] - pv[2]) / 2 + 0.005, yaw: 0 }],
      { path: "panel", role: "part" },
    );
    expect(partSlits(views([...parts, against]))).toHaveLength(3);
  });

  it("lays no band of another kit round stacked rings of curved wall tiles: every slit left open and counted", () => {
    const curve = pieceOf(CURVE_4);
    const ring = (lift: number): Placed[] =>
      [0, 90, 180, 270].map((yaw) => {
        const c = rotateXZ(-2, -2, yaw);
        return { piece: curve, x: -c.x, y: lift, z: -c.z, yaw };
      });
    const v = measuredShape(CURVE_4, curve.variant.geom)?.visible ?? [0, 0, 0, 0, 0, 0];
    const top = v[4] - v[1];
    const parts = [
      grouped(ring(0), { path: "lower ring", role: "surface" }),
      // (the storey pitch: 2.5, the rings 2.0 tall)
      grouped(ring(2.5), { path: "upper ring", role: "surface" }),
    ];
    expect(partSlits(views(parts))).toHaveLength(4);
    // a storey's floor inside the ring at the joint's height hides a band's depth there
    const floor: HiddenAt = (x, z, y0, y1) => Math.hypot(x, z) < 3.6 && y0 >= top - 0.3 && y1 <= top + 0.7;
    const pool = [pieceOf(THIN_BEAM), pieceOf(BEAM)];
    const report = noJointReport();
    // (its slab, 0.5 thick at the joint, laid as a part: a band piece may stand buried in it, not through it)
    const slab = grouped(
      [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].flatMap((z) =>
        [-2, 0, 2]
          // (within the ring's inner face)
          .filter((x) => Math.hypot(Math.abs(x) + 1, Math.abs(z) + 0.5) < 3.6)
          .map((x) => ({ piece: pieceOf(FLOOR_2X1), x, y: 2, z, yaw: 0 })),
      ),
      { path: "floor", role: "rests" },
    );
    // (the beams are of other kits than the rings: none may band them, though a floor hides any depth at the joint)
    const closed = closeJoints([...parts, slab], pieceOf, report, AIR, [], floor, pool);
    expect(closed.slice(0, 2)).toEqual(parts);
    expect(report.bands).toEqual([]);
    expect(report.open).toBe(4);
  });
});
