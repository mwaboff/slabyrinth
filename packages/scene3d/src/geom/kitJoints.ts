/**
 * A kit's measured facts (the kit table): for a family of pieces (a catalog kit folder), the kits it holds, each its
 * module and, for each joint shape, which pieces close such a joint, found by a measured fit test over the pieces' real
 * surfaces. The same algorithm for every family, whatever the family is for: no names and no hand list.
 *
 * A family's **surfaces** are its tiles (pieces placed on the tile grid; props are laid in no course) at least
 * KIT.surfaceHeight tall, with a level top, whose outline seen from above is a thin straight run, a corner or a curve
 * (pieceShape.ts); only tiles are joint pieces. A **kit** is a group of at least KIT.minSurfaces
 * surfaces that share a measured height and **chain**: each meets at least KIT.chains of the group's other surfaces
 * end to end (a run end of one and an end of the other, at some quarter turn, the same heights and thickness within
 * KIT.proud), so a piece set in an opening whose ends read nothing like a neighbour's (a door leaf) is not a surface: a
 * module shared by pieces made to fit each other. A folder may hold several kits; loose pieces (a prop, or pieces of
 * unrelated heights) belong to none; every piece of the family, surface or not, may close a joint. The joints, each
 * measured on a kit's surface W:
 *   straight  a course joint over a straight run: a piece J set on W's top continues one of W's long faces;
 *   curve     a course joint over a curve: J continues W's convex face (the faces turned away from its inside corner);
 *   outer     a course joint over a corner: J continues W's outer faces; or, at a run end of W, a corner cap whose
 *             facing side matches that end and one of whose side faces matches a run end of a run of the kit (`meets`,
 *             checked at the turn recorded): it closes two runs meeting at a convex corner;
 *   inner     a course joint over a corner or a curve, on its concave side: J continues W's inner faces;
 *   end       a run's open end: a cap set against W's end matches W's end profile, each of W's two ends measured.
 * Every fit is laid on the game's tile grid (core util/tileGrid.ts): its `offset` is the neighbouring grid point where
 * it closes best and its `gap` the gap there; a fit that closes at no neighbouring grid point is none. See JointFit.
 * **The fit test** for a course joint: J must have the joint's outline (a run on a run, a corner on a corner, on a curve
 * a curve or a tile with a rounded corner), be a band at least KIT.minBand tall and lower than W, and cover KIT.cover of
 * W's top seen from above. It is tried at each quarter turn and with its footprint lined up with W's (each side's edges,
 * or centred), set on W's measured top. W's face is the outline seen from above of its side surface within KIT.band of
 * its top (its silhouette there, so a bevel along the top edge does not hide the face below it); J's is the same of its
 * side surface within KIT.band of its bottom. The gap at a point of W's face is the distance across the face to J's
 * outline facing the same way beside it; J's gap is that distance over KIT.share of the face, signed (proud or set
 * back), and J closes the joint when it is at most KIT.proud either way. The end test needs a cap whose measured end
 * covers the run's end profile and stands past it by at most KIT.proud on every side, and whose back face spans at
 * least KIT.back of the end's width and height (it ends the run, not a sliver of it). A kit with no piece passing for a
 * shape it has has none for it: an empty list, a valid answer (the closer then overlaps or lays a proud band).
 */
import {
  CURVE_COURSE_PROUD,
  JOINT_FIT_PROUD,
  JOINT_SHAPES,
  maxOf,
  minOf,
  pushAll,
  rotateXZ,
  TILE_STEP_ACROSS,
  TILE_STEP_UP,
  tileGridNeighbours,
  type JointShapeName,
} from "@slabyrinth/core";
import type { PieceGeom } from "../types/index";
import type { BoxCorner, PieceShape, ShapeEnd, ShapeSide } from "./pieceShape";
import type { SurfaceSamples } from "./samples";

/** The joint shapes (core palette/measured.ts). */
export { JOINT_SHAPES };
export type JointShape = JointShapeName;

export const KIT = {
  /** A surface is at least this tall (tiles). */
  surfaceHeight: 0.75,
  /**
   * A run is a surface only when this thin seen from above: a wall or a panel (a rough stone face reaches 0.67), not a
   * long bulky thing (tiles).
   */
  thin: 0.75,
  /**
   * Surfaces of one family form a kit when at least this many share a measured height (within `cluster`): a module
   * shared by pieces made to fit each other. A loose piece, or pieces of unrelated heights, form no kit.
   */
  minSurfaces: 2,
  /**
   * A kit's surface meets at least this many of its kit's other surfaces end to end (chains): a surface is a piece
   * made to continue a run of its kit, not a one-off piece set in an opening.
   */
  chains: 1,
  /** How far below its top (W), or above its bottom (J), the side surface is read as its rim (tiles). */
  band: 0.25,
  /** Faces within this of each other across, seen from above, are flush (tiles). */
  flush: 0.02,
  /**
   * A joint piece's rim may lie this far across from the face it continues (tiles), out (proud) or in (set back).
   * Derived from rule 2's proud band (a band 0.02 to 0.05 proud closes a joint) plus the samples' spacing allowance,
   * and checked against course pieces that are made to stack on the surfaces of their own kits, which measured 0.02 to
   * 0.056 off the faces they continue. Each fit records its signed gap, so flush pieces are told from proud and set-back
   * ones. An end cap must match the run's end profile within the same limit on every side.
   */
  proud: JOINT_FIT_PROUD,
  /** A course joint piece is at least this tall: a band, not a flat cover laid over the top (tiles). */
  minBand: 0.1,
  /** A course joint piece covers at least this share of the surface's top seen from above (it closes the slit). */
  cover: 0.9,
  /**
   * Outline points beside a face point are those within this along the face: the samples' spacing, so the space
   * between samples along the face is not read as a gap across it.
   */
  along: 0.02,
  /** The share of a face its gap is read over (the rest may fall short: a carving, a chipped corner). */
  share: 0.9,
  /** A joint piece is at least this much lower than the surface it closes (tiles). */
  lower: 0.1,
  /** Fits kept per joint shape and surface (the best of each height), best first. */
  keep: 4,
  /**
   * A joint piece laid on the tile grid may sink into the surface it closes by up to this share of its own depth that
   * way (a cap into the run's end, a band into the top): the rest still stands past the surface and covers its end or
   * face, and the part inside is hidden. The grid moves a piece at most half a step (0.25 across, 0.125 up); the
   * bundled kits' caps are 0.47 to 0.6 deep and their bands 0.4 tall or more, so half of the piece always stays out.
   */
  sink: 0.5,
  /**
   * A kit's surfaces are leaves (set in an opening, no seam to close) when the median thickness of its straight runs
   * seen from above is below this (tiles; a kit of corners and curves only is no leaf): the bundled kits' door leaves
   * measure 0.20 to 0.30, their walls, fences and railings 0.40 to 0.73.
   */
  leaf: 0.35,
  /**
   * An end cap's back face (the face it shows past the run's end) spans at least this share of the run end's width and
   * of its height: a cap that ends the run, not a post or a wedge whose open back covers a sliver of it. Measured on the
   * bundled kits' caps: the right ones span 0.92 to 1.0 of the end, the wrong ones (an open cage post, diagonal wedge
   * fills, a half-thickness filler) 0.25 to 0.33; this sits in that gap.
   */
  back: 0.6,
  /**
   * A joint piece laid where one of its drawn faces lies in the plane of a drawn face of the surface facing the same way
   * (within `gap`, over at least `area` tiles² of both) would flicker where the two overlap: a cap sunk into a run whose
   * sides are the run's own thickness, a band sunk into a top flush with its face. Such a placement is no fit (the
   * overlap meter's rule, checks/overlap/pairs.ts COPLANAR, read on the drawn boxes).
   */
  flicker: { gap: 0.02, area: 0.05 },
  /** Module values: extents within this of each other are one (tiles); a value needs this many pieces. */
  cluster: 0.06,
  minCount: 2,
  /** Module values kept, most frequent first. */
  maxValues: 6,
} as const;

