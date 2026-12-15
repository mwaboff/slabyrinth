/**
 * Generator 8 (`interiorStairs`, design 09 §2.2-§2.3): the way up from one floor of a building to the storey over it,
 * found by a search over the two floors (resolve/building/storeys.ts asks it once per storey, from the ground up).
 *
 * A flight is straight: a foot (the cell before its first step), `run` step cells in climb order and an arrival one cell
 * past the last step on the storey above, its run as long as the building's own floor-to-floor rise needs (one cell per
 * tile of rise, rounded up: realize sinks the whole flight so its top step meets the floor above). A position passes when
 *   - every step lies on the floor below and inside the storey above (its stairwell), the foot on the floor below at the
 *     steps' floor top and the arrival on the storey above at the stairwell's;
 *   - on the ground, the foot and every step lie in one room whose role takes a stair (public or service, never a
 *     private room);
 *   - no cell of it is one the floor keeps clear (a doorway's either side, a chimney, a reserved cell, the way up already
 *     there and its arrival, a window of the floor below behind a step), and no wall's strip stands in a foot or step cell
 *     (a partition hosted there);
 *   - every step keeps HEADROOM.step of clear height under the storey above's ceiling, and the arrival HEADROOM.arrival;
 *   - its shape is one of SHAPES, in that order of preference: a switchback (from the second storey on, running back
 *     beside the flight that arrived, its foot beside that arrival), a flight along a wall (every step against an outer
 *     wall or a partition of the floor below), or, into a top storey under a pitched roof only, a free-standing flight.
 * Among the positions of the best shape the search prefers, in order: one the next storey's flight can switch back
 * from; the nearest to the arrival from below (from the second storey on: the way up to storey n + 1 stands by the
 * arrival from storey n); the smallest share of the ground room it stands in (`ROOM_SHARE`: a flight is bigger than a
 * ladder, so it goes where the room can afford it); a foot beside a way in; then a draw by the building's seed. Where no
 * flight passes, a ladder: one cell against a wall with standing room over it (`ladderCell`).
 *
 * The answer is what the storey stage writes (a link and its exact shape, plan/links.ts registerLinkShape) and what the
 * upper layout takes as its arrival (storeyLayout.ts StoreyArrival: a wall flight's wall, a free flight's stairwell side,
 * a ladder's hatch).
 */
import type { Side, Vec2 } from "../../contracts/plan";
import { BUILD_CONSTANTS } from "../../contracts/plan";
import { OPPOSITE, SIDE_STEP, SIDES } from "../../gen/gridGeometry";
import { minOf } from "../../util/lists";
import type { ArrivalKind } from "./storeyLayout";

/** Clear height (tiles) over every step's top, and at the arrival (a figure stands there). */
export const HEADROOM = { step: 1.5, arrival: 2 } as const;

/** The longest run searched (a rise of 6 tiles). */
const MAX_RUN = 6;

/** Rises closer than this are one. */
const EPS = 1e-6;

/** The shapes a flight takes, most preferred first (design 09 §2.3). */
export const SHAPES = ["switchback", "wall", "free"] as const;
export type FlightShape = (typeof SHAPES)[number];

/**
 * The share of a ground room a flight (its foot and steps) may take before the search looks elsewhere: positions are
 * ranked by the band their share falls in (at most a fifth, at most a third, more), so a flight takes a large public
 * room's wall before a small store's.
 */
export const ROOM_SHARE = [0.2, 1 / 3] as const;

const key = (x: number, y: number): string => `${String(x)},${String(y)}`;

/** One cell of a floor as the search reads it: its floor top and the clear height over it (to its ceiling). */
export interface FloorCell {
  readonly x: number;
  readonly y: number;
  readonly top: number;
  readonly clear: number;
}

/** A floor of a building: its cells by "x,y". */
export type Floor = ReadonlyMap<string, FloorCell>;

/** A ground room as a flight's foot reads it: its id, how many cells it has, and whether a flight may stand in it. */
export interface FootRoom {
  readonly id: string;
  readonly cells: number;
  readonly takesStairs: boolean;
}

