/**
 * What the shape helpers share (arrange/assemblyRevolve.ts, assemblyLoft.ts; the design's §1.3, §1.6, §1.7): a face
 * outline, closed and made of straight stretches, laid with pieces so its seams close by construction. A course of a
 * round surface is a regular polygon of facets; a course of a loft is its outline's sides and its corner arcs' facets.
 * Pieces and their measured shapes only, never a kind of thing.
 *
 *   a stretch     its pieces turned to it (15° turns: a prop's turn snaps, a tile's must be a quarter turn), one drawn
 *                 side of each on the face line (the outer side for a face seen from outside, the inner for one seen
 *                 from inside), covering the stretch and reaching past each end by the joint overlap; past a corner
 *                 where the pieces' bodies lie beyond the face (an inner face's outside corner, an outer face's inside
 *                 one), further by the depth that corner needs, so the far side closes too; several pieces on one
 *                 stretch spread evenly, each overlapping the next by the joint overlap (a prop) or touching at its
 *                 module (a tile; at a square corner of tiles one stretch runs through, the next butts against it);
 *   no flicker    two of one piece overlapping in one plane (pieces in line on a stretch, a course over a course of the
 *                 same outline) are taken to flicker while util/tileGrid.ts TILE_GRID_ASSUMED.sameOverlapFlickers says
 *                 so: the later one stands arrange/fused.ts PROUD off that plane (fused.ts planeOffset, four planes);
 *                 different pieces whose tops would share a plane (a cap or a top over a course) likewise, while
 *                 TILE_GRID_ASSUMED.sharedPlaneFlickers says so.
 */
import { maxOf, minOf, pushAll } from "../util/lists";
import { rotateXZ, turnedHalfExtents } from "../util/turn";
import { colliderExtent, drawnSpan, jointOverlap, type SnapshotPieces } from "./assemblyFrame";
import { planeOffset, PROUD } from "./fused";
import { COVER } from "./jointsCover";
import { JOINT } from "./jointsShape";
import { headingOf } from "./path";
import { lengthwise, snapYaw, type ArrangePiece, type Placed, type XZ } from "./piece";

/** The overlap of a prop course over the one under it: the joint overlap across a horizontal joint (its height's). */
export const courseOverlap = (height: number): number =>
  Math.max(JOINT.overlapMin, JOINT.overlapShare * height);

/** The facet counts of a round course: they divide 24, so every facet turns by a multiple of 15°. */
export const FACET_COUNTS = [3, 4, 6, 8, 12, 24] as const;

/** A piece laid along a face: its own measures at the turn it is laid at along a stretch (drawn, from its centre). */
export interface Measured {
  readonly piece: ArrangePiece;
  readonly tile: boolean;
  /** The drawn length along its stretch, its depth across it, its height; its drawn bottom above its collider's. */
  readonly length: number;
  readonly depth: number;
  readonly height: number;
  readonly bottom: number;
  /** A tile's module along its stretch and across it (its collider's length and depth; tiles touch at them). */
  readonly module: number;
  readonly moduleDepth: number;
  /** The joint overlap between two of it in line (a tile: none, it touches). */
  readonly overlap: number;
  /**
   * From its measured ends (AssemblyPiece.ends; 0 for a piece not measured or a tile): how much narrower than its depth
   * its drawn shape is at its ends (a rounded or rough end: a corner reaches past by this much more), and how far under
   * its drawn top its measured ends' and sides' highest points lie (an uneven top: the course over it reaches down past
   * that much more).
   */
  readonly endShort: number;
  readonly topDip: number;
}

/** A course over another overlaps it by the course overlap, and past the dips in the top of the one under it. */
export const courseStep = (m: Measured): number =>
  m.height - Math.max(courseOverlap(m.height), m.topDip + JOINT.touch);

/** A prop in a row overlaps the one before by the joint overlap, and past their rounded ends; at least half of it shows. */
export const rowStep = (m: Measured): number => Math.max(m.length - m.overlap - m.endShort, m.length / 2);

