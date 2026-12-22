/**
 * The skin of a round body in one piece (arrange/assemblyBody.ts), course on course: pieces cannot tilt, so a leaning
 * face is a stack of level outlines. Each course is the slice of the body at its middle, less what is deeper than the
 * piece and covered by the slices below and above:
 *
 *   the outline   laid by arrange/assemblyShell.ts, whole along straight sides, else in facets about a piece long; then,
 *                 in a body that stands, ring inside ring while the skin is wider there than one piece;
 *   the rest      a top, a bottom, a step deeper than the piece, a slice too narrow for two sides: rows of the piece,
 *                 turned the way that takes fewest, each run flush with both its ends;
 *   kept open     into a cut, over a floor and past an end without a skin (shaped as if the body went on) no piece
 *                 reaches: one that would is slid clear, no further out of the body than `ASIDE`, or left out.
 */
import { rotateXZ } from "../util/turn";
import { maxOf, pushAll } from "../util/lists";
import { drawnSpan, type SnapshotPieces } from "./assemblyFrame";
import {
  courseOverlap,
  courseStep,
  layOutline,
  rowStep,
  type FaceSide,
  type Measured,
  type Stretch,
} from "./assemblyShell";
import type { BodyField } from "./bodyField";
import type { BodyFloor } from "./bodyFloor";
import {
  cellsUnder,
  cutBetween,
  depthIn,
  facets,
  gridOver,
  outlines,
  someUnder,
  xOf,
  zOf,
  type Cut,
  type Grid,
} from "./bodyRaster";
import { planeOffset, PROUD } from "./fused";
import { headingOf } from "./path";
import { lengthwise, snapYaw, type Placed, type XZ } from "./piece";
import { HUMAN } from "./walkSpace";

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
/** A piece slid clear of a cut or a floor stands no further out of the body than this. */
const ASIDE = 0.25;
/** A floor no higher than this over the body's bottom, about as much as it is thick, takes that bottom's place. */
const BASE = 0.35;
/** A floor and the skin reach this far into each other, off the skin's inner face. */
export const INTO = 0.12;
/** A piece of the skin with its top closer than this under a floor's top would show through it. */
const UNDER = 0.1;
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
  /** Boxes no piece reaches into. */
  readonly cuts: readonly Cut[];
  /** Its floors, laid already: one that lies in the bottom takes the place of the skin there. */
  readonly floors: readonly BodyFloor[];
}

export interface Skin {
  readonly pieces: Placed[];
  readonly courses: number;
  /** The top of the highest floor that lies in place of its bottom somewhere (-Infinity: none does). */
  readonly low: number;
  /** How many pieces it takes: about, where they are over the most allowed (and none are given). */
  readonly takes: number;
}

