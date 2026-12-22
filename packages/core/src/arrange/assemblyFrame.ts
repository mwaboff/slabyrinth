/**
 * What the assembly expander's operators share (arrange/assembly.ts): the pieces of a plan's snapshot table as
 * arrangement pieces, their drawn extents (the measured visible box, else the collider), the joint overlap, the module
 * fit of a tile run (the design's §1.6 rule 1) and the moves that put a part's tiles on the game's grid. Pieces and
 * their measures only, never a kind of thing.
 */
import type { AssemblyPiece, Tiles3 } from "../contracts/plan";
import { measurePiece } from "../palette/traits";
import { snapTilePoint, TILE_STEP_ACROSS, TILE_STEP_UP } from "../util/tileGrid";
import { rotateXZ, turnedHalfExtents } from "../util/turn";
import { JOINT } from "./jointsShape";
import type { ArrangePiece, Placed } from "./piece";
import { carriedBy } from "./transform";

/** Something the expander could not build, in the assembly whose part it is. */
export interface AssemblyProblem {
  /** The assembly the part belongs to. */
  readonly assembly: string;
  /** JSON pointer of the part within that assembly ("/parts/2/parts/0"), or "" for the assembly itself. */
  readonly path: string;
  readonly message: string;
  readonly hint: string;
}

/** Tiles of one part moved onto the game's grid together (one vector), in the assembly's frame. */
export interface TileMove {
  /** The part, as the notes name it. */
  readonly part: string;
  readonly tiles: number;
  readonly by: Tiles3;
}

/** What one expansion collects beside its pieces. */
export interface ExpandLog {
  readonly problems: AssemblyProblem[];
  /** One line per change the expander made to what was written (a step, a length, a count), for the write result. */
  readonly notes: string[];
  readonly moves: TileMove[];
}

/**
 * A snapshot as an arrangement piece (palette and role "": no palette lists it), its variant built from the geometry
 * the plan stores. Realize places an assembly's piece from the same variant, so the two agree.
 */
export function snapshotPiece(
  snap: Pick<AssemblyPiece, "id" | "name" | "kind" | "size" | "originAt" | "boundsCenter">,
): ArrangePiece {
  const geom = { size: { ...snap.size }, originAt: snap.originAt, boundsCenter: { ...snap.boundsCenter } };
  return {
    palette: "",
    role: "",
    variant: {
      uuid: snap.id,
      wanted: snap.id,
      substituted: false,
      geom,
      name: snap.name,
      weight: 1,
      variant: undefined,
      footprint: [Math.max(1, Math.round(snap.size.x)), Math.max(1, Math.round(snap.size.z))],
      rot: 0,
      offset: { x: 0, y: 0, z: 0 },
      unitHeight: snap.size.y,
      facing: undefined,
    },
    // the game's index says which pieces are tiles, not the origin rule
    measures: { ...measurePiece(geom), kind: snap.kind },
  };
}

/** The plan's piece snapshots as arrangement pieces (palette and role "": no palette lists them), made once each. */
export class SnapshotPieces {
  private readonly made = new Map<string, ArrangePiece>();
  private readonly byUuid = new Map<string, AssemblyPiece>();
  constructor(readonly table: Readonly<Record<string, AssemblyPiece>>) {}

  /** The arrangement piece of a snapshot. */
  piece(snap: AssemblyPiece): ArrangePiece {
    const had = this.made.get(snap.id);
    if (had !== undefined) return had;
    const piece = snapshotPiece(snap);
    this.made.set(snap.id, piece);
    this.byUuid.set(snap.id, snap);
    return piece;
  }

  /** The snapshot a piece (or a placed piece) was made from. */
  snapshotOf(p: Placed | ArrangePiece): AssemblyPiece | undefined {
    const uuid = "piece" in p ? p.piece.variant.uuid : p.variant.uuid;
    return this.byUuid.get(uuid) ?? this.table[uuid];
  }
}

