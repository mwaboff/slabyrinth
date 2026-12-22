/**
 * Generator 8 (`assemblies`): each assembly placement's pieces, read on their measured shapes (the drawn box and ends
 * of palette/pieceShapes.ts or of the plan's snapshot, the envelopes of palette/pieceSilhouettes.ts: palette/
 * pieceShape.ts), never on collider boxes; a piece no table or snapshot measured is not judged (it is taken to hold
 * whatever comes near its box, and to flicker with nothing):
 *
 *   verify_assembly_floating  (warning) a group of the placement's touching pieces (envelopes within `FLOAT.gap`, the
 *                             support slack, of each other) that reaches neither the placement's ground (where its
 *                             mount puts its base, below any lift; an air mount has none, and its largest group holds
 *                             itself) nor a piece of another element: one per group, its pieces, part and height above
 *                             what is under it (a group that would stand on its ground but for the placement's lift names the lift:
 *                             from generator 9 a note, since a lift says it is meant to hang). A group made only of `apart`
 *                             parts is meant to stand or hang free and is not reported;
 *   verify_assembly_walk      generator 9 (compile/verify/assemblyWalk.ts): a stated way that fails, a floor nobody reaches;
 *   verify_assembly_flicker   (info) pairs of the placement's pieces with large faces in one plane: two tops, or two
 *                             sides facing the same way (parallel turns only), closer than `COPLANAR.gap` over at least
 *                             `COPLANAR.area` of face both measured shapes hold, exposed (no third piece's envelope
 *                             over it) at `COPLANAR.share` of the points read: the overlap meter's rule (scene3d
 *                             checks/overlap/pairs.ts) on measured shapes. Not reported: what the builder lays by
 *                             construction, so following the hint clears every pair that is, under util/tileGrid.ts
 *                             TILE_GRID_ASSUMED `sectionOverlapFlickers`: of two sections of one joined part, the faces
 *                             whose plane the move between them keeps; two consecutive sections of one path-following
 *                             part (its joint, at any turn); two pieces at one of a shell's own joints (Placed.shell,
 *                             arrange/piece.ts shellJoint: what a shape helper overlaps by construction, its courses,
 *                             bands, cap and top among themselves); and two tiles of one piece whose colliders abut on its
 *                             module (they meet only by their drawn overhang: how a kit is laid). Two tiles otherwise follow
 *                             the game's assumed rules (`sameOverlapFlickers` for two of one piece,
 *                             `sharedPlaneFlickers` for the tops of two different ones). One per placement, its count.
 *
 * The readings (`floatingGroups`, `flickerPairs`) are pure over posed pieces in any frame whose y is up, so a design
 * alone is judged by the same (agent/assemblyCheck.ts). Their cost is bounded by design: floating settles every piece
 * its drawn boxes can settle and reads silhouettes only along the edges that decide a piece's verdict (not where the
 * drawn boxes, turned as they stand, are apart, and no farther than the gap), each reading kept by the two pieces and
 * their relative pose (palette/pieceShape.ts measuredPairWithin: first on a lattice of poses, so pairs at nearly one
 * pose, as a ring's neighbours stand, share a reading; `PAIR_READINGS` counts the readings made), so repeated
 * placements and regular operators read each pose about once.
 */
import type { CompileDiagnosticCode, Placement } from "../../contracts/compiler";
import type { Assembly, AssemblyPart, MapPlan } from "../../contracts/plan";
import { drawnBox, planIndex, shapeOf, type Box, type Pose } from "../../arrange/jointsShape";
import {
  shellJoint,
  type FlushJoint,
  type PathSection,
  type PieceGroup,
  type Placed,
  type ShellPlace,
} from "../../arrange/piece";
import { withPlanMeasures } from "../../palette/planMeasures";
import { planPointOf as framePointOf } from "../../arrange/instance";
import { designFloors, designPieces } from "../../resolve/level/assemblies";
import type { MeasuredShape } from "../../palette/measured";
import { measuredInside, measuredPairWithin, measuredSilhouette } from "../../palette/pieceShape";
import { silhouetteBox } from "../../palette/silhouette";
import { maxOf, minOf } from "../../util/lists";
import { buildCache } from "../../util/build";
import { COPLANAR_RULE, SUPPORT_SLACK } from "../../util/sharedChecks";
import { restsOn } from "../../util/sunk";
import { TILE_GRID_ASSUMED } from "../../util/tileGrid";
import { overlapArea, rotateXZ, turnedHalfExtents, type PlanPoint } from "../../util/turn";
import { designWalk, WALK_CODE, walkFindings } from "./assemblyWalk";
import type { VerifiedSet, VerifyCtx } from "./context";
import { planPointOf } from "./placements";
import {
  BOTH_HINT,
  bothWords,
  GROUND_CODE,
  noFloorHint,
  noFloorWords,
  SUNK_HINT,
  sunkWords,
  UNEVEN_HINT,
  unevenWords,
  type GroundMeasure,
} from "./groundWords";
import type { PieceFinding } from "./joints";
import { round2, tilesWord } from "./words";

/** The codes this file emits (VERIFY_CODES lists them). */
export const ASSEMBLY_CHECK_CODES = [
  "verify_assembly_floating",
  "verify_assembly_flicker",
  GROUND_CODE,
  WALK_CODE,
] as const satisfies readonly CompileDiagnosticCode[];

export const FLOAT = {
  /** A piece this near what is under it, or beside it, rests on it or touches it (tiles: verify's support slack). */
  gap: SUPPORT_SLACK,
} as const;

/**
 * The overlap meter's coplanar rule (util/sharedChecks.ts COPLANAR_RULE: gap, area and share, which scene3d reads on
 * meshes), read on measured shapes, with what reading on measured shapes adds.
 */
export const COPLANAR = {
  ...COPLANAR_RULE,
  /** A point this far off the face, outward, is read for what covers it (tiles). */
  probe: 0.03,
  /**
   * How far in from its measured edges a face is taken to start (tiles): a measured end holds every point within 0.05
   * of its side's extreme (palette/measured.ts MeasuredShape.ends), so a bevel that far behind the face widens it: a
   * face's edges that near are not read as face (the scene worker's meter reads the meshes themselves).
   */
  band: 0.05,
} as const;

/** A piece as these checks read it: where it stands, the part that laid it, and whether the game draws it as a tile. */
export interface PosedPiece {
  readonly pose: Pose;
  readonly group?: PieceGroup;
  readonly tile: boolean;
  /** Where it stands in its placement's own frame (the design's), as resolve laid it, when known. */
  readonly laid?: { readonly x: number; readonly y: number; readonly z: number };
  /** The section of a laid path it is (Placed.section; inPathOrder reads it from the laid design). */
  readonly section?: PathSection;
  /** The flush joints it is a side of (Placed.flush; inPathOrder reads them from the laid design). */
  readonly flush?: readonly FlushJoint[];
  /** Its place in a shell a shape helper laid (Placed.shell; inPathOrder reads it from the laid design). */
  readonly shell?: ShellPlace;
}

/** A group of pieces with nothing under it: its pieces (indices), the part it is read at, where, and how high. */
export interface FloatingGroup {
  readonly pieces: readonly number[];
  readonly path: string;
  readonly at: readonly [x: number, y: number, z: number];
  /** Its lowest point above what is under it (the base when nothing is); null when nothing is at all. */
  readonly above: number | null;
}

