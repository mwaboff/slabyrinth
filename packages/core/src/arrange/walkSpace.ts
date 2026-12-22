/**
 * Where a figure can stand among placed pieces (generator 9, the base of arrange/assemblyWalk.ts): points `WALK.grid`
 * apart, each judged by the whole circle a figure takes, exactly, against each piece's measured box as turned. So a
 * piece of any thinness stops everybody within its reach, a gap of 0.8 or more is always found and one of 0.6 or less
 * never is. A box holds the piece's drawn shape: an opening inside one piece (a one-piece arch, a door) reads as shut.
 */
import { turnBasis } from "../util/turn";
import type { V3 } from "./curve";
import { shapeOf, type Pose } from "./jointsShape";

export const WALK = {
  /** People step this high (tiles), and a surface may stand this much proud of that. */
  step: 0.5,
  slack: 0.05,
  headroom: 2,
  radius: 0.3,
  grid: 0.125,
  /** The share of a figure's base with a floor within a step of its feet. */
  base: 0.75,
  /** Tops this near each other are one floor: the highest of them. */
  alike: 0.1,
} as const;

/** What a figure needs on its way: `HUMAN`, or less of one thing to find out what shuts a place. */
export interface Limits {
  readonly step: number;
  readonly headroom: number;
  readonly radius: number;
  /** Lattice points from one place to the next: 2 goes over the slit between two boards. */
  readonly leap: number;
}
export const HUMAN: Limits = {
  step: WALK.step + WALK.slack,
  headroom: WALK.headroom,
  radius: WALK.radius,
  leap: 2,
};

export interface WalkPiece {
  readonly pose: Pose;
  readonly name: string;
}

/** The height of the ground under a point, null where there is none. */
export type Ground = (x: number, z: number) => number | null;

/** A piece as a box in its own turn, its top level or a ramp. */
export interface Solid {
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly c: number;
  readonly s: number;
  readonly min: readonly [x: number, z: number];
  readonly max: readonly [x: number, z: number];
  readonly lo: number;
  readonly hi: number;
  /** The top at a point of the box, in its own turn. */
  readonly topAt: (x: number, z: number) => number;
}

/** A ramp rises at most this for each tile along (steeper, it is a face to climb), and nothing of it stands further over its high end than this. */
const RAMP = 1.25;
const PROUD = 0.3;

export function solidOf({ pose, name }: WalkPiece): Solid {
  const shape = shapeOf(pose);
  const g = pose.geom.size;
  const v = shape?.visible ?? [-g.x / 2, 0, -g.z / 2, g.x / 2, g.y, g.z / 2];
  const { c, s } = turnBasis(pose.yaw);
  const hi = pose.y + v[4];
  let topAt: Solid["topAt"] = () => hi;
  if (shape?.slope !== undefined) {
    const { W, E, S, N } = shape.ends;
    // (a plan's own measures say that it slopes, not along which side)
    const axis = shape.slopeAxis ?? (Math.abs(E[1] - W[1]) > Math.abs(N[1] - S[1]) ? "x" : "z");
    const [from, to] = axis === "x" ? [v[0], v[3]] : [v[2], v[5]];
    const [a, b] = axis === "x" ? [W[1], E[1]] : [S[1], N[1]];
    const long = to - from;
    // (a piece that ends higher than its slope does is no ramp: a boulder, a rail with one low post)
    if (Math.abs(b - a) > 0.15 && Math.abs(b - a) <= RAMP * long && v[4] - Math.max(a, b) <= PROUD)
      topAt = (x, z) => pose.y + a + ((b - a) * ((axis === "x" ? x : z) - from)) / long;
  }
  return {
    name,
    x: pose.x,
    z: pose.z,
    c,
    s,
    min: [v[0], v[2]],
    max: [v[3], v[5]],
    lo: pose.y + v[1],
    hi,
    topAt,
  };
}

/** A solid as a point sees it: how far its box is in plan (0 over it), and its top at the nearest point of it. */
export function seen(b: Solid, x: number, z: number): { away: number; top: number } {
  const [dx, dz] = [x - b.x, z - b.z];
  const [u, v] = [dx * b.c - dz * b.s, dx * b.s + dz * b.c];
  const cu = Math.max(b.min[0], Math.min(b.max[0], u));
  const cv = Math.max(b.min[1], Math.min(b.max[1], v));
  return { away: Math.hypot(u - cu, v - cv), top: b.topAt(cu, cv) };
}