/**
 * The signed refusal of a tile turned off a quarter turn (02-contract-text §3.7), its one home: `key` the piece's key,
 * `uuid` its id; `hint` replaces the signed hint only where that would name what the model already gave.
 */
export function turnedTile(
  key: string,
  uuid: string,
  no: (message: string, hint: string) => void,
  hint = `Use a prop of the same shape (find_pieces like:${uuid.slice(0, 8)} kind:prop) or the kit's own curved piece.`,
): void {
  no(`${key} is a tile and turns only in quarter turns.`, hint);
}

export const isTile = (p: Placed): boolean => p.piece.measures.kind === "tile";
export const holdsTile = (a: readonly Placed[]): boolean => a.some(isTile);

/** A quarter turn (0, 90, 180, 270 and their like), to 1e-6 of a degree. */
export const onQuarter = (deg: number): boolean => Math.abs(deg / 90 - Math.round(deg / 90)) < 1e-8;
/** A multiple of 15 degrees, to 1e-6 of a degree. */
export const on15 = (deg: number): boolean => Math.abs(deg / 15 - Math.round(deg / 15)) < 1e-8;

type V3 = readonly [number, number, number];

/** The corners of a placed piece's drawn box (its measured visible box, else its collider), in the frame. */
function drawnCorners(p: Placed, snaps: SnapshotPieces): V3[] {
  const vis = snaps.snapshotOf(p)?.visible;
  const s = p.piece.variant.geom.size;
  const min = vis?.min ?? { x: -s.x / 2, y: 0, z: -s.z / 2 };
  const max = vis?.max ?? { x: s.x / 2, y: s.y, z: s.z / 2 };
  const out: V3[] = [];
  for (const x of [min.x, max.x])
    for (const z of [min.z, max.z]) {
      const r = rotateXZ(x, z, p.yaw);
      out.push([p.x + r.x, p.y + min.y, p.z + r.z], [p.x + r.x, p.y + max.y, p.z + r.z]);
    }
  return out;
}

/** Where an arrangement's drawn pieces reach along a direction (a unit vector): its nearest and farthest point. */
export function drawnSpan(a: readonly Placed[], dir: V3, snaps: SnapshotPieces): [lo: number, hi: number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of a)
    for (const c of drawnCorners(p, snaps)) {
      const t = c[0] * dir[0] + c[1] * dir[1] + c[2] * dir[2];
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
    }
  return [lo, hi];
}

/** How far an arrangement's drawn pieces reach along a direction (a unit vector), from its nearest point to its farthest. */
export function drawnExtent(a: readonly Placed[], dir: V3, snaps: SnapshotPieces): number {
  const [lo, hi] = drawnSpan(a, dir, snaps);
  return hi > lo ? hi - lo : 0;
}

/** How far an arrangement's colliders reach along a direction (a unit vector): a tile's module along it. */
export function colliderExtent(a: readonly Placed[], dir: V3): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of a) {
    const s = p.piece.variant.geom.size;
    const half = turnedHalfExtents(s.x, s.z, p.yaw);
    for (const x of [p.x - half.x, p.x + half.x])
      for (const y of [p.y, p.y + s.y])
        for (const z of [p.z - half.z, p.z + half.z]) {
          const t = x * dir[0] + y * dir[1] + z * dir[2];
          lo = Math.min(lo, t);
          hi = Math.max(hi, t);
        }
  }
  return hi > lo ? hi - lo : 0;
}

/**
 * The joint overlap between copies of an arrangement meeting along `dir` (the design's §1.3): between props the
 * greater of JOINT.overlapMin and JOINT.overlapShare of the drawn width across the joint (the narrower horizontal
 * extent at right angles to `dir`; for a vertical joint, the narrower horizontal side); where a tile overlaps, the
 * smallest grid step that reaches it.
 */
