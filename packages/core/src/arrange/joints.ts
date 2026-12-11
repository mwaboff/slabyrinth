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
 *   between  the joints BETWEEN parts of one thing (`partSlits`): a surface's piece standing over another part's (a
 *            surface, a part or a member) with a slit, as a course over a course, open surfaces included. Closed in
 *            the signed order as the pieces' kind allows: the storey pitch is never changed (decisions 2026-12-10), so
 *            first the kit's own joint piece fills it (measured on the lower piece's top, else on the upper's and laid
 *            at its foot; the least proud out of the thing first), laid along the joint's whole run at its pitch; then
 *            a part its stage states free (`PartFreedom`) is set down by less than one module, and said (`spans`).
 * A joint no rule closes is left as it is: the build's checks find it with the same readings (`memberBreaks`,
 * `surfaceGaps`, `partSlits`; compile/verify/joints.ts). What the closer did is counted (`JointReport`).
 *
 * Tiles stay on the game's grid: a closed joint's tile is laid where the kit table's fit (on the grid) or the run's own
 * pitch puts it, and the realize net (compile/realize/tileGrid.ts) moves a part's tiles by one vector after.
 */
import type { PaletteVariant } from "../contracts/compiler";
import { courseFits, jointBetween, kitOf, measuredKit, type CourseShape } from "../palette/kits";
import type { MeasuredShape } from "../palette/measured";
import { measuredShape } from "../palette/pieceShape";
import { maxOf, minOf } from "../util/lists";
import { snapTile, TILE_STEP_ACROSS, TILE_STEP_UP } from "../util/tileGrid";
import { rotateXZ } from "../util/turn";
import { MEMBER, memberJoin, seatOnAxis, type MemberReport } from "./member";
import { snapYaw, type ArrangePiece, type PieceGroup, type Placed } from "./piece";

export const JOINT = {
  /** Two drawn ends this near meet (tiles: the touch of the joint rules). */
  touch: 0.02,
  /**
   * The measured shapes' own reading error (tiles): a joint piece whose drawn top or foot meets the course beside it
   * within the touch plus this meets it (a 0.51 strip under a course whose drawn foot is 0.01 under its collider).
   */
  reading: 0.01,
  /** A piece whose drawn shape is centred through its thickness to this is the same seen from either face (tiles). */
  mirror: 0.05,
  /** A prop's joint overlap: at least this (tiles) ... */
  overlapMin: 0.05,
  /** ... and this share of the smaller piece's extent across the joint. */
  overlapShare: 0.15,
  /** Two pieces further apart than this beyond their own reach are not neighbours along a chain or a run (tiles). */
  reach: 2.5,
  /** A slit between courses up to this tall is a course joint (taller: two things, not a joint). */
  slit: 1,
  /**
   * A joint piece laid under a course reaches at most this far into the course under it (tiles: one tile grid step up,
   * the overlap a tile can make; deeper it would be another course, not a joint piece).
   */
  sink: 0.25,
} as const;

/** What the closer did to one set of parts. */
export interface JointReport extends MemberReport {
  /** Pieces added: kit fillers in run holes and kit joint pieces in course slits. */
  added: number;
  /** Of those, the pieces added in joints between parts. */
  between: number;
  /** Joints found open that no rule closed (the checks report them). */
  open: number;
  /** Parts a stage states free, set down onto what carries them (by: the change in their height, tiles). */
  spans: Array<{ part: string; by: number }>;
}

export const noJointReport = (): JointReport => ({
  seated: 0,
  added: 0,
  between: 0,
  open: 0,
  offAxis: 0,
  stepped: 0,
  spans: [],
});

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
 * A joint between two parts: a piece of one part (`lower`, [part, piece] in the parts as given) under a piece of
 * another (`upper`), its drawn foot `gap` above the lower one's drawn top with nothing filling the slit between them.
 */
export interface PartSlit {
  readonly lower: readonly [part: number, piece: number];
  readonly upper: readonly [part: number, piece: number];
  readonly gap: number;
  /** The lower piece's drawn top and the upper one's drawn foot (the slit between them). */
  readonly top: number;
  readonly foot: number;
  /** Where the two meet seen from above (the slit's plan). */
  readonly region: { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number };
}

