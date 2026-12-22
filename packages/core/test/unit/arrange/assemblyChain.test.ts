/**
 * Lines at any slope and rings about a level line (generator 9, switch `slopeLines`; arrange/assemblyChain.ts,
 * assemblyAlong.ts, assembly.ts ringAboutLevel): neighbours on a line overlap at every slope, bend and piece, the ends
 * are flush, a closed curve meets itself, a list gives each place the piece that makes the thinnest line, a path is
 * carried round a level line and laid again there; what a line does not take is refused with the way out.
 */
import { describe, expect, it } from "vitest";
import type { AssemblyPart, AssemblyPiece } from "../../../src/contracts/plan";
import { expandAssembly, placedBox, type AssemblyExpansion, type Placed } from "../../../src/arrange";
import { overlapArea, rotateXZ, turnedFootprint } from "../../../src/util/turn";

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
  beam: snap(1, 2, 0.16, 0.14),
  post: snap(2, 0.3, 2, 0.28),
  lump: snap(3, 0.5, 0.42, 0.4),
  slab: snap(4, 1, 0.26, 1.02),
  tile: snap(5, 1, 1, 1, "tile"),
  floor: snap(6, 1, 0.25, 1, "tile"),
  huge: snap(7, 6, 2, 6),
};
type Key = keyof typeof PIECES;
const PROPS: readonly Key[] = ["beam", "post", "lump", "slab"];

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
  });
const along = (piece: Key | Key[], path: Extract<AssemblyPart, { op: "along" }>["path"], more = {}) =>
  ({ op: "along", piece, path, ...more }) as AssemblyPart;
const key = (p: Placed): string =>
  Object.entries(PIECES).find(([, s]) => s.id === p.piece.variant.uuid)?.[0] ?? "";

/** Whether two placed boxes come within `gap` of each other. */
function meet(a: Placed, b: Placed, gap: number): boolean {
  const foot = (p: Placed) => {
    const s = p.piece.variant.geom.size;
    return turnedFootprint(p.x, p.z, s.x + gap, s.z + gap, p.yaw);
  };
  const [p, q] = [placedBox(a), placedBox(b)];
  return p.min.y <= q.max.y + gap && q.min.y <= p.max.y + gap && overlapArea(foot(a), foot(b)) > 0;
}
const apart = (pieces: readonly Placed[], closed: boolean): number[] =>
  pieces.flatMap((p, i) => {
    const next = pieces[i + 1] ?? (closed ? pieces[0] : undefined);
    return next && !meet(p, next, 0.02) ? [i] : [];
  });
const top = (e: AssemblyExpansion): number => Math.max(...e.pieces.map((p) => placedBox(p).max.y));
const foot = (e: AssemblyExpansion): number => Math.min(...e.pieces.map((p) => p.y));

describe("a line at any slope", () => {
  const slopes = [3, 10, 20, 30, 40, 45, 50, 60, 70, 80, 87, 90];
  it.each(PROPS)("%s: neighbours meet at 12 slopes, three headings, up and down", (piece) => {
    for (const slope of slopes)
      for (const heading of [0, 35, 200])
        for (const way of [1, -1]) {
          const [s, h] = [(slope * Math.PI) / 180, (heading * Math.PI) / 180];
          const to = [
            6 * Math.cos(s) * Math.cos(h),
            8 + 6 * way * Math.sin(s),
            6 * Math.cos(s) * Math.sin(h),
          ];
          const e = expand(along(piece, [[0, 8, 0], to as [number, number, number]]));
          expect(e.problems, `${slope}° ${heading}°`).toEqual([]);
          expect(apart(e.pieces, false), `${slope}° ${heading}° ${way}`).toEqual([]);
        }
  });

  it("straight up is built, flush with both ends, its foot sunk as written", () => {
    for (const piece of PROPS) {
      const e = expand(
        along(
          piece,
          [
            [1, 0.5, 2],
            [1, 4.5, 2],
          ],
          { sink: 0 },
        ),
      );
      expect(e.pieces.every((p) => Math.abs(p.x - 1) < 0.05 && Math.abs(p.z - 2) < 0.05)).toBe(true);
      expect(foot(e)).toBeCloseTo(0.5, 1);
      expect(Math.abs(top(e) - 4.5)).toBeLessThan(0.06);
      expect(
        foot(
          expand(
            along(
              piece,
              [
                [1, 0.5, 2],
                [1, 4.5, 2],
              ],
              { sink: 0.3 },
            ),
          ),
        ),
      ).toBeCloseTo(0.2, 1);
    }
  });

  it("a tile stands straight up on the grid, fitted to whole tiles", () => {
    const e = expand(
      along("tile", [
        [0.5, 0, 0.5],
        [0.5, 3.2, 0.5],
      ]),
    );
    expect(e.pieces.map((p) => p.y)).toEqual([0, 1, 2]);
  });

  it("a rising stretch meets the level one beside it, and takes fewer pieces than a step up and a length along each", () => {
    const path: Array<[number, number, number]> = [
      [0, 1, 0],
      [3, 1, 0],
      [6, 3, 0],
      [6, 5, 0],
    ];
    const e = expand(along("lump", path));
    expect(apart(e.pieces, false)).toEqual([]);
    // (one straight rise of 3 up and 3 along: the longest steps that still overlap)
    const rise = expand(
      along("lump", [
        [0, 0, 0],
        [3, 3, 0],
      ]),
    ).pieces.length;
    expect(rise).toBeLessThanOrEqual(Math.ceil(3 / (0.42 - 0.07)) + 1);
  });
});

