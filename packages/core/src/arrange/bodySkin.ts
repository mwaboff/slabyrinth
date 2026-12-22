/**
 * The skin of a round body in one piece (arrange/assemblyBody.ts), course on course: pieces cannot tilt, so a leaning
 * face is a stack of level outlines. Each course is the slice of the body at its middle, less what is deeper than the
 * piece and covered by the slices below and above:
 *
 *   the outline   laid by arrange/assemblyShell.ts, whole along straight sides, else in facets about a piece long; then,
 *                 in a body that stands, ring inside ring while the skin is wider there than one piece;
 *   the rest      a top, a bottom, a step deeper than the piece, a slice too narrow for two sides: rows of the piece,
 *                 turned the way that takes fewest, each run flush with both its ends;
 *   kept open     past an end without a skin (shaped as if the body went on) no piece reaches: one that would slides out
 *                 of it along itself by at most half its length, or is left out and the rows close what it leaves.
 */
import { rotateXZ } from "../util/turn";
import { maxOf, pushAll } from "../util/lists";
import { drawnSpan, type SnapshotPieces } from "./assemblyFrame";
import {
  courseOverlap,
  courseStep,
  layOutline,
  type FaceSide,
  type Measured,
  type Stretch,
} from "./assemblyShell";
import type { BodyField } from "./bodyField";
import { cellsUnder, depthIn, facets, gridOver, outlines, xOf, zOf, type Grid } from "./bodyRaster";
import { planeOffset, PROUD } from "./fused";
import { headingOf } from "./path";
import { lengthwise, snapYaw, type Placed, type XZ } from "./piece";

const OUT: FaceSide = { line: "outer", front: "out" };
/** An uncovered strip this narrow to its middle is no gap within `RIM` of the body's edge: a flat piece on a curve. */
const SLIVER = 0.065;
const RIM = 0.2;
/** A ring inside another goes at least this many pieces round; a smaller middle is laid in rows. */
const ROUND = 4;
/** A slice is laid as an outline where it is at least this many pieces deep to its middle; narrower, as rows. */
const NARROW = 0.65;
/** A piece may stand this far out of the body's round side (a flat piece on a curve). */
const PAST = 0.05;
/** Multiples of this, less their whole parts, are spread evenly however many are taken. */
const GOLDEN = (Math.sqrt(5) - 1) / 2;

export interface SkinShape {
  /** The body, or the part of it this skin covers. */
  readonly body: BodyField;
  /** The whole body, gone on past every end this skin leaves open: what it is shaped from. */
  readonly whole: BodyField;
  /** It stands: ledges and tops are rings, not rows. */
  readonly stands: boolean;
  /** The ways its rows may run (degrees, 0..165). */
  readonly headings: readonly number[];
}

export interface Skin {
  readonly pieces: Placed[];
  readonly courses: number;
  /** How many pieces it takes: about, where they are over the most allowed (and none are given). */
  readonly takes: number;
}