/** The way up from a floor to the storey over it. */
export interface WayUp {
  /** What the storey above's layout takes it as (storeyLayout.ts ArrivalKind). */
  readonly kind: ArrivalKind;
  /** A flight's shape, or "ladder". */
  readonly shape: FlightShape | "ladder";
  /** A flight: the cell before its first step, on the floor below; null for a ladder. */
  readonly foot: Vec2 | null;
  /** On the floor below, in climb order: a flight's step cells, a ladder's cell. The storey above is open over them. */
  readonly cells: readonly Vec2[];
  /** A flight's climb direction; null for a ladder. */
  readonly dir: Side | null;
  /** On the storey above: the cell past a flight's top step; a ladder's own cell (its hatch). */
  readonly arrival: Vec2;
  /**
   * For the layout above: a wall flight's outer wall (the side its stairwell runs along), a free flight's side of the
   * arrival facing the stairwell; null for a ladder (its way in is its nearest wall).
   */
  readonly side: Side | null;
  /** Floor top to floor top: the building's own floor-to-floor height at the way. */
  readonly rise: number;
}

/** What the search reads of a building's two floors. */
export interface StairSearch {
  /** The floor the way starts from and the storey it climbs to. */
  readonly below: Floor;
  readonly above: Floor;
  /** Cells of the floor below no foot or step stands on (and no ladder: `ladderCell`). */
  readonly blockedBelow: ReadonlySet<string>;
  /** Cells of the storey above no stairwell or arrival lies in. */
  readonly blockedAbove: ReadonlySet<string>;
  /** Cells of the floor below a step may not stand in front of (a window of that floor): a foot or a ladder may. */
  readonly windowsBelow: ReadonlySet<string>;
  /** A wall a flight may run along stands on `side` of cell (x, y) of the floor below (an outer wall, a partition). */
  readonly wallBelow: (x: number, y: number, side: Side) => boolean;
  /** A wall's strip stands in cell (x, y) of the floor below (a partition hosted there): no foot or step there. */
  readonly stripBelow: (x: number, y: number) => boolean;
  /** The ground room a cell of the floor below is in (absent: the floor is one space, any cell takes a flight). */
  readonly roomBelow?: (x: number, y: number) => FootRoom | undefined;
  /** How near a way in a cell of the floor below is (lower is nearer); absent: all alike. */
  readonly nearDoor?: (x: number, y: number) => number;
  /** The way that arrived on the floor below, if one did (its stairwell and arrival are kept clear by `blockedBelow`). */
  readonly previous: WayUp | null;
  /** The storey above is a building's top storey under a pitched roof: a free-standing flight may climb into it. */
  readonly attic: boolean;
  /** Whether the flight to the next storey could switch back from this way (absent: there is no next storey). */
  readonly next?: (way: WayUp) => boolean;
  readonly seed: number;
}

/** The two sides across a climb direction. */
const across = (dir: Side): readonly [Side, Side] => (dir === "N" || dir === "S" ? ["E", "W"] : ["N", "S"]);

const step = (c: Vec2, s: Side, k = 1): Vec2 => [c[0] + SIDE_STEP[s][0] * k, c[1] + SIDE_STEP[s][1] * k];

/** Every flight that passes, each with its shape. */
export function flightsFrom(s: StairSearch): WayUp[] {
  const out: WayUp[] = [];
  const cells = [...s.below.values()].sort((a, b) => a.y - b.y || a.x - b.x);
  const footFree = (c: FloorCell): boolean => !s.blockedBelow.has(key(c.x, c.y)) && !s.stripBelow(c.x, c.y);
  for (const f of cells) {
    if (!footFree(f)) continue;
    const room = s.roomBelow?.(f.x, f.y);
    if (s.roomBelow !== undefined && room?.takesStairs !== true) continue;
    for (const dir of SIDES)
      for (let m = 1; m <= MAX_RUN; m++) {
        const at = step([f.x, f.y], dir, m + 1);
        const t = s.above.get(key(at[0], at[1]));
        if (t === undefined) continue;
        const rise = t.top - f.top;
        if (rise <= EPS || Math.ceil(rise / BUILD_CONSTANTS.stairRisePerCell - EPS) !== m) continue;
        const way = flightAt(s, f, room, dir, m, t, rise);
        if (way !== null) out.push(way);
      }
  }
  return out;
}

