/**
 * The arrangement model (generator 5): pieces placed in a local frame, before they are instanced on the map.
 *
 * - A piece (`ArrangePiece`) is a palette variant with where it came from (palette, role) and its measures
 *   (palette/traits.ts), usually borrowed from a trait pool (`fromPool`).
 * - A placed piece (`Placed`) stands with the centre of its collider's footprint at (x, z) and its bottom at y, turned
 *   `yaw` degrees clockwise seen from above (a multiple of 15, the only turn TaleSpire has). The frame is the world's:
 *   x east, z north, y up, tiles. Positions are continuous; the build quantises them (compile/realize/arrangements.ts).
 * - An arrangement is a list of placed pieces. Its pieces may overlap freely: an instance is one element.
 *
 * A piece is placed by its collider, in its own axes: a variant's correction `rot` and `offset` (role conventions) do
 * not apply, so the measures (`runAxis`, `length`, ...) are the piece's turned outline exactly.
 */
import type { RoleName } from "../contracts/compiler";
import type { Assembly, ThemeId } from "../contracts/plan";
import type { ResolvedVariant } from "../palette/resolve";
import type { TraitPiece, TraitPool } from "../palette/traitPools";
import { measurePiece, type PieceMeasures } from "../palette/traits";
import { ROTATION_STEP } from "../slab/codec";
import { turnedHalfExtents } from "../util/turn";

/** A piece an arrangement places: the variant, the palette and role that list it, and its measures. */
export interface ArrangePiece {
  /** The palette that lists the asset (a theme's own, or `generic`). */
  readonly palette: ThemeId;
  readonly role: RoleName;
  readonly variant: ResolvedVariant;
  readonly measures: PieceMeasures;
}

/** One piece in an arrangement's frame: collider footprint centre (x, z), bottom y, clockwise turn `yaw` (degrees). */
export interface Placed {
  readonly piece: ArrangePiece;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  /**
   * What the piece is worth when a budget thins (budget.ts `thin`): 0 what makes the map read (kept longest) .. 3 the
   * finest detail (dropped first). Absent: 0.
   */
  readonly tier?: number;
  /**
   * Generator 8: the part that laid it and what it must do (ResolvedArrangementPiece.group): a surface, a member, a
   * part, a piece that rests, or one meant apart. Set by the stage that declares its parts (arrange/joints.ts reads it).
   */
  readonly group?: PieceGroup;
  /**
   * Generator 8: laid by the joint closer stepped back over a neighbour of its own run to close the run's remainder
   * (arrange/joints.ts): it keeps the run's plane (one band), never lifted out of it.
   */
  readonly stepped?: true;
  /**
   * Generator 8: laid by the joint closer as one piece of a course round a curved run (a true-arc piece on its curve):
   * kept only as part of a whole course, judged along its arc (arrange/jointsCurve.ts).
   */
  readonly curved?: true;
  /**
   * Generator 8: the piece is a section of a path a path-following operator laid (an `along`): which laid path it is
   * on and its place along it. Stated by the operator; every copier (run, stack, grid, ring, mirror) and `use` makes
   * each copy's path its own, so a path is one path wherever and however often it is copied.
   */
  readonly section?: PathSection;
  /**
   * Generator 8: the piece is in the copy a `run` or `stack` pulled back flush with the end of the length or height it
   * fills, or in the copy that one was pulled onto: the joint the operator lays overlapped by its end rule. Stated by
   * the operator; every copier and `use` makes each copy's joint its own, as a path's.
   */
  readonly flush?: readonly FlushJoint[];
  /**
   * Generator 8: the piece is one of a shell a shape helper laid (arrange/assemblyRevolve.ts, assemblyLoft.ts): which
   * laid shell, which course of it and what it is there. Stated by the helper; every copier and `use` makes each copy's
   * shell its own, as a path's. The shell's own joints (shellJoint) are the overlaps the helper lays by construction.
   */
  readonly shell?: ShellPlace;
  /**
   * Generator 9: the floors and ways of a design placed with `use`, on one of its pieces, in the frame the piece stands
   * in: whatever turns, moves, copies or mirrors the piece takes them along (arrange/transform.ts `carriedBy`).
   */
  readonly carries?: Carried;
}

/**
 * A floor a design states (Assembly.decks), its outline from above (turned with the design) and its top; or one laid in
 * a round body (`floor`: AssemblySweep.floors), which is there for people to stand on.
 */
export interface Deck {
  readonly corners: readonly XZ[];
  readonly y: number;
  readonly floor?: true;
}

export interface Carried {
  readonly decks: readonly Deck[];
  readonly ways: NonNullable<Assembly["ways"]>;
}

/**
 * One piece's place in a laid shell (Placed.shell): the shell, unique to each laid copy of it in the design (`shell`),
 * the course it is in (0 the lowest; a band's is the course under the joint it covers; a cap's or a top's the last
 * course) and what it is: a course's own piece, a band round a course joint, the cap or a piece of the top.
 */
export interface ShellPlace {
  readonly shell: string;
  readonly course: number;
  readonly kind: "course" | "band" | "cap" | "top";
}

