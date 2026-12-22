/**
 * Where people can go on a built thing (generator 9, switch `assemblyWalk`; arrange/assemblyWalk.ts, walkSpace.ts,
 * walkWays.ts): on synthetic pieces of known size, at many turns and offsets. A closed place stays closed however thin
 * its pieces, a gap people fit through is found, a floor is one floor over the slits between its boards, a way is
 * believed only where it is stated and could be true, and what shuts a floor is said.
 */
import { describe, expect, it } from "vitest";
import type { AssemblyPart, AssemblyPiece, MapPlan } from "../../../src/contracts/plan";
import { expandAssembly, libraryOf } from "../../../src/arrange";
import type { WalkResult } from "../../../src/arrange/assemblyWalk";
import type { Way } from "../../../src/arrange/walkWays";
import { designWalk, peopleWords, walkFindings } from "../../../src/compile/verify/assemblyWalk";
import type { Assembly } from "../../../src/contracts/plan";
import { rotateXZ } from "../../../src/util/turn";

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** A measured prop; `low`: the end its top slopes down to, when it does. */
function snap(n: number, name: string, x: number, y: number, z: number, low?: "S" | "W"): AssemblyPiece {
  const end = (side: "N" | "E" | "S" | "W", half: number) =>
    ({ lo: 0, hi: side === low ? 0.2 * y : y, across: [-half, half] }) as const;
  return {
    id: uuid(n),
    name,
    kind: "prop",
    size: { x, y, z },
    originAt: "center",
    boundsCenter: { x: 0, y: y / 2, z: 0 },
    visible: { min: { x: -x / 2, y: 0, z: -z / 2 }, max: { x: x / 2, y, z: z / 2 } },
    ends: {
      N: end("N", x / 2),
      S: end("S", x / 2),
      E: end("E", z / 2),
      W: end("W", z / 2),
      ...(low ? { slope: (0.8 * y) / (low === "S" ? z : x) } : {}),
    },
    like: ["block", "grey"],
  };
}
/** A piece as measured round and uneven: its ends lie low and at a slope, its middle high over both. */
function lumpOf(p: AssemblyPiece): AssemblyPiece {
  if (!p.ends) return p;
  const low = (hi: number) => ({ lo: 0, hi, across: [-0.5, 0.5] }) as const;
  return { ...p, ends: { ...p.ends, S: low(0.2), N: low(0.75), slope: 0.4 } };
}
const PIECES = {
  board: snap(1, "board", 1, 0.2, 1),
  sheet: snap(2, "sheet", 1.6, 2.6, 0.03),
  block: snap(3, "block", 1, 2.6, 0.45),
  picket: snap(4, "picket", 0.25, 2.6, 0.25),
  leaf: snap(5, "leaf", 1, 2.2, 0.12),
  rungs: snap(6, "rungs", 0.6, 2, 0.1),
  step: snap(7, "step", 1, 1, 1, "S"),
  stepw: snap(8, "west step", 1, 1, 1, "W"),
  panel: snap(9, "panel", 1, 3, 0.3),
  leaning: snap(10, "leaning ladder", 0.5, 2, 0.76),
  lump: lumpOf(snap(11, "lump", 1.4, 1.7, 1.4)),
  side: snap(12, "side", 4, 2.8, 0.2),
  plate: snap(13, "plate", 4, 0.2, 4),
  sill: snap(14, "sill", 1, 0.9, 0.3),
};
type Extra = Partial<Pick<Assembly, "decks" | "ways">>;

function planOf(parts: AssemblyPart[], more: Extra = {}, others: Assembly[] = []): MapPlan {
  const pieces = Object.fromEntries(Object.entries(PIECES).map(([k, p]) => [k, p.id]));
  return {
    generator: 9,
    levels: [],
    assemblies: [{ id: "a", name: "a", pieces, parts, ...more }, ...others.map((o) => ({ ...o, pieces }))],
    pieces: Object.fromEntries(Object.values(PIECES).map((p) => [p.id, p])),
  } as unknown as MapPlan;
}

