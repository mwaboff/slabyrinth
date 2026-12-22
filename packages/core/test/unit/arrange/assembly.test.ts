/**
 * The assembly expander (arrange/assembly.ts) on synthetic piece snapshots: every operator's copies, the end rules
 * (a length or height filled flush, a tile run fitted to its module, a closed ring's count raised), turns (a tile
 * turned off a quarter turn refuses the part that turned it), tiles on the game's grid with their moves logged, groups
 * and roles, nesting, limits, and a placement's origin moved to the grid.
 */
import { describe, expect, it } from "vitest";
import type { Assembly, AssemblyPart, AssemblyPiece } from "../../../src/contracts/plan";
import { PLAN_LIMITS } from "../../../src/contracts/plan";
import {
  expandAssembly,
  placementOrigin,
  expansionHoldsTile,
  type AssemblyExpansion,
  type AssemblyLibrary,
  type Placed,
} from "../../../src/arrange";
import { TILE_STEP_ACROSS, TILE_STEP_UP } from "../../../src/util/tileGrid";
import { turnedHalfExtents } from "../../../src/util/turn";

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A piece snapshot: a tile (min-corner) or a prop (centre), of collider size x by y by z. */
function snap(
  n: number,
  kind: "tile" | "prop",
  x: number,
  y: number,
  z: number,
  more: Partial<AssemblyPiece> = {},
): AssemblyPiece {
  return {
    id: uuid(n),
    name: `piece ${n}`,
    kind,
    size: { x, y, z },
    originAt: kind === "tile" ? "minCorner" : "center",
    boundsCenter: { x: 0, y: y / 2, z: 0 },
    ...more,
  };
}

const PLANK = snap(1, "prop", 1, 0.2, 0.2); // a long thin prop
const POST = snap(2, "prop", 0.2, 2, 0.2);
const BLOCK = snap(3, "tile", 1, 1, 1); // a 1 x 1 x 1 tile
const WALL = snap(4, "tile", 1, 2, 0.5, { kit: "wallkit" }); // a wall tile 1 long, 2 tall, 0.5 deep
const HALF_WALL = snap(5, "tile", 0.5, 2, 0.5, { kit: "wallkit" }); // its kit's shorter piece
const PANEL = snap(6, "prop", 1, 1, 0.1);
const RAMP = snap(7, "prop", 1, 0.5, 0.5, {
  ends: {
    E: { lo: 0, hi: 0.5, across: [-0.25, 0.25] },
    W: { lo: 0, hi: 0.05, across: [-0.25, 0.25] },
    slope: 0.45,
  },
});

const TABLE: Record<string, AssemblyPiece> = Object.fromEntries(
  [PLANK, POST, BLOCK, WALL, HALF_WALL, PANEL, RAMP].map((p) => [p.id, p]),
);
const KEYS = {
  plank: PLANK.id,
  post: POST.id,
  block: BLOCK.id,
  wall: WALL.id,
  half: HALF_WALL.id,
  panel: PANEL.id,
  ramp: RAMP.id,
};

const design = (id: string, parts: AssemblyPart[], pieces: Record<string, string> = KEYS): Assembly => ({
  id,
  name: id,
  pieces,
  parts,
});
const lib = (...assemblies: Assembly[]): AssemblyLibrary => ({ assemblies, pieces: TABLE });
const expand = (parts: AssemblyPart[], ...others: Assembly[]): AssemblyExpansion =>
  expandAssembly("thing", lib(design("thing", parts), ...others));

const r = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const at = (e: AssemblyExpansion): Array<[number, number, number, number]> =>
  e.pieces.map((p) => [r(p.x), r(p.y), r(p.z), p.yaw]);
const tileCorner = (p: Placed): [number, number, number] => {
  const s = p.piece.variant.geom.size;
  const h = turnedHalfExtents(s.x, s.z, p.yaw);
  return [r(p.x - h.x), r(p.y), r(p.z - h.z)];
};
const onGrid = (p: Placed): boolean => {
  const [x, y, z] = tileCorner(p);
  const whole = (v: number, step: number): boolean => Math.abs(v / step - Math.round(v / step)) < 1e-6;
  return (
    whole(x, TILE_STEP_ACROSS) && whole(y, TILE_STEP_UP) && whole(z, TILE_STEP_ACROSS) && p.yaw % 90 === 0
  );
};

