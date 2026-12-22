/**
 * Lines through an assembly's frame (x east, y up, z north, tiles): the points an author writes, an arc
 * (contracts/plan.ts AssemblyArc) and one smooth curve through points, each as the straight stretches a part is laid
 * along (arrange/assemblyChain.ts). path.ts holds the level paths of the arrangement operators.
 */
import type { AssemblyArc } from "../contracts/plan";

export type V3 = readonly [x: number, y: number, z: number];

export interface Line {
  readonly points: readonly V3[];
  /** The last point joins the first. */
  readonly closed: boolean;
}

/** An arc's stretches turn by at most this (degrees): half a piece's own turn, so a facet never shows more than one. */
const FACET = 7.5;
/** Stretches a smooth curve takes between two of its points. */
const SMOOTH_STEPS = 8;

const mix = (a: V3, b: V3, t: number): V3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const distance = (a: V3, b: V3): number => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

/** `p` turned `deg` about the line through `c` along `axis`, the way an arc counts: 0 east or north, 90 up or north. */
export function turnAbout(c: V3, axis: AssemblyArc["axis"], deg: number, p: V3): V3 {
  const [u, v] = axis === "y" ? ([0, 2] as const) : axis === "z" ? ([0, 1] as const) : ([2, 1] as const);
  const a = (deg * Math.PI) / 180;
  const [du, dv] = [p[u] - c[u], p[v] - c[v]];
  const out: [number, number, number] = [p[0], p[1], p[2]];
  out[u] = c[u] + du * Math.cos(a) - dv * Math.sin(a);
  out[v] = c[v] + du * Math.sin(a) + dv * Math.cos(a);
  return out;
}

/** An arc as a line; a full circle closes on itself. */
export function arcLine(a: AssemblyArc): Line {
  const from = a.from ?? 0;
  const span = (a.to ?? 360) - from;
  const closed = span >= 360 - 1e-6;
  const n = Math.max(2, Math.ceil(span / FACET - 1e-9));
  const [x, y, z] = a.centre;
  const start: V3 = a.axis === "x" ? [x, y, z + a.radius] : [x + a.radius, y, z];
  return {
    points: Array.from({ length: closed ? n : n + 1 }, (_, i) =>
      turnAbout(a.centre, a.axis, from + (span * i) / n, start),
    ),
    closed,
  };
}

/** One smooth curve through a line's points (Catmull-Rom); fewer than three points stay as they are. */
export function smoothLine(line: Line): Line {
  const p = line.points;
  const n = p.length;
  if (n < 3) return line;
  const at = (i: number): V3 => p[line.closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))] as V3;
  const points: V3[] = [];
  for (let i = 0; i < (line.closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < SMOOTH_STEPS; k++) {
      const t = k / SMOOTH_STEPS;
      const on = (j: 0 | 1 | 2): number =>
        b[j] +
        0.5 *
          t *
          (c[j] - a[j] + t * (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j] + t * (3 * (b[j] - c[j]) + d[j] - a[j])));
      points.push([on(0), on(1), on(2)]);
    }
  }
  if (!line.closed) points.push(at(n - 1));
  return { points, closed: line.closed };
}

/** A line's points (a closed one: its start again at the end) and how far along it each is. */
export function reached(line: Line): { points: readonly V3[]; ends: number[] } {
  const points = line.closed ? [...line.points, line.points[0] as V3] : line.points;
  const ends = [0];
  for (let i = 1; i < points.length; i++)
    ends.push((ends[i - 1] as number) + distance(points[i - 1] as V3, points[i] as V3));
  return { points, ends };
}

/** The points of a line this far along it (rising lengths). */
export function placesAt(line: Line, along: readonly number[]): V3[] {
  const { points, ends } = reached(line);
  let k = 1;
  return along.map((s) => {
    while (k < points.length - 1 && (ends[k] as number) < s) k++;
    const from = ends[k - 1] as number;
    const long = (ends[k] ?? from) - from;
    const a = points[k - 1] as V3;
    return mix(a, points[k] ?? a, long > 0 ? Math.min(1, (s - from) / long) : 0);
  });
}

/** `count` + 1 points evenly along a line, its ends (a closed one: its start again) included; and its length. */
export function evenly(line: Line, count: (length: number) => number): { at: V3[]; length: number } {
  const length = reached(line).ends.at(-1) as number;
  const n = count(length);
  return {
    at: placesAt(
      line,
      Array.from({ length: n + 1 }, (_, i) => (length * i) / n),
    ),
    length,
  };
}

/** An open line drawn out past its ends, each along its own stretch. */
export function drawnOut(line: Line, start: number, end: number): Line {
  if (line.closed) return line;
  const p = [...line.points];
  const past = (a: V3, b: V3, by: number): V3 => mix(b, a, 1 + by / Math.max(1e-9, distance(a, b)));
  const n = p.length;
  const first = past(p[0] as V3, p[1] as V3, start);
  p[n - 1] = past(p[n - 1] as V3, p[n - 2] as V3, end);
  p[0] = first;
  return { points: p, closed: false };
}