/** One piece of a family, as the fit test reads it. */
export interface KitPiece {
  readonly id: string;
  readonly geom: PieceGeom;
  readonly shape: PieceShape;
  /** Its surface samples, in its own frame (unturned, the mesh's frame). */
  readonly samples: SurfaceSamples;
  /**
   * Whether it is a tile (placed on the tile grid, the catalog's kind): only tiles are laid in courses and joints, so a
   * prop is neither a surface nor a joint piece. Default true.
   */
  readonly tile?: boolean;
}

/**
 * One piece that closes a joint: on which surface piece, how it is laid and its signed gap there. Every joint piece is
 * a tile, and the game draws a tile only on its grid (core util/tileGrid.ts), so a fit is laid with the surface's
 * collider corner on the grid and the piece's corner on the neighbouring grid point (across and up) where it closes
 * best; a fit that closes at none of them is no fit:
 *   offset       its collider's footprint centre and bottom less the surface's, at the surface's turn 0 (tiles), on the
 *                grid: what the closer lays;
 *   gap          its gap there: for a course joint how far its rim lies from the face it continues, across it, over
 *                KIT.share of the face (positive proud, negative set back), or the slit under it when the grid raises
 *                it off the top by more; for an end cap how far its face lies off the run's end (negative: sunk into
 *                the run, which closes while no more than KIT.sink of its depth goes in; never more than KIT.flush
 *                away, the side that opens a gap);
 *   sunk         how far it is sunk into the surface where laid (tiles, 0 for none): into the top for a course (the
 *                grid laid it lower than measured), into the run for a cap; a closer may prefer the shallower fit;
 *   measured     where the fit test set it, off the grid (for reference);
 *   measuredGap  its gap there (0 for an end cap whose face meets the end);
 *   end          an end cap's (end, outer): which of the surface's run ends it closes (its own side at turn 0);
 *   meets     a corner cap's (outer): for each of its side faces at right angles to the run (a side of the surface at
 *             turn 0), the run ends of the kit's runs that face matches ("<piece>:<its own end side>"): the second run of
 *             the corner, checked at this turn.
 */
export interface JointFit {
  readonly piece: string;
  readonly on: string;
  readonly turn: 0 | 90 | 180 | 270;
  readonly offset: readonly [x: number, y: number, z: number];
  readonly gap: number;
  readonly sunk: number;
  readonly measured: readonly [x: number, y: number, z: number];
  readonly measuredGap: number;
  readonly end?: ShapeSide;
  readonly meets?: Readonly<Partial<Record<ShapeSide, readonly string[]>>>;
}

/**
 * The shifts that bring a joint piece set at `offset` (its collider's footprint centre and bottom less the surface's)
 * on a surface of half sides `whx`, `whz` (the piece's turned half sides `jhx`, `jhz`) onto the game's tile grid, the
 * surface's corner on it: its corner moved to each neighbouring grid point (core tileGridNeighbours), across on
 * TILE_STEP_ACROSS in x and z and up on TILE_STEP_UP, every combination.
 */
function gridShifts(
  offset: readonly [number, number, number],
  whx: number,
  whz: number,
  jhx: number,
  jhz: number,
): Array<[number, number, number]> {
  const d = [offset[0] + whx - jhx, offset[1], offset[2] + whz - jhz] as const;
  const steps = [TILE_STEP_ACROSS, TILE_STEP_UP, TILE_STEP_ACROSS] as const;
  const [xs, ys, zs] = d.map((v, i) => tileGridNeighbours(v, steps[i] ?? 1).map((n) => r3(n - v)));
  return (xs ?? []).flatMap((sx) =>
    (ys ?? []).flatMap((sy) => (zs ?? []).map((sz): [number, number, number] => [sx, sy, sz])),
  );
}

const plus = (o: readonly [number, number, number], s: readonly number[]): [number, number, number] => [
  r3(o[0] + (s[0] ?? 0)),
  r3(o[1] + (s[1] ?? 0)),
  r3(o[2] + (s[2] ?? 0)),
];

/** The smaller shift first (stable among equals). */
const shiftSize = (s: readonly number[]): number =>
  Math.abs(s[0] ?? 0) + Math.abs(s[1] ?? 0) + Math.abs(s[2] ?? 0);