describe("one piece", () => {
  it("stands where it is written, turned, in its part's group", () => {
    const e = expand([{ id: "beam", piece: "plank", at: [1, 0.5, -2], turn: 30 }]);
    expect(e.problems).toEqual([]);
    expect(at(e)).toEqual([[1, 0.5, -2, 30]]);
    expect(e.pieces[0]?.group).toEqual({ path: "/parts/0", role: "part" });
    expect(e.pieces[0]?.piece.palette).toBe("");
    expect(e.pieces[0]?.piece.variant.uuid).toBe(PLANK.id);
  });

  it("a turn off the 15° grid is refused, naming the part", () => {
    const e = expand([{ id: "beam", piece: "plank", at: [0, 0, 0], turn: 20 }]);
    expect(e.pieces).toEqual([]);
    expect(e.problems.map((p) => [p.assembly, p.path])).toEqual([["thing", "/parts/0"]]);
    expect(e.problems[0]?.message).toMatch(/part "beam": turn 20° is not a multiple of 15/);
  });

  it("a tile turned off a quarter turn is refused, naming the part and the fix", () => {
    const e = expand([{ id: "corner", piece: "block", at: [0.5, 0, 0.5], turn: 30 }]);
    expect(e.pieces).toEqual([]);
    expect(e.problems).toHaveLength(1);
    // (the signed refusal, 02-contract-text §3.7)
    expect(e.problems[0]?.message).toBe('part "corner": block is a tile and turns only in quarter turns.');
    expect(e.problems[0]?.hint).toBe(
      "Use a prop of the same shape (find_pieces like:00000000 kind:prop) or the kit's own curved piece.",
    );
  });

  it("an unknown key is refused with the keys there are", () => {
    const e = expand([{ piece: "nope", at: [0, 0, 0] }]);
    expect(e.problems[0]?.message).toMatch(/part \/parts\/0: names piece "nope"/);
    expect(e.problems[0]?.hint).toMatch(/plank, post, block/);
  });
});

describe("tiles on the game's grid", () => {
  it("a tile written off the grid is moved to where the game draws it, and the move is logged", () => {
    // a 1 x 1 tile centred at 0.25 / 0.3: its corner at -0.25 / -0.2, drawn at 0 / 0 (x: a half step goes even)
    const e = expand([{ id: "cube", piece: "block", at: [0.25, 0.1, 0.3] }]);
    expect(e.problems).toEqual([]);
    const p = e.pieces[0] as Placed;
    expect(onGrid(p)).toBe(true);
    expect(tileCorner(p)).toEqual([0, 0, 0]);
    expect(e.moves).toEqual([{ part: 'part "cube"', tiles: 1, by: [0.25, -0.1, 0.2] }]);
  });

  it("a part's props move with its tiles by the one vector", () => {
    const e = expand([
      {
        op: "group",
        id: "seat",
        at: [0.25, 0, 0],
        parts: [
          { piece: "block", at: [0.5, 0, 0.5] },
          { piece: "post", at: [0.5, 1, 0.5] },
        ],
      },
    ]);
    expect(e.problems).toEqual([]);
    expect(at(e)).toEqual([
      [0.5, 0, 0.5, 0],
      [0.5, 1, 0.5, 0],
    ]);
    expect(e.moves).toEqual([{ part: 'part "seat"', tiles: 1, by: [-0.25, 0, 0] }]);
  });

  it("a tile on the grid is not moved", () => {
    const e = expand([{ piece: "wall", at: [0.5, 0, 0.25] }]);
    expect(e.moves).toEqual([]);
    expect(onGrid(e.pieces[0] as Placed)).toBe(true);
  });
});

