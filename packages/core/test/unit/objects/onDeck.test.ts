/**
 * What can be put on a body (slice 2, classes F, G and H), each proved on uses with nothing in common in theme:
 * a fitting by free words, a row along the side, a house on deck, a mast's rig and its break, and the raft, a body that
 * is all deck. In the built object's frame the stations run along +z (the front up) and the left side is -x.
 */
import { describe, expect, it } from "vitest";
import { placedBox, type Placed } from "../../../src/arrange/piece";
import type { ComposedObject, MapPlan, ObjectBody, ObjectPart } from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit, type BuiltObject } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { objectProblems } from "../../../src/plan/composedObjects";
import { resolvePlan } from "../../../src/resolve";
import { expandObjectSites } from "../../../src/resolve/objectSite";
import { planObjectSpecs, withoutObjects } from "../../../src/resolve/objects";
import { composedLayout, yardsOf } from "../../../src/objects";
import { frontOf, turned } from "../../../src/objects/facing";

const cat = loadPalettes();
const kitOf = (theme: string, generator = 7) => createKit(createPlanRoles(cat, generator), theme);

const obj = (
  body: ObjectBody,
  parts: ObjectPart[],
  condition?: ComposedObject["condition"],
): ComposedObject => ({
  id: "o",
  at: [0, 0],
  heading: 0,
  ...(condition ? { condition } : {}),
  body,
  parts: [{ id: "hull", make: "shell" }, ...parts],
});
const build = (o: ComposedObject, theme: string, generator = 7): BuiltObject =>
  buildObject(composed, composedParamsOf(o, "s"), kitOf(theme, generator));
const piecesOf = (b: BuiltObject, name: string): Placed[] =>
  b.parts.filter((p) => p.name === name).flatMap((p) => p.pieces);
const top = (ps: readonly Placed[]): number => Math.max(...ps.map((q) => placedBox(q).max.y));

