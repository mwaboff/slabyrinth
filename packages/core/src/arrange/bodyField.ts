/**
 * The shape of a round body (generator 9, switch `roundBodies`; contracts/plan.ts AssemblySweep) as a field: how far a
 * point lies outside it, negative inside. Between two points of its path a round section goes from one radius to the
 * next; a path's end is cut square to it; at a bend the outer wedge is the ball there; one point alone is a ball.
 * `stretch` divides distances from the path along x, y and z before they are compared with the radius.
 */
import { distance, placesAt, reached, type Line, type V3 } from "./curve";
import type { Grid } from "./bodyRaster";

/** A path with a radius at each of its points, changing evenly between them. */
export interface Swelling {
  readonly line: Line;
  readonly radius: readonly number[];
}

/** Two stretches of a path reach this far into each other (tiles): the plane they meet in lies inside the body. */
const SEAM = 0.05;
/** A stretch brings the field to 0.02 no further from its box than this: 0.02 and a seam, times the widest stretch, 5. */
const NEAR = 0.4;

/** One stretch of the path: `d` along it divided by `stretch`, `real` its direction as it lies. */
interface Leg {
  readonly a: V3;
  readonly d: V3;
  readonly long2: number;
  readonly real: V3;
  readonly long: number;
  readonly ra: number;
  readonly rb: number;
  /** An end of the path, cut square. */
  readonly first: boolean;
  readonly last: boolean;
  /** Its box, the balls at its bends included. */
  readonly lo: V3;
  readonly hi: V3;
}

const each = (f: (k: 0 | 1 | 2) => number): V3 => [f(0), f(1), f(2)];

export class BodyField {
  private readonly legs: Leg[];
  /** How far down and up the body goes. */
  readonly bottom: number;
  readonly top: number;

  constructor(
    { line, radius }: Swelling,
    private readonly stretch: V3,
  ) {
    const p = line.closed ? [...line.points, line.points[0] as V3] : line.points;
    const r = (i: number): number => radius[i % radius.length] ?? 0;
    const count = Math.max(1, p.length - 1);
    this.legs = Array.from({ length: count }, (_, i) => {
      const [a, b] = [p[i] as V3, p[i + 1] ?? (p[i] as V3)];
      const d = each((k) => (b[k] - a[k]) / stretch[k]);
      const long = distance(a, b);
      const most = Math.max(r(i), r(i + 1));
      return {
        a,
        d,
        long2: d[0] ** 2 + d[1] ** 2 + d[2] ** 2,
        real: each((k) => (long > 0 ? (b[k] - a[k]) / long : 0)),
        long,
        ra: r(i),
        rb: r(i + 1),
        first: !line.closed && i === 0,
        last: !line.closed && i === count - 1,
        lo: each((k) => Math.min(a[k], b[k]) - most * stretch[k]),
        hi: each((k) => Math.max(a[k], b[k]) + most * stretch[k]),
      };
    });
    // a section reaches up by its radius where the path is level, not at all where it is upright; a bend's ball fully
    const reach = (way: 1 | -1): number => {
      let most = -Infinity;
      this.legs.forEach((g, i) => {
        const up = g.long2 > 0 ? g.d[1] / Math.sqrt(g.long2) : 0;
        const across = Math.sqrt(Math.max(0, 1 - up * up)) * stretch[1];
        const end = g.a[1] + g.d[1] * stretch[1];
        most = Math.max(most, way * g.a[1] + g.ra * across, way * end + g.rb * across);
        const next = this.legs[i + 1] ?? (line.closed ? this.legs[0] : undefined);
        if (next && way * g.d[1] > 0 && way * next.d[1] < 0)
          most = Math.max(most, way * end + g.rb * stretch[1]);
      });
      return way * most;
    };
    this.bottom = reach(-1);
    this.top = reach(1);
  }

  /** The field at a point; no less than it is there where that is over 0.02 (Infinity: nothing of the body is near). */
  at(x: number, y: number, z: number): number {
    let best = Infinity;
    for (let i = 0; i < this.legs.length; i++) {
      const { lo, hi } = this.legs[i] as Leg;
      const past = Math.max(lo[0] - x, x - hi[0], lo[1] - y, y - hi[1], lo[2] - z, z - hi[2]);
      if (past < NEAR) best = Math.min(best, this.leg(i, x, y, z, best));
    }
    return best;
  }

