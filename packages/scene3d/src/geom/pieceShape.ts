/**
 * A piece's measured shape, read once from its mesh (the facts pass): where its drawn shape really is, which the
 * collider box does not say. The same reading for every piece, whatever it is meant to be.
 *
 *   visible  the box of the drawn mesh;
 *   ends     for each side at turn 0 (N +z, E +x, S -z, W -x), the lowest and highest vertex within END_BAND of that
 *            side's extreme, and their extent across (x for N and S, z for E and W): a sloped section's low end and
 *            high end, not its box's full height at both;
 *   slope    the rise per tile of the top surface along a level axis (towards +x or +z) when the top is one sloping
 *            line along it (SLOPE), and that axis: a stair's rise, a ramp's, a sloped member's (both axes are tried,
 *            the long one first, so a square stair rising along z is read too);
 *   silhouette  its side outline along that axis (or the long one), station by station (readPieceFacts);
 *   outline  the class of its outline seen from above (straight, corner, curve, cap, area), from an occupancy grid;
 *   shape    a coarse class for search and pruning (round, curved, flat, panel, post, long, block, slope,
 *            upright_round, hollow, organic, pile), from the box, the outline and the shape probe;
 *   colour   the family and value of its read colours (when they were read): hue family by area, light or dark;
 *   front    the side with more mesh detail at turn 0 (triangles near that side), with a confidence 0..1 (the share by
 *            which it leads the next side); below FRONT.sure it is a guess.
 * Glow is not read: the colour side files do not keep the material's family, and the shader names that mark emissive
 * surfaces also mark plastic and screens, so a reading would not be reliable.
 *
 * Heights are above the collider's bottom and x, z from the collider's footprint centre (the frame core places a piece
 * in), in tiles, unturned.
 */
import {
  MEASURED_FRONT_SURE,
  maxOf,
  minOf,
  PIECE_COLOUR_FAMILIES,
  PIECE_SHAPE_CLASSES,
  type PieceColourFamily,
  type PieceFace,
  type PieceShapeClass,
} from "@slabyrinth/core";
import type { MeshData, PieceGeom, Rgb } from "../types/index";
import { rgbToLab } from "./colourSpace";
import { SAMPLE_SPACING, surfaceSamples, type SurfaceSamples } from "./samples";

/** A side of a piece at turn 0. */
export type ShapeSide = "N" | "E" | "S" | "W";
export const SHAPE_SIDES: readonly ShapeSide[] = ["N", "E", "S", "W"];

/** The coarse shape classes (core catalog/pieceWords.ts: the piece search's `shape` words, glow aside). */
export const SHAPE_CLASSES = PIECE_SHAPE_CLASSES;
export type ShapeClass = PieceShapeClass;

/** The outline classes seen from above (what a kit's joint shapes are told by). */
export const OUTLINE_CLASSES = ["straight", "corner", "curve", "cap", "area", "other"] as const;
export type OutlineClass = (typeof OUTLINE_CLASSES)[number];

/** Colour families by hue (and the neutrals); the value says light or dark. */
export const COLOUR_FAMILIES = PIECE_COLOUR_FAMILIES;
export type ColourFamily = PieceColourFamily;

/** One end of the drawn shape: heights above the collider's bottom, and its extent across. */
export interface ShapeEnd {
  readonly lo: number;
  readonly hi: number;
  readonly across: readonly [number, number];
}

export interface PieceShape {
  /** The drawn mesh's box: min and max x, y, z. */
  readonly visible: {
    readonly min: readonly [number, number, number];
    readonly max: readonly [number, number, number];
  };
  /** The longer side of the visible box seen from above, or null when it is square within 10 %. */
  readonly long: "x" | "z" | null;
  readonly ends: Readonly<Record<ShapeSide, ShapeEnd>>;
  /** Rise per tile along `slopeAxis` (towards +x or +z), when the top is one sloping line. */
  readonly slope?: number;
  /** The level axis the top slopes along (the long one when both would do). */
  readonly slopeAxis?: "x" | "z";
  readonly outline: OutlineClass;
  /** For a corner or curve outline: the box corner it turns about (its inside, left empty). */
  readonly inside?: BoxCorner;
  /** For a tile (outline area): the one corner a curve cuts away, the others whole. */
  readonly rounded?: BoxCorner;
  readonly shape: ShapeClass;
  readonly colour?: {
    readonly family: ColourFamily;
    readonly value: "dark" | "mid" | "light";
    /** The area-weighted mean colour (sRGB). */
    readonly rgb: Rgb;
  };
  readonly front?: { readonly side: ShapeSide; readonly confidence: number };
  /** Surface area (square tiles). */
  readonly area: number;
}

/** How near a side's extreme a surface point counts as that end (tiles). */
export const END_BAND = 0.05;

export const SLOPE = {
  /** Columns along the long axis the top line is read in (tiles). */
  step: 0.05,
  /** The share of the columns that must lie near one straight line. */
  fit: 0.75,
  /** How near (tiles): a step of a stair is within it of the stair's line. */
  near: 0.15,
  /** Least rise over the whole length that counts as a slope (tiles). */
  minRise: 0.1,
} as const;

