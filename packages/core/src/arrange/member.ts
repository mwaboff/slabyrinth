/**
 * A member made of several pieces end to end (a beam, a pole, a pipe, a rail: any long thing a stage lays as sections), read and seated on ONE AXIS (generator 8, `jointsClosed`; arrange/joints.ts rule 3):
 *
 *   axis      each piece's centreline from its measured side silhouette (palette/pieceSilhouettes.ts: the centre of its
 *             cross-section at the stations near each end), or, for a piece standing upright in the chain, from its
 *             drawn box (foot centre to top centre); with the cross-section's size at any distance along it;
 *   one axis  every section after the first is moved so its near end lies on the previous section's axis: a section is
 *             never moved off that line to make ends meet;
 *   anchor    the first section (the member's foot, where the stage fastened it to what holds it) never moves; closing
 *             a join moves the later sections toward the foot;
 *   overlap   the next section slides back along the axis into the previous one: by the joint overlap, and further where
 *             its near end is thicker than the previous section's far end, until that end is inside the previous
 *             section's cross-section (the outline never thickens from a thinner end into the next piece), but never by
 *             more than `MEMBER.swallow` of either section's length; a join that cannot be buried so keeps the joint
 *             overlap only and is reported (`stepped`);
 *   straight  where the next section's own axis leaves the line (its pieces are cut to another slope or turned) its far
 *             end stands off the axis: reported (`offAxis`), never hidden. Fewer, longer pieces of the same family are the
 *             stage's choice to make (the closer only reports).
 * Pieces whose shape is not measured are left where they are. A tile section is seated on the game's grid as its foot
 * stands on it, at the point on the overlapping side (`onGrid`); a prop keeps the fractions its seat needs.
 */
import { measuredPairGap, measuredShape, measuredSilhouette } from "../palette/pieceShape";
import { maxOf } from "../util/lists";
import { TILE_STEP_ACROSS, TILE_STEP_UP, tileGridNeighbours } from "../util/tileGrid";
import { rotateXZ, turnedHalfExtents } from "../util/turn";
import type { Placed } from "./piece";

export const MEMBER = {
  /** Two lines this near are one (tiles: the touch of the joint rules). */
  touch: 0.02,
  /** A section slides at most this share of its own or the previous section's length into the previous one. */
  swallow: 0.4,
  /** The share of a section's stations averaged for each end's centre. */
  endShare: 0.25,
  /** A prop's joint overlap: at least this (tiles), and this share of the smaller cross-section's width. */
  overlapMin: 0.05,
  overlapShare: 0.15,
  /** A cross-section is read as the largest within this of the point asked (tiles): a cut tip is no thinner end. */
  window: 0.15,
  /** A foot farther than this from every other piece of its element is detached from what holds it (tiles). */
  footReach: 0.1,
  /**
   * A prop section whose real surface stands at most this short of the previous one's slides on along its own axis to
   * touch it (tiles: one grid step up; sections cut to other slopes leave 0.14 to 0.18).
   */
  reach: 0.25,
  /**
   * The widest joint the closer seats (tiles): a section whose seating move is more than this plus its joint overlap
   * (the gap it closes, along the chain and across it together) stays where it was laid. One bound for every section,
   * whatever its length; the sections before it carry it no further than their own joints allowed, so its whole move
   * is the sum of its chain's joints' bounds. The smallest in 0.05 steps that seats the gaps the closer's own tests
   * lay (0.3 apart and stepped 0.2; 0.35 does not).
   */
  seatGap: 0.4,
} as const;

type V3 = [number, number, number];

