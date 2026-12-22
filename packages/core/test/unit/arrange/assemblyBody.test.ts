/**
 * Round bodies (generator 9, switch `roundBodies`; arrange/assemblyBody.ts, bodySkin.ts, bodyCheck.ts): a skin round a
 * path in any direction is closed from inside, is as big as it was written, is one piece deep, takes the piece of the
 * list that suits each place, and is carried by a group, a mirror and a ring; what cannot be laid is refused with the
 * way out, in good time.
 */
import { describe, expect, it } from "vitest";
import type { AssemblyPart, AssemblyPiece, AssemblySweep } from "../../../src/contracts/plan";
import {
  expandAssembly,
  libraryOf,
  placedBox,
  type AssemblyExpansion,
  type Placed,
} from "../../../src/arrange";
import { leaks, OPEN_SHARE } from "../../../src/arrange/bodyCheck";
import { BodyField } from "../../../src/arrange/bodyField";
import { xOf, zOf } from "../../../src/arrange/bodyRaster";
import type { V3 } from "../../../src/arrange/curve";
import { createPrng } from "../../../src/util/prng";
import { overlapArea, turnedFootprint } from "../../../src/util/turn";

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function snap(n: number, x: number, y: number, z: number, kind: "tile" | "prop" = "prop"): AssemblyPiece {
  return {
    id: uuid(n),
    name: `piece ${n}`,
    kind,
    size: { x, y, z },
    originAt: kind === "tile" ? "minCorner" : "center",
    boundsCenter: { x: 0, y: y / 2, z: 0 },
  };
}
const PIECES = {
  long: snap(1, 1, 0.5, 0.45),
  short: snap(2, 0.55, 0.3, 0.5),
  cube: snap(3, 0.6, 0.6, 0.6),
  plank: snap(4, 1.4, 0.35, 0.3),
  bead: snap(5, 0.25, 0.3, 0.25),
  tile: snap(6, 1, 1, 1, "tile"),
  huge: snap(7, 6, 2, 6),
  panel: snap(8, 2, 0.68, 0.18),
  log: snap(9, 1.06, 0.29, 0.29),
  beam: snap(10, 2, 0.64, 0.64),
  block: snap(11, 2, 2, 1),
};
type Key = keyof typeof PIECES;
type Path = AssemblySweep["path"];

const expand = (...parts: AssemblyPart[]): AssemblyExpansion =>
  expandAssembly("thing", {
    assemblies: [
      {
        id: "thing",
        name: "thing",
        pieces: Object.fromEntries(Object.entries(PIECES).map(([k, p]) => [k, p.id])),
        parts,
      },
    ],
    pieces: Object.fromEntries(Object.values(PIECES).map((p) => [p.id, p])),
    roundBodies: true,
  });
const sweep = (
  piece: Key | Key[],
  path: Path,
  radius: number | number[],
  more: Partial<AssemblySweep> = {},
) => ({ op: "sweep", piece, path, radius, ...more }) as AssemblySweep;
const count = (e: AssemblyExpansion, key: Key): number =>
  e.pieces.filter((p) => p.piece.variant.uuid === PIECES[key].id).length;

/** The share of 3000 random lines from `from` that meet no piece. */
function out(pieces: readonly Placed[], from: ReadonlyArray<readonly [number, number, number]>): number {
  const rng = createPrng(7);
  const boxes = pieces.map((p) => {
    const s = p.piece.variant.geom.size;
    const a = (p.yaw * Math.PI) / 180;
    return { p, c: Math.cos(a), s: Math.sin(a), half: [s.x / 2, s.z / 2] as const, high: s.y };
  });
  let free = 0;
  for (let i = 0; i < 3000; i++) {
    const [x, y, z] = from[i % from.length] ?? [0, 0, 0];
    const dy = 2 * rng.next() - 1;
    const [turn, flat] = [2 * Math.PI * rng.next(), Math.sqrt(1 - dy * dy)];
    const [dx, dz] = [Math.cos(turn) * flat, Math.sin(turn) * flat];
    const hit = boxes.some((b) => {
      const [ox, oz] = [x - b.p.x, z - b.p.z];
      const slabs = [
        [ox * b.c - oz * b.s, dx * b.c - dz * b.s, -b.half[0], b.half[0]],
        [y, dy, b.p.y, b.p.y + b.high],
        [ox * b.s + oz * b.c, dx * b.s + dz * b.c, -b.half[1], b.half[1]],
      ] as const;
      let [near, far] = [0, Infinity];
      for (const [o, d, lo, hi] of slabs) {
        const [t, u] = [(lo - o) / d, (hi - o) / d];
        near = Math.max(near, Math.min(t, u));
        far = Math.min(far, Math.max(t, u));
      }
      return near <= far;
    });
    if (!hit) free++;
  }
  return free / 3000;
}
function span(e: AssemblyExpansion): { min: number[]; max: number[] } {
  const boxes = e.pieces.map(placedBox);
  const over = (f: "min" | "max", k: "x" | "y" | "z"): number =>
    Math[f](...boxes.map((b) => (f === "min" ? b.min[k] : b.max[k])));
  return {
    min: [over("min", "x"), over("min", "y"), over("min", "z")],
    max: [over("max", "x"), over("max", "y"), over("max", "z")],
  };
}