export const FRONT = {
  /** The share of the box's depth, from each side, whose triangles count as that side's detail. */
  band: 0.3,
  /** A front this far ahead of the next side (share) is sure; below it the side is a guess (core reads it so). */
  sure: MEASURED_FRONT_SURE,
} as const;

/** The occupancy grid an outline is read on (cells a side). */
const OUTLINE_CELLS = 16;

/** The probe's depth maps: cells a side, and the six views. */
export const PROBE_CELLS = 16;
export const PROBE_VIEWS = ["top", "bottom", "N", "E", "S", "W"] as const;

/**
 * The coarse shape probe: six depth maps of PROBE_CELLS², one per view (from above, below, and from each side), each
 * cell the depth of the first surface met from that view across the visible box, 0 (at the near face) to 254 (at the
 * far face), 255 where nothing is met. For classes and pruning candidate pairs, never for a distance.
 */
export type ShapeProbe = Readonly<Record<(typeof PROBE_VIEWS)[number], Uint8Array>>;

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** The facts of a mesh with its collider, or null when it has no surface. */
export function readPieceShape(
  mesh: MeshData,
  geom: PieceGeom,
  samples: SurfaceSamples = surfaceSamples(mesh, SAMPLE_SPACING),
): PieceShape | null {
  return readPieceFacts(mesh, geom, samples)?.shape ?? null;
}

/**
 * A piece's side silhouette along its long axis (its slope's axis when it slopes): at stations SILHOUETTE.step apart
 * from one end to the other, the highest and lowest point of its section there (the plane across the axis cuts its
 * triangles exactly) and its extent across (null where nothing of it crosses the station). Between stations a piece is
 * read as the straight blend of the two: the envelope core's joint and connection checks measure pairs on
 * (palette/silhouette.ts).
 */
export interface ShapeSilhouette {
  readonly axis: "x" | "z";
  /** The along coordinate of the first station and the last (the piece's visible min and max on that axis). */
  readonly from: number;
  readonly to: number;
  /** The stations' spacing (the last one stands at `to`, nearer when the length is not a whole number of steps). */
  readonly step: number;
  /** Per station: top, bottom, across from, across to; null where the station meets nothing. */
  readonly stations: ReadonlyArray<readonly [number, number, number, number] | null>;
}

export const SILHOUETTE = {
  /** Station spacing along the axis (tiles). */
  step: 0.05,
} as const;

/** Everything the facts pass reads from the samples at once: the shape, the probe and the silhouette. */
export function readPieceFacts(
  mesh: MeshData,
  geom: PieceGeom,
  samples: SurfaceSamples = surfaceSamples(mesh, SAMPLE_SPACING),
): { shape: PieceShape; probe: ShapeProbe; silhouette: ShapeSilhouette } | null {
  const n = samples.points.length / 3;
  if (n === 0) return null;
  const c = geom.boundsCenter;
  const bottom = c.y - geom.size.y / 2;
  // the samples in the placing frame
  const xs = new Float32Array(n);
  const ys = new Float32Array(n);
  const zs = new Float32Array(n);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const x = (samples.points[i * 3] ?? 0) - c.x;
    const y = (samples.points[i * 3 + 1] ?? 0) - bottom;
    const z = (samples.points[i * 3 + 2] ?? 0) - c.z;
    xs[i] = x;
    ys[i] = y;
    zs[i] = z;
    if (x < (min[0] ?? 0)) min[0] = x;
    if (y < (min[1] ?? 0)) min[1] = y;
    if (z < (min[2] ?? 0)) min[2] = z;
    if (x > (max[0] ?? 0)) max[0] = x;
    if (y > (max[1] ?? 0)) max[1] = y;
    if (z > (max[2] ?? 0)) max[2] = z;
  }
  const [x0, y0, z0] = min as [number, number, number];
  const [x1, y1, z1] = max as [number, number, number];
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const long: "x" | "z" | null = dx > dz * 1.1 ? "x" : dz > dx * 1.1 ? "z" : null;

  const ends = readEnds(mesh, geom, { x0, x1, z0, z1 });
  // the slope along either level axis: the long one first; a square stair may rise along z
  const slopes = (["x", "z"] as const)
    .map((axis) => ({ axis, b: readSlope(n, xs, ys, zs, axis, axis === "z" ? [z0, z1] : [x0, x1]) }))
    .filter((s): s is { axis: "x" | "z"; b: number } => s.b !== undefined)
    .sort((p, q) => Number(q.axis === long) - Number(p.axis === long) || Math.abs(q.b) - Math.abs(p.b));
  const slope = slopes[0];
  const area = meshArea(mesh);
  const { outline, inside, rounded } = readOutline(n, xs, zs, [x0, x1, z0, z1]);
  const probe = probeOf(n, xs, ys, zs, [x0, y0, z0, x1, y1, z1]);
  const shape = shapeClass({
    dx,
    dy,
    dz,
    slope: slope?.b,
    outline,
    probe,
    n,
    xs,
    zs,
    normals: samples.normals,
  });
  const colour = mesh.colours ? colourOf(mesh) : undefined;
  const front = frontOf(mesh);
  const silAxis = slope?.axis ?? long ?? "x";
  return {
    shape: {
      visible: { min: [r3(x0), r3(y0), r3(z0)], max: [r3(x1), r3(y1), r3(z1)] },
      long,
      ends,
      ...(slope !== undefined ? { slope: r3(slope.b), slopeAxis: slope.axis } : {}),
      outline,
      ...(inside ? { inside } : {}),
      ...(rounded ? { rounded } : {}),
      shape,
      ...(colour ? { colour } : {}),
      ...(front ? { front } : {}),
      area: r3(area),
    },
    probe,
    silhouette: readSilhouette(mesh, geom, silAxis, silAxis === "z" ? [z0, z1] : [x0, x1]),
  };
}