  /** The field of one leg at a point; where it is no lower than `best`, any number that is not either. */
  private leg(i: number, x: number, y: number, z: number, best: number): number {
    const g = this.legs[i] as Leg;
    const s = this.stretch;
    const [px, py, pz] = [(x - g.a[0]) / s[0], (y - g.a[1]) / s[1], (z - g.a[2]) / s[2]];
    if (g.long2 === 0) return Math.hypot(px, py, pz) - g.ra;
    const t = (px * g.d[0] + py * g.d[1] + pz * g.d[2]) / g.long2;
    // (the path's own ends are cut square to it as it lies; at a bend the next stretch takes over)
    const long = Math.sqrt(g.long2);
    const along =
      g.first || g.last ? (x - g.a[0]) * g.real[0] + (y - g.a[1]) * g.real[1] + (z - g.a[2]) * g.real[2] : 0;
    const past = Math.max(
      g.first ? -along : -t * long - SEAM,
      g.last ? along - g.long : (t - 1) * long - SEAM,
    );
    let bend = Infinity;
    if (t > 1 && !g.last) {
      const o = (this.legs[i + 1] ?? this.legs[0]) as Leg;
      const [qx, qy, qz] = [(x - o.a[0]) / s[0], (y - o.a[1]) / s[1], (z - o.a[2]) / s[2]];
      if (qx * o.d[0] + qy * o.d[1] + qz * o.d[2] < 0) bend = Math.hypot(qx, qy, qz) - g.rb;
    }
    if (past >= best) return bend;
    const radius = g.ra + (g.rb - g.ra) * Math.max(0, Math.min(1, t));
    const round = Math.hypot(px - g.d[0] * t, py - g.d[1] * t, pz - g.d[2] * t) - radius;
    return Math.min(bend, Math.max(round, past));
  }

  /**
   * Where along x, at a height and a z, a leg can bring the field under `most`: between its ends, less than that past
   * each, or in the wedge of the bend after it. (On a smooth path a leg is far shorter than it is thick, and its box
   * holds many others.)
   */
  private along(i: number, y: number, z: number, most: number): readonly [number, number] {
    const g = this.legs[i] as Leg;
    if (g.long2 === 0) return [-Infinity, Infinity];
    /** Where a point is further than `least` along `n` from `o` (`way` -1: less far). */
    const past = (o: V3, n: V3, least: number, way: 1 | -1): readonly [number, number] => {
      const more = least - n[1] * (y - o[1]) - n[2] * (z - o[2]);
      if (n[0] === 0) return way * more < 0 ? [-Infinity, Infinity] : [Infinity, -Infinity];
      return way * n[0] > 0 ? [o[0] + more / n[0], Infinity] : [-Infinity, o[0] + more / n[0]];
    };
    const slope = (of: Leg): V3 => each((k) => of.d[k] / this.stretch[k]);
    const over = (most + SEAM) * Math.sqrt(g.long2);
    const o = (this.legs[i + 1] ?? this.legs[0]) as Leg;
    const from = g.first ? past(g.a, g.real, -most, 1) : past(g.a, slope(g), -over, 1);
    const to = g.last ? past(g.a, g.real, g.long + most, -1) : past(g.a, slope(g), g.long2 + over, -1);
    const bend = g.last ? to : past(o.a, slope(o), 0, -1);
    return [Math.max(from[0], Math.min(to[0], bend[0])), Math.min(from[1], Math.max(to[1], bend[1]))];
  }

  /** The box in plan of what the body has between two heights: [x0, z0, x1, z1]; null where it has nothing. */
  plan(y0: number, y1: number): [number, number, number, number] | null {
    const near = this.legs.filter((l) => l.lo[1] <= y1 && l.hi[1] >= y0);
    if (near.length === 0) return null;
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const { lo, hi } of near) {
      box[0] = Math.min(box[0], lo[0]);
      box[1] = Math.min(box[1], lo[2]);
      box[2] = Math.max(box[2], hi[0]);
      box[3] = Math.max(box[3], hi[2]);
    }
    return box;
  }

  /** The field over a level slice, up to `most`; with 0, only where it is below that is told, not by how much. */
  slice(y: number, g: Grid, most: 0 | 1 = 1): Float32Array<ArrayBuffer> {
    const out = new Float32Array(g.nx * g.nz).fill(most);
    this.legs.forEach((l, k) => {
      if (y < l.lo[1] || y > l.hi[1]) return;
      const from = (v: number, o: number): number => Math.max(0, Math.floor((v - o) / g.q) - 2);
      const to = (v: number, o: number, n: number): number => Math.min(n - 1, Math.ceil((v - o) / g.q) + 2);
      for (let j = from(l.lo[2], g.z0); j <= to(l.hi[2], g.z0, g.nz); j++) {
        const z = g.z0 + j * g.q;
        const [x0, x1] = this.along(k, y, z, most);
        const last = to(Math.min(x1, l.hi[0]), g.x0, g.nx);
        for (let i = from(Math.max(x0, l.lo[0]), g.x0); i <= last; i++) {
          const c = j * g.nx + i;
          const best = out[c] as number;
          if (most === 0 && best < 0) continue;
          out[c] = Math.min(best, this.leg(k, g.x0 + i * g.q, y, z, best));
        }
      }
    });
    return out;
  }
}