/** The gap between two boxes (0 when they meet). */
function boxGap(a: Box, b: Box): number {
  return Math.hypot(
    Math.max(a.min[0] - b.max[0], b.min[0] - a.max[0], 0),
    Math.max(a.min[1] - b.max[1], b.min[1] - a.max[1], 0),
    Math.max(a.min[2] - b.max[2], b.min[2] - a.max[2], 0),
  );
}

/** A posed piece as the silhouette readings take it. */
const placedOf = (p: Pose) => ({
  asset: p.asset,
  geom: p.geom,
  pose: { turn: p.yaw, at: { x: p.x, y: p.y, z: p.z } },
});

/**
 * Do two measured pieces touch or rest on each other (their envelopes within FLOAT.gap)? Read on their silhouettes
 * where both have one (a pair at a relative pose already read is answered from what palette/pieceShape.ts kept); else
 * on their drawn boxes, which hold the drawn shape, so boxes apart are pieces apart and boxes near are taken to touch
 * (the reading can only spare a group, never condemn one).
 */
function touches(a: Pose, b: Pose, ba: Box, bb: Box): boolean {
  if (boxGap(ba, bb) > FLOAT.gap) return false;
  // (their shapes' bounding boxes as turned, apart by more than the gap: no reading needed)
  if (BOX_FILTER.on && turnedGap(a, b) > FLOAT.gap + BOX_MARGIN) return false;
  // (whether the two come within the gap is all that is asked: a pair at nearly one relative pose is one reading)
  return measuredPairWithin(placedOf(a), placedOf(b), FLOAT.gap);
}

/** Floating arithmetic only: the bound below holds every point exactly, turned (tiles). */
const BOX_MARGIN = 1e-6;

/**
 * Whether `touches` passes over pairs `turnedGap` proves apart (always; a test turns it off for a while to show the
 * verdicts are the same without it).
 */
export const BOX_FILTER = { on: true };

/**
 * A piece's bounding box in its own frame, unturned (min x, y, z, max x, y, z): its drawn box, grown to its
 * silhouette's own box where it has one. Its drawn shape lies in the drawn box, and its envelope (the shape a reading
 * measures) is made of blends of its silhouette's stations, all of which lie in the silhouette's own box; a
 * silhouette's stations are read in hundredths and its drawn box in thousandths, so the two may differ by the
 * rounding (a station up to 0.005 past the drawn box), which a box of the drawn box alone would miss.
 */
export function boundOf(
  p: Pose,
  m: MeasuredShape,
): readonly [number, number, number, number, number, number] {
  const v = m.visible;
  const s = measuredSilhouette(p.asset, p.geom);
  if (!s) return v;
  const b = silhouetteBox(s);
  return [
    Math.min(v[0], b[0]),
    Math.min(v[1], b[1]),
    Math.min(v[2], b[2]),
    Math.max(v[3], b[3]),
    Math.max(v[4], b[4]),
    Math.max(v[5], b[5]),
  ];
}

/**
 * A lower bound of the gap between two measured pieces' shapes as read: their bounding boxes (boundOf) turned as they
 * stand (a rectangle in plan times a height range each), separated along one of the rectangles' sides or in height
 * (0 when no such side parts them). Every point of each shape, drawn or read, lies in its box, so they are at least
 * this far apart (to floating error).
 */
function turnedGap(a: Pose, b: Pose): number {
  const sa = shapeOf(a);
  const sb = shapeOf(b);
  if (!sa || !sb) return 0;
  const ma = { visible: boundOf(a, sa) };
  const mb = { visible: boundOf(b, sb) };
  const corners = (p: Pose, v: MeasuredShape["visible"]): Array<[number, number]> =>
    (
      [
        [v[0], v[2]],
        [v[3], v[2]],
        [v[3], v[5]],
        [v[0], v[5]],
      ] as const
    ).map(([x, z]) => {
      const r = rotateXZ(x, z, p.yaw);
      return [p.x + r.x, p.z + r.z];
    });
  const ca = corners(a, ma.visible);
  const cb = corners(b, mb.visible);
  let plan = 0;
  for (const yaw of [a.yaw, b.yaw])
    for (const [ux, uz] of [
      [1, 0],
      [0, 1],
    ] as const) {
      const u = rotateXZ(ux, uz, yaw);
      const on = (c: Array<[number, number]>): number[] => c.map(([x, z]) => x * u.x + z * u.z);
      const pa = on(ca);
      const pb = on(cb);
      plan = Math.max(plan, minOf(pb) - maxOf(pa), minOf(pa) - maxOf(pb));
    }
  const up = Math.max(
    0,
    b.y + mb.visible[1] - (a.y + ma.visible[4]),
    a.y + ma.visible[1] - (b.y + mb.visible[4]),
  );
  return Math.hypot(Math.max(0, plan), up);
}

/**
 * The groups of touching pieces that nothing holds (see the header). `base`: the frame height of the ground they stand
 * on, or null in the air; `others`: drawn boxes of other things' pieces near them (any of which may hold a group).
 *
 * On the ground: the pieces held by themselves (on the ground, by another thing, or not measured) are settled by their
 * boxes; from them the hold spreads along the pairs whose drawn boxes come within the gap, each confirmed by one
 * reading, and a piece is reached once; only the pieces it never reaches are read among themselves for their groups.
 * In the air every pair is read (the largest group is the body). `every`: join every pair whose boxes come near and
 * judge each whole group (the full reading the settled one must agree with).
 */