/**
 * What a part is to the joints between parts: `upper` a surface (it must reach what it stands over), else only a
 * lower. `open`: its own gaps are by design (the spaces between its bars or balusters, and the bays between the
 * supports that carry it, `partSlits`); its seat is not excused: a stretch of it lifted off the part under it with
 * nothing carrying it is a joint like any other.
 */
export interface PartView {
  readonly poses: readonly Pose[];
  /** Its pieces may stand on another part with a slit to close (a surface); else they only carry others. */
  readonly upper: boolean;
  /** A surface meant to have gaps (PieceGroup.open). */
  readonly open?: boolean;
}

/** A part's view for the joints between parts (see PartView). */
export const partView = (poses: readonly Pose[], group: PieceGroup | undefined): PartView => ({
  poses,
  upper: group?.role === "surface",
  ...(group?.open === true ? { open: true } : {}),
});

/**
 * Is a slit under a piece of an open part (`u`, over `top`..`foot`) a bay between the supports that carry it, by
 * design? The supports are pieces of the thing standing on its line through the slit (from the lower part's top to
 * its foot or past: posts, balusters, feet); the slit is a bay when a support stands on either side of it along the
 * run, its own two no farther apart than the span the run bridges (its most common support spacing, the wider on a
 * tie, at least the piece's length). Past the last support, or between supports farther apart, it is lifted.
 */
function inBay(
  u: Box,
  top: number,
  foot: number,
  flat: ReadonlyArray<{ box: Box }>,
  near: (x0: number, z0: number, x1: number, z1: number) => number[],
): boolean {
  const ax: 0 | 2 = u.max[0] - u.min[0] >= u.max[2] - u.min[2] ? 0 : 2;
  const perp: 0 | 2 = ax === 0 ? 2 : 0;
  const reach = JOINT.reach * 4;
  const [x0, x1] = ax === 0 ? [u.min[0] - reach, u.max[0] + reach] : [u.min[0], u.max[0]];
  const [z0, z1] = ax === 2 ? [u.min[2] - reach, u.max[2] + reach] : [u.min[2], u.max[2]];
  const at: number[] = [];
  for (const n of near(x0, z0, x1, z1)) {
    const b = flat[n]?.box;
    if (!b || b === u) continue;
    if (Math.min(b.max[perp], u.max[perp]) - Math.max(b.min[perp], u.min[perp]) <= JOINT.touch) continue;
    if (b.min[1] > top + JOINT.touch || b.max[1] < foot - JOINT.touch) continue;
    // (a support is narrow along the run: a course under the whole stretch is the lower part, not a support)
    if (b.max[ax] - b.min[ax] > (u.max[ax] - u.min[ax]) / 2) continue;
    at.push((b.min[ax] + b.max[ax]) / 2);
  }
  if (at.length < 2) return false;
  at.sort((p, q) => p - q);
  const c = (u.min[ax] + u.max[ax]) / 2;
  const left = maxOf(at.filter((v) => v <= c));
  const right = minOf(at.filter((v) => v >= c));
  // (past the last support: lifted)
  if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
  // the span the run is laid to bridge: its most common spacing between supports (ties: the wider), never less than
  // the piece's own length; this bay is its design when its own two supports are no farther apart
  const counts = new Map<number, number>();
  for (const [k, v] of at.slice(1).entries()) {
    const d = v - (at[k] ?? v);
    if (d <= JOINT.touch) continue;
    const key = Math.round(d / SPAN_STEP);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let span = 0;
  let most = 0;
  for (const [key, n] of counts)
    if (n > most || (n === most && key * SPAN_STEP > span)) [span, most] = [key * SPAN_STEP, n];
  span = Math.max(span, u.max[ax] - u.min[ax]);
  return right - left <= span + JOINT.touch;
}

/** Support spacings this near count as one (tiles: a grid step across). */
const SPAN_STEP = 0.5;

const footArea = (b: Box): number => (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]);

/** Where two drawn boxes overlap seen from above, or null. */
function overlapXZ(a: Box, b: Box): { x0: number; x1: number; z0: number; z1: number; area: number } | null {
  const x0 = Math.max(a.min[0], b.min[0]);
  const x1 = Math.min(a.max[0], b.max[0]);
  const z0 = Math.max(a.min[2], b.min[2]);
  const z1 = Math.min(a.max[2], b.max[2]);
  return x1 > x0 && z1 > z0 ? { x0, x1, z0, z1, area: (x1 - x0) * (z1 - z0) } : null;
}