function walk(parts: AssemblyPart[], more: Extra = {}, base = 0, others: Assembly[] = []): WalkResult {
  const plan = planOf(parts, more, others);
  const e = expandAssembly("a", libraryOf(plan));
  expect(e.problems).toEqual([]);
  return designWalk(plan, e.pieces, e, () => -base);
}

const square = (r: number): Array<[number, number]> => [
  [-r, -r],
  [r, -r],
  [r, r],
  [-r, r],
];
/** Four walls of one piece round a yard `r` each way, the south one open `gap` wide. */
function yard(piece: string, r: number, gap = 0): AssemblyPart[] {
  const c = square(r);
  const side = (i: number): AssemblyPart => ({
    op: "along",
    piece,
    path: [c[i] ?? [0, 0], c[(i + 1) % 4] ?? [0, 0]],
    sink: 0,
  });
  if (gap === 0) return [0, 1, 2, 3].map(side);
  return [
    { op: "along", piece, path: [[-r, -r], [-gap / 2, -r]], sink: 0 }, // prettier-ignore
    { op: "along", piece, path: [[gap / 2, -r], [r, -r]], sink: 0 }, // prettier-ignore
    side(1),
    side(2),
    side(3),
  ];
}
const inside = (w: WalkResult): boolean => !w.floors.some((f) => f.ground && !f.reached);
const floorAt = (w: WalkResult, y: number) =>
  w.floors.find((f) => !f.ground && y >= f.lo - 0.1 && y <= f.hi + 0.1);
/** A floor of boards, n by m, its top at `y`, its south-west corner's board at (x, z). */
const boards = (y: number, n: number, m: number, x: number, z: number, pitch = 1): AssemblyPart => ({
  op: "grid",
  step: [pitch, pitch],
  counts: [n, m],
  parts: [{ piece: "board", at: [x, y - 0.2, z] }],
});