describe("corners of a rising path", () => {
  /** How far the ends of the pieces lie from the path, seen from above. */
  const past = (
    pieces: readonly Placed[],
    path: ReadonlyArray<readonly number[]>,
    closed: boolean,
  ): number => {
    const off = (x: number, z: number): number =>
      Math.min(
        ...path.slice(0, closed ? undefined : -1).map(([ax = 0, , az = 0], i) => {
          const [bx = 0, , bz = 0] = path[(i + 1) % path.length] ?? [];
          const [dx, dz] = [bx - ax, bz - az];
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
          return Math.hypot(x - ax - t * dx, z - az - t * dz);
        }),
      );
    return Math.max(
      ...pieces.flatMap((p) => {
        const half = p.piece.variant.geom.size.x / 2;
        const end = rotateXZ(half, 0, p.yaw);
        return [off(p.x + end.x, p.z + end.z), off(p.x - end.x, p.z - end.z)];
      }),
    );
  };
  it.each<[string, Array<[number, number, number]>, boolean]>([
    ["a quarter turn", [[0, 1, 0], [5, 1.6, 0], [5, 2.2, 4]], false], // prettier-ignore
    ["back on itself", [[0, 1, 0], [5, 2.5, 0], [1.5, 4, 3.5]], false], // prettier-ignore
    ["round and closed", [[-2, 0, -2], [2, 0.6, -2], [2, 1.2, 2], [-2, 0.6, 2]], true], // prettier-ignore
    ["level, then rising", [[0, 1, 0], [4, 1, 0], [4, 2.4, 4]], false], // prettier-ignore
  ])("%s: a long piece ends at the corner, at most half its depth past it", (_, path, closed) => {
    const e = expand(along("beam", path, { sink: 0, ...(closed ? { closed } : {}) }));
    expect(past(e.pieces, path, closed)).toBeLessThan(0.07 + 0.08);
    expect(apart(e.pieces, closed)).toEqual([]);
  });
});

describe("an upright stretch between others", () => {
  it("ends at its corners at every height, the same on both sides of a frame", () => {
    for (let h = 2; h < 8; h += 0.37)
      for (const rise of [0.3, 1, 2.4]) {
        const e = expand(
          along(
            ["beam", "post", "lump"],
            [
              [0, 0, 0],
              [0, h, 0],
              [3, h + rise, 0],
              [6, h, 0],
              [6, 0, 0],
            ],
            { sink: 0 },
          ),
        );
        const topOf = (side: (x: number) => boolean): number =>
          Math.max(...e.pieces.filter((p) => key(p) === "post" && side(p.x)).map((p) => placedBox(p).max.y));
        const [left, right] = [topOf((x) => x < 3), topOf((x) => x > 3)];
        // (half its depth past the corner, and the hair every other piece stands off its neighbour)
        for (const t of [left, right]) expect(Math.abs(t - h), `${h} ${rise}`).toBeLessThan(0.14 + 0.04);
        // (a hair, or two for an odd last piece)
        expect(Math.abs(left - right), `${h} ${rise}`).toBeLessThan(0.08);
        expect(apart(e.pieces, false)).toEqual([]);
      }
  });
});

describe("time", () => {
  it("a long line folded up inside one big piece, laid 30 times round, holds nobody up", () => {
    const zigzag = Array.from({ length: 64 }, (_, i): [number, number, number] => [
      i % 2 ? 2.4 : -2.4,
      (i % 3) * 0.3 + 40,
      (i % 5) * 0.4,
    ]);
    const start = performance.now();
    expand({ op: "ring", axis: "x", centre: [0, 30, 0], count: 30, parts: [along("huge", zigzag)] });
    // (1.6 s alone; 50 s before pieces stopped following a line folded up inside them)
    expect(performance.now() - start).toBeLessThan(8000);
  });
});