/** One kit of a family: its surfaces share a measured height. */
export interface KitFacts {
  /** The height its surface pieces share (tiles). */
  readonly height: number;
  /** The module: its surfaces' and joint pieces' common visible heights, lengths and rises per tile. */
  readonly module: { readonly heights: number[]; readonly widths: number[]; readonly rises: number[] };
  /** The surface pieces each joint shape was measured on (none: the kit has no such surface). */
  readonly surfaces: Readonly<Record<JointShape, string[]>>;
  /** The pieces that close each joint shape, best first (none: an empty list). */
  readonly joints: Readonly<Record<JointShape, JointFit[]>>;
  /**
   * Its surfaces are leaves, not walls: thinner across their run ends than KIT.leaf (a door leaf, a pane). A leaf is
   * set in an opening: where two meet there is no seam to close, and no band is laid on one.
   */
  readonly leaf: boolean;
  /**
   * It is lower than its family's main kit (the one with the most surfaces): a rail, a fence, a half wall or a divider
   * beside the family's walls, whose top carries no storey: a course laid there is a deck on a railing or a ceiling on
   * a divider, so none is measured on it (its caps still are). A family of low walls only has them as its main kit,
   * so a coping course on them is still measured.
   */
  readonly low: boolean;
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const TURNS = [0, 90, 180, 270] as const;
type Turn = (typeof TURNS)[number];

const height = (p: KitPiece): number => p.shape.visible.max[1] - p.shape.visible.min[1];
const planX = (p: KitPiece): number => p.shape.visible.max[0] - p.shape.visible.min[0];
const planZ = (p: KitPiece): number => p.shape.visible.max[2] - p.shape.visible.min[2];

/**
 * Is a piece a surface a course is laid on: tall enough, with a level top, and seen from above a thin run, a corner or a
 * curve?
 */
function isSurface(p: KitPiece): boolean {
  const o = p.shape.outline;
  if (p.tile === false || height(p) < KIT.surfaceHeight || p.shape.slope !== undefined) return false;
  if (o === "straight") return Math.min(planX(p), planZ(p)) <= KIT.thin;
  return o === "corner" || o === "curve";
}

/**
 * Does a candidate's outline seen from above match a surface's, the joint's shape: a run on a run, a corner on a
 * corner, and on a curve a curve or a tile with one rounded corner?
 */
function outlineMatches(w: KitPiece, j: KitPiece): boolean {
  if (j.shape.outline === w.shape.outline) return true;
  return w.shape.outline === "curve" && j.shape.rounded !== undefined;
}

/**
 * The kits of one family (a catalog kit folder): its surfaces grouped by the height they share, each group of at least
 * KIT.minSurfaces a kit, with its joints measured over every piece of the family. A family with no such group has no
 * kit (an empty list): loose pieces belong to none.
 */
export function kitFacts(pieces: readonly KitPiece[]): KitFacts[] {
  const sorted = [...pieces].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const surfaces = sorted.filter(isSurface).sort((a, b) => height(a) - height(b));
  const groups: KitPiece[][] = [];
  for (const s of surfaces) {
    const g = groups[groups.length - 1];
    const last = g?.[g.length - 1];
    if (g && last && height(s) - height(last) <= KIT.cluster) g.push(s);
    else groups.push([s]);
  }
  const rims = new Map<string, Outline[]>();
  const rimsOf = (j: KitPiece): Outline[] => {
    let r = rims.get(j.id);
    if (!r) rims.set(j.id, (r = bottomOutlines(j)));
    return r;
  };
  const kits = groups.map(chaining).filter((g) => g.length >= KIT.minSurfaces);
  // the family's main kit: the most surfaces, the taller on a tie; a kit lower than it is low
  const median = (g: readonly KitPiece[]): number => {
    const h = g.map(height).sort((a, b) => a - b);
    return Math.round((h[Math.floor(h.length / 2)] ?? 0) * 100) / 100;
  };
  const main = [...kits].sort((a, b) => b.length - a.length || median(b) - median(a))[0];
  const mainHeight = main ? median(main) : 0;
  return kits.map((g) =>
    kitOf(
      g.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      sorted,
      rimsOf,
      median(g) < mainHeight - KIT.cluster,
    ),
  );
}

/**
 * The run ends of a surface: a straight run's two ends along its length; a corner's or a curve's sides whose end is
 * as thin across as a run (KIT.thin), its arms' ends.
 */
function runEnds(p: KitPiece): ShapeSide[] {
  const v = p.shape.visible;
  if (p.shape.outline === "straight")
    return v.max[0] - v.min[0] >= v.max[2] - v.min[2] ? ["E", "W"] : ["N", "S"];
  return (["N", "E", "S", "W"] as const).filter((s) => {
    const e = p.shape.ends[s];
    return e.across[1] - e.across[0] <= KIT.thin;
  });
}

/**
 * Do two ends meet as the ends of two runs laid end to end: the same heights and the same thickness across, each
 * within KIT.proud? Where across they lie is the placement's (a corner's arm ends off its centre), not the piece's.
 */
function meets(a: ShapeEnd, b: ShapeEnd): boolean {
  return (
    Math.abs(a.lo - b.lo) <= KIT.proud &&
    Math.abs(a.hi - b.hi) <= KIT.proud &&
    Math.abs(a.across[1] - a.across[0] - (b.across[1] - b.across[0])) <= KIT.proud
  );
}

/** Does surface `a` meet surface `b` end to end: one of `a`'s run ends against an end of `b` at some quarter turn? */
function chainsWith(a: KitPiece, b: KitPiece): boolean {
  return runEnds(a).some((side) =>
    TURNS.some((t) => meets(endAfterTurn(b.shape, OPPOSITE[side], t), a.shape.ends[side])),
  );
}

/**
 * The surfaces of a group that chain: each meets at least KIT.chains of the others end to end, the others chaining
 * too (dropping a piece may leave another with nothing to meet, so it is repeated until nothing more drops).
 */
function chaining(group: readonly KitPiece[]): KitPiece[] {
  let live = [...group];
  for (;;) {
    const next = live.filter(
      (a) => live.filter((b) => b.id !== a.id && chainsWith(a, b)).length >= KIT.chains,
    );
    if (next.length === live.length) return next;
    live = next;
  }
}

/** One kit: its surface pieces `kit` and the family's pieces `all` as joint candidates. */
function kitOf(
  kit: readonly KitPiece[],
  all: readonly KitPiece[],
  rimsOf: (j: KitPiece) => Outline[],
  low: boolean,
): KitFacts {
  const surfaces: Record<JointShape, string[]> = { straight: [], inner: [], outer: [], curve: [], end: [] };
  const joints: Record<JointShape, JointFit[]> = { straight: [], inner: [], outer: [], curve: [], end: [] };
  const heights = kit.map(height).sort((a, b) => a - b);
  const kitHeight = Math.round((heights[Math.floor(heights.length / 2)] ?? 0) * 100) / 100;
  for (const w of kit) {
    const o = w.shape.outline;
    const faces = topFaces(w);
    const shapes: Array<[JointShape, Face[]]> =
      o === "straight"
        ? [["straight", faces.long]]
        : o === "curve"
          ? [
              ["curve", faces.outer],
              ["inner", faces.inner],
            ]
          : [
              ["outer", faces.outer],
              ["inner", faces.inner],
            ];
    for (const [shape, faceSet] of shapes) {
      if (faceSet.length === 0) continue;
      surfaces[shape].push(w.id);
      // a kit lower than its family's main kit carries no course (its seams are not closed by one)
      if (low) continue;
      // the best piece of each height (the closer picks by the joint's height), the best heights first; a candidate's
      // own outline must be the surface's (a run on a run, a curve on a curve, a corner on a corner)
      const byHeight = new Map<number, JointFit>();
      for (const j of all) {
        if (j.id === w.id || j.tile === false || !outlineMatches(w, j)) continue;
        if (height(j) < KIT.minBand || height(j) > height(w) - KIT.lower) continue;
        // (a true-arc piece on a curve, laid as a continuous course round it, may stand CURVE_COURSE_PROUD proud: the
        // owner's decision of 2026-12-10; the closer lays such a fit only as a whole course, checked along its arc)
        const proud = shape === "curve" && j.shape.rounded !== undefined ? CURVE_COURSE_PROUD : KIT.proud;
        const best = bestCourseFit(w, j, faceSet, shape === "straight", rimsOf(j), faces.box, proud);
        if (!best) continue;
        const h = Math.round(height(j) / KIT.cluster);
        const had = byHeight.get(h);
        if (!had || rank([best, had])[0] === best) byHeight.set(h, best);
      }
      pushAll(joints[shape], rank([...byHeight.values()]).slice(0, KIT.keep));
    }
    if (o === "straight") {
      surfaces.end.push(w.id);
      // both run ends, each measured: a cap is laid at an end only from that end's own profile
      const runs = kit.filter((r) => r.shape.outline === "straight");
      for (const end of runEnds(w)) {
        const ends: JointFit[] = [];
        const corners: JointFit[] = [];
        for (const j of all) {
          if (j.id === w.id || j.tile === false || j.shape.outline !== "cap") continue;
          const e = endFit(w, j, end, runs);
          if (!e) continue;
          ends.push(e.fit);
          pushAll(corners, e.corners);
        }
        pushAll(joints.end, rank(ends).slice(0, KIT.keep));
        if (corners.length > 0) {
          if (!surfaces.outer.includes(w.id)) surfaces.outer.push(w.id);
          // the best pieces, each at the fewest turns that between them close every corner it closes: a turn is kept
          // when it meets a second run end on a side no better turn of that piece already meets
          const ranked = rank(corners);
          const best = new Set(
            ranked
              .map((f) => f.piece)
              .filter((p, i, a) => a.indexOf(p) === i)
              .slice(0, KIT.keep),
          );
          const covered = new Set<string>();
          for (const f of ranked) {
            if (!best.has(f.piece)) continue;
            const adds = Object.entries(f.meets ?? {}).flatMap(([side, ids]) =>
              ids.map((id) => `${f.piece} ${side} ${id}`).filter((k) => !covered.has(k)),
            );
            if (adds.length === 0) continue;
            for (const k of adds) covered.add(k);
            joints.outer.push(f);
          }
        }
      }
    }
  }
  for (const s of JOINT_SHAPES) surfaces[s].sort();
  // the module of the kit's own pieces: its surfaces and the pieces that close its joints
  const ids = new Set([
    ...kit.map((p) => p.id),
    ...JOINT_SHAPES.flatMap((s) => joints[s].map((f) => f.piece)),
  ]);
  const members = all.filter((p) => ids.has(p.id));
  // (a height is common to the kit when pieces of it share it, or when one joint piece closes the joints of at least
  // KIT.minCount of its surfaces: a course's own strip on every wall is a module height though it is one piece)
  const on = new Map<string, Set<string>>();
  for (const s of JOINT_SHAPES)
    for (const f of joints[s]) on.set(f.piece, (on.get(f.piece) ?? new Set()).add(f.on));
  const shared = members.filter(
    (p) => height(p) < kitHeight - KIT.cluster && (on.get(p.id)?.size ?? 0) >= KIT.minCount,
  );
  const thick = kit
    .filter((p) => p.shape.outline === "straight")
    .map((p) => Math.min(planX(p), planZ(p)))
    .sort((a, b) => a - b);
  return {
    height: kitHeight,
    module: {
      heights: common([...members, ...shared].map(height)),
      widths: common(members.map((p) => Math.max(planX(p), planZ(p)))),
      rises: common(members.flatMap((p) => (p.shape.slope === undefined ? [] : [Math.abs(p.shape.slope)]))),
    },
    surfaces,
    joints,
    leaf: (thick[Math.floor(thick.length / 2)] ?? Infinity) < KIT.leaf,
    low,
  };
}

/** Best first: the smaller gap where it is laid either way, then the piece id and the turn (stable). */
const rank = (fits: JointFit[]): JointFit[] =>
  [...fits].sort(
    (a, b) =>
      Math.abs(a.gap) - Math.abs(b.gap) ||
      (a.piece < b.piece ? -1 : a.piece > b.piece ? 1 : 0) ||
      a.turn - b.turn,
  );

/** The common values of some extents: clusters within KIT.cluster holding KIT.minCount or more, most frequent first. */
export function common(values: readonly number[]): number[] {
  const v = values.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const x of v) {
    const g = groups[groups.length - 1];
    const last = g?.[g.length - 1];
    if (g && last !== undefined && x - last <= KIT.cluster) g.push(x);
    else groups.push([x]);
  }
  return groups
    .filter((g) => g.length >= KIT.minCount)
    .map((g) => ({ n: g.length, v: Math.round((g[Math.floor(g.length / 2)] ?? 0) * 100) / 100 }))
    .sort((a, b) => b.n - a.n || a.v - b.v)
    .slice(0, KIT.maxValues)
    .map((g) => g.v);
}

