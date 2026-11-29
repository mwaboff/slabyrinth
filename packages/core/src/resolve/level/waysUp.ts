/**
 * Ways up a rise (generator 7), part of step 4 (terrain "over"): where a route meets ground more than a walkable step
 * higher, something a character can climb.
 *   - `stairsFindRise`: a stairs op is "a way up along this line". When its ends stand at one height, or the rise is not
 *     between them for its whole width (a ragged height edge wanders off the outline the ends were drawn to), the
 *     flight is laid across the nearest rise along its line (stairsSpan, read by resolve/level/relief.ts).
 *   - `pathWaysUp`: where a path op's cells cross a rise, a way up over its width at the real edge, of a kind chosen by
 *     the rise, the room along the path and the route (stepPathWaysUp): a graded slope, a flight of steps, a ladder.
 * Both lay one straight band for the whole width, although the ragged edge differs per column: the band starts on the
 * low ground in every column and ends on the high ground in every column.
 * Reads: cell states, heights, flags and owners, the stair edges asked for so far, the structures' held cells, the
 * plan's features, the path ops as drawn (PathRecords.drawn). Writes: cell heights (a slope's floor and PATH flag too),
 * stair edges (turned into EDGE.STAIR by resolve/level/edges.ts stepStairs), and a slope's record in ReliefRecords.ramps.
 */
import type { TerrainOp, Vec2 } from "../../contracts/plan";
import { CELL, CELL_FLAG } from "../../contracts/resolved";
import { MAX_STEP_QUARTERS, stairsAcross } from "../playability";
import { isWater } from "../materials";
import type { PathRecords } from "./paths";
import type { ReliefRecords } from "./relief";
import type { ReadOnly, ResolveGrid } from "./grid";
import { maxOf, minOf } from "../../util/lists";

export const WAYS_UP = {
  /**
   * How far (cells) a stairs op looks along its line past either end for the rise it was meant for, and a path's band
   * column for its own edge: twice the 3 cells a ragged height edge was measured to wander from the outline drawn
   * (organicTiers over growRing reaches 2 cells out and bites further in), and short of the next terrace, which a town
   * on terraces puts 8 cells or more deeper.
   */
  reach: 6,
  /** A stairs op that finds no rise names the nearest one within this many cells of its line. */
  hintRadius: 16,
  /** Cells of run per tile of rise: a road's graded slope (carts), a foot path's slope, a flight of steps. */
  cartGrade: 2.5,
  footGrade: 2,
  stepGrade: 1,
  /** A foot path takes a slope only up a bank of at most this many quarter tiles; higher, it climbs steps. */
  footSlopeMaxQ: 6,
  /** A path at least this wide (cells) is a road carts use. */
  cartWidth: 3,
  /**
   * A path's crossing whose edge runs along the path for more than this many times its width (plus 2) is the path
   * running along the foot or the lip of the rise, not over it: no way up is laid there.
   */
  alongFactor: 2,
} as const;

/** A line of cells across a rise: column `c` across it, step `k` along it from `origin` (k grows toward `d`). */
export interface RiseLine {
  readonly ox: number;
  readonly oy: number;
  readonly dx: number;
  readonly dy: number;
  /** The unit across the line (positive x or y). */
  readonly px: number;
  readonly py: number;
}

const cellOn = (work: ResolveGrid, l: RiseLine, c: number, k: number): number =>
  work.idx(l.ox + l.px * c + l.dx * k, l.oy + l.py * c + l.dy * k);

/** A cell's floor height (quarters; a raised deck's own) when it is open floor, else null. */
function floorAt(work: ResolveGrid, i: number): number | null {
  if (i < 0 || work.state[i] !== CELL.OPEN || ((work.flags[i] as number) & CELL_FLAG.NO_FLOOR) !== 0)
    return null;
  return work.deckHeightOf(i) ?? (work.height[i] as number);
}