/** The skin of a body, in at most `most` pieces. */
export function skinOf(
  { body, whole, stands, headings }: SkinShape,
  m: Measured,
  most: number,
  snaps: SnapshotPieces,
  shell: string,
): Skin {
  const tall = body.top - body.bottom;
  const courses = Math.max(1, Math.ceil((tall - m.height) / courseStep(m) - 1e-6) + 1);
  const pitch = courses > 1 ? (tall - m.height) / (courses - 1) : m.height;
  const lap = Math.max(0.1, courseOverlap(m.depth));
  const cell = Math.min(0.06, Math.max(0.03, Math.min(m.depth, m.length) / 8));
  // (what a course covers of the tops and bottoms: to the middles of the next, and at least its own top and bottom)
  const reach = Math.max(pitch, m.height / 2);
  const by: Placed[][] = [];
  let [count, done] = [0, 0];
  const taken = (): number => Math.round((count * courses) / Math.max(1, done));
  // (from places all over the body, so that a few tell how many pieces all will take)
  const order = Array.from({ length: courses }, (_, k) => k);
  order.sort((a, b) => ((a * GOLDEN) % 1) - ((b * GOLDEN) % 1));
  for (const k of order) {
    if (count > most || (done >= 4 && taken() > 1.5 * most)) return { pieces: [], courses, takes: taken() };
    done++;
    const y = body.bottom + (courses > 1 ? k * pitch : (tall - m.height) / 2);
    const middle = y + m.height / 2;
    const plan = whole.plan(middle - reach, middle + reach);
    if (plan === null) continue;
    const g = gridOver(plan, cell, 0.3);
    const shape = whole.slice(middle, g);
    const real = body === whole ? shape : body.slice(middle, g);
    const depth = depthIn((c) => (shape[c] as number) < 0, g);
    const [under, over] = [-reach, reach].map((d) => {
      const v = whole.slice(middle + d, g);
      return depthIn((c) => (v[c] as number) < 0, g);
    }) as [Float32Array, Float32Array];
    const need = (c: number): boolean =>
      (real[c] as number) < 0 &&
      ((depth[c] as number) <= m.depth - lap / 2 ||
        (under[c] as number) <= lap ||
        (over[c] as number) <= lap);
    /** Where the body stops and its shape goes on: past an end without a skin. */
    const shut = (c: number): boolean =>
      (shape[c] as number) < PAST && (real[c] as number) > Math.max(0, shape[c] as number) + 0.02;
    const covered = new Uint8Array(g.nx * g.nz);
    const open = (c: number): boolean => covered[c] === 0 && need(c);
    const laid: Placed[] = [];
    const put = (pieces: readonly Placed[]): void => {
      for (const p of body === whole ? pieces : pieces.flatMap((p) => keptOut(p, shut, g, m))) {
        laid.push(p);
        for (const c of cellsUnder(p, g, 0.01)) covered[c] = 1;
      }
    };
    /** The cells still to cover: a sliver along the body's own rim is none. */
    const gaps = (): number[] => {
      const thick = depthIn(open, g);
      return [...covered.keys()].filter(
        (c) => open(c) && ((thick[c] as number) > SLIVER || (depth[c] as number) > RIM),
      );
    };
    const deepest = maxOf([...depth]);
    for (let ring = 0; deepest >= NARROW * m.depth && ring < (stands ? 40 : 1); ring++) {
      const inset = ring * (m.depth - 0.8 * lap);
      if (ring > 0 && (inset >= deepest || gaps().length === 0)) break;
      const loops = outlines(ring === 0 ? shape : depth.map((d) => inset - d), g);
      for (const loop of loops) {
        if (ring > 0 && roundOf(loop) < ROUND * m.length) continue;
        const at = facets(loop, Math.max(0.2, m.length - 2 * (m.overlap + m.endShort)));
        const sides = at.map((a, i): Stretch => ({ a, b: at[(i + 1) % at.length] as XZ, m }));
        const wanted = layOutline(sides, y, OUT, snaps, k + ring, true).filter((p) =>
          cellsUnder(p, g).some(ring === 0 ? need : open),
        );
        put(ring === 0 ? wanted : wanted.map((p) => ({ ...p, y: p.y - planeOffset(ring, 0) })));
      }
    }
    // the rest in rows, the way that takes fewest pieces
    const free = (c: number): boolean => (shape[c] as number) < PAST && !shut(c);
    const rest = gaps();
    put(
      headings.reduce<Placed[] | null>(
        (best, h) => rows(rest, free, g, m, h, y, snaps, best?.length) ?? best,
        null,
      ) ?? [],
    );
    count += laid.length;
    by[k] = laid.map((p) => ({ ...p, shell: { shell, course: k, kind: "course" as const } }));
  }
  return { pieces: by.flat(), courses, takes: count };
}

const roundOf = (loop: readonly XZ[]): number =>
  loop.reduce((sum, a, i) => {
    const b = loop[(i + 1) % loop.length] as XZ;
    return sum + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }, 0);

/** A piece clear of what is kept shut: as it is, slid along itself the shortest way (at most half its length), or none. */
function keptOut(p: Placed, shut: (c: number) => boolean, g: Grid, m: Measured): Placed[] {
  const into = (q: Placed): boolean => cellsUnder(q, g, -0.02).some(shut);
  if (!into(p)) return [p];
  const along = rotateXZ(1, 0, p.yaw - (lengthwise(m.piece)[0] as Placed).yaw);
  for (let d = 0.03; d <= m.length / 2; d += 0.03)
    for (const by of [d, -d]) {
      // (a hair lower, off the plane of the neighbours it now overlaps)
      const q = { ...p, x: p.x + along.x * by, y: p.y - PROUD / 2, z: p.z + along.z * by };
      if (!into(q)) return [q];
    }
  return [];
}

/**
 * Rows of a piece turned to `heading` over some cells, seen from the first of them on: each row takes the unbroken run
 * of them it finds, flush with both its ends; a piece with room to spare stands where least of it is not `free`. All a
 * hair under the outline's pieces, on four planes (arrange/fused.ts). Null where they are not `fewer` than that.
 */
