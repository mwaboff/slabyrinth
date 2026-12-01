/**
 * A built line reads as one continuous line, whatever its slope and whatever builds it: every piece touches or nearly
 * touches the next and keeps to the line, and its ends reach what it is fixed to (objects/makers/line.ts `lineBreak`,
 * LINE_READS). TaleSpire turns a piece only about the upright, so a steep run laid as level rods is a ladder of sticks
 * in the air (the owner's renders of slice 3): such a run is not built, and the model is told what would work. Swept over
 * slopes from level to a drop, and over objects that are not ships (a stall's guy ropes, a bridge's hand lines, a
 * crane's hoist), each side alone.
 */
import { describe, expect, it } from "vitest";
import type { Placed } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectBody, ObjectPart } from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit } from "../../../src/objects";
import {
  LINE_READS,
  lineBreak,
  lineJoins,
  lineRun,
  segmentOf,
  type Point3,
} from "../../../src/objects/makers/line";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

const roles = createPlanRoles(loadPalettes(), 7);
const curve = (a: Point3, b: Point3, sag: number): Point3[] =>
  Array.from({ length: 33 }, (_, i) => {
    const t = i / 32;
    const span = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t - 4 * sag * span * t * (1 - t),
      z: a.z + (b.z - a.z) * t,
    };
  });
/** Whether pieces read as one line along either the sagging curve or the straight one (a chained line is straight). */
const reads = (ps: readonly Placed[], a: Point3, b: Point3, sag: number): string | null => {
  const segs = ps.map((q) => segmentOf(q));
  const [lo, hi] = b.y >= a.y ? [a, b] : [b, a];
  const sagging = lineBreak(segs, curve(a, b, sag));
  return sagging === null ? null : lineBreak(segs, curve(lo, hi, 0)) === null ? null : sagging;
};

