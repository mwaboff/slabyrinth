/**
 * Synthetic storey plates and room sets for the upper-storey layout tests (resolve/building/storeyLayout.ts), and the
 * drawing a failure prints: rectangles, L, T, plus and notched outlines, long thin plates, towers, big inn plates and
 * attics, under wall flights, ladders and free flights, with and without windows.
 */
import type { Side, Vec2 } from "../../../src/contracts/plan";
import { SIDE_STEP, SIDES } from "../../../src/gen/gridGeometry";
import { faceRuns, key } from "../../../src/resolve/building/footprint";
import {
  type LayoutRoom,
  STANDING,
  type StoreyLayout,
  type StoreyPlate,
  type StoreySet,
  type StoreyUnit,
} from "../../../src/resolve/building/storeyLayout";
import { createPrng, type Prng } from "../../../src/util/prng";

// ───────────────────────────── rooms and sets ─────────────────────────────

export const R = (
  name: string,
  minCells: number,
  minWidth = 3,
  share: readonly [number, number] = [0.15, 0.25],
): LayoutRoom => ({ name, minCells, minWidth, share });
export const LANDING: LayoutRoom = { ...R("Landing", 1, 1, [0.12, 0.2]), doorway: "open" };
export const GUEST = R("Guest room", 9);
const KEEPER = R("Keeper's bedroom", 9);
export const WASH = R("Washroom", 4, 2, [0.05, 0.08]);
export const LINEN = R("Linen store", 4, 2, [0.04, 0.06]);
const OWNER = R("Owner's bedroom", 9, 3, [0.25, 0.35]);
const SMALL = R("Small bedroom", 6);
const STORE = R("Store room", 4, 2, [0.08, 0.12]);
const OFFICE = R("Office", 9);
const STUDY = R("Study", 9);

export const INN: StoreySet<LayoutRoom> = {
  id: "inn",
  landing: LANDING,
  units: [
    { room: GUEST, attached: [WASH], repeat: [2, 4], detachable: true },
    { room: KEEPER },
    { room: WASH, shared: true },
    { room: LINEN, shared: true, optional: true },
  ],
};
export const HOUSE: StoreySet<LayoutRoom> = {
  id: "house",
  landing: LANDING,
  units: [
    { room: OWNER, attached: [WASH] },
    { room: SMALL, optional: true },
    { room: STORE, shared: true },
  ],
};
export const OFFICES: StoreySet<LayoutRoom> = {
  id: "offices",
  landing: LANDING,
  units: [
    { room: OFFICE, repeat: [2, 3] },
    { room: WASH, shared: true },
  ],
};
const BIG_INN: StoreySet<LayoutRoom> = {
  id: "big-inn",
  landing: LANDING,
  units: [
    { room: GUEST, attached: [WASH], repeat: [4, 8] },
    { room: KEEPER, attached: [WASH] },
    { room: WASH, shared: true },
    { room: LINEN, shared: true, optional: true },
  ],
};
export const SETS = [INN, HOUSE, OFFICES, BIG_INN];

/** A set drawn from a seed: one to four units, some repeated, some with an attached room, some shared or optional. */
function randomSet(prng: Prng, id: string): StoreySet<LayoutRoom> {
  const mains = [GUEST, KEEPER, OWNER, SMALL, OFFICE, STUDY];
  const units: StoreyUnit<LayoutRoom>[] = [];
  const n = 1 + prng.int(4);
  for (let i = 0; i < n; i++) {
    const room = prng.pick(mains);
    const repeat = prng.chance(0.3) ? ([1, 2 + prng.int(3)] as const) : undefined;
    units.push({
      room,
      ...(prng.chance(0.35) ? { attached: [prng.pick([WASH, LINEN])] } : {}),
      ...(repeat ? { repeat } : {}),
      ...(prng.chance(0.25) ? { optional: true } : {}),
      ...(prng.chance(0.4) ? { detachable: true } : {}),
    });
  }
  if (prng.chance(0.6))
    units.push({ room: prng.pick([WASH, LINEN, STORE]), shared: true, optional: prng.chance(0.5) });
  return { id, landing: LANDING, units };
}

