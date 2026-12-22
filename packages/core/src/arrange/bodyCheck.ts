/**
 * Is a round body's skin closed? Lines of sight from places along its path, every way, against its pieces' drawn boxes:
 * the share that gets out at the worst place, and where. One that leaves past an end without a skin is no hole, and a
 * place in a piece has nothing open round it. Boxes, not meshes: a piece with holes of its own reads as whole.
 */
import { minOf } from "../util/lists";
import type { BodyField } from "./bodyField";
import type { Cut } from "./bodyRaster";
import { distance, placesAt, reached, type Line, type V3 } from "./curve";
import { poseOf } from "./jointsShape";
import type { Placed } from "./piece";
import { lineMeets, lineReaches, solidOf, type Solid } from "./walkSpace";

/** A cut or an open end may come out this much wider, where a piece beside it was left out; more is a hole (tiles). */
const EDGE = 0.5;
/** The share of the lines from one place that may get out (grazing ones between two pieces a hair apart). */
export const OPEN_SHARE = 0.004;
const RAYS = 960;
/** Places lie this far apart along the path (tiles), at most this many; from its ends, where the skin lies, twice that. */
const APART = 0.25;
const PLACES = 200;
/** A gap between two pieces on the path shorter than twice this is none (tiles). */
const SLIT = 0.08;

/** Directions spread evenly round a ball. */
const WAYS = Array.from({ length: RAYS }, (_, i): V3 => {
  const y = 1 - (2 * i + 1) / RAYS;
  const a = i * Math.PI * (3 - Math.sqrt(5));
  const r = Math.sqrt(1 - y * y);
  return [Math.cos(a) * r, y, Math.sin(a) * r];
});

/** Where a body is meant to be open. */
export interface Openings {
  readonly cuts: readonly Cut[];
  /** How deep its skin is: a line that goes through a cut there gets out by it, though the pieces beside it splay. */
  readonly deep: number;
  /** The top of the floor that closes it below (-Infinity: its skin does): nobody looks from under that. */
  readonly low: number;
  /** How high a course of its skin is: a cut takes whole courses. */
  readonly course: number;
  /** Its ends without a skin: where, the point of the path before it, and how far the body reaches round it. */
  readonly ends: ReadonlyArray<{ readonly at: V3; readonly from: V3; readonly round: number }>;
}

/** Whether a point lies in a cut made `side` wider every way over the ground and `up` higher and lower. */
export const within = (p: V3, { lo, hi }: Cut, side: number, up: number): boolean =>
  ([0, 1, 2] as const).every((k) => {
    const by = k === 1 ? up : side;
    return p[k] > lo[k] - by && p[k] < hi[k] + by;
  });

/** Half the ways over the ground, evenly: each is looked along both ways. */
const ACROSS = Array.from({ length: 12 }, (_, i): V3 => {
  const a = (i * Math.PI) / 12;
  return [Math.cos(a), 0, Math.sin(a)];
});

/**
 * The room a body's pieces leave at its widest place along its path, off the path's ends, where one without a skin is
 * open: the narrowest way across there, breast high over a floor (at the path without one), and how high it is over
 * that floor. Infinity: open.
 */
export function roomIn(
  line: Line,
  pieces: readonly Placed[],
  floor: number | null,
): { wide: number; high: number } {
  const boxes = pieces.map((p) => solidOf({ pose: poseOf(p), name: "" }));
  const free = (o: V3, d: V3): number => minOf(boxes.map((b) => lineReaches(o, d, b)));
  const back = ([x, y, z]: V3): V3 => [-x, -y, -z];
  const total = reached(line).ends.at(-1) as number;
  const lead = line.closed ? 0 : Math.min(2 * APART, total / 2);
  const n = Math.min(40, Math.ceil((total - 2 * lead) / 0.5));
  let most = { wide: 0, high: 0 };
  for (const [x, at, z] of placesAt(
    line,
    Array.from({ length: n + 1 }, (_, i) => lead + ((total - 2 * lead) * i) / Math.max(1, n)),
  )) {
    const eye = floor === null ? at : floor + 1;
    const wide = minOf(ACROSS.map((d) => free([x, eye, z], d) + free([x, eye, z], back(d))));
    if (wide <= most.wide) continue;
    // (off the floor: its pieces' tops lie a hair apart)
    const under = floor === null ? free([x, at, z], [0, -1, 0]) : 0.1;
    most = { wide, high: under + free([x, floor === null ? at : floor + 0.1, z], [0, 1, 0]) };
  }
  return most;
}

/** The share of the lines that get out of a body through its skin at its worst place, and a point where one does. */
export function leaks(
  line: Line,
  body: BodyField,
  whole: BodyField,
  pieces: readonly Placed[],
  { cuts, deep, low, course, ends }: Openings,
): { share: number; at: V3 | null } {
  const boxes = pieces.map((p) => solidOf({ pose: poseOf(p), name: "" }));
  /** Whether a line that leaves the body here does so by an opening, or by its ragged edge. */
  const meant = (p: V3): boolean =>
    cuts.some((b) => within(p, b, EDGE, course)) ||
    ends.some(({ at, from, round }) => {
      const past = (k: 0 | 1 | 2): number => (p[k] - at[k]) * (at[k] - from[k]);
      return distance(p, at) < round && past(0) + past(1) + past(2) > -EDGE * distance(at, from);
    });
  const total = reached(line).ends.at(-1) as number;
  const lead = line.closed ? 0 : Math.min(2 * APART, total / 2);
  const n = Math.min(PLACES, Math.ceil((total - 2 * lead) / APART));
  let worst: { share: number; at: V3 | null } = { share: 0, at: null };
  for (let i = 0; i <= n; i++) {
    const along = lead + ((total - 2 * lead) * i) / Math.max(1, n);
    const near = [along - SLIT, along, along + SLIT].map((s) => Math.max(0, Math.min(total, s)));
    const round = placesAt(line, near);
    const o = round[1] as V3;
    if (o[1] < low || round.some((p) => boxes.some((b) => lineMeets(p, [0, 0, 0], b)))) continue;
    // (the nearest first: they stop most lines)
    const far = (b: Solid): number => Math.hypot(b.x - o[0], (b.lo + b.hi) / 2 - o[1], b.z - o[2]);
    boxes.sort((a, b) => far(a) - far(b));
    let out = 0;
    let first: V3 | null = null;
    for (const d of WAYS) {
      if (boxes.some((b) => lineMeets(o, d, b))) continue;
      const p: [number, number, number] = [...o];
      let at = whole.at(...p);
      let byCut = false;
      while (at < 0 && body.at(...p) < 0.02) {
        byCut ||= at > -deep && cuts.some((b) => within(p, b, 0, 0));
        for (const k of [0, 1, 2] as const) p[k] += d[k] * 0.05;
        at = whole.at(...p);
      }
      if (byCut || at < 0 || meant(p)) continue;
      out++;
      first ??= p;
    }
    if (out / RAYS > worst.share) worst = { share: out / RAYS, at: first };
  }
  return worst;
}
