/**
 * A line is checked against the other parts of its object (objects/makers/line.ts `clashOf`): one that would pass through
 * a pole, a set sail or the body's own bulwark is moved along the mast or pole its end is fixed to, or not built and
 * says which part is in the way. And a line by hint is laid only from pieces of the shape each way needs (`lineShape`):
 * a drop by "chain" hangs a chain that hangs straight or nothing, never the theme's palisade post.
 */
import { describe, expect, it } from "vitest";
import type { ComposedObject, ObjectBody, ObjectPart } from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit } from "../../../src/objects";
import { lineShape } from "../../../src/objects/makers/line";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

const kit = createKit(createPlanRoles(loadPalettes(), 7), "wood_town");
const build = (body: ObjectBody, parts: ObjectPart[]) => {
  const o: ComposedObject = {
    id: "o",
    at: [0, 0],
    heading: 0,
    body,
    parts: [{ id: "hull", make: "shell" }, ...parts],
  };
  return buildObject(composed, composedParamsOf(o, "s"), kit);
};
const piecesOf = (b: ReturnType<typeof build>, id: string) =>
  b.parts.filter((p) => p.name === id).flatMap((p) => p.pieces);
const RAFT: ObjectBody = { length: 12, form: "raft", beam: 6 };

describe("a line passes through no other part of its object", () => {
  it("a washing line between two poles with a taller one between them: not built, naming it", () => {
    const b = build(RAFT, [
      { id: "p1", make: "pole", at: { along: 0.1 }, size: { height: 3 } },
      { id: "mid", make: "pole", at: { along: 0.5 }, size: { height: 5 } },
      { id: "p2", make: "pole", at: { along: 0.9 }, size: { height: 3 } },
      { id: "w", make: "line", from: { on: "p1", where: "top" }, to: { on: "p2", where: "top" } },
    ]);
    expect(piecesOf(b, "w")).toEqual([]);
    expect(b.unbuilt.find((u) => u.part === "w")?.why).toMatch(/would pass through .*"mid".*move an end/);
  });

  it("the same line over a lower pole between them is built", () => {
    const b = build(RAFT, [
      { id: "p1", make: "pole", at: { along: 0.1 }, size: { height: 3 } },
      { id: "mid", make: "pole", at: { along: 0.5 }, size: { height: 2 } },
      { id: "p2", make: "pole", at: { along: 0.9 }, size: { height: 3 } },
      { id: "w", make: "line", from: { on: "p1", where: "top" }, to: { on: "p2", where: "top" } },
    ]);
    expect(piecesOf(b, "w").length, JSON.stringify(b.unbuilt)).toBeGreaterThan(0);
  });

  it("a stay through another mast's set sail is moved down its own mast, or not built", () => {
    const b = build({ length: 24, form: "deep", beam: 6, raised: [] }, [
      { id: "main", make: "mast", at: { along: 0.3 }, size: { height: 12 } },
      { id: "fore", make: "mast", at: { along: 0.55 }, size: { height: 12 }, opts: { sails: "set" } },
      { id: "pole", make: "pole", at: { along: 0.8 }, size: { height: 6 } },
      // (from the main's top over the fore's set sails to the pole: at 6 up the fore's sails are there)
      { id: "stay", make: "line", from: { on: "main", where: "mid" }, to: { on: "pole", where: "top" } },
    ]);
    const built = piecesOf(b, "stay");
    const why = b.unbuilt.find((u) => u.part === "stay")?.why ?? "";
    if (built.length === 0) expect(why).toMatch(/would pass through .*"fore"/);
    else expect(b.made.get("stay")).toMatch(/moved (up|down)/);
  });

  it("a line from the deck to a point off the side through the body's own bulwark: not built, naming it", () => {
    const b = build({ length: 20, form: "deep", raised: [] }, [
      {
        id: "moor",
        make: "line",
        from: { along: 0.5, across: 1, height: 0.4 },
        to: { along: 0.5, across: 9, height: 0.4 },
      },
    ]);
    expect(piecesOf(b, "moor")).toEqual([]);
    expect(b.unbuilt.find((u) => u.part === "moor")?.why).toMatch(/would pass through the .*(rail|bulwark)/);
  });
});

describe("a line by hint is laid from pieces of the shape each way needs", () => {
  it('a drop by "chain" never stands palisade poles: a chain that hangs, or nothing and why', () => {
    const b = build({ length: 20, form: "deep", raised: [] }, [
      { id: "m", make: "mast", at: { along: 0.5 }, size: { height: 10 } },
      {
        id: "cable",
        make: "line",
        from: { on: "m", where: "end" },
        to: { along: 0.5, across: 3, height: 0.3 },
        opts: { hint: "chain" },
      },
    ]);
    const ps = piecesOf(b, "cable");
    expect(ps.every((q) => lineShape(q.piece) === "hangs")).toBe(true);
    if (ps.length === 0)
      expect(b.unbuilt.find((u) => u.part === "cable")?.why).toMatch(
        /no stock piece named by "chain" .*hangs straight as a length of line: for a drop leave opts\.hint out, and "[^"]+" hangs/,
      );
    // (never told to drop it upright: no piece of those words can)
    expect(b.unbuilt.find((u) => u.part === "cable")?.why ?? "").not.toMatch(/drop it upright/);
  });

  // (6 wide: the lowest yard's end reaches past the side, so a fall from it hangs clear of the bulwark; the yard hangs
  // on the mast's forward face, so a foot at the mast's own station is a little off plumb under it)
  const SHIP: ObjectBody = { length: 20, form: "deep", beam: 6, raised: [] };
  const yardArm = (hint?: string): ObjectPart[] => [
    { id: "m", make: "mast", at: { along: 0.5 }, size: { height: 10 } },
    {
      id: "fall",
      make: "line",
      from: { on: "m", where: "end" },
      to: { along: 0.5, across: 4.5, height: 0.3 },
      ...(hint !== undefined ? { opts: { hint } } : {}),
    },
  ];

  it("a fall from a yard's end whose foot the text put off plumb hangs plumb under it, and says where its foot went", () => {
    const b = build(SHIP, yardArm());
    const ps = piecesOf(b, "fall");
    expect(ps.length, JSON.stringify(b.unbuilt)).toBeGreaterThan(0);
    expect(ps.every((q) => lineShape(q.piece) === "hangs")).toBe(true);
    expect(b.made.get("fall")).toMatch(
      /hanging plumb; its end at along 0\.5 moved [\d.]+ to hang plumb under its other end \(to along [\d.]+, across [\d.]+/,
    );
  });

  it('a fall by "rope" hangs a rope that hangs straight', () => {
    const b = build(SHIP, yardArm("rope"));
    const ps = piecesOf(b, "fall");
    expect(ps.length, JSON.stringify(b.unbuilt)).toBeGreaterThan(0);
    expect(ps.every((q) => lineShape(q.piece) === "hangs")).toBe(true);
  });

  it("a drop from a pole's top would hang inside the pole: not built, and told to hang it from a yard or spar end", () => {
    const b = build(RAFT, [
      { id: "jib", make: "pole", at: { along: 0.5, across: 2 }, size: { height: 4 } },
      {
        id: "hoist",
        make: "line",
        from: { on: "jib", where: "top" },
        to: { along: 0.5, across: 2, height: 0.3 },
      },
    ]);
    expect(piecesOf(b, "hoist")).toEqual([]);
    expect(b.unbuilt.find((u) => u.part === "hoist")?.why).toMatch(
      /would hang inside "jib" itself.*yard end .*spar's end/,
    );
  });
});