function rows(
  gaps: readonly number[],
  free: (c: number) => boolean,
  g: Grid,
  m: Measured,
  heading: number,
  y: number,
  snaps: SnapshotPieces,
  fewer = Infinity,
): Placed[] | null {
  const [along, across] = [rotateXZ(1, 0, heading), rotateXZ(0, 1, heading)];
  const cells = gaps
    .map((c) => {
      const [x, z] = [xOf(g, c), zOf(g, c)];
      return { c, u: x * along.x + z * along.z, v: x * across.x + z * across.z };
    })
    .sort((a, b) => a.v - b.v || a.u - b.u);
  const todo = new Uint8Array(g.nx * g.nz);
  for (const { c } of cells) todo[c] = 1;
  const module = lengthwise(m.piece)[0] as Placed;
  const one: Placed = { ...module, yaw: snapYaw(module.yaw + heading) };
  const [u0] = drawnSpan([one], [along.x, 0, along.z], snaps);
  const [v0] = drawnSpan([one], [across.x, 0, across.z], snaps);
  const rim = SLIVER + g.q / 2;
  const lap = Math.max(0.06, m.overlap * 0.6);
  const out: Placed[] = [];
  let row = 0;
  cells.forEach((seed, i) => {
    if (todo[seed.c] === 0 || out.length >= fewer) return;
    const band: typeof cells = [];
    for (let k = i; k < cells.length; k++) {
      const p = cells[k] as (typeof cells)[number];
      if (p.v > seed.v + Math.max(g.q, m.depth - lap - 2 * rim)) break;
      if (todo[p.c] === 1) band.push(p);
    }
    band.sort((a, b) => a.u - b.u);
    // the unbroken run the seed is in
    const gap = Math.max(0.3, 0.4 * m.length);
    let [from, to] = [0, band.length];
    band.forEach((p, k) => {
      if (k === 0 || p.u - (band[k - 1] as typeof p).u <= gap) return;
      if (p.u <= seed.u) from = k;
      else to = Math.min(to, k);
    });
    const run = band.slice(from, to);
    const [a, b] = [(run[0] as typeof seed).u - rim, (run.at(-1) as typeof seed).u + rim];
    const [low, high] = [seed.v - rim, maxOf(run.map((p) => p.v)) + rim];
    const step = Math.max(m.length - m.overlap - m.endShort, m.length / 2);
    const count = b - a <= m.length ? 1 : Math.ceil((b - a - m.length) / step - 1e-9) + 1;
    /** A row starting `s` along and `t` across. */
    const lay = (s: number, t: number): Placed[] =>
      Array.from({ length: count }, (_, k) => {
        const u = s + (count > 1 ? ((b - a - m.length) * k) / (count - 1) : 0) - u0;
        return {
          ...one,
          x: along.x * u + across.x * (t - v0),
          y: y - m.bottom - PROUD - planeOffset(row, k),
          z: along.z * u + across.z * (t - v0),
        };
      });
    let best: Placed[] = [];
    let least = Infinity;
    for (const s of count > 1 ? [0] : [0.5, 0.25, 0.75, 0, 1])
      for (const t of [0.5, 0.25, 0.75, 0, 1]) {
        const placed = lay(
          count > 1 ? a : a + (b - a - m.length) * s,
          low + Math.min(0, high - low - m.depth) * t,
        );
        const past = placed.reduce((n, p) => n + cellsUnder(p, g).filter((c) => !free(c)).length, 0);
        if (past < least) [least, best] = [past, placed];
      }
    pushAll(out, best);
    for (const p of best) for (const c of cellsUnder(p, g, 0.01)) todo[c] = 0;
    todo[seed.c] = 0;
    row++;
  });
  return out.length < fewer ? out : null;
}

/** The headings rows may take: the ways a path runs over the ground, and east. */
export function headingsOf(points: ReadonlyArray<readonly [number, number, number]>): number[] {
  const out = new Map<number, number>([[0, 0]]);
  points.slice(1).forEach((b, i) => {
    const a = points[i] as readonly [number, number, number];
    const [x, z] = [b[0] - a[0], b[2] - a[2]];
    const long = Math.hypot(x, z);
    if (long < 1e-6) return;
    const h = snapYaw(headingOf(x, z)) % 180;
    out.set(h, (out.get(h) ?? 0) + long);
  });
  // (the few it runs furthest: every one is tried on every course)
  return [...out]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([h]) => h);
}