type Shape = [name: string, path: Path, radius: number | number[], inside: Array<[number, number, number]>, more?: Partial<AssemblySweep>]; // prettier-ignore
const turned = (deg: number, x: number, z: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];
};
/** The same shapes with their paths turned: a body must not close only where it lies along the grid. */
const shapes = (deg: number): Shape[] => {
  const at = (x: number, y: number, z = 0): [number, number, number] => {
    const [u, v] = turned(deg, x, z);
    return [u, y, v];
  };
  return [
    ["a ball", [at(0, 3)], 2.4, [at(0, 3)]],
    ["a low one", [at(0, 2)], 3, [at(0, 2)], { stretch: [1, 0.5, 0.8] }],
    ["a drum", [at(0, 0), at(0, 4)], 2, [at(0, 1), at(0, 3)]],
    ["a cone", [at(0, 0), at(0, 5)], [2.2, 0.9], [at(0, 1), at(0, 3)]],
    ["one that lies", [at(-3, 2), at(3, 2)], 1.6, [at(-2, 2), at(0, 2), at(2, 2)]],
    ["one that leans", [at(-1, 1), at(2, 5)], 1.5, [at(0, 7 / 3), at(1, 11 / 3)]],
    ["one that swells", [at(-3, 2.5), at(0, 2.5), at(3, 2.5)], [1.1, 2.1, 1.1], [at(-2, 2.5), at(0, 2.5), at(2, 2.5)]], // prettier-ignore
    [
      "one that bends",
      [at(-3, 1.8), at(0, 2), at(2.5, 4.5)],
      1.4,
      [at(-2, 1.87), at(0, 2)],
      { smooth: true },
    ],
  ];
};

