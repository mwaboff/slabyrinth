/**
 * A level slice of a round body (arrange/bodyField.ts) as a raster: how deep each cell lies in it, its outlines, those
 * outlines as straight facets, and the cells a placed piece stands on.
 */
import { evenly, type V3 } from "./curve";
import { poseOf } from "./jointsShape";
import type { Placed, XZ } from "./piece";
import { seen, solidOf } from "./walkSpace";

/** `nx` by `nz` cells `q` apart from (x0, z0). */
export interface Grid {
  readonly x0: number;
  readonly z0: number;
  readonly q: number;
  readonly nx: number;
  readonly nz: number;
}

export const xOf = (g: Grid, c: number): number => g.x0 + (c % g.nx) * g.q;
export const zOf = (g: Grid, c: number): number => g.z0 + Math.floor(c / g.nx) * g.q;

/** Cells `q` apart over a box in plan, `pad` past it all round. */
export function gridOver([x0, z0, x1, z1]: readonly number[], q: number, pad: number): Grid {
  const cells = (a = 0, b = 0): number => Math.ceil((b - a + 2 * pad) / q) + 1;
  return { x0: (x0 ?? 0) - pad, z0: (z0 ?? 0) - pad, q, nx: cells(x0, x1), nz: cells(z0, z1) };
}

/** The steps to a cell's neighbours before it in reading order, a knight's move included: 3 % off the true distance at most. */
const STEPS = [
  [-1, 0],
  [0, -1],
  [-1, -1],
  [1, -1],
  [-2, -1],
  [2, -1],
  [-1, -2],
  [1, -2],
] as const;

/** How far each cell that is inside lies from the nearest that is not (0 for those); two passes over the raster. */
export function depthIn(inside: (c: number) => boolean, g: Grid): Float32Array {
  const d = new Float32Array(g.nx * g.nz);
  for (let c = 0; c < d.length; c++) d[c] = inside(c) ? 1e9 : 0;
  const steps = STEPS.map(([i, j]) => ({ i, j, long: Math.hypot(i, j) * g.q }));
  for (const way of [1, -1])
    for (let k = 0; k < d.length; k++) {
      const c = way === 1 ? k : d.length - 1 - k;
      if (d[c] === 0) continue;
      const [x, z] = [c % g.nx, Math.floor(c / g.nx)];
      for (const s of steps) {
        const [i, j] = [x + way * s.i, z + way * s.j];
        const beside = i < 0 || i >= g.nx || j < 0 || j >= g.nz ? 0 : (d[j * g.nx + i] as number);
        if (beside + s.long < (d[c] as number)) d[c] = beside + s.long;
      }
    }
  return d;
}

/** The closed outlines of where a raster is below zero, that on their left: outer ones anticlockwise, holes clockwise. */
export function outlines(v: Float32Array, g: Grid): XZ[][] {
  // each crossing of a side between two cells, by the side, and the one the outline goes on to
  const next = new Map<number, { to: number; at: XZ }>();
  for (let j = 0; j + 1 < g.nz; j++)
    for (let i = 0; i + 1 < g.nx; i++) {
      const c = j * g.nx + i;
      const corners = [c, c + 1, c + 1 + g.nx, c + g.nx];
      const sides = [2 * c, 2 * (c + 1) + 1, 2 * (c + g.nx), 2 * c + 1];
      const crossed = [0, 1, 2, 3].filter(
        (k) => (v[corners[k] as number] as number) < 0 !== (v[corners[(k + 1) % 4] as number] as number) < 0,
      );
      crossed.forEach((k, n) => {
        const [a, b] = [corners[k] as number, corners[(k + 1) % 4] as number];
        const [va, vb] = [v[a] as number, v[b] as number];
        if (va >= 0) return;
        const t = va / (va - vb);
        next.set(sides[k] as number, {
          to: sides[crossed[(n + crossed.length - 1) % crossed.length] as number] as number,
          at: [xOf(g, a) + (xOf(g, b) - xOf(g, a)) * t, zOf(g, a) + (zOf(g, b) - zOf(g, a)) * t],
        });
      });
    }
  const loops: XZ[][] = [];
  for (const start of next.keys()) {
    const loop: XZ[] = [];
    for (let s = next.get(start), k = start; s; k = s.to, s = next.get(k)) {
      next.delete(k);
      loop.push(s.at);
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

/** An outline turning more than this (degrees) within `BEND` of a place either way has a corner there. */
const CORNER = 48;
const BEND = 0.28;
/** An outline is straight between two corners when it leaves the line between them by no more than this. */
const STRAIGHT = 0.05;

/** An outline as straight stretches (their starts): whole between corners where straight, else about `long` each. */
export function facets(loop: readonly XZ[], long: number): XZ[] {
  const { at, length } = evenly({ points: loop.map(([x, z]): V3 => [x, 0, z]), closed: true }, (l) =>
    Math.max(12, Math.round(l / 0.08)),
  );
  at.pop();
  const n = at.length;
  const p = (i: number): XZ => {
    const q = at[((i % n) + n) % n] as V3;
    return [q[0], q[2]];
  };
  const near = Math.max(1, Math.round(Math.min(BEND, length / 10) / (length / n)));
  const turns = at.map((_, i) => {
    const [a, b, c] = [p(i - near), p(i), p(i + near)];
    const turn = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
    return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
  });
  const corners = turns.flatMap((t, i) => {
    if (t < (CORNER * Math.PI) / 180) return [];
    for (let k = -near; k <= near; k++) {
      const o = turns[(i + k + n) % n] as number;
      if (o > t || (o === t && k < 0)) return [];
    }
    return [i];
  });
  const cuts = corners.length > 0 ? corners : [0];
  return cuts.flatMap((from, k) => {
    const to = cuts[k + 1] ?? (cuts[0] as number) + n;
    const [a, b] = [p(from), p(to)];
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let off = run < 1e-6 ? Infinity : 0;
    for (let i = from; i < to && off <= STRAIGHT; i++) {
      const q = p(i);
      off = Math.max(off, Math.abs((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / run);
    }
    const parts =
      off <= STRAIGHT
        ? 1
        : Math.max(corners.length > 0 ? 2 : 4, Math.ceil(((to - from) * length) / n / long));
    return Array.from({ length: parts }, (_, i) => p(Math.round(from + ((to - from) * i) / parts)));
  });
}

/** The cells a placed piece's drawn box stands on, `grow` past its sides (less than 0: short of them). */
export function cellsUnder(p: Placed, g: Grid, grow = 0): number[] {
  const b = solidOf({ pose: poseOf(p), name: "" });
  const far = Math.hypot(Math.max(-b.min[0], b.max[0]), Math.max(-b.min[1], b.max[1])) + Math.max(0, grow);
  const shrunk =
    grow < 0
      ? {
          ...b,
          min: [b.min[0] - grow, b.min[1] - grow] as const,
          max: [b.max[0] + grow, b.max[1] + grow] as const,
        }
      : b;
  const from = (v: number, o: number): number => Math.max(0, Math.floor((v - far - o) / g.q));
  const to = (v: number, o: number, n: number): number => Math.min(n - 1, Math.ceil((v + far - o) / g.q));
  const out: number[] = [];
  for (let j = from(p.z, g.z0); j <= to(p.z, g.z0, g.nz); j++)
    for (let i = from(p.x, g.x0); i <= to(p.x, g.x0, g.nx); i++)
      if (seen(shrunk, g.x0 + i * g.q, g.z0 + j * g.q).away <= Math.max(0, grow)) out.push(j * g.nx + i);
  return out;
}