/** The radius this far along a path. */
export function radiusAt({ line, radius }: Swelling, along: number): number {
  const { ends } = reached(line);
  let k = 0;
  while (k < ends.length - 2 && (ends[k + 1] as number) < along) k++;
  const [s0, s1] = [ends[k] as number, ends[k + 1] ?? 0];
  const [r0, r1] = [radius[k] as number, radius[(k + 1) % radius.length] as number];
  return r0 + (r1 - r0) * Math.max(0, Math.min(1, s1 > s0 ? (along - s0) / (s1 - s0) : 0));
}

/** The part of a path between two lengths along it, open at both (all of it: as it is). */
export function between(s: Swelling, from: number, to: number): Swelling {
  const { ends } = reached(s.line);
  const total = ends.at(-1) as number;
  if (from <= 1e-6 && to >= total - 1e-6) return s;
  const at = [from, ...ends.filter((e) => e > from + 1e-6 && e < to - 1e-6), to];
  return { line: { points: placesAt(s.line, at), closed: false }, radius: at.map((e) => radiusAt(s, e)) };
}

/** A path gone on straight past an end by `by`, as thick as it ends there: what an end without a skin is shaped from. */
export function goneOn(s: Swelling, start: boolean, end: boolean, by: number): Swelling {
  const p = [...s.line.points];
  const r = [...s.radius];
  const past = (a: V3, b: V3): V3 => {
    const l = distance(a, b) || 1;
    return each((k) => a[k] + ((a[k] - b[k]) / l) * by);
  };
  if (end) {
    p.push(past(p.at(-1) as V3, p.at(-2) as V3));
    r.push(r.at(-1) as number);
  }
  if (start) {
    p.unshift(past(p[0] as V3, p[1] as V3));
    r.unshift(r[0] as number);
  }
  return { line: { points: p, closed: s.line.closed }, radius: r };
}

/**
 * A path with its radius at every point. One number: the same all along. As many as the points the author wrote
 * (`written`; none for an arc): one at each. Any other count: spread evenly by length from start to end. A closed path
 * comes back to the first.
 */
export function swelling(line: Line, radius: number | readonly number[], written: number | null): Swelling {
  const list = typeof radius === "number" ? [radius] : radius;
  const { ends } = reached(line);
  const total = ends.at(-1) as number;
  if (list.length === 1 || total === 0) return { line, radius: line.points.map(() => list[0] ?? 0) };
  const gaps = line.closed ? list.length : list.length - 1;
  // (a smooth curve has the same number of stretches between each two written points)
  const known = [...list, ...(line.closed ? [list[0] as number] : [])].map((r, i) => ({
    at:
      list.length === written
        ? (ends[Math.round((i * (ends.length - 1)) / gaps)] as number)
        : (total * i) / gaps,
    r,
  }));
  const at = [...ends, ...known.map((k) => k.at)]
    .sort((a, b) => a - b)
    .filter((s, i, all) => i === 0 || s - (all[i - 1] as number) > 1e-6);
  let k = 0;
  const radii = at.map((s) => {
    while (k < known.length - 2 && (known[k + 1] as { at: number }).at < s) k++;
    const [a, b] = known.slice(k, k + 2) as [{ at: number; r: number }, { at: number; r: number }];
    return a.r + (b.r - a.r) * Math.max(0, Math.min(1, b.at > a.at ? (s - a.at) / (b.at - a.at) : 0));
  });
  const points = placesAt(line, at);
  if (line.closed) {
    points.pop();
    radii.pop();
  }
  return { line: { points, closed: line.closed }, radius: radii };
}