// ───────────────────────────── plates ─────────────────────────────

export type Cells = Array<[number, number]>;
export const rect = (x0: number, y0: number, w: number, h: number): Cells => {
  const out: Cells = [];
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) out.push([x, y]);
  return out;
};
export const union = (...parts: Cells[]): Cells => {
  const seen = new Map<string, [number, number]>();
  for (const p of parts) for (const c of p) seen.set(key(c[0], c[1]), c);
  return [...seen.values()];
};
const minus = (a: Cells, b: Cells): Cells => {
  const out = new Set(b.map(([x, y]) => key(x, y)));
  return a.filter(([x, y]) => !out.has(key(x, y)));
};

/** A flight along a wall: its stairwell `run` cells along an outer face and its arrival the next cell along. */
function wallFlight(cells: Cells, prng: Prng, run: number): StoreyPlate["arrival"] | null {
  const set = new Set(cells.map(([x, y]) => key(x, y)));
  const runs = SIDES.flatMap((s) => faceRuns(set, s)).filter((r) => r.cells.length >= run + 1);
  if (runs.length === 0) return null;
  const r = prng.pick(runs);
  const start = prng.int(r.cells.length - run);
  const flipped = prng.chance(0.5);
  const line = r.cells.slice(start, start + run + 1);
  const ordered = flipped ? [...line].reverse() : line;
  const at = ordered[run] as [number, number];
  return { kind: "wallFlight", at, cells: ordered.slice(0, run), side: r.side };
}

/** A ladder's hatch: a cell with an outer wall. */
function ladder(cells: Cells, prng: Prng): StoreyPlate["arrival"] {
  const set = new Set(cells.map(([x, y]) => key(x, y)));
  const walled = cells.filter(([x, y]) =>
    SIDES.some((s) => !set.has(key(x + SIDE_STEP[s][0], y + SIDE_STEP[s][1]))),
  );
  const at = prng.pick(walled);
  return { kind: "ladder", at, cells: [at] };
}

/** Windows 1 wide on some outer edges, never two side by side. */
function windows(cells: Cells, prng: Prng, rate: number): NonNullable<StoreyPlate["openings"]> {
  const set = new Set(cells.map(([x, y]) => key(x, y)));
  const out: Array<{ kind: "window"; at: Vec2; side: Side; width: number }> = [];
  for (const s of SIDES)
    for (const r of faceRuns(set, s))
      r.cells.forEach((c, i) => {
        if (i % 3 === 1 && prng.chance(rate)) out.push({ kind: "window", at: c, side: s, width: 1 });
      });
  return out;
}

/** An attic over a rectangle: clear height rising from 0.875 at the eaves by 0.75 a cell toward the ridge. */
export function attic(w: number, h: number, seed: number): StoreyPlate {
  const cells = rect(0, 0, w, h);
  const ridgeX = w >= h;
  const depth = ridgeX ? h : w;
  const clearAt = (x: number, y: number): number => {
    const v = ridgeX ? y : x;
    return 0.5 + 0.75 * (Math.min(v, depth - 1 - v) + 0.5);
  };
  const mid = Math.floor(depth / 2);
  // a free flight up the middle of the strip: its opening along the ridge, the arrival beside it
  const at: [number, number] = ridgeX ? [3, mid] : [mid, 3];
  const hole: Vec2[] = [0, 1, 2].map((t) => (ridgeX ? [t, mid] : [mid, t]) as Vec2);
  return {
    cells,
    seed,
    clearAt,
    ridge: ridgeX ? "x" : "y",
    arrival: { kind: "freeFlight", at, cells: [...hole, at], side: ridgeX ? "W" : "N" },
  };
}