describe("a fitting by free words (F)", () => {
  const uses: Array<[string, string, ObjectBody, string]> = [
    ["a carved head on a forest longship", "forest", { length: 16, form: "open" }, "statue"],
    ["a barrel on a town barge", "wood_town", { length: 18, form: "flat" }, "barrel"],
    [
      "a coffin on a city funeral ship",
      "city",
      { length: 20, form: "deep", back: "round", raised: [] },
      "coffin",
    ],
  ];
  for (const [what, theme, body, hint] of uses)
    it(`${what}: the piece its words name, where it was put, and what it became said`, () => {
      const b = build(
        obj(body, [{ id: "thing", make: "fitting", at: { along: 0.7 }, opts: { hint } }]),
        theme,
      );
      const ps = piecesOf(b, "thing");
      expect(ps).toHaveLength(1);
      const q = ps[0] as Placed;
      expect(q.piece.variant.name?.toLowerCase()).toContain(hint);
      // along 0.7 of the length, forward of the middle
      expect(q.z).toBeCloseTo(0.2 * body.length, 5);
      // (a thing with no front is not turned, and says so)
      expect(b.made.get("thing")).toMatch(
        new RegExp(`^"[^"]+" \\([\\d.]+ x [\\d.]+ x [\\d.]+ tiles\\), with no front to face any way$`),
      );
    });

  it("a thing with a front faces from where it stands: out at the rail, forward amidships; a stated facing wins", () => {
    const at = (across: number, facing?: "forward" | "aft" | "out" | "in") =>
      build(
        obj({ length: 24, form: "deep", beam: 6, raised: [] }, [
          {
            id: "gun",
            make: "fitting",
            at: { along: 0.55, across },
            opts: { hint: "cannon", ...(facing ? { facing } : {}) },
          },
        ]),
        "wood_town",
      );
    const front = (b: ReturnType<typeof at>): [number, number] => {
      const q = piecesOf(b, "gun")[0] as Placed;
      const f = frontOf(q.piece);
      if (!f) throw new Error("fixture: the cannon has a front");
      return turned(f, q.yaw) as [number, number];
    };
    // (the built frame: the body runs along z, its left is -x) at the left rail its muzzle points out to the left
    const rail = at(2.2);
    expect(front(rail)[0]).toBeLessThan(-0.9);
    expect(rail.made.get("gun")).toMatch(/facing out \(it stands at the rail\)$/);
    const mid = at(0);
    expect(front(mid)[1]).toBeGreaterThan(0.9);
    expect(mid.made.get("gun")).toMatch(/facing forward \(it stands amidships\)$/);
    const stated = at(2.2, "forward");
    expect(front(stated)[1]).toBeGreaterThan(0.9);
    expect(stated.made.get("gun")).toMatch(/facing forward$/);
  });

  it("words no stock piece's name holds build nothing, and say so", () => {
    const b = build(
      obj({ length: 16, form: "open" }, [
        { id: "s", make: "fitting", at: { along: 0.5 }, opts: { hint: "shield" } },
      ]),
      "forest",
    );
    expect(piecesOf(b, "s")).toEqual([]);
    expect(b.unbuilt.find((u) => u.part === "s")?.why).toContain(
      'no stock piece\'s name holds the words "shield"',
    );
  });

  it("validation keeps a hint to its fields: at.along needed, not with a fitting word, facing only by hint", () => {
    const msgs = (parts: ObjectPart[]): string[] =>
      objectProblems(obj({ length: 16, form: "deep" }, parts)).map((p) => p.message);
    expect(msgs([{ id: "a", make: "fitting", opts: { hint: "barrel" } }]).join()).toContain("needs at");
    expect(
      msgs([
        { id: "a", make: "fitting", at: { along: 0.5 }, opts: { hint: "barrel", fitting: "helm" } },
      ]).join(),
    ).toContain("names both a fitting and a hint");
    expect(msgs([{ id: "a", make: "fitting", opts: { fitting: "helm", facing: "out" } }]).join()).toContain(
      "faces where it belongs",
    );
    expect(
      msgs([{ id: "a", make: "mast", at: { along: 0.5, across: 1 }, size: { height: 9 } }]).join(),
    ).toContain("does not take at.across");
  });
});

describe("a row along the side (F)", () => {
  it("fences along both sides of a town ferry raft: edge to edge by their length, facing out", () => {
    const b = build(
      obj({ length: 10, form: "raft", beam: 6 }, [{ id: "r", make: "row", opts: { hint: "fence" } }]),
      "wood_town",
    );
    const ps = piecesOf(b, "r");
    const left = ps.filter((q) => q.x < 0);
    expect(left.length).toBe(ps.length / 2);
    // as many as the side holds at the fence's own length apart
    const len = Math.max(
      (ps[0] as Placed).piece.variant.geom.size.x,
      (ps[0] as Placed).piece.variant.geom.size.z,
    );
    expect(left.length).toBe(Math.floor((10 - (len + 0.1)) / (len + 0.1)) + 1);
    // each lies along its side (its long extent along z)
    for (const q of ps) {
      const bx = placedBox(q);
      expect(bx.max.z - bx.min.z).toBeGreaterThan(bx.max.x - bx.min.x);
    }
  });

  it("torches hung outside a forest longship's side stand outboard of the hull", () => {
    const b = build(
      obj({ length: 16, form: "open" }, [
        {
          id: "r",
          make: "row",
          opts: { hint: "wall torch", place: "outside" },
          repeat: { count: 3, pitch: 3 },
        },
      ]),
      "forest",
    );
    const ps = piecesOf(b, "r");
    expect(ps).toHaveLength(6);
    const hull = piecesOf(b, "hull");
    for (const q of ps) {
      // outboard of every hull piece at its station
      const near = hull.filter((h) => Math.abs(h.z - q.z) < 0.6 && Math.sign(h.x) === Math.sign(q.x));
      const outer = Math.max(...near.map((h) => Math.abs(h.x)));
      expect(Math.abs(q.x)).toBeGreaterThan(outer - 0.2);
    }
  });

  it("candles along a city ship's rail: one side only when asked, and a short count said", () => {
    const b = build(
      obj({ length: 20, form: "deep", raised: [] }, [
        { id: "r", make: "row", opts: { hint: "candle", side: "left" }, repeat: { count: 12, pitch: 3 } },
      ]),
      "city",
    );
    const ps = piecesOf(b, "r");
    expect(ps.every((q) => q.x < 0)).toBe(true);
    expect(ps.length).toBeLessThan(12);
    expect(b.unbuilt.find((u) => u.part === "r")?.built).toBe(`${String(ps.length)} a side of the 12 asked`);
  });
});

