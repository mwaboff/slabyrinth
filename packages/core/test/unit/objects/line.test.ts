/**
 * The line maker (slice 2, unit 3): one rule for a rope between two points, whatever the points are: a washing line
 * between two poles on a raft, a pontoon's hand lines between points off and on it, shrouds from a masthead to the rail
 * (the kit's ratlines), a stay to the bowsprit, a mooring line to a bollard off the ship. A run no piece fits, or an end
 * that names nothing, builds nothing and says why.
 */
import { describe, expect, it } from "vitest";
import { placedBox, type Placed } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectBody, ObjectPart } from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit } from "../../../src/objects";
import { lineRun } from "../../../src/objects/makers/line";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { objectProblems } from "../../../src/plan/composedObjects";

const kit = createKit(createPlanRoles(loadPalettes(), 7), "wood_town");
const obj = (body: ObjectBody, parts: ObjectPart[]): ComposedObject => ({
  id: "o",
  at: [0, 0],
  heading: 0,
  body,
  parts: [{ id: "hull", make: "shell" }, ...parts],
});
const build = (o: ComposedObject) => buildObject(composed, composedParamsOf(o, "s"), kit);
const piecesOf = (b: ReturnType<typeof build>, name: string): Placed[] =>
  b.parts.filter((p) => p.name === name).flatMap((p) => p.pieces);

describe("a rope between two points", () => {
  it("a washing line between two poles: level pieces end to end, sagging lowest at the middle", () => {
    const b = build(
      obj({ length: 10, form: "raft", beam: 6 }, [
        { id: "p1", make: "pole", at: { along: 0.15 }, size: { height: 3 } },
        { id: "p2", make: "pole", at: { along: 0.85 }, size: { height: 3 } },
        {
          id: "w",
          make: "line",
          from: { on: "p1", where: "top" },
          to: { on: "p2", where: "top" },
          opts: { sag: 0.1 },
        },
      ]),
    );
    const ps = piecesOf(b, "w").sort((p, q) => p.z - q.z);
    expect(ps.length).toBeGreaterThanOrEqual(3);
    // (the built frame runs along z) its ends near the pole tops, its middle lower
    const ys = ps.map((q) => q.y);
    const mid = ys[Math.floor(ys.length / 2)] as number;
    expect(mid).toBeLessThan(Math.min(ys[0] as number, ys[ys.length - 1] as number));
    // (a sag deeper than its level pieces follow as one line is laid shallower and said: asked versus built)
    expect(b.made.get("w")).toMatch(
      /^a line [\d.]+ long of "[^"]+" \(\d+ pieces\), sagging 0\.0\d+ of its span \(the deepest its level pieces follow as one line clear of what is under it; 0\.1 was asked\)$/,
    );
  });

  it("a gentle sag is laid as asked", () => {
    const b = build(
      obj({ length: 10, form: "raft", beam: 6 }, [
        { id: "p1", make: "pole", at: { along: 0.15 }, size: { height: 3 } },
        { id: "p2", make: "pole", at: { along: 0.85 }, size: { height: 3 } },
        { id: "w", make: "line", from: { on: "p1", where: "top" }, to: { on: "p2", where: "top" } },
      ]),
    );
    expect(b.made.get("w")).toMatch(
      /^a line [\d.]+ long of "[^"]+" \(\d+ pieces\), sagging 0\.03 of its span$/,
    );
  });

  it("shrouds from a masthead to the rail, both sides: the kit's ratlines climbing to the mast", () => {
    const b = build(
      obj({ length: 18, form: "deep", beam: 5, raised: [] }, [
        // (bare: on a beam of 5 the net's top reaches the lowest yard, whose furled sail it would pass through)
        { id: "m", make: "mast", at: { along: 0.55 }, size: { height: 12 }, opts: { sails: "none" } },
        {
          id: "s",
          make: "line",
          from: { on: "m", where: "top" },
          to: { on: "m", where: "rim" },
          opts: { side: "both" },
        },
      ]),
    );
    const ps = piecesOf(b, "s");
    expect(ps.length, JSON.stringify(b.unbuilt)).toBeGreaterThan(4);
    expect(new Set(ps.map((q) => q.piece.variant.name))).toEqual(
      new Set([kit.piece("shipShrouds")?.variant.name]),
    );
    expect(ps.filter((q) => q.x < 0).length).toBe(ps.length / 2);
  });

  it("a mooring line to a bollard off the ship reaches past its side", () => {
    // (over the rail: its ends within what a level line hides, lineContinuity.test.ts)
    const b = build(
      obj({ length: 18, form: "deep", beam: 5, raised: [] }, [
        {
          id: "m",
          make: "line",
          from: { along: 0.2, across: 2, height: 1.5 },
          to: { along: 0.1, across: 7, height: 1.2 },
          opts: { sag: 0.1 },
        },
      ]),
    );
    const ps = piecesOf(b, "m");
    expect(ps.length).toBeGreaterThan(0);
    // (the left side is -x in the built frame)
    expect(Math.min(...ps.map((q) => placedBox(q).min.x))).toBeLessThan(-5);
  });

  it("a run no piece fits, or an end that names nothing, builds nothing and says why", () => {
    const rope = kit.piece("rope");
    expect(lineRun({ rope }, { x: 0, y: 1, z: 0 }, { x: 0.3, y: 1, z: 0 }, 0).why).toMatch(
      /under 0\.6 of the rope piece/,
    );
    expect(lineRun({ rope: null }, { x: 0, y: 1, z: 0 }, { x: 4, y: 1, z: 0 }, 0).why).toMatch(
      /no rope piece/,
    );
    const problems = objectProblems(
      obj({ length: 10, form: "raft" }, [
        { id: "l", make: "line", from: { on: "nowhere", where: "top" }, to: { along: 0.5 } },
        { id: "l2", make: "line", from: { on: "hull", where: "top" }, to: { along: 0.5 } },
        { id: "l3", make: "line", from: { along: 0.1 } },
      ]),
    ).map((p) => p.message);
    expect(problems.join("\n")).toMatch(/"nowhere", which is not another part/);
    expect(problems.join("\n")).toMatch(/a shell, which holds no line/);
    expect(problems.join("\n")).toMatch(/part "l3" \(line\) needs to/);
  });
});
