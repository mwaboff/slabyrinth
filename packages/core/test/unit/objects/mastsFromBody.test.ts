/**
 * Masts sized from their body (slice 2, unit 2; generator 7, `mastsFromBody`), swept over generated bodies from a
 * 6-long skiff to a 50-long three-decker: girth from the beam (no ship-kit mast on a body it dwarfs), height from the
 * length and the place along (tallest near the middle), stages with tops at the doublings, yards stepping down.
 */
import { describe, expect, it } from "vitest";
import { placedBox } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectBody, ObjectPart } from "../../../src/contracts/plan";
import {
  buildObject,
  composed,
  composedLayout,
  composedParamsOf,
  createKit,
  mastGirth,
  mastStages,
  yardsOf,
} from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { objectProblems } from "../../../src/plan/composedObjects";

const cat = loadPalettes();
const kitOf = (generator = 7) => createKit(createPlanRoles(cat, generator), "wood_town");
const obj = (body: ObjectBody, masts: ObjectPart[]): ComposedObject => ({
  id: "o",
  at: [0, 0],
  heading: 0,
  body,
  parts: [{ id: "hull", make: "shell" }, ...masts],
});
const mast = (id: string, along: number, height?: number): ObjectPart => ({
  id,
  make: "mast",
  at: { along },
  ...(height !== undefined ? { size: { height } } : {}),
});

const BODIES: ObjectBody[] = [
  { length: 6, form: "open" },
  { length: 9, form: "raft" },
  { length: 12, form: "flat" },
  { length: 20, form: "deep" },
  { length: 32, form: "deep", storeys: [{ use: "hold" }, { use: "gun_deck" }] },
  { length: 50, form: "deep", storeys: [{ use: "hold" }, { use: "berth" }, { use: "gun_deck" }] },
];

describe("masts sized from their body", () => {
  it("an unstated height follows the length, the tallest near the middle; a stated one stands", () => {
    for (const body of BODIES) {
      const m = composedLayout(
        composedParamsOf(obj(body, [mast("a", 0.2), mast("b", 0.5), mast("c", 0.8)]), "s"),
        kitOf(),
      ).masts;
      const [a, b, c] = m.map((q) => q.height);
      expect(b, `${body.length}`).toBeGreaterThan(a ?? 0);
      expect(b, `${body.length}`).toBeGreaterThan(c ?? 0);
      expect(b, `${body.length}`).toBeGreaterThan(0.6 * body.length - 0.5);
    }
    const stated = composedLayout(
      composedParamsOf(obj(BODIES[3] as ObjectBody, [mast("a", 0.5, 7)]), "s"),
      kitOf(),
    );
    expect(stated.masts[0]?.height).toBe(7);
    // validation takes a mast with no height (a pole still needs one)
    expect(objectProblems(obj(BODIES[3] as ObjectBody, [mast("a", 0.5)]))).toEqual([]);
    expect(
      objectProblems(obj(BODIES[3] as ObjectBody, [{ id: "p", make: "pole", at: { along: 0.5 } }])).length,
    ).toBeGreaterThan(0);
  });

  it("girth follows the beam: never the ship kit's thick mast on a body it dwarfs", () => {
    for (const body of BODIES) {
      const b = buildObject(composed, composedParamsOf(obj(body, [mast("a", 0.5)]), "s"), kitOf());
      const pieces = b.parts.filter((p) => p.name === "mast 1").flatMap((p) => p.pieces);
      expect(pieces.length, `${body.length}`).toBeGreaterThan(0);
      const lowest = pieces.reduce((lo, q) => (q.y < lo.y ? q : lo));
      const w =
        Math.max(...pieces.filter((q) => q.y === lowest.y).map((q) => placedBox(q).max.x)) -
        Math.min(...pieces.filter((q) => q.y === lowest.y).map((q) => placedBox(q).min.x));
      const beam = composedLayout(composedParamsOf(obj(body, []), "s"), kitOf()).frame.plan.halfBeam * 2;
      expect(w, `${body.length} long, beam ${beam}`).toBeLessThanOrEqual(1.3 * mastGirth(beam) + 0.35);
    }
  });

  it("stages: one under 8 tall, two under 16, else three, each overlapping the one under it; a top at each doubling", () => {
    expect(mastStages(6)).toHaveLength(1);
    expect(mastStages(12)).toHaveLength(2);
    const s = mastStages(30);
    expect(s).toHaveLength(3);
    for (let k = 1; k < s.length; k++)
      expect((s[k] as { from: number }).from).toBeLessThan((s[k - 1] as { to: number }).to);
    // a pole mast in stages on a 12-long barge: the upper stage stands forward of the lower, a top between
    const b = buildObject(
      composed,
      composedParamsOf(obj(BODIES[2] as ObjectBody, [mast("a", 0.7, 12)]), "s"),
      kitOf(),
    );
    const xs = new Set(
      b.parts.filter((p) => p.name === "mast 1").flatMap((p) => p.pieces.map((q) => q.z.toFixed(2))),
    );
    expect(xs.size).toBeGreaterThan(1);
    expect(b.parts.some((p) => p.name === "mast 1 top" && p.pieces.length > 0)).toBe(true);
  });

  it("yards step down with height in proportion to the beam (and generator 6 keeps its three)", () => {
    expect([6, 12, 20, 40].map((h) => yardsOf(h, 8, "square", true).length)).toEqual([1, 2, 3, 4]);
    const y = yardsOf(40, 8, "square", true);
    for (let k = 1; k < y.length; k++) {
      expect((y[k] as { y: number }).y).toBeGreaterThan((y[k - 1] as { y: number }).y);
      expect((y[k] as { length: number }).length / (y[k - 1] as { length: number }).length).toBeCloseTo(
        0.72,
        5,
      );
    }
    expect(y[0]?.length).toBeCloseTo(1.4 * 8, 5);
    // a panel rig's battens by its height: more on a taller mast
    expect(yardsOf(9, 5, "panel", true).length).toBeLessThan(yardsOf(30, 5, "panel", true).length);
    expect(yardsOf(40, 8, "square")).toHaveLength(3);
    const old = composedLayout(
      composedParamsOf(obj(BODIES[3] as ObjectBody, [mast("a", 0.5, 40)]), "s"),
      kitOf(6),
    );
    expect(old.masts[0]?.yards).toHaveLength(3);
  });
});