describe("a body's skin", () => {
  // (each shape at one of the turns for each piece; all at every turn hold too, and take 25 s)
  it.each([...(["long", "short", "cube", "plank"] as const).entries()])(
    "of piece %i, %s, is closed, whatever its shape and turn",
    (first, piece) => {
      const turns = [0, 20, 45, 107].map(shapes);
      for (let i = 0; i < 8; i++) {
        const [name, path, radius, inside, more] = turns[(i + first) % 4]?.[i] as Shape;
        const e = expand(sweep(piece, path, radius, more));
        const said = `${name}: ${e.problems.map((p) => p.message).join()}`;
        expect(e.pieces.length, said).toBeGreaterThan(20);
        expect(out(e.pieces, inside), said).toBeLessThan(0.006);
      }
    },
  );

  it("is as big as it was written, within half a piece, and one piece deep", () => {
    const ball = expand(sweep("long", [[0, 4, 0]], 3));
    const { min, max } = span(ball);
    for (const [k, mid] of [0, 4, 0].entries()) {
      expect(Math.abs((min[k] ?? 0) - (mid - 3)), `low side of ${k}`).toBeLessThan(0.5);
      expect(Math.abs((max[k] ?? 0) - (mid + 3)), `high side of ${k}`).toBeLessThan(0.5);
    }
    // (its middle is empty: a figure stands there)
    for (const p of ball.pieces) expect(Math.hypot(p.x, p.y + 0.25 - 4, p.z)).toBeGreaterThan(1.9);
    const low = span(expand(sweep("long", [[0, 2, 0]], 3, { stretch: [1, 0.4, 0.7] })));
    expect((low.max[1] ?? 0) - (low.min[1] ?? 0)).toBeLessThan(3);
    expect((low.max[2] ?? 0) - (low.min[2] ?? 0)).toBeLessThan(5);
  });

  it("a disc hardly thicker than a piece has a top and a bottom", () => {
    // (its courses lie closer than half a piece: each still covers its own top and bottom)
    for (const thick of [0.6, 0.7, 0.85, 1])
      for (const piece of ["long", "cube"] as const) {
        const disc = expand(sweep(piece, [[0, 2, 0]], 2.5, { stretch: [1, thick / 5, 1] }));
        expect(disc.problems, `${piece} ${thick}`).toEqual([]);
      }
  });

  it("one hole in a long body is found, wherever it is", () => {
    const path: Array<[number, number, number]> = [[-7, 2, 0], [7, 2, 0]]; // prettier-ignore
    const line = { points: path, closed: false };
    const body = new BodyField({ line, radius: [1.5, 1.5] }, [1, 1, 1]);
    const { pieces } = expand(sweep("long", path, 1.5));
    const shut = { cuts: [], deep: 0.45, low: -Infinity, course: 0, ends: [] };
    expect(leaks(line, body, body, pieces, shut).share).toBeLessThan(OPEN_SHARE);
    for (const x of [-5, -0.4, 0.13, 3.3]) {
      const holed = pieces.filter((p) => p.z > -1 || Math.hypot(p.x - x, p.y + 0.25 - 2) > 0.7);
      expect(holed.length, `at ${x}`).toBeLessThan(pieces.length);
      const { share, at } = leaks(line, body, body, holed, shut);
      expect(share, `at ${x}`).toBeGreaterThan(OPEN_SHARE);
      expect(Math.abs((at?.[0] ?? 99) - x), `at ${x}`).toBeLessThan(1);
    }
  });

  it("a kink of single pieces is a corner of them: none ends short of it, none stands past it", () => {
    const at = (d: number): [number, number] => [0.45 * d, 0.89 * d];
    const { pieces } = expand(sweep("beam", [[-2, 1, 0], [0, 1, 0], [...[at(2)[0], 1] as const, at(2)[1]]], 0.32)); // prettier-ignore
    const holds = (x: number, z: number): boolean =>
      pieces.some((p) => {
        const a = (p.yaw * Math.PI) / 180;
        const [dx, dz] = [x - p.x, z - p.z];
        return (
          Math.abs(dx * Math.cos(a) - dz * Math.sin(a)) <= 1 && Math.abs(dx * Math.sin(a) + dz * Math.cos(a)) <= 0.32 // prettier-ignore
        );
      });
    // (the outside of the bend, a hair within the body's side: 0.3 off both its stretches)
    expect([holds(0, 0), holds(-0.02, -0.3), holds(0.26, -0.15), holds(0.1, -0.25)]).toEqual([true, true, true, true]); // prettier-ignore
  });

  it("goes round a closed path and an arc, and leaves the ends open that were asked", () => {
    const hoop = expand(sweep("long", { centre: [0, 5, 0], radius: 3.5, axis: "z" }, 1));
    expect(hoop.problems).toEqual([]);
    expect(out(hoop.pieces, [[3.5, 5, 0], [0, 8.5, 0], [-3.5, 5, 0]])).toBeLessThan(0.006); // prettier-ignore
    expect(out(hoop.pieces, [[0, 5, 0]])).toBeGreaterThan(0.2);
    const pipe = (openEnds?: "start" | "end" | "both") =>
      expand(sweep("short", [[-3, 2, 0], [3, 2, 0]], 1.5, openEnds ? { openEnds } : {})).pieces; // prettier-ignore
    const east = (pieces: readonly Placed[]): number => pieces.filter((p) => p.x > 2.6 && Math.abs(p.y + 0.15 - 2) < 0.6 && Math.abs(p.z) < 0.8).length; // prettier-ignore
    const west = (pieces: readonly Placed[]): number => east(pieces.map((p) => ({ ...p, x: -p.x })));
    expect([west(pipe()) > 0, east(pipe()) > 0]).toEqual([true, true]);
    expect([west(pipe("start")) > 0, east(pipe("start")) > 0]).toEqual([false, true]);
    expect([west(pipe("end")) > 0, east(pipe("end")) > 0]).toEqual([true, false]);
    expect([west(pipe("both")) > 0, east(pipe("both")) > 0]).toEqual([false, false]);
    // (a point in the middle of a straight stretch is no wall across it)
    const points: Path = [[-3, 2, 0], [-0.6, 2, 0], [1, 2, 0], [3, 2, 0]]; // prettier-ignore
    const inPoints = expand(sweep("short", points, 1.5)).pieces;
    expect(inPoints.filter((p) => Math.abs(p.x) < 2 && Math.hypot(p.y + 0.15 - 2, p.z) < 0.7)).toEqual([]);
  });

  it("each place gets the biggest of the list that suits it; a thin end is single pieces", () => {
    const horn = expand(sweep(["long", "short", "bead"], [[0, 0, 0], [0, 4, 0], [1, 8, 0]], [2, 0.8, 0.12])); // prettier-ignore
    expect(horn.problems).toEqual([]);
    for (const key of ["long", "short", "bead"] as const) expect(count(horn, key), key).toBeGreaterThan(1);
    const [low, high] = [horn.pieces.filter((p) => p.y < 1), horn.pieces.filter((p) => p.y > 7.4)];
    expect(low.every((p) => p.piece.variant.uuid === PIECES.long.id)).toBe(true);
    expect(high.every((p) => p.piece.variant.uuid === PIECES.bead.id)).toBe(true);
    expect(horn.notes.join()).toMatch(/a body of \d+ long in \d+ courses, then .*bead one after another/);
  });

  it("a smaller piece in the list does not make a body dearer", () => {
    const lying: Path = [[-5, 1.4, 0], [5, 1.4, 0]]; // prettier-ignore
    const alone = expand(sweep("block", lying, 1.4));
    expect(alone.problems).toEqual([]);
    expect(expand(sweep(["block", "short", "long"], lying, 1.4)).pieces).toHaveLength(alone.pieces.length);
    // (a small body, where finer pieces cost little, still gets the shape they give)
    expect(count(expand(sweep(["block", "long"], [[0, 1.5, 0]], 1.5)), "long")).toBeGreaterThan(0);
  });
});