/**
 * The silhouette from the mesh's own triangles: at each station the exact section of the surface by the plane across
 * the axis there (each triangle edge that crosses it, met where it crosses), its top, bottom and extent across.
 */
function readSilhouette(
  mesh: MeshData,
  geom: PieceGeom,
  axis: "x" | "z",
  [from, to]: [number, number],
): ShapeSilhouette {
  const { step } = SILHOUETTE;
  const count = Math.max(1, Math.ceil((to - from) / step - 1e-9)) + 1;
  const at = (k: number): number => Math.min(to, from + k * step);
  const acc = Array.from({ length: count }, () => [-Infinity, Infinity, Infinity, -Infinity]);
  const c = geom.boundsCenter;
  const bottom = c.y - geom.size.y / 2;
  const p = mesh.positions;
  const ix = mesh.indices;
  // a vertex in the placing frame: along, height, across
  const v = (i: number): [number, number, number] => {
    const x = (p[i * 3] ?? 0) - c.x;
    const z = (p[i * 3 + 2] ?? 0) - c.z;
    return axis === "x" ? [x, (p[i * 3 + 1] ?? 0) - bottom, z] : [z, (p[i * 3 + 1] ?? 0) - bottom, x];
  };
  const add = (k: number, y: number, across: number): void => {
    const a = acc[k];
    if (!a) return;
    a[0] = Math.max(a[0] ?? 0, y);
    a[1] = Math.min(a[1] ?? 0, y);
    a[2] = Math.min(a[2] ?? 0, across);
    a[3] = Math.max(a[3] ?? 0, across);
  };
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const tri = [v(ix[t] ?? 0), v(ix[t + 1] ?? 0), v(ix[t + 2] ?? 0)] as const;
    const lo = Math.min(tri[0][0], tri[1][0], tri[2][0]);
    const hi = Math.max(tri[0][0], tri[1][0], tri[2][0]);
    const k0 = Math.max(0, Math.ceil((lo - from) / step - 1e-9));
    const k1 = Math.min(count - 1, Math.floor((hi - from) / step + 1e-9) + 1);
    for (let k = k0; k <= k1; k++) {
      const s = at(k);
      if (s < lo - 1e-6 || s > hi + 1e-6) continue;
      for (let e = 0; e < 3; e++) {
        const a = tri[e] ?? tri[0];
        const b = tri[(e + 1) % 3] ?? tri[0];
        if (Math.abs(a[0] - s) <= 1e-6) add(k, a[1], a[2]);
        if ((a[0] - s) * (b[0] - s) < 0) {
          const w = (s - a[0]) / (b[0] - a[0]);
          add(k, a[1] + w * (b[1] - a[1]), a[2] + w * (b[2] - a[2]));
        }
      }
    }
  }
  return {
    axis,
    from: r3(from),
    to: r3(to),
    step,
    stations: acc.map((a) =>
      (a[0] ?? -Infinity) === -Infinity
        ? null
        : ([r3(a[0] ?? 0), r3(a[1] ?? 0), r3(a[2] ?? 0), r3(a[3] ?? 0)] as const),
    ),
  };
}

/**
 * Each side's end from the mesh's own vertices (exact to the mesh): the lowest and highest vertex within END_BAND of
 * that side's extreme, and their extent across. The extremes are the vertices' own (a vertex always holds them).
 */
function readEnds(
  mesh: MeshData,
  geom: PieceGeom,
  b: { x0: number; x1: number; z0: number; z1: number },
): Record<ShapeSide, ShapeEnd> {
  const c = geom.boundsCenter;
  const bottom = c.y - geom.size.y / 2;
  const p = mesh.positions;
  const n = p.length / 3;
  const acc = (): { lo: number; hi: number; a0: number; a1: number } => ({
    lo: Infinity,
    hi: -Infinity,
    a0: Infinity,
    a1: -Infinity,
  });
  const e = { N: acc(), E: acc(), S: acc(), W: acc() };
  const add = (k: ShapeSide, y: number, across: number): void => {
    const a = e[k];
    a.lo = Math.min(a.lo, y);
    a.hi = Math.max(a.hi, y);
    a.a0 = Math.min(a.a0, across);
    a.a1 = Math.max(a.a1, across);
  };
  for (let i = 0; i < n; i++) {
    const x = (p[i * 3] ?? 0) - c.x;
    const y = (p[i * 3 + 1] ?? 0) - bottom;
    const z = (p[i * 3 + 2] ?? 0) - c.z;
    if (z >= b.z1 - END_BAND) add("N", y, x);
    if (z <= b.z0 + END_BAND) add("S", y, x);
    if (x >= b.x1 - END_BAND) add("E", y, z);
    if (x <= b.x0 + END_BAND) add("W", y, z);
  }
  const out = (a: ReturnType<typeof acc>): ShapeEnd => ({
    lo: r3(a.lo),
    hi: r3(a.hi),
    across: [r3(a.a0), r3(a.a1)],
  });
  return { N: out(e.N), E: out(e.E), S: out(e.S), W: out(e.W) };
}