/**
 * The joints between parts (the design's §1.6 joints, read between the parts of one thing as within one): for each
 * piece of an upper part, the piece nearest under its foot among all the parts given (over at least half of the smaller
 * one's footprint, as a course over a course); where that piece is another part's and the two stand apart by more than
 * `JOINT.touch` and at most `JOINT.slit`, with no piece of the parts standing in the slit over at least half of where
 * the two meet, it is an open joint. A piece that stands on its own part, or on another part's within the touch, has
 * none; nor has a piece of an open part in a bay between the supports that carry it (`inBay`: its gaps are its
 * design). An open part lifted off what is under it where nothing carries it is a joint like any other. The closer
 * and the build's check read the same (compile/verify/joints.ts).
 */
export function partSlits(parts: readonly PartView[]): PartSlit[] {
  const flat: Array<{ k: number; i: number; box: Box }> = [];
  parts.forEach((part, k) => {
    part.poses.forEach((p, i) => {
      if (shapeOf(p) && ((p.yaw % 90) + 90) % 90 === 0) flat.push({ k, i, box: drawnBox(p) });
    });
  });
  const out: PartSlit[] = [];
  const near = planIndex(flat.map((f) => f.box));
  const around = (b: Box) =>
    near(b.min[0], b.min[2], b.max[0], b.max[2]).flatMap((n) => (flat[n] ? [flat[n]] : []));
  for (const u of flat) {
    if (!parts[u.k]?.upper) continue;
    let best: {
      l: (typeof flat)[number];
      slit: number;
      o: NonNullable<ReturnType<typeof overlapXZ>>;
    } | null = null;
    const local = around(u.box);
    for (const l of local) {
      if (l === u) continue;
      const o = overlapXZ(l.box, u.box);
      if (!o || o.area < 0.5 * Math.min(footArea(l.box), footArea(u.box))) continue;
      const slit = u.box.min[1] - l.box.max[1];
      // (a piece reaching above the foot stands beside it or over it, not under it)
      if (slit < -JOINT.touch) continue;
      if (!best || slit < best.slit) best = { l, slit, o };
    }
    if (!best || best.l.k === u.k || best.slit <= JOINT.touch || best.slit > JOINT.slit) continue;
    const { l, o } = best;
    const top = l.box.max[1];
    const foot = u.box.min[1];
    // filled: pieces standing in the slit, from the lower top to the upper foot, over half of where the two meet
    let covered = 0;
    for (const f of local) {
      if (f === u || f === l || f.box.min[1] > top + JOINT.touch || f.box.max[1] < foot - JOINT.touch)
        continue;
      covered += overlapXZ(f.box, { min: [o.x0, 0, o.z0], max: [o.x1, 0, o.z1] })?.area ?? 0;
    }
    if (covered >= 0.5 * o.area) continue;
    // an open part's bay between the supports that carry it is its design, not a joint
    if (parts[u.k]?.open && inBay(u.box, top, foot, flat, near)) continue;
    out.push({
      lower: [l.k, l.i],
      upper: [u.k, u.i],
      gap: best.slit,
      top,
      foot,
      region: { x0: o.x0, x1: o.x1, z0: o.z0, z1: o.z1 },
    });
  }
  return out;
}

/**
 * The kit's joint pieces that stand in slit `s` between `a` and the course `b` over it, best first (`reaches`): the
 * fits measured on a's top (palette/kits.ts courseFits) laid as the kit table lists them, each for a's part (`below`);
 * then the fits measured on b's own top laid at b's foot instead, so they continue b's faces down, on the grid when a
 * tile, each for b's part. A piece the same on both faces (its drawn shape centred through its thickness, to
 * `JOINT.mirror`) is the piece it is turned half round, so each fit is also laid as for that turn: flush with its
 * other face. Each carries how proud of the face it closes its fit test measured it (`proud`, 0 when flush or set
 * back). Only a piece whose style matches is offered (`sameStyle`). Whether one may be laid is `closeBetween`'s test.
 */