describe("what a body says of itself", () => {
  const lying: Path = [[-4, 2.6, 0], [4, 2.6, 0]]; // prettier-ignore
  const floors = [{ y: 0.8, piece: "plank" }];

  it("how thick its skin is, the room inside, and the piece of the design that would leave more", () => {
    const e = expand(sweep("block", lying, 2.6, { openEnds: "start", floors }));
    expect(e.problems).toEqual([]);
    const said = /its skin is 1 thick; clear over its floor at 0\.8: ([\d.]+) wide, ([\d.]+) high; panel, 0\.18 thick, would leave 1\.64 more/.exec(e.notes.join()); // prettier-ignore
    const [wide, high] = [Number(said?.[1]), Number(said?.[2])];
    // (nothing stands in that room: a box half as long as it is wide, off its floor)
    const at = turnedFootprint(0, 0, wide / 2, wide - 0.1, 0);
    const inside = e.pieces.filter((p) => {
      const s = p.piece.variant.geom.size;
      return p.y < 1.8 && p.y + s.y > 1.8 && overlapArea(turnedFootprint(p.x, p.z, s.x, s.z, p.yaw), at) > 0;
    });
    expect(inside).toEqual([]);
    expect(wide).toBeGreaterThan(1);
    expect(wide).toBeLessThan(5.2 - 2);
    expect(high).toBeGreaterThan(2);
    expect(high).toBeLessThan(4.7 - 1.5);
    // (one nobody is to get into says no more than its thickness)
    expect(expand(sweep("long", lying, 2.6)).notes.join()).toMatch(/its skin is 0\.45 thick$/);
  });

  it("over half of a design's pieces, and too many, name the piece of the design it would take fewer of", () => {
    const dear = expand(sweep("short", [[0, 3, 0]], 3)); // prettier-ignore
    expect(dear.pieces.length).toBeGreaterThan(512);
    expect(dear.notes[0]).toMatch(/; of long it would take about 4\d\d$/);
    expect(dear.notes[1]).toMatch(/takes \d+ of the 1024 pieces a design may have: larger pieces or fewer/);
    const refused = expand(sweep("short", [[0, 5, 0]], 5)); // prettier-ignore
    expect(refused.problems[0]?.hint).toMatch(/; of beam it would take about 4\d\d$/);
    // (and so it does)
    for (const [piece, r] of [
      ["long", 3],
      ["beam", 5],
    ] as const) {
      // prettier-ignore
      const laid = expand(sweep(piece, [[0, r, 0]], r)).pieces.length;
      expect(laid, piece).toBeGreaterThan(300);
      expect(laid, piece).toBeLessThan(512);
    }
    // (and any other part)
    const grid = expand({ op: "grid", step: [1, 1], counts: [30, 20], parts: [{ piece: "cube", at: [0, 0, 0] }] }); // prettier-ignore
    expect(grid.notes.join()).toMatch(/takes 600 of the 1024 pieces/);
  });

  it("a design of an older generator is not told how many of its pieces a part takes", () => {
    const parts: AssemblyPart[] = [{ op: "grid", step: [1, 1], counts: [30, 20], parts: [{ piece: "cube", at: [0, 0, 0] }] }]; // prettier-ignore
    const notes = (generator: 8 | 9): readonly string[] =>
      expandAssembly(
        "thing",
        libraryOf({
          generator,
          assemblies: [{ id: "thing", name: "thing", pieces: { cube: PIECES.cube.id }, parts }],
          pieces: { [PIECES.cube.id]: PIECES.cube },
        }),
      ).notes;
    expect(notes(9).join()).toMatch(/takes 600 of the 1024 pieces/);
    expect(notes(8).join()).not.toContain("of the 1024 pieces");
  });

  it("a big piece whose rounded ends and low sides leave little of it to cover with is not named", () => {
    const end = (wide: number) => ({ across: [-wide / 2, wide / 2] as [number, number], lo: 0, hi: 0.35 });
    const ends = { E: end(0.3), W: end(0.3), N: end(0.5), S: end(0.5) };
    const lump: AssemblyPiece = { ...snap(12, 1.4, 0.7, 0.9), ends };
    const of = (piece: string): AssemblyExpansion =>
      expandAssembly("thing", {
        assemblies: [
          {
            id: "thing",
            name: "thing",
            pieces: { short: PIECES.short.id, lump: lump.id },
            parts: [{ op: "sweep", piece, path: [[0, 3, 0]], radius: 3 }],
          },
        ],
        pieces: { [PIECES.short.id]: PIECES.short, [lump.id]: lump },
      });
    expect(of("lump").problems[0]?.message).toMatch(/takes about \d{4} pieces, over 1024/);
    expect(of("short").pieces.length).toBeGreaterThan(512);
    expect(of("short").notes[0]).not.toContain("lump");
  });

  it("the room in one with open ends is that of its inside, not of its mouth, at every turn", () => {
    for (const openEnds of ["start", "both"] as const)
      for (const turn of [0, 20, 45]) {
        const [x, z] = [3.3 * Math.cos((turn * Math.PI) / 180), 3.3 * Math.sin((turn * Math.PI) / 180)];
        const tube = sweep("long", [[-x, 2.4, -z], [x, 2.4, z]], 2.4, { openEnds, floors }); // prettier-ignore
        const said = /over its floor at 0\.8: ([\d.]+) wide, ([\d.]+) high/.exec(expand(tube).notes.join());
        // (4.8 across, less two skins 0.45 thick)
        expect(Number(said?.[1]), `${openEnds} ${turn}`).toBeGreaterThan(3.3);
        expect(Number(said?.[1]), `${openEnds} ${turn}`).toBeLessThan(3.9);
        expect(Number(said?.[2]), `${openEnds} ${turn}`).toBeGreaterThan(3);
      }
  });
});

