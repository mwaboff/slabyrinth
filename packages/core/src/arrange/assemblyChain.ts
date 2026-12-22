/**
 * A chain of single props along any line (generator 9, switch `slopeLines`; arrange/assemblyAlong.ts): level, rising at
 * any slope, straight up, bent or curved. Pieces cannot tilt, so each stands level on the line, turned to it, and:
 *
 *   which piece   at each place the one that makes the thinnest line at the slope there (its band across the line:
 *                 length x sin + height x cos); of those as thin to `ALIKE`, the one that reaches furthest;
 *   how far on    as far as the two still both hold a piece of the line, a lap long: the line, and the outer side of a
 *                 bend, are inside one box or the next all the way, whatever the slope, the bend and the 15° turns;
 *   the ends      flush: the steps are all shortened by one share, so the last piece ends where the line does (a closed
 *                 line: meets the first);
 *   corners       (`corners`, a path of straight stretches) a long piece comes near a corner or an end before its own
 *                 end does: it slides back along its stretch to end there, half its depth past a corner, so the line
 *                 is cut off there and its pieces do not cross like sticks: a lying one level, an upright one up or
 *                 down. The steeper the stretch the less of it they slide over level, the gentler the less up or down,
 *                 so a line keeps its slant;
 *   the height    the bottom of a level piece lies on the line, as a level path's does; the steeper the line the nearer
 *                 its middle, so an upright one starts and ends flush too (`middle`: the middle everywhere).
 *
 * Two of one piece overlapped in one plane flicker, so every other one stands arrange/fused.ts PROUD off its neighbours'.
 */
import { maxOf, minOf } from "../util/lists";
import { rotateXZ, turnBasis } from "../util/turn";
import { drawnSpan, type SnapshotPieces } from "./assemblyFrame";
import { measured, PROUD, type Measured } from "./assemblyShell";
import { distance, evenly, type Line, type V3 } from "./curve";
import { JOINT } from "./jointsShape";
import { headingOf } from "./path";
import { lengthwise, snapYaw, type ArrangePiece, type Placed } from "./piece";

/** The line is read every this much of its length (tiles) or this share of its biggest piece, at most this many times. */
const READ = 0.02;
const READ_SHARE = 0.01;
const READS = 20000;
/** The slope and the turn at a place are the line's over this much of it either way (tiles). */
const AROUND = 0.15;
/** Bands this near are as thin (tiles). */
const ALIKE = 0.1;
/** A line this near to upright has no heading of its own (its level share). */
const UPRIGHT = 0.05;
/** Two stretches that turn by less than this (degrees; half a piece's own turn) go straight on: no corner. */
const STRAIGHT = 7.5;

export interface ChainStyle {
  /** The line is straight stretches, not a curve; whether each of its two ends is a corner too (the path goes on). */
  readonly corners?: readonly [start: boolean, end: boolean];
  /** The middle of the pieces on the line, instead of the bottom of level ones. */
  readonly middle?: boolean;
  /** The heading of a line that has none (straight up); default east. */
  readonly heading?: number;
  /** How thick the line should be this far along it (tiles): over the ground across it, and the other way (its band). */
  readonly thick?: (along: number) => readonly [across: number, band: number];
}

/** A prop as a chain lays it: its measures, the overlap a joint of it needs, and its drawn middle off its centre. */
interface Link {
  readonly m: Measured;
  readonly lap: number;
  readonly yaw: number;
  readonly mid: { readonly x: number; readonly z: number };
}

/** The longest straight line in a piece's box. */
const longest = ({ m }: Link): number => Math.hypot(m.length, m.depth, m.height);

function linkOf(piece: ArrangePiece, snaps: SnapshotPieces): Link {
  const m = measured(piece, snaps);
  const module = lengthwise(piece);
  const [x0, x1] = drawnSpan(module, [1, 0, 0], snaps);
  const [z0, z1] = drawnSpan(module, [0, 0, 1], snaps);
  const across = Math.min(m.length, m.depth, m.height);
  return {
    m,
    lap: Math.max(JOINT.overlapMin, JOINT.overlapShare * across) + m.endShort,
    yaw: module[0]?.yaw ?? 0,
    mid: { x: (x0 + x1) / 2, z: (z0 + z1) / 2 },
  };
}