function slitFits(
  a: Placed,
  b: Placed,
  s: PartSlit,
  pieceFor: PieceByAsset,
): Array<{ readonly p: Placed; readonly below: boolean; readonly proud: number }> {
  const out: Array<{ p: Placed; below: boolean; proud: number }> = [];
  for (const [on, below] of [
    [a, true],
    [b, false],
  ] as const) {
    const so = shapeOf(poseOf(on));
    const shape = so ? courseShape(so) : null;
    const fits = shape ? courseFits(on.piece.variant.wanted, shape) : undefined;
    const v = so?.visible;
    const even =
      !!v && Math.abs(v[0] + v[3]) / 2 <= JOINT.mirror && Math.abs(v[2] + v[5]) / 2 <= JOINT.mirror;
    for (const fit of fits ?? []) {
      const piece = pieceFor(fit.piece);
      const m = piece ? measuredShape(piece.variant.wanted, piece.variant.geom) : undefined;
      if (!piece || !m || !sameStyle(piece, a, b)) continue;
      const raw = below ? on.y + fit.offset[1] : s.foot - m.visible[4];
      const y = !below && piece.variant.geom.originAt === "minCorner" ? snapTile(raw, TILE_STEP_UP) : raw;
      for (const half of even ? [0, 180] : [0]) {
        const r = rotateXZ(fit.offset[0], fit.offset[2], on.yaw + half);
        const p: Placed = { piece, x: on.x + r.x, y, z: on.z + r.z, yaw: snapYaw(on.yaw + half + fit.turn) };
        if (reaches(p, s)) out.push({ p, below, proud: Math.max(0, fit.gap) });
      }
    }
  }
  return out;
}

/**
 * Does a joint piece match the two pieces it joins? It must be of the kit (the catalog's kit folder) of one of them; a
 * piece of another kit never is (the tables hold no material to match it by). Where the two are of different kits, it
 * must also be of the colour family of both (palette/pieceShapes.ts `colour`), so a strip of one kit's colour is not
 * laid against a face of another colour. A piece whose kit or colour is not in the tables does not match.
 */
function sameStyle(piece: ArrangePiece, a: Placed, b: Placed): boolean {
  const facts = (q: ArrangePiece) => measuredShape(q.variant.wanted, q.variant.geom);
  const [fp, fa, fb] = [facts(piece), facts(a.piece), facts(b.piece)];
  const kit = fp?.kit;
  if (kit === undefined || (kit !== fa?.kit && kit !== fb?.kit)) return false;
  if (fa?.kit === fb?.kit) return true;
  const hue = (c: string | undefined) => c?.split("/")[0];
  const h = hue(fp?.colour);
  return h !== undefined && h === hue(fa?.colour) && h === hue(fb?.colour);
}

/**
 * A joint piece the closer laid between parts: the part it joined, where it stands, the pair of parts it joins, and
 * how proud of the face it closes its fit allows it to stand.
 */
interface Laid {
  readonly to: number;
  readonly p: Placed;
  readonly box: Box;
  readonly pair: string;
  readonly proud: number;
}

/**
 * Is the point (x, z) between heights y0 and y1 hidden inside a closed body of the thing the parts make (a floor's
 * slab under its walkable top, the stage's statement)? Absent: nothing is known hidden.
 */
export type HiddenAt = (x: number, z: number, y0: number, y1: number) => boolean;

/** The sample step across a joint piece's plan for the shape test (tiles). */
const SHAPE_STEP = 0.125;

/**
 * Does a piece's drawn plan hold the point (x, z), `pad` beyond its edges (negative: within them)? Its drawn box seen
 * from above, and for a piece whose outline is a curve, the band of that curve only: about the corner its measured
 * shape turns about, between the radii of its end faces (palette/pieceShapes.ts `inside`, `ends`), so a curved wall
 * holds no point of the square it is drawn in but its own arc.
 */
function planHolds(p: Pose, x: number, z: number, pad: number): boolean {
  const s = shapeOf(p);
  const g = p.geom.size;
  const v = s?.visible ?? [-g.x / 2, 0, -g.z / 2, g.x / 2, g.y, g.z / 2];
  const l = rotateXZ(x - p.x, z - p.z, -p.yaw);
  if (l.x < v[0] - pad || l.x > v[3] + pad || l.z < v[2] - pad || l.z > v[5] + pad) return false;
  if (s?.outline !== "curve" || s.inside === undefined) return true;
  const west = s.inside.includes("W");
  const cx = west ? v[0] : v[3];
  const cz = s.inside.includes("S") ? v[2] : v[5];
  // (the end on the side away from the corner across x: its middle sets the band's radius, its extent the band's width)
  const end = s.ends[west ? "E" : "W"];
  const r = Math.hypot((west ? v[3] : v[0]) - cx, (end[2] + end[3]) / 2 - cz);
  const half = (end[3] - end[2]) / 2;
  const d = Math.hypot(l.x - cx, l.z - cz);
  return d >= r - half - pad && d <= r + half + pad;
}

