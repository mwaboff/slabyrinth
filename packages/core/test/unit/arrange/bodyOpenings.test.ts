/**
 * Cuts and floors of a round body (generator 9, switch `bodyOpenings`; arrange/bodyFloor.ts, bodySkin.ts): nothing of the
 * skin reaches into a cut and a way in is one at every turn; a floor stays inside and nothing comes up through it; which
 * cuts go through a floor; a floor is one people are meant to reach; what opens nothing is refused.
 */
import { describe, expect, it } from "vitest";
import type { AssemblyPart, AssemblyPiece, AssemblySweep, MapPlan } from "../../../src/contracts/plan";
import { expandAssembly, libraryOf, type AssemblyExpansion, type Placed } from "../../../src/arrange";
import { designWalk, walkFindings } from "../../../src/compile/verify/assemblyWalk";
import { overlapArea, rotateXZ, turnedFootprint } from "../../../src/util/turn";

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const snap = (n: number, name: string, x: number, y: number, z: number, kind: "tile" | "prop" = "prop") =>
  ({
    id: uuid(n),
    name,
    kind,
    size: { x, y, z },
    originAt: kind === "tile" ? "minCorner" : "center",
    boundsCenter: { x: 0, y: y / 2, z: 0 },
  }) satisfies AssemblyPiece;
const PIECES = {
  long: snap(1, "long", 1, 0.5, 0.45),
  short: snap(2, "short", 0.55, 0.3, 0.5),
  board: snap(3, "board", 1, 0.25, 1),
  rungs: snap(4, "rungs", 0.6, 2, 0.1),
  tile: snap(5, "tile", 1, 1, 1, "tile"),
  tall: snap(6, "tall", 1.05, 1, 0.5),
  thin: snap(7, "thin", 0.5, 0.06, 0.35),
  girder: snap(8, "girder", 3.4, 0.3, 0.3),
  wide: snap(9, "wide", 1.98, 1, 0.43),
  beam: snap(10, "beam", 2, 0.64, 0.64),
};
type Sweep = Partial<AssemblySweep>;
type Box = NonNullable<AssemblySweep["cuts"]>[number];

const planOf = (parts: AssemblyPart[], more: object = {}, generator = 9): MapPlan =>
  ({
    generator,
    assemblies: [
      {
        id: "a",
        name: "a",
        pieces: Object.fromEntries(Object.entries(PIECES).map(([k, p]) => [k, p.id])),
        parts,
        ...more,
      },
    ],
    pieces: Object.fromEntries(Object.values(PIECES).map((p) => [p.id, p])),
    levels: [],
  }) as unknown as MapPlan;
const expand = (...parts: AssemblyPart[]): AssemblyExpansion => expandAssembly("a", libraryOf(planOf(parts)));
function walked(parts: AssemblyPart[], more: object = {}) {
  const plan = planOf(parts, more);
  const e = expandAssembly("a", libraryOf(plan));
  expect(e.problems).toEqual([]);
  return { ...designWalk(plan, e.pieces, e, () => 0), pieces: e.pieces };
}

/** An upright drum 4.8 across. */
const drum = (more: Sweep): AssemblySweep => ({
  op: "sweep",
  piece: "long",
  path: [
    [0, 0, 0],
    [0, 7, 0],
  ],
  radius: 2.4,
  ...more,
});
const LOW = { y: 0.3, piece: "board" };
const HIGH = { y: 3.3, piece: "board" };
/** A box over the south side: from outside the skin to inside it. */
const south = (y0: number, y1: number, wide = 1, deep = 1.2): Box => ({
  from: [-wide / 2, y0, -3.4],
  to: [wide / 2, y1, -2.4 + deep],
});
const isBoard = (p: Placed): boolean => p.piece.variant.uuid === PIECES.board.id;
/** Where the floor is whole at a height: the share of points of a box that a board covers there. */
function whole(e: AssemblyExpansion, y: number, [x0, z0, x1, z1]: readonly number[]): number {
  let [all, on] = [0, 0];
  for (let x = (x0 ?? 0) + 0.05; x < (x1 ?? 0); x += 0.1)
    for (let z = (z0 ?? 0) + 0.05; z < (z1 ?? 0); z += 0.1) {
      all++;
      const spot = turnedFootprint(x, z, 0.02, 0.02, 0);
      if (e.pieces.some((p) => isBoard(p) && Math.abs(p.y + 0.25 - y) < 0.15 && overlapArea(turnedFootprint(p.x, p.z, 1, 1, p.yaw), spot) > 2e-4)) on++; // prettier-ignore
    }
  return on / all;
}