/** The skin of a body, in at most `most` pieces. */
export function skinOf(
  { body, whole, stands, headings, cuts, floors }: SkinShape,
  m: Measured,
  most: number,
  snaps: SnapshotPieces,
  shell: string,
): Skin {
  const lap = Math.max(0.1, courseOverlap(m.depth));
  const cell = Math.min(0.06, Math.max(0.03, Math.min(m.depth, m.length) / 8));
  const rows = coursesOf(body, floors, m);
  const courses = rows.length;
  const by: Placed[][] = [];
  // (a floor with no course under it is the bottom)
  const first = (rows[0]?.y ?? body.bottom) + m.height / 2;
  let low = maxOf(floors.map((f) => f.y).filter((y) => y > body.bottom && y < first));
  let [count, done] = [0, 0];
  const taken = (): number => Math.round((count * courses) / Math.max(1, done));
  // (from places all over the body, so that a few tell how many pieces all will take)
  const order = Array.from({ length: courses }, (_, k) => k);
  order.sort((a, b) => ((a * GOLDEN) % 1) - ((b * GOLDEN) % 1));
  for (const k of order) {
    // (a guess: a body whose top and bottom take most of its pieces has come to well over half as many as it said)
    if (count > most || (done >= 4 && taken() > 2 * most))
      return { pieces: [], courses, low, takes: taken() };
    done++;
    const { y, middle, reach } = rows[k] as Course;
    const plan = whole.plan(middle - reach, middle + reach);
    if (plan === null) continue;
    const g = gridOver(plan, cell, 0.3);
    const shape = whole.slice(middle, g);
    const real = body === whole ? shape : body.slice(middle, g);
    const depth = depthIn((c) => (shape[c] as number) < 0, g);
    const [under, over] = [-reach, reach].map((d) => {
      const v = whole.slice(middle + d, g, 0);
      return depthIn((c) => (v[c] as number) < 0, g);
    }) as [Float32Array, Float32Array];
    const cut = cutBetween(cuts, g, y, y + m.height);
    // the floors under this course, by how far inside their edge; where the body's bottom would be laid under or on one,
    // the floor closes it (under a top it closes nothing)
    const near = floors.filter((f) => y + m.height > f.y - UNDER && y < f.y + HUMAN.headroom);
    const floored = new Float32Array(g.nx * g.nz);
    const closed = new Uint8Array(g.nx * g.nz);
    for (const f of near)
      for (let c = 0; c < floored.length; c++) {
        const deep = (over[c] as number) > lap ? f.under(xOf(g, c), zOf(g, c)) : 0;
        floored[c] = Math.max(floored[c] as number, deep);
        if (deep <= lap || (under[c] as number) > lap || middle - reach >= f.y) continue;
        closed[c] = 1;
        low = Math.max(low, f.y);
      }
    const needed = new Uint8Array(g.nx * g.nz);
    /** Where the body stops and its shape goes on, past an end without a skin; its cuts; and over a floor, off its edge. */
    const shut = new Uint8Array(g.nx * g.nz);
    let deepest = 0;
    for (let c = 0; c < needed.length; c++) {
      const [deep, at, own] = [depth[c] as number, shape[c] as number, real[c] as number];
      if (deep > deepest) deepest = deep;
      const inCut = cut?.(xOf(g, c), zOf(g, c)) === true;
      const shows = (under[c] as number) <= lap || (over[c] as number) <= lap;
      if ((deep <= m.depth - lap / 2 || (shows && closed[c] === 0)) && own < 0 && !inCut) needed[c] = 1;
      else if (inCut || ((floored[c] as number) > m.depth / 2 && deep > m.depth + INTO)) shut[c] = 1;
      if (at < PAST && own > Math.max(0, at) + 0.02) shut[c] = 1;
    }
    const need = (c: number): boolean => needed[c] === 1;
    const barred = (c: number): boolean => shut[c] === 1 || (shape[c] as number) > ASIDE;
    const covered = new Uint8Array(g.nx * g.nz);
    const open = (c: number): boolean => needed[c] === 1 && covered[c] === 0;
    const laid: Placed[] = [];
    const lay = (p: Placed): void => {
      laid.push(p);
      for (const c of cellsUnder(p, g, 0.01)) covered[c] = 1;
    };
    const put = (pieces: readonly Placed[]): void => {
      const keeps = body !== whole || cut !== undefined || near.length > 0;
      const reach = pieces.filter((p) => keeps && reachesInto(p, barred, g));
      for (const p of pieces) if (!reach.includes(p)) lay(p);
      for (const p of reach) {
        const q = movedClear(p, barred, g, m);
        if (q && someUnder(q, g, 0, open)) lay(q);
      }
    };
    /** The cells still to cover: a sliver along the body's own rim is none. */
    const gaps = (): number[] => {
      const thick = depthIn(open, g);
      const out: number[] = [];
      for (let c = 0; c < thick.length; c++)
        if ((thick[c] as number) > SLIVER || ((thick[c] as number) > 0 && (depth[c] as number) > RIM))
          out.push(c);
      return out;
    };
    for (let ring = 0; deepest >= NARROW * m.depth && ring < (stands ? 40 : 1); ring++) {
      const inset = ring * (m.depth - 0.8 * lap);
      if (ring > 0 && (inset >= deepest || gaps().length === 0)) break;
      const inner = ring === 0 ? shape : new Float32Array(depth.length);
      if (ring > 0) for (let c = 0; c < inner.length; c++) inner[c] = inset - (depth[c] as number);
      for (const loop of outlines(inner, g)) {
        if (ring > 0 && roundOf(loop) < ROUND * m.length) continue;
        const at = facets(loop, Math.max(0.2, m.length - 2 * (m.overlap + m.endShort)), m.depth, cut);
        const all = at.map((a, i): Stretch => ({ a, b: at[(i + 1) % at.length] as XZ, m }));
        // (a stretch beside a cut ends flush with it)
        const gone = all.map(({ a, b }) => cut?.((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) === true);
        const sides = all.flatMap((s, i): Stretch[] => {
          const [before, after] = [gone.at(i - 1), gone[(i + 1) % gone.length]];
          return gone[i] === true ? [] : [{ ...s, ...(before && { before: 0 }), ...(after && { after: 0 }) }];
        });
        const wanted = layOutline(sides, y, OUT, snaps, k + ring, true).filter((p) =>
          someUnder(p, g, 0, ring === 0 ? need : open),
        );
        put(ring === 0 ? wanted : wanted.map((p) => ({ ...p, y: p.y - planeOffset(ring, 0) })));
      }
    }
    // the rest in rows, the way that takes fewest pieces
    const free = (c: number): boolean => shut[c] === 0 && (shape[c] as number) < PAST;
    put(fewestRows(gaps(), free, g, m, headings, y, snaps));
    count += laid.length;
    by[k] = laid.map((p) => ({ ...p, shell: { shell, course: k, kind: "course" as const } }));
  }
  return { pieces: by.flat(), courses, low, takes: count };
}

/**
 * A course of a skin: how high it stands, the height it follows the body at (its middle, or that of a place less high
 * than it), and how far from there it covers tops and bottoms: to the next course's.
 */
interface Course {
  readonly y: number;
  readonly middle: number;
  readonly reach: number;
}

/**
 * The courses from a body's bottom to its top, evenly. A floor starts them anew from its top, and those under it end a
 * hair below that: what stood across it would be a sill in every way in. (Pieces too high to stand under the lowest
 * floor reach below the body, into its ground; a floor within `BASE` of the bottom is the bottom.)
 */
function coursesOf(body: BodyField, floors: readonly BodyFloor[], m: Measured): Course[] {
  const inside = floors.map((f) => f.y).filter((y) => y > body.bottom + PROUD && y < body.top - PROUD);
  const tops = inside.sort((a, b) => a - b);
  let from = body.bottom;
  return [...tops.map((y) => y - 2 * PROUD), body.top].flatMap((to, i) => {
    const [tall, low] = [to - from, from];
    from = to - courseOverlap(m.height);
    if (i === 0 && tops.length > 0 && tall < BASE) return [];
    const count = Math.max(1, Math.ceil((tall - m.height) / courseStep(m) - 1e-6) + 1);
    const pitch = count > 1 ? (tall - m.height) / (count - 1) : m.height;
    // (one that is higher than its place ends where that does, or shares it out where there is no floor)
    const only = low + (tall - m.height) / (tops.length > 0 ? 1 : 2);
    const reach = Math.max(pitch, m.height / 2);
    if (count === 1) return [{ y: only, middle: low + tall / 2, reach }];
    return Array.from({ length: count }, (_, k): Course => {
      const y = low + k * pitch;
      return { y, middle: y + m.height / 2, reach };
    });
  });
}

const roundOf = (loop: readonly XZ[]): number =>
  loop.reduce((sum, a, i) => {
    const b = loop[(i + 1) % loop.length] as XZ;
    return sum + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }, 0);

/** Whether a placed piece reaches into what is kept shut. */
export const reachesInto = (p: Placed, shut: (c: number) => boolean, g: Grid): boolean =>
  someUnder(p, g, -0.02, shut);

/**
 * A piece moved clear of what is kept shut, the shortest of 8 ways round it, at most its length. Null when nowhere is
 * clear.
 */
export function movedClear(p: Placed, shut: (c: number) => boolean, g: Grid, m: Measured): Placed | null {
  const yaw = p.yaw - (lengthwise(m.piece)[0] as Placed).yaw;
  const to = Array.from({ length: 8 }, (_, k) => rotateXZ(1, 0, yaw + 45 * k));
  for (let d = 0.03; d <= m.length; d += 0.03)
    for (const { x, z } of to) {
      // (a hair lower, off the plane of the neighbours it now overlaps)
      const q = { ...p, x: p.x + x * d, y: p.y - PROUD / 2, z: p.z + z * d };
      if (!reachesInto(q, shut, g)) return q;
    }
  return null;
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
  /** The cells a piece has, near enough: what of it lies off the grid lies outside the body. */
  const area = (0.9 * m.length * m.depth) / g.q ** 2;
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
    const step = rowStep(m);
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
        let past = 0;
        for (const p of placed) {
          let under = 0;
          const more = someUnder(p, g, 0, (c) => {
            under++;
            if (!free(c)) past++;
            return past >= least;
          });
          if (!more) past += Math.max(0, area - under);
        }
        if (past < least) [least, best] = [past, placed];
      }
    pushAll(out, best);
    for (const p of best) for (const c of cellsUnder(p, g, 0.01)) todo[c] = 0;
    todo[seed.c] = 0;
    row++;
  });
  return out.length < fewer ? out : null;
}

/** `rows` turned the way of `headings` that takes fewest. */
export const fewestRows = (
  gaps: readonly number[],
  free: (c: number) => boolean,
  g: Grid,
  m: Measured,
  headings: readonly number[],
  y: number,
  snaps: SnapshotPieces,
): Placed[] =>
  headings.reduce<Placed[] | null>(
    (best, h) => rows(gaps, free, g, m, h, y, snaps, best?.length) ?? best,
    null,
  ) ?? [];

/** The headings rows may take:the ways a path runs over the ground, and east. */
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