describe("run", () => {
  it("by count: copies moved by the step", () => {
    const e = expand([
      { op: "run", step: [0, 0, 2], count: 3, role: "apart", parts: [{ piece: "post", at: [0, 0, 0] }] },
    ]);
    expect(at(e)).toEqual([
      [0, 0, 0, 0],
      [0, 0, 2, 0],
      [0, 0, 4, 0],
    ]);
    expect(e.notes).toEqual([]);
  });

  it("props whose copies would not touch get the step shortened, and it is said", () => {
    // a plank 1 long, 0.2 across: the joint overlap is 0.05, so the step is at most 0.95
    const e = expand([
      { op: "run", id: "rail", step: [1.2, 0, 0], count: 3, parts: [{ piece: "plank", at: [0, 0, 0] }] },
    ]);
    expect(at(e).map((p) => p[0])).toEqual([0, 0.95, 1.9]);
    expect(e.notes).toEqual([expect.stringMatching(/^part "rail": step 1.2 → 0.95, so the copies touch/)]);
  });

  it("an apart or resting run keeps its step; an open one is still joined (it keeps its connection checks)", () => {
    for (const extra of [{ role: "apart" as const }, { role: "rests" as const }]) {
      const e = expand([
        { op: "run", step: [2, 0, 0], count: 2, ...extra, parts: [{ piece: "post", at: [0, 0, 0] }] },
      ]);
      expect(at(e).map((p) => p[0])).toEqual([0, 2]);
    }
    // a post 0.2 across: its copies meet with the joint overlap of 0.05
    const open = expand([
      { op: "run", step: [2, 0, 0], count: 2, open: true, parts: [{ piece: "post", at: [0, 0, 0] }] },
    ]);
    expect(at(open).map((p) => p[0])).toEqual([0, 0.15]);
    expect(open.notes).toHaveLength(1);
  });

  it("one copy has nothing to touch: its step is not shortened or said", () => {
    const e = expand([{ op: "run", step: [3, 0, 0], count: 1, parts: [{ piece: "plank", at: [0, 0, 0] }] }]);
    expect(e.notes).toEqual([]);
  });

  it("a design fanned through nested uses is refused at the piece limit in milliseconds, never built out", () => {
    // four designs, each using the next twelve times, onto a run of 1000 posts: 1.7 million pieces if built out
    const designs = [
      design("f4", [
        { op: "run", step: [0, 0, 1], count: 1000, role: "apart", parts: [{ piece: "post", at: [0, 0, 0] }] },
      ]),
      ...["f3", "f2", "f1"].map((id, i) =>
        design(
          id,
          Array.from({ length: 12 }, (_, k) => ({
            op: "use" as const,
            assembly: `f${4 - i}`,
            at: [k, 0, 0] as const,
          })),
        ),
      ),
    ];
    const library = lib(...designs);
    const start = performance.now();
    const all = designs.map((d) => expandAssembly(d.id, library));
    expect(performance.now() - start).toBeLessThan(500);
    expect(all.every((e) => e.pieces.length <= PLAN_LIMITS.piecesPerAssembly)).toBe(true);
    expect(all[0]?.problems).toEqual([]);
    const f3 = all[1]?.problems.map((p) => p.message) ?? [];
    expect(f3).toEqual([expect.stringMatching(/the pieces reach 2000 here, past the limit of 1024/)]);
    expect(all[3]?.problems.map((p) => p.message)).toContainEqual(
      expect.stringMatching(/uses "f2", which cannot be built/),
    );
  });

  it("props fill a length with the last copy flush with its end", () => {
    const e = expand([
      { op: "run", step: [0.95, 0, 0], length: 3.3, parts: [{ piece: "plank", at: [0, 0, 0] }] },
    ]);
    const xs = at(e).map((p) => p[0]);
    expect(xs).toEqual([0, 0.95, 1.9, 2.3]);
    // the far end of the last copy is the length from the first copy's near side
    expect(r((xs.at(-1) ?? 0) + 0.5 - -0.5)).toBe(3.3);
    expect(e.pieces.every((p) => p.group?.role === "member")).toBe(true);
  });

  it("a tile's written step is replaced by its module, and said", () => {
    const e = expand([
      {
        op: "run",
        id: "course",
        step: [1.2, 0, 0],
        count: 3,
        parts: [{ piece: "wall", at: [0.5, 0, 0.25] }],
      },
    ]);
    expect(at(e).map((p) => p[0])).toEqual([0.5, 1.5, 2.5]);
    expect(e.notes).toEqual([
      'part "course": step [1.2, 0, 0] → [1, 0, 0], the module of its tiles, so they touch',
    ]);
    expect(e.pieces.every(onGrid)).toBe(true);
  });

  it("a tile run's length is fitted to whole modules, a half-module tie shorter, and said", () => {
    const e = expand([
      {
        op: "run",
        id: "course",
        step: [1, 0, 0],
        length: 7.3,
        parts: [{ piece: "block", at: [0.5, 0, 0.5] }],
      },
    ]);
    expect(e.pieces).toHaveLength(7);
    expect(e.notes).toEqual(['part "course": length 7.3 → 7 to fit the module of block (1).']);
    const tie = expand([
      { op: "run", step: [1, 0, 0], length: 4.5, parts: [{ piece: "block", at: [0.5, 0, 0.5] }] },
    ]);
    expect(tie.pieces).toHaveLength(4);
    const up = expand([
      { op: "run", step: [1, 0, 0], length: 4.7, parts: [{ piece: "block", at: [0.5, 0, 0.5] }] },
    ]);
    expect(up.pieces).toHaveLength(5);
  });

  it("a tile run ends in its kit's shorter piece of the same profile where the plan holds one", () => {
    const e = expand([
      {
        op: "run",
        id: "course",
        step: [1, 0, 0],
        length: 3.5,
        parts: [{ piece: "wall", at: [0.5, 0, 0.25] }],
      },
    ]);
    expect(e.pieces.map((p) => p.piece.variant.uuid)).toEqual([WALL.id, WALL.id, WALL.id, HALF_WALL.id]);
    expect(at(e).map((p) => p[0])).toEqual([0.5, 1.5, 2.5, 3.25]);
    expect(e.pieces.every(onGrid)).toBe(true);
    expect(e.notes).toEqual([
      expect.stringMatching(/^part "course": ends in half, the kit's shorter piece\.$/),
    ]);
  });

  it("neither count nor length is refused", () => {
    const e = expand([{ op: "run", step: [1, 0, 0], parts: [{ piece: "post", at: [0, 0, 0] }] }]);
    expect(e.problems[0]?.message).toMatch(/neither count nor length/);
  });
});

describe("stack", () => {
  it("props fill a height, the last course flush with the top", () => {
    const e = expand([{ op: "stack", rise: 0.9, height: 3, parts: [{ piece: "panel", at: [0, 0, 0] }] }]);
    const ys = at(e).map((p) => p[1]);
    expect(ys).toEqual([0, 0.9, 1.8, 2]);
    expect(r((ys.at(-1) ?? 0) + 1)).toBe(3);
    expect(e.pieces.every((p) => p.group?.role === "surface")).toBe(true);
  });

  it("tile courses rise by their collider height, and a height is fitted to whole courses", () => {
    const e = expand([
      { op: "stack", id: "wallup", rise: 1.5, height: 5, parts: [{ piece: "wall", at: [0.5, 0, 0.25] }] },
    ]);
    expect(at(e).map((p) => p[1])).toEqual([0, 2]);
    expect(e.notes).toEqual([
      'part "wallup": rise 1.5 → 2, the height of its tiles, so the courses touch',
      'part "wallup": height 5 → 4 to fit the module of wall (2).',
    ]);
  });
});

describe("grid", () => {
  it("counts across x and z, a field of modules that rests", () => {
    const e = expand([
      { op: "grid", step: [1, 2], counts: [3, 2], parts: [{ piece: "post", at: [0, 0, 0] }] },
    ]);
    expect(e.pieces).toHaveLength(6);
    expect(at(e).map((p) => [p[0], p[2]])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [0, 2],
      [1, 2],
      [2, 2],
    ]);
    expect(e.pieces.every((p) => p.group?.role === "rests")).toBe(true);
  });

  it("tiles lie at their module", () => {
    const e = expand([
      { op: "grid", step: [1.5, 1.5], counts: [2, 2], parts: [{ piece: "block", at: [0.5, 0, 0.5] }] },
    ]);
    expect(at(e).map((p) => [p[0], p[2]])).toEqual([
      [0.5, 0.5],
      [1.5, 0.5],
      [0.5, 1.5],
      [1.5, 1.5],
    ]);
  });
});