/**
 * May joint piece `q` be laid in the joint between lower part `lo` and upper part `up`, among the pieces of the thing
 * near it (`others`, with the pieces already laid)?
 *   - it stands into no piece of the thing but the course it sits on and the course over it (a baluster, a post or
 *     another joint piece in its way: it would pass through it);
 *   - it lies within the shape of the two parts: over its whole drawn plan, a piece of the lower part reaches under it
 *     and a piece of the upper part over it (`planHolds`: a curve's own arc), except within its fit's measured proud
 *     depth (and the reading's touch) of their faces, or where it is hidden inside a closed body of the thing
 *     (`hidden`); a straight piece laid along a curve, a stub past a corner or a strip deeper than the wall on a side
 *     that can be seen does not.
 */
function mayLay(
  q: Pose,
  proud: number,
  lo: readonly Pose[],
  up: readonly Pose[],
  others: readonly Box[],
  hidden: HiddenAt | undefined,
): boolean {
  const qb = drawnBox(q);
  const meet = JOINT.touch + JOINT.reading;
  const [y0, y1] = [qb.min[1], qb.max[1]];
  // nothing passes through it but what it sits on and what sits on it
  for (const o of others) {
    const ox = Math.min(qb.max[0], o.max[0]) - Math.max(qb.min[0], o.min[0]);
    const oz = Math.min(qb.max[2], o.max[2]) - Math.max(qb.min[2], o.min[2]);
    const oy = Math.min(y1, o.max[1]) - Math.max(y0, o.min[1]);
    // (overlaps within the touch and the reading's error are no overlap)
    if (ox <= meet || oz <= meet || oy <= meet) continue;
    if (o.max[1] <= y0 + JOINT.sink + meet || o.min[1] >= y1 - meet) continue;
    return false;
  }
  const loB = lo.map((p) => ({ p, b: drawnBox(p) }));
  const upB = up.map((p) => ({ p, b: drawnBox(p) }));
  const holds = (ps: typeof loB, x: number, z: number, under: boolean): boolean =>
    ps.some(
      ({ p, b }) =>
        (under
          ? b.max[1] >= y0 - meet && b.max[1] <= y0 + JOINT.sink + meet
          : Math.abs(b.min[1] - y1) <= meet) && planHolds(p, x, z, meet),
    );
  const d = proud + meet;
  const xs = steps(qb.min[0] + d, qb.max[0] - d);
  const zs = steps(qb.min[2] + d, qb.max[2] - d);
  for (const x of xs)
    for (const z of zs) {
      // (a point of its own drawn plan, its proud depth in from its edges)
      if (!planHolds(q, x, z, -d)) continue;
      if (holds(loB, x, z, true) && holds(upB, x, z, false)) continue;
      if (hidden?.(x, z, y0, y1)) continue;
      return false;
    }
  return true;
}

/** Sample points from `a` to `b` at most SHAPE_STEP apart, both ends included (the middle when b < a). */
function steps(a: number, b: number): number[] {
  if (b <= a) return [(a + b) / 2];
  const n = Math.max(1, Math.ceil((b - a) / SHAPE_STEP));
  return Array.from({ length: n + 1 }, (_, k) => a + ((b - a) * k) / n);
}

/** Does a joint piece stand in slit `s`: its drawn top at the upper foot, its drawn foot on or a grid step into the top. */
function reaches(p: Placed, s: PartSlit): boolean {
  const m = measuredShape(p.piece.variant.wanted, p.piece.variant.geom);
  if (!m) return false;
  const foot = p.y + m.visible[1];
  const head = p.y + m.visible[4];
  const meet = JOINT.touch + JOINT.reading;
  return Math.abs(head - s.foot) <= meet && foot <= s.top + meet && foot >= s.top - JOINT.sink;
}

/**
 * How much of a joint piece's length along its run (`ax`) lies over the slits it is for (their regions on its line):
 * it is laid only where it covers a slit over at least half its pitch.
 */
