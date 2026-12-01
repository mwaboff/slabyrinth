/**
 * A line is built only in a way true to its pieces (TaleSpire turns a piece about the upright only): level pieces end to
 * end for a level or sagging-level run, each stepping at most a rope's thickness from the next and none stacked over the
 * next; pieces modelled on a slope laid end to end ON the line, each one's far end the next one's near end; hanging
 * pieces stacked for a drop. The owner's renders of PR 13: a stay from one mast top down to the next built as a rack of
 * level rods in the sky, and chained pitched runs as staggered segments. The check here is the test's own, independent
 * of objects/makers/line.ts `lineBreak`, so it holds the maker to the rule whatever the maker believes.
 */
import { describe, expect, it } from "vitest";
import type { Placed } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectPart } from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit } from "../../../src/objects";
import { lineRun, segmentOf, type LineSegment, type Point3 } from "../../../src/objects/makers/line";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

const kit = createKit(createPlanRoles(loadPalettes(), 7), "wood_town");
const pieces = {
  rope: kit.piece("shipRope"),
  sloped: kit.mix("shipRopeSloped"),
  upright: kit.piece("shipRopeHanging"),
};

const sub = (p: Point3, q: Point3): Point3 => ({ x: p.x - q.x, y: p.y - q.y, z: p.z - q.z });
const dot = (p: Point3, q: Point3): number => p.x * q.x + p.y * q.y + p.z * q.z;
const len = (p: Point3): number => Math.hypot(p.x, p.y, p.z);
/** The distance from `p` to the infinite line through segment `s`. */
const offLine = (p: Point3, s: LineSegment): number => {
  const d = sub(s.b, s.a);
  const w = sub(p, s.a);
  const t = dot(w, d) / Math.max(1e-12, dot(d, d));
  return len(sub(w, { x: d.x * t, y: d.y * t, z: d.z * t }));
};
const isLevel = (s: LineSegment): boolean =>
  Math.abs(s.b.y - s.a.y) < 0.02 * Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z);

/**
 * Why consecutive pieces do not continue one another, or null: two level pieces step at most the rope's thickness in
 * height and overlap at most a quarter of a piece along the run (more is a rack of stacked rods); any other two meet end
 * to end (within a quarter of the thickness) or lie on one axis (a last piece drawn back along it).
 */
function stagger(ps: readonly Placed[]): string | null {
  const segs = ps.map((q) => segmentOf(q));
  for (let k = 1; k < segs.length; k++) {
    const s = segs[k - 1] as LineSegment;
    const t = segs[k] as LineSegment;
    const thick = Math.min(s.thick, t.thick);
    if (isLevel(s) && isLevel(t)) {
      const step = Math.abs((s.a.y + s.b.y) / 2 - (t.a.y + t.b.y) / 2);
      if (step > thick + 1e-6) return `pieces ${String(k)}, ${String(k + 1)} step ${step.toFixed(3)}`;
      const u = sub(s.b, s.a);
      const n = Math.hypot(u.x, u.z);
      const along = (p: Point3): number => (p.x * u.x + p.z * u.z) / n;
      const [s0, s1] = [along(s.a), along(s.b)].sort((x, y) => x - y) as [number, number];
      const [t0, t1] = [along(t.a), along(t.b)].sort((x, y) => x - y) as [number, number];
      const over = Math.max(0, Math.min(s1, t1) - Math.max(s0, t0));
      if (over > 0.25 * Math.min(s1 - s0, t1 - t0))
        return `pieces ${String(k)}, ${String(k + 1)} stacked (overlap ${over.toFixed(2)})`;
      continue;
    }
    const joint = Math.min(len(sub(s.b, t.a)), len(sub(s.a, t.b)), len(sub(s.a, t.a)), len(sub(s.b, t.b)));
    const collinear = Math.max(offLine(t.a, s), offLine(t.b, s)) <= 0.25 * thick;
    if (joint > 0.25 * thick && !collinear)
      return `pieces ${String(k)}, ${String(k + 1)} are offset (joint ${joint.toFixed(3)})`;
  }
  return null;
}

const deg = (d: number): number => (d * Math.PI) / 180;
const ship = (parts: ObjectPart[]): ComposedObject => ({
  id: "o",
  at: [0, 0],
  heading: 0,
  body: { length: 24, form: "deep", beam: 6, raised: [] },
  parts: [{ id: "hull", make: "shell" }, ...parts],
});