/**
 * The top surface's rise per tile along `axis`: the highest sample in each column of SLOPE.step along it, and the
 * line through them by the median of the pairwise slopes (Theil–Sen: a fitting standing above the top, a few columns'
 * worth, does not tilt it); a slope when SLOPE.fit of the columns lie within SLOPE.near of that line and it rises
 * SLOPE.minRise or more over the length. Undefined for a level top, or one too uneven to be one line.
 */
function readSlope(
  n: number,
  xs: Float32Array,
  ys: Float32Array,
  zs: Float32Array,
  axis: "x" | "z",
  [from, to]: [number, number],
): number | undefined {
  const cols = Math.max(1, Math.ceil((to - from) / SLOPE.step));
  const top = new Float64Array(cols).fill(-Infinity);
  const along = axis === "x" ? xs : zs;
  for (let i = 0; i < n; i++) {
    const k = Math.min(cols - 1, Math.max(0, Math.floor(((along[i] ?? 0) - from) / SLOPE.step)));
    if ((ys[i] ?? 0) > (top[k] ?? 0)) top[k] = ys[i] ?? 0;
  }
  const pts: Array<[number, number]> = [];
  for (let k = 0; k < cols; k++) {
    const y = top[k] ?? -Infinity;
    if (y !== -Infinity) pts.push([from + (k + 0.5) * SLOPE.step, y]);
  }
  if (pts.length < 4) return undefined;
  // pairs a third of the length apart or more: two columns of one stair tread say nothing of its rise
  const apart = (to - from) / 3;
  const slopes: number[] = [];
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) {
      const [ti, yi] = pts[i] ?? [0, 0];
      const [tj, yj] = pts[j] ?? [0, 0];
      if (tj - ti >= apart) slopes.push((yj - yi) / (tj - ti));
    }
  if (slopes.length === 0) return undefined;
  slopes.sort((a, b) => a - b);
  const b = slopes[Math.floor(slopes.length / 2)] ?? 0;
  const offsets = pts.map(([t, y]) => y - b * t).sort((p, q) => p - q);
  const a = offsets[Math.floor(offsets.length / 2)] ?? 0;
  const near = pts.filter(([t, y]) => Math.abs(y - (a + b * t)) <= SLOPE.near).length;
  if (near < SLOPE.fit * pts.length) return undefined;
  if (Math.abs(b) * (to - from) < SLOPE.minRise) return undefined;
  return b;
}

function meshArea(m: MeshData): number {
  const p = m.positions;
  const ix = m.indices;
  let area = 0;
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const a = (ix[t] ?? 0) * 3;
    const b = (ix[t + 1] ?? 0) * 3;
    const c = (ix[t + 2] ?? 0) * 3;
    const ux = (p[b] ?? 0) - (p[a] ?? 0);
    const uy = (p[b + 1] ?? 0) - (p[a + 1] ?? 0);
    const uz = (p[b + 2] ?? 0) - (p[a + 2] ?? 0);
    const vx = (p[c] ?? 0) - (p[a] ?? 0);
    const vy = (p[c + 1] ?? 0) - (p[a + 1] ?? 0);
    const vz = (p[c + 2] ?? 0) - (p[a + 2] ?? 0);
    area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return area;
}

/** The box corners, from above: the inside corner of a corner or curve outline is one of them. */
export type BoxCorner = "SW" | "SE" | "NE" | "NW";
const BOX_CORNERS: readonly BoxCorner[] = ["SW", "SE", "NE", "NW"];

/**
 * The outline seen from above, on a grid of OUTLINE_CELLS along the visible box's longer side (a cell is filled when a
 * sample falls in it), and for a corner or a curve the box corner it turns about (its inside, which it leaves empty):
 *   cap       the box is small both ways (at most OUTLINE.cap tiles): a post, a filler, an end piece;
 *   straight  long (one side at least OUTLINE.long times the other) and filling its box: a run;
 *   area      filling its box and not long: a tile;
 *   corner    one corner quarter of the box empty (its inside), the two beside it filled, and the opposite one filled
 *             too: an L with a sharp outer corner;
 *   curve     the same, but the opposite quarter cut away: an arc about its inside, or an L whose outer corner is
 *             rounded;
 *   other     anything else.
 */