/** A placed piece as the member rule reads it (a Placed's piece, or a placement's asset and collider). */
export interface MemberPose {
  readonly asset: string;
  readonly geom: { readonly size: { x: number; y: number; z: number } } & Parameters<typeof measuredShape>[1];
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

/** One section's axis in the part's frame: its two end centres and its cross-section (height, width) along it. */
export interface MemberAxis {
  readonly start: V3;
  readonly head: V3;
  readonly length: number;
  /** The cross-section `d` along the axis from `start` (clamped to the piece). */
  readonly sizeAt: (d: number) => { h: number; w: number };
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): number => Math.hypot(a[0], a[1], a[2]);

/** How far point `p` lies from the line through `a` along unit `d`. */
export const offLine = (p: V3, a: V3, d: V3): number => {
  const w = sub(p, a);
  return norm(sub(w, mul(d, dot(w, d))));
};

/**
 * A section's axis, its `start` the end nearer `toward` (the previous section's far end, or for the first section the
 * end away from the next one: give the next section's centre and `away`). Undefined for a piece never measured.
 */
export function memberAxis(
  p: MemberPose,
  toward: V3,
  away = false,
  // (the centreline fitted to the body's stations only, no height-less sliver at a cut end: see below)
  bodyOnly = false,
): MemberAxis | undefined {
  const s = measuredShape(p.asset, p.geom);
  if (!s) return undefined;
  const sil = measuredSilhouette(p.asset, p.geom);
  // (a piece taller than it is long stands upright in its chain: its axis is vertical)
  const v0 = s.visible;
  const upright = v0[4] - v0[1] > Math.max(v0[3] - v0[0], v0[5] - v0[2]);
  let ends: [V3, V3];
  let sizeAt: (along: number) => { h: number; w: number };
  let span: [number, number];
  if (upright || !sil) {
    // (upright, or no silhouette: foot centre to top centre of the drawn box)
    const v = s.visible;
    const mid = rotateXZ((v[0] + v[3]) / 2, (v[2] + v[5]) / 2, p.yaw);
    const base: V3 = [p.x + mid.x, p.y + v[1], p.z + mid.z];
    ends = [base, [base[0], p.y + v[4], base[2]]];
    span = [0, v[4] - v[1]];
    sizeAt = () => ({ h: v[3] - v[0], w: v[5] - v[2] });
  } else {
    const st = sil.stations
      .map((q, k) => (q ? { at: Math.min(sil.to, sil.from + k * sil.step), q } : null))
      .filter((q): q is { at: number; q: readonly [number, number, number, number] } => q !== null);
    if (st.length === 0) return undefined;
    const centre = (part: typeof st): V3 => {
      let [sa, sy, sx] = [0, 0, 0];
      for (const { at, q } of part) {
        sa += at;
        sy += (q[0] + q[1]) / 2;
        sx += (q[2] + q[3]) / 2;
      }
      const [along, y, across] = [sa / part.length, sy / part.length, sx / part.length];
      const [ox, oz] = sil.axis === "x" ? [along, across] : [across, along];
      const r = rotateXZ(ox, oz, p.yaw);
      return [p.x + r.x, p.y + y, p.z + r.z];
    };
    // the centreline through the two end quarters' centres, carried out to the piece's real ends; a station with no
    // height (a sliver where the mesh's end is cut or capped, read at one height) is no part of the body's centre: one
    // left in lifted or dropped an end quarter's centre, tilting a level beam's line (a stock roof beam's 0.25 cap
    // against its 0.06 tip: 0.02 a section, the sag a chain of them carried)
    // (only where asked: the makers' members, placed by box, still read every station, as their goldens were made)
    const body = bodyOnly ? st.filter((q) => q.q[0] - q.q[1] > MEMBER.touch) : st;
    const fit = body.length >= 2 ? body : st;
    const n = Math.max(1, Math.round(fit.length * MEMBER.endShare));
    const lo = fit.slice(0, n);
    const hi = fit.slice(-n);
    const meanAt = (part: typeof st): number => part.reduce((t, q) => t + q.at, 0) / part.length;
    const [c0, c1] = [centre(lo), centre(hi)];
    const [m0, m1] = [meanAt(lo), meanAt(hi)];
    span = [st[0]?.at ?? 0, st[st.length - 1]?.at ?? 0];
    const at = (along: number): V3 =>
      m1 - m0 < 1e-6 ? c0 : add(c0, mul(sub(c1, c0), (along - m0) / (m1 - m0)));
    ends = [at(span[0]), at(span[1])];
    // (the cross-section about a point: the largest within MEMBER.window of it, so a cut tip reads as the end it is)
    sizeAt = (along) => {
      const near = st.filter((q) => Math.abs(q.at - along) <= MEMBER.window);
      const pool =
        near.length > 0
          ? near
          : [st.reduce((b, q) => (Math.abs(q.at - along) < Math.abs(b.at - along) ? q : b))];
      return { h: maxOf(pool.map((q) => q.q[0] - q.q[1])), w: maxOf(pool.map((q) => q.q[3] - q.q[2])) };
    };
  }
  // the start is the end nearer `toward` (or farther, `away`)
  const near0 = norm(sub(ends[0], toward)) <= norm(sub(ends[1], toward));
  const first = near0 !== away;
  const [start, head] = first ? ends : [ends[1], ends[0]];
  const length = norm(sub(head, start));
  const [a0, a1] = first ? span : [span[1], span[0]];
  return {
    start,
    head,
    length,
    sizeAt: (d) => sizeAt(a0 + ((a1 - a0) * Math.max(0, Math.min(length, d))) / (length || 1)),
  };
}

/** A join of two consecutive sections as read: how it is off the axis, apart, stepped thicker, or fine. */
export interface MemberJoin {
  /** Its far end's distance from the previous section's axis (tiles: 0 on one line). */
  readonly offAxis: number;
  /** Its near end's distance from that axis. */
  readonly offset: number;
  /** Along the axis: positive a gap, negative an overlap. */
  readonly along: number;
  /** How much thicker its near end is than the previous section where that end lies (tiles; 0 buried). */
  readonly stepped: number;
}

/** Reads the join of section `b` after section `a` (the chain's previous one), or undefined when either is unmeasured. */
export function memberJoin(a: MemberPose, b: MemberPose, before?: MemberPose): MemberJoin | undefined {
  const cb: V3 = [b.x, b.y + b.geom.size.y / 2, b.z];
  const ax = memberAxis(a, before ? [before.x, before.y, before.z] : cb, before === undefined);
  if (!ax) return undefined;
  const bx = memberAxis(b, ax.head);
  if (!bx || ax.length < 1e-6) return undefined;
  const d = mul(sub(ax.head, ax.start), 1 / ax.length);
  const along = dot(sub(bx.start, ax.head), d);
  const sb = bx.sizeAt(0);
  // the previous section's cross-section where b's near end lies (past its head: nothing)
  const at = ax.length + along;
  const sa = at > ax.length + MEMBER.touch || at < 0 ? { h: 0, w: 0 } : ax.sizeAt(at);
  return {
    offAxis: offLine(bx.head, ax.start, d),
    offset: offLine(bx.start, ax.start, d),
    along,
    stepped: Math.max(0, sb.h - sa.h, sb.w - sa.w),
  };
}

/** What seating a member did, for the closer's report. */
export interface MemberReport {
  seated: number;
  /** Joins left with a section's far end off the line. */
  offAxis: number;
  /** Joins whose thicker near end could not be buried within MEMBER.swallow. */
  stepped: number;
}

/**
 * A seating move for a tile: its footprint's corner on the game's grid (half a tile across, a quarter up) as the
 * member's foot stands on it (at the foot's own remainder, so the realize net moves the member's tiles by one vector),
 * at the grid point on the overlapping side of the joint (back along the axis `d` into the previous section; on an
 * axis the member does not run along, the nearest point). A prop's move is its own (props keep fractions).
 */
function onGrid(p: Placed, move: V3, d: V3, foot: Placed): V3 {
  const g = p.piece.variant.geom;
  if (g.originAt !== "minCorner") return move;
  const cornerOf = (q: Placed): V3 => {
    const h = turnedHalfExtents(q.piece.variant.geom.size.x, q.piece.variant.geom.size.z, q.yaw);
    return [q.x - h.x, q.y, q.z - h.z];
  };
  const at = cornerOf(p);
  const corner: V3 = [at[0] + move[0], at[1] + move[1], at[2] + move[2]];
  const base = cornerOf(foot);
  const step = [TILE_STEP_ACROSS, TILE_STEP_UP, TILE_STEP_ACROSS] as const;
  const snapped = corner.map((v0, k) => {
    const s = step[k] ?? TILE_STEP_ACROSS;
    const r = (base[k] ?? 0) - Math.floor((base[k] ?? 0) / s) * s;
    const v = v0 - r;
    const pts = tileGridNeighbours(v, s).map((q) => q + r);
    const lo = pts[0] ?? v0;
    const hi = pts[pts.length - 1] ?? v0;
    const dk = d[k] ?? 0;
    if (Math.abs(dk) > MEMBER.touch) return dk > 0 ? lo : hi;
    return v0 - lo <= hi - v0 ? lo : hi;
  });
  return [
    move[0] + (snapped[0] ?? 0) - corner[0],
    move[1] + (snapped[1] ?? 0) - corner[1],
    move[2] + (snapped[2] ?? 0) - corner[2],
  ];
}

/**
 * The member's pieces in the stage's order, seated on one axis (see the header), and kept within the ends the stage
 * laid: where seating would carry the chain's far end out past where its last section stood (the joints overlapped
 * less than the stage laid them, so the chain grew), it is seated again with that growth shared out as extra overlap
 * at every joint (each within `MEMBER.swallow`), so a member never reaches past what it was laid between.
 */
export function seatOnAxis(pieces: readonly Placed[], report: MemberReport): Placed[] {
  const first = seatChain(pieces, { seated: 0, offAxis: 0, stepped: 0 }, 0);
  const a = pieces[0];
  const z = pieces[pieces.length - 1];
  const zSeated = first[first.length - 1];
  const joints = pieces.length - 1;
  if (a === undefined || z === undefined || zSeated === undefined || joints < 1) {
    return seatChain(pieces, report, 0);
  }
  const span: V3 = [z.x - a.x, z.y - a.y, z.z - a.z];
  const len = Math.hypot(span[0], span[1], span[2]);
  const growth =
    len < 1e-6 ? 0 : dot([zSeated.x - z.x, zSeated.y - z.y, zSeated.z - z.z], mul(span, 1 / len));
  return seatChain(pieces, report, growth > MEMBER.touch ? growth / joints : 0);
}

/**
 * A member's sections read as one run, as laid: the foot's measured axis (its start the end away from the second
 * section), every later section's measured axis (its start the end nearer the foot's), and the run's line: from the
 * foot's start to the last section's start, the line the sections were laid along. Read on it: how far each later
 * section's start stands off the line (`off`), and how far each section's far end, the foot's included, leaves the
 * line's direction from its own start (`turn`: a section lying across the run, or a level section in a rising run).
 * Both are a section's own, so a long straight run reads as straight as a short one: a reading against the foot's own
 * axis grew with the distance from the foot (its residual tilt, 0.03 at the eighth of eight beams). The line is never
 * read from a section's measured centreline, which carries its tilt down the chain. Undefined when a section's shape
 * is not measured or there is no second section. The closer (seatByMeasure) and the checks (memberBreaks oneLine)
 * read a member placed by measure through this one reading.
 */
export function runLine(
  poses: readonly MemberPose[],
): { foot: MemberAxis; axes: MemberAxis[]; off: number[]; turn: number[]; d: V3 } | undefined {
  const [first, second] = poses;
  if (!first || !second) return undefined;
  const foot = memberAxis(first, [second.x, second.y + second.geom.size.y / 2, second.z], true, true);
  if (!foot || foot.length < 1e-6) return undefined;
  const axes: MemberAxis[] = [];
  for (const p of poses.slice(1)) {
    const bx = memberAxis(p, foot.start, false, true);
    if (!bx || bx.length < 1e-6) return undefined;
    axes.push(bx);
  }
  const own = mul(sub(foot.head, foot.start), 1 / foot.length);
  const last = axes[axes.length - 1];
  const laid = last ? sub(last.start, foot.start) : own;
  const n = norm(laid);
  const d = n < 1e-6 ? own : mul(laid, 1 / n);
  return {
    foot,
    axes,
    off: axes.map((bx) => offLine(bx.start, foot.start, d)),
    turn: [foot, ...axes].map((bx) => offLine(bx.head, bx.start, d)),
    d,
  };
}

/**
 * How a stage placed a member's sections: by their boxes (a maker's: positions approximate, so chaining from the foot
 * is the repair and the far end is meant to move: `seatOnAxis`), or by their measured shapes (an assembly's expander
 * joins them on measured extents with the joint overlap, so where a section stands is the author's intent and the
 * closer is a safety net: `seatByMeasure`).
 */
export type SectionsPlaced = "box" | "measure";

/**
 * A member placed by measure, seated as a whole or not at all. The foot (the first section) stays. The chain's line runs
 * from the foot's near end to the last section's, as laid (runLine); the sections are one chain only when none turns
 * off its direction (by more than MEMBER.touch) and every near end lies within MEMBER.seatGap of it. Each later section is brought onto that line (its only move
 * off it is that correction) and back along it until its near end lies in the previous section's far end by the joint
 * overlap (a section that already overlaps that much keeps its place along the line; never moved outward). Every
 * section's whole move from where it was laid must be within MEMBER.seatGap and its joint overlap; if any would be
 * more, or the sections are not one chain, nothing moves (`offAxis` counts it) and the checks report the open joint
 * (verify_member_broken). The line is never read from a section's measured centreline: chaining each section on the
 * previous one's measured end carried that centreline's small tilt into the next, a sag of about 0.02 a joint.
 */
export function seatByMeasure(pieces: readonly Placed[], report: MemberReport): Placed[] {
  const foot = pieces[0];
  const pose = (p: Placed): MemberPose => ({
    asset: p.piece.variant.wanted,
    geom: p.piece.variant.geom,
    x: p.x,
    y: p.y,
    z: p.z,
    yaw: p.yaw,
  });
  const run = runLine(pieces.map(pose));
  if (!foot || !run) return [...pieces];
  // not one chain (a section turned off the run's line, or its near end beyond MEMBER.seatGap of it): nothing moves
  if (run.turn.some((t) => t > MEMBER.touch) || run.off.some((o) => o > MEMBER.seatGap + 1e-9)) {
    report.offAxis++;
    return [...pieces];
  }
  const { foot: ax0, axes, d } = run;
  const at = (v: V3): number => dot(sub(v, ax0.start), d);
  const onLine = (t: number): V3 => add(ax0.start, mul(d, t));
  const out: Placed[] = [foot];
  let headT = at(ax0.head);
  let prevWidth = ax0.sizeAt(ax0.length).w;
  let prevTile = foot.piece.variant.geom.originAt === "minCorner";
  let moved = 0;
  for (const [k, q] of pieces.slice(1).entries()) {
    const bx = axes[k];
    if (!bx) return [...pieces];
    const tile = q.piece.variant.geom.originAt === "minCorner";
    const overlap =
      tile && prevTile
        ? 0
        : Math.max(MEMBER.overlapMin, MEMBER.overlapShare * Math.min(bx.sizeAt(0).w, prevWidth));
    const laidT = at(bx.start);
    const t = laidT <= headT - overlap + MEMBER.touch ? laidT : headT - overlap;
    const move = onGrid(q, sub(onLine(t), bx.start), d, foot);
    if (Math.hypot(move[0], move[1], move[2]) > MEMBER.seatGap + overlap + 1e-9) {
      report.offAxis++;
      return [...pieces];
    }
    if (Math.hypot(move[0], move[1], move[2]) > 1e-9) moved++;
    out.push({ ...q, x: q.x + move[0], y: q.y + move[1], z: q.z + move[2] });
    headT = at(add(bx.head, move));
    prevWidth = bx.sizeAt(bx.length).w;
    prevTile = tile;
  }
  report.seated += moved;
  return out;
}

/** One seating pass, each joint overlapping by `extra` more than it must. */
function seatChain(pieces: readonly Placed[], report: MemberReport, extra: number): Placed[] {
  const out: Placed[] = [];
  let shift: V3 = [0, 0, 0];
  const pose = (p: Placed): MemberPose => ({
    asset: p.piece.variant.wanted,
    geom: p.piece.variant.geom,
    x: p.x,
    y: p.y,
    z: p.z,
    yaw: p.yaw,
  });
  pieces.forEach((q, k) => {
    const p: Placed = shift.some((v) => v !== 0)
      ? { ...q, x: q.x + shift[0], y: q.y + shift[1], z: q.z + shift[2] }
      : q;
    const prev = out[k - 1];
    out.push(p);
    if (!prev) return;
    const before = out[k - 2];
    const cp: V3 = [p.x, p.y + p.piece.variant.geom.size.y / 2, p.z];
    const ax = memberAxis(pose(prev), before ? [before.x, before.y, before.z] : cp, before === undefined);
    const bx = ax ? memberAxis(pose(p), ax.head) : undefined;
    if (!ax || !bx || ax.length < 1e-6 || bx.length < 1e-6) return;
    const d = mul(sub(ax.head, ax.start), 1 / ax.length);
    // how far back into the previous section the near end must go: the joint overlap, and until it is buried
    const sb = bx.sizeAt(0);
    const cap = MEMBER.swallow * Math.min(ax.length, bx.length);
    // two tiles end to end close by touching on their module (the design's §1.6 rule 1); props overlap
    const tiles =
      p.piece.variant.geom.originAt === "minCorner" && prev.piece.variant.geom.originAt === "minCorner";
    const overlap = tiles
      ? 0
      : Math.max(MEMBER.overlapMin, MEMBER.overlapShare * Math.min(sb.w, ax.sizeAt(ax.length).w));
    const base = Math.min(cap, extra + overlap);
    let slide = base;
    while (slide <= cap) {
      const sa = ax.sizeAt(ax.length - slide);
      if (sa.h >= sb.h - MEMBER.touch && sa.w >= sb.w - MEMBER.touch) break;
      slide += MEMBER.touch;
    }
    // (not buried within the cap: the joint overlap only, and the step reported)
    if (slide > cap) {
      slide = Math.min(base, cap);
      report.stepped++;
    }
    const target = add(ax.head, mul(d, -slide));
    const was = memberJoin(pose(prev), pose(p), before ? pose(before) : undefined);
    // already on the line and buried as far as it must be: unchanged
    if (was && was.offset <= MEMBER.touch && was.along <= -slide + MEMBER.touch && was.along >= -cap) return;
    let move = onGrid(p, sub(target, bx.start), d, out[0] ?? p);
    // seated on the axis, a prop cut to another slope (its far end leaves the line) whose real surface still stands
    // short of the previous section's slides on along its own axis toward it until they touch, by at most
    // MEMBER.reach; a tile cannot
    const own = mul(sub(bx.start, bx.head), 1 / bx.length);
    if (
      p.piece.variant.geom.originAt !== "minCorner" &&
      offLine(add(bx.head, move), ax.start, d) > MEMBER.touch
    ) {
      // (once: the gap read along the shortest way is at most the slide along the axis that closes it)
      const q = { ...p, x: p.x + move[0], y: p.y + move[1], z: p.z + move[2] };
      const g = pairGap(prev, q);
      if (g.measured && g.gap > MEMBER.touch && g.gap <= MEMBER.reach) move = add(move, mul(own, g.gap));
    }
    // a section is never seated across more than the joint it closes (MEMBER.seatGap and the joint's overlap): one that
    // would (laid on another line, a deliberate rise, far from its neighbour's end) is no section of this chain to
    // seat; it stays where it was laid, the chain goes on from it as laid, and its open joint is the checks' to report
    // (verify_member_broken)
    const total = add(shift, move);
    if (Math.hypot(move[0], move[1], move[2]) > MEMBER.seatGap + slide + 1e-9) {
      out[k] = q;
      shift = [0, 0, 0];
      report.offAxis++;
      return;
    }
    out[k] = { ...p, x: p.x + move[0], y: p.y + move[1], z: p.z + move[2] };
    shift = total;
    report.seated++;
    const moved = add(bx.head, move);
    if (offLine(moved, ax.start, d) > MEMBER.touch) report.offAxis++;
  });
  return out;
}

/**
 * The real gap between two sections (palette/pieceShape.ts measuredPairGap, out to MEMBER.reach), kept by their assets,
 * turns and the second's place relative to the first: a member a build lays again (another seed, another copy of the
 * thing) is read once.
 */
function pairGap(a: Placed, b: Placed): ReturnType<typeof measuredPairGap> {
  const r = (v: number): string => v.toFixed(4);
  const key = `${a.piece.variant.wanted} ${String(a.yaw)} ${b.piece.variant.wanted} ${String(b.yaw)} ${r(b.x - a.x)} ${r(b.y - a.y)} ${r(b.z - a.z)}`;
  let g = PAIR_GAPS.get(key);
  if (!g) {
    if (PAIR_GAPS.size >= 4096) PAIR_GAPS.clear();
    PAIR_GAPS.set(key, (g = measuredPairGap(placedOf(a), placedOf(b), MEMBER.reach, MEMBER.touch)));
  }
  return g;
}
const PAIR_GAPS = new Map<string, ReturnType<typeof measuredPairGap>>();

/** A placed piece as the silhouette gap reads it. */
const placedOf = (p: Placed) => ({
  asset: p.piece.variant.wanted,
  geom: p.piece.variant.geom,
  pose: { turn: p.yaw, at: { x: p.x, y: p.y, z: p.z } },
});
