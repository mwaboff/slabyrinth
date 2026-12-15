/**
 * Upper-storey layout families (generator 8, design 09 §1.3, unit U3a): a storey's plate split into a landing and the
 * room units of a set. Pure geometry: nothing in a build calls it yet (the upper split, U3b, will, under its switch).
 *
 * The plate is any outline a building's storey can have. The way up arrives in it (a flight along a wall, a free
 * flight, a ladder's hatch): its cells lie in the landing, and the arrival gives the landing a virtual door (the way
 * in, `virtualDoor`), which plays the street door's part in the ground splitter (resolve/building/rooms.ts).
 *
 * One mechanism lays every family: a spine of one or two LEGS (a band 1 wide, 2 from a depth of 9, running the full
 * length of its zone), each joined to the way in by a HEAD (straight lines from the pinned cells across to the band).
 * The landing is the legs and heads; what is left falls into REGIONS beside the legs, and each region is cut across
 * its leg into one slot per item, laid from the end nearer the way in:
 *   - hall: one leg along an edge of the plate (the door's face or a side), the units behind it in one row;
 *   - corridor: one leg inside the plate along its long axis (at most three offsets), units on both sides;
 *   - L: the plate as two rectangles (an L or T footprint, or a cut across a plate of 120 cells or more), a leg in
 *     each, the second at right angles to the first and entered where the first meets it;
 *   - an attic: only the standing strip (clear height 2.0 or more) is split, its leg along the ridge; each low cell
 *     under the eaves belongs to the room (or landing) beside it, toward the ridge.
 * A unit is a main room and its attached rooms: each attached room is cut from a corner of the unit's slot (at the
 * corridor end or the outer end), opens only into its main room, and the main room keeps an outer wall (and a window
 * where its slot has one). A shared room takes a slot of its own off the landing.
 *
 * The search per set: the spines, times shared rooms near the way in or at the far end, times how many items each
 * region takes (repeated units are identical, so their order is not searched). At most SEARCH_CAP candidates are
 * built per set, all its reductions together, drawn by seed when there are more. A storey too small for its set drops
 * whole units, never parts of one: optional units first, then repeated units down to their least count, then (from the
 * last unit) a unit's attached rooms where the unit is `detachable`, else the whole unit. Same plate, set and seed give
 * the same layout, whatever was laid before.
 */
import type { OpeningKind, Side, Vec2 } from "../../contracts/plan";
import { ordinaryCells, ROOM_MIN_WIDTH } from "../../gen/buildingProgramme";
import { OPPOSITE, SIDE_STEP, SIDES } from "../../gen/gridGeometry";
import { subSeed } from "../../util/hash";
import { maxOf, minOf, pushAll } from "../../util/lists";
import { createPrng, type Prng } from "../../util/prng";
import { boundsOf, cellOf, key } from "./footprint";
import { decompose, fit, openingEdges, partitionMeetsOpening, straightRuns } from "./rooms";

// ───────────────────────────── what it reads ─────────────────────────────

/** A room as the layout sizes it (a gen/buildingProgramme.ts ProgrammeRoom is one). */
export interface LayoutRoom {
  readonly name: string;
  /** Share of the storey's floor (low, high); the draw takes one value within it. */
  readonly share: readonly [number, number];
  readonly minCells: number;
  /** The narrowest the room may be either way (default ROOM_MIN_WIDTH). */
  readonly minWidth?: number;
  /** Its ordinary largest size (default gen/buildingProgramme.ts `ordinaryCells`: a factor of minCells). */
  readonly maxCells?: number;
  /** The doorway into it (default a door). */
  readonly doorway?: "door" | "open";
}

/** A room unit: a main room and the rooms entered only through it (its own washroom), repeated or optional. */
export interface StoreyUnit<R extends LayoutRoom> {
  readonly room: R;
  readonly attached?: readonly R[];
  /** How many (least, most); default one. */
  readonly repeat?: readonly [number, number];
  /** Dropped first when the storey is small. */
  readonly optional?: boolean;
  /** Its attached rooms may be dropped and the main room kept. */
  readonly detachable?: boolean;
  /** A room the storey shares, off the landing near the way in or at the far end (a shared washroom, a linen store). */
  readonly shared?: boolean;
}

/** A set of room units for one storey: the landing (the public room the way up arrives in) and its units in order. */
export interface StoreySet<R extends LayoutRoom> {
  readonly id: string;
  readonly landing: R;
  readonly units: readonly StoreyUnit<R>[];
  /** The least share of the plate the landing keeps (default MIN_LANDING_SHARE). */
  readonly minLandingShare?: number;
}

/** How the way up arrives: a flight along an outer wall, a free-standing flight (an attic), a ladder through a hatch. */
export type ArrivalKind = "wallFlight" | "freeFlight" | "ladder";

export interface StoreyArrival {
  readonly kind: ArrivalKind;
  /** The cell a figure steps off onto. */
  readonly at: Vec2;
  /** The way up's cells on this storey (the stairwell's opening and `at`): they lie in the landing; all but `at` are open. */
  readonly cells: readonly Vec2[];
  /** A wall flight: the outer wall it runs along; a free flight: the side of `at` facing the stairwell. */
  readonly side?: Side;
  /**
   * The foot of the way further up, standing on this storey (the ladder to the storey above): its cells lie in the
   * landing, walked to from the arrival, and no doorway stands on them.
   */
  readonly onward?: readonly Vec2[];
}

export interface StoreyPlate {
  readonly cells: readonly Vec2[];
  readonly arrival: StoreyArrival;
  readonly seed: number;
  /** The storey's openings in its outer walls (windows): no partition meets the outer wall inside one. */
  readonly openings?: ReadonlyArray<{
    readonly kind: OpeningKind;
    readonly at: Vec2;
    readonly side: Side;
    readonly width: number;
  }>;
  /** An attic: the clear height over each cell. Only cells of STANDING or more are split. */
  readonly clearAt?: (x: number, y: number) => number;
  /** An attic's ridge: the axis it runs along (default the standing strip's long axis). */
  readonly ridge?: Axis;
}

// ───────────────────────────── what it returns ─────────────────────────────

/** `comb`: a trunk with branches, for a plate too deep for one corridor; `grid`: the fallback (`layGrid`). */
export type LayoutFamily = "hall" | "corridor" | "L" | "comb" | "grid";

/** What a laid room is in its set. */
export type LaidPart = "landing" | "unit" | "attached" | "shared";

export interface StoreyRoom<R extends LayoutRoom> {
  readonly room: R;
  readonly part: LaidPart;
  readonly cells: Vec2[];
  /** The room it is entered from (an index into the layout's rooms): the landing for a unit or a shared room, the main room for an attached one; -1 for the landing. */
  readonly via: number;
  /** The unit it belongs to (an index into the set's units); -1 for the landing. */
  readonly unit: number;
}

/** A doorway: the cell on the side it is entered from (`rooms[0]`), the side it opens through into `rooms[1]`. */
export interface StoreyDoorway {
  readonly kind: "door" | "open";
  readonly at: Vec2;
  readonly side: Side;
  readonly width: 1;
  readonly rooms: readonly [number, number];
}

/** A room left out because the storey is too small: a whole unit, or a detachable unit's attached room. */
export interface DroppedRoom {
  /** The unit it belongs to (an index into the set's units). */
  readonly unit: number;
  readonly name: string;
  readonly part: "unit" | "attached";
  /** An attached room: its main room's name. */
  readonly of?: string;
}

export interface StoreyLayout<R extends LayoutRoom> {
  readonly set: string;
  readonly family: LayoutFamily;
  /** The landing first, then the units' rooms and the shared rooms. */
  readonly rooms: readonly StoreyRoom<R>[];
  readonly doorways: readonly StoreyDoorway[];
  readonly door: VirtualDoor;
  readonly dropped: readonly DroppedRoom[];
  /** Candidate layouts built for this set, all its reductions together (at most `searchCap` of the plate). */
  readonly tried: number;
}

/** The way in: the cell it opens into and the side it opens through. */
export interface VirtualDoor {
  readonly at: Vec2;
  readonly side: Side;
}

// ───────────────────────────── the rules ─────────────────────────────

/** The most candidate layouts built per set. */
export const SEARCH_CAP = 64;
/** A plate up to this many cells may build SEARCH_CAP candidates per set; a larger one fewer, in proportion. */
const SEARCH_CELLS = 200;
/** The fewest candidates built per set on the largest plate. */
const LEAST_SEARCH = 8;
/** The candidates built per set on a plate of `cells` (a candidate costs about its cells to build). */
export const searchCap = (cells: number): number =>
  cells <= SEARCH_CELLS
    ? SEARCH_CAP
    : Math.max(LEAST_SEARCH, Math.floor((SEARCH_CAP * SEARCH_CELLS) / cells));
