/**
 * The shared joint closer (generator 8, `jointsClosed`; the general rules of the design's §1.6): every stage that lays a
 * surface or a member declares its parts (each piece's `group`: its part's path and role) and passes them through here,
 * so a joint is closed the same way whatever the thing is. It works on pieces and their measured shapes only
 * (palette/pieceShapes.ts: where a piece's drawn shape really ends; palette/kits.ts: which piece of a kit closes which
 * joint), never on a kind of thing, and it adds or moves a piece only where a measured joint is open: a part whose
 * joints already close is returned unchanged.
 *
 *   member   (rule 3) each piece is seated on the previous one's measured end, not its box: where the two pieces'
 *            drawn ends do not meet (along the chain more than `JOINT.touch` apart, or at heights that do not overlap),
 *            the later piece and every one after it move so its end lies in the earlier one's by the joint overlap,
 *            at that end's height;
 *   surface  (rule 1, a) a hole in a run (two pieces of the part in line, the gap between them filled by nothing) is
 *            filled with the kit's own shorter surface pieces of the same height, end to end, where they fit it to
 *            `JOINT.touch`;
 *            (rule 2, a) a slit between a course and the one under it (a piece of the part over another, their drawn
 *            faces apart) is closed with the kit's joint piece for that joint's shape (palette/kits.ts jointBetween),
 *            laid at the fit the kit table lists (sunk as it lists), when the piece's drawn shape then reaches from the
 *            lower course's top to the upper course's foot, to `JOINT.touch` (further, it would stand into the course
 *            over it with faces in one plane: it would flicker).
 * A joint no rule closes is left as it is: the build's checks find it with the same readings (`memberBreaks`,
 * `surfaceGaps`; compile/verify/joints.ts). What the closer did is counted (`JointReport`).
 *
 * Tiles stay on the game's grid: a closed joint's tile is laid where the kit table's fit (on the grid) or the run's own
 * pitch puts it, and the realize net (compile/realize/tileGrid.ts) moves a part's tiles by one vector after.
 */
import type { PaletteVariant } from "../contracts/compiler";
import { jointBetween, kitOf, measuredKit, type CourseShape } from "../palette/kits";
import type { MeasuredShape } from "../palette/measured";
import { measuredShape } from "../palette/pieceShape";
import { maxOf, minOf } from "../util/lists";
import { rotateXZ } from "../util/turn";
import { MEMBER, memberJoin, seatOnAxis, type MemberReport } from "./member";
import { snapYaw, type ArrangePiece, type Placed } from "./piece";

export const JOINT = {
  /** Two drawn ends this near meet (tiles: the touch of the joint rules). */
  touch: 0.02,
  /** A prop's joint overlap: at least this (tiles) ... */
  overlapMin: 0.05,
  /** ... and this share of the smaller piece's extent across the joint. */
  overlapShare: 0.15,
  /** Two pieces further apart than this beyond their own reach are not neighbours along a chain or a run (tiles). */
  reach: 2.5,
  /** A slit between courses up to this tall is a course joint (taller: two things, not a joint). */
  slit: 1,
} as const;

/** What the closer did to one set of parts. */
export interface JointReport extends MemberReport {
  /** Pieces added: kit fillers in run holes and kit joint pieces in course slits. */
  added: number;
  /** Joints found open that no rule closed (the checks report them). */
  open: number;
}

export const noJointReport = (): JointReport => ({ seated: 0, added: 0, open: 0, offAxis: 0, stepped: 0 });

/** A piece of a kit by its asset id, as the calling stage can supply it (its palettes), or null. */
export type PieceByAsset = (asset: string) => ArrangePiece | null;

/**
 * A piece where it stands, in any frame whose y is up: its asset and collider, its collider's footprint centre (x, z),
 * its bottom (y) and its turn clockwise seen from above. The closer reads placed pieces so; verify reads placements so.
 */