/** A piece's measures laid along a stretch running east (its long side along it, as `lengthwise` lays it). */
export function measured(piece: ArrangePiece, snaps: SnapshotPieces): Measured {
  const module = lengthwise(piece);
  const tile = piece.measures.kind === "tile";
  // (a tile by its collider: tiles meet on the grid by it; a prop by its drawn shape)
  const span = (dir: readonly [number, number, number]): [number, number] => {
    if (!tile) return drawnSpan(module, dir, snaps);
    const e = colliderExtent(module, dir);
    return dir[1] === 1 ? [0, e] : [-e / 2, e / 2];
  };
  const [x0, x1] = span([1, 0, 0]);
  const [y0, y1] = span([0, 1, 0]);
  const [z0, z1] = span([0, 0, 1]);
  // its measured ends: the two along the stretch (its own E and W, or N and S when laid turned) and all four's tops
  const ends = tile ? undefined : snaps.snapshotOf(piece)?.ends;
  const turned = (module[0]?.yaw ?? 0) % 180 !== 0;
  const along = ends ? (turned ? [ends.N, ends.S] : [ends.E, ends.W]) : [];
  const short = along.map((e) => (e ? Math.max(0, z1 - z0 - (e.across[1] - e.across[0])) : 0));
  const highs = ends ? [ends.N, ends.E, ends.S, ends.W].flatMap((e) => (e ? [e.hi] : [])) : [];
  return {
    piece,
    tile,
    length: x1 - x0,
    depth: z1 - z0,
    height: y1 - y0,
    bottom: y0,
    module: colliderExtent(module, [1, 0, 0]),
    moduleDepth: colliderExtent(module, [0, 0, 1]),
    overlap: tile ? 0 : jointOverlap(module, [1, 0, 0], snaps),
    endShort: Math.max(0, maxOf(short)),
    topDip: highs.length > 0 ? Math.max(0, y1 - minOf(highs)) : 0,
  };
}

/** One straight stretch of a closed face outline, in order round it. */
export interface Stretch {
  readonly a: XZ;
  readonly b: XZ;
  /** The piece that lays it. */
  readonly m: Measured;
  /** Where another piece stands at its start or end (a kit's corner tile): its pieces reach that far past it, no more. */
  readonly before?: number;
  readonly after?: number;
  /** Tiles: whether this stretch runs through its square corners (else it butts against the stretches that do). */
  readonly through?: boolean;
  /** One of a rounded corner's facets, not a side. */
  readonly facet?: boolean;
  /** A side's place in the outline it was laid from (its side from point `side` to the next), to name it as written. */
  readonly side?: number;
}

/** Which drawn side of a piece lies on the face line, and which way its front looks (out of the outline or in). */
export interface FaceSide {
  readonly line: "outer" | "inner";
  readonly front: "out" | "in";
}

/** Two faces this near and parallel lie in one plane (the scene checks' coplanar band: jointsCover.ts COVER.flicker). */
export const FLICKER_BAND = COVER.flicker;

/** The signed area of a closed outline (positive when its points run anticlockwise seen from above: x east, z north). */
export function signedArea(points: readonly XZ[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i] as XZ;
    const q = points[(i + 1) % points.length] as XZ;
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
}

const unit = (dx: number, dz: number): XZ => {
  const l = Math.hypot(dx, dz);
  return l < 1e-12 ? [0, 0] : [dx / l, dz / l];
};

/** The outward normal of a stretch of an anticlockwise outline (its right-hand side). */
export const outwardOf = (a: XZ, b: XZ): XZ => {
  const [tx, tz] = unit(b[0] - a[0], b[1] - a[1]);
  return [tz, -tx];
};

/** The turn at each corner of an anticlockwise outline (radians, positive where it bends round the inside). */
export function cornerTurns(points: readonly XZ[]): number[] {
  return points.map((v, i) => {
    const p = points[(i + points.length - 1) % points.length] as XZ;
    const n = points[(i + 1) % points.length] as XZ;
    const a = Math.atan2(v[1] - p[1], v[0] - p[0]);
    const b = Math.atan2(n[1] - v[1], n[0] - v[0]);
    let d = b - a;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  });
}

/** Do the pieces' bodies lie beyond the face at a corner of this turn (an inner face's outside corner, an outer one's inside corner)? */
const bodyBeyond = (turn: number, side: FaceSide): boolean =>
  side.line === "inner" ? turn > 1e-9 : turn < -1e-9;

/**
 * How far a stretch's pieces reach past a corner of its face line (see the header): the joint overlap, and where the
 * pieces' bodies lie beyond the face at that corner, the depth the far side needs to meet there too.
 */