/** The least share of the plate the landing keeps (a corridor 1 wide down a plate 8 deep). */
export const MIN_LANDING_SHARE = 0.12;
/** Clear height a figure stands in (attics: the standing strip; doorways and the landing need it). */
export const STANDING = 2.0;
/** A plate this deep (across its leg) gets a corridor 2 wide. */
const WIDE_CORRIDOR_DEPTH = 9;
/** A plate of this many cells may bend its corridor (family L). */
const L_PLATE_CELLS = 120;
/** The depths tried for the far leg of an L cut from one rectangle: rooms of 3 either side of a corridor. */
const L_FAR_DEPTHS = [7, 8] as const;
/** The shortest wall a doorway stands in clear of the walls meeting it at either end: the door and a cell each side. */
const DOOR_WALL = 3;
/** The fewest cells any room has (a store 2 x 2): a smaller scrap left beside the landing is part of it. */
const LEAST_ROOM = 4;
/** The most regions of a candidate left to the landing (a stair hall) instead of taking a room. */
const MAX_IDLE = 2;
/** The most ways of sharing the items among one spine's regions listed (in order) before the draw. */
const SPLITS_PER_SPINE = 256;
/** The most offsets tried for one leg. */
const LEG_OFFSETS = 3;
/** No room of a layout is more than this many times its ordinary largest size (`ordinaryCells`). */
export const OVERSIZE_LIMIT = 2;
/** On a storey of BIG_STOREY cells or more, the landing takes less than this share of it. */
export const LANDING_MOST = 0.4;
export const BIG_STOREY = 60;
/** A plate with a rectangle this deep both ways is laid as a comb: one corridor would leave its rooms too deep. */
const COMB_DEPTH = 15;
/** A comb's branch strip, along its trunk: a branch corridor 1 wide with rooms either side of it. */
const BRANCH_SPAN = 9;
/** A side of a comb's trunk narrower than this takes no branches: its rooms open off the trunk itself. */
const BRANCH_SIDE = 4;

/** How the way in's side is found for each arrival: the side stated (the flight's wall, the stairwell) or the nearest outer wall. */
const DOOR_SIDE: Readonly<Record<ArrivalKind, "stated" | "nearestWall">> = {
  wallFlight: "stated",
  freeFlight: "stated",
  ladder: "nearestWall",
};

/** How a layout is weighed down in the draw. */
const PENALTY = {
  /** A main room with no window, on a storey that has windows. */
  windowless: 1,
  /** A room more than three times as long as it is wide. */
  long: 1,
  /** A landing over this share of the plate. */
  bigLanding: 1,
  /** Copies of one room more than twice as large as one another (repeated units are alike). */
  uneven: 2,
  /** A region left to the landing. */
  idleRegion: 1,
  /** A room past its ordinary largest size (`ordinaryCells`): one room where two belong. */
  oversized: 3,
} as const;
const BIG_LANDING_SHARE = 0.3;
const LONG_ROOM = 3;

// ───────────────────────────── geometry ─────────────────────────────

/** The axis a leg runs along: u along it, v across it. */
export type Axis = "x" | "y";
const uOf = (a: Axis, c: readonly [number, number]): number => (a === "x" ? c[0] : c[1]);
const vOf = (a: Axis, c: readonly [number, number]): number => (a === "x" ? c[1] : c[0]);
const OTHER: Readonly<Record<Axis, Axis>> = { x: "y", y: "x" };
/** The outer faces at the low and the high edge across an axis. */
const EDGE_FACES: Readonly<Record<Axis, readonly [Side, Side]>> = { x: ["N", "S"], y: ["W", "E"] };
const neighbours = (k: string): string[] => {
  const [x, y] = cellOf(k);
  return SIDES.map((s) => key(x + SIDE_STEP[s][0], y + SIDE_STEP[s][1]));
};
const byKey = (a: string, b: string): number => {
  const [ax, ay] = cellOf(a);
  const [bx, by] = cellOf(b);
  return ay - by || ax - bx;
};

/** Cells reached from `from` over `within`, 4-connected, with their step counts. */
function walk(from: readonly string[], within: ReadonlySet<string>): Map<string, number> {
  const dist = new Map<string, number>();
  let front = from.filter((k) => within.has(k));
  for (const k of front) dist.set(k, 0);
  for (let d = 1; front.length > 0; d++) {
    const next: string[] = [];
    for (const k of front)
      for (const n of neighbours(k))
        if (within.has(n) && !dist.has(n)) {
          dist.set(n, d);
          next.push(n);
        }
    front = next;
  }
  return dist;
}

/**
 * The shortest 4-connected walk from a cell to any of `to` over cells `may` allows (both ends included); null if none.
 * Of the shortest walks to the nearest such cell, one with a single turn (along x then y, else y then x) where one is
 * free, so a head off the landing runs straight like a passage and never in steps.
 */
function pathTo(from: string, to: ReadonlySet<string>, may: (k: string) => boolean): string[] | null {
  const any = shortestPath(from, to, may);
  const target = any?.[0];
  if (any === null || target === undefined) return null;
  const [fx, fy] = cellOf(from);
  const [tx, ty] = cellOf(target);
  for (const xFirst of [true, false]) {
    const out = [from];
    let [x, y] = [fx, fy];
    for (const leg of xFirst ? ["x", "y"] : ["y", "x"])
      while (leg === "x" ? x !== tx : y !== ty) {
        if (leg === "x") x += Math.sign(tx - x);
        else y += Math.sign(ty - y);
        out.push(key(x, y));
      }
    if (out.slice(1).every(may)) return out.reverse();
  }
  return any;
}

/** The shortest walk from a cell to the nearest of `to` (the target first, `from` last), by breadth-first search. */
function shortestPath(from: string, to: ReadonlySet<string>, may: (k: string) => boolean): string[] | null {
  const back = new Map<string, string>([[from, from]]);
  let front = [from];
  while (front.length > 0) {
    const next: string[] = [];
    for (const k of front) {
      if (to.has(k)) {
        const out = [k];
        for (let c = k; c !== from; c = back.get(c) as string) out.push(back.get(c) as string);
        return out;
      }
      for (const n of neighbours(k))
        if (!back.has(n) && may(n)) {
          back.set(n, k);
          next.push(n);
        }
    }
    front = next;
  }
  return null;
}

/** The 4-connected parts of a set of cells, each sorted, in the order of their first cell. */
function parts(cells: readonly string[]): string[][] {
  const left = new Set(cells);
  const out: string[][] = [];
  for (const k of [...cells].sort(byKey)) {
    if (!left.has(k)) continue;
    const got = [...walk([k], left).keys()].sort(byKey);
    for (const c of got) left.delete(c);
    out.push(got);
  }
  return out;
}

/**
 * A room's shape holds: enough cells, wide enough both ways, in one piece, and no strip one cell wide (a cell in no
 * 2 x 2 block of the room is a nook; two nooks side by side are a strip).
 */
function shapeHolds(cells: readonly string[], room: LayoutRoom): boolean {
  if (cells.length < room.minCells || cells.length === 0) return false;
  const b = boundsOf(cells.map(cellOf));
  const narrowest = room.minWidth ?? ROOM_MIN_WIDTH;
  if (b.w < narrowest || b.h < narrowest) return false;
  if (parts(cells).length !== 1) return false;
  const nooks = new Set(nooksOf(cells));
  return [...nooks].every((k) => !neighbours(k).some((n) => nooks.has(n)));
}

/** Cells of a set that lie in no 2 x 2 block of it. */
function nooksOf(cells: readonly string[]): string[] {
  const set = new Set(cells);
  const inBlock = (x0: number, y0: number): boolean =>
    set.has(key(x0, y0)) &&
    set.has(key(x0 + 1, y0)) &&
    set.has(key(x0, y0 + 1)) &&
    set.has(key(x0 + 1, y0 + 1));
  return cells.filter((k) => {
    const [x, y] = cellOf(k);
    return !(inBlock(x - 1, y - 1) || inBlock(x, y - 1) || inBlock(x - 1, y) || inBlock(x, y));
  });
}

// ───────────────────────────── the plate ─────────────────────────────

/** The way in for a plate's arrival (DOOR_SIDE): `at` is the arrival cell. */
export function virtualDoor(plate: Pick<StoreyPlate, "cells" | "arrival">): VirtualDoor {
  const set = new Set(plate.cells.map(([x, y]) => key(x, y)));
  const a = plate.arrival;
  const stated = DOOR_SIDE[a.kind] === "stated" ? a.side : undefined;
  return { at: [a.at[0], a.at[1]], side: stated ?? nearestWall(set, a.at) };
}

/** The side whose outer wall is fewest steps from a cell (ties in SIDES order). */
function nearestWall(set: ReadonlySet<string>, at: Vec2): Side {
  let best: Side = SIDES[0] as Side;
  let bestN = Infinity;
  for (const s of SIDES) {
    const [dx, dy] = SIDE_STEP[s];
    let n = 0;
    while (set.has(key(at[0] + dx * (n + 1), at[1] + dy * (n + 1)))) n++;
    if (n < bestN) {
      bestN = n;
      best = s;
    }
  }
  return best;
}