/** The rise (quarters, signed along the line) from step k to k + 1 of column c: 0 where it is walkable or no rise. */
function riseAt(work: ResolveGrid, l: RiseLine, c: number, k: number): number {
  const a = cellOn(work, l, c, k);
  const b = cellOn(work, l, c, k + 1);
  const ha = floorAt(work, a);
  const hb = floorAt(work, b);
  if (ha === null || hb === null || work.hasStairEdge(a, b)) return 0;
  return Math.abs(hb - ha) > MAX_STEP_QUARTERS ? hb - ha : 0;
}

/**
 * The rise of column c between steps `lo` and `hi` nearest the span [k0, k1] (an edge inside it is nearest; a tie goes to
 * the far end), climbing in the direction `sign` (0: either): its step k (the edge lies between k and k + 1) and rise.
 */
function nearestRise(
  work: ResolveGrid,
  l: RiseLine,
  c: number,
  lo: number,
  hi: number,
  k0: number,
  k1: number,
  sign: number,
): { k: number; q: number } | null {
  let best: { k: number; q: number; d: number } | null = null;
  for (let k = lo; k < hi; k++) {
    const q = riseAt(work, l, c, k);
    if (q === 0 || (sign !== 0 && Math.sign(q) !== sign)) continue;
    const d = Math.max(0, k0 - (k + 0.5), k + 0.5 - k1);
    if (!best || d <= best.d) best = { k, q, d };
  }
  return best ? { k: best.k, q: best.q } : null;
}

/** The columns' rises nearest [k0, k1] within `reach` either way, all climbing one way (the middle column's). */
function bandRise(
  work: ResolveGrid,
  l: RiseLine,
  cols: readonly number[],
  k0: number,
  k1: number,
  reach: number,
): { edges: Map<number, number>; riseQ: number; sign: number } | null {
  const mid = cols[Math.floor((cols.length - 1) / 2)] as number;
  const order = [mid, ...cols.filter((c) => c !== mid)];
  let sign = 0;
  const edges = new Map<number, number>();
  let riseQ = 0;
  for (const c of order) {
    const r = nearestRise(work, l, c, k0 - reach, k1 + reach, k0, k1, sign);
    if (!r) continue;
    if (sign === 0) sign = Math.sign(r.q);
    edges.set(c, r.k);
    riseQ = Math.max(riseQ, Math.abs(r.q));
  }
  if (edges.size === 0 || edges.size * 2 < cols.length) return null;
  // the whole rise of each column from the band's low end to its high end (a ragged edge may climb in more than one step)
  const ks = [...edges.values()];
  const kmin = minOf(ks);
  const kmax = maxOf(ks);
  for (const c of edges.keys()) {
    const a = floorAt(work, cellOn(work, l, c, kmin));
    const b = floorAt(work, cellOn(work, l, c, kmax + 1));
    if (a !== null && b !== null) riseQ = Math.max(riseQ, Math.abs(b - a));
  }
  return { edges, riseQ, sign };
}

/**
 * Generator 7 (`stairsFindRise`): where a stairs op's flight goes, as steps along its line from `from` (k = 0) to `to`
 * (k = n) for the columns `cols` across it. "drawn": every column climbs between its ends, so it is laid as drawn.
 * "none": no rise lies along its line within WAYS_UP.reach of either end. Otherwise one flight for the whole width,
 * from a step on the low ground of every column to one on the high ground of every column, with a cell of run per
 * tile of rise and the edge in the middle of it. `blocked`: that flight would reach, past the cells drawn, a building
 * or a cell a structure keeps (its wall ring, a door's approach, a porch): the cell, and nothing is moved.
 */