describe("a body in other operators", () => {
  const horn = sweep("short", [[-2, 1.5, 0], [0, 1.6, 0], [1.5, 3.5, 0]], [1.4, 1.2, 0.8]); // prettier-ignore
  const spots: Array<[number, number, number]> = [[-1.5, 1.5, 0], [0, 1.6, 0]]; // prettier-ignore

  it("a group, a run and a mirror carry it whole", () => {
    const alone = expand(horn).pieces.length;
    const group = expand({ op: "group", at: [5, 1, 0], turn: 30, parts: [horn] });
    expect(group.pieces).toHaveLength(alone);
    const run = expand({ op: "run", step: [0, 0, 6], count: 2, parts: [horn] });
    expect(run.pieces).toHaveLength(2 * alone);
    const mirrored = expand({ op: "mirror", axis: "x", line: 6, parts: [horn] });
    expect(mirrored.problems).toEqual([]);
    const far = mirrored.pieces.filter((p) => p.x > 6);
    expect(out(far, spots.map(([x, y, z]) => [12 - x, y, z]))).toBeLessThan(0.006); // prettier-ignore
  });

  it("a ring about a level line lays it again where its path is carried", () => {
    const arm = sweep("long", [[0, 7, 0], [0, 10, 0]], 1); // prettier-ignore
    const ring = expand({ op: "ring", axis: "z", centre: [0, 5, 0], every: 72, parts: [arm] });
    expect(ring.problems).toEqual([]);
    const places = [0, 1, 2, 3, 4].map((k): [number, number, number] => {
      const a = (k * 72 * Math.PI) / 180;
      return [3.5 * Math.sin(a), 5 + 3.5 * Math.cos(a), 0];
    });
    for (const p of places) expect(out(ring.pieces, [p]), p.join()).toBeLessThan(0.006);
  });
});