interface Zone {
  readonly cells: readonly string[];
  readonly set: ReadonlySet<string>;
}
const zoneOf = (cells: readonly string[]): Zone => ({ cells: [...cells].sort(byKey), set: new Set(cells) });

interface Leg {
  readonly zone: Zone;
  readonly axis: Axis;
  /** The band's first v and its width. */
  readonly c: number;
  readonly cw: number;
}

/** The plate as the layout reads it, once per call. */
class Plate {
  readonly cells: readonly string[];
  readonly set: ReadonlySet<string>;
  readonly at: string;
  readonly pinned: readonly string[];
  readonly holes: ReadonlySet<string>;
  /** The foot of the way further up: in the landing, walked to, no doorway on it. */
  readonly onward: readonly string[];
  readonly door: VirtualDoor;
  /** The cells split into rooms: the plate, or an attic's standing strip. */
  readonly strip: Zone;
  readonly attic: boolean;
  readonly openingAt: ReadonlyMap<string, number>;
  readonly openings: NonNullable<StoreyPlate["openings"]>;
  readonly hasWindows: boolean;
  private readonly standing: (k: string) => boolean;

  constructor(readonly p: StoreyPlate) {
    this.cells = p.cells.map(([x, y]) => key(x, y)).sort(byKey);
    this.set = new Set(this.cells);
    this.at = key(p.arrival.at[0], p.arrival.at[1]);
    this.pinned = [...new Set([this.at, ...p.arrival.cells.map(([x, y]) => key(x, y))])].sort(byKey);
    this.holes = new Set(this.pinned.filter((k) => k !== this.at));
    this.onward = (p.arrival.onward ?? [])
      .map(([x, y]) => key(x, y))
      .filter((k) => this.set.has(k) && !this.holes.has(k))
      .sort(byKey);
    this.door = virtualDoor(p);
    this.attic = p.clearAt !== undefined;
    const clear = p.clearAt;
    this.standing = clear
      ? (k: string): boolean => {
          const [x, y] = cellOf(k);
          return clear(x, y) >= STANDING;
        }
      : (): boolean => true;
    this.strip = zoneOf(this.cells.filter(this.standing));
    this.openings = p.openings ?? [];
    this.openingAt = openingEdges(this.openings);
    this.hasWindows = this.openings.length > 0;
  }

  /** Can the layout be laid at all: the plate in one piece, the way up's cells inside it, the arrival standing. */
  sound(): boolean {
    return (
      parts(this.cells).length === 1 &&
      this.pinned.every((k) => this.set.has(k)) &&
      this.strip.set.has(this.at)
    );
  }

  stands(k: string): boolean {
    return this.standing(k);
  }

  /** Edges of the outer wall on a cell set: [cell, side] where the neighbour is off the plate. */
  outerEdges(cells: readonly string[]): Array<[string, Side]> {
    const out: Array<[string, Side]> = [];
    for (const k of cells) {
      const [x, y] = cellOf(k);
      for (const s of SIDES)
        if (!this.set.has(key(x + SIDE_STEP[s][0], y + SIDE_STEP[s][1]))) out.push([k, s]);
    }
    return out;
  }

  hasWindow(cells: readonly string[]): boolean {
    return this.outerEdges(cells).some(([k, s]) => this.openingAt.has(`${k},${s}`));
  }

  /** Does a partition between two of these rooms meet an opening? */
  cutsOpening(
    roomOf: ReadonlyMap<string, number>,
    between?: (a: number | undefined, b: number) => boolean,
  ): boolean {
    // (a partition between two of these rooms starts at one of their cells: only theirs are looked from)
    return (
      this.hasWindows &&
      partitionMeetsOpening(this.set, this.openings, this.openingAt, roomOf, between, roomOf.keys())
    );
  }
}

// ───────────────────────────── spines ─────────────────────────────

/** A region beside a leg: cut across the leg into slots, laid from its near end. */
interface Region {
  readonly cells: readonly string[];
  readonly axis: Axis;
  readonly u0: number;
  readonly u1: number;
  /** Distance of a cell from the leg's band (0 beside it). */
  readonly w: (k: string) => number;
  /** The near end is the low u. */
  readonly nearLow: boolean;
}

interface Spine {
  readonly family: LayoutFamily;
  readonly key: string;
  readonly landing: ReadonlySet<string>;
  /** Near the way in first. */
  readonly regions: readonly Region[];
}

/** Offsets of a band of width cw across a zone along an axis that leave sides of 0 or at least `minDepth`. */
function offsets(zone: Zone, axis: Axis, cw: number, minDepth: number): number[] {
  const vs = zone.cells.map((k) => vOf(axis, cellOf(k)));
  const v0 = minOf(vs);
  const v1 = maxOf(vs);
  const out: number[] = [];
  for (let c = v0; c + cw - 1 <= v1; c++) {
    const low = c - v0;
    const high = v1 - (c + cw - 1);
    if (low === 0 && high === 0) continue;
    if ((low === 0 || low >= minDepth) && (high === 0 || high >= minDepth)) out.push(c);
  }
  return out;
}

/** A zone's depth across an axis. */
function depthAcross(zone: Zone, axis: Axis): number {
  const vs = zone.cells.map((k) => vOf(axis, cellOf(k)));
  return maxOf(vs) - minOf(vs) + 1;
}

/** The legs a zone may take along an axis: up to LEG_OFFSETS, those through `toward` first, then the most central. */
function legsOf(
  zone: Zone,
  axis: Axis,
  minDepth: number,
  toward: string | null,
  keep: (c: number, cw: number) => boolean,
): Leg[] {
  const D = depthAcross(zone, axis);
  const cw = D >= WIDE_CORRIDOR_DEPTH ? 2 : 1;
  const vs = zone.cells.map((k) => vOf(axis, cellOf(k)));
  const mid = (minOf(vs) + maxOf(vs)) / 2;
  const tv = toward === null ? null : vOf(axis, cellOf(toward));
  const rank = (c: number): [number, number, number] => [
    tv !== null && tv >= c && tv < c + cw ? 0 : 1,
    Math.abs(c + (cw - 1) / 2 - mid),
    c,
  ];
  return offsets(zone, axis, cw, minDepth)
    .filter((c) => keep(c, cw))
    .sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      return ra[0] - rb[0] || ra[1] - rb[1] || ra[2] - rb[2];
    })
    .slice(0, LEG_OFFSETS)
    .map((c) => ({ zone, axis, c, cw }));
}

/** Every spine the plate may take. */
function spinesOf(pl: Plate): Spine[] {
  const out: Spine[] = [];
  const add = (legs: readonly Leg[], family: LayoutFamily): void => {
    const s = buildSpine(pl, legs, family);
    if (s) out.push(s);
  };
  const strip = pl.strip;
  if (strip.cells.length === 0) return out;
  const b = boundsOf(strip.cells.map(cellOf));
  if (pl.attic) {
    // an attic: one leg along the ridge, within a cell of the strip's middle
    const axis: Axis = pl.p.ridge ?? (b.w >= b.h ? "x" : "y");
    const vs = strip.cells.map((k) => vOf(axis, cellOf(k)));
    const mid = (minOf(vs) + maxOf(vs)) / 2;
    for (const leg of legsOf(strip, axis, 1, null, (c, cw) => Math.abs(c + (cw - 1) / 2 - mid) <= 1))
      add([leg], "corridor");
    return out;
  }
  // a plate too deep for one corridor: a comb (its rooms off branches either side of a trunk through the way in)
  const rects = decompose(pl.cells.map(cellOf));
  if (rects?.some((r) => Math.min(r.w, r.h) >= COMB_DEPTH)) {
    for (const axis of ["x", "y"] as const) for (const legs of combLegs(pl, axis)) add(legs, "comb");
    if (out.length > 0) return out;
  }
  const whole = strip;
  for (const axis of ["x", "y"] as const) {
    const vs = whole.cells.map((k) => vOf(axis, cellOf(k)));
    const v0 = minOf(vs);
    const v1 = maxOf(vs);
    // hall: a band along the edge of the door's face or of a side beside it (never the face across from the door)
    const facing = (f: Side): boolean => f !== OPPOSITE[pl.door.side];
    const [faceLow, faceHigh] = EDGE_FACES[axis];
    const atEdge = (c: number, cw: number): boolean =>
      (c === v0 && facing(faceLow)) || (c + cw - 1 === v1 && facing(faceHigh));
    for (const leg of legsOf(whole, axis, 2, pl.at, atEdge)) add([leg], "hall");
    // corridor: inside the plate, along its long axis (either way when it is about square)
    const long = (axis === "x" ? b.w : b.h) >= (axis === "x" ? b.h : b.w) - 1;
    const inside = (c: number, cw: number): boolean => c > v0 && c + cw - 1 < v1;
    if (long) for (const leg of legsOf(whole, axis, 2, pl.at, inside)) add([leg], "corridor");
  }
  // L: two rectangles, a leg in each at right angles, the second entered where the first meets it
  for (const [z1, z2] of lZones(pl)) {
    for (const axis of ["x", "y"] as const)
      for (const l1 of legsOf(z1, axis, 2, pl.at, () => true))
        for (const l2 of legsOf(z2, OTHER[axis], 2, null, () => true)) add([l1, l2], "L");
  }
  return out;
}