export function floatingGroups(
  pieces: readonly PosedPiece[],
  base: number | null,
  others: readonly Box[] = [],
  every = false,
): FloatingGroup[] {
  const n = pieces.length;
  const boxes = pieces.map((p) => drawnBox(p.pose));
  const measured = pieces.map((p) => shapeOf(p.pose) !== undefined);
  const near = planIndex(boxes);
  const g = FLOAT.gap;
  // the pairs whose drawn boxes come within the gap: the only ones that can touch
  const adj: number[][] = boxes.map(() => []);
  boxes.forEach((b, i) => {
    for (const j of near(b.min[0] - g, b.min[2] - g, b.max[0] + g, b.max[2] + g)) {
      const bj = boxes[j];
      if (j <= i || !bj || boxGap(b, bj) > g) continue;
      adj[i]?.push(j);
      adj[j]?.push(i);
    }
  });
  const joined = (i: number, j: number): boolean => {
    // (a piece no table measured is not judged: it holds whatever comes near its box)
    if (!measured[i] || !measured[j]) return true;
    const pi = pieces[i];
    const pj = pieces[j];
    const bi = boxes[i];
    const bj = boxes[j];
    if (!pi || !pj || !bi || !bj) return true;
    return touches(pi.pose, pj.pose, bi, bj);
  };
  const nearOthers = planIndex(others);
  /** Is a piece held by itself: not measured, on the ground, or near another thing's piece? */
  const holds = (i: number): boolean => {
    const b = boxes[i];
    if (!b || !measured[i]) return true;
    if (base !== null && b.min[1] <= base + g) return true;
    return nearOthers(b.min[0] - g, b.min[2] - g, b.max[0] + g, b.max[2] + g).some((k) => {
      const o = others[k];
      return o !== undefined && boxGap(b, o) <= g;
    });
  };
  /** The groups of `among` (ascending), joined along their own pairs, each ascending, by its first piece. */
  const groupsOf = (among: readonly number[]): number[][] => {
    const inside = new Set(among);
    const root = new Map(among.map((i) => [i, i]));
    const find = (i: number): number => {
      let r = i;
      while (root.get(r) !== r) r = root.get(r) ?? r;
      root.set(i, r);
      return r;
    };
    for (const i of among)
      for (const j of adj[i] ?? []) {
        if (j <= i || !inside.has(j) || find(i) === find(j)) continue;
        if (joined(i, j)) root.set(find(i), find(j));
      }
    const out = new Map<number, number[]>();
    for (const i of among) {
      const r = find(i);
      const l = out.get(r);
      if (l) l.push(i);
      else out.set(r, [i]);
    }
    return [...out.values()];
  };
  const all = Array.from({ length: n }, (_, i) => i);
  let loose: number[][];
  if (base === null || every) {
    const groups = groupsOf(all);
    // in the air the largest group (the first of the largest) is the body, which holds itself
    const body =
      base === null
        ? groups.reduce<number[] | undefined>((m, l) => (!m || l.length > m.length ? l : m), undefined)
        : undefined;
    loose = groups.filter((l) => l !== body && !l.some(holds));
  } else {
    const reached = all.map(holds);
    const queue = all.filter((i) => reached[i]);
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q] ?? 0;
      for (const j of adj[i] ?? []) {
        if (reached[j] || !joined(i, j)) continue;
        reached[j] = true;
        queue.push(j);
      }
    }
    loose = groupsOf(all.filter((i) => !reached[i]));
  }
  const out: FloatingGroup[] = [];
  for (const l of loose) {
    // (a group of parts meant to stand or hang free)
    if (l.every((i) => pieces[i]?.group?.role === "apart")) continue;
    const lowest = l.reduce((m, i) => ((boxes[i]?.min[1] ?? 0) < (boxes[m]?.min[1] ?? 0) ? i : m));
    const span = groupSpan(boxes, l);
    // (the boxes that may be under it: its thing's other pieces and another's near its plan)
    const mine = new Set(l);
    const near0 = [
      ...near(span.x0, span.z0, span.x1, span.z1)
        .filter((k) => !mine.has(k))
        .map((k) => boxes[k]),
      ...nearOthers(span.x0, span.z0, span.x1, span.z1).map((k) => others[k]),
    ];
    const air = groupAir(boxes, l, base, near0);
    out.push({ pieces: l, path: pieces[lowest]?.group?.path ?? "", at: air.at, above: air.above });
  }
  return out.sort((a, b) => (a.pieces[0] ?? 0) - (b.pieces[0] ?? 0));
}

/** The plan rectangle and the bottom of a group of boxes (by index). */
function groupSpan(
  boxes: ReadonlyArray<Box | undefined>,
  group: readonly number[],
): { x0: number; x1: number; z0: number; z1: number; bottom: number } {
  const bs = group.map((i) => boxes[i]).filter((b): b is Box => b !== undefined);
  return {
    x0: minOf(bs.map((b) => b.min[0])),
    x1: maxOf(bs.map((b) => b.max[0])),
    z0: minOf(bs.map((b) => b.min[2])),
    z1: maxOf(bs.map((b) => b.max[2])),
    bottom: minOf(bs.map((b) => b.min[1])),
  };
}

/**
 * Where a floating group is said to be and the air under it (the floating sentences' height), one rule on probes and
 * on meshes (agent/assemblyCheck.ts): its point at the middle of its plan, at its bottom; the air from its bottom to
 * the highest top below it over its plan among `candidates` (other pieces' drawn boxes), else to `base` (null: no
 * ground, no height).
 */
export function groupAir(
  boxes: ReadonlyArray<Box | undefined>,
  group: readonly number[],
  base: number | null,
  candidates: ReadonlyArray<Box | undefined>,
): { at: [number, number, number]; above: number | null } {
  const { x0, x1, z0, z1, bottom } = groupSpan(boxes, group);
  const g = FLOAT.gap;
  const under = candidates
    .filter(
      (b): b is Box =>
        b !== undefined &&
        b.max[1] <= bottom + g &&
        b.min[0] < x1 &&
        b.max[0] > x0 &&
        b.min[2] < z1 &&
        b.max[2] > z0,
    )
    .map((b) => b.max[1]);
  const floor = under.length > 0 ? maxOf(under) : base;
  return {
    at: [(x0 + x1) / 2, bottom, (z0 + z1) / 2],
    above: floor === null ? null : Math.max(0, bottom - floor),
  };
}

/** A pair of pieces with large faces in one plane: their indices, which faces, a point on the shared face. */
export interface FlickerPair {
  readonly a: number;
  readonly b: number;
  readonly face: "top" | "side";
  readonly at: readonly [x: number, y: number, z: number];
}

/** Is a measured shape's top a face (every end's highest point at its drawn top)? */
const flatTop = (m: MeasuredShape): boolean =>
  (["N", "E", "S", "W"] as const).every((s) => m.visible[4] - m.ends[s][1] < COPLANAR.gap);

/** A measured shape's top face seen from above, in its own axes: its drawn box less the edge band (x0, z0, x1, z1). */
function topOf(m: MeasuredShape): [number, number, number, number] {
  const v = m.visible;
  const b = COPLANAR.band;
  return [v[0] + b, v[2] + b, v[3] - b, v[5] - b];
}

/** A measured shape's top face as a footprint in the frame (four corners; none when the band leaves nothing). */
function footOf(p: Pose, m: MeasuredShape): PlanPoint[] {
  const [x0, z0, x1, z1] = topOf(m);
  if (x1 <= x0 || z1 <= z0) return [];
  return (
    [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ] as const
  ).map(([x, z]): PlanPoint => {
    const r = rotateXZ(x, z, p.yaw);
    return [p.x + r.x, p.z + r.z];
  });
}

/** Is a frame point (x, z) over a measured shape's top face? */
function inFoot(p: Pose, m: MeasuredShape, x: number, z: number): boolean {
  const l = rotateXZ(x - p.x, z - p.z, -p.yaw);
  const [x0, z0, x1, z1] = topOf(m);
  return l.x >= x0 - 1e-9 && l.x <= x1 + 1e-9 && l.z >= z0 - 1e-9 && l.z <= z1 + 1e-9;
}

/**
 * A side of a piece as a face in the frame, for a frame direction `n` (unit, level) its turn is parallel to: the
 * plane's place along `n`, and the face's extent along the tangent (−n.z, n.x) and up, from the measured end on that
 * side (where its drawn shape ends: its lowest and highest point there and its extent across).
 */
function sideFace(
  p: Pose,
  m: MeasuredShape,
  nx: number,
  nz: number,
): { plane: number; t0: number; t1: number; y0: number; y1: number } | null {
  const l = rotateXZ(nx, nz, -p.yaw);
  const side = l.x > 0.5 ? "E" : l.x < -0.5 ? "W" : l.z > 0.5 ? "N" : l.z < -0.5 ? "S" : null;
  if (side === null) return null;
  const v = m.visible;
  const [lo, hi, from, to] = m.ends[side];
  // the end's two corners in the piece's own axes, then in the frame
  const corners: Array<[number, number]> =
    side === "E"
      ? [
          [v[3], from],
          [v[3], to],
        ]
      : side === "W"
        ? [
            [v[0], from],
            [v[0], to],
          ]
        : side === "N"
          ? [
              [from, v[5]],
              [to, v[5]],
            ]
          : [
              [from, v[2]],
              [to, v[2]],
            ];
  const world = corners.map(([x, z]) => {
    const r = rotateXZ(x, z, p.yaw);
    return [p.x + r.x, p.z + r.z] as const;
  });
  const ts = world.map(([x, z]) => -nz * x + nx * z);
  const [w0] = world;
  if (!w0) return null;
  // (the end's edges within the band may be a bevel behind the face)
  const b = COPLANAR.band;
  return {
    plane: nx * w0[0] + nz * w0[1],
    t0: minOf(ts) + b,
    t1: maxOf(ts) - b,
    y0: p.y + lo + b,
    y1: p.y + hi - b,
  };
}