describe("cuts", () => {
  it("a way in 1 wide is clear and leads in, at every turn, in the middle and beside it", () => {
    for (const [k, piece] of (["long", "short"] as const).entries())
      for (let turn = 0; turn < 90; turn += 15) {
        // (each piece at three turns in the middle and three beside it, the other piece the other way about)
        const off = (turn / 15 + k) % 2 === 0 ? 0 : 0.17;
        const cut: Box = { from: [off - 0.5, 0.3, -3.4], to: [off + 0.5, 2.6, -1.2] };
        const parts = [drum({ piece, path: [[0, 0, 0], [0, 4, 0]], floors: [LOW], cuts: [cut] })]; // prettier-ignore
        const w = walked([{ op: "group", turn, parts }]);
        const said = `${piece} ${turn}° ${off}`;
        expect(w.floors.find((f) => !f.ground && f.lo < 0.5)?.reached, said).toBe(true);
        const { x, z } = rotateXZ(off, -2.3, turn);
        const door = turnedFootprint(x, z, 1, 2.2, turn);
        for (const p of w.pieces) {
          const s = p.piece.variant.geom.size;
          if (p.y > 2.57 || p.y + s.y < 0.34) continue;
          expect(overlapArea(turnedFootprint(p.x, p.z, s.x, s.z, p.yaw), door), said).toBeLessThan(0.02);
        }
      }
  });

  it("what is slid out of a cut does not stick out beside it", () => {
    for (const piece of ["long", "tall"] as const)
      for (let turn = 0; turn < 90; turn += 15) {
        const { pieces, problems } = expand({ op: "group", turn, parts: [drum({ piece, cuts: [south(0.3, 2.6)] })] }); // prettier-ignore
        expect(problems, `${piece} ${turn}°`).toEqual([]);
        for (const p of pieces) {
          const { x, z } = p.piece.variant.geom.size;
          for (const [cx, cz] of turnedFootprint(p.x, p.z, x, z, p.yaw))
            expect(Math.hypot(cx, cz), `${piece} ${turn}°`).toBeLessThan(2.4 + 0.35);
        }
      }
  });

  it("long pieces close a round wall right up to a door in it", () => {
    for (const [piece, radius] of [
      ["wide", 2.2],
      ["wide", 3],
      ["beam", 2.2],
      ["beam", 2.4],
    ] satisfies Array<[string, number]>) {
      const cut: Box = { from: [-0.5, 0.3, -radius - 1], to: [0.5, 2.6, 1.2 - radius] };
      const e = expand(drum({ piece, radius, path: [[0, 0, 0], [0, 5, 0]], floors: [LOW], cuts: [cut] })); // prettier-ignore
      expect(e.problems, `${piece} ${radius}`).toEqual([]);
    }
  });

  it("only a cut opens the skin: the rest stays closed, and one that opens nothing is refused", () => {
    expect(expand(drum({ cuts: [south(1, 2)] })).problems).toEqual([]);
    for (const cut of [
      { from: [5, 0, 5], to: [6, 1, 6] },
      { from: [-0.5, 3, -0.5], to: [0.5, 4, 0.5] },
    ] satisfies Box[]) {
      const e = expand(drum({ cuts: [south(1, 2), cut] }));
      expect(e.pieces).toHaveLength(0);
      expect(e.problems[0]?.message).toMatch(
        /its cut 2 opens nothing: no skin and no floor of it lies there/,
      );
      expect(e.problems[0]?.hint).toMatch(/it reaches from \[-2\.4, 0, -2\.4\] to \[2\.4, 7, 2\.4\]/);
    }
  });
});