/**
 * A comb's legs with its trunk along `axis`: the trunk a band 2 wide through the way in, across the whole plate; each
 * side of it at least BRANCH_SIDE deep cut along the trunk into strips about BRANCH_SPAN long, each strip a branch (a
 * band 1 wide down its middle, at right angles to the trunk, entered from it); a narrower side lies beside the trunk.
 * One set of legs per band offset holding the way in.
 */
function combLegs(pl: Plate, axis: Axis): Leg[][] {
  const across = OTHER[axis];
  const atV = vOf(axis, cellOf(pl.at));
  const out: Leg[][] = [];
  for (const c of [atV - 1, atV]) {
    const vOfK = (k: string): number => vOf(axis, cellOf(k));
    const low = pl.cells.filter((k) => vOfK(k) < c);
    const high = pl.cells.filter((k) => vOfK(k) >= c + 2);
    const depth = (cells: readonly string[]): number =>
      cells.length === 0 ? 0 : maxOf(cells.map(vOfK)) - minOf(cells.map(vOfK)) + 1;
    const sides = [low, high].filter((s) => depth(s) >= BRANCH_SIDE);
    const branched = new Set(sides.flat());
    const trunk: Leg = { zone: zoneOf(pl.cells.filter((k) => !branched.has(k))), axis, c, cw: 2 };
    const legs: Leg[] = [trunk];
    for (const side of sides) {
      const us = side.map((k) => uOf(axis, cellOf(k)));
      const [u0, u1] = [minOf(us), maxOf(us)];
      const n = Math.max(1, Math.round((u1 - u0 + 1) / BRANCH_SPAN));
      for (let s = 0; s < n; s++) {
        const a = u0 + Math.floor(((u1 - u0 + 1) * s) / n);
        const b = u0 + Math.floor(((u1 - u0 + 1) * (s + 1)) / n) - 1;
        const cells = side.filter((k) => {
          const u = uOf(axis, cellOf(k));
          return u >= a && u <= b;
        });
        if (cells.length > 0)
          legs.push({ zone: zoneOf(cells), axis: across, c: Math.floor((a + b) / 2), cw: 1 });
      }
    }
    out.push(legs);
  }
  return out;
}

/** The pairs of zones an L is laid over: the zone holding the way in first. */
function lZones(pl: Plate): Array<[Zone, Zone]> {
  const cells = pl.cells.map(cellOf);
  const rects = decompose(cells);
  if (!rects) return [];
  const inRect = (r: { x: number; y: number; w: number; h: number }) => (k: string) => {
    const [x, y] = cellOf(k);
    return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  };
  const pair = (a: string[], c: string[]): [Zone, Zone] | null => {
    if (a.length === 0 || c.length === 0) return null;
    return a.includes(pl.at) ? [zoneOf(a), zoneOf(c)] : [zoneOf(c), zoneOf(a)];
  };
  const out: Array<[Zone, Zone]> = [];
  if (rects.length === 2) {
    const [r1, r2] = rects as [(typeof rects)[number], (typeof rects)[number]];
    const got = pair(pl.cells.filter(inRect(r1)), pl.cells.filter(inRect(r2)));
    if (got) out.push(got);
    return out;
  }
  if (pl.cells.length < L_PLATE_CELLS) return out;
  // one rectangle: cut across its long axis at the end away from the way in, the far part 7 or 8 deep
  const r = rects[0] as (typeof rects)[number];
  const axis: Axis = r.w >= r.h ? "x" : "y";
  const lo = axis === "x" ? r.x : r.y;
  const len = axis === "x" ? r.w : r.h;
  const du = uOf(axis, pl.door.at) - lo;
  const farHigh = du <= (len - 1) / 2;
  for (const d of L_FAR_DEPTHS) {
    if (len - d < 4) continue;
    const cut = farHigh ? lo + len - d : lo + d;
    const near = pl.cells.filter((k) => uOf(axis, cellOf(k)) < cut === farHigh);
    const far = pl.cells.filter((k) => uOf(axis, cellOf(k)) < cut !== farHigh);
    const got = pair(near, far);
    if (got) out.push(got);
  }
  return out;
}

/** The landing of a set of legs and their heads, and the regions beside them; null when it does not hold together. */
function buildSpine(pl: Plate, legs: readonly Leg[], family: LayoutFamily): Spine | null {
  const landing = new Set<string>();
  for (const [i, leg] of legs.entries()) {
    const inBand = (k: string): boolean => {
      const v = vOf(leg.axis, cellOf(k));
      return v >= leg.c && v < leg.c + leg.cw;
    };
    const band = leg.zone.cells.filter(inBand);
    if (band.length === 0) return null;
    // where this leg is entered: the arrival for the first, the cell beside the first leg's landing for the next
    let entry: string;
    if (i === 0) {
      entry = pl.at;
      for (const k of pl.pinned) landing.add(k);
    } else {
      const entries = leg.zone.cells.filter((k) =>
        neighbours(k).some((n) => landing.has(n) && !leg.zone.set.has(n) && !pl.holes.has(n)),
      );
      const off = (k: string): number => {
        const v = vOf(leg.axis, cellOf(k));
        return v < leg.c ? leg.c - v : v >= leg.c + leg.cw ? v - (leg.c + leg.cw - 1) : 0;
      };
      const first = [...entries].sort((a, b) => off(a) - off(b) || byKey(a, b))[0];
      if (first === undefined) return null;
      entry = first;
    }
    // the head: the shortest walk from the entry to the band, round the stairwell
    const path = pathTo(
      entry,
      new Set(band.filter((k) => !pl.holes.has(k))),
      (k) => leg.zone.set.has(k) && !pl.holes.has(k),
    );
    if (!path) return null;
    for (const k of [...band, ...path]) landing.add(k);
  }
  // the foot of the way further up joins the landing by the shortest walk from what the arrival reaches
  for (const k of pl.onward) {
    const reached = walk([pl.at], new Set([...landing].filter((c) => !pl.holes.has(c))));
    const path = pathTo(k, new Set(reached.keys()), (c) => pl.set.has(c) && !pl.holes.has(c));
    if (!path) return null;
    for (const c of path) landing.add(c);
  }
  // the landing is what the arrival reaches round the stairwell; a piece the stairwell cuts off goes to the rooms
  const walkable = new Set([...landing].filter((k) => !pl.holes.has(k)));
  const dist = walk([pl.at], walkable);
  for (const k of walkable) if (!dist.has(k)) landing.delete(k);
  // regions: what is left of each leg's zone, one side of its band each
  const regions: Array<Region & { order: number; first: string }> = [];
  for (const leg of legs) {
    for (const cells of parts(leg.zone.cells.filter((k) => !landing.has(k)))) {
      // one side of the band (a cell in the band's own rows is one the stairwell cut off: it stands beside the band)
      const vs = cells.map((k) => vOf(leg.axis, cellOf(k)));
      const low = minOf(vs) < leg.c;
      if (low && maxOf(vs) >= leg.c + leg.cw) return null;
      const us = cells.map((k) => uOf(leg.axis, cellOf(k)));
      // how far the way in is (over the landing) from each cell beside it
      let order = Infinity;
      let nearU = 0;
      for (const k of cells)
        for (const n of neighbours(k)) {
          const d = dist.get(n);
          if (d !== undefined && d < order) {
            order = d;
            nearU = uOf(leg.axis, cellOf(k));
          }
        }
      if (order === Infinity) return null;
      // a scrap too small for any room (a cell left between the stairwell and a wall) is part of the landing
      if (cells.length < LEAST_ROOM) {
        for (const k of cells) landing.add(k);
        continue;
      }
      const u0 = minOf(us);
      const u1 = maxOf(us);
      const { axis, c, cw } = leg;
      regions.push({
        cells,
        axis,
        u0,
        u1,
        w: (k: string): number => {
          const v = vOf(axis, cellOf(k));
          return Math.max(0, low ? c - 1 - v : v - (c + cw));
        },
        nearLow: nearU - u0 <= u1 - nearU,
        order,
        first: cells[0] as string,
      });
    }
  }
  regions.sort((a, b) => a.order - b.order || byKey(a.first, b.first));
  return {
    family,
    key: legs.map((l) => `${l.axis}${l.c}/${l.cw}@${l.zone.cells[0]}`).join("+"),
    landing,
    regions,
  };
}

// ───────────────────────────── items and reductions ─────────────────────────────

/** One copy of a unit, as laid. */
interface Item<R extends LayoutRoom> {
  readonly unit: number;
  readonly room: R;
  readonly attached: readonly R[];
  readonly shared: boolean;
  readonly share: number;
  /** Least width along its leg beside other items: the main room's, plus the widest attached room beside it. */
  readonly minWidth: number;
  /** Least width along its leg alone in a region: the main room's (its attached rooms may stand behind it). */
  readonly leastWidth: number;
  readonly minCells: number;
}

