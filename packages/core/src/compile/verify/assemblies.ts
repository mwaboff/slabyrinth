/**
 * Generator 8 (`assemblies`): each assembly placement's pieces, read on their measured shapes (the drawn box and ends
 * of palette/pieceShapes.ts or of the plan's snapshot, the envelopes of palette/pieceSilhouettes.ts: palette/
 * pieceShape.ts), never on collider boxes; a piece no table or snapshot measured is not judged (it is taken to hold
 * whatever comes near its box, and to flicker with nothing):
 *
 *   verify_assembly_floating  (warning) a group of the placement's touching pieces (envelopes within `FLOAT.gap`, the
 *                             support check's float gap, of each other) that reaches neither the placement's ground
 *                             (where its mount puts its base, below any lift; an air mount has none, and its largest
 *                             group holds itself) nor a piece of
 *                             another element: one per group, its pieces, part and height above what is under it. A
 *                             group made only of `apart` parts is meant to stand or hang free and is not reported;
 *   verify_assembly_flicker   (info) pairs of the placement's pieces with large faces in one plane: two tops, or two
 *                             sides facing the same way (parallel turns only), closer than `COPLANAR.gap` over at least
 *                             `COPLANAR.area` of face both measured shapes hold, exposed (no third piece's envelope
 *                             over it) at `COPLANAR.share` of the points read: the overlap meter's rule (scene3d
 *                             checks/overlap/pairs.ts) on measured shapes. Two tiles follow the game's assumed rules
 *                             (util/tileGrid.ts TILE_GRID_ASSUMED: `sameOverlapFlickers` for two of one piece,
 *                             `sharedPlaneFlickers` for the tops of two different ones). One per placement, its count.
 *
 * The readings (`floatingGroups`, `flickerPairs`) are pure over posed pieces in any frame whose y is up, so a design
 * alone is judged by the same (agent/assemblyCheck.ts).
 */
import type { CompileDiagnosticCode, Placement } from "../../contracts/compiler";
import { drawnBox, planIndex, shapeOf, type Box, type Pose } from "../../arrange/jointsShape";
import type { PieceGroup } from "../../arrange/piece";
import type { MeasuredShape } from "../../palette/measured";
import { measuredInside, measuredPairGap, measuredSilhouette } from "../../palette/pieceShape";
import { maxOf, minOf } from "../../util/lists";
import { TILE_GRID_ASSUMED } from "../../util/tileGrid";
import { overlapArea, rotateXZ, type PlanPoint } from "../../util/turn";
import type { VerifyCtx } from "./context";
import type { PieceFinding } from "./joints";

/** The codes this file emits (VERIFY_CODES lists them). */
export const ASSEMBLY_CHECK_CODES = [
  "verify_assembly_floating",
  "verify_assembly_flicker",
] as const satisfies readonly CompileDiagnosticCode[];

export const FLOAT = {
  /** A piece this near what is under it, or beside it, rests on it or touches it (tiles: the support check's float gap). */
  gap: 0.06,
} as const;

/** The overlap meter's coplanar rule (scene3d checks/overlap/pairs.ts COPLANAR), read on measured shapes. */
export const COPLANAR = {
  /** Two faces closer than this (tiles) in one plane flicker. */
  gap: 0.02,
  /** Over at least this much shared face (tiles²). */
  area: 0.05,
  /** At least this share of the points read on the shared face must be exposed. */
  share: 0.25,
  /** A point this far off the face, outward, is read for what covers it (tiles). */
  probe: 0.03,
  /**
   * How far in from its measured edges a face is taken to start (tiles): a measured end holds every point within 0.05
   * of its side's extreme (palette/measured.ts MeasuredShape.ends), so a bevel that far behind the face widens it: a
   * face's edges that near are not read as face (two kit pieces side by side on their module, their bevels crossing,
   * share none; the scene worker's meter reads the meshes themselves).
   */
  band: 0.05,
} as const;