describe("floors", () => {
  it("fills the inside, stays inside, and nothing of the skin comes up through it", () => {
    for (const [name, body] of [
      ["a drum", drum({ floors: [LOW, HIGH] })],
      ["a ball", { op: "sweep", piece: "short", path: [[0, 3, 0]], radius: 3, floors: [{ y: 1.2, piece: "board" }] }], // prettier-ignore
      ["one that lies", { op: "sweep", piece: "short", path: [[-4, 2, 1], [4, 2, -1]], radius: 2, floors: [{ y: 0.9, piece: "board" }] }], // prettier-ignore
    ] satisfies Array<[string, AssemblySweep]>) {
      const e = expand(body);
      expect(e.problems, name).toEqual([]);
      for (const { y } of body.floors ?? []) {
        expect(whole(e, y, [-0.8, -0.8, 0.8, 0.8]), `${name} ${y}`).toBe(1);
        const through = e.pieces.filter(
          (p) =>
            !isBoard(p) &&
            p.y < y - 0.1 &&
            p.y + p.piece.variant.geom.size.y > y + 0.02 &&
            Math.hypot(p.x, p.z) < 1.2,
        );
        expect(through, `${name} ${y}`).toEqual([]);
      }
    }
    // (none of the drum's boards shows outside it)
    for (const p of expand(drum({ floors: [LOW, HIGH] })).pieces.filter(isBoard))
      for (const [x, z] of turnedFootprint(p.x, p.z, 1, 1, p.yaw)) expect(Math.hypot(x, z)).toBeLessThan(2.5);
  });

  it("takes the place of the bottom skin it lies in, however high that skin's pieces are", () => {
    for (const [name, path, radius, piece, y] of [
      ["one that lies", [[-4, 2, 0], [4, 2, 0]], 2, "long", 0.25], // prettier-ignore
      ["a ball", [[0, 3, 0]], 3, "tall", 0.6],
      ["a ball of long pieces", [[0, 3, 0]], 3, "long", 0.4],
    ] satisfies Array<[string, AssemblySweep["path"], number, string, number]>) {
      const e = expand({ op: "sweep", piece, path, radius, floors: [{ y, piece: "thin" }] });
      expect(e.problems, name).toEqual([]);
      const over = e.pieces.filter((p) => p.y < y + 0.5 && p.y + p.piece.variant.geom.size.y > y + 0.05);
      const middle = turnedFootprint(0, 0, 0.7, 0.7, 0);
      for (const p of over) {
        const { x, z } = p.piece.variant.geom.size;
        expect(overlapArea(turnedFootprint(p.x, p.z, x, z, p.yaw), middle), name).toBeLessThan(1e-3);
      }
    }
  });

  it("a way in at a floor's height leads onto it: no piece of the skin stands across its edge", () => {
    const floors = [{ y: 0.5, piece: "board" }];
    const lying: Sweep = { path: [[-4, 2.4, 0], [4, 2.4, 0]], floors }; // prettier-ignore
    const door: Box = { from: [-0.8, 0.5, -3.4], to: [0.8, 2.8, -1.2] };
    for (const piece of ["tall", "wide"] as const)
      for (const [name, body] of [
        ["in its side", drum({ ...lying, piece, cuts: [door] })],
        ["at its open end", drum({ ...lying, piece, openEnds: "start" })],
        ["in one that stands, half a piece up", drum({ piece, floors, cuts: [door] })],
      ] satisfies Array<[string, AssemblySweep]>) {
        const [floor] = walked([body]).decks;
        expect(floor?.stands, `${piece} ${name}`).toBeGreaterThan(0.9);
        expect(floor?.reached, `${piece} ${name}`).toBeGreaterThan(0.9);
      }
  });

  /** The contract's rule, each case with whether the low floor and the high one stay whole where the cut stands. */
  const beside = [-0.4, -1.8, 0.4, -1.3];
  const middle = [-0.4, -0.4, 0.4, 0.4];
  const hatch = (y0: number, y1: number): Box => ({ from: [-0.5, y0, -0.5], to: [0.5, y1, 0.5] });
  it.each<[string, Box, number[], boolean, boolean]>([
    ["a way in beside the low floor", south(0.3, 2.6), beside, true, true],
    ["one begun a little lower", south(0, 2.6), beside, true, true],
    [
      "one begun under the ground: it counts from the body's lowest point",
      south(-2, 2.6),
      beside,
      true,
      true,
    ],
    ["a way in beside the high floor", south(3.3, 5.6), beside, true, true],
    ["one begun a step below it", south(2.8, 5.6), beside, true, true],
    ["one begun further down goes through it", south(2, 5.6), beside, true, false],
    ["a hatch from half way below", hatch(1.5, 4), middle, true, false],
    ["a hatch from just under it", hatch(3, 3.6), middle, true, false],
    ["a hatch through both", hatch(-1, 4), middle, false, false],
    ["a window between them", south(1.2, 2.2), beside, true, true],
  ])("%s", (_, cut, at, low, high) => {
    const e = expand(drum({ floors: [LOW, HIGH], cuts: [cut] }));
    expect(e.problems).toEqual([]);
    for (const [y, stays] of [
      [0.3, low],
      [3.3, high],
    ] as const)
      // prettier-ignore
      if (stays) expect(whole(e, y, at), String(y)).toBeGreaterThan(0.97);
      else expect(whole(e, y, at), String(y)).toBeLessThan(0.05);
  });

  it("people are meant to reach it: a warning where they do not, none where a hatch and a ladder lead up", () => {
    const cuts = [south(0.3, 2.6)];
    const shut = walked([drum({ floors: [LOW, HIGH], cuts })]);
    expect(walkFindings("a", shut)).toMatchObject([
      {
        severity: "warning",
        message: expect.stringMatching(/none of the floor of a at height 3\.3/) as string,
      },
    ]);
    const ladder: AssemblyPart = {
      op: "stack",
      rise: 1.9,
      count: 2,
      role: "member",
      parts: [{ piece: "rungs", at: [0, 0.3, 0.9] }],
    };
    const up = walked(
      [drum({ floors: [LOW, HIGH], cuts: [...cuts, { from: [-0.6, 2, -0.1], to: [0.6, 4, 1.1] }] }), ladder],
      { ways: [{ from: [0, 0.3, 0.3], to: [0, 3.3, -0.7] }] },
    );
    expect(walkFindings("a", up)).toEqual([]);
    expect(up.floors.filter((f) => !f.ground && f.hi < 4).every((f) => f.reached)).toBe(true);
  });

  it("a closed body says so, not that several things are in the way", () => {
    for (const floors of [[LOW], [LOW, HIGH]]) {
      const w = walked([drum({ floors })]);
      const inside = w.floors.filter((f) => f.covered && !f.ground);
      expect(inside).toHaveLength(floors.length);
      for (const f of inside) expect(f).toMatchObject({ reached: false, why: "it is closed all round" });
    }
    // (a window is an opening, if none to go through)
    for (const [y0, y1] of [[0.9, 1.7], [1.2, 2]] as const) // prettier-ignore
      expect(walked([drum({ floors: [LOW], cuts: [south(y0, y1, 0.8)] })]).floors.find((f) => f.covered && !f.ground)?.why).toMatch(/^more than one thing stops people/); // prettier-ignore
  });

  it("turns, moves and mirrors with its body", () => {
    const body = drum({ path: [[0, 0, 0], [0, 3, 0]], floors: [LOW], cuts: [south(0.3, 2.6)] }); // prettier-ignore
    const w = walked([
      { op: "group", turn: 30, at: [8, 1, 0], parts: [body] },
      { op: "mirror", axis: "x", line: -6, parts: [body] },
    ]);
    // (and stays one people are meant to reach)
    const shut = walked([
      { op: "group", turn: 30, at: [8, 0, 0], parts: [{ ...body, cuts: [south(1.2, 2)] }] },
    ]);
    expect(walkFindings("a", shut)).toMatchObject([{ severity: "warning" }]);
    const spots = w.decks.map(({ deck, stands }) => [deck.y, stands > 0.9]);
    expect(spots).toEqual([[1.3, true], [0.3, true], [0.3, true]]); // prettier-ignore
  });
});