/** The flight from foot `f` climbing `dir` over `m` steps to `t`, or null when it does not pass. */
function flightAt(
  s: StairSearch,
  f: FloorCell,
  room: FootRoom | undefined,
  dir: Side,
  m: number,
  t: FloorCell,
  rise: number,
): WayUp | null {
  if (s.blockedAbove.has(key(t.x, t.y)) || t.clear < HEADROOM.arrival - EPS) return null;
  const run: Vec2[] = [];
  for (let k = 0; k < m; k++) {
    const [x, y] = step([f.x, f.y], dir, k + 1);
    const lo = s.below.get(key(x, y));
    const up = s.above.get(key(x, y));
    if (lo === undefined || up === undefined) return null;
    if (Math.abs(lo.top - f.top) > EPS || Math.abs(up.top - t.top) > EPS) return null;
    if (s.blockedBelow.has(key(x, y)) || s.windowsBelow.has(key(x, y)) || s.stripBelow(x, y)) return null;
    if (s.blockedAbove.has(key(x, y))) return null;
    if (room !== undefined && s.roomBelow?.(x, y)?.id !== room.id) return null;
    // the step's top (the flight sunk so its top step meets the floor above) under the storey above's ceiling
    const top = f.top + rise - (m - 1 - k) * BUILD_CONSTANTS.stairRisePerCell;
    if (up.top + up.clear - top < HEADROOM.step - EPS) return null;
    run.push([x, y]);
  }
  const shape = shapeOf(s, [f.x, f.y], run, dir);
  if (shape === null) return null;
  // on the storey above: along its outer wall where one runs the stairwell's length, else free
  const wall = across(dir).find((w) =>
    run.every((c) => {
      const [x, y] = step(c, w);
      return !s.above.has(key(x, y));
    }),
  );
  return {
    kind: wall !== undefined ? "wallFlight" : "freeFlight",
    shape,
    foot: [f.x, f.y],
    cells: run,
    dir,
    arrival: [t.x, t.y],
    side: wall ?? OPPOSITE[dir],
    rise,
  };
}

/** The best shape a flight's position has (SHAPES), or null when it has none. */
function shapeOf(s: StairSearch, foot: Vec2, run: readonly Vec2[], dir: Side): FlightShape | null {
  const p = s.previous;
  if (p !== null && p.dir !== null && p.dir === OPPOSITE[dir]) {
    // running back beside the flight that arrived: its foot beside that arrival, its steps beside that stairwell
    const beside = across(dir).find((w) => {
      const [x, y] = step(foot, w);
      return x === p.arrival[0] && y === p.arrival[1];
    });
    const hole = new Set([...p.cells, ...(p.foot !== null ? [p.foot] : [])].map(([x, y]) => key(x, y)));
    if (
      beside !== undefined &&
      run.every((c) => {
        const [x, y] = step(c, beside);
        return hole.has(key(x, y));
      })
    )
      return "switchback";
  }
  if (across(dir).some((w) => run.every(([x, y]) => s.wallBelow(x, y, w)))) return "wall";
  return s.attic ? "free" : null;
}

/** Walking steps over the floor below from the arrival from under it to every cell (none without one). */
function fromArrival(s: StairSearch): Map<string, number> {
  const p = s.previous;
  if (p === null) return new Map();
  return stepsFrom(p.arrival, new Set(s.below.keys()), holesOf(p));
}

/** The cells of the floor a way arrived on that are open under it: a flight's stairwell (a ladder's hatch is climbed out of). */
export const holesOf = (w: WayUp): Set<string> =>
  new Set(w.shape === "ladder" ? [] : w.cells.map(([x, y]) => key(x, y)));

/** The band of the share a flight takes of the room its foot stands in (ROOM_SHARE). */
function shareBand(s: StairSearch, way: WayUp): number {
  const foot = way.foot;
  const room = foot === null ? undefined : s.roomBelow?.(foot[0], foot[1]);
  if (room === undefined) return 0;
  const share = (way.cells.length + 1) / room.cells;
  const band = ROOM_SHARE.findIndex((b) => share <= b + EPS);
  return band < 0 ? ROOM_SHARE.length : band;
}