describe("ring", () => {
  it("count round, each copy turned to face out", () => {
    // a panel south of the centre faces out as written; round 4: east (yaw 90 from the frame's front), north, west
    const e = expand([{ op: "ring", centre: [0, 0], count: 4, parts: [{ piece: "panel", at: [0, 0, -2] }] }]);
    expect(at(e)).toEqual([
      [0, 0, -2, 0],
      [-2, 0, 0, 90],
      [0, 0, 2, 180],
      [2, 0, 0, 270],
    ]);
  });

  it("face keep only moves the copies", () => {
    const e = expand([
      { op: "ring", centre: [0, 0], every: 90, face: "keep", parts: [{ piece: "panel", at: [0, 0, -2] }] },
    ]);
    expect(e.pieces.map((p) => p.yaw)).toEqual([0, 0, 0, 0]);
  });

  it("a step off the 15° grid is refused (a ring of 7, every 25)", () => {
    const seven = expand([
      { op: "ring", id: "r7", centre: [0, 0], count: 7, parts: [{ piece: "panel", at: [0, 0, -2] }] },
    ]);
    expect(seven.problems[0]?.message).toMatch(
      /part "r7": 7 copies round are 51.43° apart, not a multiple of 15/,
    );
    const odd = expand([
      { op: "ring", centre: [0, 0], every: 25, parts: [{ piece: "panel", at: [0, 0, -2] }] },
    ]);
    expect(odd.problems[0]?.message).toMatch(/every 25° is not a multiple of 15/);
  });

  it("closed raises the count until neighbours overlap, and says so", () => {
    // a panel 1 wide at radius 2: 2·2·sin(180°/n) ≤ 1 − 0.05 needs n = 24 of the counts a ring can have
    const e = expand([
      {
        op: "ring",
        id: "drum",
        centre: [0, 0],
        count: 4,
        closed: true,
        parts: [{ piece: "panel", at: [0, 0, -2] }],
      },
    ]);
    expect(e.pieces).toHaveLength(24);
    expect(e.notes).toEqual(['part "drum": count 4 → 24, so neighbours overlap']);
    expect(e.pieces.every((p) => p.group?.role === "surface")).toBe(true);
    const near = expand([
      { op: "ring", centre: [0, 0], count: 4, closed: true, parts: [{ piece: "panel", at: [0, 0, -0.5] }] },
    ]);
    expect(near.pieces).toHaveLength(4);
  });

  it("tiles turned by a ring off the quarter turns refuse the ring", () => {
    const e = expand([
      { op: "ring", id: "round", centre: [0, 0], every: 45, parts: [{ piece: "block", at: [0.5, 0, -2] }] },
    ]);
    expect(e.pieces).toEqual([]);
    expect(e.problems[0]?.message).toBe('part "round": block is a tile and turns only in quarter turns.');
    const quarter = expand([
      { op: "ring", centre: [0, 0], every: 90, parts: [{ piece: "block", at: [0, 0, -2] }] },
    ]);
    expect(quarter.problems).toEqual([]);
    expect(quarter.pieces.every(onGrid)).toBe(true);
  });
});