/** Is a frame point inside a piece's drawn shape: its envelope where measured, else its drawn box? */
function covers(p: Pose, box: Box): (x: number, y: number, z: number) => boolean {
  const inside = measuredSilhouette(p.asset, p.geom) ? measuredInside(placedOf(p)) : undefined;
  if (inside) return inside;
  return (x, y, z) =>
    x > box.min[0] && x < box.max[0] && y > box.min[1] && y < box.max[1] && z > box.min[2] && z < box.max[2];
}

/** The same turn, to a millionth of a degree. */
const sameTurn = (a: number, b: number): boolean => {
  const d = (((a - b) % 360) + 360) % 360;
  return d < 1e-6 || d > 360 - 1e-6;
};

/**
 * Two sections of one joined part, overlapped along their line: the same piece at the same turn (so one is the other
 * moved, by the offset returned), in one group whose role joins its pieces (a member or a surface), as an operator lays
 * a beam, a fence, a run or a course with the joint overlap; null when not (a piece at the same place is not a
 * section of another). Only the faces whose plane the move keeps are the joint's (their normal at right angles to the
 * offset): faces that face along it are read as any others.
 */
function sections(a: PosedPiece, b: PosedPiece): readonly [number, number, number] | null {
  const ga = a.group;
  const gb = b.group;
  const d = [b.pose.x - a.pose.x, b.pose.y - a.pose.y, b.pose.z - a.pose.z] as const;
  return ga !== undefined &&
    gb !== undefined &&
    ga.path === gb.path &&
    (ga.role === "member" || ga.role === "surface") &&
    a.pose.asset.toLowerCase() === b.pose.asset.toLowerCase() &&
    sameTurn(a.pose.yaw, b.pose.yaw) &&
    // (two laid paths are two lines, however their copies are grouped: a section of one is no section of the other)
    a.section?.path === b.section?.path &&
    Math.hypot(...d) > KEPT_PLANE
    ? d
    : null;
}

/** An offset this small (tiles) along a face's normal keeps its plane. */
const KEPT_PLANE = 1e-6;

/**
 * Two consecutive sections of one laid path (Placed.section: an `along`'s pieces, one after another along its path,
 * turned to each stretch; on a closed path the last and the first too): the joint the operator closes where one
 * section meets the next, at any turn, wherever the path sits in the design and however often it is copied.
 */
function pathJoint(a: PosedPiece, b: PosedPiece): boolean {
  const sa = a.section;
  const sb = b.section;
  if (!sa || !sb || sa.path !== sb.path) return false;
  const apart = Math.abs(sa.index - sb.index);
  return apart === 1 || (sa.closed && sa.of > 2 && apart === sa.of - 1);
}

/**
 * Two pieces on the two sides of one flush joint (Placed.flush: a `run` or `stack` filling a length or height pulled
 * its last copy back onto the one before it): the move between the two copies, read from the first piece and its twin
 * (the piece at its place in the other copy), whatever the copies are made of; null when not, or when the twin is not
 * in the build. Only the faces whose plane the move keeps are the joint's, as for sections.
 */
function flushMove(
  a: PosedPiece,
  b: PosedPiece,
  twinOf: (joint: string, pulled: boolean, index: number) => PosedPiece | undefined,
): readonly [number, number, number] | null {
  for (const fa of a.flush ?? []) {
    if (!(b.flush ?? []).some((fb) => fb.joint === fa.joint && fb.pulled !== fa.pulled)) continue;
    const twin = twinOf(fa.joint, !fa.pulled, fa.index);
    if (!twin) continue;
    const d = [twin.pose.x - a.pose.x, twin.pose.y - a.pose.y, twin.pose.z - a.pose.z] as const;
    if (Math.hypot(...d) > KEPT_PLANE) return d;
  }
  return null;
}

/**
 * Two tiles of one piece at one turn whose colliders abut (they share a face of their colliders and no more: laid on
 * the piece's module), meeting only where a drawn shape overhangs its collider: how a kit is laid.
 */
function onModule(a: PosedPiece, b: PosedPiece): boolean {
  if (!a.tile || !b.tile || a.pose.asset.toLowerCase() !== b.pose.asset.toLowerCase()) return false;
  if (!sameTurn(a.pose.yaw, b.pose.yaw)) return false;
  // (each collider's box in the frame: a tile stands at a quarter turn, which swaps its sides at an odd one)
  const box = (p: Pose): Box => {
    const s = p.geom.size;
    const h = turnedHalfExtents(s.x, s.z, p.yaw);
    return { min: [p.x - h.x, p.y, p.z - h.z], max: [p.x + h.x, p.y + s.y, p.z + h.z] };
  };
  const ba = box(a.pose);
  const bb = box(b.pose);
  const depth = (k: 0 | 1 | 2): number => Math.min(ba.max[k], bb.max[k]) - Math.max(ba.min[k], bb.min[k]);
  const d = [depth(0), depth(1), depth(2)];
  // their colliders meet (no axis apart) and share no volume (one axis only touching)
  return d.every((v) => v > -1e-6) && d.some((v) => v < 1e-6);
}

/** The game's unmeasured rules the flicker check reads (util/tileGrid.ts TILE_GRID_ASSUMED, the one place they live). */
export type FlickerAssumed = Pick<
  typeof TILE_GRID_ASSUMED,
  "sameOverlapFlickers" | "sharedPlaneFlickers" | "sectionOverlapFlickers"
>;

/** A piece's twin across a flush joint (Placed.flush): its side's place in the other copy. */
export type FlushTwin = (joint: string, pulled: boolean, index: number) => PosedPiece | undefined;

/** The flush twins of some pieces (each side of each flush joint, by its place in its copy). */
export function flushTwins(pieces: readonly PosedPiece[]): FlushTwin {
  const sides = new Map<string, PosedPiece>();
  for (const p of pieces)
    for (const f of p.flush ?? []) sides.set(`${f.joint} ${String(f.pulled)} ${String(f.index)}`, p);
  return (joint, pulled, index) => sides.get(`${joint} ${String(pulled)} ${String(index)}`);
}

/**
 * What the builder lays by construction between two pieces, as the flicker check spares it, on probes and on meshes
 * alike (agent/assemblyCheck.ts reads it for the scene worker's coplanar pairs): "pair" when the whole pair is (a
 * path's consecutive sections, a shell's own joints, a kit's tiles on their module, two tiles of one piece under the
 * game's assumed rule),
 * else which of their shared faces are, by the face's normal (the faces two sections of one joined part or the two
 * sides of a flush joint keep in their plane; two different tiles' tops under the assumed rule).
 */