describe("closed and open places", () => {
  it("a yard closed by sheets 0.03 thick stays shut at every turn and offset", () => {
    for (let turn = 0; turn < 90; turn += 15)
      for (let off = 0; off < 0.25; off += 0.05) {
        const w = walk([{ op: "group", turn, at: [off, 0, off / 2], parts: yard("sheet", 2.4 + off) }]);
        expect(inside(w), `${turn}° ${off}`).toBe(false);
      }
  });

  it("a gap of 0.8 or more is always found, one of 0.6 never", () => {
    for (const [gap, found] of [
      [0.6, false],
      [0.8, true],
      [1, true],
    ] as const)
      for (let turn = 0; turn < 90; turn += 15)
        for (const off of [0, 0.04, 0.09]) {
          const w = walk([{ op: "group", turn, at: [off, 0, 0.7 * off], parts: yard("block", 2.5, gap) }]);
          expect(inside(w), `${gap} ${turn}° ${off}`).toBe(found);
        }
  });

  it("says what shuts it: too low, too narrow, a step, one piece that may be a door, or closed all round", () => {
    const lintel = (y: number): AssemblyPart => ({ piece: "board", at: [0, y, -2.5] });
    const why = (parts: AssemblyPart[]): string => walk(parts).floors.find((f) => !f.reached)?.why ?? "";
    expect(why([...yard("block", 2.5, 0.96), lintel(1.6)])).toMatch(/only about 1\.5 tiles of headroom/);
    expect(why(yard("block", 2.5, 0.55))).toMatch(/only about 0\.\d+ wide/);
    expect(why(yard("block", 2.5))).toMatch(/closed all round|"block" closes the way/);
    // (a pen low enough to look over is closed too: nobody climbs it)
    for (const high of [0.8, 1.2, 1.8])
      expect(why([{ op: "group", at: [0, high - 2.6, 0], parts: yard("block", 2.5) }]), String(high)).toMatch(
        /^it is closed all round$|^"block" closes the way/,
      );
    expect(why([...yard("block", 2.5, 1), { piece: "leaf", at: [0, 0, -2.5] }])).toMatch(
      /^"leaf" closes the way; .* state a way through it/,
    );
    const high = walk([boards(0.8, 3, 3, -1, -1)], {
      decks: [{ x0: -1.5, z0: -1.5, x1: 1.5, z1: 1.5, y: 0.8 }],
    });
    expect(high.floors.find((f) => !f.ground)?.why).toMatch(/a step of about 1 on the way/);
  });

  it("says where it is shut, and by which piece", () => {
    /** The place and the piece that the first shut floor names. */
    const where = (parts: AssemblyPart[], turn = 0) => {
      const said = walk([{ op: "group", turn, parts }]).floors.find((f) => !f.reached)?.why ?? "";
      const m = /, at \(([-\d.]+), ([-\d.]+), ([-\d.]+)\) by "(\w+)"/.exec(said);
      const { x, z } = rotateXZ(Number(m?.[1]), Number(m?.[3]), -turn);
      return { x, z, by: m?.[4] };
    };
    for (const turn of [0, 90]) {
      const low = where([...yard("block", 2.5, 0.96), { piece: "board", at: [0, 1.6, -2.5] }], turn);
      expect(low.by).toBe("board");
      expect(Math.hypot(low.x, low.z + 2.5), `low ${turn}°`).toBeLessThan(1);
      const narrow = where(yard("block", 2.5, 0.55), turn);
      expect(narrow.by).toBe("block");
      expect(Math.hypot(narrow.x, narrow.z + 2.5), `narrow ${turn}°`).toBeLessThan(1);
    }
    // (a sill in the only gap, before a floor)
    const floor = boards(0.3, 4, 4, -1.5, -1.5);
    const sill = where([...yard("block", 2.5, 1), floor, { piece: "sill", at: [0, 0, -2.5] }]);
    expect(sill.by).toBe("sill");
    expect(Math.hypot(sill.x, sill.z + 2.5)).toBeLessThan(1);
  });
});

describe("floors", () => {
  it("raised boards 0 to 0.1 apart are one floor, reached whole, at any turn", () => {
    for (const slit of [0, 0.02, 0.05, 0.08, 0.1])
      for (const turn of [0, 30, 45]) {
        const w = walk([{ op: "group", turn, parts: [boards(0.45, 6, 6, -2.5, -2.5, 1 + slit)] }]);
        expect(
          w.floors.map((f) => f.reached),
          `${slit} ${turn}°`,
        ).toEqual([true]);
        expect(w.floors[0]?.area ?? 0).toBeGreaterThan(33);
      }
  });

  it("is reached up to a step high, and from the drop side not", () => {
    const decks = [{ x0: -2, z0: -2, x1: 2, z1: 2, y: 0.2 }];
    const at = (base: number) => walk([boards(0.2, 4, 4, -1.5, -1.5)], { decks }, base);
    expect(floorAt(at(0), 0.2)?.reached).toBe(true);
    expect(floorAt(at(0.25), 0.2)?.reached).toBe(true);
    expect(floorAt(at(3), 0.2)).toMatchObject({ reached: false, why: "nothing leads up to it" });
    expect(at(3).decks).toMatchObject([{ stands: 1, reached: 0 }]);
  });

  it("steps lead up only the way they slope, along either side of the piece", () => {
    for (const [piece, right] of [
      ["step", 0],
      ["stepw", 270],
    ] as const)
      for (const turn of [0, 90, 180, 270]) {
        const flight = [0, 1, 2].map((k): AssemblyPart => ({ piece, at: [0, k, k], turn }));
        const w = walk([...flight, boards(3, 2, 2, 0, 3)], {
          decks: [{ x0: -0.5, z0: 2.5, x1: 1.5, z1: 4.5, y: 3 }],
        });
        expect(floorAt(w, 3)?.reached, `${piece} ${turn}°`).toBe(turn === right);
      }
  });
});