export function stairsSpan(
  work: ResolveGrid,
  l: RiseLine,
  cols: readonly number[],
  n: number,
): "drawn" | "none" | { s: number; e: number } | { blocked: Vec2 } {
  const climbs = cols.map((c) => {
    const a = floorAt(work, cellOn(work, l, c, 0));
    const b = floorAt(work, cellOn(work, l, c, n));
    return a === null || b === null || Math.abs(b - a) <= MAX_STEP_QUARTERS ? 0 : Math.sign(b - a);
  });
  // as drawn while it climbs between its ends in half its columns or more, one way (a ragged edge may leave a column
  // flat, or climbing gently past the end: that column is laid as it was)
  const way = Math.sign(climbs.reduce((t, s) => t + s, 0));
  if (way !== 0 && climbs.filter((s) => s === way).length * 2 >= climbs.length) return "drawn";
  const band = bandRise(work, l, cols, 0, n, WAYS_UP.reach);
  if (!band) return "none";
  const span = flightSpan(band.edges, Math.ceil(band.riseQ / 4 / WAYS_UP.stepGrade));
  for (const c of cols)
    for (let k = span.s; k <= span.e; k++) {
      if (k >= 0 && k <= n) continue;
      const i = cellOn(work, l, c, k);
      if (i >= 0 && (work.inBuilding(i) || work.structs?.holdsCell(...work.cellXY(i)) === true))
        return { blocked: work.cellXY(i) };
    }
  return span;
}

/** A run of `need` steps over the edges (column -> step k before its edge), centred on them and at least as long. */
function flightSpan(edges: ReadonlyMap<number, number>, need: number): { s: number; e: number } {
  const ks = [...edges.values()];
  const kmin = minOf(ks);
  const span = maxOf(ks) + 1 - kmin;
  const n = Math.max(need, span);
  const s = kmin - Math.floor((n - span) / 2);
  return { s, e: s + n };
}

/**
 * The warning hint of a stairs op that found no rise: the nearest rise to its line (cells more than a walkable step
 * apart, no stair edge between them) within WAYS_UP.hintRadius, and a from and to across it.
 */
export function nearestRiseHint(work: ResolveGrid, from: Vec2, to: Vec2): string {
  const r = WAYS_UP.hintRadius;
  const x0 = Math.min(from[0], to[0]) - r;
  const x1 = Math.max(from[0], to[0]) + r;
  const y0 = Math.min(from[1], to[1]) - r;
  const y1 = Math.max(from[1], to[1]) + r;
  const segDist = (px: number, py: number): number => {
    const vx = to[0] - from[0];
    const vy = to[1] - from[1];
    const len2 = vx * vx + vy * vy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - from[0]) * vx + (py - from[1]) * vy) / len2)) : 0;
    return Math.hypot(px - (from[0] + vx * t), py - (from[1] + vy * t));
  };
  let best: { low: Vec2; high: Vec2; q: number; d: number } | null = null;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = work.idx(x, y);
      const hi = floorAt(work, i);
      if (hi === null) continue;
      for (const [nx, ny] of [
        [x + 1, y],
        [x, y + 1],
      ] as const) {
        const j = work.idx(nx, ny);
        const hj = floorAt(work, j);
        if (hj === null || work.hasStairEdge(i, j) || Math.abs(hj - hi) <= MAX_STEP_QUARTERS) continue;
        const d = segDist((x + nx) / 2, (y + ny) / 2);
        if (d > r || (best && d >= best.d)) continue;
        best =
          hj > hi
            ? { low: [x, y], high: [nx, ny], q: hj - hi, d }
            : { low: [nx, ny], high: [x, y], q: hi - hj, d };
      }
    }
  if (!best)
    return "no rise lies near it: remove it, or raise the ground it should climb to with a height op first";
  const across = stairsAcross(best.low, best.high, best.q);
  return `the nearest rise is the ${best.q / 4}-tile edge between ${best.low[0]},${best.low[1]} and ${best.high[0]},${best.high[1]} (where the ragged edge was built): use from [${across.from[0]},${across.from[1]}] and to [${across.to[0]},${across.to[1]}]`;
}

// ───────────────────────────── a path's ways up ─────────────────────────────

type PathOp = Extract<TerrainOp, { op: "path" }>;