export function builderFaces(
  pa: PosedPiece,
  pb: PosedPiece,
  twinOf: FlushTwin,
  assumed: FlickerAssumed = TILE_GRID_ASSUMED,
): "pair" | ((nx: number, ny: number, nz: number) => boolean) {
  if (!assumed.sectionOverlapFlickers && pathJoint(pa, pb)) return "pair";
  // (a shell's own joints: what a shape helper overlaps by construction, Placed.shell)
  if (!assumed.sectionOverlapFlickers && shellJoint(pa.shell, pb.shell)) return "pair";
  if (onModule(pa, pb)) return "pair";
  const tiles = pa.tile && pb.tile;
  const same = pa.pose.asset.toLowerCase() === pb.pose.asset.toLowerCase();
  // two tiles: the game's assumed rules (two of one piece in one plane; two different tops in one plane)
  if (tiles && same && !assumed.sameOverlapFlickers) return "pair";
  const moved = assumed.sectionOverlapFlickers ? null : (sections(pa, pb) ?? flushMove(pa, pb, twinOf));
  const kept = (nx: number, ny: number, nz: number): boolean =>
    moved !== null && Math.abs(nx * moved[0] + ny * moved[1] + nz * moved[2]) <= KEPT_PLANE;
  const tops = tiles && !same && !assumed.sharedPlaneFlickers;
  return (nx, ny, nz) =>
    kept(nx, ny, nz) || (tops && Math.abs(nx) <= KEPT_PLANE && Math.abs(nz) <= KEPT_PLANE);
}

/**
 * The pairs of pieces whose large faces lie in one plane (see the header). `assumed`: the game's unmeasured rules
 * (util/tileGrid.ts TILE_GRID_ASSUMED, the one place they live).
 */
export function flickerPairs(
  pieces: readonly PosedPiece[],
  assumed: FlickerAssumed = TILE_GRID_ASSUMED,
): FlickerPair[] {
  const shapes = pieces.map((p) => shapeOf(p.pose));
  const boxes = pieces.map((p) => drawnBox(p.pose));
  const near = planIndex(boxes);
  const g = COPLANAR.gap;
  const coverOf = new Map<number, (x: number, y: number, z: number) => boolean>();
  const cover = (k: number): ((x: number, y: number, z: number) => boolean) => {
    let c = coverOf.get(k);
    const p = pieces[k];
    const b = boxes[k];
    if (!c && p && b) coverOf.set(k, (c = covers(p.pose, b)));
    return c ?? (() => false);
  };
  /** The share of points no third piece covers. */
  const exposed = (i: number, j: number, pts: ReadonlyArray<readonly [number, number, number]>): number => {
    if (pts.length === 0) return 0;
    let open = 0;
    for (const [x, y, z] of pts) {
      const third = near(x - g, z - g, x + g, z + g).some((k) => k !== i && k !== j && cover(k)(x, y, z));
      if (!third) open++;
    }
    return open / pts.length;
  };
  const twinOf = flushTwins(pieces);
  const out: FlickerPair[] = [];
  boxes.forEach((ba, i) => {
    const pa = pieces[i];
    const ma = shapes[i];
    if (!pa || !ma) return;
    for (const j of near(ba.min[0] - g, ba.min[2] - g, ba.max[0] + g, ba.max[2] + g)) {
      if (j <= i) continue;
      const pb = pieces[j];
      const mb = shapes[j];
      const bb = boxes[j];
      if (!pb || !mb || !bb || boxGap(ba, bb) > g) continue;
      // what the builder lays by construction (builderFaces)
      const spared = builderFaces(pa, pb, twinOf, assumed);
      if (spared === "pair") continue;
      const pair = topPair(i, j, pa.pose, pb.pose, ma, mb, ba, bb, spared(0, 1, 0), exposed);
      const found = pair ?? sidePair(i, j, pa.pose, pb.pose, ma, mb, exposed, (nx, nz) => spared(nx, 0, nz));
      if (found) out.push(found);
    }
  });
  return out;
}

/** Two tops in one plane over a shared footprint, exposed (see the header); null when not. */
function topPair(
  i: number,
  j: number,
  a: Pose,
  b: Pose,
  ma: MeasuredShape,
  mb: MeasuredShape,
  ba: Box,
  bb: Box,
  skip: boolean,
  exposed: (i: number, j: number, pts: ReadonlyArray<readonly [number, number, number]>) => number,
): FlickerPair | null {
  if (skip) return null;
  const ta = a.y + ma.visible[4];
  const tb = b.y + mb.visible[4];
  if (Math.abs(ta - tb) >= COPLANAR.gap || !flatTop(ma) || !flatTop(mb)) return null;
  if (overlapArea(footOf(a, ma), footOf(b, mb)) < COPLANAR.area) return null;
  // points over the plan both footprints hold, just over the higher top
  const x0 = Math.max(ba.min[0], bb.min[0]);
  const x1 = Math.min(ba.max[0], bb.max[0]);
  const z0 = Math.max(ba.min[2], bb.min[2]);
  const z1 = Math.min(ba.max[2], bb.max[2]);
  const y = Math.max(ta, tb) + COPLANAR.probe;
  const pts: Array<[number, number, number]> = [];
  for (const fx of [0.125, 0.375, 0.625, 0.875])
    for (const fz of [0.125, 0.375, 0.625, 0.875]) {
      const x = x0 + (x1 - x0) * fx;
      const z = z0 + (z1 - z0) * fz;
      if (inFoot(a, ma, x, z) && inFoot(b, mb, x, z)) pts.push([x, y, z]);
    }
  if (exposed(i, j, pts) < COPLANAR.share) return null;
  return { a: i, b: j, face: "top", at: [(x0 + x1) / 2, Math.max(ta, tb), (z0 + z1) / 2] };
}

