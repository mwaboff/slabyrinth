/**
 * A line is never built through anything its object built (review of PR 15: a guy through its own raft's deck, a line
 * from a fore top to the main mast's foot through a set sail). For every maker, a line is aimed straight through pieces
 * that maker built (level, between two points off the object, at the piece's middle): it is moved or refused, never
 * built through. The test's own check: every piece of the object by its own box at its placed turn, but the line's
 * own and the pieces within 0.4 of its anchors.
 */
import { describe, expect, it } from "vitest";
import type { Placed } from "../../../src/arrange/piece";
import type { ObjectBody, ObjectMake, ObjectPart } from "../../../src/contracts/plan";
import { composedDraft, composedParamsOf, createKit, type Draft } from "../../../src/objects";
import { segmentOf, type Point3 } from "../../../src/objects/makers/line";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { rotateXZ } from "../../../src/util/turn";

const kit = createKit(createPlanRoles(loadPalettes(), 7), "wood_town");
const DEEP: ObjectBody = { length: 22, form: "deep", raised: [] };
const PLANKED: ObjectBody = { length: 22, form: "deep", beam: 6, raised: [] };

/** For every maker, a body and the part to aim through ("line": ropes cross ropes, not aimed at). */
const HOSTS: Readonly<Record<ObjectMake, { body: ObjectBody; part: ObjectPart | null } | null>> = {
  shell: { body: { length: 10, form: "raft", beam: 6 }, part: null },
  mast: {
    body: DEEP,
    part: { id: "x", make: "mast", at: { along: 0.5 }, size: { height: 10 }, opts: { sails: "set" } },
  },
  spar: { body: DEEP, part: { id: "x", make: "spar" } },
  band: { body: PLANKED, part: { id: "x", make: "band" } },
  bay_row: { body: DEEP, part: { id: "x", make: "bay_row", opts: { bay: "guns" } } },
  fitting: { body: DEEP, part: { id: "x", make: "fitting", at: { along: 0.5 }, opts: { hint: "barrel" } } },
  row: { body: DEEP, part: { id: "x", make: "row", opts: { hint: "barrel" } } },
  house: {
    body: DEEP,
    part: { id: "x", make: "house", at: { along: 0.6 }, size: { length: 2, width: 2, height: 2 } },
  },
  pole: { body: DEEP, part: { id: "x", make: "pole", at: { along: 0.5, across: 1 }, size: { height: 4 } } },
  line: null,
};

const draftOf = (body: ObjectBody, parts: ObjectPart[]): Draft =>
  composedDraft(
    composedParamsOf(
      { id: "o", at: [0, 0], heading: 0, body, parts: [{ id: "hull", make: "shell" }, ...parts] },
      "s",
    ),
    kit,
    2,
  );

/** Whether `x` (the built frame) lies inside piece `q`'s own box at its turn, clear of its top and bottom faces. */
function inside(q: Placed, x: Point3): boolean {
  const g = q.piece.variant.geom.size;
  if (x.y <= q.y + 0.05 || x.y >= q.y + g.y - 0.05) return false;
  const r = rotateXZ(x.x - q.x, x.z - q.z, -q.yaw);
  return Math.abs(r.x) <= g.x / 2 && Math.abs(r.z) <= g.z / 2;
}

/** Where a built line passes through a piece of its object (away from its anchors), or null. */
function through(d: Draft, line: string): string | null {
  const rope = d.parts.filter((p) => p.name === line).flatMap((p) => p.pieces);
  const ends = d.anchors?.get(line) ?? [];
  const points = rope.flatMap((q) => {
    const s = segmentOf(q);
    return Array.from({ length: 21 }, (_, i) => ({
      x: s.a.x + ((s.b.x - s.a.x) * i) / 20,
      y: s.a.y + ((s.b.y - s.a.y) * i) / 20,
      z: s.a.z + ((s.b.z - s.a.z) * i) / 20,
    })).filter((x) => ends.every((e) => Math.hypot(x.x - e.x, x.y - e.y, x.z - e.z) > 0.4));
  });
  for (const p of d.parts) {
    if (p.hold === "line") continue;
    for (const q of p.pieces)
      if (points.some((x) => inside(q, x))) return `${p.name} (${q.piece.variant.name ?? "?"})`;
  }
  return null;
}