/**
 * The flight up from the floor below to the storey above (the design's core search: shapes, then the preferences in
 * order, then a draw by seed), or null where none passes.
 */
export function findFlight(s: StairSearch): WayUp | null {
  const all = flightsFrom(s);
  if (all.length === 0) return null;
  const dist = fromArrival(s);
  const rank = (w: WayUp): number[] => [
    SHAPES.indexOf(w.shape as FlightShape),
    s.next === undefined || s.next(w) ? 0 : 1,
    w.foot === null ? 0 : (dist.get(key(w.foot[0], w.foot[1])) ?? (dist.size > 0 ? Infinity : 0)),
    shareBand(s, w),
    w.foot === null ? 0 : (s.nearDoor?.(w.foot[0], w.foot[1]) ?? 0),
  ];
  let best: number[] | null = null;
  let pool: WayUp[] = [];
  for (const w of all) {
    const r = rank(w);
    const cmp = best === null ? -1 : compare(r, best);
    if (cmp < 0) {
      best = r;
      pool = [w];
    } else if (cmp === 0) pool.push(w);
  }
  return pool[s.seed % pool.length] ?? null;
}

const compare = (a: readonly number[], b: readonly number[]): number => {
  for (let i = 0; i < a.length; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
};

/**
 * Where a ladder from the floor below climbs to the storey above: a cell of both with standing room over it, out of every
 * cell kept clear, against an outer wall where one is (design 09 §2.3: a ladder stands against a wall), the best ranked
 * of them (`rank`, lower is better), drawn by the building's seed. Null when none is.
 */
export function ladderCell(
  above: ReadonlyMap<string, { x: number; y: number; floorTop: number; wallTop: number }>,
  below: ReadonlySet<string>,
  blocked: ReadonlySet<string>,
  seed: number,
  rank: (x: number, y: number) => number = () => 0,
): Vec2 | null {
  const cells = [...above.values()].filter(
    (c) =>
      below.has(key(c.x, c.y)) &&
      !blocked.has(key(c.x, c.y)) &&
      c.wallTop - c.floorTop >= HEADROOM.arrival - EPS,
  );
  if (cells.length === 0) return null;
  const walled = cells.filter((c) =>
    SIDES.some((side) => {
      const [dx, dy] = SIDE_STEP[side];
      return !above.has(key(c.x + dx, c.y + dy)) && !below.has(key(c.x + dx, c.y + dy));
    }),
  );
  const any = walled.length > 0 ? walled : cells;
  const best = minOf(any.map((c) => rank(c.x, c.y)));
  const pool = any.filter((c) => rank(c.x, c.y) === best);
  const c = pool[seed % pool.length] as (typeof pool)[number];
  return [c.x, c.y];
}

/** A ladder as the way up (`ladderCell`'s cell), its rise the floor-to-floor height there. */
export function ladderWay(at: Vec2, rise: number): WayUp {
  return {
    kind: "ladder",
    shape: "ladder",
    foot: null,
    cells: [[at[0], at[1]]],
    dir: null,
    arrival: [at[0], at[1]],
    side: null,
    rise,
  };
}

/**
 * Walking steps over a floor from a cell to every cell it reaches (4-connected, not through `holes`): what "near the
 * arrival from below" measures for a ladder upstairs.
 */
export function stepsFrom(from: Vec2, floor: ReadonlySet<string>, holes: ReadonlySet<string>): Map<string, number> {
  const out = new Map<string, number>([[key(from[0], from[1]), 0]]);
  let front: Vec2[] = [from];
  for (let d = 1; front.length > 0; d++) {
    const next: Vec2[] = [];
    for (const c of front)
      for (const side of SIDES) {
        const [x, y] = step(c, side);
        const k = key(x, y);
        if (out.has(k) || holes.has(k) || !floor.has(k)) continue;
        out.set(k, d);
        next.push([x, y]);
      }
    front = next;
  }
  return out;
}