/** Two sides facing one way in one plane (parallel turns only), sharing a face, exposed; null when not. */
function sidePair(
  i: number,
  j: number,
  a: Pose,
  b: Pose,
  ma: MeasuredShape,
  mb: MeasuredShape,
  exposed: (i: number, j: number, pts: ReadonlyArray<readonly [number, number, number]>) => number,
  /** Faces facing this way are a joint's, not read (two sections' faces the move keeps in their plane). */
  spared: (nx: number, nz: number) => boolean = () => false,
): FlickerPair | null {
  const rel = (((a.yaw - b.yaw) % 90) + 90) % 90;
  if (rel > 1e-6 && rel < 90 - 1e-6) return null;
  for (const [lx, lz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const n = rotateXZ(lx, lz, a.yaw);
    if (spared(n.x, n.z)) continue;
    const fa = sideFace(a, ma, n.x, n.z);
    const fb = sideFace(b, mb, n.x, n.z);
    if (!fa || !fb || Math.abs(fa.plane - fb.plane) >= COPLANAR.gap) continue;
    const t0 = Math.max(fa.t0, fb.t0);
    const t1 = Math.min(fa.t1, fb.t1);
    const y0 = Math.max(fa.y0, fb.y0);
    const y1 = Math.min(fa.y1, fb.y1);
    if (t1 <= t0 || y1 <= y0 || (t1 - t0) * (y1 - y0) < COPLANAR.area) continue;
    const plane = Math.max(fa.plane, fb.plane) + COPLANAR.probe;
    const pts: Array<[number, number, number]> = [];
    for (const ft of [0.25, 0.5, 0.75])
      for (const fy of [0.25, 0.5, 0.75]) {
        const t = t0 + (t1 - t0) * ft;
        pts.push([n.x * plane - n.z * t, y0 + (y1 - y0) * fy, n.z * plane + n.x * t]);
      }
    if (exposed(i, j, pts) < COPLANAR.share) continue;
    const t = (t0 + t1) / 2;
    const p = Math.max(fa.plane, fb.plane);
    return { a: i, b: j, face: "side", at: [n.x * p - n.z * t, (y0 + y1) / 2, n.z * p + n.x * t] };
  }
  return null;
}

/** How near (tiles) a built piece's place in its frame must be to a laid piece's to be that piece. */
const SAME_PLACE = 1e-6;

/**
 * Each piece with the path section it is and the flush joints it is a side of, as the design laid it (Placed.section,
 * Placed.flush, stated by the operator that laid them and carried through every copier and `use`): the piece matched to the laid piece of its group and piece that
 * stands at its place in the placement's own frame (`laid`; resolve stores each piece where the design laid it, so a
 * piece of the build stands exactly where its laid piece does, whatever resolve did to the placement's order, turn,
 * place or count). A piece nothing laid there (one the joint closer added), with no frame place, or of no path and no
 * flush joint, is returned as it is.
 */
export function inPathOrder(
  pieces: readonly PosedPiece[],
  laid: readonly Placed[] | undefined,
): PosedPiece[] {
  if (!laid) return [...pieces];
  const byGroup = new Map<string, Placed[]>();
  for (const q of laid) {
    if (!q.section && !q.flush && !q.shell) continue;
    const k = q.group?.path ?? "";
    const l = byGroup.get(k);
    if (l) l.push(q);
    else byGroup.set(k, [q]);
  }
  return pieces.map((p) => {
    const at = p.laid;
    const list = at ? byGroup.get(p.group?.path ?? "") : undefined;
    if (!at || !list) return p;
    const asset = p.pose.asset.toLowerCase();
    const q = list.find(
      (s) =>
        s.piece.variant.wanted.toLowerCase() === asset &&
        Math.abs(s.x - at.x) <= SAME_PLACE &&
        Math.abs(s.y - at.y) <= SAME_PLACE &&
        Math.abs(s.z - at.z) <= SAME_PLACE,
    );
    if (!q) return p;
    return {
      ...p,
      ...(q.section ? { section: q.section } : {}),
      ...(q.flush ? { flush: q.flush } : {}),
      ...(q.shell ? { shell: q.shell } : {}),
    };
  });
}

/**
 * The part a group path is on, as the author names it: the id of the deepest part along the path that has one (not
 * looking into a design it uses: that part is the `use`), else the pointer of the part the path reaches ("" for none).
 * Copies (`#k`) are the part's own. Without the design, the path's pointer.
 */
export function partLabel(design: Assembly | undefined, path: string): string {
  const p = partOf(design, path);
  return p.id ?? p.pointer;
}

/** The part a group path is on: its id when it has one (partLabel's rule), and its pointer ("" for none). */
function partOf(design: Assembly | undefined, path: string): { id?: string; pointer: string } {
  const toks = path.replace(/#\d+/g, "").split("/").filter(Boolean);
  if (!design) return { pointer: toks.length > 0 ? `/${toks.join("/")}` : "" };
  let parts: readonly AssemblyPart[] | undefined = design.parts;
  let label = "";
  let pointer = "";
  for (let k = 0; k + 1 < toks.length && parts; k += 2) {
    if (toks[k] !== "parts") break;
    const i = Number(toks[k + 1]);
    const part: AssemblyPart | undefined = parts[i];
    if (!part) break;
    pointer = `${pointer}/parts/${String(i)}`;
    if (part.id !== undefined) label = part.id;
    if ("op" in part && part.op === "use") break;
    parts = "parts" in part ? part.parts : undefined;
  }
  return label !== "" ? { id: label, pointer } : { pointer };
}

/**
 * The part a group path is on, in the findings' words: `part "<id>"`, or `part <pointer>` when it has no id; "" for
 * none. Never a bare id after "at" (it would read as a place).
 */
export function partWords(design: Assembly | undefined, path: string): string {
  const p = partOf(design, path);
  if (p.id !== undefined) return `part "${p.id}"`;
  return p.pointer === "" ? "" : `part ${p.pointer}`;
}

/**
 * The ground finding of a ground placement (one per placement, never one per piece; its words groundWords.ts's). The
 * pieces read are those that stand on its base or reach below it (`ground`: the floor top at its cell, `lift` above
 * it; parts meant apart aside); under each, the plan cells its drawn box covers (`cellOf`, a little in from its edges),
 * read from the level as resolve laid it (`floorTop`, null with no floor).
 *
 * - Sunk by its lift: a lift below 0 puts the base of every piece that stands on it more than the shared sunk rule
 *   allows (util/sunk.ts restsOn) under the floor under it: said once, with the smallest such depth (raising the lift
 *   by it is the change that first puts the design on the floor), and whether the design's top is under it too.
 * - Otherwise only uneven floor is judged (a lift alone over level floor is the floating check's "hangs whole"): a
 *   cell with no floor is a hole; a piece over floor lower than the floor at the cell, with air under its own bottom
 *   down to what carries it (the floor under it, or a piece of the design under it), is over lower floor, the most
 *   air said; a piece whose own bottom sits in floor higher than the floor at the cell beyond the sunk rule is sunk
 *   into higher floor, the deepest said. So a base part that reaches down, a tile laid on the low floor, and a pad
 *   carried by its own post clear it, and a foundation on level floor is no fault. Each piece is counted once.
 *
 * Null when it stands on its floor.
 */
export function groundFinding(
  name: string,
  pieces: readonly PosedPiece[],
  where: {
    /** The floor top at its cell. */
    ground: number;
    /** Its base as built (its floor plus its lift, its tiles on the game's grid). */
    base: number;
    lift: number;
    floorTop: (x: number, y: number) => number | null;
    cellOf: (x: number, z: number) => readonly [number, number];
  },
): PieceFinding | null {
  const g = FLOAT.gap;
  const { ground, base, lift, floorTop, cellOf } = where;
  const kept = pieces.filter((p) => p.group?.role !== "apart");
  const boxes = kept.map((p) => drawnBox(p.pose));
  const near = planIndex(boxes);
  /** The floor tops under a box (null: a cell with no floor), with the cells. */
  const under = (b: Box): Array<{ cell: readonly [number, number]; top: number | null }> => {
    const [ax, ay] = cellOf(b.min[0] + g, b.min[2] + g);
    const [bx, by] = cellOf(b.max[0] - g, b.max[2] - g);
    const out: Array<{ cell: readonly [number, number]; top: number | null }> = [];
    for (let y = Math.floor(Math.min(ay, by)); y <= Math.floor(Math.max(ay, by)); y++)
      for (let x = Math.floor(Math.min(ax, bx)); x <= Math.floor(Math.max(ax, bx)); x++)
        out.push({ cell: [x, y], top: floorTop(x, y) });
    return out;
  };
  const pointOf = (b: Box): [number, number, number] => [
    (b.min[0] + b.max[0]) / 2,
    b.min[1],
    (b.min[2] + b.max[2]) / 2,
  ];

  // sunk by its lift: every piece standing on the base is under the floor under it
  const standing = boxes.filter((b) => Math.abs(b.min[1] - base) <= g);
  if (lift < 0 && standing.length > 0) {
    const depths = standing.map((b) => {
      const tops = under(b).flatMap((c) => (c.top === null ? [] : [c.top]));
      return tops.length === 0 || restsOn(base, maxOf(tops)) ? null : maxOf(tops) - base;
    });
    if (depths.every((d): d is number => d !== null)) {
      const depth = minOf(depths);
      const top = maxOf(boxes.map((b) => b.max[1]));
      const first = standing[0];
      return {
        severity: "warning",
        code: GROUND_CODE,
        count: standing.length,
        // (its top at the floor, within the slack, is under it too: nothing shows)
        message: sunkWords(name, depth, top <= base + depth + g, lift),
        hint: SUNK_HINT,
        path: "",
        at: first ? pointOf(first) : [0, base, 0],
      };
    }
  }

  const holes: Array<readonly [number, number]> = [];
  const seen = new Set<string>();
  const counted = new Set<number>();
  const m: GroundMeasure = { lower: 0, air: 0, higher: 0, sunk: 0 };
  let first: [number, number, number] | null = null;
  for (const [i, b] of boxes.entries()) {
    if (b.min[1] > base + g) continue;
    const cells = under(b);
    for (const c of cells) {
      if (c.top !== null) continue;
      const key = `${String(c.cell[0])},${String(c.cell[1])}`;
      if (!seen.has(key)) holes.push(c.cell);
      seen.add(key);
      counted.add(i);
      first ??= pointOf(b);
    }
    const tops = cells.flatMap((c) => (c.top === null ? [] : [c.top]));
    if (tops.length === 0) continue;
    // over lower floor, with air under its own bottom down to what carries it
    if (minOf(tops) < ground - g) {
      // (a piece of the design that starts below it and reaches up to it, or into it, carries it)
      const carried = near(b.min[0] + g, b.min[2] + g, b.max[0] - g, b.max[2] - g)
        .filter((k) => k !== i)
        .map((k) => boxes[k])
        .filter(
          (o): o is Box =>
            o !== undefined &&
            o.min[1] < b.min[1] - g &&
            o.min[0] < b.max[0] - g &&
            o.max[0] > b.min[0] + g &&
            o.min[2] < b.max[2] - g &&
            o.max[2] > b.min[2] + g,
        )
        .map((o) => Math.min(o.max[1], b.min[1]));
      const air = b.min[1] - maxOf([...tops, ...carried]);
      if (air > g) {
        m.lower++;
        m.air = Math.max(m.air, air);
        counted.add(i);
        first ??= pointOf(b);
      }
    }
    // its own bottom sunk into floor higher than the floor at the cell
    const high = tops.filter((t) => t > ground + g);
    if (high.length > 0 && !restsOn(b.min[1], maxOf(high))) {
      m.higher++;
      m.sunk = Math.max(m.sunk, maxOf(high) - b.min[1]);
      counted.add(i);
      first ??= pointOf(b);
    }
  }
  const uneven = m.lower + m.higher > 0;
  const hole = holes[0];
  if (hole === undefined && !uneven) return null;
  return {
    severity: "warning",
    code: GROUND_CODE,
    count: counted.size,
    message:
      hole === undefined
        ? unevenWords(name, m)
        : uneven
          ? bothWords(name, holes.length, hole, m)
          : noFloorWords(name, holes.length, hole),
    hint: hole === undefined ? UNEVEN_HINT : uneven ? BOTH_HINT : noFloorHint(holes.length),
    path: "",
    at: first ?? [0, base, 0],
  };
}

/** What the findings read beside the pieces: the design (its parts' ids) and the placement's lift. */
export interface FindingsOf {
  readonly design?: Assembly;
  /** The design's pieces as resolve lays them, each with its path section (laidDesign). */
  readonly laid?: readonly Placed[];
  readonly lift?: number;
  /** A lifted placement is meant to hang (switch `assemblyWalk`): nothing under it is a note. */
  readonly liftHangs?: boolean;
}

/** An assembly placement's findings, as `floatingGroups` and `flickerPairs` read it, on one thing named `name`. */
export function assemblyFindings(
  name: string,
  pieces: readonly PosedPiece[],
  base: number | null,
  others: readonly Box[] = [],
  of: FindingsOf = {},
): PieceFinding[] {
  const out: PieceFinding[] = [];
  const lift = of.lift ?? 0;
  const groups = floatingGroups(pieces, base, others);
  // a placement off its ground by its lift: a group that would stand on the ground with no lift (its lowest point
  // within the gap of the ground plus the lift) floats because of the lift, not because of a part of the design
  const byLift = (f: FloatingGroup): boolean =>
    lift > 0 && base !== null && f.at[1] <= base + lift + FLOAT.gap;
  // the lift is the cause only when nothing of the placement is held: every piece not meant apart is in a floating
  // group (a placement whose body is held and one part overhangs is told about the part, not its lift)
  const floating = new Set(groups.flatMap((f) => f.pieces));
  const noneHeld = pieces.every((p, i) => p.group?.role === "apart" || floating.has(i));
  for (const f of groups) {
    const n = f.pieces.length;
    const d = f.above === null || f.above <= FLOAT.gap ? null : tilesWord(round2(f.above));
    const lifted = noneHeld && byLift(f);
    const whole = n === pieces.length && lifted;
    const counted = floatingWords(name, n, of.design, f.path, f.above);
    out.push({
      severity: lifted && of.liftHangs === true ? "info" : "warning",
      code: "verify_assembly_floating",
      count: n,
      message: whole
        ? `${name} hangs whole with nothing holding it${d === null ? "" : `, ${d} above what is under it`}: its lift is ${String(lift)}`
        : lifted
          ? `${counted}: its lift is ${String(lift)}`
          : counted,
      hint: lifted
        ? of.liftHangs === true
          ? "Leave it if it is meant to hang there; else lower the placement's lift until it stands on what is under it."
          : "Lower the placement's lift until it stands on what is under it; mark its parts apart if it flies or hangs free on purpose."
        : "Rest the part on what is below or sink it into it; mark it apart if it hangs free on purpose.",
      path: f.path,
      at: f.at,
    });
  }
  const laid = inPathOrder(pieces, of.laid);
  const flicker = flickerFinding(name, flickerPairs(laid), laid, of.design);
  if (flicker) out.push(flicker);
  return out;
}

/**
 * The floating sentence (signed 1 or 2) for `n` pieces of a thing named `name` on the part at `path`, `above` tiles
 * over what is under them: read on measured shapes here, on meshes by the scene worker (agent/assemblyCheck.ts),
 * worded alike. How high is said only past the gap (the verdict is on measured shapes, the height to drawn boxes).
 */
export function floatingWords(
  name: string,
  n: number,
  design: Assembly | undefined,
  path: string,
  above: number | null,
): string {
  const part = partWords(design, path);
  const d = above === null || above <= FLOAT.gap ? null : tilesWord(round2(above));
  const at = part === "" ? "" : ` at ${part}`;
  return n === 1
    ? `1 piece of ${name} hangs with nothing holding it${at}${d === null ? "" : `, ${d} above what is under it`}`
    : `${String(n)} pieces of ${name} hang with nothing holding them${at}${d === null ? "" : `, ${d} above what is under them`}`;
}

/**
 * The one flicker finding of a thing named `name` from its coplanar pairs (`pieces` the pieces they index): read on
 * measured shapes here, on meshes by the scene worker (agent/assemblyCheck.ts), worded alike. Null when none.
 */
export function flickerFinding(
  name: string,
  pairs: readonly FlickerPair[],
  pieces: readonly PosedPiece[],
  design: Assembly | undefined,
): PieceFinding | null {
  const first = pairs[0];
  if (!first) return null;
  const path = pieces[first.a]?.group?.path ?? "";
  const part = partWords(design, path);
  // (the second piece's part too, when it is another)
  const other = partWords(design, pieces[first.b]?.group?.path ?? "");
  const both = part === "" ? "" : `${part}${other !== "" && other !== part ? ` and ${other}` : ""}`;
  const n = pairs.length;
  return {
    severity: "info",
    code: "verify_assembly_flicker",
    count: n,
    message:
      n === 1
        ? `1 pair of pieces of ${name} has large faces in one plane closer than ${String(COPLANAR.gap)}, which the game may draw flickering${both === "" ? "" : ` at ${both}`}`
        : `${String(n)} pairs of pieces of ${name} have large faces in one plane closer than ${String(COPLANAR.gap)}, which the game may draw flickering${both === "" ? "" : `; the first at ${both}`}`,
    hint: "Move one piece of each pair more than 0.02 off the plane of every face the two share, into the other or away from it (a tile by a grid step); where the two are copies of one part, change that part's step or rise instead.",
    path,
    at: first.at,
  };
}

/**
 * Each plan object's designs as laid, by id: laid once per plan object within one build (util/build.ts buildCache), so
 * a plan changed in place between builds is laid as it is now.
 */
const LAID = buildCache<Map<string, readonly Placed[] | null>>();

/**
 * A design's pieces as resolve lays every placement of it before its turn and place (resolve/level/assemblies.ts
 * designPieces: its expansion through the joint closer, each with the path section its operator stated); none when
 * it cannot be built.
 */
export function laidDesign(plan: MapPlan, id: string): readonly Placed[] | undefined {
  const byId = LAID(plan, () => new Map<string, readonly Placed[] | null>());
  let laid = byId.get(id);
  if (laid === undefined) byId.set(id, (laid = withPlanMeasures(plan, () => designPieces(plan, id))));
  return laid ?? undefined;
}

/**
 * The verify check (see the header): every placement of an assembly on every level, its pieces read with their groups
 * (RealizedSet.groups), its ground the instance's base (ResolvedArrangement.base) less the placement's `lift` (read
 * from the plan when verify has it), the pieces of other elements near it as what may hold it.
 */
export function checkAssemblies(
  ctx: VerifyCtx,
  groups: ReadonlyMap<Placement, PieceGroup> | undefined,
  laidAt?: VerifiedSet["laidAt"],
): void {
  const { profile, set, report } = ctx;
  if (!profile.assemblies) return;
  const placed = set.placed;
  const designs = new Map((ctx.opts.plan?.assemblies ?? []).map((a) => [a.id, a]));
  const cellOf = planPointOf(ctx);
  for (const lv of set.levels) {
    const mine = new Map<string, PosedPiece[]>();
    // every piece's reach (its drawn box with its collider's: either may hold a group of another thing) and its owner
    const reach: Box[] = [];
    const owner: Array<string | undefined> = [];
    // a cell's floor top as resolve laid it (the shared LevelGrid.top), null with no floor
    const grid = ctx.grids.get(lv.levelId);
    const floorTop = (x: number, y: number): number | null =>
      grid?.cell(x, y).floor === true ? grid.top(x, y) : null;
    const floorAt = (at: readonly [number, number] | undefined): number | null =>
      at === undefined ? null : floorTop(at[0], at[1]);
    /** What is wrong with the ways and floors its design states, over the floors it stands on (generator 9). */
    const walkOver = (
      id: string,
      laid: readonly Placed[] | undefined,
      inst: ReturnType<VerifyCtx["arrangementOf"]>,
    ): PieceFinding[] => {
      const plan = ctx.opts.plan;
      if (!profile.assemblyWalk || !plan || !laid || inst?.assembly === undefined || inst.mount === "air")
        return [];
      const own = designFloors(plan, inst.assembly);
      if (own.decks.length + own.ways.length === 0) return [];
      const ground = (x: number, z: number): number | null => {
        const [px, py] = framePointOf(inst.at, inst.turn, x, z);
        const top = floorTop(Math.floor(px), Math.floor(py));
        return top === null ? null : top - inst.base;
      };
      return walkFindings(id, designWalk(plan, laid, own, ground));
    };
    for (const p of lv.placements) {
      const info = placed?.get(p);
      if (!info) continue;
      const b = info.box;
      const pose: Pose = {
        asset: p.asset,
        geom: info.geom,
        x: (b.min.x + b.max.x) / 2,
        y: b.min.y,
        z: (b.min.z + b.max.z) / 2,
        yaw: ctx.turnOf(p),
      };
      const d = drawnBox(pose);
      reach.push({
        min: [Math.min(d.min[0], b.min.x), Math.min(d.min[1], b.min.y), Math.min(d.min[2], b.min.z)],
        max: [Math.max(d.max[0], b.max.x), Math.max(d.max[1], b.max.y), Math.max(d.max[2], b.max.z)],
      });
      const id = p.source.elementId;
      owner.push(id);
      if (id === undefined || ctx.arrangementOf(lv.levelId, id)?.assembly === undefined) continue;
      const g = groups?.get(p);
      const laid = laidAt?.get(p);
      const list = mine.get(id) ?? [];
      list.push({
        pose,
        ...(g ? { group: g } : {}),
        ...(laid ? { laid } : {}),
        tile: info.geom.originAt === "minCorner",
      });
      mine.set(id, list);
    }
    if (mine.size === 0) continue;
    const nearAny = planIndex(reach);
    const stamps = ctx.opts.plan?.levels.find((l) => l.id === lv.levelId)?.stamps ?? [];
    const lifts = new Map(stamps.map((s) => [s.id, s.lift ?? 0]));
    const cells = new Map(stamps.map((s) => [s.id, s.at]));
    for (const [id, pieces] of mine) {
      const inst = ctx.arrangementOf(lv.levelId, id);
      const lift = lifts.get(id) ?? 0;
      // its ground: where the mount puts its base, below any lift (a lifted placement stands on what is under it)
      const base = inst?.mount === "air" ? null : (inst?.base ?? 0) - lift;
      // the pieces of other things near this placement
      const own = pieces.map((p) => drawnBox(p.pose));
      const g = FLOAT.gap;
      const others = nearAny(
        minOf(own.map((b) => b.min[0])) - g,
        minOf(own.map((b) => b.min[2])) - g,
        maxOf(own.map((b) => b.max[0])) + g,
        maxOf(own.map((b) => b.max[2])) + g,
      )
        .filter((k) => owner[k] !== id)
        .map((k) => reach[k])
        .filter((b): b is Box => b !== undefined);
      const design = inst?.assembly !== undefined ? designs.get(inst.assembly) : undefined;
      const laid = design && ctx.opts.plan ? laidDesign(ctx.opts.plan, design.id) : undefined;
      // a ground placement (what the build carries: no wall or air mount; a roof mount is refused before it is built,
      // plan/assemblies.ts BUILT_MOUNTS): does it stand on its floor?
      const ground =
        inst?.mount === undefined && base !== null
          ? groundFinding(id, pieces, {
              // the floor at its cell (else where its base stands less its lift) and its base as built (on the grid)
              ground: floorAt(cells.get(id)) ?? base,
              base: inst?.base ?? base + lift,
              lift,
              floorTop,
              cellOf,
            })
          : null;
      if (ground)
        report.add({
          severity: ground.severity,
          code: ground.code,
          levelId: lv.levelId,
          elementId: id,
          count: ground.count,
          message: ground.message,
          hint: ground.hint,
        });
      for (const f of assemblyFindings(id, pieces, base, others, {
        ...(design ? { design } : {}),
        ...(laid ? { laid } : {}),
        lift,
        liftHangs: profile.assemblyWalk,
      }).concat(walkOver(id, laid, inst)))
        report.add({
          severity: f.severity,
          code: f.code,
          levelId: lv.levelId,
          elementId: id,
          count: f.count,
          message: f.message,
          hint: f.hint,
        });
    }
  }
}