describe("a line is never built through what its object built", () => {
  for (const [make, host] of Object.entries(HOSTS) as Array<[ObjectMake, (typeof HOSTS)[ObjectMake]]>) {
    if (host === null) continue;
    it(`aimed through what "${make}" built: moved or refused`, () => {
      const parts = host.part ? [host.part] : [];
      const plain = draftOf(host.body, parts);
      // (the pieces that maker built: its part's, or the body's own for the shell; a few spread over them)
      const bare = draftOf(host.body, []);
      const theirs = new Set(bare.parts.map((p) => p.name));
      const own = plain.parts.filter((p) => (host.part ? !theirs.has(p.name) : true));
      const pieces = own.flatMap((p) => p.pieces);
      expect(pieces.length, `${make}: ${plain.parts.map((p) => p.name).join(", ")}`).toBeGreaterThan(0);
      const step = Math.max(1, Math.floor(pieces.length / 6));
      const L = host.body.length;
      let aimed = 0;
      for (let i = 0; i < pieces.length; i += step) {
        const q = pieces[i] as Placed;
        // (the built frame is the body's turned -90: along is its z, across (left +) its -x)
        const along = (q.z + L / 2) / L;
        const across = -q.x;
        const cy = q.y + q.piece.variant.geom.size.y / 2;
        // the height over what is off the object (the deck on its rim), read from a line's anchor first
        const probe = draftOf(host.body, [
          ...parts,
          { id: "l", make: "line", from: { along, across: across - 15 }, to: { along, across: across + 15 } },
        ]);
        const under = probe.anchors?.get("l")?.[0]?.y ?? 0;
        // (a body's own pieces stand at or under its rim: aimed at them from points that low)
        const d = draftOf(host.body, [
          ...parts,
          {
            id: "l",
            make: "line",
            from: { along, across: across - 15, height: cy - under },
            to: { along, across: across + 15, height: cy - under },
            opts: { sag: 0 },
          },
        ]);
        aimed++;
        const built = d.parts.some((p) => p.name === "l" && p.pieces.length > 0);
        if (!built) expect(d.unbuilt?.find((u) => u.part === "l")?.why, make).toMatch(/./);
        else expect(through(d, "l"), `${make} piece ${String(i)}`).toBeNull();
      }
      expect(aimed, make).toBeGreaterThan(0);
    });
  }

  it("a line from the fore top to the main mast's foot through a set sail builds nothing and says why", () => {
    const d = draftOf(DEEP, [
      { id: "main", make: "mast", at: { along: 0.35 }, size: { height: 12 }, opts: { sails: "set" } },
      { id: "fore", make: "mast", at: { along: 0.7 }, size: { height: 10 }, opts: { sails: "set" } },
      { id: "l", make: "line", from: { on: "fore", where: "top" }, to: { on: "main", where: "foot" } },
    ]);
    const built = d.parts.some((p) => p.name === "l" && p.pieces.length > 0);
    if (built) expect(through(d, "l")).toBeNull();
    else expect(d.unbuilt?.find((u) => u.part === "l")?.why).toMatch(/./);
  });

  it("a guy from a pole's top to the raft's own edge is not built down through its deck", () => {
    const d = draftOf({ length: 10, form: "raft", beam: 6 }, [
      { id: "p", make: "pole", at: { along: 0.4 }, size: { height: 5 } },
      { id: "l", make: "line", from: { on: "p", where: "top" }, to: { along: 1.0, height: 0 } },
    ]);
    const built = d.parts.some((p) => p.name === "l" && p.pieces.length > 0);
    if (built) expect(through(d, "l")).toBeNull();
  });
});