function covers(b: Box, ax: 0 | 2, regions: ReadonlyArray<PartSlit["region"]>): number {
  const perp = ax === 0 ? 2 : 0;
  const spans: Array<[number, number]> = [];
  for (const r of regions) {
    const [p0, p1] = perp === 0 ? [r.x0, r.x1] : [r.z0, r.z1];
    if (Math.min(p1, b.max[perp]) - Math.max(p0, b.min[perp]) <= JOINT.touch) continue;
    const [a0, a1] = ax === 0 ? [r.x0, r.x1] : [r.z0, r.z1];
    const lo = Math.max(a0, b.min[ax]);
    const hi = Math.min(a1, b.max[ax]);
    if (hi > lo) spans.push([lo, hi]);
  }
  spans.sort((p, q) => p[0] - q[0]);
  let total = 0;
  let end = -Infinity;
  for (const [lo, hi] of spans) {
    const from = Math.max(lo, end);
    if (hi > from) total += hi - from;
    end = Math.max(end, hi);
  }
  return total;
}

const planDistance = (b: Box, x: number, z: number): number =>
  Math.hypot(Math.max(b.min[0] - x, x - b.max[0], 0), Math.max(b.min[2] - z, z - b.max[2], 0));

/** A piece's long axis seen from above (0: x, 2: z) and its collider's length along it (its pitch on a run). */
function runAxis(p: Placed): { ax: 0 | 2; pitch: number } {
  const g = p.piece.variant.geom.size;
  const turned = ((Math.round(p.yaw / 90) % 2) + 2) % 2 === 1;
  const [ex, ez] = turned ? [g.z, g.x] : [g.x, g.z];
  return ex >= ez ? { ax: 0, pitch: ex } : { ax: 2, pitch: ez };
}

const shiftAlong = (p: Placed, ax: 0 | 2, d: number): Placed =>
  ax === 0 ? { ...p, x: p.x + d } : { ...p, z: p.z + d };

/**
 * A copy of joint piece `t` carried along its run by whole pitches to cover slit `s` over at least half its pitch, or
 * null (at most 8 pitches; `ok` is the laying test).
 */
function runCopy(t: Laid, s: PartSlit, ok: (q: Placed) => boolean): Placed | null {
  const { ax, pitch } = runAxis(t.p);
  const centre = ax === 0 ? (s.region.x0 + s.region.x1) / 2 : (s.region.z0 + s.region.z1) / 2;
  const sign = centre >= (ax === 0 ? t.p.x : t.p.z) ? 1 : -1;
  for (let n = 1; n <= 8; n++) {
    const q = shiftAlong(t.p, ax, sign * n * pitch);
    if (covers(drawnBox(poseOf(q)), ax, [s.region]) < pitch / 2) continue;
    return reaches(q, s) && ok(q) ? q : null;
  }
  return null;
}

/** How the closer may treat a part beyond its own joints (the stage's statement, as data on the part). */
export interface PartFreedom {
  /**
   * Its height above what carries it is its own (a free-standing thing's, never one tied to a level's floor or a storey
   * pitch): where it stands lifted off the part under it and no kit piece fills the slit, it is set down onto it by
   * less than one module (tiles by the smallest quarter-tile step that reaches, props by the joint overlap).
   */
  readonly footFree?: boolean;
}

/**
 * The joints between parts (`partSlits`) closed in the signed order, each as its pieces' kind allows: the kit's joint
 * piece filling the slit (measured on the lower course's top, else on the upper's and laid at its foot), on the grid;
 * else, for a part its stage states free (`PartFreedom.footFree`), the part set down onto what carries it by less than
 * one module (reported in `JointReport.spans`). A joint none closes is left and counted (`open`); the build's check
 * reports it. Only surfaces are upper parts; any part but a rest or an apart one carries.
 */