/** An attic under a hipped roof: clear height rising by 0.75 a cell from every wall; a free flight along the ridge. */
export function hippedAttic(w: number, h: number, seed: number): StoreyPlate {
  const clearAt = (x: number, y: number): number => 0.5 + 0.75 * (Math.min(x, y, w - 1 - x, h - 1 - y) + 0.5);
  const mid = Math.floor(h / 2);
  return {
    cells: rect(0, 0, w, h),
    seed,
    clearAt,
    ridge: "x",
    arrival: {
      kind: "freeFlight",
      at: [6, mid],
      cells: [
        [3, mid],
        [4, mid],
        [5, mid],
        [6, mid],
      ],
      side: "W",
    },
  };
}

/** Plate outlines a building's storey can have. */
const OUTLINES: Record<string, () => Cells> = {
  "rect 10x7": () => rect(0, 0, 10, 7),
  "rect 8x8": () => rect(0, 0, 8, 8),
  "long thin 4x16": () => rect(0, 0, 16, 4),
  "long 6x18": () => rect(0, 0, 18, 6),
  "tower 3x3": () => rect(0, 0, 3, 3),
  "tower 5x5": () => rect(0, 0, 5, 5),
  "big inn 12x16": () => rect(0, 0, 12, 16),
  "inn 9x14": () => rect(0, 0, 14, 9),
  "L 12x6+6x6": () => union(rect(0, 0, 12, 6), rect(0, 6, 6, 6)),
  "L 14x7+7x8": () => union(rect(0, 0, 14, 7), rect(7, 7, 7, 8)),
  "T 15x6+5x7": () => union(rect(0, 0, 15, 6), rect(5, 6, 5, 7)),
  "notched 10x8": () => minus(rect(0, 0, 10, 8), rect(4, 0, 2, 2)),
  "notched corner 11x9": () => minus(rect(0, 0, 11, 9), rect(8, 6, 3, 3)),
  "plus 13x13": () => union(rect(4, 0, 5, 13), rect(0, 4, 13, 5)),
};

export interface Case {
  readonly name: string;
  readonly plate: StoreyPlate;
  readonly set: StoreySet<LayoutRoom>;
  /** A plate in two pieces: nothing may be laid. */
  readonly apart?: true;
}

/** Cases drawn from a seed over every outline, arrival and set, with and without windows, then attics. */
export function cases(seed: number, n: number): Case[] {
  const prng = createPrng(seed);
  const out: Case[] = [];
  const names = Object.keys(OUTLINES);
  for (let i = 0; i < n; i++) {
    const name = names[i % names.length] as string;
    const cells = (OUTLINES[name] as () => Cells)();
    const arrival = prng.chance(0.6)
      ? (wallFlight(cells, prng, 3 + prng.int(2)) ?? ladder(cells, prng))
      : ladder(cells, prng);
    const plate: StoreyPlate = {
      cells,
      arrival,
      seed: prng.nextU32(),
      ...(prng.chance(0.5) ? { openings: windows(cells, prng, 0.7) } : {}),
    };
    const set = prng.chance(0.5) ? prng.pick(SETS) : randomSet(prng, `random${i}`);
    out.push({ name: `${name} ${arrival.kind} ${set.id} #${i}`, plate, set });
  }
  for (const [w, h] of [
    [12, 8],
    [8, 14],
    [10, 10],
    [16, 9],
  ] as const)
    for (const set of [INN, HOUSE, OFFICES]) {
      const plate = attic(w, h, prng.nextU32());
      out.push({ name: `attic ${w}x${h} ${set.id}`, plate, set });
      // the review's fuzz shape: the same attic and a row standing apart from it (a plate in two pieces)
      const row = w >= h ? rect(0, h + 1, w, 1) : rect(w + 1, 0, 1, h);
      out.push({
        name: `attic ${w}x${h} + detached row ${set.id}`,
        plate: { ...plate, cells: [...plate.cells, ...row] },
        set,
        apart: true,
      });
    }
  // and a plain plate in two pieces
  const plain = rect(0, 0, 10, 7);
  out.push({
    name: "rect 10x7 + detached row inn",
    plate: {
      cells: [...plain, ...rect(0, 8, 10, 1)],
      seed: prng.nextU32(),
      arrival: wallFlight(plain, prng, 3) ?? ladder(plain, prng),
    },
    set: INN,
    apart: true,
  });
  return out;
}