const widthOf = (r: LayoutRoom): number => r.minWidth ?? ROOM_MIN_WIDTH;

/** A reduction of the set: how many copies of each unit, and whether each keeps its attached rooms. */
interface Reduction {
  readonly count: readonly number[];
  readonly attached: readonly boolean[];
}

/** The set, then each smaller set in the order units are dropped (whole units only). */
function reductions<R extends LayoutRoom>(set: StoreySet<R>): Reduction[] {
  const count = set.units.map((u) => u.repeat?.[1] ?? 1);
  const attached = set.units.map(() => true);
  const out: Reduction[] = [{ count: [...count], attached: [...attached] }];
  const push = (): void => {
    if (count.some((n) => n > 0)) out.push({ count: [...count], attached: [...attached] });
  };
  const last = set.units.length - 1;
  // 1. optional units, from the last
  for (let i = last; i >= 0; i--)
    if (set.units[i]?.optional === true && (count[i] as number) > 0) {
      count[i] = 0;
      push();
    }
  // 2. repeated units down to their least count
  for (let i = last; i >= 0; i--) {
    const least = set.units[i]?.repeat?.[0] ?? 1;
    while ((count[i] as number) > least) {
      count[i] = (count[i] as number) - 1;
      push();
    }
  }
  // 3. a detachable unit's attached rooms, else the whole unit, from the last; then whole units
  for (let i = last; i >= 0; i--) {
    const u = set.units[i] as StoreyUnit<R>;
    if ((count[i] as number) === 0) continue;
    if (u.detachable === true && (u.attached?.length ?? 0) > 0 && attached[i] === true) attached[i] = false;
    else count[i] = 0;
    push();
  }
  for (let i = last; i >= 0; i--)
    if ((count[i] as number) > 0) {
      count[i] = 0;
      push();
    }
  return out;
}

/** What a reduction leaves out of the whole set. */
function droppedBy<R extends LayoutRoom>(set: StoreySet<R>, r: Reduction): DroppedRoom[] {
  const out: DroppedRoom[] = [];
  set.units.forEach((u, i) => {
    const full = u.repeat?.[1] ?? 1;
    const n = r.count[i] as number;
    for (let k = n; k < full; k++) out.push({ unit: i, name: u.room.name, part: "unit" });
    if (n > 0 && r.attached[i] === false)
      for (let k = 0; k < n; k++)
        for (const a of u.attached ?? [])
          out.push({ unit: i, name: a.name, part: "attached", of: u.room.name });
  });
  return out;
}

// ───────────────────────────── the search ─────────────────────────────

/** A candidate: a spine, the items in their order along it and how many each region takes. */
interface Candidate<R extends LayoutRoom> {
  readonly spine: Spine;
  readonly items: readonly Item<R>[];
  readonly counts: readonly number[];
  readonly key: string;
  /** Regions left to the landing. */
  readonly idle: number;
  /** How unlike its slots are in size (in halves of the ratio of the largest to the smallest). */
  readonly spread: number;
}

/** How many ways `compositions` lists (stopping counting past `limit`). */
function compositionCount(n: number, k: number, idle: number, limit: number): number {
  const choose = (a: number, b: number): number => {
    if (b < 0 || b > a) return 0;
    let c = 1;
    for (let i = 1; i <= Math.min(b, a - b); i++) {
      c = (c * (a - Math.min(b, a - b) + i)) / i;
      if (c > limit) return limit + 1;
    }
    return Math.round(c);
  };
  let total = 0;
  for (let z = 0; z <= Math.min(idle, k - 1); z++) {
    total += choose(k, z) * choose(n - 1, k - z - 1);
    if (total > limit) return limit + 1;
  }
  return total;
}

/**
 * The items shared among the regions in proportion to their cells (each next item to the region whose rooms would
 * stay largest, within what its length along the leg holds): the one split of a spine with too many to list. Null when
 * the regions cannot hold them all.
 */
function spread<R extends LayoutRoom>(seq: readonly Item<R>[], regions: readonly Region[]): number[] | null {
  const widest = maxOf(seq.map((it) => it.minWidth));
  const least = minOf(seq.map((it) => it.leastWidth));
  const narrowest = minOf(seq.map((it) => widthOf(it.room)));
  // (a region shallower than the narrowest room takes none: it stays the landing's)
  const cap = regions.map((r) => {
    const len = r.u1 - r.u0 + 1;
    if (maxOf(r.cells.map(r.w)) + 1 < narrowest) return 0;
    return len >= widest ? Math.floor(len / widest) : len >= least ? 1 : 0;
  });
  if (cap.reduce((t, c) => t + c, 0) < seq.length) return null;
  const counts = regions.map(() => 0);
  for (let n = 0; n < seq.length; n++) {
    let best = -1;
    for (let i = 0; i < regions.length; i++) {
      if ((counts[i] as number) >= (cap[i] as number)) continue;
      const per = (r: number): number => (regions[r] as Region).cells.length / ((counts[r] as number) + 1);
      if (best < 0 || per(i) > per(best)) best = i;
    }
    counts[best] = (counts[best] as number) + 1;
  }
  return counts;
}

/** Ways to cut n items into k runs of at least one, in order. */
function compositions(n: number, k: number, idle: number, limit: number): number[][] {
  const out: number[][] = [];
  // exactly `idleLeft` of the regions take nothing
  const go = (left: number, regions: number, idleLeft: number, acc: number[]): void => {
    // (a branch whose regions to come cannot each take one of what is left is cut: the list is the same)
    if (out.length >= limit || left < regions - idleLeft) return;
    if (regions === 0) {
      if (left === 0 && idleLeft === 0) out.push(acc);
      return;
    }
    for (let first = idleLeft > 0 ? 0 : 1; first <= left; first++)
      go(left - first, regions - 1, first === 0 ? idleLeft - 1 : idleLeft, [...acc, first]);
  };
  // fewest idle regions first
  for (let z = 0; z <= Math.min(idle, k - 1); z++) go(n, k, z, []);
  return out;
}

/** Search options for tests. */
export interface LayoutOptions {
  /** Called once for each candidate layout built (counts the search). */
  readonly onTry?: (set: string) => void;
}

/**
 * Lays a set on a storey plate, dropping whole units until it fits; null when not even one unit fits (the caller then
 * tries its next set, then zones or a single room).
 */
export function layStoreySet<R extends LayoutRoom>(
  plate: StoreyPlate,
  set: StoreySet<R>,
  options: LayoutOptions = {},
): StoreyLayout<R> | null {
  const pl = new Plate(plate);
  if (!pl.sound()) return null;
  return laySet(pl, spinesOf(pl), set, options);
}

/** `layStoreySet` over a plate read once and its spines (a storey tries several sets on one plate). */
function laySet<R extends LayoutRoom>(
  pl: Plate,
  spines: readonly Spine[],
  set: StoreySet<R>,
  options: LayoutOptions,
): StoreyLayout<R> | null {
  const plate = pl.p;
  const prng = createPrng(subSeed(plate.seed, `storey:${set.id}`));
  // one share drawn per unit (all its copies alike) and per attached room
  const shareOf = (r: LayoutRoom): number => r.share[0] + (r.share[1] - r.share[0]) * prng.next();
  const shares = set.units.map((u) => ({ room: shareOf(u.room), attached: (u.attached ?? []).map(shareOf) }));
  const minLanding = set.minLandingShare ?? MIN_LANDING_SHARE;
  const cap = searchCap(pl.cells.length);
  let tried = 0;
  for (const red of reductions(set)) {
    if (tried >= cap) break;
    const items: Item<R>[] = [];
    set.units.forEach((u, i) => {
      const att = red.attached[i] === true ? (u.attached ?? []) : [];
      const s = shares[i] as (typeof shares)[number];
      for (let k = 0; k < (red.count[i] as number); k++)
        items.push({
          unit: i,
          room: u.room,
          attached: att,
          shared: u.shared === true,
          share: s.room + (red.attached[i] === true ? s.attached.reduce((t, x) => t + x, 0) : 0),
          // (a room's way in needs a wall of DOOR_WALL along the leg; an attached room takes its own width beside it)
          minWidth: Math.max(DOOR_WALL, widthOf(u.room)) + (att.length > 0 ? maxOf(att.map(widthOf)) : 0),
          leastWidth: Math.max(DOOR_WALL, widthOf(u.room)),
          minCells: u.room.minCells + att.reduce((t, a) => t + a.minCells, 0),
        });
    });
    const need = items.reduce((t, it) => t + it.minCells, 0) + Math.ceil(minLanding * pl.cells.length);
    if (items.length === 0 || need > pl.cells.length) continue;
    const candidates = candidatesOf(pl, spines, items);
    // over the cap: drawn by seed, those leaving fewer regions to the landing and with slots of more like size first
    const pool =
      candidates.length > cap - tried
        ? prng
            .shuffle(candidates)
            .sort((a, b) => a.idle - b.idle || a.spread - b.spread)
            .slice(0, cap - tried)
        : candidates;
    const passed: Built<R>[] = [];
    for (const c of pool) {
      tried++;
      options.onTry?.(set.id);
      const built = buildCandidate(pl, set, c, minLanding);
      if (built) passed.push(built);
    }
    if (passed.length === 0) continue;
    // the draw among the layouts weighed down least
    const least = minOf(passed.map((b) => b.penalty));
    const pick = prng.pick(passed.filter((b) => b.penalty === least));
    return {
      set: set.id,
      family: pick.family,
      rooms: pick.rooms,
      doorways: pick.doorways,
      door: pl.door,
      dropped: droppedBy(set, red),
      tried,
    };
  }
  return null;
}