describe("the early count refuses only what could not be laid", () => {
  it("a quarter-high tile going 2 up, and a list whose pieces share the path", () => {
    expect(expand(along("floor", [[0.5, 0, 0.5], [0.5, 2, 0.5]])).pieces).toHaveLength(8); // prettier-ignore
    const e = expand(along(["post", "beam"], [[0, 0, 0], [0, 200, 0], [250, 200, 0]])); // prettier-ignore
    expect(e.problems).toEqual([]);
    expect(e.pieces.length).toBeLessThan(300);
  });
});

describe("a list of pieces", () => {
  it("each place gets the one that makes the thinnest line at the slope there", () => {
    const list: Key[] = ["beam", "post", "lump"];
    const used = (path: Array<[number, number, number]>): string[] => [
      ...new Set(expand(along(list, path)).pieces.map(key)),
    ];
    expect(
      used([
        [0, 0, 0],
        [6, 0.01, 0],
      ]),
    ).toEqual(["beam"]);
    expect(
      used([
        [0, 0, 0],
        [0, 6, 0],
      ]),
    ).toEqual(["post"]);
    expect(
      used([
        [0, 0, 0],
        [4, 4, 0],
      ]),
    ).toEqual(["lump"]);
    const hoop = expand(along(list, { centre: [0, 5, 0], radius: 5, axis: "z" }));
    expect(new Set(hoop.pieces.map(key))).toEqual(new Set(list));
    expect(apart(hoop.pieces, true)).toEqual([]);
  });

  it("the order of the list says nothing, on level stretches too", () => {
    const laid = (list: Key[], path: Parameters<typeof along>[1]) =>
      expand(along(list, path)).pieces.map((p) => [key(p), p.x, p.y, p.z, p.yaw]);
    const paths: Array<Parameters<typeof along>[1]> = [
      [
        [0, 0],
        [6, 0],
      ],
      [
        [0, 0, 0],
        [6, 0, 0],
        [6, 5, 0],
        [0, 5, 0],
      ],
      { centre: [0, 5, 0], radius: 4, axis: "z" },
    ];
    for (const path of paths)
      expect(laid(["post", "lump", "beam"], path)).toEqual(laid(["beam", "post", "lump"], path));
    expect(new Set(laid(["post", "beam"], paths[0] as (typeof paths)[number]).map(([k]) => k))).toEqual(
      new Set(["beam"]),
    );
  });

  it("the result says what the line is made of, and when its piece makes it thick", () => {
    expect(
      expand(
        along("lump", [
          [0, 0, 0],
          [3, 3, 0],
        ]),
      ).notes[0],
    ).toMatch(/: \d+ lump$/);
    expect(
      expand(
        along("beam", [
          [0, 0, 0],
          [3, 3, 0],
        ]),
      ).notes[0],
    ).toMatch(
      /: \d+ beam; up to 1\.5\d thick, since none can tilt: a piece about as long as it is tall makes it thinner$/,
    );
  });
});

describe("arcs and smooth curves", () => {
  it.each(PROPS)("%s: a full circle meets itself at every radius, about every axis", (piece) => {
    for (const radius of [0.9, 2, 3.7, 6])
      for (const axis of ["x", "y", "z"] as const) {
        const e = expand(along(piece, { centre: [0, 7, 0], radius, axis }));
        expect(e.problems).toEqual([]);
        expect(e.pieces.length).toBeGreaterThan(3);
        expect(apart(e.pieces, true), `${radius} about ${axis}`).toEqual([]);
      }
  });

  it("an arc counts from east (north, about x) up to the top", () => {
    const quarter = expand(along("lump", { centre: [0, 0, 0], radius: 3, axis: "z", from: 0, to: 90 }));
    expect(quarter.pieces.every((p) => p.x > -0.3 && p.y > -0.5)).toBe(true);
    const north = expand(along("lump", { centre: [0, 0, 0], radius: 3, axis: "x", from: 0, to: 45 }));
    expect(north.pieces.every((p) => p.z > 1.5 && Math.abs(p.x) < 0.1)).toBe(true);
    const level = expand(along("lump", { centre: [0, 1, 0], radius: 3, axis: "y", from: 90, to: 180 }));
    // (the bottom of the pieces lies on a level path, their middle on an upright arc)
    expect(level.pieces.every((p) => p.z > -0.3 && p.x < 0.3 && Math.abs(p.y - 1) < 0.05)).toBe(true);
    expect(placedBox(quarter.pieces.at(-1) as Placed).max.y).toBeCloseTo(3 + 0.21, 0);
  });

  it("a smooth curve passes its points and leaves no gap", () => {
    const path: Array<[number, number, number]> = [
      [3, 0, 0],
      [0, 1, 3],
      [-3, 2, 0],
      [0, 3, -3],
      [3, 4, 0],
    ];
    const e = expand(along("lump", path, { smooth: true }));
    expect(apart(e.pieces, false)).toEqual([]);
    for (const [x, , z] of path)
      expect(Math.min(...e.pieces.map((p) => Math.hypot(p.x - x, p.z - z)))).toBeLessThan(0.45);
    // (rounder than the straight stretches between them, whose middles lie 2.1 from the axis)
    expect(Math.min(...e.pieces.map((p) => Math.hypot(p.x, p.z)))).toBeGreaterThan(2.3);
  });
});