/** A piece as these checks read it: where it stands, the part that laid it, and whether the game draws it as a tile. */
export interface PosedPiece {
  readonly pose: Pose;
  readonly group?: PieceGroup;
  readonly tile: boolean;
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
 * where both have one; else on their drawn boxes, which hold the drawn shape, so boxes apart are pieces apart and
 * boxes near are taken to touch (the reading can only spare a group, never condemn one).
 */
function touches(a: Pose, b: Pose, ba: Box, bb: Box): boolean {
  if (boxGap(ba, bb) > FLOAT.gap) return false;
  const g = measuredPairGap(placedOf(a), placedOf(b), 2 * FLOAT.gap, FLOAT.gap);
  return !g.measured || g.gap <= FLOAT.gap;
}

/**
 * The groups of touching pieces that nothing holds (see the header). `base`: the frame height of the ground they stand
 * on, or null in the air; `others`: drawn boxes of other things' pieces near them (any of which may hold a group).
 */
export function floatingGroups(
  pieces: readonly PosedPiece[],
  base: number | null,
  others: readonly Box[] = [],
): FloatingGroup[] {
  const n = pieces.length;
  const boxes = pieces.map((p) => drawnBox(p.pose));
  const measured = pieces.map((p) => shapeOf(p.pose) !== undefined);
  const root = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (root[r] !== r) r = root[r] ?? r;
    for (let k = i; root[k] !== r;) {
      const next = root[k] ?? r;
      root[k] = r;
      k = next;
    }
    return r;
  };
  const near = planIndex(boxes);
  const g = FLOAT.gap;
  boxes.forEach((b, i) => {
    for (const j of near(b.min[0] - g, b.min[2] - g, b.max[0] + g, b.max[2] + g)) {
      if (j <= i) continue;
      const bj = boxes[j];
      const pi = pieces[i];
      const pj = pieces[j];
      if (!bj || !pi || !pj || find(i) === find(j)) continue;
      // (a piece no table measured is not judged: it holds whatever comes near its box)
      const joined = !measured[i] || !measured[j] ? boxGap(b, bj) <= g : touches(pi.pose, pj.pose, b, bj);
      if (joined) root[find(i)] = find(j);
    }
  });
  const nearOthers = planIndex(others);
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const l = groups.get(r);
    if (l) l.push(i);
    else groups.set(r, [i]);
  }
  const all = [...groups.values()];
  // in the air the largest group (the first of the largest) is the body, which holds itself
  const body =
    base === null
      ? all.reduce<number[] | undefined>((m, l) => (!m || l.length > m.length ? l : m), undefined)
      : undefined;
  const held = (l: readonly number[]): boolean =>
    l === body ||
    l.some((i) => {
      const b = boxes[i];
      if (!b || !measured[i]) return true;
      if (base !== null && b.min[1] <= base + g) return true;
      return nearOthers(b.min[0] - g, b.min[2] - g, b.max[0] + g, b.max[2] + g).some((k) => {
        const o = others[k];
        return o !== undefined && boxGap(b, o) <= g;
      });
    });
  const out: FloatingGroup[] = [];
  for (const l of all) {
    if (held(l)) continue;
    // (a group of parts meant to stand or hang free)
    if (l.every((i) => pieces[i]?.group?.role === "apart")) continue;
    const bs = l.map((i) => boxes[i]).filter((b): b is Box => b !== undefined);
    const lowest = l.reduce((m, i) => ((boxes[i]?.min[1] ?? 0) < (boxes[m]?.min[1] ?? 0) ? i : m));
    const bottom = minOf(bs.map((b) => b.min[1]));
    const x0 = minOf(bs.map((b) => b.min[0]));
    const x1 = maxOf(bs.map((b) => b.max[0]));
    const z0 = minOf(bs.map((b) => b.min[2]));
    const z1 = maxOf(bs.map((b) => b.max[2]));
    // what is under it: the highest top below its bottom over its plan, of its thing's other pieces or another's
    const mine = new Set(l);
    const under = [
      ...near(x0, z0, x1, z1)
        .filter((k) => !mine.has(k))
        .map((k) => boxes[k]),
      ...nearOthers(x0, z0, x1, z1).map((k) => others[k]),
    ]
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
    out.push({
      pieces: l,
      path: pieces[lowest]?.group?.path ?? "",
      at: [(x0 + x1) / 2, bottom, (z0 + z1) / 2],
      above: floor === null ? null : Math.max(0, bottom - floor),
    });
  }
  return out;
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