/** Points of an outline seen from above, each with the way out of the piece there (a unit vector). */
export interface Face {
  readonly xs: Float32Array;
  readonly zs: Float32Array;
  readonly ox: Float32Array;
  readonly oz: Float32Array;
}

/** A set of points seen from above, hashed for nearness, each with its way out. */
class PlanHash {
  private readonly cells = new Map<string, number[]>();
  constructor(
    readonly face: Face,
    private readonly cell: number,
  ) {
    for (let i = 0; i < face.xs.length; i++) {
      const k = this.key(Math.floor((face.xs[i] ?? 0) / cell), Math.floor((face.zs[i] ?? 0) / cell));
      const l = this.cells.get(k);
      if (l) l.push(i);
      else this.cells.set(k, [i]);
    }
  }
  private key(i: number, k: number): string {
    return `${String(i)},${String(k)}`;
  }
  /** The indices of the points in the cells within `d` of (x, z). */
  *around(x: number, z: number, d: number): Generator<number> {
    const r = Math.ceil(d / this.cell);
    const gi = Math.floor(x / this.cell);
    const gk = Math.floor(z / this.cell);
    for (let i = gi - r; i <= gi + r; i++)
      for (let k = gk - r; k <= gk + r; k++) yield* this.cells.get(this.key(i, k)) ?? [];
  }
  /** Is a point within `d` of (x, z)? */
  near(x: number, z: number, d: number): boolean {
    for (const j of this.around(x, z, d))
      if (Math.hypot((this.face.xs[j] ?? 0) - x, (this.face.zs[j] ?? 0) - z) <= d) return true;
    return false;
  }
  /**
   * The nearest distance across the way (nx, nz) from (x, z) to a point facing that way (within 45°), among the points
   * no farther than `along` from it sideways and `reach` across, signed: positive out along (nx, nz), negative in;
   * Infinity when none is. The distance between two faces, read without the samples' own spacing along them.
   */
  across(x: number, z: number, nx: number, nz: number, reach: number, along: number): number {
    let best = Infinity;
    for (const j of this.around(x, z, Math.hypot(reach, along))) {
      if ((this.face.ox[j] ?? 0) * nx + (this.face.oz[j] ?? 0) * nz < 0.7) continue;
      const dx = (this.face.xs[j] ?? 0) - x;
      const dz = (this.face.zs[j] ?? 0) - z;
      const d = dx * nx + dz * nz;
      if (Math.abs(d) <= reach && Math.abs(d) < Math.abs(best) && Math.abs(dx * nz - dz * nx) <= along)
        best = d;
    }
    return best;
  }
}