/** Each group of an expansion with its role and how many pieces it holds, sorted by path. */
const groups = (e: AssemblyExpansion): Array<[string, string, number]> => {
  const by = new Map<string, [string, string, number]>();
  for (const p of e.pieces) {
    const g = p.group;
    if (!g) continue;
    const had = by.get(g.path);
    if (had) had[2]++;
    else by.set(g.path, [g.path, g.role, 1]);
  }
  return [...by.values()].sort((a, b) => a[0].localeCompare(b[0]));
};

describe("which group a copied piece belongs to", () => {
  it("a run's own copies of single pieces are one whole (its member chain)", () => {
    const e = expand([
      { op: "run", step: [0.95, 0, 0], count: 3, role: "member", parts: [{ piece: "plank", at: [0, 0, 0] }] },
    ]);
    expect(groups(e)).toEqual([["/parts/0", "member", 3]]);
  });

  it("copies an operator makes of a member are separate members: two rails in a grid", () => {
    const e = expand([
      {
        op: "grid",
        step: [1, 3],
        counts: [1, 2],
        parts: [
          {
            op: "run",
            step: [0.95, 0, 0],
            count: 3,
            role: "member",
            parts: [{ piece: "plank", at: [0, 0, 0] }],
          },
        ],
      },
    ]);
    expect(groups(e)).toEqual([
      ["/parts/0/parts/0#0", "member", 3],
      ["/parts/0/parts/0#1", "member", 3],
    ]);
  });

  it("a run with no written role over a group is a container: N copies of the group, each its own part", () => {
    const e = expand([
      {
        op: "run",
        step: [2, 0, 0],
        length: 6,
        parts: [
          {
            op: "group",
            parts: [
              { piece: "plank", at: [0, 2, 0] },
              { piece: "post", at: [0, 0, 0] },
            ],
          },
        ],
      },
    ]);
    const gs = groups(e);
    expect(gs.every(([, role, n]) => role === "part" && n === 2)).toBe(true);
    expect(gs.length).toBe(e.pieces.length / 2);
  });

  it("a mirror of a member is two members", () => {
    const e = expand([
      {
        op: "mirror",
        axis: "x",
        line: 0,
        parts: [{ op: "run", step: [0.95, 0, 0], length: 3, parts: [{ piece: "plank", at: [1, 0, 0] }] }],
      },
    ]);
    expect(groups(e).map(([path, role]) => [path, role])).toEqual([
      ["/parts/0/parts/0#0", "member"],
      ["/parts/0/parts/0#1", "member"],
    ]);
  });

  it("a ring of stated surfaces is one surface per copy; a ring's own copies of pieces are one surface", () => {
    const own = expand([
      { op: "ring", centre: [0, 0], count: 4, closed: true, parts: [{ piece: "panel", at: [0, 0, -0.5] }] },
    ]);
    expect(groups(own).map(([path, role]) => [path, role])).toEqual([["/parts/0", "surface"]]);
    const of = expand([
      {
        op: "ring",
        centre: [0, 0],
        count: 4,
        parts: [{ op: "group", role: "surface", parts: [{ piece: "panel", at: [0, 0, -2] }] }],
      },
    ]);
    expect(groups(of).map(([path]) => path)).toEqual([
      "/parts/0/parts/0#0",
      "/parts/0/parts/0#1",
      "/parts/0/parts/0#2",
      "/parts/0/parts/0#3",
    ]);
  });

  it("a stack whose author wrote a role is the whole over parts with default roles; one with none keeps them", () => {
    const course = {
      op: "run" as const,
      step: [1, 0, 0] as const,
      length: 3,
      parts: [{ piece: "wall", at: [0.5, 0, 0.25] as const }],
    };
    const wall = expand([{ op: "stack", rise: 2, count: 2, role: "surface", parts: [course] }]);
    expect(groups(wall)).toEqual([["/parts/0", "surface", 6]]);
    const courses = expand([{ op: "stack", rise: 2, count: 2, parts: [course] }]);
    expect(groups(courses)).toEqual([
      ["/parts/0/parts/0#0", "member", 3],
      ["/parts/0/parts/0#1", "member", 3],
    ]);
    // a role written on a part below a copier with a written role stands
    const stated = expand([
      { op: "stack", rise: 2, count: 2, role: "surface", parts: [{ ...course, role: "member" as const }] },
    ]);
    expect(groups(stated).map(([, role]) => role)).toEqual(["member", "member"]);
  });
});