/** Does a line from `o` along `d` meet a solid's box (or start in it)? With no way at all: is `o` in it? */
export const lineMeets = (o: V3, d: V3, b: Solid): boolean => lineReaches(o, d, b) < Infinity;

/** How many of its `d` a line from `o` goes until it meets a solid's box (Infinity: it does not; 0: it starts in it). */
export function lineReaches(o: V3, d: V3, b: Solid): number {
  const [x, z] = [o[0] - b.x, o[2] - b.z];
  const from = [x * b.c - z * b.s, o[1], x * b.s + z * b.c];
  const way = [d[0] * b.c - d[2] * b.s, d[1], d[0] * b.s + d[2] * b.c];
  const lo = [b.min[0], b.lo, b.min[1]];
  const hi = [b.max[0], b.hi, b.max[1]];
  let [near, far] = [0, Infinity];
  for (let k = 0; k < 3; k++) {
    const [p, v, l, h] = [from[k], way[k], lo[k], hi[k]] as [number, number, number, number];
    if (Math.abs(v) < 1e-12) {
      if (p < l || p > h) return Infinity;
      continue;
    }
    const [s, t] = [(l - p) / v, (h - p) / v];
    near = Math.max(near, Math.min(s, t));
    far = Math.min(far, Math.max(s, t));
    if (near > far) return Infinity;
  }
  return near;
}

/** Does a solid, seen so from a point, stand in the way of a figure there with its feet at `y`? */
export const inWay = (b: Solid, at: { away: number; top: number }, y: number, l: Limits): boolean =>
  at.away <= l.radius && at.top > y + l.step && b.lo < y + l.headroom - 0.01;

/** A point of the lattice near a piece or a way's end, with the solids within a figure's reach. */
interface Column {
  readonly cell: number;
  readonly x: number;
  readonly z: number;
  readonly near: Array<{ solid: Solid; away: number; top: number }>;
  /** The tops over it and its ground, ascending. */
  readonly tops: number[];
}

/** A place a figure can stand: over a column, its feet at `y`. */
export interface Place {
  readonly x: number;
  readonly z: number;
  readonly y: number;
  readonly cell: number;
  /** On the ground, not on a piece. */
  readonly ground: boolean;
  /** Something hangs over it. */
  readonly covered: boolean;
}

/** Every place a figure can stand near the pieces; `over[column]` lists those over a column. */
export interface Places {
  readonly all: readonly Place[];
  readonly over: ReadonlyArray<readonly number[]>;
}

/** Open ground round the pieces that is still read (tiles). */
const MARGIN = 1.5;

/**
 * The lattice over the pieces and a margin of ground. Only points within reach of a piece (or of `kept` points) are
 * columns; the rest is open ground, known by its cell alone, so a big thing with much empty ground costs little.
 */
export class WalkSpace {
  readonly solids: readonly Solid[];
  readonly nx: number;
  readonly nz: number;
  private readonly x0: number;
  private readonly z0: number;
  private readonly columnAt: Int32Array;
  private readonly columns: Column[] = [];

  constructor(
    pieces: readonly WalkPiece[],
    readonly ground: Ground,
    kept: readonly V3[],
    keptReach: number,
  ) {
    this.solids = pieces.map(solidOf);
    const g = WALK.grid;
    const reach = this.solids.map(
      (b) => Math.hypot(Math.max(-b.min[0], b.max[0]), Math.max(-b.min[1], b.max[1])) + WALK.radius,
    );
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    const hold = (x: number, z: number, r: number): void => {
      [x0, z0] = [Math.min(x0, x - r), Math.min(z0, z - r)];
      [x1, z1] = [Math.max(x1, x + r), Math.max(z1, z + r)];
    };
    this.solids.forEach((b, k) => {
      hold(b.x, b.z, reach[k] ?? 0);
    });
    for (const p of kept) hold(p[0], p[2], keptReach);
    this.x0 = Math.floor(x0) - MARGIN;
    this.z0 = Math.floor(z0) - MARGIN;
    this.nx = Math.max(1, Math.ceil((x1 + MARGIN - this.x0) / g));
    this.nz = Math.max(1, Math.ceil((z1 + MARGIN - this.z0) / g));
    this.columnAt = new Int32Array(this.nx * this.nz).fill(-1);
    const round = (x: number, z: number, r: number, visit: (cell: number) => void): void => {
      const [i0, j0] = [Math.floor((x - r - this.x0) / g), Math.floor((z - r - this.z0) / g)];
      const [i1, j1] = [Math.ceil((x + r - this.x0) / g), Math.ceil((z + r - this.z0) / g)];
      for (let j = Math.max(0, j0); j <= Math.min(this.nz - 1, j1); j++)
        for (let i = Math.max(0, i0); i <= Math.min(this.nx - 1, i1); i++) visit(j * this.nx + i);
    };
    for (const p of kept)
      round(p[0], p[2], keptReach, (cell) => {
        this.columnOf(cell);
      });
    this.solids.forEach((solid, k) => {
      round(solid.x, solid.z, reach[k] ?? 0, (cell) => {
        const at = seen(solid, ...this.pointOf(cell));
        if (at.away <= WALK.radius) this.columnOf(cell).near.push({ solid, ...at });
      });
    });
    for (const col of this.columns) {
      for (const n of col.near) if (n.away < 1e-9) col.tops.push(n.top);
      const under = this.ground(col.x, col.z);
      if (under !== null) col.tops.push(under);
      col.tops.sort((a, b) => a - b);
    }
  }