describe("what is refused, with the way out", () => {
  it.each<[string, AssemblyPart, RegExp, RegExp]>([
    [
      "a floor over it",
      drum({ floors: [{ y: 9, piece: "board" }] }),
      /its floor at 9 lies outside it/,
      /between 0 and 7/,
    ],
    [
      "a floor of a piece longer than the body is wide there",
      drum({ path: [[0, 2, 0]], radius: 2, floors: [{ y: 0.6, piece: "girder" }] }),
      /no girder fits in its floor at 0.6: it is 3.4 long/,
      /use a shorter piece for that floor/,
    ],
    [
      "a door that would come out far wider: long pieces in a small body",
      drum({ piece: "wide", path: [[0, 0, 0], [0, 3.6, 0]], radius: 1.8, floors: [LOW], cuts: [south(0.3, 2.6)] }), // prettier-ignore
      /its skin would not close: .* % of the lines from one place inside get out, .* beside its cut 1: a piece 1.98 long finds no room there/,
      /use a piece at most 0.99 long, or a smaller cut/,
    ],
    [
      "a tile for a floor",
      drum({ floors: [{ y: 1, piece: "tile" }] }),
      /tile is a tile: sweep lays props only/,
      /kind:prop/,
    ],
    [
      "in a ring about a level line",
      {
        op: "ring",
        axis: "x",
        centre: [0, 0, 0],
        count: 3,
        parts: [drum({ floors: [LOW], cuts: [south(0.3, 2.6)] })],
      },
      /turns its path but not its cuts and floors/,
      /leave cuts and floors out/,
    ],
  ])("%s", (_, part, message, hint) => {
    const e = expand(part);
    expect(e.pieces).toHaveLength(0);
    expect(e.problems[0]?.message).toMatch(message);
    expect(e.problems[0]?.hint).toMatch(hint);
  });
});