/**
 * Lays the first of the sets (in the caller's draw order) that fits with no room past its ordinary size (one room where
 * two belong); else the first that fits (on a plate past SEARCH_CELLS, the first that fits); null when none does.
 */
export function layStorey<R extends LayoutRoom>(
  plate: StoreyPlate,
  sets: readonly StoreySet<R>[],
  options: LayoutOptions = {},
): StoreyLayout<R> | null {
  const pl = new Plate(plate);
  if (!pl.sound()) return null;
  const spines = spinesOf(pl);
  let first: StoreyLayout<R> | null = null;
  for (const set of sets) {
    const got = laySet(pl, spines, set, options);
    if (!got) continue;
    // (a plate past SEARCH_CELLS keeps the first set that lays: every room is within OVERSIZE_LIMIT already)
    if (pl.cells.length > SEARCH_CELLS) return got;
    if (!got.rooms.some((r) => r.part !== "landing" && r.cells.length > ordinaryCells(r.room))) return got;
    first ??= got;
  }
  return first;
}

/**
 * The fallback for a plate no set lays: blocks about the size of `room` at its ordinary largest, cut on a grid over the
 * plate. The block the way up arrives in, with a walk from it to the foot of the way further up, is the landing; what
 * is left of every other block is a room of `room`'s kind entered from a neighbour nearer the landing (a block no doorway
 * reaches joins a neighbour; a scrap smaller than the room's fewest cells joins the smallest neighbour). Null when the
 * plate is no more than its landing.
 */
export function layGrid<R extends LayoutRoom>(
  plate: StoreyPlate,
  landing: R,
  room: R,
): StoreyLayout<R> | null {
  const pl = new Plate(plate);
  if (!pl.sound()) return null;
  const side = Math.max(DOOR_WALL, Math.round(Math.sqrt(ordinaryCells(room))));
  const b = boundsOf(pl.cells.map(cellOf));
  const byBlock = new Map<string, string[]>();
  for (const k of pl.cells) {
    const [x, y] = cellOf(k);
    const blk = `${String(Math.floor((x - b.x) / side))},${String(Math.floor((y - b.y) / side))}`;
    byBlock.set(blk, [...(byBlock.get(blk) ?? []), k]);
  }
  const blocks = [...byBlock.values()].flatMap(parts);
  // the landing: the block the way up arrives in, the way up's cells, and a walk from it to each foot further up
  const arrival = new Set(blocks.find((u) => u.includes(pl.at)) ?? []);
  const landingSet = new Set([...arrival, ...pl.pinned, ...pl.onward]);
  for (const k of pl.onward)
    for (const c of shortestPath(k, arrival, (n) => pl.set.has(n) && !pl.holes.has(n)) ?? [])
      landingSet.add(c);
  const units = [[...landingSet], ...blocks.flatMap((u) => parts(u.filter((k) => !landingSet.has(k))))];
  const unitIndex = (): Map<string, number> => {
    const m = new Map<string, number>();
    units.forEach((u, i) => {
      for (const k of u) m.set(k, i);
    });
    return m;
  };
  let unitOf = unitIndex();
  // a scrap too small for a room of its kind joins its smallest neighbour
  const neighboursOf = (i: number, of: Map<string, number>): number[] =>
    [...new Set((units[i] as string[]).flatMap((k) => neighbours(k).map((n) => of.get(n))))]
      .filter((j): j is number => j !== undefined && j !== i)
      .sort((p, q) => (units[p] as string[]).length - (units[q] as string[]).length || p - q);
  for (let i = units.length - 1; i >= 1; i--) {
    if ((units[i] as string[]).length >= Math.max(LEAST_ROOM, room.minCells)) continue;
    const to = neighboursOf(i, unitIndex())[0];
    if (to === undefined) continue;
    units[to] = [...(units[to] as string[]), ...(units[i] as string[])];
    units.splice(i, 1);
  }
  if (units.length < 2) return null;
  // each room entered from a neighbour already reached, breadth first from the landing; one no doorway reaches joins it
  const prng = createPrng(subSeed(plate.seed, "storey:grid"));
  const order = [0];
  const via = new Map<number, number>();
  const doors = new Map<number, { at: [number, number]; side: Side }>();
  const used = new Set<string>();
  for (let grown = true; grown;) {
    grown = false;
    unitOf = unitIndex();
    const sets = units.map((u) => new Set(u));
    const ownerOf: OwnerOf = (k) => unitOf.get(k);
    for (let i = 1; i < units.length; i++) {
      if (order.includes(i)) continue;
      const from = neighboursOf(i, unitOf).filter((j) => order.includes(j));
      for (const j of from) {
        const spots = doorSpots(pl, sets[j] as Set<string>, sets[i] as Set<string>, ownerOf, used);
        if (spots.length === 0) continue;
        const spot = prng.pick(spots);
        const [sx, sy] = SIDE_STEP[spot.side];
        used.add(key(spot.at[0], spot.at[1]));
        used.add(key(spot.at[0] + sx, spot.at[1] + sy));
        order.push(i);
        via.set(i, j);
        doors.set(i, spot);
        grown = true;
        break;
      }
    }
    if (grown || order.length === units.length) continue;
    // (no doorway reaches what is left: its first piece beside a reached room joins that room)
    const i = units.findIndex(
      (_, k) => !order.includes(k) && neighboursOf(k, unitOf).some((j) => order.includes(j)),
    );
    if (i < 0) return null;
    const to = neighboursOf(i, unitOf).find((j) => order.includes(j)) as number;
    units[to] = [...(units[to] as string[]), ...(units[i] as string[])];
    units[i] = [];
    order.push(i);
    grown = true;
  }
  const kept = order.filter((i) => (units[i] as string[]).length > 0);
  const index = new Map(kept.map((u, r) => [u, r]));
  const rooms: StoreyRoom<R>[] = kept.map((u, r) => ({
    room: r === 0 ? landing : room,
    part: r === 0 ? "landing" : "unit",
    cells: [...(units[u] as string[])].sort(byKey).map(cellOf),
    via: r === 0 ? -1 : (index.get(via.get(u) as number) as number),
    unit: r === 0 ? -1 : 0,
  }));
  const doorways: StoreyDoorway[] = kept.slice(1).map((u) => {
    const spot = doors.get(u) as { at: [number, number]; side: Side };
    return {
      kind: room.doorway ?? "door",
      at: spot.at,
      side: spot.side,
      width: 1,
      rooms: [index.get(via.get(u) as number) as number, index.get(u) as number],
    };
  });
  return { set: "grid", family: "grid", rooms, doorways, door: pl.door, dropped: [], tried: 0 };
}

/** Every candidate of the items over the spines whose regions can hold them (widths and cells add up). */
function candidatesOf<R extends LayoutRoom>(
  pl: Plate,
  spines: readonly Spine[],
  items: readonly Item<R>[],
): Candidate<R>[] {
  const units = items.filter((it) => !it.shared);
  const shared = items.filter((it) => it.shared);
  // shared rooms near the way in, or at the far end
  const orders =
    shared.length === 0
      ? [units]
      : [
          [...shared, ...units],
          [...units, ...shared],
        ];
  const out: Candidate<R>[] = [];
  for (const spine of spines)
    orders.forEach((seq, oi) => {
      // (the first SPLITS_PER_SPINE splits in order; where there are more and none of those fits, or the plate is past
      // SEARCH_CELLS, the one in proportion to the regions' cells too; none where the items are too few for the regions)
      const count = compositionCount(seq.length, spine.regions.length, MAX_IDLE, SPLITS_PER_SPINE);
      const listed =
        count === 0 ? [] : compositions(seq.length, spine.regions.length, MAX_IDLE, SPLITS_PER_SPINE);
      const before = out.length;
      const consider = (counts: readonly number[]): void => {
        let at = 0;
        const fits = counts.every((n, ri) => {
          const reg = spine.regions[ri] as Region;
          const chunk = seq.slice(at, at + n);
          at += n;
          const len = reg.u1 - reg.u0 + 1;
          const holds = (w: number, cells: number): boolean =>
            w <= len && (pl.attic || cells <= reg.cells.length);
          // a region left to the landing is one too small for any unit alone (the landing is a way through, not a hall)
          if (n === 0) return !units.some((it) => holds(it.leastWidth, it.minCells));
          // one item alone may stand its attached rooms behind it; several stand side by side
          const only = chunk[0];
          if (n === 1 && only !== undefined) return holds(only.leastWidth, only.minCells);
          return holds(
            chunk.reduce((t, it) => t + it.minWidth, 0),
            chunk.reduce((t, it) => t + it.minCells, 0),
          );
        });
        if (!fits) return;
        // how unlike the slots are: the largest region's cells per item over the smallest's, in halves
        const per = counts.flatMap((n, ri) =>
          n > 0 ? [(spine.regions[ri] as Region).cells.length / n] : [],
        );
        out.push({
          spine,
          items: seq,
          counts: [...counts],
          key: `${spine.key}|${oi}|${counts.join(",")}`,
          idle: counts.filter((n) => n === 0).length,
          spread: Math.round((2 * maxOf(per)) / minOf(per)),
        });
      };
      for (const counts of listed) consider(counts);
      // (always on a plate past SEARCH_CELLS: there the listed splits, lopsided, rarely build)
      if (count > SPLITS_PER_SPINE && (out.length === before || pl.cells.length > SEARCH_CELLS)) {
        const even = spread(seq, spine.regions);
        if (even) consider(even);
      }
    });
  return out;
}