describe("mirror, group, use", () => {
  it("mirror adds a reflected copy, each piece turned to point the reflected way", () => {
    const e = expand([
      { op: "mirror", axis: "x", line: 0, parts: [{ piece: "plank", at: [2, 0, 1], turn: 30 }] },
    ]);
    expect(at(e)).toEqual([
      [2, 0, 1, 30],
      [-2, 0, 1, 150],
    ]);
    const z = expand([
      { op: "mirror", axis: "z", line: 1, parts: [{ piece: "plank", at: [2, 0, 3], turn: 30 }] },
    ]);
    expect(at(z)[1]).toEqual([2, 0, -1, 150]);
    const own = expand([
      {
        op: "mirror",
        axis: "x",
        line: 0,
        pieceAxis: "z",
        parts: [{ piece: "plank", at: [2, 0, 1], turn: 30 }],
      },
    ]);
    expect(at(own)[1]).toEqual([-2, 0, 1, 330]);
  });

  it("group turns its parts about its origin and moves them", () => {
    const e = expand([{ op: "group", at: [5, 1, 0], turn: 90, parts: [{ piece: "plank", at: [1, 0, 0] }] }]);
    expect(at(e)).toEqual([[5, 1, -1, 90]]);
  });

  it("a group turning a tile off a quarter turn is refused, naming the group", () => {
    const e = expand([
      { op: "group", id: "slant", turn: 45, parts: [{ piece: "block", at: [0.5, 0, 0.5] }] },
    ]);
    expect(e.problems).toHaveLength(1);
    expect(e.problems[0]?.message).toBe('part "slant": block is a tile and turns only in quarter turns.');
  });

  it("use places another assembly, its own groups kept under the use's path", () => {
    const leg = design("leg", [
      { op: "run", step: [0, 0, 1], count: 2, role: "apart", parts: [{ piece: "post", at: [0, 0, 0] }] },
    ]);
    const e = expand([{ op: "use", assembly: "leg", at: [3, 0, 0], turn: 90 }], leg);
    expect(e.problems).toEqual([]);
    expect(at(e)).toEqual([
      [3, 0, 0, 90],
      [4, 0, 0, 90],
    ]);
    expect(e.pieces[0]?.group).toEqual({ path: "/parts/0/leg/parts/0", role: "apart" });
  });

  it("a cycle, too deep a nesting and an unknown assembly are refused", () => {
    const a = design("a", [{ op: "use", assembly: "b" }]);
    const b = design("b", [{ op: "use", assembly: "a" }]);
    expect(expandAssembly("a", lib(a, b)).problems[0]?.message).toMatch(/leads back to itself \(a → b → a\)/);
    // d1 uses d2 uses d3 uses d4 uses d5: from d2, three nestings (the limit); from d1, four
    const chain = ["d1", "d2", "d3", "d4", "d5"].map((id, i, all) =>
      design(
        id,
        i < all.length - 1 ? [{ op: "use", assembly: all[i + 1] ?? "" }] : [{ piece: "post", at: [0, 0, 0] }],
      ),
    );
    expect(expandAssembly("d2", lib(...chain)).problems).toEqual([]);
    expect(expandAssembly("d1", lib(...chain)).problems[0]?.message).toMatch(/nests assemblies 4 deep/);
    expect(expand([{ op: "use", assembly: "ghost" }]).problems[0]?.message).toMatch(/uses assembly "ghost"/);
  });
});