/**
 * Do two pieces meet at one of their shell's own joints, the overlaps a shape helper lays by construction: two pieces
 * of its courses (neighbouring facets or pieces in line on a side of one course; a course and the one under it; and
 * two courses its line or outline brings back to one place, as a profile that turns back to a radius it had lays
 * rings of one piece at one turn over each other), a band and the two courses whose joint it covers, the cap or a top
 * piece and the last course, two pieces of the top, two of one band? A piece the author wrote that overlaps a shell
 * is in no shell: never one of its joints.
 */
export function shellJoint(a: ShellPlace | undefined, b: ShellPlace | undefined): boolean {
  if (!a || !b || a.shell !== b.shell) return false;
  const [p, q] = a.kind === "course" ? [a, b] : [b, a];
  if (p.kind === "course" && q.kind === "course") return true;
  if (p.kind === "course" && q.kind === "band") return p.course === q.course || p.course === q.course + 1;
  if (p.kind === "course") return p.course === q.course;
  return p.kind === q.kind && p.course === q.course;
}

/**
 * One side of a flush joint (Placed.flush): the joint (unique to each laid copy of its operator in the design), whether
 * the piece is in the pulled copy or the one it was pulled onto, and its place in its copy (the same place in the
 * other copy is its twin: the two copies differ by the pull alone).
 */
export interface FlushJoint {
  readonly joint: string;
  readonly pulled: boolean;
  readonly index: number;
}

/**
 * One section of a laid path (Placed.section): the path, unique to each laid copy of it in the design (`path`), the
 * section's place along it (`index`, from 0, in the order the path runs), how many sections it has (`of`), and whether
 * it closes on itself (its last section then meets its first). Two sections of one path whose places are next to each
 * other meet at a joint the operator closes.
 */
export interface PathSection {
  readonly path: string;
  readonly index: number;
  readonly of: number;
  readonly closed: boolean;
}

/** What a part's pieces must do (arrange/joints.ts; the seam and connection checks read the same). */
export type GroupRole = "surface" | "member" | "part" | "rests" | "apart";

/** The group a piece was laid in: the part's path, its role, and whether it is meant to have gaps (`open`). */
export interface PieceGroup {
  readonly path: string;
  readonly role: GroupRole;
  readonly open?: boolean;
}

export type Arrangement = readonly Placed[];

/** A point on the ground of the local frame: [x, z]. */
export type XZ = readonly [x: number, z: number];

/** An axis-aligned box in the local frame. */
export interface LocalBox {
  readonly min: { readonly x: number; readonly y: number; readonly z: number };
  readonly max: { readonly x: number; readonly y: number; readonly z: number };
}

/** The piece of a trait pool's pick (its first role names it; the pool's palette supplied it). */
export function fromPool(pool: TraitPool, piece: TraitPiece): ArrangePiece {
  return {
    palette: pool.paletteId ?? "generic",
    role: piece.roles[0] ?? "",
    variant: piece.variant,
    measures: piece.measures,
  };
}

/** The piece of a variant a role resolution handed out. */
export function fromVariant(palette: ThemeId, role: RoleName, variant: ResolvedVariant): ArrangePiece {
  return { palette, role, variant, measures: measurePiece(variant.geom) };
}

/** A turn snapped to TaleSpire's 15° steps, in 0..345. */
export function snapYaw(deg: number): number {
  const steps = Math.round(deg / ROTATION_STEP);
  return (((steps * ROTATION_STEP) % 360) + 360) % 360;
}

/** One piece at the origin, turned `yaw`. */
export function single(piece: ArrangePiece, yaw = 0): Arrangement {
  return [{ piece, x: 0, y: 0, z: 0, yaw: snapYaw(yaw) }];
}

/** One piece at the origin, turned so its long horizontal side (`runAxis`) lies along local x: the module of a run. */
export function lengthwise(piece: ArrangePiece): Arrangement {
  return single(piece, piece.measures.runAxis === "z" ? 90 : 0);
}

/** The box of one placed piece: its footprint turned about its centre, from its bottom up its height. */
export function placedBox(p: Placed): LocalBox {
  const { size } = p.piece.variant.geom;
  const half = turnedHalfExtents(size.x, size.z, p.yaw);
  return {
    min: { x: p.x - half.x, y: p.y, z: p.z - half.z },
    max: { x: p.x + half.x, y: p.y + size.y, z: p.z + half.z },
  };
}

/** The box round every piece of an arrangement (a zero box at the origin for an empty one). */
export function bounds(a: Arrangement): LocalBox {
  if (a.length === 0) return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const p of a) {
    const b = placedBox(p);
    min.x = Math.min(min.x, b.min.x);
    min.y = Math.min(min.y, b.min.y);
    min.z = Math.min(min.z, b.min.z);
    max.x = Math.max(max.x, b.max.x);
    max.y = Math.max(max.y, b.max.y);
    max.z = Math.max(max.z, b.max.z);
  }
  return { min, max };
}

/** How far an arrangement reaches along a local axis (its box's side). */
export function extent(a: Arrangement, axis: "x" | "y" | "z"): number {
  const b = bounds(a);
  return b.max[axis] - b.min[axis];
}

/** The centre of an arrangement's footprint. */
export function centreOf(a: Arrangement): XZ {
  const b = bounds(a);
  return [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];
}

/** Several arrangements as one, in order. */
export function concat(...parts: readonly Arrangement[]): Arrangement {
  return parts.flat();
}