  pointOf(cell: number): [x: number, z: number] {
    const i = cell % this.nx;
    return [this.x0 + (i + 0.5) * WALK.grid, this.z0 + ((cell - i) / this.nx + 0.5) * WALK.grid];
  }

  cellAt(x: number, z: number): number {
    const i = Math.floor((x - this.x0) / WALK.grid);
    return this.beside(0, i, Math.floor((z - this.z0) / WALK.grid));
  }

  private columnOf(cell: number): Column {
    const had = this.columns[this.columnAt[cell] ?? -1];
    if (had) return had;
    const [x, z] = this.pointOf(cell);
    const made: Column = { cell, x, z, near: [], tops: [] };
    this.columnAt[cell] = this.columns.length;
    this.columns.push(made);
    return made;
  }

  /** The column at a cell, or -1: open ground. */
  column(cell: number): number {
    return this.columnAt[cell] ?? -1;
  }

  /** The cell `di`, `dj` lattice steps from another; -1 past the edge. */
  beside(cell: number, di: number, dj: number): number {
    const i = (cell % this.nx) + di;
    const j = Math.floor(cell / this.nx) + dj;
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : j * this.nx + i;
  }

  /** The cells that have a column: those a piece is within reach of. */
  get columnCells(): number[] {
    return this.columns.map((c) => c.cell);
  }

  /** Does something stand in a figure's way at a cell, its feet at `y`? */
  barred(cell: number, y: number, l: Limits): boolean {
    return this.columns[this.column(cell)]?.near.some((n) => inWay(n.solid, n, y, l)) === true;
  }

  /** Is there a floor (a top or the ground) at a cell within a step of `y`? */
  private floorNear(cell: number, y: number, step: number): boolean {
    const col = this.columns[this.column(cell)];
    if (col) return col.tops.some((h) => Math.abs(h - y) <= step);
    const under = this.ground(...this.pointOf(cell));
    return under !== null && Math.abs(under - y) <= step;
  }

  /** Every place a figure with these needs can stand: floor under most of its base, nothing in its way. */
  places(l: Limits): Places {
    const r = Math.floor(l.radius / WALK.grid);
    const base: Array<[number, number]> = [];
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) if (Math.hypot(di, dj) * WALK.grid <= l.radius) base.push([di, dj]);
    const all: Place[] = [];
    const over = this.columns.map((col) => {
      const here: number[] = [];
      const under = this.ground(col.x, col.z);
      col.tops.forEach((y, k) => {
        if ((col.tops[k + 1] ?? Infinity) - y < WALK.alike) return;
        if (col.near.some((n) => inWay(n.solid, n, y, l))) return;
        // (a top inside another piece is no floor)
        if (col.near.some((n) => n.away < 1e-9 && n.top > y + 0.02 && n.solid.lo < y + WALK.alike)) return;
        const held = base.filter(([di, dj]) => {
          const cell = this.beside(col.cell, di, dj);
          return cell >= 0 && this.floorNear(cell, y, l.step);
        });
        if (held.length < base.length * WALK.base) return;
        here.push(all.length);
        all.push({
          x: col.x,
          z: col.z,
          y,
          cell: col.cell,
          ground: under !== null && Math.abs(y - under) < 0.01,
          covered: col.near.some((n) => n.solid.lo > y + 1),
        });
      });
      return here;
    });
    return { all, over };
  }
}
