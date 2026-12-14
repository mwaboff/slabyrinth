/**
 * Upper-storey layout families (generator 8, design 09 §1.3, unit U3a; resolve/building/storeyLayout.ts) on synthetic
 * plates: rectangles, L, T and notched outlines, long thin plates, towers, big inn plates and attics, under wall
 * flights, ladders and free flights. Every laid set is whole, every room is reached from the arrival, an attached room
 * is entered only through its main room, a shared room opens off the landing, no room is under its least size, no cell
 * is in two rooms, the landing holds together, at most 64 layouts are built per set, a too-small plate drops whole
 * units and says which, and the same plate gives the same layout whatever ran before. A failure prints the plate.
 */
import { describe, expect, it } from "vitest";
import type { Side, Vec2 } from "../../../src/contracts/plan";
import { SIDE_STEP, SIDES } from "../../../src/gen/gridGeometry";
import { faceRuns, key } from "../../../src/resolve/building/footprint";
import {
  type LayoutRoom,
  layStoreySet,
  SEARCH_CAP,
  STANDING,
  type StoreyLayout,
  type StoreyPlate,
  type StoreySet,
  type StoreyUnit,
  virtualDoor,
} from "../../../src/resolve/building/storeyLayout";
import { createPrng, type Prng } from "../../../src/util/prng";

// ───────────────────────────── rooms and sets ─────────────────────────────

const R = (
  name: string,
  minCells: number,
  minWidth = 3,
  share: readonly [number, number] = [0.15, 0.25],
): LayoutRoom => ({ name, minCells, minWidth, share });
const LANDING: LayoutRoom = { ...R("Landing", 1, 1, [0.12, 0.2]), doorway: "open" };
const GUEST = R("Guest room", 9);
const KEEPER = R("Keeper's bedroom", 9);
const WASH = R("Washroom", 4, 2, [0.05, 0.08]);
const LINEN = R("Linen store", 4, 2, [0.04, 0.06]);
const OWNER = R("Owner's bedroom", 9, 3, [0.25, 0.35]);
const SMALL = R("Small bedroom", 6);
const STORE = R("Store room", 4, 2, [0.08, 0.12]);
const OFFICE = R("Office", 9);
const STUDY = R("Study", 9);

const INN: StoreySet<LayoutRoom> = {
  id: "inn",
  landing: LANDING,
  units: [
    { room: GUEST, attached: [WASH], repeat: [2, 4], detachable: true },
    { room: KEEPER },
    { room: WASH, shared: true },
    { room: LINEN, shared: true, optional: true },
  ],
};
const HOUSE: StoreySet<LayoutRoom> = {
  id: "house",
  landing: LANDING,
  units: [
    { room: OWNER, attached: [WASH] },
    { room: SMALL, optional: true },
    { room: STORE, shared: true },
  ],
};
const OFFICES: StoreySet<LayoutRoom> = {
  id: "offices",
  landing: LANDING,
  units: [{ room: OFFICE, repeat: [2, 3] }, { room: WASH, shared: true }],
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
const SETS = [INN, HOUSE, OFFICES, BIG_INN];

/** A set drawn from a seed: one to five units, some repeated, some with an attached room, some shared or optional. */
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
  if (prng.chance(0.6)) units.push({ room: prng.pick([WASH, LINEN, STORE]), shared: true, optional: prng.chance(0.5) });
  return { id, landing: LANDING, units };
}

// ───────────────────────────── plates ─────────────────────────────