describe("what the review of this measure found", () => {
  it("a ring of tall lumps whose ends slope is closed, not a ramp", () => {
    const w = walk([{ op: "ring", centre: [0, 0], count: 12, parts: [{ piece: "lump", at: [0, 0, -2.4] }] }]);
    expect(inside(w)).toBe(false);
    expect(w.floors.some((f) => !f.ground && f.reached)).toBe(false);
  });

  it("a gap in the floor is the reason, with its width, not that nothing leads up", () => {
    for (const gap of [0.2, 0.4, 0.7]) {
      const flight: AssemblyPart = {
        op: "run",
        step: [0, 0.5, 0.5],
        count: 6,
        parts: [{ piece: "board", at: [0, 0.3, -3 - gap] }],
      };
      const w = walk([boards(3, 4, 4, -1.5, 0.5), flight], {
        decks: [{ x0: -2, z0: 0, x1: 2, z1: 4, y: 3 }],
      });
      const why = floorAt(w, 3)?.why ?? "";
      const said = Number(/^there is a gap of about (\d\.\d) in the floor on the way/.exec(why)?.[1]);
      expect(Math.abs(said - gap), `${gap}: ${why}`).toBeLessThan(0.15);
    }
  });

  it("every unreached floor is told: those inside first, open ones by name", () => {
    /** Three storeys of boards in a closed shaft, a flat roof over it, a way to the first of them only. */
    const w = walk(
      [
        ...[0, 3, 6, 9].flatMap((y): AssemblyPart[] => [
          { op: "group", at: [0, y, 0], parts: yard("panel", 2.5) },
        ]),
        ...[3, 6, 9, 12].map((y) => boards(y, 5, 5, -2, -2)),
      ],
      {},
    );
    const said = peopleWords(w);
    expect(said).toHaveLength(2);
    expect(said[0]).toMatch(/^NOT reached: /);
    for (const f of ["the ground inside it", "a floor inside at 3", "inside at 6", "inside at 9"])
      expect(said[0]).toContain(f);
    expect(said[1]).toMatch(/^Also NOT reached: .*a floor at 12/);
    const open = peopleWords(walk([boards(3, 4, 4, -1.5, -1.5)]));
    expect(open.at(-1)).toMatch(/^Also NOT reached: a floor at 3, 14(\.\d)? square tiles\.$/);
  });

  it("people come from the ground there is: a low floor in a small room is reached", () => {
    const e = expandAssembly("a", libraryOf(planOf([boards(0.25, 4, 4, -1.5, -1.5)])));
    for (const half of [2.4, 3, 3.5]) {
      const room = (x: number, z: number): number | null =>
        Math.max(Math.abs(x), Math.abs(z)) < half ? 0 : null;
      const w = designWalk(planOf([]), e.pieces, e, room);
      expect(floorAt(w, 0.25)?.reached, String(half)).toBe(true);
    }
    /** The ground goes on to the south; the low floor stands behind a gap in it, 1 wide, on three sides and north. */
    const pit = (x: number, z: number): number | null => {
      const far = Math.max(Math.abs(x), Math.abs(z));
      return far > 2.5 && (far < 3.5 || z > 0) ? null : 0;
    };
    expect(floorAt(designWalk(planOf([]), e.pieces, e, pit), 0.25)?.reached).toBe(false);
    const none = designWalk(planOf([]), e.pieces, e, () => null);
    expect(floorAt(none, 0.25)?.why).toMatch(/no open ground round it/);
  });

  it("a block of many shut rooms is told in a few seconds", () => {
    const rooms: AssemblyPart = {
      op: "stack",
      rise: 3,
      count: 5,
      parts: [
        { op: "grid", step: [4, 4], counts: [5, 6], parts: [{ piece: "side", at: [2, 0.2, 0] }] },
        { op: "grid", step: [4, 4], counts: [6, 5], parts: [{ piece: "side", at: [0, 0.2, 2], turn: 90 }] },
        { op: "grid", step: [4, 4], counts: [5, 5], parts: [{ piece: "plate", at: [2, 0, 2] }] },
      ],
    };
    const start = performance.now();
    const said = peopleWords(walk([rooms]));
    // (0.6 s alone; 20 s when every shut floor's reason was worked out)
    expect(performance.now() - start).toBeLessThan(6000);
    expect(said.at(-1)).toMatch(/and \d+ more\.$/);
  });
});