describe("a ring about a level line", () => {
  const spoke = along("lump", [
    [0, 3, 0],
    [0, 6, 0],
  ]);
  it("carries a line's path round and lays it again there, the way an arc counts", () => {
    const e = expand({ op: "ring", axis: "z", centre: [0, 3, 0], every: 100, count: 3, parts: [spoke] });
    expect(e.problems).toEqual([]);
    const ends = [0, 1, 2].map((k) => {
      const own = e.pieces.filter((p) => p.group?.path.endsWith(`#${k}`) === true);
      expect(apart(own, false)).toEqual([]);
      return own.reduce((a, p) => (Math.hypot(p.x, p.y - 3) > Math.hypot(a.x, a.y - 3) ? p : a));
    });
    // (degrees from east, over the top: up, then 100° and 200° further on)
    const at = ends.map((p) => ((Math.atan2(p.y + 0.21 - 3, p.x) * 180) / Math.PI + 360) % 360);
    for (const [k, deg] of [90, 190, 290].entries()) expect(Math.abs((at[k] ?? 0) - deg)).toBeLessThan(5);
  });

  it("moves any other part round upright, as written", () => {
    const e = expand({
      op: "ring",
      axis: "x",
      centre: [0, 3, 0],
      count: 5,
      parts: [{ piece: "post", at: [0.5, 4, 0], turn: 30 }],
    });
    expect(e.pieces).toHaveLength(5);
    expect(e.pieces.every((p) => p.yaw === 30 && Math.abs(p.x - 0.5) < 1e-9)).toBe(true);
    const r = e.pieces.map((p) => Math.hypot(p.y + 1 - 3, p.z));
    expect(Math.max(...r) - Math.min(...r)).toBeLessThan(1e-9);
  });
});

describe("what a line does not take is refused, with the way out", () => {
  const refusal = (part: AssemblyPart): string => {
    const [p] = expand(part).problems;
    return `${p?.message ?? ""} | ${p?.hint ?? ""}`;
  };
  const arc = { centre: [0, 3, 0], radius: 2, axis: "z" } as const;
  it.each<[string, AssemblyPart, RegExp]>([
    ["an arc with y", along("lump", { ...arc }, { y: 1 }), /takes no y, closed or smooth \| .*centre/],
    ["an arc the wrong way", along("lump", { ...arc, from: 90, to: 20 }), /from 90 to 20 \| .*300 to 420/],
    [
      "two smooth points",
      along(
        "lump",
        [
          [0, 0],
          [1, 0],
        ],
        { smooth: true },
      ),
      /at least three points/,
    ],
    [
      "a list and a slope",
      along(
        ["lump", "beam"],
        [
          [0, 0],
          [1, 0],
        ],
        { slope: "beam" },
      ),
      /leave slope out/,
    ],
    ["a tile on a curve", along("tile", { ...arc }), /tile, and a curve is laid from props \| .*kind:prop/],
    [
      "a repeated point",
      along("lump", [
        [0, 1, 0],
        [0, 1, 0],
      ]),
      /has no length \| leave repeated points out/,
    ],
    [
      "too long a line",
      along("lump", [
        [0, 0],
        [250, 0],
        [250, 250],
        [0, 250],
      ]),
      /at least 1501 pieces, over 1024/,
    ],
    [
      "a level ring's centre of two numbers",
      { op: "ring", axis: "z", centre: [0, 0], count: 3, parts: [{ piece: "lump", at: [0, 1, 0] }] },
      /two numbers \| give centre \[x, y, z\]/,
    ],
    [
      "an upright ring's centre of three",
      { op: "ring", centre: [0, 0, 0], count: 3, parts: [{ piece: "lump", at: [0, 1, 0] }] },
      /three numbers.* \| give centre \[x, z\]/,
    ],
    [
      "face on a level ring",
      {
        op: "ring",
        axis: "x",
        centre: [0, 0, 0],
        count: 3,
        face: "in",
        parts: [{ piece: "lump", at: [0, 1, 0] }],
      },
      /leave them out with axis/,
    ],
  ])("%s", (_, part, says) => {
    expect(refusal(part)).toMatch(says);
  });
});