function readOutline(
  n: number,
  xs: Float32Array,
  zs: Float32Array,
  [x0, x1, z0, z1]: number[],
): { outline: OutlineClass; inside?: BoxCorner; rounded?: BoxCorner } {
  const dx = (x1 ?? 0) - (x0 ?? 0);
  const dz = (z1 ?? 0) - (z0 ?? 0);
  if (dx <= OUTLINE.cap && dz <= OUTLINE.cap) return { outline: "cap" };
  const N = OUTLINE_CELLS;
  // cells keep the box's proportions: a long thin run is a few cells thick, not sixteen
  const cell = Math.max(dx, dz) / N;
  const nx = Math.max(1, Math.ceil(dx / cell - 1e-9));
  const nz = Math.max(1, Math.ceil(dz / cell - 1e-9));
  const grid = new Uint8Array(nx * nz);
  for (let i = 0; i < n; i++) {
    const gx = Math.min(nx - 1, Math.max(0, Math.floor(((xs[i] ?? 0) - (x0 ?? 0)) / cell)));
    const gz = Math.min(nz - 1, Math.max(0, Math.floor(((zs[i] ?? 0) - (z0 ?? 0)) / cell)));
    grid[gz * nx + gx] = 1;
  }
  let filled = 0;
  for (const v of grid) filled += v;
  const share = filled / grid.length;
  const longish = Math.max(dx, dz) >= OUTLINE.long * Math.min(dx, dz);
  // the four corner quarters' fill (a quarter of each side), in BOX_CORNERS order
  const q = (cx: number, cz: number): number => {
    const ax = Math.max(1, Math.floor(nx / 4));
    const az = Math.max(1, Math.floor(nz / 4));
    let f = 0;
    for (let i = 0; i < ax; i++)
      for (let k = 0; k < az; k++) {
        const gx = cx === 0 ? i : nx - 1 - i;
        const gz = cz === 0 ? k : nz - 1 - k;
        f += grid[gz * nx + gx] ?? 0;
      }
    return f / (ax * az);
  };
  const corners = [q(0, 0), q(1, 0), q(1, 1), q(0, 1)];
  if (share >= OUTLINE.full) {
    if (longish) return { outline: "straight" };
    // a tile with one corner cut away by a curve (the others whole): its rounded corner, only where its rim truly is an
    // arc about the corner opposite (an emptier corner alone is not one)
    const cut = corners.flatMap((f, k) => (f < OUTLINE.sharp ? [k] : []));
    const whole = corners.filter((f) => f >= OUTLINE.whole).length;
    const candidate = cut.length === 1 && whole === 3 ? BOX_CORNERS[cut[0] ?? -1] : undefined;
    const rounded =
      candidate !== undefined && quarterArc(n, xs, zs, [x0 ?? 0, x1 ?? 0, z0 ?? 0, z1 ?? 0], candidate)
        ? candidate
        : undefined;
    return rounded ? { outline: "area", rounded } : { outline: "area" };
  }
  if (longish) return { outline: "other" };
  // the emptiest corner with both neighbours filled is the inside
  let best = -1;
  for (let k = 0; k < 4; k++) {
    if ((corners[k] ?? 1) > OUTLINE.empty) continue;
    const sides = [corners[(k + 1) % 4] ?? 0, corners[(k + 3) % 4] ?? 0];
    if (sides.some((s) => s < OUTLINE.half)) continue;
    if (best < 0 || (corners[k] ?? 1) < (corners[best] ?? 1)) best = k;
  }
  const inside = BOX_CORNERS[best];
  if (inside === undefined) return { outline: "other" };
  const opposite = corners[(best + 2) % 4] ?? 0;
  return { outline: opposite >= OUTLINE.sharp ? "corner" : "curve", inside };
}

/**
 * Does the outline seen from above end in an arc about the corner opposite `cut` (a quarter disc's rim)? Its rim is
 * read in ARC.bins equal turns across the quarter (from one side through the corner to the other): the farthest sample
 * from the opposite corner in each turn. It is an arc when every turn holds samples and the rim's radius is one within
 * ARC.residual of its middle, all the way across (a square box's rim instead runs out to its sides and corner, a 41 %
 * spread; a piece whose one corner is merely emptier keeps that spread over most of the quarter).
 */
export function quarterArc(
  n: number,
  xs: Float32Array,
  zs: Float32Array,
  [x0, x1, z0, z1]: readonly [number, number, number, number],
  cut: BoxCorner,
): boolean {
  const ox = cut.includes("W") ? x1 : x0;
  const oz = cut.includes("S") ? z1 : z0;
  const sx = cut.includes("W") ? -1 : 1;
  const sz = cut.includes("S") ? -1 : 1;
  const rim = new Float64Array(ARC.bins);
  for (let i = 0; i < n; i++) {
    const dx = ((xs[i] ?? 0) - ox) * sx;
    const dz = ((zs[i] ?? 0) - oz) * sz;
    if (dx < 0 || dz < 0) continue;
    const b = Math.min(ARC.bins - 1, Math.floor((Math.atan2(dz, dx) / (Math.PI / 2)) * ARC.bins));
    rim[b] = Math.max(rim[b] ?? 0, Math.hypot(dx, dz));
  }
  const rims = [...rim];
  if (rims.some((r) => r <= 0)) return false;
  return maxOf(rims) - minOf(rims) <= 2 * ARC.residual;
}

export const ARC = {
  /** The turns a quarter's rim is read in (6° each). */
  bins: 15,
  /**
   * How far a rim's radius may stray from one radius (tiles): two sample spacings (samples.ts SAMPLE_SPACING, 0.02: the
   * rim in a turn is read within about one) and the faceting of a mesh's round edge (a 32-sided round of radius 4
   * strays 0.02), so about 0.06.
   */
  residual: 0.06,
} as const;