function reachPast(m: Measured, turn: number, side: FaceSide): number {
  const reach = m.overlap + m.endShort;
  if (!bodyBeyond(turn, side)) return reach;
  // (capped where a corner is so sharp its far side reaches on without end)
  return reach + Math.min(2 * m.depth, m.depth * Math.tan(Math.abs(turn) / 2));
}

/** A square corner (a quarter turn), where tiles meet by one stretch running through and the next butting on it. */
const square = (turn: number): boolean => Math.abs(Math.abs(turn) - Math.PI / 2) < 1e-6;

/**
 * How far each stretch's pieces reach before its start and past its end (negative: they start or stop short of it),
 * as layOutline lays them: see the header.
 */
export function endsOf(
  stretches: readonly Stretch[],
  side: FaceSide,
): Array<[before: number, after: number]> {
  const n = stretches.length;
  // (the turn from one stretch's direction to the next's: a corner's, whether or not another piece stands between)
  const angle = (s: Stretch): number => Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]);
  const turns = stretches.map((s, i) => {
    let d = angle(s) - angle(stretches[(i + n - 1) % n] as Stretch);
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  });
  return stretches.map((s, i) => {
    const turnA = turns[i] ?? 0;
    const turnB = turns[(i + 1) % n] ?? 0;
    // (a square corner of tiles: one stretch runs through it, covering the corner's square, the other butts against
    // it; `through` says which, else the stretch coming in runs through)
    const tileEnd = (turn: number, start: boolean): number => {
      const runs = s.through ?? !start;
      const beyond = bodyBeyond(turn, side);
      return runs ? (beyond ? s.m.moduleDepth : 0) : beyond ? 0 : -s.m.moduleDepth;
    };
    const before =
      s.before ?? (s.m.tile && square(turnA) ? tileEnd(turnA, true) : reachPast(s.m, turnA, side));
    const after =
      s.after ?? (s.m.tile && square(turnB) ? tileEnd(turnB, false) : reachPast(s.m, turnB, side));
    return [before, after];
  });
}

/** A stretch runs east-west or north-south (a tile may lie along it). */
export const onAxis = (s: Pick<Stretch, "a" | "b">): boolean =>
  Math.abs(s.b[0] - s.a[0]) < 1e-6 || Math.abs(s.b[1] - s.a[1]) < 1e-6;

/**
 * The pieces of one closed face outline (an anticlockwise list of stretches, each ending where the next begins) at
 * drawn bottom `y`: see the header. `row` is the plane parity of the course (planeOffset's row: 1 where the course
 * stands over one of the same outline it would share a plane with), `overlapFlickers` TILE_GRID_ASSUMED's
 * sameOverlapFlickers.
 */
export function layOutline(
  stretches: readonly Stretch[],
  y: number,
  side: FaceSide,
  snaps: SnapshotPieces,
  row: number,
  overlapFlickers: boolean,
): Placed[] {
  const out: Placed[] = [];
  const ends = endsOf(stretches, side);
  stretches.forEach((s, i) => {
    const [before, after] = ends[i] ?? [0, 0];
    pushAll(out, layStretch(s, y, side, snaps, before, after, row, overlapFlickers));
  });
  // neighbours round the outline overlap at one height, so their tops would share a plane where they overlap: while
  // one piece overlapped in one plane flickers, every other prop stands PROUD higher (an odd last one, twice that)
  if (!overlapFlickers) return out;
  return out.map((p, k) => {
    if (p.piece.measures.kind === "tile") return p;
    const lift = k === out.length - 1 && out.length % 2 === 1 && k > 0 ? 2 * PROUD : (k % 2) * PROUD;
    return lift === 0 ? p : { ...p, y: p.y + lift };
  });
}