/** A harbour level with one object moored at its quay (generator 7). */
function harbour(o: ComposedObject, theme: string): MapPlan {
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "on-deck",
    title: "on deck",
    kind: "town",
    seed: 31,
    theme,
    entryLevel: "port",
    levels: [
      {
        id: "port",
        name: "Port",
        elevation: 0,
        outline: "rect",
        bounds: { x: 0, y: 0, w: 40, h: 22 },
        base: { type: "ground", material: "dirt" },
        areas: [
          {
            id: "quay",
            kind: "courtyard",
            name: "Quay",
            shape: { type: "rect", x: 0, y: 0, w: 40, h: 5 },
            floor: "flagstone",
            walls: "none",
          },
          {
            id: "sea",
            kind: "courtyard",
            name: "Harbour",
            shape: { type: "rect", x: 0, y: 5, w: 40, h: 17 },
            floor: "water_deep",
            walls: "none",
            floorHeight: -1.5,
          },
        ],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
        objects: [{ ...o, at: [18, 10], heading: 90, boardFrom: "left" }],
      },
    ],
    links: [],
  };
}

describe("a house on deck (F)", () => {
  it("a walled deckhouse on a town barge is a room on the deck's level with a door onto the deck", () => {
    const plan = harbour(
      obj({ length: 18, form: "flat", back: "square" }, [
        { id: "stall", make: "house", at: { along: 0.78 }, size: { length: 2.5, width: 3 } },
      ]),
      "wood_town",
    );
    const r = resolvePlan(plan, cat);
    const site = expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat);
    const lv = site.plan.levels.find((l) => l.areas.some((a) => a.id.endsWith("house-stall")));
    expect(lv).toBeDefined();
    expect(lv?.areas.find((a) => a.id.endsWith("house-stall"))?.kind).toBe("room");
    expect(lv?.openings.some((op) => op.id.endsWith("house-stall~door"))).toBe(true);
    expect(r.issues.find((i) => i.code === "object_part_made")?.message).toContain(
      "a walled house 2.5 x 3, roofed",
    );
  });

  it("a walled house open to the sky is its room, built: no warning that it was built from nothing", () => {
    const plan = harbour(
      obj({ length: 18, form: "flat", back: "square" }, [
        {
          id: "pen",
          make: "house",
          at: { along: 0.78 },
          size: { length: 2.5, width: 3 },
          opts: { roof: "none" },
        },
      ]),
      "wood_town",
    );
    const r = resolvePlan(plan, cat);
    expect(r.issues.filter((i) => i.code === "object_part_unbuilt").map((i) => i.message)).toEqual([]);
    expect(r.issues.find((i) => i.code === "object_part_made")?.message).toContain("open to the sky");
  });

  it("an open canopy over a city funeral ship's waist: four corner posts to its height, the canopy over them", () => {
    const b = build(
      obj({ length: 20, form: "deep", raised: [] }, [
        {
          id: "c",
          make: "house",
          at: { along: 0.4 },
          size: { length: 4, width: 3, height: 2.5 },
          opts: { walls: "open", roof: "canopy" },
        },
      ]),
      "city",
    );
    const ps = piecesOf(b, "c");
    const posts = ps.filter((q) => q.piece.variant.geom.size.y > 1);
    expect(new Set(posts.map((q) => `${q.x.toFixed(2)},${q.z.toFixed(2)}`)).size).toBe(4);
    expect(ps.length).toBeGreaterThan(posts.length);
  });

  it("a walled house asked on a forest raft (no rooms aboard) stands open, and says so", () => {
    const b = build(
      obj({ length: 8, form: "raft" }, [
        { id: "t", make: "house", at: { along: 0.4 }, size: { length: 3, width: 3 } },
      ]),
      "forest",
    );
    expect(piecesOf(b, "t").length).toBeGreaterThan(0);
    expect(b.unbuilt.find((u) => u.part === "t")).toMatchObject({ built: "open on posts, 2 tall" });
  });
});