export const OUTLINE = {
  /** Both sides at most this (tiles): a cap. */
  cap: 0.6,
  /** One side at least this many times the other: long (a 1 × 0.5 wall drawn 0.6 deep is a run). */
  long: 1.5,
  /** A box this full seen from above is filled. */
  full: 0.85,
  /** A corner quarter this empty is an inside corner; this full is filled. */
  empty: 0.25,
  half: 0.5,
  /** The outer corner quarter this full is a sharp corner; less is cut by a curve. */
  sharp: 0.75,
  /** A corner quarter this full is whole (a tile's other three corners, beside a rounded one). */
  whole: 0.95,
} as const;

/** The six depth maps of samples (see ShapeProbe). */
function probeOf(
  n: number,
  xs: Float32Array,
  ys: Float32Array,
  zs: Float32Array,
  [x0, y0, z0, x1, y1, z1]: [number, number, number, number, number, number],
): ShapeProbe {
  const C = PROBE_CELLS;
  const maps = Object.fromEntries(PROBE_VIEWS.map((v) => [v, new Uint8Array(C * C).fill(255)])) as Record<
    (typeof PROBE_VIEWS)[number],
    Uint8Array
  >;
  const cellOf = (v: number, a: number, b: number): number =>
    Math.min(C - 1, Math.max(0, Math.floor(((v - a) / Math.max(b - a, 1e-6)) * C)));
  const depthOf = (v: number, near: number, far: number): number =>
    Math.min(254, Math.max(0, Math.round(((v - near) / (far - near || 1e-6)) * 254)));
  const put = (m: Uint8Array, i: number, d: number): void => {
    if (d < (m[i] ?? 255)) m[i] = d;
  };
  for (let s = 0; s < n; s++) {
    const x = xs[s] ?? 0;
    const y = ys[s] ?? 0;
    const z = zs[s] ?? 0;
    const cx = cellOf(x, x0, x1);
    const cy = cellOf(y, y0, y1);
    const cz = cellOf(z, z0, z1);
    put(maps.top, cz * C + cx, depthOf(y, y1, y0));
    put(maps.bottom, cz * C + cx, depthOf(y, y0, y1));
    put(maps.N, cy * C + cx, depthOf(z, z1, z0));
    put(maps.S, cy * C + cx, depthOf(z, z0, z1));
    put(maps.E, cy * C + cz, depthOf(x, x1, x0));
    put(maps.W, cy * C + cz, depthOf(x, x0, x1));
  }
  return maps;
}

/**
 * A piece's faces as its probe shows them (core catalog/pieceJobs.ts reads them): seen along x, along z and from above,
 * the share of its box where nothing is met, and how far what is met lies from one level (the mean distance from the
 * middle one, tiles), and the share of its four corners that is filled (a circle's are clear). Of two opposite sides the
 * more level one: a piece is turned with its good side out. Read from the stored maps, so it needs no mesh; an opening
 * shows up to a cell (a sixteenth of the box) narrower than it is, one no wider than that not at all.
 */
export function faceFacts(
  probe: ShapeProbe,
  visible: PieceShape["visible"],
): Record<"x" | "y" | "z", PieceFace> {
  const face = (axis: 0 | 1 | 2, views: ReadonlyArray<(typeof PROBE_VIEWS)[number]>): PieceFace => {
    const deep = (visible.max[axis] - visible.min[axis]) / 254;
    const read = views.map((view) => {
      // (how many cells lie at each depth: a whole catalog is read at once)
      const at = new Uint16Array(256);
      for (const d of probe[view]) at[d] = (at[d] ?? 0) + 1;
      const met = probe[view].length - (at[255] ?? 0);
      let middle = 0;
      for (let below = at[0] ?? 0; below <= met / 2 && middle < 254; below += at[middle] ?? 0) middle++;
      let off = 0;
      for (let d = 0; d < 255; d++) off += (at[d] ?? 0) * Math.abs(d - middle);
      return {
        open: r3(1 - met / probe[view].length),
        uneven: r3((off / Math.max(1, met)) * deep),
        corners: r3(cornersMet(probe[view]) / 16),
      };
    });
    return read.reduce((p, q) => (q.uneven < p.uneven ? q : p));
  };
  return { x: face(0, ["E", "W"]), y: face(1, ["top"]), z: face(2, ["N", "S"]) };
}

/** How many of the 16 cells in a probe map's four corners (2 × 2 each) are met. */
function cornersMet(m: Uint8Array): number {
  const C = PROBE_CELLS;
  let k = 0;
  for (const j of [0, 1, C - 2, C - 1])
    for (const i of [0, 1, C - 2, C - 1]) if ((m[j * C + i] ?? 255) !== 255) k++;
  return k;
}

/**
 * Does a probe map show a disc: about π/4 of its cells met (± 0.08), its four corner cells (2 × 2 each) all clear, and
 * its middle met?
 */
function discLike(m: Uint8Array): boolean {
  const C = PROBE_CELLS;
  let k = 0;
  for (const v of m) if (v !== 255) k++;
  if (Math.abs(k / m.length - Math.PI / 4) > 0.08 || cornersMet(m) > 0) return false;
  const met = (i: number, j: number): boolean => (m[j * C + i] ?? 255) !== 255;
  return met(C / 2, C / 2) && met(C / 2 - 1, C / 2 - 1);
}

