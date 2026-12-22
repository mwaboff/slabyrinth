/**
 * Round bodies (generator 9, switch `roundBodies`; arrange/assemblyBody.ts, bodySkin.ts, bodyCheck.ts): a skin round a
 * path in any direction is closed from inside, is as big as it was written, is one piece deep, takes the piece of the
 * list that suits each place, and is carried by a group, a mirror and a ring; what cannot be laid is refused with the
 * way out, in good time.
 */
import { describe, expect, it } from "vitest";
import type { AssemblyPart, AssemblyPiece, AssemblySweep } from "../../../src/contracts/plan";
import { expandAssembly, placedBox, type AssemblyExpansion, type Placed } from "../../../src/arrange";
import { createPrng } from "../../../src/util/prng";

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
    [
      "no piece that suits",
      sweep("huge", ball, 1.2),
      /none of its pieces suits that/,
      /list a piece .* thick/,
    ],
    ["too many pieces", sweep("bead", ball, 12), /takes at least \d+ pieces, over 1024/, /bigger piece, or a smaller body/], // prettier-ignore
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

  it("in good time: the biggest that is laid, and one far too big", () => {
    const start = performance.now();
    const big = expand(sweep("long", [[0, 5, 0]], 5));
    expect(big.pieces.length).toBeGreaterThan(500);
    expect(performance.now() - start).toBeLessThan(3000);
    const over = performance.now();
    expect(expand(sweep("bead", [[-60, 40, 0], [60, 40, 0]], 40)).problems).toHaveLength(1); // prettier-ignore
    expect(performance.now() - over).toBeLessThan(1000);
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