/** How far out the silhouette test looks for more of a section beside a point (a bevel or a lip is less, tiles). */
const SILHOUETTE_REACH = 0.15;

/**
 * The outline seen from above of a piece's side surface between heights `from` and `to` (above its collider's bottom):
 * each side point (normal within 60° of level; one per 0.01 cell seen from above) with the way out of the piece's
 * section there (the side of the point the section is not on), kept when no point of the section lies farther out
 * beside it within SILHOUETTE_REACH (the silhouette, so a bevel does not hide the face beside it).
 */
function bandOutline(p: KitPiece, from: number, to: number): Face {
  const s = p.samples;
  const n = s.points.length / 3;
  const c = p.geom.boundsCenter;
  const bottom = c.y - p.geom.size.y / 2;
  const sx: number[] = [];
  const sz: number[] = [];
  const side: Array<{ x: number; z: number; hx: number; hz: number }> = [];
  const seen = new Set<string>();
  const seenSection = new Set<string>();
  for (let i = 0; i < n; i++) {
    const y = (s.points[i * 3 + 1] ?? 0) - bottom;
    if (y < from || y > to) continue;
    const x = (s.points[i * 3] ?? 0) - c.x;
    const z = (s.points[i * 3 + 2] ?? 0) - c.z;
    const cell = `${String(Math.round(x * 100))},${String(Math.round(z * 100))}`;
    if (!seenSection.has(cell)) {
      seenSection.add(cell);
      sx.push(x);
      sz.push(z);
    }
    if (Math.abs(s.normals[i * 3 + 1] ?? 0) > 0.5 || seen.has(cell)) continue;
    const hx = s.normals[i * 3] ?? 0;
    const hz = s.normals[i * 3 + 2] ?? 0;
    const l = Math.hypot(hx, hz);
    if (!(l > 0)) continue;
    seen.add(cell);
    side.push({ x, z, hx: hx / l, hz: hz / l });
  }
  const zero = new Float32Array(0);
  const section = new PlanHash(
    { xs: Float32Array.from(sx), zs: Float32Array.from(sz), ox: zero, oz: zero },
    0.02,
  );
  const probe = 0.04;
  const out: Array<{ x: number; z: number; ox: number; oz: number }> = [];
  for (const q of side) {
    const a = section.near(q.x + probe * q.hx, q.z + probe * q.hz, 0.015);
    const b = section.near(q.x - probe * q.hx, q.z - probe * q.hz, 0.015);
    if (a === b) continue;
    const ox = a ? -q.hx : q.hx;
    const oz = a ? -q.hz : q.hz;
    let outer = true;
    const ahead = { x: q.x + (ox * SILHOUETTE_REACH) / 2, z: q.z + (oz * SILHOUETTE_REACH) / 2 };
    for (const j of section.around(ahead.x, ahead.z, 0.08)) {
      const dx = (section.face.xs[j] ?? 0) - q.x;
      const dz = (section.face.zs[j] ?? 0) - q.z;
      const out1 = dx * ox + dz * oz;
      if (out1 > KIT.flush / 2 && out1 <= SILHOUETTE_REACH && Math.abs(dx * oz - dz * ox) <= KIT.along / 2) {
        outer = false;
        break;
      }
    }
    if (outer) out.push({ x: q.x, z: q.z, ox, oz });
  }
  return {
    xs: Float32Array.from(out.map((q) => q.x)),
    zs: Float32Array.from(out.map((q) => q.z)),
    ox: Float32Array.from(out.map((q) => q.ox)),
    oz: Float32Array.from(out.map((q) => q.oz)),
  };
}

/** A face turned clockwise seen from above by a quarter-turn multiple (its ways out with it). */
function turnFace(f: Face, turn: Turn): Face {
  if (turn === 0) return f;
  const n = f.xs.length;
  const xs = new Float32Array(n);
  const zs = new Float32Array(n);
  const ox = new Float32Array(n);
  const oz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = rotateXZ(f.xs[i] ?? 0, f.zs[i] ?? 0, turn);
    const o = rotateXZ(f.ox[i] ?? 0, f.oz[i] ?? 0, turn);
    xs[i] = p.x;
    zs[i] = p.z;
    ox[i] = o.x;
    oz[i] = o.z;
  }
  return { xs, zs, ox, oz };
}

