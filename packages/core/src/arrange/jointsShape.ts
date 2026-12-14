/**
 * The shape readings the joint closer and its checks share (arrange/joints.ts, arrange/jointsCover.ts): a placed
 * piece's drawn box from its measured shape (palette/pieceShapes.ts), its drawn plan (a curve's own arc, not its
 * square), boxes filed by the tiles their plan covers, and where the thing a stage builds is a closed body. Pieces and
 * their measured shapes only, never a kind of thing.
 */
import type { PaletteVariant } from "../contracts/compiler";
import type { MeasuredShape } from "../palette/measured";
import { measuredShape, measuredSilhouette, solidAcross } from "../palette/pieceShape";
import { maxOf, minOf } from "../util/lists";
import { rotateXZ } from "../util/turn";
import type { Placed, XZ } from "./piece";
import { inPolygon } from "./scatter";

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

export const poseOf = (p: Placed): Pose => ({
  asset: p.piece.variant.wanted,
  geom: p.piece.variant.geom,
  x: p.x,
  y: p.y,
  z: p.z,
  yaw: p.yaw,
});

/** A box in the frame: min x, y, z and max x, y, z. */
export type Box = { min: [number, number, number]; max: [number, number, number] };

export const shapeOf = (p: Pose): MeasuredShape | undefined => measuredShape(p.asset, p.geom);