export interface Pose {
  readonly asset: string;
  readonly geom: PaletteVariant["geom"];
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

const poseOf = (p: Placed): Pose => ({
  asset: p.piece.variant.wanted,
  geom: p.piece.variant.geom,
  x: p.x,
  y: p.y,
  z: p.z,
  yaw: p.yaw,
});

type Side = "N" | "E" | "S" | "W";
type Box = { min: [number, number, number]; max: [number, number, number] };

const shapeOf = (p: Pose): MeasuredShape | undefined => measuredShape(p.asset, p.geom);

/** The drawn box of a piece (its measured box turned by its yaw; else its collider's). */
function drawnBox(p: Pose): Box {
  const s = shapeOf(p);
  const g = p.geom.size;
  const v = s?.visible ?? [-g.x / 2, 0, -g.z / 2, g.x / 2, g.y, g.z / 2];
  const xs: number[] = [];
  const zs: number[] = [];
  for (const x of [v[0], v[3]])
    for (const z of [v[2], v[5]]) {
      const r = rotateXZ(x, z, p.yaw);
      xs.push(r.x + p.x);
      zs.push(r.z + p.z);
    }
  return {
    min: [minOf(xs), p.y + v[1], minOf(zs)],
    max: [maxOf(xs), p.y + v[4], maxOf(zs)],
  };
}

/**
 * Boxes filed by the whole tiles their plan covers, so a search asks only the boxes near it: `near(x0, z0, x1, z1)`
 * gives, in index order, every box whose plan meets that rectangle (and maybe a few beside it).
 */
function planIndex(boxes: readonly Box[]): (x0: number, z0: number, x1: number, z1: number) => number[] {
  const cells = new Map<string, number[]>();
  const key = (u: number, v: number): string => `${String(u)},${String(v)}`;
  boxes.forEach((b, i) => {
    for (let u = Math.floor(b.min[0]); u <= Math.floor(b.max[0]); u++)
      for (let v = Math.floor(b.min[2]); v <= Math.floor(b.max[2]); v++) {
        const l = cells.get(key(u, v));
        if (l) l.push(i);
        else cells.set(key(u, v), [i]);
      }
  });
  return (x0, z0, x1, z1) => {
    const found = new Set<number>();
    for (let u = Math.floor(x0); u <= Math.floor(x1); u++)
      for (let v = Math.floor(z0); v <= Math.floor(z1); v++)
        for (const i of cells.get(key(u, v)) ?? []) found.add(i);
    return [...found].sort((a, b) => a - b);
  };
}

/** The own side of a piece turned `yaw` that faces the direction (dx, dz). */
function sideFacing(yaw: number, dx: number, dz: number): Side {
  const own = rotateXZ(dx, dz, -yaw);
  return Math.abs(own.x) >= Math.abs(own.z) ? (own.x >= 0 ? "E" : "W") : own.z >= 0 ? "N" : "S";
}

/**
 * Where a piece's drawn shape ends on its side facing (dx, dz): the middle of that end (its height the middle of the
 * end's lowest and highest point), the end's height range and its extent across. Undefined for a piece never measured.
 */
function endOf(
  p: Pose,
  dx: number,
  dz: number,
): { x: number; y: number; z: number; lo: number; hi: number; across: number } | undefined {
  const s = shapeOf(p);
  if (!s) return undefined;
  const side = sideFacing(p.yaw, dx, dz);
  const [lo, hi, from, to] = s.ends[side];
  const v = s.visible;
  const mid = (from + to) / 2;
  const [ox, oz] =
    side === "E" ? [v[3], mid] : side === "W" ? [v[0], mid] : side === "N" ? [mid, v[5]] : [mid, v[2]];
  const r = rotateXZ(ox, oz, p.yaw);
  return {
    x: p.x + r.x,
    y: p.y + (lo + hi) / 2,
    z: p.z + r.z,
    lo: p.y + lo,
    hi: p.y + hi,
    across: to - from,
  };
}

/** A piece's longest drawn side seen from above. */
function extentOf(p: Pose): number {
  const b = drawnBox(p);
  return Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]);
}

/**
 * How the measured ends of two consecutive pieces of a member meet: the move that seats `b`'s end in `a`'s (along the
 * chain by the joint overlap, up to that end's height), and the gap they leave now (the larger of the gap along the
 * chain and the height between the two ends' ranges; 0 when they meet). Undefined when they are not neighbours or
 * either is not measured.
 */