/** The points of a face that pass `keep` (none: no face). */
function subFace(f: Face, keep: (i: number) => boolean): Face[] {
  const idx: number[] = [];
  for (let i = 0; i < f.xs.length; i++) if (keep(i)) idx.push(i);
  if (idx.length === 0) return [];
  const pick = (a: Float32Array): Float32Array => Float32Array.from(idx.map((i) => a[i] ?? 0));
  return [{ xs: pick(f.xs), zs: pick(f.zs), ox: pick(f.ox), oz: pick(f.oz) }];
}

/**
 * The faces of a surface's top: its outline within KIT.band of its top, sorted into its long faces (a straight run: the
 * two faces along its length), outer faces (turned away from the inside corner) and inner faces (turned towards it).
 */
export function topFaces(w: KitPiece): {
  long: Face[];
  outer: Face[];
  inner: Face[];
  /** The top section's box seen from above: min x, max x, min z, max z. */
  box: [number, number, number, number];
} {
  const v = w.shape.visible;
  const f = bandOutline(w, v.max[1] - KIT.band, v.max[1] + 1);
  const box = faceBox(f);
  if (w.shape.outline === "straight") {
    const alongX = v.max[0] - v.min[0] >= v.max[2] - v.min[2];
    const way = alongX ? f.oz : f.ox;
    return {
      long: [...subFace(f, (i) => (way[i] ?? 0) >= 0.7), ...subFace(f, (i) => (way[i] ?? 0) <= -0.7)],
      outer: [],
      inner: [],
      box,
    };
  }
  const q = insidePoint(w.shape.inside, v);
  if (!q) return { long: [], outer: [], inner: [], box };
  const facing = (i: number): number => {
    const dx = (f.xs[i] ?? 0) - q.x;
    const dz = (f.zs[i] ?? 0) - q.z;
    const l = Math.hypot(dx, dz);
    return l > 0 ? (dx * (f.ox[i] ?? 0) + dz * (f.oz[i] ?? 0)) / l : 0;
  };
  return {
    long: [],
    outer: subFace(f, (i) => facing(i) >= 0.7),
    inner: subFace(f, (i) => facing(i) <= -0.7),
    box,
  };
}

/** The middle of the inside corner quarter of a visible box. */
function insidePoint(c: BoxCorner | undefined, v: PieceShape["visible"]): { x: number; z: number } | null {
  if (c === undefined) return null;
  const dx = v.max[0] - v.min[0];
  const dz = v.max[2] - v.min[2];
  const x = c === "SW" || c === "NW" ? v.min[0] + dx / 8 : v.max[0] - dx / 8;
  const z = c === "SW" || c === "SE" ? v.min[2] + dz / 8 : v.max[2] - dz / 8;
  return { x, z };
}

/** A piece's bottom outline at one turn, about its footprint centre, with its turned footprint and visible box. */
interface Outline {
  readonly turn: Turn;
  readonly hash: PlanHash;
  /** Its turned collider footprint's half sides. */
  readonly hx: number;
  readonly hz: number;
  /** Its turned visible box seen from above: min x, max x, min z, max z. */
  readonly plan: readonly [number, number, number, number];
  /** Its visible bottom above its collider's bottom. */
  readonly bottom: number;
}

/** A piece's outline within KIT.band of its bottom (at most half its height), unturned. */
export function bottomFace(j: KitPiece): Face {
  const v = j.shape.visible;
  return bandOutline(j, v.min[1] - 1, v.min[1] + Math.min(KIT.band, height(j) / 2));
}

/** A piece's bottom outline at each quarter turn. */
function bottomOutlines(j: KitPiece): Outline[] {
  const face = bottomFace(j);
  return TURNS.map((t) => bottomOutline(j, turnFace(face, t), t));
}

function bottomOutline(j: KitPiece, face: Face, turn: Turn): Outline {
  const v = j.shape.visible;
  const odd = turn === 90 || turn === 270;
  return {
    turn,
    hash: new PlanHash(face, KIT.flush),
    hx: (odd ? j.geom.size.z : j.geom.size.x) / 2,
    hz: (odd ? j.geom.size.x : j.geom.size.z) / 2,
    plan: turnedPlan(v, turn),
    bottom: v.min[1],
  };
}

/** A visible box turned clockwise by a quarter-turn multiple: its min and max x and z. */
function turnedPlan(v: PieceShape["visible"], turn: Turn): [number, number, number, number] {
  const a = rotateXZ(v.min[0], v.min[2], turn);
  const b = rotateXZ(v.max[0], v.max[2], turn);
  return [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.z, b.z), Math.max(a.z, b.z)];
}

/**
 * Would `j` laid on `w` at `turn` and `offset` (its collider's footprint centre and bottom less `w`'s) show a drawn face
 * in the plane of a drawn face of `w` facing the same way, over KIT.flicker.area (KIT.flicker)?
 */
export function flickersOn(
  w: PieceShape["visible"],
  j: PieceShape["visible"],
  turn: Turn,
  offset: readonly [number, number, number],
): boolean {
  const [x0, x1, z0, z1] = turnedPlan(j, turn);
  const b = {
    min: [x0 + offset[0], j.min[1] + offset[1], z0 + offset[2]],
    max: [x1 + offset[0], j.max[1] + offset[1], z1 + offset[2]],
  };
  for (let k = 0; k < 3; k++) {
    const [u, v] = [0, 1, 2].filter((i) => i !== k) as [number, number];
    const du = Math.min(w.max[u] ?? 0, b.max[u] ?? 0) - Math.max(w.min[u] ?? 0, b.min[u] ?? 0);
    const dv = Math.min(w.max[v] ?? 0, b.max[v] ?? 0) - Math.max(w.min[v] ?? 0, b.min[v] ?? 0);
    if (du <= 0 || dv <= 0 || du * dv < KIT.flicker.area) continue;
    for (const side of ["min", "max"] as const)
      if (Math.abs((w[side][k] ?? 0) - (b[side][k] ?? 0)) <= KIT.flicker.gap) return true;
  }
  return false;
}

/** The box seen from above of a face's points. */
function faceBox(f: Face): [number, number, number, number] {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < f.xs.length; i++) {
    x0 = Math.min(x0, f.xs[i] ?? 0);
    x1 = Math.max(x1, f.xs[i] ?? 0);
    z0 = Math.min(z0, f.zs[i] ?? 0);
    z1 = Math.max(z1, f.zs[i] ?? 0);
  }
  return [x0, x1, z0, z1];
}