describe("a line reads as one line or is not built", () => {
  for (const theme of ["wood_town", "stone_dungeon"] as const) {
    const kit = createKit(roles, theme);
    const pieces = {
      rope: kit.piece("shipRope") ?? kit.piece("rope"),
      sloped: kit.mix("shipRopeSloped"),
      upright: kit.piece("pole"),
    };
    it(`${theme}: every slope from level to a drop, in several plan directions`, () => {
      let built = 0;
      let refused = 0;
      for (let deg = 0; deg <= 90; deg += 5)
        for (const heading of [0, 30, 90, 135]) {
          const span = 9;
          const r = (deg * Math.PI) / 180;
          const h = (heading * Math.PI) / 180;
          const a = { x: 0, y: 1, z: 0 };
          const b = {
            x: span * Math.cos(r) * Math.cos(h),
            y: 1 + span * Math.sin(r),
            z: span * Math.cos(r) * Math.sin(h),
          };
          const run = lineRun(pieces, a, b, 0.03);
          if (run.pieces.length === 0) {
            refused++;
            expect(run.why, `${String(deg)}° at ${String(heading)}`).toMatch(/cannot be laid as one line/);
            continue;
          }
          built++;
          expect(reads(run.pieces, a, b, 0.03), `${String(deg)}° at ${String(heading)}`).toBeNull();
        }
      // level runs, the sloped rope's own pitch and drops are built at every heading; between them nothing is
      expect(built).toBeGreaterThanOrEqual(12);
      expect(refused).toBeGreaterThan(0);
    });
  }

  it("a gentle stay from a mizzen top touches piece to piece as seen, or says the rise a level line hides (review of PR 13)", () => {
    const kit = createKit(roles, "wood_town");
    const pieces = {
      rope: kit.piece("shipRope"),
      sloped: kit.mix("shipRopeSloped"),
      upright: kit.piece("pole"),
    };
    for (const drop of [0.2, 0.5, 0.8, 1.5, 2.2]) {
      const run = lineRun(pieces, { x: 0, y: 9, z: 0 }, { x: 10, y: 9 - drop, z: 0 }, 0.03);
      if (drop > 0.6) {
        expect(run.pieces, String(drop)).toEqual([]);
        expect(run.why).toMatch(/level \(ends within about 0\.\d+ of each other over this run/);
        continue;
      }
      expect(run.pieces.length, run.why).toBeGreaterThan(0);
      // (the gap between one rope's body and the next's, as a share of the rope's thickness)
      expect(Math.max(...lineJoins(run.pieces.map((q) => segmentOf(q))))).toBeLessThanOrEqual(
        LINE_READS.join,
      );
    }
  });

  it("a stay from a masthead to the bow is a sloped rope or nothing, never level rods up the slope", () => {
    const kit = createKit(roles, "wood_town");
    const pieces = {
      rope: kit.piece("shipRope"),
      sloped: kit.mix("shipRopeSloped"),
      upright: kit.piece("pole"),
    };
    // 63°: the sloped rope's own pitch
    const steep = lineRun(
      pieces,
      { x: 0, y: 12, z: 0 },
      { x: 0, y: 2, z: 10 / Math.tan((63 * Math.PI) / 180) },
      0,
    );
    expect(steep.pieces.length).toBeGreaterThan(0);
    expect(steep.pieces.every((q) => q.piece.role === "ship.rope_sloped")).toBe(true);
    // 40°: no piece reads along it
    const mid = lineRun(pieces, { x: 0, y: 10, z: 0 }, { x: 0, y: 2, z: 9.5 }, 0);
    expect(mid.pieces).toEqual([]);
    expect(mid.why).toMatch(/climbing at 40° cannot be laid as one line/);
    expect(mid.why).toMatch(/level \(ends within about 0\.\d+ of each other over this run/);
    expect(mid.why).toMatch(/at 63° \(within 3°\)/);
    expect(mid.why).toMatch(/upright \(a drop within 3° of plumb\)/);
  });
});

const obj = (body: ObjectBody, parts: ObjectPart[]): ComposedObject => ({
  id: "o",
  at: [0, 0],
  heading: 0,
  body,
  parts: [{ id: "hull", make: "shell" }, ...parts],
});

describe("lines on things that are not ships", () => {
  const kit = createKit(roles, "wood_town");
  const build = (o: ComposedObject) => buildObject(composed, composedParamsOf(o, "s"), kit);
  const cases: Array<{ name: string; body: ObjectBody; parts: ObjectPart[] }> = [
    {
      name: "a market stall on a platform, guy ropes from its pole tops to pegs off it",
      body: { length: 6, form: "raft", beam: 5 },
      parts: [
        { id: "p1", make: "pole", at: { along: 0.2 }, size: { height: 3 } },
        { id: "p2", make: "pole", at: { along: 0.8 }, size: { height: 3 } },
        { id: "ridge", make: "line", from: { on: "p1", where: "top" }, to: { on: "p2", where: "top" } },
        { id: "guyA", make: "line", from: { on: "p1", where: "top" }, to: { along: -0.2, height: -0.3 } },
        { id: "guyB", make: "line", from: { on: "p2", where: "top" }, to: { along: 1.2, height: -0.3 } },
      ],
    },
    {
      name: "a pontoon bridge's hand lines between posts",
      body: { length: 16, form: "raft", beam: 3 },
      parts: [
        { id: "a", make: "pole", at: { along: 0.05, across: 1.2 }, size: { height: 3 } },
        { id: "b", make: "pole", at: { along: 0.95, across: 1.2 }, size: { height: 3 } },
        {
          id: "hand",
          make: "line",
          from: { on: "a", where: "mid" },
          to: { on: "b", where: "mid" },
          opts: { sag: 0.06 },
        },
      ],
    },
    {
      name: "a crane's hoist hanging from its jib's top to the deck",
      body: { length: 8, form: "raft", beam: 6 },
      parts: [
        { id: "jib", make: "pole", at: { along: 0.5, across: 2 }, size: { height: 4 } },
        {
          id: "hoist",
          make: "line",
          from: { on: "jib", where: "top" },
          to: { along: 0.5, across: 2, height: 0.2 },
        },
        {
          id: "stay",
          make: "line",
          from: { on: "jib", where: "top" },
          to: { along: 0.5, across: -2.8, height: 0 },
        },
      ],
    },
  ];
  for (const c of cases)
    it(c.name, () => {
      const b = build(obj(c.body, c.parts));
      for (const p of c.parts.filter((q) => q.make === "line")) {
        const ps = b.parts.filter((q) => q.name === p.id).flatMap((q) => q.pieces);
        const why = b.unbuilt.find((u) => u.part === p.id)?.why;
        // built and reading as one line, or not built and saying why
        if (ps.length === 0) expect(why, p.id).toMatch(/./);
        else {
          // every piece touches or nearly touches the next
          const joins = lineJoins(ps.map((q) => segmentOf(q)));
          expect(Math.max(0, ...joins), p.id).toBeLessThanOrEqual(LINE_READS.join + 1e-9);
        }
      }
    });
});