describe("what a body does not take is refused, with the way out", () => {
  const ball = [[0, 3, 0]] as Path;
  const pipe = [[-3, 2, 0], [3, 2, 0]] as Path; // prettier-ignore
  it.each<[string, AssemblyPart, RegExp, RegExp]>([
    ["a tile", sweep("tile", ball, 2.5), /tile is a tile: sweep lays props only/, /find_pieces like:/],
    ["no piece that suits", sweep("huge", ball, 1.2), /none of its pieces suits that/, /piece 1.73 to 3.36 deep and 1.73 to 3.36 high to go/], // prettier-ignore
    // (single pieces are measured both ways: a thin panel is no thick post, on its feet or lying)
    ["a panel for a post", sweep("panel", [[0, 0, 0], [0, 4, 0]], 1), /is 2 thick, and none/, /1.44 to 2.8 deep and 1.44 to 2.8 long to go/], // prettier-ignore
    ["a panel for a beam", sweep("panel", [[0, 1, 0], [4, 1, 0]], 0.35), /is 0.7 thick, and none/, /./], // prettier-ignore
    ["a log on a slope", sweep("log", [[0, 0, 0], [4, 3, 0]], 0.15), /is 0.3 thick, and none/, /0.22 to 0.42 deep and with 0.6 of its length and 0.8 of its height together 0.22 to 0.42/], // prettier-ignore
    ["too many pieces", sweep("bead", ball, 12), /takes about \d+ pieces, over 1024/, /covers [\d.]+ times as much, or make the body [\d.]+ times smaller/], // prettier-ignore
    ["ends of a ball", sweep("long", ball, 2.5, { openEnds: "start" }), /is one point, a ball and has no ends/, /leave openEnds out/], // prettier-ignore
    [
      "ends of a closed path",
      sweep("long", { centre: [0, 0, 0], radius: 5, axis: "y" }, 1.2, { openEnds: "both" }),
      /is closed and has no ends/,
      /leave openEnds out/,
    ],
    [
      "a stretch carried round a level line",
      { op: "ring", axis: "x", centre: [0, 0, 0], count: 3, parts: [sweep("long", pipe, 1.5, { stretch: [1, 1, 0.5] })] }, // prettier-ignore
      /turns its path but not its stretch/,
      /./,
    ],
  ])("%s", (_, part, message, hint) => {
    const e = expand(part);
    expect(e.pieces).toHaveLength(0);
    expect(e.problems).toMatchObject([
      { message: expect.stringMatching(message) as string, hint: expect.stringMatching(hint) as string },
    ]);
  });

  it("one that fits is not refused for a guess: most of a drum's pieces lie in its top and bottom", () => {
    const drum = expand(sweep("plank", [[0, 0, 0], [0, 4, 0]], 3.4)); // prettier-ignore
    expect(drum.problems).toEqual([]);
    expect(drum.pieces.length).toBeGreaterThan(600);
  });

  it("in good time: the biggest that is laid, and one far too big", () => {
    // (the limits leave room for a machine busy with the other test files: alone all three take about 1.6 s)
    const start = performance.now();
    const big = expand(sweep("long", [[0, 5, 0]], 5));
    expect(big.pieces.length).toBeGreaterThan(500);
    expect(performance.now() - start).toBeLessThan(6000);
    // (a long thin piece lying off the grid: its box has a big square round it, and it takes many rows)
    const lies = performance.now();
    expand(sweep("panel", { centre: [0, 2, 0], radius: 5, axis: "y" }, 1.5));
    expect(performance.now() - lies).toBeLessThan(9000);
    const over = performance.now();
    expect(expand(sweep("bead", [[-60, 40, 0], [60, 40, 0]], 40)).problems).toHaveLength(1); // prettier-ignore
    expect(performance.now() - over).toBeLessThan(3000);
  });

  it("a body that did not change is not laid again, in another build or beside other parts; one that did is", () => {
    const body = sweep("long", ball, 2.5);
    // (each `expand` is a build of its own: laid once, the pieces' own facts are the very same objects)
    const facts = (e: AssemblyExpansion) => e.pieces.map((p) => p.shell);
    const first = expand(body);
    const again = expand({ ...body, note: "words that move nothing" }, { piece: "huge", at: [20, 0, 0] });
    expect(again.notes).toEqual(first.notes);
    expect(first.pieces.every(({ shell }, i) => shell !== undefined && shell === facts(again)[i])).toBe(true);
    expect(facts(expand({ ...body, radius: 2.4 }))[0]).not.toBe(facts(first)[0]);
    // (the same words over a piece that was measured anew)
    const wider = { ...PIECES.long, size: { ...PIECES.long.size, z: 0.6 } };
    const { pieces } = expandAssembly("thing", {
      assemblies: [{ id: "thing", name: "thing", pieces: { long: wider.id }, parts: [body] }],
      pieces: { [wider.id]: wider },
    });
    expect(pieces[0]?.piece.variant.geom.size.z).toBe(0.6);
    // (a refusal is told each time)
    const refused = sweep("huge", ball, 1.2);
    expect(expand(refused).problems).toEqual(expand(refused).problems);
    expect(expand(refused).problems).toHaveLength(1);
  });

  it("a slice reads only the stretches near each point, and misses none", () => {
    const field = (at: (t: number) => V3, parts: number, stretch: V3 = [1, 1, 1]): BodyField => {
      const points = Array.from({ length: parts + 1 }, (_, i) => at(i / parts));
      return new BodyField({ line: { points, closed: false }, radius: points.map(() => 1.4) }, stretch);
    };
    const straight = (t: number): V3 => [8 * t, 1 + 4 * t, 3 - 6 * t];
    const [one, many] = [field(straight, 1), field(straight, 40)];
    const wave = field((t) => [8 * t, 3 + Math.sin(7 * t), 3 * Math.cos(6 * t)], 40, [1, 0.7, 1.6]);
    // (its outside corner is a ball, past the ends of both its stretches)
    const corner = field((t) => [t > 0 ? 5 : 0, 2.5, t > 0.5 ? 5 : 0], 2);
    // (off the round numbers of the path, so that no point lies just on a side)
    const g = { x0: -4.03, z0: -7.07, q: 0.2, nx: 80, nz: 70 };
    for (const y of [1.3, 2.2, 3, 3.7]) {
      const inside = (v: Float32Array): number[] => [...v.keys()].filter((c) => (v[c] as number) < 0);
      expect(inside(many.slice(y, g)), `straight at ${y}`).toEqual(inside(one.slice(y, g)));
      for (const body of [wave, corner]) {
        const all = inside(Float32Array.from({ length: g.nx * g.nz }, (_, c) => body.at(xOf(g, c), y, zOf(g, c)))); // prettier-ignore
        expect(all.length, `at ${y}`).toBeGreaterThan(100);
        expect(inside(body.slice(y, g)), `a slice at ${y}`).toEqual(all);
        expect(inside(body.slice(y, g, 0)), `its sign alone at ${y}`).toEqual(all);
      }
    }
  });

  it("generator 8 has no such word", () => {
    const { problems, pieces } = expandAssembly("thing", {
      assemblies: [{ id: "thing", name: "thing", pieces: { long: PIECES.long.id }, parts: [sweep("long", ball, 2.5)] }], // prettier-ignore
      pieces: { [PIECES.long.id]: PIECES.long },
      roundBodies: false,
    });
    expect(pieces).toHaveLength(0);
    expect(problems).toHaveLength(1);
  });
});