/** One straight stretch: its ends, how far along the line it goes, and what is at each end (straight on: no end). */
interface Leg {
  readonly a: V3;
  readonly b: V3;
  readonly to: number;
  readonly ends: ReadonlyArray<"end" | "corner" | "straight">;
}

function legsOf(line: Line, inner: readonly [boolean, boolean]): Leg[] {
  const p = line.closed ? [...line.points, line.points[0] as V3] : line.points;
  const way = (i: number): V3 => {
    const [a, b] = [p[i] as V3, p[i + 1] as V3];
    const l = distance(a, b) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
  };
  const count = p.length - 1;
  const at = (i: number): Leg["ends"][number] => {
    if (!line.closed && (i === 0 || i === count)) return inner[i === 0 ? 0 : 1] ? "corner" : "end";
    const [u, v] = [way((i - 1 + count) % count), way(i % count)];
    const cos = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    return cos > Math.cos((STRAIGHT * Math.PI) / 180) ? "straight" : "corner";
  };
  let to = 0;
  return Array.from({ length: count }, (_, i) => {
    const [a, b] = [p[i] as V3, p[i + 1] as V3];
    to += distance(a, b);
    return { a, b, to, ends: [at(i), at(i + 1)] };
  });
}

/**
 * How far a piece slides to end where its stretch does, or `half` its depth past a corner: its middle is `u` along the
 * stretch, which runs `run` that way (seen from above, or up) and is `share` that way, and it reaches `reach` either way.
 */
function slideOf(leg: Leg, u: number, run: number, share: number, reach: number, half: number): number {
  const [from = 0, to = 0] = leg.ends.map((e) =>
    e === "straight" ? 0 : Math.max(0, Math.min(reach - (e === "corner" ? half : 0), (run / 2) * share)),
  );
  return Math.max(from, Math.min(run - to, u)) - u;
}

/** The piece of a list a level line is laid from, by the chain's own rule. */
export const levelPiece = (pieces: readonly ArrangePiece[], snaps: SnapshotPieces): ArrangePiece =>
  thinnest(
    pieces.map((p) => linkOf(p, snaps)),
    1,
    0,
  ).m.piece;

/** A chain laid: its pieces in order, and how thick the line is at each. */
export interface Chain {
  readonly pieces: Placed[];
  readonly thick: number[];
}