describe("a mast's rig and its break (G)", () => {
  const mast = (opts: NonNullable<ObjectPart["opts"]>): ObjectPart => ({
    id: "m",
    make: "mast",
    at: { along: 0.5 },
    size: { height: 12 },
    opts,
  });
  const body: ObjectBody = { length: 20, form: "deep", raised: [] };

  it("fore_and_aft: no yards across, a boom and gaff along the body, its set sail along the centre line", () => {
    // (generator 7, `sailShapes`: the sail along the body is "sail", a trapezoid between its boom and gaff)
    const b = build(obj(body, [mast({ rig: "fore_and_aft", sails: "set" })]), "wood_town");
    expect(piecesOf(b, "mast 1 yards")).toEqual([]);
    const boom = piecesOf(b, "mast 1 boom");
    expect(boom.length).toBeGreaterThan(0);
    const z = boom.map((q) => placedBox(q));
    expect(Math.max(...z.map((q) => q.max.z)) - Math.min(...z.map((q) => q.min.z))).toBeGreaterThan(3);
    const sail = piecesOf(b, "mast 1 sail").map((q) => placedBox(q));
    expect(sail.length).toBeGreaterThan(0);
    expect(Math.max(...sail.map((q) => Math.abs(q.max.x + q.min.x) / 2))).toBeLessThan(0.5);
  });

  it("panel: a battened sail along the body beside its mast, from headroom over the deck to 0.75 of the mast", () => {
    // (the battens across of generator 6; generator 7, `sailShapes`, hangs the sail along the body on its battens)
    const battens = yardsOf(12, 5, "panel");
    expect(battens.map((y) => y.y.toFixed(1))).toEqual(["3.0", "4.4", "5.8", "7.2", "8.6", "10.0"]);
    expect(yardsOf(12, 5, "square")).toHaveLength(3);
    const b = build(obj(body, [mast({ rig: "panel", sails: "set" })]), "city");
    expect(piecesOf(b, "mast 1 yards")).toEqual([]);
    const sail = piecesOf(b, "mast 1 sail").map((q) => placedBox(q));
    expect(sail.length).toBeGreaterThan(0);
    const foot = Math.min(...piecesOf(b, "mast 1").map((q) => q.y));
    expect(Math.max(...sail.map((q) => q.max.y)) - foot).toBeLessThanOrEqual(0.75 * 12 + 0.05);
    expect(Math.min(...sail.map((q) => q.min.y)) - foot).toBeGreaterThanOrEqual(2);
    // along the body, beside the mast (off the centre line by its half girth), a batten over every row
    expect(Math.max(...sail.map((q) => q.max.z)) - Math.min(...sail.map((q) => q.min.z))).toBeGreaterThan(2);
    const battenRows = new Set(piecesOf(b, "mast 1 boom").map((q) => q.y.toFixed(2)));
    expect(battenRows.size).toBeGreaterThanOrEqual(3);
  });

  it("bare: the mast alone", () => {
    const b = build(obj(body, [mast({ rig: "bare", sails: "set" })]), "forest");
    expect(piecesOf(b, "mast 1")).not.toEqual([]);
    expect([...piecesOf(b, "mast 1 yards"), ...piecesOf(b, "mast 1 sails")]).toEqual([]);
  });

  it("a stated break stands the mast to it, on a new body too; a derelict body's masts each break at their own height", () => {
    const whole = top(piecesOf(build(obj(body, [mast({})]), "wood_town"), "mast 1"));
    const broken = top(piecesOf(build(obj(body, [mast({ broken: 0.3 })]), "wood_town"), "mast 1"));
    expect(broken).toBeLessThan(whole - 0.5 * 12 + 1);
    const two = obj(
      { length: 24, form: "deep" },
      [
        { id: "a", make: "mast", at: { along: 0.55 }, size: { height: 16 } },
        { id: "b", make: "mast", at: { along: 0.78 }, size: { height: 16 } },
        { id: "c", make: "mast", at: { along: 0.3 }, size: { height: 16 } },
      ],
      "derelict",
    );
    const breaks = (g: number): Array<number | null> =>
      composedLayout(composedParamsOf(two, "s"), kitOf("wood_town", g)).masts.map((m) => m.broken);
    // generator 7 (`mastsOwnBreak`): each its own, within 0.35..0.65; generator 6 (frozen): all at half
    const own = breaks(7);
    expect(new Set(own).size).toBe(3);
    for (const k of own) {
      expect(k).toBeGreaterThanOrEqual(0.35);
      expect(k).toBeLessThanOrEqual(0.65);
    }
    expect(breaks(6)).toEqual([0.5, 0.5, 0.5]);
  });
});

