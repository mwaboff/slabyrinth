/**
 * Shape metrics measured on resolved cells (design review and organic-terrain tests):
 * the longest straight outline segment, square corners, and how much of its bounding box a cell set fills.
 */
import type { Vec2 } from "../contracts/plan";
import { CELL, type ResolvedArea, type ResolvedArrangement, type ResolvedLevel } from "../contracts/resolved";
import { cellIndex } from "../resolve/levelGrid";
import { traceRings } from "../resolve/trace";
import { maxOf, minOf } from "../util/lists";

export type CellSet = ReadonlyArray<readonly [number, number]>;

/** The assemblies a level places: what the plan builds itself, of single pieces. */
export const builtThings = (L: ResolvedLevel): ResolvedArrangement[] =>
  (L.arrangements ?? []).filter((a) => a.assembly !== undefined);

/** The cells a placed assembly takes or lays a floor on (a cell may come twice). */
export const takenCells = (a: ResolvedArrangement): Vec2[] => [
  ...a.cells,
  ...(a.walk?.floors ?? []).map((f) => f.at),
];

/**
 * How much of the space it stands in a placed assembly fills, in cells: of the area most of it is in, or of the level's
 * open ground when that is none (`area` null). Null when it takes no cell of the level.
 */
export function shareOfSpace(
  L: ResolvedLevel,
  a: ResolvedArrangement,
): { area: ResolvedArea | null; taken: number; of: number } | null {
  // (cells by area index, 0: in no area; open ones only)
  const by = new Map<number, number>();
  const open = (i: number): boolean => L.cells.state[i] === CELL.OPEN;
  const on = new Set(takenCells(a).map(([x, y]) => cellIndex(L.bounds, x - L.bounds.x, y - L.bounds.y)));
  for (const i of on)
    if (i >= 0 && open(i)) by.set(L.cells.area[i] ?? 0, (by.get(L.cells.area[i] ?? 0) ?? 0) + 1);
  const [most] = [...by].sort((p, q) => q[1] - p[1]);
  if (most === undefined) return null;
  const [index, taken] = most;
  const of = L.cells.area.filter((v, i) => v === index && open(i)).length;
  return { area: L.areas.find((r) => r.id === L.areaIds[index - 1]) ?? null, taken, of };
}

/** Outline rings of a cell set as vertex lists with collinear points merged. */
export function outline(cells: CellSet): Array<Array<[number, number]>> {
  if (cells.length === 0) return [];
  const xs = cells.map((c) => c[0]);
  const ys = cells.map((c) => c[1]);
  const x0 = minOf(xs);
  const y0 = minOf(ys);
  const w = maxOf(xs) - x0 + 1;
  const h = maxOf(ys) - y0 + 1;
  const set = new Set(cells.map(([x, y]) => `${x},${y}`));
  const rings = traceRings(w, h, (ux, uy) => set.has(`${x0 + ux},${y0 + uy}`), x0, y0);
  return rings.map((r) => {
    const pts = r.map((p) => [p[0], p[1]] as [number, number]);
    const out: Array<[number, number]> = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length] as [number, number];
      const b = pts[i] as [number, number];
      const c = pts[(i + 1) % pts.length] as [number, number];
      const collinear = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) === 0;
      if (!collinear) out.push(b);
    }
    return out;
  });
}

/** Segments of every ring as lengths, in order. */
function segments(cells: CellSet): number[][] {
  return outline(cells).map((r) =>
    r.map((p, i) => {
      const q = r[(i + 1) % r.length] as [number, number];
      return Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]);
    }),
  );
}

/** Longest straight piece of the outline, in cells. */
export function longestStraight(cells: CellSet): number {
  return Math.max(0, maxOf(segments(cells).flat()));
}

/** Square corners: outline vertices whose two segments are both at least `arm` cells long. */
export function squareCorners(cells: CellSet, arm = 3): number {
  let n = 0;
  for (const segs of segments(cells))
    for (let i = 0; i < segs.length; i++)
      if ((segs[i] as number) >= arm && (segs[(i + 1) % segs.length] as number) >= arm) n++;
  return n;
}

/** Fraction of the bounding box the cells fill (1 = a rectangle). */
export function boxFill(cells: CellSet): number {
  if (cells.length === 0) return 0;
  const xs = cells.map((c) => c[0]);
  const ys = cells.map((c) => c[1]);
  return cells.length / ((maxOf(xs) - minOf(xs) + 1) * (maxOf(ys) - minOf(ys) + 1));
}

/**
 * Longest straight outline piece that does not lie on the board edge (`bounds` in cells), with its midpoint (lattice
 * coordinates). A shape running off the board is not judged by the board's own edge.
 */
export function longestInnerStraight(
  cells: CellSet,
  bounds: { x: number; y: number; w: number; h: number },
): { length: number; at: [number, number] } {
  let best = { length: 0, at: [0, 0] as [number, number] };
  const onEdge = (a: [number, number], b: [number, number]): boolean =>
    (a[0] === b[0] && (a[0] === bounds.x || a[0] === bounds.x + bounds.w)) ||
    (a[1] === b[1] && (a[1] === bounds.y || a[1] === bounds.y + bounds.h));
  for (const r of outline(cells))
    for (let i = 0; i < r.length; i++) {
      const p = r[i] as [number, number];
      const q = r[(i + 1) % r.length] as [number, number];
      if (onEdge(p, q)) continue;
      const len = Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]);
      if (len > best.length) best = { length: len, at: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] };
    }
  return best;
}

/** Connected components (4-neighbour) of a cell set. */
export function components(cells: CellSet): Array<Array<[number, number]>> {
  const left = new Map(cells.map(([x, y]) => [`${x},${y}`, [x, y] as [number, number]]));
  const out: Array<Array<[number, number]>> = [];
  for (const [k, start] of left) {
    if (!left.has(k)) continue;
    left.delete(k);
    const comp: Array<[number, number]> = [start];
    for (let i = 0; i < comp.length; i++) {
      const [x, y] = comp[i] as [number, number];
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ] as const) {
        const nk = `${nx},${ny}`;
        const c = left.get(nk);
        if (c) {
          left.delete(nk);
          comp.push(c);
        }
      }
    }
    out.push(comp);
  }
  return out;
}