describe("a line is built true to its pieces, or not at all", () => {
  it("a gentle stay between two mast tops of different height is level rope end to end, its end slid to fit, never a rack of rods", () => {
    const b = buildObject(
      composed,
      composedParamsOf(
        ship([
          { id: "fore", make: "mast", at: { along: 0.75 }, size: { height: 10 } },
          { id: "main", make: "mast", at: { along: 0.4 }, size: { height: 11.5 } },
          { id: "stay", make: "line", from: { on: "main", where: "top" }, to: { on: "fore", where: "top" } },
        ]),
        "s",
      ),
      kit,
    );
    const ps = b.parts.filter((p) => p.name === "stay").flatMap((p) => p.pieces);
    expect(ps.length, JSON.stringify(b.unbuilt)).toBeGreaterThan(0);
    expect(stagger(ps)).toBeNull();
    // (asked versus built: the end that moved, and where it ended up)
    expect(b.made.get("stay")).toMatch(/its end on "main" moved down [\d.]+, to [\d.]+ up it/);
  });

  it("a stay from a pole's top to a stated deck point near the sloped rope's pitch meets the pole's top exactly", () => {
    const b = buildObject(
      composed,
      composedParamsOf(
        {
          id: "o",
          at: [0, 0],
          heading: 0,
          body: { length: 10, form: "raft", beam: 8 },
          parts: [
            { id: "deck", make: "shell" },
            { id: "jib", make: "pole", at: { along: 0.75 }, size: { height: 8 } },
            { id: "stay", make: "line", from: { on: "jib", where: "top" }, to: { along: 0.4, across: 2 } },
          ],
        },
        "s",
      ),
      kit,
    );
    const ps = b.parts.filter((p) => p.name === "stay").flatMap((p) => p.pieces);
    expect(ps.length, JSON.stringify(b.unbuilt)).toBeGreaterThan(0);
    const [top] = b.anchors?.get("stay") ?? [];
    const ends = ps.flatMap((q) => [segmentOf(q).a, segmentOf(q).b]);
    expect(Math.min(...ends.map((e) => (top ? len(sub(e, top)) : Infinity)))).toBeLessThan(0.05);
    expect(stagger(ps)).toBeNull();
  });

  it("an end slides only along its own part of the upright: a stay from a masthead never becomes a rope at knee height", () => {
    const b = buildObject(
      composed,
      composedParamsOf(
        ship([
          { id: "main", make: "mast", at: { along: 0.5 }, size: { height: 10 } },
          {
            id: "backstay",
            make: "line",
            from: { on: "main", where: "top" },
            to: { along: 0.05, height: 1.2 },
          },
        ]),
        "s",
      ),
      kit,
    );
    expect(b.parts.filter((p) => p.name === "backstay").flatMap((p) => p.pieces)).toEqual([]);
    expect(b.unbuilt.find((u) => u.part === "backstay")?.why).toMatch(/cannot be laid as one line/);
  });

  for (const heading of [0, 20, 37]) {
    it(`a run at the sloped rope's own pitch, heading ${String(heading)}°, is laid end to end on the line`, () => {
      const axis = pieces.sloped[0];
      expect(axis).toBeDefined();
      const span = 9;
      const r = deg(63.4);
      const h = deg(heading);
      const a = { x: 0, y: 1, z: 0 };
      const b = {
        x: span * Math.cos(r) * Math.cos(h),
        y: 1 + span * Math.sin(r),
        z: span * Math.cos(r) * Math.sin(h),
      };
      const run = lineRun(pieces, a, b, 0);
      expect(run.pieces.length, run.why).toBeGreaterThan(1);
      expect(run.pieces.every((q) => q.piece.role === "ship.rope_sloped")).toBe(true);
      expect(stagger(run.pieces)).toBeNull();
    });
  }

  it("a run 5° off every piece's pitch is not laid as staggered segments", () => {
    const span = 9;
    const r = deg(58);
    const run = lineRun(
      pieces,
      { x: 0, y: 1, z: 0 },
      { x: span * Math.cos(r), y: 1 + span * Math.sin(r), z: 0 },
      0,
    );
    if (run.pieces.length > 0) expect(stagger(run.pieces)).toBeNull();
    else expect(run.why).toMatch(/cannot be laid as one line/);
  });

  it("whether a level rope builds does not depend on its heading in the frame", () => {
    for (const rise of [0, 0.3, 2])
      for (const heading of [0, 14, 30, 37, 90, 128]) {
        const h = deg(heading);
        const a = { x: 0, y: 5, z: 0 };
        const b = { x: 10 * Math.cos(h), y: 5 + rise, z: 10 * Math.sin(h) };
        const run = lineRun(pieces, a, b, 0.02);
        const built = run.pieces.length > 0;
        expect(built, `rise ${String(rise)} at ${String(heading)}°: ${run.why ?? ""}`).toBe(rise < 1);
        if (built) expect(stagger(run.pieces), `rise ${String(rise)} at ${String(heading)}°`).toBeNull();
      }
  });

  it("every slope from level to a drop, in several plan directions: what is built continues piece to piece", () => {
    for (let d = 0; d <= 90; d += 5)
      for (const heading of [0, 30, 37, 90, 135]) {
        const r = deg(d);
        const h = deg(heading);
        const a = { x: 0, y: 1, z: 0 };
        const b = {
          x: 9 * Math.cos(r) * Math.cos(h),
          y: 1 + 9 * Math.sin(r),
          z: 9 * Math.cos(r) * Math.sin(h),
        };
        const run = lineRun(pieces, a, b, 0.03);
        if (run.pieces.length > 0)
          expect(stagger(run.pieces), `${String(d)}° at ${String(heading)}°`).toBeNull();
      }
  });
});