/**
 * The coarse class, first rule that holds (each over measured numbers only):
 *   slope          the top is one sloping line rising more than a quarter tile per tile;
 *   post           at least twice as tall as its wider side, and at most 0.6 across;
 *   flat           at most a quarter as tall as its narrower side, and at most 0.3 tall;
 *   panel          its thin side (seen from above) at most 0.3 of its larger other side and at most half the smaller;
 *   long           one side at least three times each of the others;
 *   round          seen from above it fills a disc (π/4 of its box ± 0.08, its corners clear) and its sides keep one
 *                  distance from its axis (their spread at most 15 % of it);
 *   upright_round  seen from a side it fills a disc the same way, and it is at most half as deep as it is wide;
 *   curved         its outline is an arc about a corner;
 *   hollow         its inside seen from above lies at least 40 % of its height below its rim (a bowl, a box, a shell);
 *   organic, pile  most of its surface faces no axis (more than 60 %); a pile when it is lower than half its width;
 *   block          anything else.
 */
function shapeClass(o: {
  dx: number;
  dy: number;
  dz: number;
  slope: number | undefined;
  outline: OutlineClass;
  probe: ShapeProbe;
  n: number;
  xs: Float32Array;
  zs: Float32Array;
  normals: Float32Array;
}): ShapeClass {
  const { dx, dy, dz } = o;
  const wide = Math.max(dx, dz);
  const narrow = Math.min(dx, dz);
  if (o.slope !== undefined && Math.abs(o.slope) > 0.25) return "slope";
  if (dy >= 2 * wide && wide <= 0.6) return "post";
  if (dy <= 0.25 * narrow && dy <= 0.3) return "flat";
  if (narrow <= 0.3 * Math.max(wide, dy) && Math.min(wide, dy) >= 2 * narrow) return "panel";
  if (wide >= 3 * narrow && wide >= 3 * dy) return "long";
  if (dy >= 3 * wide) return "long";
  if (discLike(o.probe.top) && Math.abs(dx - dz) <= 0.15 * wide && roundAbout(o)) return "round";
  for (const [face, w, d] of [
    [o.probe.N, dx, dz],
    [o.probe.E, dz, dx],
  ] as const)
    if (discLike(face) && Math.abs(w - dy) <= 0.15 * Math.max(w, dy) && d <= 0.5 * w) return "upright_round";
  if (o.outline === "curve") return "curved";
  if (hollowFromAbove(o.probe.top)) return "hollow";
  let axisFacing = 0;
  const m = o.normals.length / 3;
  for (let i = 0; i < m; i++) {
    const a = Math.max(
      Math.abs(o.normals[i * 3] ?? 0),
      Math.abs(o.normals[i * 3 + 1] ?? 0),
      Math.abs(o.normals[i * 3 + 2] ?? 0),
    );
    if (a >= 0.95) axisFacing++;
  }
  if (m > 0 && axisFacing / m < 0.4) return dy < 0.5 * wide ? "pile" : "organic";
  return "block";
}

/** Do the samples' sides keep one distance from the vertical axis through the box's middle (spread ≤ 15 %)? */
function roundAbout(o: { n: number; xs: Float32Array; zs: Float32Array; normals: Float32Array }): boolean {
  let cx = Infinity;
  let cX = -Infinity;
  let cz = Infinity;
  let cZ = -Infinity;
  for (let i = 0; i < o.n; i++) {
    cx = Math.min(cx, o.xs[i] ?? 0);
    cX = Math.max(cX, o.xs[i] ?? 0);
    cz = Math.min(cz, o.zs[i] ?? 0);
    cZ = Math.max(cZ, o.zs[i] ?? 0);
  }
  const mx = (cx + cX) / 2;
  const mz = (cz + cZ) / 2;
  const radii: number[] = [];
  for (let i = 0; i < o.n; i++) {
    if (Math.abs(o.normals[i * 3 + 1] ?? 0) > 0.5) continue;
    radii.push(Math.hypot((o.xs[i] ?? 0) - mx, (o.zs[i] ?? 0) - mz));
  }
  if (radii.length < 8) return false;
  radii.sort((a, b) => a - b);
  const outer = radii.slice(Math.floor(radii.length / 2));
  const mean = outer.reduce((s, r) => s + r, 0) / outer.length;
  const sd = Math.sqrt(outer.reduce((s, r) => s + (r - mean) ** 2, 0) / outer.length);
  return mean > 0 && sd / mean <= 0.15;
}

/** Is the middle of the top view at least 40 % of the height deeper than its rim? */
function hollowFromAbove(top: Uint8Array): boolean {
  const C = PROBE_CELLS;
  let rim = 0;
  let rimN = 0;
  let mid = 0;
  let midN = 0;
  for (let k = 0; k < C; k++)
    for (let i = 0; i < C; i++) {
      const v = top[k * C + i] ?? 255;
      if (v === 255) continue;
      const edge = Math.min(i, k, C - 1 - i, C - 1 - k);
      if (edge <= 1) {
        rim += v;
        rimN++;
      } else if (edge >= 4) {
        mid += v;
        midN++;
      }
    }
  if (rimN === 0 || midN < 4) return false;
  return mid / midN - rim / rimN >= 0.4 * 254;
}