describe("ways", () => {
  const through: Way[] = [{ from: [0, 0, -3.6], to: [0, 0, -1.4] }];
  const shut = (extra: AssemblyPart[], gap = 1): WalkResult =>
    walk([...yard("block", 2.5, gap), ...extra], { ways: through });
  const door = (z: number): AssemblyPart => ({ piece: "leaf", at: [0, 0, z] });

  it("a door is passed only with a way, which names it; three pieces may stand in it", () => {
    expect(inside(walk([...yard("block", 2.5, 1), door(-2.5)]))).toBe(false);
    const w = shut([door(-2.5)]);
    expect(inside(w)).toBe(true);
    expect(w.floors.find((f) => f.ground)?.byWay).toBe(true);
    expect(w.ways[0]?.verdict).toMatchObject({
      ok: true,
      why: expect.stringMatching(/^through leaf, taken/) as string,
    });
    expect(inside(shut([door(-2.3), door(-2.5), door(-2.7)]))).toBe(true);
  });

  it.each<[string, () => WalkResult, RegExp]>([
    [
      "four doors one behind another",
      () => shut([-2.1, -2.3, -2.5, -2.7].map(door)),
      /4 pieces stand in it .* at most 3/,
    ],
    [
      "a fence of narrow posts",
      () =>
        shut([
          { op: "run", step: [0.24, 0, 0], count: 5, parts: [{ piece: "picket", at: [-0.48, 0, -2.5] }] },
        ]),
      /picket closes it and is no doorway/,
    ],
    [
      "a low wall across it",
      () => shut([{ op: "stack", rise: 0.2, count: 5, parts: [{ piece: "board", at: [0, 0, -2.5] }] }]),
      /board closes it and is no doorway/,
    ],
    [
      "an end inside a wall",
      () => walk(yard("block", 2.5), { ways: [{ from: [0, 0, -3.6], to: [0, 0, -2.5] }] }),
      /nobody can stand where it ends/,
    ],
  ])("fails: %s", (_, make, why) => {
    const w = make();
    expect(w.ways[0]?.verdict).toMatchObject({ ok: false, why: expect.stringMatching(why) as string });
    expect(inside(w)).toBe(false);
  });

  it("a level way over open air passes a gap of 0.5, not 0.6", () => {
    for (const [gap, ok] of [
      [0.5, true],
      [0.6, false],
      [3, false],
    ] as const) {
      const [a, b] = [-gap / 2 - 2.5, gap / 2 + 0.5];
      const w = walk([boards(3, 3, 3, a, -1), boards(3, 3, 3, b, -1)], {
        ways: [{ from: [-gap / 2 - 1, 3, 0], to: [gap / 2 + 1, 3, 0] }],
      });
      expect(w.ways[0]?.verdict.ok, String(gap)).toBe(ok);
      if (!ok) expect(w.ways[0]?.verdict.why).toMatch(/no floor under it for \d/);
    }
  });

  describe("climbs", () => {
    /** Boards at 4 with a hole (or not) over a ladder of `n` sections. */
    const loft = (n: number, hole = true): AssemblyPart[] => [
      boards(4, 4, hole ? 2 : 4, -1.5, -1.5),
      ...(hole ? [boards(4, 1, 2, -1.5, 0.5), boards(4, 1, 2, 1.5, 0.5)] : []),
      ...(n > 0
        ? [
            {
              op: "stack",
              rise: 1.9,
              count: n,
              role: "member",
              parts: [{ piece: "rungs", at: [0.6, 0, 1.3] }],
            } satisfies AssemblyPart as AssemblyPart,
          ]
        : []),
    ];
    // (written to end across the hole: people step off beside the ladder and walk round)
    const up: Way[] = [{ from: [0.6, 0, 0.9], to: [0, 4, -0.8] }];
    const verdict = (parts: AssemblyPart[]) => walk(parts, { ways: up }).ways[0]?.verdict;

    it("up a ladder through a hole, naming what is held", () => {
      const w = walk(loft(2), { ways: up });
      expect(w.ways[0]?.verdict).toMatchObject({ ok: true, why: "a climb, holding rungs" });
      expect(floorAt(w, 4)).toMatchObject({ reached: true, byWay: true });
    });
    it("fails with no hole, with nothing to hold, and where the ladder stops half way", () => {
      expect(verdict(loft(2, false))).toMatchObject({
        ok: false,
        why: "there is no opening to climb through",
      });
      expect(verdict(loft(0))?.why).toMatch(/nothing to hold between 0 and/);
      expect(verdict(loft(1))?.why).toMatch(/nothing to hold between [12]\.\d+ and (3\.\d+|4)/);
    });

    /** A platform at 3 with its edge at z = 0, and a ladder of two sections `off` clear of it, written `foot` before it. */
    const beside = (piece: string, off: number, foot: number, turn = 0) =>
      walk(
        [
          {
            op: "group",
            turn,
            parts: [
              boards(3, 4, 4, -1.5, 0.5),
              { op: "stack", rise: 1.95, count: 2, role: "member", parts: [{ piece, at: [0, 0, -off] }] },
            ],
          },
        ],
        turn === 0
          ? { ways: [{ from: [0, 0, -off - foot], to: [0, 3, 0.6] }] }
          : { ways: [{ from: [-off - foot, 0, 0], to: [0.6, 3, 0] }] },
      ).ways[0]?.verdict;
    it("holds on a thin ladder and on a leaning one as deep as it is wide, from in front of it or at it", () => {
      for (const turn of [0, 90])
        for (const foot of [0, 0.3, 0.6]) {
          expect(beside("rungs", 0.15, foot, turn), `${foot} ${turn}`).toMatchObject({ ok: true });
          expect(beside("leaning", 0.45, foot, turn), `${foot} ${turn}`).toMatchObject({ ok: true });
        }
    });
    it("fails where the ladder stands clear of the floor, saying the gap", () => {
      for (const off of [0.8, 1.2, 2, 3])
        expect(beside("rungs", off, 0.6 * Math.min(1, off))?.why, String(off)).toMatch(
          /^there is a gap of (0\.7|1\.1|1\.9|2\.9)\d? between the top of rungs and the floor there$/,
        );
    });
    it("does not go through the wall it holds on to", () => {
      const w = walk([...yard("panel", 2), boards(1, 4, 4, -1.5, -1.5)], {
        ways: [{ from: [0.3, 0, -2.8], to: [0.3, 1, -1.2] }],
      });
      expect(w.ways[0]?.verdict).toMatchObject({ ok: false });
      expect(w.ways[0]?.verdict.why).toMatch(/^panel stands between its (foot|top) and the floor there$/);
    });
  });
});