// ───────────────────────────── building one candidate ─────────────────────────────

interface Built<R extends LayoutRoom> {
  readonly family: LayoutFamily;
  readonly rooms: StoreyRoom<R>[];
  readonly doorways: StoreyDoorway[];
  readonly penalty: number;
}

/** A slot of a region: its item and cells. */
interface Slot<R extends LayoutRoom> {
  readonly item: Item<R>;
  readonly region: Region;
  cells: string[];
}

/** The slots of a region for its items, cut across its leg from the near end, each cut moved off any window. */
function cutRegion<R extends LayoutRoom>(
  pl: Plate,
  reg: Region,
  chunk: readonly Item<R>[],
): Slot<R>[] | null {
  const len = reg.u1 - reg.u0 + 1;
  // (one item alone takes the region's whole length: its attached rooms may stand behind it)
  const mins =
    chunk.length === 1 ? chunk.map((it) => Math.min(it.minWidth, len)) : chunk.map((it) => it.minWidth);
  const widths = fit(
    len,
    chunk.map((it) => it.share),
    mins,
  );
  if (!widths) return null;
  const slotAt = (ws: readonly number[]) => {
    const bounds: number[] = [];
    let s = 0;
    for (const w of ws) {
      bounds.push(s);
      s += w;
    }
    return (k: string): number => {
      const u = uOf(reg.axis, cellOf(k));
      const d = reg.nearLow ? u - reg.u0 : reg.u1 - u;
      let i = 0;
      while (i + 1 < bounds.length && d >= (bounds[i + 1] as number)) i++;
      return i;
    };
  };
  // move each cut (near to far) by the least step that keeps both slots wide enough and off the windows
  if (pl.hasWindows)
    for (let i = 0; i + 1 < widths.length; i++) {
      let moved = false;
      for (const d of [0, 1, -1, 2, -2]) {
        const a = (widths[i] as number) + d;
        const b = (widths[i + 1] as number) - d;
        if (a < (mins[i] as number) || b < (mins[i + 1] as number)) continue;
        const ws = [...widths];
        ws[i] = a;
        ws[i + 1] = b;
        const at = slotAt(ws);
        const roomOf = new Map(reg.cells.map((k) => [k, at(k)] as [string, number]));
        if (!pl.cutsOpening(roomOf, (p, q) => (p === i && q === i + 1) || (p === i + 1 && q === i))) {
          widths[i] = a;
          widths[i + 1] = b;
          moved = true;
          break;
        }
      }
      if (!moved) return null;
    }
  const at = slotAt(widths);
  const slots: Slot<R>[] = chunk.map((item) => ({ item, region: reg, cells: [] }));
  for (const k of reg.cells) (slots[at(k)] as Slot<R>).cells.push(k);
  return slots;
}

/** An attic's low cells: each joins the owner of the first standing cell toward the band, else the nearest owned cell. */
function ownEaves(
  pl: Plate,
  owner: Map<string, number>,
  axis: Axis,
  towardLow: (k: string) => boolean,
): void {
  const eaves = pl.cells.filter((k) => !owner.has(k));
  const left: string[] = [];
  for (const k of eaves) {
    const [x, y] = cellOf(k);
    const step = towardLow(k) ? -1 : 1;
    let got: number | undefined;
    for (let t = 1; t < 64; t++) {
      const n = axis === "x" ? key(x, y + step * t) : key(x + step * t, y);
      if (!pl.set.has(n)) break;
      if (pl.strip.set.has(n)) {
        got = owner.get(n);
        break;
      }
    }
    if (got === undefined) left.push(k);
    else owner.set(k, got);
  }
  // whatever no straight line reaches (under a hipped end): the nearest room by steps over the low cells, else the
  // landing; ring by ring, so the order of the cells does not matter
  for (const may of [(o: number): boolean => o >= 0, (): boolean => true])
    for (let ring = 0; left.length > 0 && ring < pl.cells.length; ring++) {
      const got = left.map(
        (k) =>
          neighbours(k)
            .filter((c) => owner.has(c) && may(owner.get(c) as number))
            .sort(byKey)[0],
      );
      if (got.every((n) => n === undefined)) break;
      got.forEach((n, i) => {
        if (n !== undefined) owner.set(left[i] as string, owner.get(n) as number);
      });
      for (let i = left.length - 1; i >= 0; i--) if (got[i] !== undefined) left.splice(i, 1);
    }
}

/** The edges between two cell sets where a doorway may stand: [cell in a, side toward b]. */
function doorEdges(
  pl: Plate,
  a: ReadonlySet<string>,
  b: ReadonlySet<string>,
): Array<{ at: [number, number]; side: Side }> {
  const out: Array<{ at: [number, number]; side: Side }> = [];
  // (never on the stairwell, nor on the foot of the way further up, nor under the eaves)
  const off = (k: string): boolean => pl.holes.has(k) || pl.onward.includes(k) || !pl.stands(k);
  for (const k of [...a].sort(byKey)) {
    if (off(k)) continue;
    const [x, y] = cellOf(k);
    for (const s of SIDES) {
      const n = key(x + SIDE_STEP[s][0], y + SIDE_STEP[s][1]);
      if (b.has(n) && !off(n)) out.push({ at: [x, y], side: s });
    }
  }
  return out;
}

/** Who holds a cell: cells of two different holders have a wall between them; undefined is off the plate. */
type OwnerOf = (k: string) => number | undefined;

/**
 * A doorway stands clear of the walls: at each end of its edge, no wall meets it (the cells beyond that end, on both
 * sides, are their own rooms'), so a door piece's frame never stands into a partition or the outer wall.
 */
function endsClear(e: { at: readonly [number, number]; side: Side }, ownerOf: OwnerOf): boolean {
  const [x, y] = e.at;
  const [dx, dy] = SIDE_STEP[e.side];
  const along = dx === 0 ? [SIDE_STEP.E, SIDE_STEP.W] : [SIDE_STEP.N, SIDE_STEP.S];
  const a = ownerOf(key(x, y));
  const b = ownerOf(key(x + dx, y + dy));
  return along.every(
    ([ax, ay]) => ownerOf(key(x + ax, y + ay)) === a && ownerOf(key(x + dx + ax, y + dy + ay)) === b,
  );
}

/**
 * Where a doorway may stand between two rooms: clear of the walls at its ends, on no cell beside another doorway
 * (`used`, so two doors never open into one cell), near an end of the longest such stretch of the wall between them.
 */
function doorSpots(
  pl: Plate,
  a: ReadonlySet<string>,
  b: ReadonlySet<string>,
  ownerOf: OwnerOf,
  used: ReadonlySet<string> = new Set(),
): Array<{ at: [number, number]; side: Side }> {
  const free = doorEdges(pl, a, b).filter((e) => {
    const [dx, dy] = SIDE_STEP[e.side];
    return (
      endsClear(e, ownerOf) && !used.has(key(e.at[0], e.at[1])) && !used.has(key(e.at[0] + dx, e.at[1] + dy))
    );
  });
  const run = straightRuns(free).sort((p, q) => q.length - p.length)[0] ?? [];
  return run.length > 2 ? [run[0] as (typeof run)[number], run[run.length - 1] as (typeof run)[number]] : run;
}