export function memberJoint(
  a: Pose,
  b: Pose,
): { gap: number; move: readonly [number, number, number] } | undefined {
  const ux = b.x - a.x;
  const uz = b.z - a.z;
  const len = Math.hypot(ux, uz);
  if (len < 1e-6 || len > JOINT.reach + Math.max(extentOf(a), extentOf(b))) return undefined;
  const [nx, nz] = [ux / len, uz / len];
  const ea = endOf(a, nx, nz);
  const eb = endOf(b, -nx, -nz);
  if (!ea || !eb) return undefined;
  const along = (eb.x - ea.x) * nx + (eb.z - ea.z) * nz;
  const apart = Math.max(eb.lo - ea.hi, ea.lo - eb.hi, 0);
  const meets = along <= JOINT.touch && eb.lo < ea.hi - JOINT.touch && ea.lo < eb.hi - JOINT.touch;
  const overlap = Math.max(JOINT.overlapMin, JOINT.overlapShare * Math.min(ea.across, eb.across));
  const d = -(along + overlap);
  return { gap: meets ? 0 : Math.max(along, apart, JOINT.touch + 1e-9), move: [nx * d, ea.y - eb.y, nz * d] };
}

/** What is wrong with a member's join: its sections apart, off one line, or stepped thicker without being buried. */
export type MemberFault = "apart" | "off axis" | "stepped";

/**
 * The consecutive pieces of a member that do not read as one: apart along the axis (the gap), off the previous
 * section's line (how far its far end stands off), or thicker at its near end than the previous section where it
 * meets it (by how much); read on one axis (arrange/member.ts), as the closer seats them (compile/verify/joints.ts).
 */
export function memberBreaks(
  poses: readonly Pose[],
): Array<{ i: number; j: number; gap: number; fault: MemberFault }> {
  const out: Array<{ i: number; j: number; gap: number; fault: MemberFault }> = [];
  for (let k = 1; k < poses.length; k++) {
    const a = poses[k - 1];
    const b = poses[k];
    const m = a && b ? memberJoin(a, b, poses[k - 2]) : undefined;
    if (!m) continue;
    const t = MEMBER.touch;
    if (m.along > t) out.push({ i: k - 1, j: k, gap: m.along, fault: "apart" });
    else if (Math.max(m.offset, m.offAxis) > t)
      out.push({ i: k - 1, j: k, gap: Math.max(m.offset, m.offAxis), fault: "off axis" });
    else if (m.stepped > t) out.push({ i: k - 1, j: k, gap: m.stepped, fault: "stepped" });
  }
  return out;
}

/** Rule 3 over a member's pieces, in the order the stage laid them: one axis, its foot kept (arrange/member.ts). */
export function seatMember(pieces: readonly Placed[], report: JointReport): Placed[] {
  return seatOnAxis(pieces, report);
}

/** The joint shape a course over a surface piece closes, by the piece's measured outline. */
function courseShape(s: MeasuredShape): CourseShape | null {
  if (s.outline === "straight") return "straight";
  if (s.outline === "corner") return "outer";
  if (s.outline === "curve") return "curve";
  return null;
}

/** An open joint of a surface: a slit under a course (`i` under `j`) or a hole in a run beyond `i`'s end toward `j`. */
export interface SurfaceGap {
  readonly kind: "slit" | "hole";
  readonly i: number;
  readonly j: number;
  /** Its size (tiles): the slit's height, the hole's length between the run's end and the next piece. */
  readonly gap: number;
  /** For a hole: where the run's end is and which way it runs (to lay a filler from). */
  readonly end?: { readonly x: number; readonly z: number; readonly ux: number; readonly uz: number };
}

/**
 * The open joints of a surface's pieces (see the header): for each piece, the lowest piece of the surface over its
 * top with a slit between them, and, along a straight piece's run, the nearest piece of the surface beyond either end
 * at its heights, with a hole between them. Each joint once.
 */