type Cells = Array<[number, number]>;
const rect = (x0: number, y0: number, w: number, h: number): Cells => {
  const out: Cells = [];
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) out.push([x, y]);
  return out;
};
const union = (...parts: Cells[]): Cells => {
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
  const walled = cells.filter(([x, y]) => SIDES.some((s) => !set.has(key(x + SIDE_STEP[s][0], y + SIDE_STEP[s][1]))));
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
function attic(w: number, h: number, seed: number): StoreyPlate {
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
  const hole: Vec2[] = ridgeX
    ? [
        [0, mid],
        [1, mid],
        [2, mid],
      ]
    : [
        [mid, 0],
        [mid, 1],
        [mid, 2],
      ];
  return {
    cells,
    seed,
    clearAt,
    ridge: ridgeX ? "x" : "y",
    arrival: { kind: "freeFlight", at, cells: [...hole, at], side: ridgeX ? "W" : "N" },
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

interface Case {
  readonly name: string;
  readonly plate: StoreyPlate;
  readonly set: StoreySet<LayoutRoom>;
}

/** Cases drawn from a seed over every outline, arrival and set, with and without windows. */
function cases(seed: number, n: number): Case[] {
  const prng = createPrng(seed);
  const out: Case[] = [];
  const names = Object.keys(OUTLINES);
  for (let i = 0; i < n; i++) {
    const name = names[i % names.length] as string;
    const cells = (OUTLINES[name] as () => Cells)();
    const arrival = prng.chance(0.6) ? (wallFlight(cells, prng, 3 + prng.int(2)) ?? ladder(cells, prng)) : ladder(cells, prng);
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
    for (const set of [INN, HOUSE, OFFICES])
      out.push({ name: `attic ${w}x${h} ${set.id}`, plate: attic(w, h, prng.nextU32()), set });
  return out;
}

// ───────────────────────────── drawing ─────────────────────────────

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * The plate as text: `.` landing, `o` the stairwell, `@` the arrival, a capital per main or shared room, its attached
 * rooms in the same letter in lower case; `|` and `-` partitions, `D` doorways, `#` outer walls, `w` windows; `,` marks
 * an attic's low cells (under STANDING) of the landing, and its rooms' low cells are drawn in lower case.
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
  const low = (x: number, y: number): boolean => plate.clearAt !== undefined && plate.clearAt(x, y) < STANDING;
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
  const edge = (a: string, b: string, side: Side, vertical: boolean): string => {
    const inA = set.has(a);
    const inB = set.has(b);
    if (!inA && !inB) return " ";
    if (!inA || !inB) {
      const [k, s] = inA ? [a, side] : [b, side === "E" ? "W" : side === "S" ? "N" : side];
      return win.has(`${k},${s}`) ? "w" : "#";
    }
    if (doors.has(`${a}|${b}`)) return "D";
    if (owner.get(a) === owner.get(b)) return " ";
    return vertical ? "|" : "-";
  };
  const lines: string[] = [];
  for (let y = y0 - 1; y <= y1; y++) {
    if (y >= y0) {
      let row = edge(key(x0 - 1, y), key(x0, y), "E", true);
      for (let x = x0; x <= x1; x++) row += cellChar(x, y) + edge(key(x, y), key(x + 1, y), "E", true);
      lines.push(row);
    }
    let under = "+";
    for (let x = x0; x <= x1; x++) under += edge(key(x, y), key(x, y + 1), "S", false) + "+";
    lines.push(under);
  }
  const head = layout
    ? `${layout.set} ${layout.family}, tried ${layout.tried}${layout.dropped.length ? `, dropped ${layout.dropped.map((d) => (d.of ? `${d.name} of ${d.of}` : d.name)).join(", ")}` : ""}`
    : "nothing laid";
  return `${head}\n${lines.join("\n")}`;
}

// ───────────────────────────── the properties ─────────────────────────────

/** What a layout breaks, in words (empty when it holds). */
function problems(plate: StoreyPlate, set: StoreySet<LayoutRoom>, layout: StoreyLayout<LayoutRoom>): string[] {
  const out: string[] = [];
  const set_ = new Set(plate.cells.map(([x, y]) => key(x, y)));
  const owner = new Map<string, number>();
  layout.rooms.forEach((r, i) => {
    for (const [x, y] of r.cells) {
      const k = key(x, y);
      if (owner.has(k)) out.push(`cell ${k} in rooms ${owner.get(k)} and ${i}`);
      if (!set_.has(k)) out.push(`cell ${k} of room ${i} off the plate`);
      owner.set(k, i);
    }
  });
  if (owner.size !== set_.size) out.push(`${set_.size - owner.size} cells in no room`);
  // sizes
  layout.rooms.forEach((r, i) => {
    if (i === 0) return;
    const xs = r.cells.map((c) => c[0]);
    const ys = r.cells.map((c) => c[1]);
    const w = Math.max(...xs) - Math.min(...xs) + 1;
    const h = Math.max(...ys) - Math.min(...ys) + 1;
    const mw = r.room.minWidth ?? 3;
    if (r.cells.length < r.room.minCells) out.push(`${r.room.name} has ${r.cells.length} cells, under ${r.room.minCells}`);
    if (w < mw || h < mw) out.push(`${r.room.name} is ${w}x${h}, under ${mw}`);
  });
  // the landing: holds the way up, and holds together round the stairwell
  const holes = new Set(plate.arrival.cells.map(([x, y]) => key(x, y)));
  const at = key(plate.arrival.at[0], plate.arrival.at[1]);
  holes.delete(at);
  for (const k of [...holes, at]) if (owner.get(k) !== 0) out.push(`way-up cell ${k} not in the landing`);
  const landing = new Set(
    (layout.rooms[0]?.cells ?? []).map(([x, y]) => key(x, y)).filter((k) => !holes.has(k)),
  );
  const reached = new Set([at]);
  const front = [at];
  while (front.length) {
    const [x, y] = (front.pop() as string).split(",").map(Number) as [number, number];
    for (const s of SIDES) {
      const n = key(x + SIDE_STEP[s][0], y + SIDE_STEP[s][1]);
      if (landing.has(n) && !reached.has(n)) {
        reached.add(n);
        front.push(n);
      }
    }
  }
  if (reached.size !== landing.size) out.push(`landing in pieces (${reached.size} of ${landing.size} reached)`);
  // doorways: on a real wall between the rooms they name, never on the stairwell
  for (const d of layout.doorways) {
    const [dx, dy] = SIDE_STEP[d.side];
    const a = key(d.at[0], d.at[1]);
    const b = key(d.at[0] + dx, d.at[1] + dy);
    if (owner.get(a) !== d.rooms[0] || owner.get(b) !== d.rooms[1]) out.push(`doorway ${a} ${d.side} not between ${d.rooms}`);
    if (holes.has(a) || holes.has(b)) out.push(`doorway ${a} ${d.side} on the stairwell`);
    if (plate.clearAt) {
      const [ax, ay] = d.at;
      if (plate.clearAt(ax, ay) < STANDING || plate.clearAt(ax + dx, ay + dy) < STANDING)
        out.push(`doorway ${a} ${d.side} under the eaves`);
    }
  }
  // every room reached from the landing; an attached room only through its main room; units and shared rooms off the landing
  const reachedRooms = new Set([0]);
  for (let round = 0; round < layout.rooms.length; round++)
    for (const d of layout.doorways)
      if (reachedRooms.has(d.rooms[0]) || reachedRooms.has(d.rooms[1])) {
        reachedRooms.add(d.rooms[0]);
        reachedRooms.add(d.rooms[1]);
      }
  layout.rooms.forEach((r, i) => {
    if (!reachedRooms.has(i)) out.push(`${r.room.name} (${i}) not reached`);
    const ds = layout.doorways.filter((d) => d.rooms.includes(i));
    if (i === 0) return;
    if (ds.length === 0) out.push(`${r.room.name} (${i}) has no doorway`);
    const others = ds.map((d) => (d.rooms[0] === i ? d.rooms[1] : d.rooms[0]));
    if (r.part === "attached") {
      const main = layout.rooms[r.via];
      if (main?.part !== "unit" || main.unit !== r.unit) out.push(`${r.room.name} (${i}) attached to no main room`);
      if (others.some((o) => o !== r.via)) out.push(`${r.room.name} (${i}) opens into ${others} besides its main room ${r.via}`);
    } else if (!others.includes(0)) out.push(`${r.room.name} (${i}) does not open off the landing`);
  });
  // every set whole: each unit's copies laid or dropped, each copy with all its attached rooms or none (and said)
  set.units.forEach((u, ui) => {
    const mains = layout.rooms.map((r, i) => [r, i] as const).filter(([r]) => r.unit === ui && r.part !== "attached");
    const droppedCopies = layout.dropped.filter((d) => d.part === "unit" && d.name === u.room.name).length;
    const full = u.repeat?.[1] ?? 1;
    const least = u.repeat?.[0] ?? 1;
    if (mains.length > full) out.push(`${u.room.name}: ${mains.length} laid, more than ${full}`);
    if (mains.length > 0 && mains.length < least && !u.optional) out.push(`${u.room.name}: ${mains.length} laid, under ${least}`);
    for (const [, mi] of mains) {
      const att = layout.rooms.filter((r) => r.part === "attached" && r.via === mi);
      const want = u.attached?.length ?? 0;
      if (att.length !== 0 && att.length !== want) out.push(`${u.room.name} (${mi}) laid with ${att.length} of ${want} attached rooms`);
      if (att.length === 0 && want > 0) {
        if (!u.detachable) out.push(`${u.room.name} (${mi}) lost its attached rooms but is not detachable`);
        if (!layout.dropped.some((d) => d.part === "attached" && d.of === u.room.name)) out.push(`${u.room.name} (${mi}) lost its attached rooms unsaid`);
      }
    }
    if (droppedCopies !== 0 && droppedCopies + mains.length !== full)
      out.push(`${u.room.name}: ${mains.length} laid and ${droppedCopies} dropped of ${full}`);
  });
  // no room of the set is missing unsaid
  const laidUnits = layout.rooms.filter((r) => r.part === "unit" || r.part === "shared").length;
  const wanted = set.units.reduce((t, u) => t + (u.repeat?.[1] ?? 1), 0);
  const droppedUnits = layout.dropped.filter((d) => d.part === "unit").length;
  if (laidUnits + droppedUnits !== wanted) out.push(`${laidUnits} units laid and ${droppedUnits} dropped of ${wanted}`);
  return out;
}

/** Lays a case, counting the candidates built per set. */
function lay(c: Case): { layout: StoreyLayout<LayoutRoom> | null; tries: Map<string, number> } {
  const tries = new Map<string, number>();
  const layout = layStoreySet(c.plate, c.set, { onTry: (s) => tries.set(s, (tries.get(s) ?? 0) + 1) });
  return { layout, tries };
}

// ───────────────────────────── tests ─────────────────────────────

describe("the properties, over synthetic plates and sets", () => {
  const all = [...cases(1, 70), ...cases(2, 70), ...cases(3, 70)];
  const results = all.map((c) => ({ c, ...lay(c) }));

  it("lays every set whole: rooms reached, attached rooms only through their main room, sizes held, no cell twice", () => {
    for (const { c, layout } of results) {
      if (!layout) continue;
      expect(problems(c.plate, c.set, layout), `${c.name}\n${drawLayout(c.plate, layout)}`).toEqual([]);
    }
  });

  it("builds at most 64 candidate layouts per set, counted as they are built", () => {
    for (const { c, layout, tries } of results) {
      for (const [, n] of tries) expect(n, c.name).toBeLessThanOrEqual(64);
      if (layout) expect(layout.tried).toBe(tries.get(c.set.id) ?? 0);
    }
    expect(SEARCH_CAP).toBe(64);
    // the cap is reached somewhere (big plates with many units), so the count is a real limit
    expect(Math.max(...results.map((r) => r.tries.get(r.c.set.id) ?? 0))).toBe(64);
  });

  it("lays most plates of 40 cells or more (the families are general, not fitted)", () => {
    const big = results.filter((r) => r.c.plate.cells.length >= 40);
    const laid = big.filter((r) => r.layout !== null);
    expect(laid.length / big.length, big.filter((r) => !r.layout).map((r) => r.c.name).join("\n")).toBeGreaterThan(0.9);
  });

  it("uses every family", () => {
    const families = new Set(results.map((r) => r.layout?.family).filter((f) => f !== undefined));
    expect([...families].sort()).toEqual(["L", "corridor", "hall"]);
  });
});

describe("too small for the set", () => {
  it("drops whole units, optional first, and says which", () => {
    const plate: StoreyPlate = { cells: rect(0, 0, 10, 7), seed: 5, arrival: { kind: "ladder", at: [0, 3], cells: [[0, 3]] } };
    const layout = layStoreySet(plate, INN);
    expect(layout, drawLayout(plate, layout)).not.toBeNull();
    const l = layout as StoreyLayout<LayoutRoom>;
    expect(problems(plate, INN, l), drawLayout(plate, l)).toEqual([]);
    expect(l.dropped.length).toBeGreaterThan(0);
    // the optional linen store goes before any guest room
    if (l.dropped.some((d) => d.name === "Guest room")) expect(l.dropped.some((d) => d.name === "Linen store")).toBe(true);
    for (const d of l.dropped) expect(["unit", "attached"]).toContain(d.part);
  });

  it("a detachable unit loses its attached rooms before the unit; one that is not loses the whole unit", () => {
    const plate: StoreyPlate = { cells: rect(0, 0, 9, 7), seed: 11, arrival: { kind: "ladder", at: [0, 0], cells: [[0, 0]] } };
    const fixed: StoreySet<LayoutRoom> = {
      id: "fixed",
      landing: LANDING,
      units: [{ room: GUEST, attached: [WASH], repeat: [1, 4] }],
    };
    const loose: StoreySet<LayoutRoom> = { ...fixed, id: "loose", units: [{ ...fixed.units[0]!, detachable: true }] };
    for (const set of [fixed, loose]) {
      const l = layStoreySet(plate, set);
      expect(l, drawLayout(plate, l)).not.toBeNull();
      expect(problems(plate, set, l!), drawLayout(plate, l)).toEqual([]);
      expect(l!.dropped.length).toBeGreaterThan(0);
      if (set === fixed) expect(l!.dropped.every((d) => d.part === "unit")).toBe(true);
    }
  });

  it("a 3 x 3 tower lays nothing", () => {
    const plate: StoreyPlate = { cells: rect(0, 0, 3, 3), seed: 1, arrival: { kind: "ladder", at: [0, 0], cells: [[0, 0]] } };
    for (const set of SETS) expect(layStoreySet(plate, set)).toBeNull();
  });
});

describe("the families", () => {
  it("corridor: units on both sides of a corridor down the long axis", () => {
    const plate: StoreyPlate = {
      cells: rect(0, 0, 16, 9),
      seed: 3,
      arrival: { kind: "wallFlight", at: [0, 4], cells: [[0, 1], [0, 2], [0, 3]], side: "W" },
    };
    const set: StoreySet<LayoutRoom> = { id: "rooms", landing: LANDING, units: [{ room: GUEST, repeat: [6, 6] }] };
    const l = layStoreySet(plate, set);
    expect(l, drawLayout(plate, l)).not.toBeNull();
    expect(l!.family, drawLayout(plate, l)).toBe("corridor");
    expect(l!.dropped).toEqual([]);
    expect(problems(plate, set, l!), drawLayout(plate, l)).toEqual([]);
    const landingYs = new Set(l!.rooms[0]!.cells.filter(([x]) => x > 3).map(([, y]) => y));
    const above = l!.rooms.filter((r, i) => i > 0 && r.cells.every(([, y]) => y < Math.min(...landingYs)));
    const below = l!.rooms.filter((r, i) => i > 0 && r.cells.every(([, y]) => y > Math.max(...landingYs)));
    expect(above.length, drawLayout(plate, l)).toBeGreaterThan(0);
    expect(below.length, drawLayout(plate, l)).toBeGreaterThan(0);
  });

  it("attached rooms: a washroom entered only through its bedroom, even where it touches the landing", () => {
    const plate: StoreyPlate = {
      cells: rect(0, 0, 12, 8),
      seed: 8,
      arrival: { kind: "wallFlight", at: [3, 0], cells: [[0, 0], [1, 0], [2, 0]], side: "N" },
    };
    const l = layStoreySet(plate, HOUSE);
    expect(l, drawLayout(plate, l)).not.toBeNull();
    expect(problems(plate, HOUSE, l!), drawLayout(plate, l)).toEqual([]);
    const wash = l!.rooms.findIndex((r) => r.part === "attached");
    expect(wash, drawLayout(plate, l)).toBeGreaterThan(0);
    const main = l!.rooms[wash]!.via;
    expect(l!.rooms[main]!.room.name).toBe("Owner's bedroom");
    const doors = l!.doorways.filter((d) => d.rooms.includes(wash));
    expect(doors.map((d) => d.rooms)).toEqual([[main, wash]]);
  });

  it("L: the corridor bends once on an L plate", () => {
    const cells = union(rect(0, 0, 14, 7), rect(7, 7, 7, 9));
    const plate: StoreyPlate = { cells, seed: 21, arrival: { kind: "wallFlight", at: [0, 4], cells: [[0, 1], [0, 2], [0, 3]], side: "W" } };
    const set: StoreySet<LayoutRoom> = { id: "rooms", landing: LANDING, units: [{ room: GUEST, repeat: [6, 6] }] };
    const l = layStoreySet(plate, set);
    expect(l, drawLayout(plate, l)).not.toBeNull();
    expect(l!.family, drawLayout(plate, l)).toBe("L");
    expect(l!.dropped, drawLayout(plate, l)).toEqual([]);
    expect(problems(plate, set, l!), drawLayout(plate, l)).toEqual([]);
    // the landing runs both ways: along x in the bar and along y in the wing
    const landing = l!.rooms[0]!.cells;
    expect(landing.filter(([, y]) => y >= 9).length, drawLayout(plate, l)).toBeGreaterThan(2);
    expect(landing.filter(([x, y]) => y < 7 && x < 7).length, drawLayout(plate, l)).toBeGreaterThan(2);
  });

  it("attic: only the standing strip is split, the landing along the ridge, the eaves to the rooms beside them", () => {
    const plate = attic(14, 9, 4);
    const set: StoreySet<LayoutRoom> = {
      id: "loft",
      landing: LANDING,
      units: [{ room: R("Attic bedroom", 9), repeat: [2, 4] }, { room: LINEN, shared: true }],
    };
    const l = layStoreySet(plate, set);
    expect(l, drawLayout(plate, l)).not.toBeNull();
    expect(problems(plate, set, l!), drawLayout(plate, l)).toEqual([]);
    const clear = plate.clearAt!;
    // the landing stands, the rooms span the eaves on their side
    for (const [x, y] of l!.rooms[0]!.cells) expect(clear(x, y), drawLayout(plate, l)).toBeGreaterThanOrEqual(STANDING);
    const owner = new Map<string, number>();
    l!.rooms.forEach((r, i) => {
      for (const [x, y] of r.cells) owner.set(key(x, y), i);
    });
    for (const [x, y] of plate.cells) {
      if (clear(x, y) >= STANDING) continue;
      const toward = y < 4 ? 1 : -1;
      let t = y;
      while (clear(x, t) < STANDING) t += toward;
      expect(owner.get(key(x, y)), `${x},${y}\n${drawLayout(plate, l)}`).toBe(owner.get(key(x, t)));
    }
    // partitions cross the strip: rooms on both sides of the ridge's corridor
    expect(l!.rooms.some((r) => r.cells.every(([, y]) => y < 4))).toBe(true);
    expect(l!.rooms.some((r) => r.cells.every(([, y]) => y > 4))).toBe(true);
  });
});

describe("the virtual door per arrival kind", () => {
  const cells = rect(0, 0, 8, 6);
  it("a flight along a wall: that wall", () => {
    expect(virtualDoor({ cells, arrival: { kind: "wallFlight", at: [4, 0], cells: [[1, 0], [2, 0], [3, 0], [4, 0]], side: "N" } })).toEqual({ at: [4, 0], side: "N" });
  });
  it("a free flight: the side facing the stairwell", () => {
    expect(virtualDoor({ cells, arrival: { kind: "freeFlight", at: [4, 3], cells: [[1, 3], [2, 3], [3, 3], [4, 3]], side: "W" } })).toEqual({ at: [4, 3], side: "W" });
  });
  it("a ladder: the nearest wall", () => {
    expect(virtualDoor({ cells, arrival: { kind: "ladder", at: [6, 2], cells: [[6, 2]] } }).side).toBe("E");
    expect(virtualDoor({ cells, arrival: { kind: "ladder", at: [3, 4], cells: [[3, 4]] } }).side).toBe("S");
  });
});

describe("determinism", () => {
  it("the same plate and seed give the same layout alone, forwards and in reverse order", () => {
    const list = cases(9, 40);
    const alone = list.map((c) => JSON.stringify(layStoreySet(c.plate, c.set)));
    const forwards = list.map((c) => JSON.stringify(layStoreySet(c.plate, c.set)));
    const backwards = [...list].reverse().map((c) => JSON.stringify(layStoreySet(c.plate, c.set))).reverse();
    expect(forwards).toEqual(alone);
    expect(backwards).toEqual(alone);
    // and the cells' order does not matter
    const shuffled = list.map((c) => JSON.stringify(layStoreySet({ ...c.plate, cells: [...c.plate.cells].reverse() }, c.set)));
    expect(shuffled).toEqual(alone);
  });
});