/** The pieces along a line of some length. */
export function chainAlong(
  line: Line,
  pieces: readonly ArrangePiece[],
  style: ChainStyle,
  snaps: SnapshotPieces,
): Chain {
  const links = pieces.map((p) => linkOf(p, snaps));
  const fine = Math.max(READ, READ_SHARE * maxOf(links.map(longest)));
  const { at, length } = evenly(line, (l) => Math.max(8, Math.min(READS, Math.ceil(l / fine))));
  const n = at.length - 1;
  const read = length / n;
  const near = Math.max(1, Math.round(AROUND / read));
  /** A place's own number (a closed line goes on past its end). */
  const own = (i: number): number => (line.closed ? ((i % n) + n) % n : Math.max(0, Math.min(n, i)));

  // each place: its stretch, which piece, its turn, the middle of its box and how far that slid along the stretch
  const legs = style.corners ? legsOf(line, style.corners) : [];
  const legAt: number[] = [];
  const link: Link[] = [];
  const heading: number[] = [];
  const middle: V3[] = [];
  /** The height a piece's middle has at each place before it slides: where the line is, to the pieces beside it. */
  const level: number[] = [];
  const slid: number[] = [];
  const thick: number[] = [];
  let last = style.heading;
  for (let i = 0; i <= n; i++) {
    let on = legAt[i - 1] ?? 0;
    while (on < legs.length - 1 && (legs[on] as Leg).to < i * read - 1e-9) on++;
    legAt.push(on);
    const leg = legs[on];
    const [a, b] = leg ? [leg.a, leg.b] : [at[own(i - near)] as V3, at[own(i + near)] as V3];
    const run = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const all = Math.hypot(run, b[1] - a[1]) || 1;
    const [flat, steep] = [run / all, Math.abs(b[1] - a[1]) / all];
    if (flat > UPRIGHT) {
      const own = headingOf(b[0] - a[0], b[2] - a[2]);
      if (last === undefined) heading.fill(own);
      last = own;
    }
    heading.push(last ?? 0);
    const l = thinnest(links, flat, steep, style.thick?.(i * read));
    link.push(l);
    thick.push(bandOf(l, flat, steep));
    const p = at[i] as V3;
    const upright = Math.min(1, (l.m.length * steep) / Math.max(1e-9, l.m.height * flat));
    const half = l.m.depth / 2;
    const turn = snapYaw(last ?? 0);
    const off = (last ?? 0) - turn;
    // (turned off the stretch, a piece holds the line's whole width a corner's share short of its own end)
    const reach = l.m.length / 2 - half * Math.abs(Math.sin((off * Math.PI) / 180));
    const u = Math.hypot(p[0] - a[0], p[2] - a[2]);
    const slide = leg && flat > UPRIGHT ? slideOf(leg, u, run, flat, reach, half) : 0;
    slid.push(slide);
    // (along the stretch, and across its own 15° turn no further than keeps the line at this place in its box)
    const { x, z } = rotateXZ(slide, 0, off);
    const by = rotateXZ(x, Math.max(-half, Math.min(half, z)), turn);
    level.push(p[1] + (style.middle === true ? 0 : (l.m.height / 2) * (1 - upright)));
    const [rise, way] = [Math.abs(b[1] - a[1]), Math.sign(b[1] - a[1])];
    const climb = leg ? upright * slideOf(leg, Math.abs(p[1] - a[1]), rise, steep, l.m.height / 2, half) : 0;
    middle.push([p[0] + by.x, (level[i] as number) + way * climb, p[2] + by.z]);
  }
  const basis = heading.map((h) => turnBasis(snapYaw(h)));
  const across = heading.map((h) => rotateXZ(0, 1, h));

  /** Is the line at `j` (and its side at a bend's outside) in the box of the piece at `i`? */
  const holds = (i: number, j: number): boolean => {
    const { m } = link[i] as Link;
    const k = own(j);
    const [p, q] = [middle[i] as V3, at[k] as V3];
    if (Math.abs((level[k] as number) - p[1]) > m.height / 2 + 1e-6) return false;
    const { c, s } = basis[i] as { c: number; s: number };
    const inside = (x: number, z: number): boolean =>
      Math.abs(x * c - z * s) <= m.length / 2 + 1e-6 && Math.abs(x * s + z * c) <= m.depth / 2 + 1e-6;
    const [x, z] = [q[0] - p[0], q[2] - p[2]];
    if (!inside(x, z)) return false;
    const to = across[k] as { x: number; z: number };
    const [sx, sz] = [(to.x * m.depth) / 2, (to.z * m.depth) / 2];
    return inside(x + sx, z + sz) || inside(x - sx, z - sz);
  };
  const reach = (i: number, way: 1 | -1): number => {
    // (no straight line in a box is longer than its diagonal: one folded up inside a big piece is not followed further)
    const most = Math.min(n, Math.ceil(longest(link[i] as Link) / read));
    let j = i;
    while (Math.abs(j - i) < most && (line.closed || (j + way >= 0 && j + way <= n)) && holds(i, j + way))
      j += way;
    return j;
  };
  const back = Array.from({ length: n + 1 }, (_, i) => reach(i, -1));
  const on = Array.from({ length: n + 1 }, (_, i) => reach(i, 1));
  /** The furthest place whose piece still overlaps the one at `i` by the joint overlap. */
  const next = (i: number): number => {
    const from = own(i);
    const mine = Math.min((link[from] as Link).lap / read, ((on[from] as number) - from) / 2);
    let j = i + 1;
    for (; line.closed || j < n; j++) {
      const k = own(j + 1);
      const theirs = Math.min((link[k] as Link).lap / read, (k - (back[k] as number)) / 2);
      if ((back[k] as number) + (j + 1 - k) > (on[from] as number) + (i - from) - Math.min(mine, theirs))
        break;
    }
    return j;
  };

  let first = 0;
  let end = n;
  if (!line.closed) {
    while (first < n && (back[first + 1] as number) <= 0) first++;
    while (end > 0 && (on[end - 1] as number) >= n) end--;
    if (first >= end) first = end = n / 2;
  }
  const lay = (share: number): number[] => {
    const out = [first];
    for (let s = first; s < end;) {
      const i = Math.floor(s);
      s += Math.max(1, (next(i) - i) * share);
      out.push(s);
    }
    return out;
  };
  // the shortest steps that still take no more pieces than the longest do
  const fewest = lay(1).length;
  let [short, long] = [0, 1];
  for (let k = 0; k < 20; k++) {
    const share = (short + long) / 2;
    if (lay(share).length <= fewest) long = share;
    else short = share;
  }
  const places = lay(long);
  if (places.length > 1) places[places.length - 1] = end;
  if (line.closed && places.length > 1) places.pop();

  const laid = places.map((s, k): Placed => {
    const i = Math.min(n, Math.floor(s));
    const l = link[i] as Link;
    // (between two places of one stretch: a corner is no place between the two it joins)
    const after = legAt[i + 1] === legAt[i] ? i + 1 : i;
    const [p, q] = [middle[i] as V3, middle[after] as V3];
    const mixed = (j: 0 | 1 | 2): number => p[j] + (q[j] - p[j]) * (s - i);
    const turn = snapYaw(heading[i] as number);
    // (an odd last one of a closed line stands off both the first and the one before it)
    const proud =
      line.closed && k > 0 && k === places.length - 1 && k % 2 === 0 ? 2 * PROUD : (k % 2) * PROUD;
    // (to the side only where its neighbour does not stand to the side already, on a line between two turns; those that
    // slid end in one plane: every other one a hair short of it)
    const before = middle[Math.min(n, Math.floor(places[k - 1] ?? s))] as V3;
    const { c, s: sin } = basis[i] as { c: number; s: number };
    const beside = Math.abs((p[0] - before[0]) * sin + (p[2] - before[2]) * c) >= PROUD;
    const off = rotateXZ(
      Math.sign(slid[i] as number) * proud - l.mid.x,
      (beside ? 0 : proud) - l.mid.z,
      turn,
    );
    return {
      piece: l.m.piece,
      x: mixed(0) + off.x,
      y: mixed(1) - l.m.bottom - l.m.height / 2 + proud,
      z: mixed(2) + off.z,
      yaw: snapYaw(l.yaw + turn),
    };
  });
  return { pieces: laid, thick: places.map((s) => thick[Math.min(n, Math.floor(s))] ?? 0) };
}

/** How thick a line a piece makes at a slope (the line's level and its upright share): none can tilt along it. */
const bandOf = ({ m }: Link, flat: number, steep: number): number => m.length * steep + m.height * flat;

/**
 * The piece that makes the thinnest line at a slope (or the line nearest to `want` thick, both ways across); of those
 * alike, the one that reaches furthest (as far: by its id, so the order of a list says nothing).
 */
function thinnest(
  links: readonly Link[],
  flat: number,
  steep: number,
  want?: readonly [across: number, band: number],
): Link {
  const step = ({ m }: Link): number => Math.min(m.length / flat, m.height / steep);
  const id = ({ m }: Link): string => m.piece.variant.uuid;
  const miss = (l: Link): number => {
    const band = bandOf(l, flat, steep);
    return want === undefined ? band : Math.max(Math.abs(l.m.depth - want[0]), Math.abs(band - want[1]));
  };
  const least = minOf(links.map(miss));
  return links
    .filter((l) => miss(l) <= least + ALIKE)
    .reduce((best, l) => (step(l) > step(best) || (step(l) === step(best) && id(l) < id(best)) ? l : best));
}