export function jointOverlap(a: readonly Placed[], dir: V3, snaps: SnapshotPieces): number {
  const flat = Math.hypot(dir[0], dir[2]);
  const across =
    flat < 1e-9
      ? Math.min(drawnExtent(a, [1, 0, 0], snaps), drawnExtent(a, [0, 0, 1], snaps))
      : drawnExtent(a, [-dir[2] / flat, 0, dir[0] / flat], snaps);
  const prop = Math.max(JOINT.overlapMin, JOINT.overlapShare * across);
  if (!holdsTile(a)) return prop;
  const step = flat < 1e-9 ? TILE_STEP_UP : TILE_STEP_ACROSS;
  return Math.ceil(prop / step - 1e-9) * step;
}

/** A number as the notes write it: at most two decimals, no trailing zeros. */
export const num = (v: number): string => String(Math.round(v * 100) / 100);

/**
 * A tile span fitted to its module (the design's §1.6 rule 1 (b), for a span the plan's author states): the number of
 * modules nearest the span, at least one, an exact half-module tie shorter. Exact to JOINT.touch: no change.
 */
export function modulesIn(span: number, module: number): number {
  if (module <= 0) return 1;
  const q = span / module;
  const near = Math.round(q);
  if (Math.abs(q - near) * module <= JOINT.touch) return Math.max(1, near);
  const lo = Math.floor(q);
  return Math.max(1, q - lo <= 0.5 + 1e-9 ? lo : lo + 1);
}

/** A tile's drawn corner: its turned footprint's south-west corner and its bottom. */
function tileCorner(p: Placed): V3 {
  const s = p.piece.variant.geom.size;
  const half = turnedHalfExtents(s.x, s.z, p.yaw);
  return [p.x - half.x, p.y, p.z - half.z];
}

/** The move that puts a tile's corner where the game draws it (zero on the grid). */
function gridMove(p: Placed): V3 {
  const c = tileCorner(p);
  const g = snapTilePoint(c[0], c[1], c[2]);
  const r = (v: number): number => Math.round(v * 1e9) / 1e9 + 0;
  return [r(g[0] - c[0]), r(g[1] - c[1]), r(g[2] - c[2])];
}

const zero = (v: V3): boolean => v[0] === 0 && v[1] === 0 && v[2] === 0;

/**
 * A part's tiles put on the game's grid (the design's §1.7 point 2): the whole part (its props too) moved by the one
 * vector most of its tiles need, so they stand as laid relative to each other; a tile still off the grid after it
 * (a footprint that is not a whole number of half tiles, turned) moved alone to where the game draws it. Every move
 * is logged. A part with no tile, or with its tiles on the grid, is returned as it is.
 */
export function onGrid(a: Placed[], part: string, log: ExpandLog): Placed[] {
  const tiles = a.filter(isTile);
  if (tiles.length === 0) return a;
  const votes = new Map<string, { by: V3; n: number }>();
  for (const t of tiles) {
    const by = gridMove(t);
    const key = by.join(",");
    const v = votes.get(key);
    if (v === undefined) votes.set(key, { by, n: 1 });
    else v.n += 1;
  }
  let best: { by: V3; n: number } | undefined;
  for (const v of votes.values()) if (best === undefined || v.n > best.n) best = v;
  let out = a;
  if (best !== undefined && !zero(best.by)) {
    const [dx, dy, dz] = best.by;
    out = a.map((p) => ({
      ...p,
      x: p.x + dx,
      y: p.y + dy,
      z: p.z + dz,
      ...carriedBy(p, ([x, y, z]) => [x + dx, y + dy, z + dz]),
    }));
    log.moves.push({ part, tiles: best.n, by: best.by });
  }
  return out.map((p) => {
    if (!isTile(p)) return p;
    const by = gridMove(p);
    if (zero(by)) return p;
    log.moves.push({ part, tiles: 1, by });
    return { ...p, x: p.x + by[0], y: p.y + by[1], z: p.z + by[2] };
  });
}