/** What a way up is: a graded slope, a flight of steps, a ladder against the face. */
export type WayUpKind = "slope" | "steps" | "ladder";

/** Cells no way up reshapes: what already stands or is kept there. */
const KEPT: number =
  CELL_FLAG.NO_FLOOR |
  CELL_FLAG.WATER |
  CELL_FLAG.BRIDGE |
  CELL_FLAG.LINK |
  CELL_FLAG.STEPS |
  CELL_FLAG.STAIRWELL |
  CELL_FLAG.FEATURE;

/**
 * The kind of way up for a rise of `riseQ` quarters with `run` free cells of run along the route (the most a way may
 * span), on a cart road or a foot path, and the run it takes: a slope where there is run for it (a foot path only up a
 * bank), steps where there is less, a ladder where there is room for neither. `span` is the least run that reaches
 * from the low ground of every column to the high ground of every column.
 */
export function wayUpKind(
  riseQ: number,
  run: number,
  span: number,
  cart: boolean,
): { way: WayUpKind; n: number } {
  const grade = cart ? WAYS_UP.cartGrade : WAYS_UP.footGrade;
  const slope = Math.max(span, Math.ceil(riseQ / MAX_STEP_QUARTERS), Math.ceil((riseQ / 4) * grade));
  const steps = Math.max(span, Math.ceil(riseQ / 4 / WAYS_UP.stepGrade));
  if ((cart || riseQ <= WAYS_UP.footSlopeMaxQ) && run >= slope) return { way: "slope", n: slope };
  if (run >= steps) return { way: "steps", n: steps };
  return { way: "ladder", n: 1 };
}

/**
 * Generator 7 (`pathWaysUp`): every path op (not water) whose painted cells cross a rise of more than a walkable step
 * gets a way up there, over its width at the real edge (wayUpKind; see the module comment). Runs after the over-layer
 * terrain and the building pads, before the edges, so the slope's half-tile ledges and the steps' and ladder's stair
 * edges are what the edges and the walks read.
 */
export function stepPathWaysUp(work: ResolveGrid, paths: ReadOnly<PathRecords>, relief: ReliefRecords): void {
  if (!work.profile.pathWaysUp) return;
  const planFeatures = new Set<number>();
  for (const ft of work.level.features)
    for (const c of work.footprint(ft.at, ft.size ?? [1, 1]).cells) planFeatures.add(c);
  // flights asked for so far (stairs ops, platform and bridge flights) and the ways laid here are not reshaped
  const taken = new Set<number>();
  for (const key of work.stairEdges) for (const i of key.split(",").map(Number)) taken.add(i);
  for (const { op, cells } of paths.drawn) {
    if (isWater(op.material)) continue;
    const painted = new Set(cells);
    for (const crossing of crossingsOf(work, painted))
      wayUpAt(work, op, crossing, relief, planFeatures, taken);
  }
}

/** One place a path crosses a rise: the cells' travel axis and climbing sign, columns across it, the low steps. */
interface Crossing {
  readonly axis: "x" | "y";
  readonly sign: number;
  /** Across coordinate -> along coordinate of the low cell, per column the path's own cells cross the edge in. */
  readonly lows: ReadonlyMap<number, number>;
}