/** The rooms of a unit's slot: its attached rooms cut from corners, the main room the rest; null when none fits. */
function placeAttached<R extends LayoutRoom>(
  pl: Plate,
  slot: Slot<R>,
  landing: ReadonlySet<string>,
  prng: Prng,
): { main: string[]; attached: string[][] } | null {
  let main = slot.cells;
  const attached: string[][] = [];
  const reg = slot.region;
  const hadOuter = pl.outerEdges(main).length > 0;
  const hadWindow = pl.hasWindow(main);
  for (const att of slot.item.attached) {
    const mw = widthOf(att);
    const us = main.map((k) => uOf(reg.axis, cellOf(k)));
    const ws = main.map(reg.w);
    const [a, b] = [minOf(us), maxOf(us)];
    const wmax = maxOf(ws);
    // its size along the leg and across it: the least either way round, the slot's whole depth, or (behind the main
    // room, where the slot is too narrow for the two side by side) the slot's whole width
    const long = Math.max(DOOR_WALL, Math.ceil(att.minCells / mw));
    const deep = wmax + 1;
    const wide = b - a + 1;
    const dims: Array<[number, number]> = [];
    for (const [p, q] of [
      [mw, long],
      [long, mw],
      [Math.max(mw, Math.ceil(att.minCells / deep)), deep],
      [wide, Math.max(mw, Math.ceil(att.minCells / wide))],
    ] as const)
      if (!dims.some(([x, y]) => x === p && y === q)) dims.push([p, q]);
    const options: string[][] = [];
    for (const [wa, da] of dims)
      for (const outerEnd of [false, true])
        for (const lowCorner of [true, false]) {
          const inU = (u: number): boolean => (lowCorner ? u < a + wa : u > b - wa);
          const inW = (w: number): boolean => (outerEnd ? w > wmax - da : w < da);
          options.push(main.filter((k) => inU(uOf(reg.axis, cellOf(k))) && inW(reg.w(k))));
        }
    let placed = false;
    for (const cells of prng.shuffle(options)) {
      const rest = main.filter((k) => !cells.includes(k));
      if (!shapeHolds(cells, att) || !shapeHolds(rest, slot.item.room)) continue;
      const restSet = new Set(rest);
      const cellSet = new Set(cells);
      // (the landing, the main room, this attached room and anything else on the plate, each its own)
      const ownerOf: OwnerOf = (k) =>
        landing.has(k) ? 0 : restSet.has(k) ? 1 : cellSet.has(k) ? 2 : pl.set.has(k) ? 3 : undefined;
      if (doorSpots(pl, landing, restSet, ownerOf).length === 0) continue;
      if (doorSpots(pl, restSet, cellSet, ownerOf).length === 0) continue;
      if (hadOuter && pl.outerEdges(rest).length === 0) continue;
      if (hadWindow && !pl.hasWindow(rest)) continue;
      const roomOf = new Map<string, number>();
      for (const k of rest) roomOf.set(k, 0);
      for (const k of cells) roomOf.set(k, 1);
      if (pl.cutsOpening(roomOf, (p, q) => p !== undefined && p !== q)) continue;
      attached.push(cells);
      main = rest;
      placed = true;
      break;
    }
    if (!placed) return null;
  }
  return { main, attached };
}

/** Builds one candidate and checks it; null when it fails a check. */
function buildCandidate<R extends LayoutRoom>(
  pl: Plate,
  set: StoreySet<R>,
  c: Candidate<R>,
  minLanding: number,
): Built<R> | null {
  const prng = createPrng(subSeed(pl.p.seed, `storey:${set.id}:${c.key}`));
  const spine = c.spine;
  // slots, region by region, from the near end
  const slots: Slot<R>[] = [];
  let at = 0;
  const landingCells = new Set(spine.landing);
  for (const [ri, n] of c.counts.entries()) {
    const reg = spine.regions[ri] as Region;
    // a region no item takes stays part of the landing (a stair hall)
    if (n === 0) {
      for (const k of reg.cells) landingCells.add(k);
      continue;
    }
    const got = cutRegion(pl, reg, c.items.slice(at, at + n));
    at += n;
    if (!got) return null;
    pushAll(slots, got);
  }
  // an attic: the low cells join the room beside them, toward the ridge. Rooms are then sized on all their cells, the
  // eaves included: before attics are wired in (unit 5), minCells and minWidth should count usable cells (1.25 clear).
  if (pl.attic) {
    const owner = new Map<string, number>();
    for (const k of landingCells) owner.set(k, -1);
    slots.forEach((s, i) => {
      for (const k of s.cells) owner.set(k, i);
    });
    const reg0 = spine.regions[0];
    const axis = reg0?.axis ?? "x";
    const stripVs = pl.strip.cells.map((k) => vOf(axis, cellOf(k)));
    const mid = (minOf(stripVs) + maxOf(stripVs)) / 2;
    ownEaves(pl, owner, axis, (k) => vOf(axis, cellOf(k)) > mid);
    for (const s of slots) s.cells = [];
    // (on a plate in one piece every low cell has an owner; a cell without one fails the candidate, never throws)
    for (const k of pl.cells) {
      const o = owner.get(k);
      if (o === undefined) return null;
      if (o === -1) landingCells.add(k);
      else (slots[o] as Slot<R>).cells.push(k);
    }
  }
  // rooms: the landing, then each slot's main room and attached rooms
  const rooms: StoreyRoom<R>[] = [
    {
      room: set.landing,
      part: "landing",
      cells: [...landingCells].sort(byKey).map(cellOf),
      via: -1,
      unit: -1,
    },
  ];
  const cellsOf: string[][] = [[...landingCells]];
  for (const s of slots) {
    const it = s.item;
    if (it.attached.length === 0) {
      if (!shapeHolds(s.cells, it.room)) return null;
      rooms.push({
        room: it.room,
        part: it.shared ? "shared" : "unit",
        cells: s.cells.map(cellOf),
        via: 0,
        unit: it.unit,
      });
      cellsOf.push(s.cells);
      continue;
    }
    const got = placeAttached(pl, s, landingCells, prng);
    if (!got) return null;
    const mainIndex = rooms.length;
    rooms.push({ room: it.room, part: "unit", cells: got.main.map(cellOf), via: 0, unit: it.unit });
    cellsOf.push(got.main);
    got.attached.forEach((cells, j) => {
      rooms.push({
        room: it.attached[j] as R,
        part: "attached",
        cells: cells.map(cellOf),
        via: mainIndex,
        unit: it.unit,
      });
      cellsOf.push(cells);
    });
  }
  // the checks over the whole storey
  // (no room past twice its ordinary size: a vast room where several belong is no layout; an attic's rooms take the
  // low cells under its eaves, so it is sized on its standing strip when attics are wired in, unit 5)
  const sized = !pl.attic;
  if (
    sized &&
    rooms.some((r, i) => i > 0 && (cellsOf[i] as string[]).length > OVERSIZE_LIMIT * ordinaryCells(r.room))
  )
    return null;
  // (an attic's landing is measured against its standing strip; on a big storey it is a way through, never a hall)
  if (landingCells.size < minLanding * pl.strip.cells.length) return null;
  if (sized && pl.cells.length >= BIG_STOREY && landingCells.size >= LANDING_MOST * pl.cells.length)
    return null;
  const roomOf = new Map<string, number>();
  cellsOf.forEach((cells, i) => {
    for (const k of cells) roomOf.set(k, i);
  });
  if (roomOf.size !== pl.cells.length) return null;
  if (pl.cutsOpening(roomOf)) return null;
  // doorways: each room from the room it is entered by
  const sets = cellsOf.map((cells) => new Set(cells));
  const doorways: StoreyDoorway[] = [];
  const used = new Set<string>();
  const ownerOf: OwnerOf = (k) => roomOf.get(k);
  for (let i = 1; i < rooms.length; i++) {
    const r = rooms[i] as StoreyRoom<R>;
    const spots = doorSpots(pl, sets[r.via] as Set<string>, sets[i] as Set<string>, ownerOf, used);
    if (spots.length === 0) return null;
    const spot = prng.pick(spots);
    const [sx, sy] = SIDE_STEP[spot.side];
    used.add(key(spot.at[0], spot.at[1]));
    used.add(key(spot.at[0] + sx, spot.at[1] + sy));
    doorways.push({
      kind: r.room.doorway ?? "door",
      at: spot.at,
      side: spot.side,
      width: 1,
      rooms: [r.via, i],
    });
  }
  // the weights of the draw
  let penalty = landingCells.size > BIG_LANDING_SHARE * pl.cells.length ? PENALTY.bigLanding : 0;
  penalty += PENALTY.idleRegion * c.counts.filter((n) => n === 0).length;
  for (let i = 1; i < rooms.length; i++) {
    const r = rooms[i] as StoreyRoom<R>;
    const cells = cellsOf[i] as string[];
    if (r.part !== "attached" && pl.hasWindows && !pl.hasWindow(cells)) penalty += PENALTY.windowless;
    const b = boundsOf(r.cells);
    if (Math.max(b.w, b.h) > LONG_ROOM * Math.min(b.w, b.h)) penalty += PENALTY.long;
    if (cells.length > ordinaryCells(r.room)) penalty += PENALTY.oversized;
  }
  const sizes = new Map<R, number[]>();
  for (const r of rooms.slice(1)) sizes.set(r.room, [...(sizes.get(r.room) ?? []), r.cells.length]);
  for (const list of sizes.values()) if (maxOf(list) > 2 * minOf(list)) penalty += PENALTY.uneven;
  return { family: spine.family, rooms, doorways, penalty };
}