/** The colour family by area of a mesh's read colours, and its value. */
function colourOf(m: MeshData): PieceShape["colour"] {
  const col = m.colours;
  if (!col || col.area <= 0) return undefined;
  const p = m.positions;
  const ix = m.indices;
  const byFamily = new Map<ColourFamily, number>();
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const v = [ix[t] ?? 0, ix[t + 1] ?? 0, ix[t + 2] ?? 0];
    if (v.some((i) => (col.fallback[i] ?? 0) === 1)) continue;
    const rgb: [number, number, number] = [0, 0, 0];
    for (const i of v) for (let k = 0; k < 3; k++) rgb[k] = (rgb[k] ?? 0) + (col.vertex[i * 3 + k] ?? 0) / 3;
    const a = v[0] ?? 0;
    const b = v[1] ?? 0;
    const c = v[2] ?? 0;
    const ux = (p[b * 3] ?? 0) - (p[a * 3] ?? 0);
    const uy = (p[b * 3 + 1] ?? 0) - (p[a * 3 + 1] ?? 0);
    const uz = (p[b * 3 + 2] ?? 0) - (p[a * 3 + 2] ?? 0);
    const wx = (p[c * 3] ?? 0) - (p[a * 3] ?? 0);
    const wy = (p[c * 3 + 1] ?? 0) - (p[a * 3 + 1] ?? 0);
    const wz = (p[c * 3 + 2] ?? 0) - (p[a * 3 + 2] ?? 0);
    const area = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
    const f = colourFamily(rgb);
    byFamily.set(f, (byFamily.get(f) ?? 0) + area);
  }
  let family: ColourFamily = colourFamily(col.rgb);
  let most = 0;
  for (const f of COLOUR_FAMILIES) {
    const a = byFamily.get(f) ?? 0;
    if (a > most) {
      most = a;
      family = f;
    }
  }
  const L = rgbToLab(col.rgb)[0];
  return { family, value: L < 35 ? "dark" : L > 70 ? "light" : "mid", rgb: col.rgb };
}

/**
 * The family of one colour, by CIE Lab: black under L* 18, white over L* 88 with little colour, grey with little colour
 * (chroma under 10); else by hue angle, a dull dark orange or yellow being brown.
 */
export function colourFamily(c: Rgb): ColourFamily {
  const [L, a, b] = rgbToLab(c);
  const chroma = Math.hypot(a, b);
  if (L < 18) return "black";
  if (chroma < 10) return L > 88 ? "white" : "grey";
  // hue angles in Lab: a pure red is near 40°, orange 60°, yellow 95°, green 135°, blue 300°, magenta 330°
  const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  const warm = h < 110 || h >= 350;
  if (warm && L < 60 && chroma < 45 && h >= 30 && h < 110) return "brown";
  if (h >= 350 || h < 50) return "red";
  if (h < 75) return "orange";
  if (h < 110) return "yellow";
  if (h < 200) return "green";
  if (h < 315) return "blue";
  return "purple";
}

/**
 * The side with the most mesh detail at turn 0: the number of triangles whose centres lie in the outer FRONT.band of
 * the mesh's box towards each side (a carved face, a dial, a door's handle side), with how far it leads the next side
 * (share of the leader's count). Counted by position, not by normal: the meshes' winding is not one convention.
 * Undefined for a mesh with no triangles.
 */
function frontOf(m: MeshData): PieceShape["front"] {
  const p = m.positions;
  const ix = m.indices;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let i = 0; i + 2 < p.length; i += 3) {
    x0 = Math.min(x0, p[i] ?? 0);
    x1 = Math.max(x1, p[i] ?? 0);
    z0 = Math.min(z0, p[i + 2] ?? 0);
    z1 = Math.max(z1, p[i + 2] ?? 0);
  }
  const bx = (x1 - x0) * FRONT.band;
  const bz = (z1 - z0) * FRONT.band;
  const toward: Record<ShapeSide, number> = { N: 0, E: 0, S: 0, W: 0 };
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const a = (ix[t] ?? 0) * 3;
    const b = (ix[t + 1] ?? 0) * 3;
    const c = (ix[t + 2] ?? 0) * 3;
    const cx = ((p[a] ?? 0) + (p[b] ?? 0) + (p[c] ?? 0)) / 3;
    const cz = ((p[a + 2] ?? 0) + (p[b + 2] ?? 0) + (p[c + 2] ?? 0)) / 3;
    if (cz >= z1 - bz) toward.N++;
    if (cz <= z0 + bz) toward.S++;
    if (cx >= x1 - bx) toward.E++;
    if (cx <= x0 + bx) toward.W++;
  }
  const ranked = SHAPE_SIDES.map((s) => [s, toward[s]] as const).sort((x, y) => y[1] - x[1]);
  const [first, second] = ranked;
  if (!first || !(first[1] > 0)) return undefined;
  return { side: first[0], confidence: r3((first[1] - (second?.[1] ?? 0)) / first[1]) };
}