export function surfaceGaps(poses: readonly Pose[]): SurfaceGap[] {
  const out: SurfaceGap[] = [];
  const boxes = poses.map(drawnBox);
  const seen = new Set<string>();
  const near = planIndex(boxes);
  poses.forEach((a, i) => {
    const sa = shapeOf(a);
    const ba = boxes[i];
    if (!sa || !ba || ((a.yaw % 90) + 90) % 90 !== 0) return;
    let over: { j: number; slit: number } | null = null;
    // (only the boxes over its plan can lie over it or fill its slit)
    const above = near(ba.min[0], ba.min[2], ba.max[0], ba.max[2]);
    above.forEach((j) => {
      const bb = boxes[j];
      if (j === i || !bb) return;
      const ox = Math.min(ba.max[0], bb.max[0]) - Math.max(ba.min[0], bb.min[0]);
      const oz = Math.min(ba.max[2], bb.max[2]) - Math.max(ba.min[2], bb.min[2]);
      const small = Math.min(
        (ba.max[0] - ba.min[0]) * (ba.max[2] - ba.min[2]),
        (bb.max[0] - bb.min[0]) * (bb.max[2] - bb.min[2]),
      );
      if (ox <= 0 || oz <= 0 || ox * oz < 0.5 * small) return;
      const slit = bb.min[1] - ba.max[1];
      if (slit < -JOINT.touch) return;
      if (!over || slit < over.slit) over = { j, slit };
    });
    const o = over as { j: number; slit: number } | null;
    // (a piece of the surface standing in the slit over most of the course's top, from its top to the next course's
    // foot, closes it: a joint piece)
    const foot = o ? ba.max[1] + o.slit : 0;
    const area = (ba.max[0] - ba.min[0]) * (ba.max[2] - ba.min[2]);
    const filled = (k: number): boolean => {
      const kb = boxes[k];
      if (!kb || k === i || !o || k === o.j) return false;
      const ox = Math.min(ba.max[0], kb.max[0]) - Math.max(ba.min[0], kb.min[0]);
      const oz = Math.min(ba.max[2], kb.max[2]) - Math.max(ba.min[2], kb.min[2]);
      return (
        ox > 0 &&
        oz > 0 &&
        ox * oz >= 0.5 * area &&
        kb.min[1] <= ba.max[1] + JOINT.touch &&
        kb.max[1] >= foot - JOINT.touch
      );
    };
    if (o && o.slit > JOINT.touch && o.slit <= JOINT.slit && !above.some((k) => filled(k)))
      out.push({ kind: "slit", i, j: o.j, gap: o.slit });
    if (sa.outline !== "straight") return;
    const g = a.geom.size;
    const alongX = g.x >= g.z;
    const half = (alongX ? g.x : g.z) / 2;
    for (const sign of [1, -1]) {
      const own = alongX ? rotateXZ(sign, 0, a.yaw) : rotateXZ(0, sign, a.yaw);
      const [ux, uz] = [Math.round(own.x), Math.round(own.z)];
      // (from the collider's end, where a piece laid on the run's pitch would start)
      const ex = a.x + ux * half;
      const ez = a.z + uz * half;
      let hole: { gap: number; j: number } | null = null;
      // (a box on the line within reach of the end meets the square of that reach about it)
      near(ex - JOINT.reach, ez - JOINT.reach, ex + JOINT.reach, ez + JOINT.reach).forEach((j) => {
        const bb = boxes[j];
        if (j === i || !bb) return;
        if (bb.max[1] < ba.min[1] + JOINT.touch || bb.min[1] > ba.max[1] - JOINT.touch) return;
        const onLine =
          ux !== 0
            ? ez > bb.min[2] + JOINT.touch && ez < bb.max[2] - JOINT.touch
            : ex > bb.min[0] + JOINT.touch && ex < bb.max[0] - JOINT.touch;
        const near =
          ux > 0 ? bb.min[0] - ex : ux < 0 ? ex - bb.max[0] : uz > 0 ? bb.min[2] - ez : ez - bb.max[2];
        if (!onLine || near < -JOINT.touch || near > JOINT.reach) return;
        if (!hole || near < hole.gap) hole = { gap: near, j };
      });
      const h = hole as { gap: number; j: number } | null;
      if (!h || h.gap <= JOINT.touch) continue;
      const pair = `${String(Math.min(i, h.j))},${String(Math.max(i, h.j))}`;
      if (seen.has(pair)) continue;
      seen.add(pair);
      out.push({ kind: "hole", i, j: h.j, gap: h.gap, end: { x: ex, z: ez, ux, uz } });
    }
  });
  return out;
}

/**
 * Rules 1a and 2a over one surface part (see the header): the part's pieces and the ones added to fill its run holes
 * and close its course slits, from the kit of the pieces each joint is on. `pieceFor` supplies a kit's piece by asset.
 */
export function closeSurface(
  pieces: readonly Placed[],
  pieceFor: PieceByAsset,
  report: JointReport,
): Placed[] {
  const added: Placed[] = [];
  const group = pieces[0]?.group;
  const withGroup = (p: Placed): Placed => (group ? { ...p, group } : p);
  for (const gap of surfaceGaps(pieces.map(poseOf))) {
    const a = pieces[gap.i];
    const b = pieces[gap.j];
    if (!a || !b) continue;
    const laid = gap.kind === "slit" ? courseJoint(a, b, pieceFor) : runFill(a, gap, pieceFor);
    if (laid.length === 0) {
      report.open++;
      continue;
    }
    for (const p of laid) added.push(withGroup(p));
    report.added += laid.length;
  }
  return [...pieces, ...added];
}