describe("a design placed inside another", () => {
  const hut: Assembly = {
    id: "hut",
    name: "hut",
    pieces: {},
    parts: [...yard("block", 1.5, 1), { piece: "leaf", at: [0, 0, -1.5] }],
    decks: [{ x0: -1, z0: -1, x1: 1, z1: 1, y: 0 }],
    ways: [{ from: [0, 0, -2.4], to: [0, 0, -0.5] }],
  };
  it.each<[string, AssemblyPart]>([
    ["turned and moved", { op: "use", assembly: "hut", at: [3, 0, 1], turn: 60 }],
    [
      "round a ring",
      { op: "ring", centre: [0, 0], count: 3, parts: [{ op: "use", assembly: "hut", at: [0, 0, -6] }] },
    ],
    [
      "mirrored",
      { op: "mirror", axis: "x", line: 0, parts: [{ op: "use", assembly: "hut", at: [4, 0, 0], turn: 90 }] },
    ],
  ])("%s, brings its ways and floors along", (_, part) => {
    const w = walk([part], {}, 0, [hut]);
    expect(w.ways.length).toBeGreaterThan(0);
    expect(w.decks.length).toBe(w.ways.length);
    expect(w.ways.map((v) => v.verdict.why)).toEqual(
      w.ways.map(() => expect.stringMatching(/^through leaf/) as string),
    );
    expect(inside(w)).toBe(true);
  });
});