/**
 * How far `rim` (moved by ox, oz) lies from face `f` across it: the KIT.share quantile over the face's points of the
 * distance to the nearest outline point of the rim facing the same way beside it, signed by the side most of the face's
 * points find the rim on (positive: proud, out of the face; negative: set back); Infinity when more than the rest of
 * the face has none within KIT.proud (the rim does not follow the face).
 */
function faceGap(
  f: Face,
  box: readonly number[],
  rim: Outline,
  ox: number,
  oz: number,
  proud: number = KIT.proud,
): number {
  // a piece whose box does not reach over most of the face cannot close it
  const [fx0 = 0, fx1 = 0, fz0 = 0, fz1 = 0] = box;
  const [px0, px1, pz0, pz1] = rim.plan;
  // (how much of the face it must reach over: the fit limit's, whatever its own allowance)
  const reachX = Math.min(fx1, px1 + ox) - Math.max(fx0, px0 + ox) + KIT.proud;
  const reachZ = Math.min(fz1, pz1 + oz) - Math.max(fz0, pz0 + oz) + KIT.proud;
  if (reachX < KIT.share * (fx1 - fx0) || reachZ < KIT.share * (fz1 - fz0)) return Infinity;
  const n = f.xs.length;
  if (n === 0) return Infinity;
  const allowed = n - Math.ceil(KIT.share * n);
  const gaps: number[] = [];
  let missed = 0;
  for (let i = 0; i < n; i++) {
    const d = rim.hash.across(
      (f.xs[i] ?? 0) - ox,
      (f.zs[i] ?? 0) - oz,
      f.ox[i] ?? 0,
      f.oz[i] ?? 0,
      proud,
      KIT.along,
    );
    if (d === Infinity && ++missed > allowed) return Infinity;
    gaps.push(d);
  }
  const found = gaps.filter((d) => d !== Infinity).sort((a, b) => a - b);
  const median = found[Math.floor(found.length / 2)] ?? 0;
  const size = gaps.map((d) => Math.abs(d)).sort((a, b) => a - b)[Math.ceil(KIT.share * n) - 1] ?? Infinity;
  return median < 0 ? -size : size;
}

/**
 * The best placement of `j` on top of `w` for a course joint over `faces`: tried at each turn, its footprint lined up
 * with `w`'s at each side's edges or centred, covering KIT.cover of `w`'s top section (`top`, seen from above: it closes
 * the slit, not only a face); its gap is the face's (`any`: the best face; else the worst of them, every face must
 * close). Null when no placement brings it within `proud` (KIT.proud; a true-arc course on a curve, CURVE_COURSE_PROUD).
 */
function bestCourseFit(
  w: KitPiece,
  j: KitPiece,
  faces: readonly Face[],
  any: boolean,
  rims: readonly Outline[],
  top: readonly [number, number, number, number],
  proud: number,
): JointFit | null {
  const whx = w.geom.size.x / 2;
  const whz = w.geom.size.z / 2;
  const boxes = faces.map(faceBox);
  const [tx0, tx1, tz0, tz1] = top;
  const topArea = Math.max(1e-6, (tx1 - tx0) * (tz1 - tz0));
  const gapAt = (rim: Outline, ox: number, oz: number): number => {
    const gaps = faces.map((f, k) => faceGap(f, boxes[k] ?? [], rim, ox, oz, proud));
    const sizes = gaps.map((g) => Math.abs(g));
    const pick = any ? minOf(sizes) : maxOf(sizes);
    return gaps[sizes.indexOf(pick)] ?? Infinity;
  };
  let best: JointFit | null = null;
  for (const rim of rims) {
    if (rim.hash.face.xs.length === 0) continue;
    const xOffsets = [...new Set([0, -whx + rim.hx, whx - rim.hx].map(r3))];
    const zOffsets = [...new Set([0, -whz + rim.hz, whz - rim.hz].map(r3))];
    const [px0, px1, pz0, pz1] = rim.plan;
    for (const ox of xOffsets)
      for (const oz of zOffsets) {
        const overlap =
          Math.max(0, Math.min(tx1, px1 + ox) - Math.max(tx0, px0 + ox)) *
          Math.max(0, Math.min(tz1, pz1 + oz) - Math.max(tz0, pz0 + oz));
        if (overlap < KIT.cover * topArea) continue;
        const gap = gapAt(rim, ox, oz);
        // (proud up to the piece's allowance; set back, never past the fit limit)
        if (!(gap <= proud && gap >= -KIT.proud)) continue;
        // laid on the grid, at the neighbouring grid point where it closes best: across, the face's gap where it
        // lands; up, a rise leaves a slit under it (never more than flush), a drop sinks it into the top (closing
        // while no more than KIT.sink of it goes in)
        const measured: [number, number, number] = [ox, r3(w.shape.visible.max[1] - rim.bottom), oz];
        const acrossAt = new Map<string, number>();
        for (const shift of gridShifts(measured, whx, whz, rim.hx, rim.hz).sort(
          (a, b) => shiftSize(a) - shiftSize(b),
        )) {
          const key = `${String(shift[0])},${String(shift[2])}`;
          let across = acrossAt.get(key);
          if (across === undefined) {
            across = shift[0] === 0 && shift[2] === 0 ? gap : gapAt(rim, ox + shift[0], oz + shift[2]);
            acrossAt.set(key, across);
          }
          const rise = shift[1];
          if (!(across <= proud && across >= -KIT.proud) || rise > KIT.flush || -rise > KIT.sink * height(j))
            continue;
          if (flickersOn(w.shape.visible, j.shape.visible, rim.turn, plus(measured, shift))) continue;
          const fit: JointFit = {
            piece: j.id,
            on: w.id,
            turn: rim.turn,
            offset: plus(measured, shift),
            gap: r3(rise > Math.abs(across) ? rise : across),
            sunk: r3(Math.max(0, -rise)),
            measured,
            measuredGap: r3(gap),
          };
          if (!best || rank([best, fit])[0] === fit) best = fit;
        }
      }
  }
  return best;
}

const OPPOSITE: Readonly<Record<ShapeSide, ShapeSide>> = { N: "S", S: "N", E: "W", W: "E" };
const CLOCKWISE: Readonly<Record<ShapeSide, ShapeSide>> = { N: "E", E: "S", S: "W", W: "N" };
const ANTICLOCKWISE: Readonly<Record<ShapeSide, ShapeSide>> = { N: "W", W: "S", S: "E", E: "N" };