/** The places a path's cells cross a rise: its cliff edges grouped (low cells within 2 of each other) and read. */
function crossingsOf(work: ResolveGrid, painted: ReadonlySet<number>): Crossing[] {
  const edges: Array<{ i: number; j: number; axis: "x" | "y"; q: number }> = [];
  for (const i of [...painted].sort((a, b) => a - b)) {
    const [x, y] = work.cellXY(i);
    for (const [axis, j] of [
      ["x", work.idx(x + 1, y)],
      ["y", work.idx(x, y + 1)],
    ] as const) {
      if (j < 0 || !painted.has(j)) continue;
      const hi = floorAt(work, i);
      const hj = floorAt(work, j);
      if (hi === null || hj === null || work.hasStairEdge(i, j)) continue;
      if (Math.abs(hj - hi) > MAX_STEP_QUARTERS) edges.push({ i, j, axis, q: hj - hi });
    }
  }
  // group: two edges are one crossing when their first cells lie within 2 cells of each other
  const group = edges.map((_, k) => k);
  const root = (k: number): number => {
    while (group[k] !== k) k = group[k] = group[group[k] as number] as number;
    return k;
  };
  for (let a = 0; a < edges.length; a++)
    for (let b = a + 1; b < edges.length; b++) {
      const [ax, ay] = work.cellXY((edges[a] as (typeof edges)[number]).i);
      const [bx, by] = work.cellXY((edges[b] as (typeof edges)[number]).i);
      if (Math.max(Math.abs(ax - bx), Math.abs(ay - by)) <= 2) group[root(a)] = root(b);
    }
  const byRoot = new Map<number, typeof edges>();
  edges.forEach((e, k) => {
    const list = byRoot.get(root(k)) ?? [];
    list.push(e);
    byRoot.set(root(k), list);
  });
  const out: Crossing[] = [];
  for (const list of byRoot.values()) {
    // the travel axis the most edges cross, then the way most of them climb
    const ys = list.filter((e) => e.axis === "y").length;
    const axis: "x" | "y" = ys * 2 >= list.length ? "y" : "x";
    const along = list.filter((e) => e.axis === axis);
    const up = along.filter((e) => e.q > 0).length;
    const sign = up * 2 >= along.length ? 1 : -1;
    const lows = new Map<number, number>();
    for (const e of along) {
      if (Math.sign(e.q) !== sign) continue;
      const [x, y] = work.cellXY(sign > 0 ? e.i : e.j);
      const [c, a] = axis === "y" ? [x, y] : [y, x];
      if (!lows.has(c)) lows.set(c, a);
    }
    if (lows.size > 0) out.push({ axis, sign, lows });
  }
  return out;
}