function closeBetween(
  parts: Placed[][],
  pieceFor: PieceByAsset,
  report: JointReport,
  freedom: ReadonlyArray<PartFreedom | undefined>,
  hidden: HiddenAt | undefined,
): void {
  const roleAt = (k: number) => parts[k]?.[0]?.group?.role;
  const joinable = parts.flatMap((_, k) => {
    const r = roleAt(k);
    return r === "surface" || r === "part" || r === "member" ? [k] : [];
  });
  if (joinable.length < 2 || !joinable.some((k) => roleAt(k) === "surface")) return;
  const view = (): PartView[] =>
    joinable.map((k) => partView((parts[k] ?? []).map(poseOf), parts[k]?.[0]?.group));
  // every piece of the thing, each part's boxes (a joint piece may pass through none of them but its two courses)
  const boxesOf = (k: number): Box[] => (parts[k] ?? []).map((p) => drawnBox(poseOf(p)));
  const thing = parts.flatMap((_, k) => boxesOf(k));
  const near = planIndex(thing);
  const laid: Laid[] = [];
  const lay = (to: number, p: Placed, pair: string, proud: number): void => {
    const group = parts[to]?.[0]?.group;
    parts[to]?.push(group ? { ...p, group } : p);
    laid.push({ to, p, box: drawnBox(poseOf(p)), pair, proud });
    report.added++;
    report.between++;
  };
  const posesOf = (k: number): Pose[] => (parts[k] ?? []).map(poseOf);
  const ok = (q: Placed, lo: number, up: number, proud: number): boolean => {
    const qb = drawnBox(poseOf(q));
    const others = [
      ...near(qb.min[0], qb.min[2], qb.max[0], qb.max[2]).flatMap((n) => (thing[n] ? [thing[n]] : [])),
      ...laid.map((l) => l.box),
    ];
    return mayLay(poseOf(q), proud, posesOf(lo), posesOf(up), others, hidden);
  };
  const ends = (s: PartSlit) => {
    const lo = joinable[s.lower[0]] ?? -1;
    const up = joinable[s.upper[0]] ?? -1;
    return {
      lo,
      up,
      a: parts[lo]?.[s.lower[1]],
      b: parts[up]?.[s.upper[1]],
      pair: `${String(lo)}>${String(up)}`,
    };
  };
  // the kit's joint piece of each joint, laid along the joint's whole run: from the run's start at the piece's own
  // pitch (so neighbouring joint pieces touch, never stand into each other), the kit's shorter piece at the end
  const slits = partSlits(view());
  const done = new Set<PartSlit>();
  for (const s of slits) {
    if (done.has(s)) continue;
    const { lo, up, a, b, pair } = ends(s);
    if (!a || !b) continue;
    // (the first fit that may be laid where it stands, else the first)
    const fits = slitFits(a, b, s, pieceFor);
    const first = fits.find((f) => ok(f.p, lo, up, f.proud)) ?? fits[0];
    if (!first) continue;
    const { ax, pitch } = runAxis(first.p);
    const across = drawnBox(poseOf(first.p));
    const perp: 0 | 2 = ax === 0 ? 2 : 0;
    // the joint's run: the slits between the same two parts, at the same heights, on this piece's line
    const run = slits.filter(
      (t) =>
        !done.has(t) &&
        ends(t).pair === pair &&
        Math.abs(t.top - s.top) <= JOINT.touch &&
        Math.abs(t.foot - s.foot) <= JOINT.touch &&
        (perp === 0
          ? t.region.x1 > across.min[0] && t.region.x0 < across.max[0]
          : t.region.z1 > across.min[2] && t.region.z0 < across.max[2]),
    );
    for (const t of run) done.add(t);
    const from = minOf(run.map((t) => (ax === 0 ? t.region.x0 : t.region.z0)));
    const to1 = maxOf(run.map((t) => (ax === 0 ? t.region.x1 : t.region.z1)));
    // (the fits on this line: either face, either course's, every length; the longest that fits first)
    const line = fits
      .filter((f) => runAxis(f.p).ax === ax)
      .sort((f, g) => runAxis(g.p).pitch - runAxis(f.p).pitch);
    const regions = run.map((t) => t.region);
    const tile = first.p.piece.variant.geom.originAt === "minCorner";
    const start = tile ? snapTile(from, TILE_STEP_ACROSS) : from;
    // the pieces of the run from one start (a grid step along it): at each place, the first fit (longest first, as
    // room allows) that lies over a slit (at least half its pitch), through nothing, within the two parts' shape
    const walk = (at0: number): Array<{ q: Placed; proud: number; len: number; to: number }> => {
      const out: Array<{ q: Placed; proud: number; len: number; to: number }> = [];
      for (let at = at0; at < to1 - JOINT.touch;) {
        const room = to1 - at;
        let step = pitch;
        for (const f of line) {
          const len = runAxis(f.p).pitch;
          if (len > room + JOINT.touch && len < pitch - JOINT.touch) continue;
          const q = shiftAlong(f.p, ax, at + len / 2 - (ax === 0 ? f.p.x : f.p.z));
          if (covers(drawnBox(poseOf(q)), ax, regions) < len / 2 || !ok(q, lo, up, f.proud)) continue;
          out.push({ q, proud: f.proud, len, to: f.below ? lo : up });
          step = len;
          break;
        }
        at += step;
      }
      return out;
    };
    // (the start, of the grid steps within one pitch, whose pieces cover the most of the run)
    let best: Array<{ q: Placed; proud: number; len: number; to: number }> = [];
    for (let k = 0; k * TILE_STEP_ACROSS < pitch - JOINT.touch; k++) {
      const pieces = walk(start - k * TILE_STEP_ACROSS);
      const sum = (ps: typeof pieces) => ps.reduce((t, p) => t + p.len, 0);
      if (sum(pieces) > sum(best) + JOINT.touch) best = pieces;
    }
    for (const { q, proud, to } of best) lay(to, q, pair, proud);
  }
  // along the whole joint: where a joint's own pieces have no fit (a piece the kit table does not list), the joint piece
  // laid beside it on the same joint, carried on along the run by its own length
  for (const s of partSlits(view())) {
    const { lo, up, pair } = ends(s);
    const cx = (s.region.x0 + s.region.x1) / 2;
    const cz = (s.region.z0 + s.region.z1) / 2;
    const templates = laid
      .filter((q) => q.pair === pair)
      .sort((q, r) => planDistance(q.box, cx, cz) - planDistance(r.box, cx, cz));
    for (const t of templates) {
      const along = runCopy(t, s, (q) => ok(q, lo, up, t.proud));
      if (!along) continue;
      lay(t.to, along, pair, t.proud);
      break;
    }
  }
  const left = partSlits(view());
  // a part free to stand lower: set down by its smallest slit, when less than one module
  const byPart = new Map<number, number>();
  for (const s of left) {
    const up = joinable[s.upper[0]] ?? -1;
    if (freedom[up]?.footFree) byPart.set(up, Math.min(byPart.get(up) ?? Infinity, s.gap));
  }
  for (const [k, gap] of byPart) {
    const ps = parts[k] ?? [];
    const first = ps[0];
    if (!first) continue;
    const tiles = ps.some((p) => p.piece.variant.geom.originAt === "minCorner");
    const kit = kitOf(first.piece.variant.wanted);
    // (one module: its kit's course height, else a course joint's reach)
    const module = (kit === undefined ? undefined : measuredKit(kit)?.height) ?? JOINT.slit;
    // (a tile part by the smallest quarter step that reaches; props seated with the joint overlap)
    const by = tiles ? Math.ceil((gap - JOINT.touch) / TILE_STEP_UP) * TILE_STEP_UP : gap + JOINT.overlapMin;
    if (by >= module) continue;
    parts[k] = ps.map((p) => ({ ...p, y: p.y - by }));
    report.spans.push({ part: first.group?.path ?? "", by: -by });
  }
  report.open += partSlits(view()).length;
}

/**
 * Every declared part through the closer, in the order given: members seated on measured ends, surfaces' holes and
 * slits closed by their kit (see the header), then the joints between parts (`closeBetween`). Parts of another role,
 * open ones, and pieces with no group pass their own joints unchanged; an open surface still meets the parts under it.
 * `freedom` is what the stage states of each part (by index), and `hidden` where the thing it makes is a closed body
 * (a joint piece's extra depth may stand there), for the joints between parts.
 */
export function closeJoints(
  parts: ReadonlyArray<readonly Placed[]>,
  pieceFor: PieceByAsset,
  report: JointReport,
  freedom: ReadonlyArray<PartFreedom | undefined> = [],
  hidden?: HiddenAt,
): Placed[][] {
  const own = parts.map((ps) => {
    const g = ps[0]?.group;
    if (!g || g.open) return [...ps];
    if (g.role === "member") return seatMember(ps, report);
    if (g.role === "surface") return closeSurface(ps, pieceFor, report);
    return [...ps];
  });
  closeBetween(own, pieceFor, report, freedom, hidden);
  return own;
}