/** One stretch's pieces (see the header): covering it from `before` short of its start to `after` past its end. */
function layStretch(
  s: Stretch,
  y: number,
  side: FaceSide,
  snaps: SnapshotPieces,
  before: number,
  after: number,
  row: number,
  overlapFlickers: boolean,
): Placed[] {
  const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
  if (len < 1e-9) return [];
  const [tx, tz] = unit(s.b[0] - s.a[0], s.b[1] - s.a[1]);
  const [nx, nz] = outwardOf(s.a, s.b);
  const module = lengthwise(s.m.piece)[0] as Placed;
  // (the heading read to a millionth of a degree first, so a stretch half way between two turns snaps the same way
  // in every course however its ends' arithmetic rounds)
  let yaw = snapYaw(Math.round((module.yaw + headingOf(tx, tz)) * 1e6) / 1e6);
  // its front (its own south) out of the outline or into it
  const front = rotateXZ(0, -1, yaw);
  const looks = front.x * nx + front.z * nz;
  if ((side.front === "out" && looks < -1e-6) || (side.front === "in" && looks > 1e-6))
    yaw = snapYaw(yaw + 180);
  const one: Placed = { piece: s.m.piece, x: 0, y: 0, z: 0, yaw };
  // (a tile lies on the face by its collider, so tiles laid on the grid meet on it; a prop by its drawn shape)
  const spanOf = (dx: number, dz: number): [number, number] => {
    if (!s.m.tile) return drawnSpan([one], [dx, 0, dz], snaps);
    const g = s.m.piece.variant.geom.size;
    const h = turnedHalfExtents(g.x, g.z, yaw);
    const r = Math.abs(dx) * h.x + Math.abs(dz) * h.z;
    return [-r, r];
  };
  const [t0, t1] = spanOf(tx, tz);
  const [n0, n1] = spanOf(nx, nz);
  const across = side.line === "outer" ? -n1 : -n0;
  const from = -before;
  const span = len + before + after;
  const along = t1 - t0;
  let count: number;
  let pitch: number;
  if (s.m.tile) {
    // (whole modules from the stretch's start; the caller fits its spans to them first, assemblyLoft.ts)
    pitch = s.m.module;
    count = Math.max(1, Math.round(span / pitch));
  } else {
    // (a piece no longer than its overlap still steps on by half itself)
    const step = Math.max(along - s.m.overlap - s.m.endShort, along / 2, 1e-3);
    count = span <= along + 1e-9 ? 1 : Math.ceil((span - along) / step - 1e-9) + 1;
    pitch = count > 1 ? (span - along) / (count - 1) : 0;
  }
  // a tile run starts at its start, module after module; a prop run's first and last pieces are flush with its ends
  const first = s.m.tile ? from + pitch / 2 : count === 1 ? from + span / 2 : from + along / 2;
  const shared = !s.m.tile && count > 1 && along - pitch > FLICKER_BAND && overlapFlickers;
  const out: Placed[] = [];
  for (let k = 0; k < count; k++) {
    const mid = first + k * pitch - (t0 + t1) / 2;
    const proud = planeOffset(row, shared ? k : 0) * (side.front === "out" ? 1 : -1);
    const off = across + proud;
    out.push({
      piece: s.m.piece,
      x: s.a[0] + tx * mid + nx * off,
      y: y - s.m.bottom,
      z: s.a[1] + tz * mid + nz * off,
      yaw,
    });
  }
  return out;
}

/**
 * The fewest facets (a count that divides 24) a round course of face radius `r` needs so one piece spans each facet,
 * reaching past both its corners as layOutline reaches; 24 when even that needs more (each facet then takes several).
 */
export function facetsFor(m: Measured, r: number, side: FaceSide): number {
  for (const n of FACET_COUNTS) {
    const half = Math.PI / n;
    const edge = 2 * r * Math.tan(half);
    const reach = reachPast(m, 2 * half, side);
    if (edge + 2 * reach <= m.length + 1e-9) return n;
  }
  return 24;
}

/** The corners of a regular polygon of `n` facets whose faces touch the circle of radius `r` about `c`, facet 0's middle at bearing `from` (a heading, degrees), anticlockwise. */
export function roundOutline(c: XZ, r: number, n: number, from: number): XZ[] {
  const corner = r / Math.cos(Math.PI / n);
  const out: XZ[] = [];
  // (headings turn clockwise seen from above; the outline runs the other way, anticlockwise)
  for (let j = 0; j < n; j++) {
    const p = rotateXZ(corner, 0, from + 180 / n - (j * 360) / n);
    out.push([c[0] + p.x, c[1] + p.z]);
  }
  return out;
}

/** The planes rule: does a course stand over one it would share a plane with (same outline to the flicker band)? */
export const sharesPlane = (a: number, b: number): boolean => Math.abs(a - b) < FLICKER_BAND;

export { PROUD };