/** Lays the way up at one crossing of path `op` (stepPathWaysUp). */
function wayUpAt(
  work: ResolveGrid,
  op: Readonly<Pick<PathOp, "id" | "width" | "material">> & {
    readonly sidewalk?: unknown;
    readonly crossings?: unknown;
  },
  x: Crossing,
  relief: ReliefRecords,
  planFeatures: ReadonlySet<number>,
  taken: Set<number>,
): void {
  const cs = [...x.lows.keys()].sort((a, b) => a - b);
  const cmin = cs[0] as number;
  const cmax = cs[cs.length - 1] as number;
  const width = Math.max(1, Math.round(op.width));
  // the path running along the rise's foot or lip, not over it
  if (cmax - cmin + 1 > WAYS_UP.alongFactor * width + 2) return;
  const mid = cs[Math.floor((cs.length - 1) / 2)] as number;
  const midLow = x.lows.get(mid) as number;
  // the line: k = 0 is the middle column's low cell, k grows toward the high ground; columns across it
  const l: RiseLine =
    x.axis === "y"
      ? { ox: mid, oy: midLow, dx: 0, dy: x.sign, px: 1, py: 0 }
      : { ox: midLow, oy: mid, dx: x.sign, dy: 0, px: 0, py: 1 };
  const w = Math.max(width, cmax - cmin + 1);
  const first = cmin - mid - Math.floor((w - (cmax - cmin + 1)) / 2);
  const cols = Array.from({ length: w }, (_, k) => first + k);
  const band = bandRise(work, l, cols, 0, 0, WAYS_UP.reach);
  if (!band || band.sign !== 1) return;
  const kept = [...band.edges.keys()];
  const ks = [...band.edges.values()];
  const kmin = minOf(ks);
  const kmax = maxOf(ks);
  const region = work.regionAt(cellOn(work, l, 0, 0));
  const free = (i: number): boolean =>
    i >= 0 &&
    work.state[i] === CELL.OPEN &&
    ((work.flags[i] as number) & KEPT) === 0 &&
    !taken.has(i) &&
    !planFeatures.has(i) &&
    !work.inBuilding(i) &&
    work.regionAt(i) === region &&
    work.structs?.holdsCell(...work.cellXY(i)) !== true;
  const h = (c: number, k: number): number | null => floorAt(work, cellOn(work, l, c, k));
  const cart = op.sidewalk !== undefined || op.crossings !== undefined || op.width >= WAYS_UP.cartWidth;
  const most = Math.ceil((band.riseQ / 4) * WAYS_UP.cartGrade) + 1;
  // the free run either side of the edge: free cells in every column, the ground walkable from one to the next
  const room = (from: number, step: 1 | -1): number => {
    let n = 0;
    for (let k = from; n < most; k += step) {
      const ok = kept.every((c) => {
        const here = h(c, k);
        const prev = n === 0 ? here : h(c, k - step);
        return (
          free(cellOn(work, l, c, k)) &&
          here !== null &&
          prev !== null &&
          Math.abs(here - prev) <= MAX_STEP_QUARTERS
        );
      });
      if (!ok) break;
      n++;
    }
    return n;
  };
  const low = room(kmin, -1);
  const high = room(kmax + 1, 1);
  if (low === 0 || high === 0) return;
  let between = true;
  for (let k = kmin + 1; k <= kmax && between; k++) between = kept.every((c) => free(cellOn(work, l, c, k)));
  const sMin = kmin - low + 1;
  const eMax = kmax + high;
  const span = kmax + 1 - kmin;
  const choice = between
    ? wayUpKind(band.riseQ, eMax - sMin, span, cart)
    : ({ way: "ladder", n: 1 } as const);
  const n = choice.n;
  let s = kmin - Math.floor((n - span) / 2);
  if (s + n > eMax) s = eMax - n;
  if (s < sMin) s = sMin;
  const e = s + n;
  // the ground either end may climb on a little (walkable steps): the way takes what its ends really are
  const whole = maxOf(kept.map((c) => Math.abs((h(c, e) ?? 0) - (h(c, s) ?? 0))));
  const way: WayUpKind =
    choice.way === "slope" && whole > MAX_STEP_QUARTERS * n
      ? whole > 4 * WAYS_UP.stepGrade * n
        ? "ladder"
        : "steps"
      : choice.way;
  if (way === "ladder") {
    // one ladder against the face, in the column nearest the middle that has its own edge
    const c = [...kept].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)[0] as number;
    const k = band.edges.get(c) as number;
    const [foot, top] = [cellOn(work, l, c, k), cellOn(work, l, c, k + 1)];
    if (!free(foot) || !free(top)) return;
    work.addStairEdge(foot, top);
    taken.add(foot).add(top);
    return;
  }
  const laid: Vec2[] = [];
  for (const c of kept) {
    const h0 = h(c, s);
    const h1 = h(c, e);
    if (h0 === null || h1 === null) continue;
    const seq: number[] = [];
    for (let k = s; k <= e; k++) {
      const i = cellOn(work, l, c, k);
      if (k > s && k < e)
        work.height[i] =
          way === "slope"
            ? h0 + 2 * Math.round(((h1 - h0) * (k - s)) / n / 2)
            : h0 + Math.round(((h1 - h0) * (k - s)) / n);
      if (way === "slope") {
        work.setMaterial(i, op.material);
        work.flags[i] = (work.flags[i] as number) | CELL_FLAG.PATH;
        laid.push(work.cellXY(i));
      }
      seq.push(i);
      taken.add(i);
    }
    if (way === "steps")
      for (let k = 1; k < seq.length; k++) work.addStairEdge(seq[k - 1] as number, seq[k] as number);
  }
  if (way === "slope" && laid.length > 0) {
    const at = (k: number): Vec2 => work.cellXY(cellOn(work, l, 0, k));
    relief.ramps.push({ id: `${op.id}~up${relief.ramps.length}`, cells: laid, from: at(s), to: at(e) });
  }
}