/** The drawn box of a piece (its measured box turned by its yaw; else its collider's). */
export function drawnBox(p: Pose): Box {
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
export function planIndex(
  boxes: readonly Box[],
): (x0: number, z0: number, x1: number, z1: number) => number[] {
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

/**
 * A curved piece's arc seen from above, in the frame: the corner it turns about (its measured shape's `inside`), the
 * radius of its band's middle and half the band's width, and the two ways from the corner to its ends (unit, turned
 * with it). Its two end faces lie on the box's sides through the corner (a quarter round about the south-west corner
 * ends on the south side and on the west side), so each one's extent across, from the corner, is the band's radii. A
 * tile with one corner cut away by a curve (`rounded`) is a quarter disc about the corner opposite: its band runs from
 * that corner (0) out to its rim, read where the rim meets the two sides beside the cut corner. Undefined for a piece
 * that is neither.
 */
export function arcOf(p: Pose):
  | {
      cx: number;
      cz: number;
      r: number;
      half: number;
      ends: readonly [readonly [number, number], readonly [number, number]];
    }
  | undefined {
  const s = shapeOf(p);
  // (a tile only: a floor or a surface that takes part in a joint; a prop's plan is read as its box)
  if (s?.outline === "area" && s.rounded !== undefined && p.geom.originAt === "minCorner")
    return discOf(p, s);
  if (s?.outline !== "curve" || s.inside === undefined) return undefined;
  const v = s.visible;
  const west = s.inside.includes("W");
  const south = s.inside.includes("S");
  const lx = west ? v[0] : v[3];
  const lz = south ? v[2] : v[5];
  // the end along x lies on the south (or north) side, its extent across x; the end along z on the west (or east) side
  const ex = s.ends[south ? "S" : "N"];
  const ez = s.ends[west ? "W" : "E"];
  const radii = [Math.abs(ex[2] - lx), Math.abs(ex[3] - lx), Math.abs(ez[2] - lz), Math.abs(ez[3] - lz)];
  const [inner, outer] = [
    (Math.min(radii[0] ?? 0, radii[1] ?? 0) + Math.min(radii[2] ?? 0, radii[3] ?? 0)) / 2,
    (Math.max(radii[0] ?? 0, radii[1] ?? 0) + Math.max(radii[2] ?? 0, radii[3] ?? 0)) / 2,
  ];
  const c = rotateXZ(lx, lz, p.yaw);
  const wx = rotateXZ(west ? 1 : -1, 0, p.yaw);
  const wz = rotateXZ(0, south ? 1 : -1, p.yaw);
  return {
    cx: p.x + c.x,
    cz: p.z + c.z,
    r: (inner + outer) / 2,
    half: (outer - inner) / 2,
    ends: [
      [wx.x, wx.z],
      [wz.x, wz.z],
    ],
  };
}

/** A rounded tile's quarter disc (see arcOf): about the corner opposite the cut one, out to its rim. */
function discOf(p: Pose, s: MeasuredShape): NonNullable<ReturnType<typeof arcOf>> | undefined {
  const cut = s.rounded;
  if (cut === undefined) return undefined;
  const v = s.visible;
  // the corner opposite the cut one: the disc's middle
  const west = !cut.includes("W");
  const south = !cut.includes("S");
  const lx = west ? v[0] : v[3];
  const lz = south ? v[2] : v[5];
  // where the rim meets the side across x from the middle (the cut corner's side: its extent across ends there) and the
  // side across z
  const sx = s.ends[west ? "E" : "W"];
  const sz = s.ends[south ? "N" : "S"];
  // (toward the cut corner: away from the middle)
  const zAt = south ? Math.max(sx[2], sx[3]) : Math.min(sx[2], sx[3]);
  const xAt = west ? Math.max(sz[2], sz[3]) : Math.min(sz[2], sz[3]);
  const outer =
    (Math.hypot((west ? v[3] : v[0]) - lx, zAt - lz) + Math.hypot(xAt - lx, (south ? v[5] : v[2]) - lz)) / 2;
  const c = rotateXZ(lx, lz, p.yaw);
  const wx = rotateXZ(west ? 1 : -1, 0, p.yaw);
  const wz = rotateXZ(0, south ? 1 : -1, p.yaw);
  return {
    cx: p.x + c.x,
    cz: p.z + c.z,
    r: outer / 2,
    half: outer / 2,
    ends: [
      [wx.x, wx.z],
      [wz.x, wz.z],
    ],
  };
}

/**
 * Does a piece's drawn plan hold the point (x, z), `pad` beyond its edges (negative: within them)? Its drawn box seen
 * from above, and for a piece whose outline is a curve, the band of that curve only: about the corner its measured
 * shape turns about, between the radii of its end faces (palette/pieceShapes.ts `inside`, `ends`), so a curved wall
 * holds no point of the square it is drawn in but its own arc.
 */
export function planHolds(p: Pose, x: number, z: number, pad: number): boolean {
  const s = shapeOf(p);
  const g = p.geom.size;
  const v = s?.visible ?? [-g.x / 2, 0, -g.z / 2, g.x / 2, g.y, g.z / 2];
  const l = rotateXZ(x - p.x, z - p.z, -p.yaw);
  if (l.x < v[0] - pad || l.x > v[3] + pad || l.z < v[2] - pad || l.z > v[5] + pad) return false;
  const arc = arcOf(p);
  if (!arc) return true;
  const d = Math.hypot(x - arc.cx, z - arc.cz);
  return d >= arc.r - arc.half - pad && d <= arc.r + arc.half + pad;
}

/** The sample step across a piece's plan for the shape tests (tiles). */
export const SHAPE_STEP = 0.125;

/** Sample points from `a` to `b` at most SHAPE_STEP apart, both ends included (the middle when b < a). */
export function steps(a: number, b: number): number[] {
  if (b <= a) return [(a + b) / 2];
  const n = Math.max(1, Math.ceil((b - a) / SHAPE_STEP));
  return Array.from({ length: n + 1 }, (_, k) => a + ((b - a) * k) / n);
}

export const footArea = (b: Box): number => (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]);

/** Where two drawn boxes overlap seen from above, or null. */
export function overlapXZ(
  a: Box,
  b: Box,
): { x0: number; x1: number; z0: number; z1: number; area: number } | null {
  const x0 = Math.max(a.min[0], b.min[0]);
  const x1 = Math.min(a.max[0], b.max[0]);
  const z0 = Math.max(a.min[2], b.min[2]);
  const z1 = Math.min(a.max[2], b.max[2]);
  return x1 > x0 && z1 > z0 ? { x0, x1, z0, z1, area: (x1 - x0) * (z1 - z0) } : null;
}

export const planDistance = (b: Box, x: number, z: number): number =>
  Math.hypot(Math.max(b.min[0] - x, x - b.max[0], 0), Math.max(b.min[2] - z, z - b.max[2], 0));

/**
 * Does a piece laid in a joint (a kit's joint piece, a course repeated, a band) match the two pieces it joins? It must
 * be of the catalog kit (palette/pieceShapes.ts `kit`, the kit folder) of one of them: a piece of another kit never is,
 * since the tables hold neither its material nor a colour fine enough to match it by (the measured colour is a coarse
 * family: a grey stone wall and a brown timber can both read "brown/mid"). Where the two are of different kits it must
 * also be of the measured colour, family and value, of both. A piece whose kit is not in the tables does not match.
 */
export function styleMatches(
  piece: { readonly variant: { readonly wanted: string; readonly geom: PaletteVariant["geom"] } },
  a: { readonly variant: { readonly wanted: string; readonly geom: PaletteVariant["geom"] } },
  b: { readonly variant: { readonly wanted: string; readonly geom: PaletteVariant["geom"] } },
): boolean {
  const facts = (q: typeof piece) => measuredShape(q.variant.wanted, q.variant.geom);
  const [fp, fa, fb] = [facts(piece), facts(a), facts(b)];
  const kit = fp?.kit;
  if (kit === undefined || (kit !== fa?.kit && kit !== fb?.kit)) return false;
  if (fa?.kit === fb?.kit) return true;
  return fp?.colour !== undefined && fp.colour === fa?.colour && fp.colour === fb?.colour;
}

/**
 * Is a slit closed: from `top` (the lower piece's drawn top) to `foot` (the upper piece's drawn foot), where the two
 * meet seen from above (`region`), all along its run? Its run is read on the upper piece's own plan (a curve's own arc):
 * at every station along it (its long way, or round its arc), some piece of `cover` must span the slit's height and
 * hold that station by its measured plan (`planHolds`: a curve's own arc, not its square), in it or against either face
 * within the touch and the reading's error (a joint piece in it, a band before it, a course's own piece set close
 * behind it, a band of trim another part lays over it). A station no piece holds leaves the slit open there. So the
 * closer and the checks read a slit the same whatever closed it, as the scene's seam check does across the face.
 */
export function slitCovered(
  upper: Pose,
  top: number,
  foot: number,
  region: { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number },
  cover: readonly Pose[],
  lower?: Pose,
): boolean {
  const meet = JOINT.touch + JOINT.reading;
  const spanning = cover.filter((p) => {
    const b = drawnBox(p);
    return (
      b.min[1] <= top + JOINT.touch &&
      b.max[1] >= foot - JOINT.touch &&
      b.max[0] >= region.x0 - meet &&
      b.min[0] <= region.x1 + meet &&
      b.max[2] >= region.z0 - meet &&
      b.min[2] <= region.z1 + meet
    );
  });
  if (spanning.length === 0) return false;
  const arc = arcOf(upper);
  const g = upper.geom.size;
  const way = g.x >= g.z ? rotateXZ(1, 0, upper.yaw) : rotateXZ(0, 1, upper.yaw);
  // (along a straight run, the piece's own pitch: its collider's length; its mesh may reach past it into the next
  // piece's, whose own slit that is)
  const pitch = Math.max(g.x, g.z) / 2;
  const stations = new Map<number, boolean>();
  let apart = false;
  for (const x of steps(region.x0, region.x1))
    for (const z of steps(region.z0, region.z1)) {
      if (!planHolds(upper, x, z, 0)) continue;
      // (nor is it a slit where the lower piece is not, by its own measured plan: only their boxes meet there)
      if (lower !== undefined && !planHolds(lower, x, z, 0)) {
        apart = true;
        continue;
      }
      // (a station: how far along the run, by its long way or round its arc)
      const at = arc
        ? Math.atan2(z - arc.cz, x - arc.cx) * arc.r
        : (x - upper.x) * way.x + (z - upper.z) * way.z;
      if (!arc && Math.abs(at) > pitch) continue;
      const key = Math.round(at / SHAPE_STEP);
      if (stations.get(key) === true) continue;
      stations.set(
        key,
        spanning.some((p) => planHolds(p, x, z, meet)),
      );
    }
  // (the two pieces' own plans never meet over the region: there is no slit between them to close)
  if (stations.size === 0) return apart;
  for (const hit of stations.values()) if (!hit) return false;
  return true;
}

/**
 * Is the point (x, z) between heights y0 and y1 hidden inside a closed body a stage knows of beyond its pieces (a rock's
 * core, a bank behind a wall)? Absent: nothing is. Where the thing's own pieces hide it is read from their measured
 * solid (`insideSolid`), never from a stage's guess at their thickness.
 */
export type HiddenAt = (x: number, z: number, y0: number, y1: number, at?: JointAt) => boolean;

/** The joint a point is asked for: the closing piece and the parts it joins (their pieces). */
export interface JointAt {
  readonly piece: Pose;
  readonly joined: readonly Pose[];
}

/** A floor a stage declares: its walkable top's height and its outline seen from above. */
export interface DeclaredFloor {
  readonly y: number;
  readonly polygon: readonly XZ[];
  /**
   * How thick, drawn, the piece the floor will be paved with after the thing is built is (asked of the build's
   * palette); absent when nothing paves it later or that is unknown.
   */
  readonly paved?: number | undefined;
}

/**
 * Where a joint piece's extra depth is hidden inside a declared floor's layer: in height wholly within the band of the
 * floor pieces actually laid there (their measured underside to their top, within the touch and the reading's error),
 * else, where the thing lays none, of the piece it will be paved with (its top the floor's height, its underside that
 * piece's measured thickness under it; unknown: no band),
 * and in plan within the floor's outline or, for a closing piece (`at`), in the gap between the outline's edge and the
 * joined parts' measured plan: the piece reaches the floor's edge, and from the point away from the floor it meets the
 * joined parts within its own plan (the void at a ceiling's edge where a floor stops short of its wall). Never past the
 * joined parts (outside, the proud limit governs), never below the band. One definition: the closer reads hidden depth from this and from the pieces' own solid (`insideSolid`).
 */
export function floorLayers(
  floors: readonly DeclaredFloor[],
  parts: readonly (readonly Placed[])[],
): HiddenAt {
  const meet = JOINT.touch + JOINT.reading;
  const pieces = parts.flat().map((p) => drawnBox(poseOf(p)));
  const bands = floors.flatMap((f) => {
    // (the floor's own pieces: their drawn top at its height, their middle within its outline)
    const under = pieces
      .filter(
        (b) =>
          Math.abs(b.max[1] - f.y) <= meet &&
          inPolygon(f.polygon, (b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2),
      )
      .map((b) => b.min[1])
      .sort((a, b) => a - b);
    const foot = under[Math.floor(under.length / 2)] ?? (f.paved === undefined ? undefined : f.y - f.paved);
    return foot === undefined ? [] : [{ f, foot }];
  });
  return (x, z, y0, y1, at) =>
    bands.some(({ f, foot }) => {
      if (y1 > f.y + meet || y0 < foot - meet) return false;
      if (inPolygon(f.polygon, x, z)) return true;
      if (!at) return false;
      // the floor's edge nearest the point, within the closing piece's own plan (it bridges the gap)
      const [qx, qz] = nearestOnOutline(f.polygon, x, z);
      if (!planHolds(at.piece, qx, qz, meet)) return false;
      const d = Math.hypot(x - qx, z - qz);
      if (d <= meet) return true;
      // away from the floor, within the piece's own plan, the joined parts' measured plan
      const [ux, uz] = [(x - qx) / d, (z - qz) / d];
      for (let t = 0; ; t += SHAPE_STEP) {
        const [px, pz] = [x + ux * t, z + uz * t];
        if (!planHolds(at.piece, px, pz, meet)) return false;
        if (at.joined.some((p) => planHolds(p, px, pz, meet))) return true;
      }
    });
}

/** The point of an outline's edges nearest (x, z). */
function nearestOnOutline(poly: readonly XZ[], x: number, z: number): [number, number] {
  let best: [number, number] = [x, z];
  let bestD = Infinity;
  for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
    const [ax, az] = poly[k] ?? [0, 0];
    const [bx, bz] = poly[i] ?? [0, 0];
    const [dx, dz] = [bx - ax, bz - az];
    const len = dx * dx + dz * dz;
    const t = len > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len)) : 0;
    const [px, pz] = [ax + dx * t, az + dz * t];
    const d = Math.hypot(x - px, z - pz);
    if (d < bestD) [best, bestD] = [[px, pz], d];
  }
  return best;
}