describe("along", () => {
  it("props end to end round a closed level path, overlapping, every stretch covered", () => {
    const e = expand([
      {
        op: "along",
        piece: "plank",
        path: [
          [0, 0],
          [3, 0],
          [3, 3],
          [0, 3],
        ],
        closed: true,
        y: 1,
      },
    ]);
    expect(e.problems).toEqual([]);
    expect(e.pieces.length).toBeGreaterThanOrEqual(12);
    expect(e.pieces.every((p) => p.y === 1)).toBe(true);
    expect(e.pieces.every((p) => p.group?.role === "member")).toBe(true);
  });

  it("an open path's ends sink into what they meet by the joint overlap", () => {
    const e = expand([
      {
        op: "along",
        piece: "plank",
        path: [
          [0, 0],
          [2, 0],
        ],
      },
    ]);
    const xs = e.pieces.map((p) => p.x);
    expect(r(Math.min(...xs) - 0.5)).toBe(-0.05);
    expect(r(Math.max(...xs) + 0.5)).toBe(2.05);
  });

  it("tiles along a stretch at a slant are refused; along a quarter turn they are fitted to their module", () => {
    const slant = expand([
      {
        op: "along",
        id: "edge",
        piece: "block",
        path: [
          [0, 0],
          [2, 2],
        ],
      },
    ]);
    expect(slant.problems[0]?.message).toBe('part "edge": block is a tile and turns only in quarter turns.');
    const straight = expand([
      {
        op: "along",
        id: "edge",
        piece: "block",
        path: [
          [0, 0],
          [3.3, 0],
        ],
      },
    ]);
    expect(straight.pieces).toHaveLength(3);
    expect(straight.notes).toEqual(['part "edge": length 3.3 → 3 to fit the module of block (1).']);
    expect(straight.pieces.every(onGrid)).toBe(true);
  });

  it("a rising stretch takes the slope piece along its own slope when it is within 5°, else level pieces stepped", () => {
    // the ramp rises 0.45 a tile (24.2°); the stretch rises 0.9 over 2 (24.2°)
    const sloped = expand([
      {
        op: "along",
        id: "climb",
        piece: "plank",
        slope: "ramp",
        path: [
          [0, 0, 0],
          [2, 0.9, 0],
        ],
      },
    ]);
    expect(sloped.problems).toEqual([]);
    expect(sloped.pieces.every((p) => p.piece.variant.uuid === RAMP.id)).toBe(true);
    expect(sloped.notes).toEqual(['part "climb": stretch 1 rises on its slope piece along its own slope']);
    // (steeper than its slope piece, up to generator 8; generator 9's lines: assemblyChain.test.ts)
    const climb = (to: [number, number, number]): AssemblyExpansion =>
      expandAssembly("thing", {
        ...lib(
          design("thing", [
            { op: "along", id: "climb", piece: "plank", slope: "ramp", path: [[0, 0, 0], to] },
          ]),
        ),
        slopeLines: false,
      });
    expect(climb([0, 2, 0]).problems).toHaveLength(1);
    const steep = climb([2, 2, 0]);
    expect(steep.pieces.every((p) => p.piece.variant.uuid === PLANK.id)).toBe(true);
    expect(steep.notes[0]).toMatch(/stretch 1 rises 2 in \d+ level pieces stepped/);
    // each stepped piece overlaps the one below: a step at most the plank's height less the joint overlap
    const ys = steep.pieces.map((p) => p.y).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++)
      expect((ys[i] ?? 0) - (ys[i - 1] ?? 0)).toBeLessThanOrEqual(0.2 - 0.05 + 1e-9);
  });

  it("face out turns each piece's front away from the middle of the path", () => {
    const e = expand([
      {
        op: "along",
        piece: "panel",
        path: [
          [0, 0],
          [4, 0],
          [4, 4],
          [0, 4],
        ],
        closed: true,
        face: "out",
      },
    ]);
    for (const p of e.pieces) {
      // the frame's front is its south (-z), turned clockwise by the yaw
      const rad = (p.yaw * Math.PI) / 180;
      expect(-Math.sin(rad) * (p.x - 2) - Math.cos(rad) * (p.z - 2)).toBeGreaterThanOrEqual(-1e-9);
    }
  });
});