describe("what is said", () => {
  it("a failed way is a warning, an unreached floor a note, and people's lines are four at most", () => {
    const w = walk([boards(3, 3, 3, -1, -1), ...yard("block", 4)], {
      decks: [{ x0: -1.5, z0: -1.5, x1: 1.5, z1: 1.5, y: 3 }],
      ways: Array.from({ length: 8 }, () => ({ from: [0, 0, -5], to: [0, 0, -4] }) as const),
    });
    const found = walkFindings("thing", w);
    expect(found.map((f) => f.severity)).toEqual([...Array.from({ length: 8 }, () => "warning"), "info"]);
    expect(found[0]?.message).toMatch(/^the way of thing from \(0, 0, -5\) to \(0, 0, -4\) fails: /);
    expect(found[8]?.message).toBe(
      "people reach none of the floor of thing at height 3: nothing leads up to it",
    );
    expect(peopleWords(w).length).toBeLessThanOrEqual(4);
    expect(peopleWords(w)[0]).toMatch(
      /^NOT reached: the ground inside it, [\d.]+ square tiles: .*; a floor at 3, 7.5 square tiles: nothing leads up to it\.$/,
    );
  });

  it("people's lines name every way that holds and up to 8 floors, what is wrong first", () => {
    const floor = (k: number, reached: boolean, meant?: boolean) =>
      ({ lo: k, hi: k, area: 20 - k, reached, byWay: k === 2, covered: false, ground: false, at: [0, k, 0], ...(meant ? { meant, why: `shut ${k % 2}` } : {}) }) as const; // prettier-ignore
    const way = { from: [0, 0, 0], to: [0, 3, 0] } as const;
    const said = peopleWords({
      floors: [...[1, 2, 3].map((k) => floor(k, true)), ...[4, 5, 6].map((k) => floor(k, false, true)), floor(7, false)], // prettier-ignore
      ways: Array.from({ length: 8 }, (_, k) => ({ way, verdict: { ok: true, why: `held ${k}`, joins: null } })), // prettier-ignore
      decks: [],
    });
    expect(said).toEqual([
      "NOT reached: a floor at 4, 16 square tiles; a floor at 6, 14 square tiles: shut 0; a floor at 5, 15 square tiles: shut 1.",
      "Also NOT reached: a floor at 7, 13 square tiles.",
      "Reached: a floor at 1, 19 square tiles; a floor at 2, 18 square tiles (by a way); a floor at 3, 17 square tiles.",
      expect.stringMatching(/^Ways that hold: (from \(0, 0, 0\) to \(0, 3, 0\), held \d(; |\.$)){8}$/),
    ]);
  });

  it("the largest design a plan may have takes well under a second", () => {
    const start = performance.now();
    const w = walk([boards(0.2, 32, 32, -16, -16)]);
    expect(w.floors[0]?.area).toBeGreaterThan(1000);
    expect(performance.now() - start).toBeLessThan(3000);
  });
});