/**
 * The pairs of pieces whose large faces lie in one plane (see the header). `assumed`: the game's unmeasured tile rules
 * (util/tileGrid.ts TILE_GRID_ASSUMED, the one place they live).
 */
export function flickerPairs(
  pieces: readonly PosedPiece[],
  assumed: Pick<typeof TILE_GRID_ASSUMED, "sameOverlapFlickers" | "sharedPlaneFlickers"> = TILE_GRID_ASSUMED,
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
      const tiles = pa.tile && pb.tile;
      const same = pa.pose.asset.toLowerCase() === pb.pose.asset.toLowerCase();
      // two tiles: the game's assumed rules (two of one piece in one plane; two different tops in one plane)
      if (tiles && same && !assumed.sameOverlapFlickers) continue;
      const pair = topPair(
        i,
        j,
        pa.pose,
        pb.pose,
        ma,
        mb,
        ba,
        bb,
        tiles && !same && !assumed.sharedPlaneFlickers,
        exposed,
      );
      const found = pair ?? sidePair(i, j, pa.pose, pb.pose, ma, mb, exposed);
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

/** An assembly placement's findings, as `floatingGroups` and `flickerPairs` read it, on one thing named `name`. */
export function assemblyFindings(
  name: string,
  pieces: readonly PosedPiece[],
  base: number | null,
  others: readonly Box[] = [],
): PieceFinding[] {
  const out: PieceFinding[] = [];
  for (const f of floatingGroups(pieces, base, others)) {
    const n = f.pieces.length;
    out.push({
      severity: "warning",
      code: "verify_assembly_floating",
      count: n,
      message: `${String(n)} pieces of ${name} hang with nothing under them at ${f.path}${f.above === null ? "" : `, ${f.above.toFixed(2)} tiles above what is under them`}`,
      hint: "Rest them on what is below or sink them into it; mark the part apart if it hangs free on purpose.",
      path: f.path,
      at: f.at,
    });
  }
  const pairs = flickerPairs(pieces);
  const first = pairs[0];
  if (first) {
    const path = pieces[first.a]?.group?.path ?? "";
    out.push({
      severity: "info",
      code: "verify_assembly_flicker",
      count: pairs.length,
      message: `${String(pairs.length)} pair(s) of pieces of ${name} have large faces in one plane, closer than ${String(COPLANAR.gap)} (they flicker in the game), the first at ${path}`,
      hint: "Sink one face into the other or set it apart by more than 0.02 (a tile by a grid step).",
      path,
      at: first.at,
    });
  }
  return out;
}

/**
 * The verify check (see the header): every placement of an assembly on every level, its pieces read with their groups
 * (RealizedSet.groups), its ground the instance's base (ResolvedArrangement.base) less the placement's `lift` (read
 * from the plan when verify has it), the pieces of other elements near it as what may hold it.
 */
export function checkAssemblies(
  ctx: VerifyCtx,
  groups: ReadonlyMap<Placement, PieceGroup> | undefined,
): void {
  const { profile, set, report } = ctx;
  if (!profile.assemblies) return;
  const placed = set.placed;
  for (const lv of set.levels) {
    const mine = new Map<string, PosedPiece[]>();
    // every piece's reach (its drawn box with its collider's: either may hold a group of another thing) and its owner
    const reach: Box[] = [];
    const owner: Array<string | undefined> = [];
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
      const list = mine.get(id) ?? [];
      list.push({ pose, ...(g ? { group: g } : {}), tile: info.geom.originAt === "minCorner" });
      mine.set(id, list);
    }
    if (mine.size === 0) continue;
    const nearAny = planIndex(reach);
    const lifts = new Map(
      (ctx.opts.plan?.levels.find((l) => l.id === lv.levelId)?.stamps ?? []).map((s) => [s.id, s.lift ?? 0]),
    );
    for (const [id, pieces] of mine) {
      const inst = ctx.arrangementOf(lv.levelId, id);
      // its ground: where the mount puts its base, below any lift (a lifted placement stands on what is under it)
      const base = inst?.mount === "air" ? null : (inst?.base ?? 0) - (lifts.get(id) ?? 0);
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
      for (const f of assemblyFindings(id, pieces, base, others))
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