// ───────────────────────────── drawing ─────────────────────────────

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * The plate as text: `.` landing, `o` the stairwell, `@` the arrival, a capital per main or shared room, its attached
 * rooms in the same letter in lower case; `|` and `-` partitions, `D` doorways, `#` outer walls, `w` windows. In an
 * attic, cells under STANDING are drawn `,` (the landing's) or in lower case (a room's).
 */
export function drawLayout(plate: StoreyPlate, layout: StoreyLayout<LayoutRoom> | null): string {
  const xs = plate.cells.map((c) => c[0]);
  const ys = plate.cells.map((c) => c[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const set = new Set(plate.cells.map(([x, y]) => key(x, y)));
  const owner = new Map<string, number>();
  layout?.rooms.forEach((r, i) => {
    for (const [x, y] of r.cells) owner.set(key(x, y), i);
  });
  const letter = new Map<number, string>();
  let next = 0;
  layout?.rooms.forEach((r, i) => {
    if (i === 0) letter.set(i, ".");
    else if (r.part === "attached") letter.set(i, (letter.get(r.via) ?? "?").toLowerCase());
    else letter.set(i, LETTERS[next++ % LETTERS.length] as string);
  });
  const doors = new Set<string>();
  for (const d of layout?.doorways ?? []) {
    const [dx, dy] = SIDE_STEP[d.side];
    doors.add(`${key(d.at[0], d.at[1])}|${key(d.at[0] + dx, d.at[1] + dy)}`);
    doors.add(`${key(d.at[0] + dx, d.at[1] + dy)}|${key(d.at[0], d.at[1])}`);
  }
  const win = new Set((plate.openings ?? []).map((o) => `${key(o.at[0], o.at[1])},${o.side}`));
  const holes = new Set(plate.arrival.cells.map(([x, y]) => key(x, y)));
  const arrival = key(plate.arrival.at[0], plate.arrival.at[1]);
  const low = (x: number, y: number): boolean =>
    plate.clearAt !== undefined && plate.clearAt(x, y) < STANDING;
  const cellChar = (x: number, y: number): string => {
    const k = key(x, y);
    if (!set.has(k)) return " ";
    if (k === arrival) return "@";
    if (holes.has(k)) return "o";
    const o = owner.get(k);
    if (o === undefined) return "?";
    const ch = letter.get(o) ?? "?";
    if (low(x, y)) return o === 0 ? "," : ch.toLowerCase();
    return ch;
  };
  // the edge on side E or S of cell a (b the cell beyond it)
  const edge = (a: string, b: string, back: Side, vertical: boolean): string => {
    const inA = set.has(a);
    const inB = set.has(b);
    if (!inA && !inB) return " ";
    if (!inA || !inB) {
      const [k, s] = inA ? [a, vertical ? "E" : "S"] : [b, back];
      return win.has(`${k},${s}`) ? "w" : "#";
    }
    if (doors.has(`${a}|${b}`)) return "D";
    if (owner.get(a) === owner.get(b)) return " ";
    return vertical ? "|" : "-";
  };
  const lines: string[] = [];
  for (let y = y0 - 1; y <= y1; y++) {
    if (y >= y0) {
      let row = edge(key(x0 - 1, y), key(x0, y), "W", true);
      for (let x = x0; x <= x1; x++) row += cellChar(x, y) + edge(key(x, y), key(x + 1, y), "W", true);
      lines.push(row);
    }
    let under = "+";
    for (let x = x0; x <= x1; x++) under += edge(key(x, y), key(x, y + 1), "N", false) + "+";
    lines.push(under);
  }
  const dropped = layout?.dropped.map((d) => (d.of ? `${d.name} of ${d.of}` : d.name)).join(", ");
  const head = layout
    ? `${layout.set} ${layout.family}, tried ${layout.tried}${dropped ? `, dropped ${dropped}` : ""}`
    : "nothing laid";
  return `${head}\n${lines.join("\n")}`;
}