describe("vary, detail, limits", () => {
  it("vary moves and turns props only; tiles keep their places; skips take both", () => {
    const vary = { shift: 0.25, turn: 15 };
    const props = expand([
      { op: "run", step: [0.95, 0, 0], count: 12, vary, parts: [{ piece: "plank", at: [0, 0, 0] }] },
    ]);
    expect(props.pieces.some((p, i) => r(p.x) !== r(i * 0.95) || p.yaw !== 0)).toBe(true);
    const tiles = expand([
      { op: "run", step: [1, 0, 0], count: 12, vary, parts: [{ piece: "block", at: [0.5, 0, 0.5] }] },
    ]);
    expect(at(tiles)).toEqual(Array.from({ length: 12 }, (_, i) => [0.5 + i, 0, 0.5, 0]));
    const skipped = expand([
      {
        op: "run",
        step: [1, 0, 0],
        count: 40,
        vary: { skip: 0.3 },
        parts: [{ piece: "block", at: [0.5, 0, 0.5] }],
      },
    ]);
    expect(skipped.pieces.length).toBeLessThan(40);
    // the same assembly expands to the same pieces every time
    expect(
      at(
        expand([
          { op: "run", step: [0.95, 0, 0], count: 12, vary, parts: [{ piece: "plank", at: [0, 0, 0] }] },
        ]),
      ),
    ).toEqual(at(props));
  });

  it("detail puts a part's pieces in the finest budget tier", () => {
    const e = expand([
      { op: "group", detail: true, parts: [{ piece: "post", at: [0, 0, 0] }] },
      { piece: "post", at: [1, 0, 0] },
    ]);
    expect(e.pieces.map((p) => p.tier)).toEqual([3, undefined]);
  });

  it("more pieces than an assembly may hold are refused before they are made", () => {
    const e = expand([
      { op: "grid", step: [1, 1], counts: [40, 40], parts: [{ piece: "post", at: [0, 0, 0] }] },
    ]);
    expect(e.pieces).toEqual([]);
    expect(e.problems[0]?.message).toMatch(new RegExp(`over ${PLAN_LIMITS.piecesPerAssembly} pieces`));
  });

  it("more written parts than the limit, or a part id twice, are refused", () => {
    const many: AssemblyPart[] = Array.from({ length: PLAN_LIMITS.partsPerAssembly + 1 }, (_, i) => ({
      piece: "post",
      at: [i, 0, 0],
    }));
    expect(expand(many).problems.map((p) => p.message)).toEqual([
      expect.stringMatching(new RegExp(`${PLAN_LIMITS.partsPerAssembly + 1} written parts`)),
    ]);
    const twice = expand([
      { id: "a", piece: "post", at: [0, 0, 0] },
      { op: "group", parts: [{ id: "a", piece: "post", at: [1, 0, 0] }] },
    ]);
    expect(twice.problems[0]?.message).toMatch(
      /part id "a" is used at \/parts\/0 and again at \/parts\/1\/parts\/0/,
    );
  });
});

describe("a placement's origin", () => {
  it("goes to the half-tile grid across and down to the quarter grid up when the assembly holds a tile", () => {
    expect(placementOrigin([10.8, 0.6, -4.3], true)).toEqual({
      at: [11, 0.5, -4.5],
      moved: [expect.closeTo(0.2), expect.closeTo(-0.1), expect.closeTo(-0.2)],
    });
    expect(placementOrigin([10.5, 0.5, -4], true)).toEqual({ at: [10.5, 0.5, -4] });
  });

  it("stays where it is for an assembly of props", () => {
    expect(placementOrigin([10.8, 0.6, -4.3], false)).toEqual({ at: [10.8, 0.6, -4.3] });
    expect(expansionHoldsTile(expand([{ piece: "post", at: [0, 0, 0] }]))).toBe(false);
    expect(expansionHoldsTile(expand([{ piece: "block", at: [0.5, 0, 0.5] }]))).toBe(true);
  });
});
