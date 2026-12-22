/**
 * A level slice of a round body (arrange/bodyField.ts) as a raster: how deep each cell lies in it, its outlines, those
 * outlines as straight facets, and the cells a placed piece stands on.
 */
import { outwardOf } from "./assemblyShell";
import { evenly, type V3 } from "./curve";
import { poseOf } from "./jointsShape";
import { headingOf } from "./path";
import type { Placed, XZ } from "./piece";
import { solidOf } from "./walkSpace";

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

/**
 * How far each cell that is inside lies from the nearest that is not (0 for those); two passes over the raster. It is
 * padded: nothing inside lies within two cells of its edge.
 */
export function depthIn(inside: (c: number) => boolean, g: Grid): Float32Array {
  const d = new Float32Array(g.nx * g.nz);
  for (let c = 0; c < d.length; c++) d[c] = inside(c) ? 1e9 : 0;
  const by = STEPS.map(([i, j]) => i + j * g.nx);
  const long = STEPS.map(([i, j]) => Math.hypot(i, j) * g.q);
  for (const way of [1, -1])
    for (let k = 0; k < d.length; k++) {
      const c = way === 1 ? k : d.length - 1 - k;
      let least = d[c] as number;
      if (least === 0) continue;
      for (let s = 0; s < by.length; s++) {
        const beside = (d[c + way * (by[s] as number)] as number) + (long[s] as number);
        if (beside < least) least = Math.fround(beside);
      }
      d[c] = least;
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
      const within = (v[c] as number) < 0;
      if (
        within === (v[c + 1] as number) < 0 &&
        within === (v[c + g.nx] as number) < 0 &&
        within === (v[c + 1 + g.nx] as number) < 0
      )
        continue;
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
/** A piece that reaches no further than this into a cut only touches it (tiles). */
const TOUCH = 0.02;
/** A prop turns in steps of this (degrees). */
const TURN = 15;

/**
 * An outline as straight stretches (their starts): whole between corners where straight, else about `long` each. A
 * side of a cut is a corner too: the last place where a piece `deep` across the outline stays out of it.
 */
export function facets(
  loop: readonly XZ[],
  long: number,
  deep: number,
  cut: (x: number, z: number) => boolean = () => false,
): XZ[] {
  const { at, length } = evenly({ points: loop.map(([x, z]): V3 => [x, 0, z]), closed: true }, (l) =>
    Math.max(12, Math.round(l / 0.08)),
  );
  at.pop();
  const n = at.length;
  /** The point `i` steps round it, between two of them too. */
  const p = (i: number): XZ => {
    const k = Math.floor(i);
    const [a, b] = [at[((k % n) + n) % n] as V3, at[(((k + 1) % n) + n) % n] as V3];
    return [a[0] + (b[0] - a[0]) * (i - k), a[2] + (b[2] - a[2]) * (i - k)];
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
  const gone = at.map((_, i) => {
    const [a, b, c] = [p(i - near), p(i), p(i + near)];
    const [nx, nz] = outwardOf(a, c);
    return cut(...b) || cut(b[0] - nx * deep, b[1] - nz * deep);
  });
  gone.forEach((here, i) => {
    const side = here ? (i + 1) % n : i;
    if (here !== gone[(i + 1) % n] && !corners.includes(side)) corners.push(side);
  });
  corners.sort((a, b) => a - b);
  /** A stretch of the outline in equal parts: their starts, and their cost: their number, dearer the more awry they lie. */
  const inParts = (from: number, span: number, parts: number): { at: XZ[]; cost: number } => {
    const at = Array.from({ length: parts + 1 }, (_, i) => p(from + (span * i) / parts));
    const awry = at.slice(1).reduce((sum, b, i) => {
      const a = at[i] as XZ;
      const h = headingOf(b[0] - a[0], b[1] - a[1]) / TURN;
      return sum + Math.abs(h - Math.round(h));
    }, 0);
    return { at: at.slice(0, -1), cost: parts + awry };
  };
  const cuts = corners.length > 0 ? corners : [0];
  return cuts.flatMap((from, k) => {
    const span = (cuts[k + 1] ?? (cuts[0] as number) + n) - from;
    const [a, b] = [p(from), p(from + span)];
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let off = run < 1e-6 ? Infinity : 0;
    for (let i = from; i < from + span && off <= STRAIGHT; i++) {
      const q = p(i);
      off = Math.max(off, Math.abs((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / run);
    }
    if (off <= STRAIGHT) return [a];
    // (pieces turn in steps: of a few more parts, and of all the places a round outline may start at, the straightest)
    const fewest = Math.max(corners.length > 0 ? 2 : 4, Math.ceil((span * length) / n / long));
    const tries = [0, 1, 2, 3].flatMap((more) => {
      const parts = fewest + more;
      const starts = corners.length > 0 ? 1 : 12;
      return Array.from({ length: starts }, (_, i) =>
        inParts(from + (span * i) / parts / starts, span, parts),
      );
    });
    return tries.reduce((best, t) => (t.cost < best.cost - 1e-6 ? t : best)).at;
  });
}

/** A box cut out of a body: its lowest and highest corner. */
export interface Cut {
  readonly lo: V3;
  readonly hi: V3;
}

/** Whether a point lies in a cut that reaches between two heights, or next to it in plan (none does: undefined). */
export function cutBetween(
  cuts: readonly Cut[],
  { q }: Grid,
  y0: number,
  y1: number,
): ((x: number, z: number) => boolean) | undefined {
  // (a hair short: a piece may touch a cut)
  const here = cuts.filter((b) => b.lo[1] < y1 - TOUCH && b.hi[1] > y0 + TOUCH);
  if (here.length === 0) return undefined;
  // (a cell round it too: a piece is read by its cells)
  return (x, z) => here.some((b) => Math.max(b.lo[0] - x, x - b.hi[0], b.lo[2] - z, z - b.hi[2]) <= q);
}

/** The cells a placed piece's drawn box stands on, `grow` past its sides (less than 0: short of them). */
export function cellsUnder(p: Placed, g: Grid, grow = 0): number[] {
  const out: number[] = [];
  someUnder(p, g, grow, (c) => {
    out.push(c);
    return false;
  });
  return out;
}

/** Whether `is` holds for one of those cells: they are gone through until it does. */
export function someUnder(p: Placed, g: Grid, grow: number, is: (c: number) => boolean): boolean {
  const { x, z, c, s, min, max } = solidOf({ pose: poseOf(p), name: "" });
  const far = Math.hypot(Math.max(-min[0], max[0]), Math.max(-min[1], max[1])) + Math.max(0, grow);
  /** Its two pairs of sides: a point (dx, dz) off its middle lies between a pair where dx * a + dz * b is lo..hi. */
  const pairs = [
    { a: c, b: -s, lo: min[0] - grow, hi: max[0] + grow },
    { a: s, b: c, lo: min[1] - grow, hi: max[1] + grow },
  ];
  const last = Math.min(g.nz - 1, Math.floor((z + far - g.z0) / g.q));
  for (let j = Math.max(0, Math.ceil((z - far - g.z0) / g.q)); j <= last; j++) {
    const dz = g.z0 + j * g.q - z;
    // (the stretch of this row between both pairs)
    let [from, to] = [-far, far];
    for (const { a, b, lo, hi } of pairs) {
      const [p, q] = [lo - dz * b, hi - dz * b];
      if (Math.abs(a) > 1e-9) {
        from = Math.max(from, Math.min(p / a, q / a));
        to = Math.min(to, Math.max(p / a, q / a));
      } else if (p > 0 || q < 0) to = -Infinity;
    }
    const end = Math.min(g.nx - 1, Math.floor((x + to - g.x0) / g.q + 1e-6));
    for (let i = Math.max(0, Math.ceil((x + from - g.x0) / g.q - 1e-6)); i <= end; i++)
      if (is(j * g.nx + i)) return true;
  }
  return false;
}