describe("a raft, a body that is all deck (H)", () => {
  const rafts: Array<[string, string, ObjectBody]> = [
    ["a forest river raft", "forest", { length: 8, form: "raft" }],
    ["a town cable ferry", "wood_town", { length: 10, form: "raft", beam: 6 }],
    ["a cave raft", "cave", { length: 6, form: "raft" }],
  ];
  for (const [what, theme, body] of rafts)
    it(`${what}: planks across log floats, square at both ends, no rail, no stem or keel`, () => {
      const b = build(obj(body, []), theme);
      const names = b.parts.map((p) => p.name);
      expect(names).toEqual(expect.arrayContaining(["floats", "decks"]));
      expect(
        names.filter((n) => ["stem", "sternpost", "keel", "cap rail", "bulwark rail"].includes(n)),
      ).toEqual([]);
      const deck = piecesOf(b, "decks").map((q) => placedBox(q));
      const floats = piecesOf(b, "floats").map((q) => placedBox(q));
      // the deck's planks lie on the floats: their bottoms at the floats' tops
      expect(Math.min(...deck.map((q) => q.min.y))).toBeCloseTo(Math.max(...floats.map((q) => q.max.y)), 1);
      // square: as wide at both ends as in the middle (the default beam 0.6 of the length)
      const w = (z: number): number => {
        const at = deck.filter((q) => q.min.z <= z && q.max.z >= z);
        return Math.max(...at.map((q) => q.max.x)) - Math.min(...at.map((q) => q.min.x));
      };
      const beam = body.beam ?? 0.6 * body.length;
      for (const z of [-0.45 * body.length, 0, 0.45 * body.length]) expect(w(z)).toBeGreaterThan(beam - 0.4);
    });

  it("has no raised decks or storeys to give", () => {
    const msgs = objectProblems(
      obj({ length: 8, form: "raft", raised: ["back"], storeys: [{ use: "hold" }] }, []),
    ).map((p) => p.message);
    expect(msgs.join()).toContain("a raft has only its platform");
    expect(msgs.join()).toContain("a raft has no storeys inside it");
  });

  it("floats on the harbour as a whole object, its things built and reported", () => {
    const r = resolvePlan(
      harbour(
        obj({ length: 8, form: "raft" }, [
          { id: "fire", make: "fitting", at: { along: 0.7 }, opts: { hint: "campfire" } },
        ]),
        "forest",
      ),
      cat,
    );
    expect(r.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(r.issues.find((i) => i.code === "object_part_made")?.message).toMatch(
      /part "fire" became "[^"]*Campfire[^"]*"/i,
    );
  });
});
