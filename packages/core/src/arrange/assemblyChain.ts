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
 *   the height    the bottom of a level piece lies on the line, as a level path's does; the steeper the line the nearer
 *                 its middle, so an upright one starts and ends flush too (`middle`: the middle everywhere).
 *
 * Two of one piece overlapped in one plane flicker, so every other one stands arrange/fused.ts PROUD off its neighbours'.
 */
import { minOf } from "../util/lists";
import { rotateXZ, turnBasis } from "../util/turn";
import { drawnSpan, type SnapshotPieces } from "./assemblyFrame";
import { measured, PROUD, type Measured } from "./assemblyShell";
import { evenly, type Line, type V3 } from "./curve";
import { JOINT } from "./jointsShape";
import { headingOf } from "./path";
import { lengthwise, snapYaw, type ArrangePiece, type Placed } from "./piece";

/** The line is read every this much of its length (tiles), at most this many times. */
const READ = 0.02;
const READS = 20000;
/** The slope and the turn at a place are the line's over this much of it either way (tiles). */
const AROUND = 0.15;
/** Bands this near are as thin (tiles). */
const ALIKE = 0.1;
/** A line this near to upright has no heading of its own (its level share). */
const UPRIGHT = 0.05;

export interface ChainStyle {
  /** The middle of the pieces on the line, instead of the bottom of level ones. */
  readonly middle?: boolean;
  /** The heading of a line that has none (straight up); default east. */
  readonly heading?: number;
}

/** A prop as a chain lays it: its measures, the overlap a joint of it needs, and its drawn middle off its centre. */
interface Link {
  readonly m: Measured;
  readonly lap: number;
  readonly yaw: number;
  readonly mid: { readonly x: number; readonly z: number };
}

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
  const { at, length } = evenly(line, (l) => Math.max(8, Math.min(READS, Math.ceil(l / READ))));
  const n = at.length - 1;
  const read = length / n;
  const near = Math.max(1, Math.round(AROUND / read));
  /** A place's own number (a closed line goes on past its end). */
  const own = (i: number): number => (line.closed ? ((i % n) + n) % n : Math.max(0, Math.min(n, i)));

  // each place: which piece, its turn, and the middle of its box
  const link: Link[] = [];
  const heading: number[] = [];
  const middle: V3[] = [];
  const thick: number[] = [];
  let last = style.heading;
  for (let i = 0; i <= n; i++) {
    const a = at[own(i - near)] as V3;
    const b = at[own(i + near)] as V3;
    const run = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const all = Math.hypot(run, b[1] - a[1]) || 1;
    const [flat, steep] = [run / all, Math.abs(b[1] - a[1]) / all];
    if (flat > UPRIGHT) {
      const own = headingOf(b[0] - a[0], b[2] - a[2]);
      if (last === undefined) heading.fill(own);
      last = own;
    }
    heading.push(last ?? 0);
    const l = thinnest(links, flat, steep);
    link.push(l);
    thick.push(bandOf(l, flat, steep));
    const p = at[i] as V3;
    const upright = Math.min(1, (l.m.length * steep) / Math.max(1e-9, l.m.height * flat));
    middle.push([p[0], p[1] + (style.middle === true ? 0 : (l.m.height / 2) * (1 - upright)), p[2]]);
  }

  /** Is the line at `j` (and its side at a bend's outside) in the box of the piece at `i`? */
  const holds = (i: number, j: number): boolean => {
    const { m } = link[i] as Link;
    const [p, q] = [middle[i] as V3, middle[own(j)] as V3];
    if (Math.abs(q[1] - p[1]) > m.height / 2 + 1e-6) return false;
    const { c, s } = turnBasis(snapYaw(heading[i] as number));
    const inside = (x: number, z: number): boolean =>
      Math.abs(x * c - z * s) <= m.length / 2 + 1e-6 && Math.abs(x * s + z * c) <= m.depth / 2 + JOINT.touch;
    const [x, z] = [q[0] - p[0], q[2] - p[2]];
    const side = rotateXZ(0, m.depth / 2, heading[own(j)] as number);
    return inside(x, z) && (inside(x + side.x, z + side.z) || inside(x - side.x, z - side.z));
  };
  const reach = (i: number, way: 1 | -1): number => {
    let j = i;
    while ((line.closed ? Math.abs(j - i) < n : j + way >= 0 && j + way <= n) && holds(i, j + way)) j += way;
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
    const [p, q] = [middle[i] as V3, middle[Math.min(n, i + 1)] as V3];
    const mixed = (j: 0 | 1 | 2): number => p[j] + (q[j] - p[j]) * (s - i);
    const turn = snapYaw(heading[i] as number);
    // (an odd last one of a closed line stands off both the first and the one before it)
    const proud =
      line.closed && k > 0 && k === places.length - 1 && k % 2 === 0 ? 2 * PROUD : (k % 2) * PROUD;
    const off = rotateXZ(-l.mid.x, proud - l.mid.z, turn);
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

/** The piece that makes the thinnest line at a slope; of those alike, the one that reaches furthest. */
function thinnest(links: readonly Link[], flat: number, steep: number): Link {
  const step = ({ m }: Link): number => Math.min(m.length / flat, m.height / steep);
  const least = minOf(links.map((l) => bandOf(l, flat, steep)));
  return links
    .filter((l) => bandOf(l, flat, steep) <= least + ALIKE)
    .reduce((best, l) => (step(l) > step(best) ? l : best));
}