/**
 * Does end `j` match end `w`: cover it (heights and across, short by at most KIT.flush) and stand past it by at most
 * KIT.proud on every side (a cap made for that end, not any bigger thing that happens to hide it)?
 */
function covers(j: ShapeEnd, w: ShapeEnd): boolean {
  const within = (out: number): boolean => out >= -KIT.flush && out <= KIT.proud;
  return (
    within(w.lo - j.lo) &&
    within(j.hi - w.hi) &&
    within(w.across[0] - j.across[0]) &&
    within(j.across[1] - w.across[1])
  );
}

/**
 * The end profile a piece turned `turn` shows on `side`: its own end on the side that turns to face `side`, its across
 * reversed where the turn reverses that axis (a quarter turn clockwise takes x to -z and z to x).
 */
export function endAfterTurn(p: PieceShape, side: ShapeSide, turn: Turn): ShapeEnd {
  let from: ShapeSide = side;
  for (let k = 0; k < turn / 90; k++) from = ANTICLOCKWISE[from];
  const e = p.ends[from];
  const xSide = from === "N" || from === "S";
  const flip = turn === 180 || (turn === 90 && xSide) || (turn === 270 && !xSide);
  return flip ? { lo: e.lo, hi: e.hi, across: [-e.across[1], -e.across[0]] } : e;
}

/** The way out of a piece through each side at turn 0 (x, z). */
const OUT: Readonly<Record<ShapeSide, readonly [number, number]>> = {
  N: [0, 1],
  E: [1, 0],
  S: [0, -1],
  W: [-1, 0],
};

/** An end on `side` moved by (sx, sz): its extent across moves by the shift along that side. */
function shiftEnd(e: ShapeEnd, side: ShapeSide, sx: number, sz: number): ShapeEnd {
  const d = side === "N" || side === "S" ? sx : sz;
  return { lo: e.lo, hi: e.hi, across: [e.across[0] + d, e.across[1] + d] };
}

/** The quarter turn that brings a piece's own side `own` to face `side`. */
function turnBringing(own: ShapeSide, side: ShapeSide): Turn {
  let from: ShapeSide = side;
  for (const t of TURNS) {
    if (from === own) return t;
    from = ANTICLOCKWISE[from];
  }
  return 0;
}

/**
 * Does cap `j` close run end `end` of straight run `w`: set flush against that end at some turn, its facing end
 * matches the run's end profile? The end fit is its best such turn (laid on the grid); the corner fits are the turns at
 * which one of its side faces, at right angles to the run, also matches a run end of one of the kit's `runs` (that run
 * turned to face it): a cap that closes `w`'s end and that run's at a convex corner.
 */
function endFit(
  w: KitPiece,
  j: KitPiece,
  end: ShapeSide,
  runs: readonly KitPiece[],
): { fit: JointFit; corners: JointFit[] } | null {
  const v = w.shape.visible;
  const we = w.shape.ends[end];
  const facing = OPPOSITE[end];
  const [ux, uz] = OUT[end];
  const span = (e: ShapeEnd): [number, number] => [e.across[1] - e.across[0], e.hi - e.lo];
  const [ww, wh] = span(we);
  // its face against the end matches the end, and its back face (shown past the end) spans most of it
  const ends = (t: Turn): boolean => {
    const [bw, bh] = span(endAfterTurn(j.shape, end, t));
    return covers(endAfterTurn(j.shape, facing, t), we) && bw >= KIT.back * ww && bh >= KIT.back * wh;
  };
  const fits = TURNS.filter(ends).flatMap((t): JointFit[] => {
    // flush against the end: the cap's visible facing side on the run's visible end, its footprint centred across
    const [jx0, jx1, jz0, jz1] = turnedPlan(j.shape.visible, t);
    const measured: [number, number, number] =
      end === "E"
        ? [r3(v.max[0] - jx0), 0, 0]
        : end === "W"
          ? [r3(v.min[0] - jx1), 0, 0]
          : end === "N"
            ? [0, 0, r3(v.max[2] - jz0)]
            : [0, 0, r3(v.min[2] - jz1)];
    // laid on the grid, at the neighbouring grid point where it closes best: along the run the grid moves the cap's
    // face off the end (a slit: never more than flush) or into the run (closing while no more than KIT.sink of its
    // depth goes in); across, its face must still match the end
    const odd = t === 90 || t === 270;
    const depth = ux !== 0 ? jx1 - jx0 : jz1 - jz0;
    const laid = gridShifts(
      measured,
      w.geom.size.x / 2,
      w.geom.size.z / 2,
      (odd ? j.geom.size.z : j.geom.size.x) / 2,
      (odd ? j.geom.size.x : j.geom.size.z) / 2,
    )
      .map((shift) => ({ shift, along: r3(shift[0] * ux + shift[2] * uz) }))
      .filter(
        ({ shift, along }) =>
          along <= KIT.flush &&
          -along <= KIT.sink * depth &&
          shift[1] === 0 &&
          covers(shiftEnd(endAfterTurn(j.shape, facing, t), facing, shift[0], shift[2]), we) &&
          !flickersOn(v, j.shape.visible, t, plus(measured, shift)),
      )
      .sort((a, b) => Math.abs(a.along) - Math.abs(b.along) || shiftSize(a.shift) - shiftSize(b.shift))[0];
    if (!laid) return [];
    return [
      {
        piece: j.id,
        on: w.id,
        turn: t,
        offset: plus(measured, laid.shift),
        gap: laid.along,
        sunk: r3(Math.max(0, -laid.along)),
        measured,
        measuredGap: 0,
        end,
      },
    ];
  });
  const best = rank(fits)[0];
  if (!best) return null;
  const corners = fits.flatMap((f): JointFit[] => {
    const meets: Partial<Record<ShapeSide, string[]>> = {};
    for (const side of [CLOCKWISE[facing], ANTICLOCKWISE[facing]]) {
      const cap = endAfterTurn(j.shape, side, f.turn);
      const met = runs.flatMap((r) =>
        runEnds(r)
          .filter((re) =>
            covers(cap, endAfterTurn(r.shape, OPPOSITE[side], turnBringing(re, OPPOSITE[side]))),
          )
          .map((re) => `${r.id}:${re}`),
      );
      if (met.length > 0) meets[side] = met.sort();
    }
    return Object.keys(meets).length > 0 ? [{ ...f, meets }] : [];
  });
  return { fit: best, corners };
}