/** The kit's joint piece that fills the slit between `a` and the course `b` over it, at its listed fit. */
function courseJoint(a: Placed, b: Placed, pieceFor: PieceByAsset): Placed[] {
  const sa = shapeOf(poseOf(a));
  const sb = shapeOf(poseOf(b));
  const shape = sa ? courseShape(sa) : null;
  const fits = shape ? jointBetween(a.piece.variant.wanted, b.piece.variant.wanted, shape) : undefined;
  if (!sa || !sb) return [];
  const top = a.y + sa.visible[4];
  const under = b.y + sb.visible[1];
  for (const fit of fits ?? []) {
    const piece = pieceFor(fit.piece);
    const m = piece ? measuredShape(piece.variant.wanted, piece.variant.geom) : undefined;
    if (!piece || !m) continue;
    // laid where the kit table lists it (sunk into the course under it by its `sunk`), its drawn shape must reach from
    // that course's top to the next course's foot, and stop there (further into it, its faces would lie in that
    // course's and flicker)
    const foot = a.y + fit.offset[1] + m.visible[1];
    const head = foot + m.visible[4] - m.visible[1];
    if (foot > top + JOINT.touch || Math.abs(head - under) > JOINT.touch) continue;
    const r = rotateXZ(fit.offset[0], fit.offset[2], a.yaw);
    return [{ piece, x: a.x + r.x, y: a.y + fit.offset[1], z: a.z + r.z, yaw: snapYaw(a.yaw + fit.turn) }];
  }
  return [];
}

/**
 * The kit's own shorter surface pieces of `a`'s height that fill a run's hole, longest first, end to end from the run's
 * end, to JOINT.touch; none when they cannot (no kit, no shorter piece, or a remainder).
 */
function runFill(a: Placed, gap: SurfaceGap, pieceFor: PieceByAsset): Placed[] {
  const kit = kitOf(a.piece.variant.wanted);
  const k = kit === undefined ? undefined : measuredKit(kit);
  if (!k || k.leaf || !gap.end) return [];
  const height = a.piece.variant.geom.size.y;
  const pool = k.surfaces.straight
    .map((id) => pieceFor(id))
    .filter((p): p is ArrangePiece => p !== null && Math.abs(p.variant.geom.size.y - height) <= JOINT.touch)
    .filter((p) => p.variant.geom.size.x >= p.variant.geom.size.z)
    .sort(
      (p, q) =>
        q.variant.geom.size.x - p.variant.geom.size.x || (p.variant.wanted < q.variant.wanted ? -1 : 1),
    );
  const fill: ArrangePiece[] = [];
  let left = gap.gap;
  while (left > JOINT.touch) {
    const p = pool.find((q) => q.variant.geom.size.x <= left + JOINT.touch);
    if (!p) return [];
    fill.push(p);
    left -= p.variant.geom.size.x;
  }
  const { x, z, ux, uz } = gap.end;
  const g = a.piece.variant.geom.size;
  // (the filler's own x along the run)
  const yaw = snapYaw(g.x >= g.z ? a.yaw : a.yaw - 90);
  let at = 0;
  return fill.map((piece) => {
    const len = piece.variant.geom.size.x;
    const p: Placed = { piece, x: x + ux * (at + len / 2), y: a.y, z: z + uz * (at + len / 2), yaw };
    at += len;
    return p;
  });
}

/**
 * Every declared part through the closer, in the order given: members seated on measured ends, surfaces' holes and
 * slits closed by their kit (see the header). Parts of another role, open ones, and pieces with no group pass
 * unchanged.
 */
export function closeJoints(
  parts: ReadonlyArray<readonly Placed[]>,
  pieceFor: PieceByAsset,
  report: JointReport,
): Placed[][] {
  return parts.map((ps) => {
    const g = ps[0]?.group;
    if (!g || g.open) return [...ps];
    if (g.role === "member") return seatMember(ps, report);
    if (g.role === "surface") return closeSurface(ps, pieceFor, report);
    return [...ps];
  });
}