/** The pieces of a thing filed by plan, for `insideSolid`. */
export interface Solids {
  readonly parts: readonly (readonly Placed[])[];
  readonly flat: ReadonlyArray<{ readonly k: number; readonly i: number; readonly box: Box }>;
  readonly near: (x0: number, z0: number, x1: number, z1: number) => number[];
}

export function solidsOf(parts: readonly (readonly Placed[])[]): Solids {
  const flat = parts.flatMap((ps, k) => ps.map((p, i) => ({ k, i, box: drawnBox(poseOf(p)) })));
  return { parts, flat, near: planIndex(flat.map((f) => f.box)) };
}

/**
 * Is the column (x, z) from y0 to y1 inside a piece of the thing, not of a part `skip` names: a piece solid across its
 * section (palette/pieceShape.ts solidAcross), whose side silhouette at that station holds the point across and the
 * column's heights? A box is not enough: a hollow piece's box holds the room inside it, and a floor is as thick as its
 * own measured solid, not a guessed slab.
 */
export function insideSolid(
  t: Solids,
  x: number,
  z: number,
  y0: number,
  y1: number,
  skip: (k: number) => boolean,
): boolean {
  return t.near(x, z, x, z).some((n) => {
    const f = t.flat[n];
    const p = f ? t.parts[f.k]?.[f.i] : undefined;
    if (!f || !p || skip(f.k)) return false;
    const b = f.box;
    if (x < b.min[0] || x > b.max[0] || z < b.min[2] || z > b.max[2] || b.min[1] > y0 || b.max[1] < y1)
      return false;
    const s = measuredShape(p.piece.variant.wanted, p.piece.variant.geom);
    const sil = measuredSilhouette(p.piece.variant.wanted, p.piece.variant.geom);
    if (!s || !sil || !solidAcross(s)) return false;
    const l = rotateXZ(x - p.x, z - p.z, -p.yaw);
    const [at, across] = sil.axis === "x" ? [l.x, l.z] : [l.z, l.x];
    const q = sil.stations[Math.round((at - sil.from) / sil.step)];
    return (
      q !== undefined &&
      q !== null &&
      across >= q[2] &&
      across <= q[3] &&
      y0 - p.y >= q[1] - JOINT.reading &&
      y1 - p.y <= q[0] + JOINT.reading
    );
  });
}

/**
 * Does the stage keep the space of box `b` clear for walking: a way through or past the thing (a port its side is left
 * open for, a doorway, a lane)? The stage asks its own source of truth (a composed object its frame's declared ways,
 * objects/recipe.ts Draft.ways; verify the plan's, resolve/recipes/keepClear.ts). A hole in a run there is the thing's
 * opening, not a joint, and the closer lays nothing there. Absent: nothing is kept clear.
 */
export type KeptClear = (b: Box) => boolean;
