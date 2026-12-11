/**
 * The last two steps of the signed closing order (design §1.6 rule 2 b and c, amendment 05), for a slit between two
 * courses that no module fit and no kit piece closed, along any run, straight or curved, for any two parts (or two
 * courses of one part). Each step is tried only where the one before could not close the slit; what stays open is left
 * for the build's checks to report (arrange/joints.ts counts it).
 *
 *   overlap  (b) one of the two courses' own pieces repeated toward the other so the slit is covered from behind: the
 *            course over it lowered, else the course under it raised, by whole quarter steps up for a tile (0.25) and by
 *            the slit and the joint overlap for a prop, and set back from its face so no face of it lies in a plane
 *            with a face beside it (a tile by a half-tile step across, a prop by `COVER.inset`). Laid only where every
 *            part of it outside the two courses' own plan is hidden (inside a closed body the stage states, or inside
 *            another piece of the thing), never above or below the two courses, never changing a height.
 *   band     (c) a band of props of the standard catalog that the stage offers (`CoverCtx.pool`), long pieces matched to
 *            both courses' measured colour family (and material family, where their words tell one), laid along the
 *            run at their own length (overlapping neighbours stepped proud in turn so no two faces share a plane),
 *            following a curve in 15° (or 30°) facets, 0.02 to 0.05 proud of both faces, reaching at most a quarter
 *            step over either course, within the two courses' shape (or hidden), through nothing else. One piece for
 *            the whole run, in up to `COVER.rows` rows; where none fits, nothing is laid.
 * Neither step fills a part's own openings: the slits it is given are joints (arrange/joints.ts partSlits leaves a
 * declared open part's bays out). Pieces and their measured shapes only, never a kind of thing.
 */
import { PIECE_MATERIAL_WORDS, pieceWordStem, type PieceMaterialFamily } from "../catalog/pieceWords";
import { measuredSilhouette, solidAcross } from "../palette/pieceShape";
import { maxOf, minOf } from "../util/lists";
import { TILE_STEP_ACROSS, TILE_STEP_UP } from "../util/tileGrid";
import { rotateXZ } from "../util/turn";
import { snapYaw, type ArrangePiece, type Placed } from "./piece";
import {
  JOINT,
  arcOf,
  drawnBox,
  planHolds,
  planIndex,
  poseOf,
  shapeOf,
  steps,
  type Box,
  type HiddenAt,
  type Pose,
} from "./jointsShape";

export const COVER = {
  /** A prop repeated behind a slit stands this far behind the face it repeats: out of the flicker band (tiles). */
  inset: 0.05,
  /** Two faces this near and parallel lie in one plane: they flicker (tiles; the scene checks' coplanar band). */
  flicker: 0.02,
  /** A band stands this proud of the faces it covers, and at most `proudMax` (measured skins, T5b: 0.02 to 0.05). */
  proud: 0.02,
  proudMax: 0.05,
  /** A band piece overlapping a neighbour stands this proud instead, so the two faces are out of one plane. */
  proudStep: 0.045,
  /** A band reaches at most this far over either course (tiles: one grid step up). */
  cover: TILE_STEP_UP,
  /** A band is at most this many rows of its piece (more would be a course, not a band). */
  rows: 3,
  /** A band's rows step this share of their height (closed prop courses: 0.98, T5b). */
  rowStep: 0.98,
  /** The turns a band's facets step round a curve (degrees; 15° and 30° rings read as round in the game). */
  facets: [30, 15],
  /** A band piece is solid: its side silhouette spans this share of its height at this share of its stations. */
  solid: 0.8,
} as const;

/** A slit between a course (`lower`, [part, piece] in the parts given) and the course over it (`upper`). */
export interface CoverSlit {
  readonly lower: readonly [part: number, piece: number];
  readonly upper: readonly [part: number, piece: number];
  /** The lower piece's drawn top and the upper one's drawn foot. */
  readonly top: number;
  readonly foot: number;
}

/** What the steps laid: copies set behind slits, and the bands (their two parts and how many pieces). */
export interface CoverResult {
  readonly closed: ReadonlySet<CoverSlit>;
  /** The slits a course's own piece repeated behind them closed, one copy each. */
  readonly overlaps: readonly CoverSlit[];
  readonly bands: ReadonlyArray<{ readonly lower: number; readonly upper: number; readonly pieces: number }>;
}

/** What a stage gives the steps: where its thing is a closed body, and the props a band may be laid of. */
export interface CoverCtx {
  readonly hidden?: HiddenAt | undefined;
  readonly pool?: readonly ArrangePiece[] | undefined;
}

const MEET = JOINT.touch + JOINT.reading;

/** A piece's frame seen from above: its long way `u`, across it `n`, and its drawn extents along each. */
interface Frame {
  readonly u: readonly [number, number];
  readonly n: readonly [number, number];
  readonly u0: number;
  readonly u1: number;
  readonly n0: number;
  readonly n1: number;
}

/** The corners of a piece's drawn box seen from above, in the frame. */
function corners(p: Pose): Array<readonly [number, number]> {
  const s = shapeOf(p);
  const g = p.geom.size;
  const v = s?.visible ?? [-g.x / 2, 0, -g.z / 2, g.x / 2, g.y, g.z / 2];
  const out: Array<readonly [number, number]> = [];
  for (const x of [v[0], v[3]])
    for (const z of [v[2], v[5]]) {
      const r = rotateXZ(x, z, p.yaw);
      out.push([p.x + r.x, p.z + r.z]);
    }
  return out;
}

/** The extent of a piece's drawn plan along a way (its corners' projections). */
function along(p: Pose, w: readonly [number, number]): [number, number] {
  const ds = corners(p).map(([x, z]) => x * w[0] + z * w[1]);
  return [minOf(ds), maxOf(ds)];
}

/** A piece's frame: its long way is its drawn box's longer side, turned with it. */
function frameOf(p: Pose): Frame {
  const s = shapeOf(p);
  const g = p.geom.size;
  const v = s?.visible ?? [-g.x / 2, 0, -g.z / 2, g.x / 2, g.y, g.z / 2];
  const longX = v[3] - v[0] >= v[5] - v[2];
  const a = longX ? rotateXZ(1, 0, p.yaw) : rotateXZ(0, 1, p.yaw);
  const u: [number, number] = [a.x, a.z];
  const n: [number, number] = [-a.z, a.x];
  const [u0, u1] = along(p, u);
  const [n0, n1] = along(p, n);
  return { u, n, u0, u1, n0, n1 };
}

/** The material family a piece's words tell (its name and kit), or undefined. */
function materialOf(p: ArrangePiece): PieceMaterialFamily | undefined {
  const s = measuredShape(p);
  const words = `${s?.name ?? ""} ${s?.kit ?? ""}`
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z]+/)
    .filter((w) => w.length > 0)
    .map(pieceWordStem);
  for (const [family, list] of Object.entries(PIECE_MATERIAL_WORDS) as Array<
    [PieceMaterialFamily, readonly string[]]
  >)
    if (words.some((w) => list.includes(w))) return family;
  return undefined;
}

const measuredShape = (p: ArrangePiece) => shapeOf(poseOf({ piece: p, x: 0, y: 0, z: 0, yaw: 0 }));
const hueOf = (p: ArrangePiece): string | undefined => measuredShape(p)?.colour?.split("/")[0];

/**
 * The pool's pieces a band may be of, by asset: props, measured, long and straight, and solid all along (a beam, a
 * board, a log: its side silhouette spans `COVER.solid` of its height at that share of its stations; a bench on legs, a
 * rack of pegs or a rope does not).
 */
const BAND_POOL = new WeakMap<readonly ArrangePiece[], ArrangePiece[]>();
function bandPieces(pool: readonly ArrangePiece[]): ArrangePiece[] {
  let out = BAND_POOL.get(pool);
  if (out) return out;
  const seen = new Set<string>();
  out = pool
    .filter((p) => {
      const s = measuredShape(p);
      const id = p.variant.wanted.toLowerCase();
      if (seen.has(id) || p.measures.kind !== "prop" || !s || s.colour === undefined) return false;
      seen.add(id);
      if (s.outline !== "straight" || s.shape !== "long") return false;
      const sil = measuredSilhouette(p.variant.wanted, p.variant.geom);
      const h = s.visible[4] - s.visible[1];
      if (!sil || sil.stations.length === 0) return false;
      const full = sil.stations.filter((q) => q !== null && q[0] - q[1] >= COVER.solid * h).length;
      return full >= COVER.solid * sil.stations.length;
    })
    .sort((a, b) => (a.variant.wanted < b.variant.wanted ? -1 : 1));
  BAND_POOL.set(pool, out);
  return out;
}

/** The thing the slits are in: every piece's drawn box, filed by plan, and its middle seen from above. */
interface Thing {
  readonly parts: Placed[][];
  readonly flat: Array<{ readonly k: number; readonly i: number; readonly box: Box }>;
  readonly near: (x0: number, z0: number, x1: number, z1: number) => number[];
  readonly middle: readonly [number, number];
  /** Pieces the steps laid, with the run that laid them (-1: a copy). */
  readonly laid: Array<{ readonly box: Box; readonly run: number }>;
  readonly hidden: HiddenAt | undefined;
}

function thingOf(parts: Placed[][], hidden: HiddenAt | undefined): Thing {
  const flat = parts.flatMap((ps, k) => ps.map((p, i) => ({ k, i, box: drawnBox(poseOf(p)) })));
  const near = planIndex(flat.map((f) => f.box));
  let [sx, sz] = [0, 0];
  for (const f of flat) {
    sx += (f.box.min[0] + f.box.max[0]) / 2;
    sz += (f.box.min[2] + f.box.max[2]) / 2;
  }
  const n = Math.max(1, flat.length);
  return { parts, flat, near, middle: [sx / n, sz / n], laid: [], hidden };
}

/** Do two boxes overlap by more than the touch and the reading's error on every axis? */
function clash(a: Box, b: Box): boolean {
  for (let k = 0; k < 3; k++)
    if (Math.min(a.max[k] ?? 0, b.max[k] ?? 0) - Math.max(a.min[k] ?? 0, b.min[k] ?? 0) <= MEET) return false;
  return true;
}

/**
 * Is the column (x, z) from y0 to y1 inside another piece of the thing, not one of `skip`: a piece solid across its
 * section (palette/pieceShape.ts solidAcross), whose side silhouette at that station holds the point across and the
 * column's heights? A box is not enough: a hollow piece's box holds the room inside it.
 */
function insideOther(
  t: Thing,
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
    const s = measuredShape(p.piece);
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

/** The stretches of y0..y1 that none of `held` covers (to the touch and the reading's error). */
function uncovered(
  y0: number,
  y1: number,
  held: ReadonlyArray<readonly [number, number]>,
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let at = y0;
  for (const [h0, h1] of [...held].sort((p, q) => p[0] - q[0])) {
    if (h0 > at + MEET) out.push([at, Math.min(h0, y1)]);
    at = Math.max(at, h1);
    if (at >= y1 - MEET) return out;
  }
  if (at < y1 - MEET) out.push([at, y1]);
  return out;
}

/** Points of a piece's drawn plan, `inset` in from its edges (a curve's own arc). */
function planSamples(p: Pose, inset: number): Array<readonly [number, number]> {
  const b = drawnBox(p);
  const out: Array<readonly [number, number]> = [];
  for (const x of steps(b.min[0] + inset, b.max[0] - inset))
    for (const z of steps(b.min[2] + inset, b.max[2] - inset))
      if (planHolds(p, x, z, -inset)) out.push([x, z]);
  return out;
}

/**
 * Step b for one slit: a copy of the upper piece lowered, else of the lower one raised (see the header), or null. The
 * copy is the piece itself moved: a tile stays on the game's grid (its steps are grid steps).
 */
function overlapFor(t: Thing, s: CoverSlit): { to: number; p: Placed } | null {
  const a = t.parts[s.lower[0]]?.[s.lower[1]];
  const b = t.parts[s.upper[0]]?.[s.upper[1]];
  if (!a || !b) return null;
  const gap = s.foot - s.top;
  for (const [src, dir, to] of [
    [b, -1, s.upper[0]],
    [a, 1, s.lower[0]],
  ] as const) {
    const ps = poseOf(src);
    // (a straight run's piece only: an arc moved across is another arc, off the course's; an area's face is not read)
    if (shapeOf(ps)?.outline !== "straight") continue;
    const tile = src.piece.measures.kind === "tile";
    const f = frameOf(ps);
    const overlap = Math.max(JOINT.overlapMin, JOINT.overlapShare * (f.n1 - f.n0));
    const dy = tile ? Math.ceil((gap - JOINT.touch) / TILE_STEP_UP) * TILE_STEP_UP : gap + overlap;
    const inset = tile ? TILE_STEP_ACROSS : COVER.inset;
    for (const sgn of [1, -1]) {
      const q: Placed = {
        ...src,
        x: src.x + sgn * f.n[0] * inset,
        y: src.y + dir * dy,
        z: src.z + sgn * f.n[1] * inset,
      };
      if (copyFits(t, s, a, b, q)) return { to, p: q };
    }
  }
  return null;
}

/**
 * May copy `q` stand behind slit `s` between `a` and `b`? It spans the slit and stays within the two courses' heights;
 * every point of its plan outside the two courses' own plan is hidden (the stage's closed body, or inside another piece
 * of the thing) over its whole height; no face of it lies in a plane with a face of a piece beside it; and it stands
 * into no piece the steps laid.
 */
function copyFits(t: Thing, s: CoverSlit, a: Placed, b: Placed, q: Placed): boolean {
  const qp = poseOf(q);
  const qb = drawnBox(qp);
  const [ab, bb] = [drawnBox(poseOf(a)), drawnBox(poseOf(b))];
  if (qb.min[1] > s.top + JOINT.touch || qb.max[1] < s.foot - JOINT.touch) return false;
  if (qb.min[1] < Math.min(ab.min[1], bb.min[1]) - MEET || qb.max[1] > Math.max(ab.max[1], bb.max[1]) + MEET)
    return false;
  // (copies of one course overlap one another as the course's own pieces do; a band is another thing)
  if (t.laid.some((l) => l.run !== -1 && clash(l.box, qb))) return false;
  const own = (k: number): boolean => k === s.lower[0] || k === s.upper[0];
  for (const [x, z] of planSamples(qp, MEET)) {
    // its column there: inside the course under it or the one over it, or in the slit between them (where it shows
    // through the slit, as meant); what is left must be hidden
    const inA = planHolds(poseOf(a), x, z, MEET);
    const inB = planHolds(poseOf(b), x, z, MEET);
    const held: Array<readonly [number, number]> = [
      ...(inA ? [[ab.min[1], ab.max[1]] as const] : []),
      ...(inB ? [[bb.min[1], bb.max[1]] as const] : []),
      ...(inA && inB ? [[s.top, s.foot] as const] : []),
    ];
    for (const [u0, u1] of uncovered(qb.min[1], qb.max[1], held)) {
      if (t.hidden?.(x, z, u0, u1)) continue;
      if (insideOther(t, x, z, u0, u1, own)) continue;
      return false;
    }
  }
  // faces in one plane: the copy's faces across its way against every piece beside it turned the same way
  const f = frameOf(qp);
  for (const n of t.near(qb.min[0], qb.min[2], qb.max[0], qb.max[2])) {
    const o = t.flat[n];
    const op = o ? t.parts[o.k]?.[o.i] : undefined;
    if (!o || !op || op === q) continue;
    const oPose = poseOf(op);
    if ((((oPose.yaw - qp.yaw) % 90) + 90) % 90 !== 0) continue;
    const [on0, on1] = along(oPose, f.n);
    const [ou0, ou1] = along(oPose, f.u);
    const overlapU = Math.min(ou1, f.u1) - Math.max(ou0, f.u0);
    const overlapY = Math.min(o.box.max[1], qb.max[1]) - Math.max(o.box.min[1], qb.min[1]);
    if (overlapU <= MEET || overlapY <= MEET) continue;
    // (faces turned the same way in one plane flicker; two faces against each other hide each other)
    if (Math.abs(f.n0 - on0) <= COVER.flicker || Math.abs(f.n1 - on1) <= COVER.flicker) return false;
  }
  return true;
}

/** A run of slits a band follows: one line (or one arc), between the same two parts, at the same heights. */
interface Run {
  readonly slits: CoverSlit[];
  readonly arc?: { readonly cx: number; readonly cz: number; readonly r: number };
}

/**
 * The slits grouped into runs, in order: the same two parts, heights within the touch, and the upper pieces on one
 * line (parallel, their middles within `RUN_LINE` of it across) or on one arc (its corner and radius within it).
 */
function runsOf(t: Thing, slits: readonly CoverSlit[]): Run[] {
  const runs: Array<{ run: Run; s0: CoverSlit; line?: { u: readonly [number, number]; off: number } }> = [];
  for (const s of slits) {
    const b = t.parts[s.upper[0]]?.[s.upper[1]];
    if (!b) continue;
    const bp = poseOf(b);
    const arc = arcOf(bp);
    const f = frameOf(bp);
    const off = (f.n0 + f.n1) / 2;
    const found = runs.find(({ run, s0, line }) => {
      if (
        s0.lower[0] !== s.lower[0] ||
        s0.upper[0] !== s.upper[0] ||
        Math.abs(s0.top - s.top) > JOINT.touch ||
        Math.abs(s0.foot - s.foot) > JOINT.touch
      )
        return false;
      if (arc || run.arc)
        return (
          !!arc &&
          !!run.arc &&
          Math.hypot(arc.cx - run.arc.cx, arc.cz - run.arc.cz) <= RUN_LINE &&
          Math.abs(arc.r - run.arc.r) <= RUN_LINE
        );
      if (!line) return false;
      const dot = f.u[0] * line.u[0] + f.u[1] * line.u[1];
      const across = (f.n0 + f.n1) / 2;
      // (the line's offset read on this piece's own way across, turned to match)
      return (
        Math.abs(dot) >= Math.cos(Math.PI / 180) && Math.abs(across - Math.sign(dot) * line.off) <= RUN_LINE
      );
    });
    if (found) {
      found.run.slits.push(s);
      continue;
    }
    runs.push(
      arc
        ? { run: { slits: [s], arc: { cx: arc.cx, cz: arc.cz, r: arc.r } }, s0: s }
        : { run: { slits: [s] }, s0: s, line: { u: f.u, off } },
    );
  }
  return runs.map((r) => r.run);
}

/** Two pieces' middles this near across their way (or two arcs' corners and radii) are on one line (tiles). */
const RUN_LINE = 0.05;

/** One band piece as laid: where, and how proud of the faces it stands (for its shape test). */
interface BandPiece {
  readonly p: Placed;
  readonly proud: number;
}

/**
 * Step c for one run (see the header): the band's pieces, or null when no piece of the pool fits it all along. Its
 * pieces are tested one by one (`bandFits`) and laid only all together.
 */
function bandFor(t: Thing, run: Run, pool: readonly ArrangePiece[], id: number): BandPiece[] | null {
  const first = run.slits[0];
  if (!first) return null;
  const pairs = run.slits.flatMap((s) => {
    const a = t.parts[s.lower[0]]?.[s.lower[1]];
    const b = t.parts[s.upper[0]]?.[s.upper[1]];
    return a && b ? [{ s, a, b }] : [];
  });
  // a band follows a face it can read: both courses' outlines a straight run or a curve (an area's or an odd shape's
  // face is not measured)
  if (pairs.some(({ a, b }) => !faced(a) || !faced(b))) return null;
  // matched to both courses' colour family, and to their material family where their words tell one
  const hues = new Set(pairs.flatMap(({ a, b }) => [hueOf(a.piece), hueOf(b.piece)]));
  const materials = new Set(
    pairs.flatMap(({ a, b }) => [materialOf(a.piece), materialOf(b.piece)]).filter((m) => m !== undefined),
  );
  if (hues.size !== 1 || hues.has(undefined)) return null;
  const hue = [...hues][0];
  const top = first.top;
  const gap = first.foot - first.top;
  const candidates = bandPieces(pool)
    .filter((p) => hueOf(p) === hue)
    .filter((p) => {
      const m = materialOf(p);
      return m === undefined || materials.size === 0 || materials.has(m);
    })
    .map((p) => ({ p, rows: rowsFor(p, gap) }))
    .filter((c): c is { p: ArrangePiece; rows: number } => c.rows !== null)
    // (the band nearest the slit's own height first: the least of it over the courses, a strip rather than a log;
    // then the fewer rows, then the longer piece)
    .sort(
      (x, y) =>
        bandTall(x.p, x.rows) - bandTall(y.p, y.rows) || x.rows - y.rows || lengthOf(y.p) - lengthOf(x.p),
    );
  for (const { p, rows } of candidates) {
    const laid = run.arc ? arcBand(run, pairs, p, rows, top, gap) : lineBand(t, pairs, p, rows, top, gap);
    if (laid && laid.every((q) => bandFits(t, run, q, id))) return laid;
  }
  return null;
}

/** Does a piece have a face the steps can read: a straight run or a curve? */
const faced = (p: Placed): boolean => {
  const o = measuredShape(p.piece)?.outline;
  return o === "straight" || o === "curve";
};

const visibleOf = (p: ArrangePiece): readonly number[] =>
  measuredShape(p)?.visible ?? [
    -p.variant.geom.size.x / 2,
    0,
    -p.variant.geom.size.z / 2,
    p.variant.geom.size.x / 2,
    p.variant.geom.size.y,
    p.variant.geom.size.z / 2,
  ];

const lengthOf = (p: ArrangePiece): number => {
  const v = visibleOf(p);
  return Math.max((v[3] ?? 0) - (v[0] ?? 0), (v[5] ?? 0) - (v[2] ?? 0));
};

/** How tall `rows` rows of `p` stand (drawn, stepped `COVER.rowStep` of their height). */
function bandTall(p: ArrangePiece, rows: number): number {
  const v = visibleOf(p);
  const h = (v[4] ?? 0) - (v[1] ?? 0);
  return h + (rows - 1) * h * COVER.rowStep;
}

/** How many rows of `p` cover a slit `gap` tall, reaching at most `COVER.cover` over either course; null: none do. */
function rowsFor(p: ArrangePiece, gap: number): number | null {
  for (let r = 1; r <= COVER.rows; r++) {
    const tall = bandTall(p, r);
    if (tall < gap - JOINT.touch) continue;
    return (tall - gap) / 2 <= COVER.cover + JOINT.touch ? r : null;
  }
  return null;
}

/** The band piece turned so its long way runs along `u`, and its drawn extents about its centre then. */
function turnedAlong(
  p: ArrangePiece,
  u: readonly [number, number],
  flip: boolean,
): { yaw: number; g0: number; g1: number; m0: number; m1: number } | null {
  const v = visibleOf(p);
  const longX = (v[3] ?? 0) - (v[0] ?? 0) >= (v[5] ?? 0) - (v[2] ?? 0);
  const deg = (r: number): number => (r * 180) / Math.PI;
  const raw = longX ? deg(Math.atan2(-u[1], u[0])) : deg(Math.atan2(u[0], u[1]));
  const yaw = snapYaw(raw + (flip ? 180 : 0));
  const pose: Pose = { asset: p.variant.wanted, geom: p.variant.geom, x: 0, y: 0, z: 0, yaw };
  const w = longX ? rotateXZ(1, 0, yaw) : rotateXZ(0, 1, yaw);
  // (a turn the 15° steps cannot give it: not along the run)
  if (Math.abs(w.x * u[0] + w.z * u[1]) < Math.cos((7.6 * Math.PI) / 180)) return null;
  const n: [number, number] = [-u[1], u[0]];
  const [g0, g1] = along(pose, u);
  const [m0, m1] = along(pose, n);
  return { yaw, g0, g1, m0, m1 };
}

/** The rows' bottoms (the band's pieces' y) over a slit from `top`, `gap` tall. */
function rowYs(p: ArrangePiece, rows: number, top: number, gap: number): number[] {
  const v = visibleOf(p);
  const h = (v[4] ?? 0) - (v[1] ?? 0);
  const step = h * COVER.rowStep;
  const tall = h + (rows - 1) * step;
  const foot = top - (tall - gap) / 2;
  return Array.from({ length: rows }, (_, k) => foot + k * step - (v[1] ?? 0));
}

/** A straight run's band: along the upper pieces' line, over each stretch where the slits lie, proud of both faces. */
function lineBand(
  t: Thing,
  pairs: ReadonlyArray<{ s: CoverSlit; a: Placed; b: Placed }>,
  piece: ArrangePiece,
  rows: number,
  top: number,
  gap: number,
): BandPiece[] | null {
  const head = pairs[0];
  if (!head) return null;
  const f = frameOf(poseOf(head.b));
  const { u, n } = f;
  // the stretches the slits cover along the line (each where its two pieces meet), joined where they touch
  const spans = pairs
    .map(({ a, b }) => {
      const [a0, a1] = along(poseOf(a), u);
      const [b0, b1] = along(poseOf(b), u);
      return [Math.max(a0, b0), Math.min(a1, b1)] as [number, number];
    })
    .filter(([x, y]) => y > x + JOINT.touch)
    .sort((x, y) => x[0] - y[0]);
  const merged: Array<[number, number]> = [];
  for (const sp of spans) {
    const last = merged[merged.length - 1];
    if (last && sp[0] <= last[1] + JOINT.touch) last[1] = Math.max(last[1], sp[1]);
    else merged.push([...sp]);
  }
  // the outward side: away from the thing's middle (either, for a line through it)
  const side = (f.n0 + f.n1) / 2 - (t.middle[0] * n[0] + t.middle[1] * n[1]);
  const sides = Math.abs(side) < 0.05 ? [1, -1] : side > 0 ? [1, -1] : [-1, 1];
  for (const sgn of sides) {
    // both courses' faces on that side, all along: a band 0.02 to 0.05 proud of both
    const faces = pairs.flatMap(({ a, b }) =>
      [a, b].map((q) => {
        const [x0, x1] = along(poseOf(q), n);
        return sgn > 0 ? x1 : -x0;
      }),
    );
    const out = maxOf(faces);
    const spread = out - minOf(faces);
    if (spread > COVER.proudMax - COVER.proud + 1e-9) continue;
    for (const flip of [false, true]) {
      const turned = turnedAlong(piece, u, flip);
      if (!turned) continue;
      const len = turned.g1 - turned.g0;
      const eOut = sgn > 0 ? turned.m1 : -turned.m0;
      const laid: BandPiece[] = [];
      let ok = true;
      for (const [s0, s1] of merged) {
        const l = s1 - s0;
        const count = Math.max(1, Math.ceil((l - JOINT.touch) / len));
        const pitch = count > 1 ? (l - len) / (count - 1) : 0;
        const start = count > 1 ? s0 : s0 + (l - len) / 2;
        // neighbours overlapping more than a touch stand proud in turn (their faces out of one plane)
        const lapped = count > 1 && len - pitch > JOINT.touch;
        if (lapped && spread > COVER.proudMax - COVER.proudStep + 1e-9) {
          ok = false;
          break;
        }
        rowYs(piece, rows, top, gap).forEach((y, r) => {
          for (let k = 0; k < count; k++) {
            const proud = lapped && (k + r) % 2 === 1 ? COVER.proudStep : COVER.proud;
            const cu = start + k * pitch - turned.g0;
            const cn = sgn * (out + proud - eOut);
            laid.push({
              p: { piece, x: u[0] * cu + n[0] * cn, y, z: u[1] * cu + n[1] * cn, yaw: turned.yaw },
              proud: proud + spread,
            });
          }
        });
      }
      if (ok && laid.length > 0) return laid;
    }
  }
  return null;
}

/** A curved run's band: facets round the upper pieces' arc at 30° or 15° steps, proud of both faces. */
function arcBand(
  run: Run,
  pairs: ReadonlyArray<{ s: CoverSlit; a: Placed; b: Placed }>,
  piece: ArrangePiece,
  rows: number,
  top: number,
  gap: number,
): BandPiece[] | null {
  const arc = run.arc;
  if (!arc) return null;
  // each slit's span of the arc (its upper piece's own quarter), as angles about the arc's corner
  const spans: Array<[number, number]> = [];
  const faces = { outer: [] as number[], inner: [] as number[] };
  for (const { a, b } of pairs) {
    const span = arcSpan(poseOf(b));
    const aa = arcOf(poseOf(a));
    const ba = arcOf(poseOf(b));
    // (the course under it on the same arc: its faces are the ones the band also covers)
    if (!span || !ba || !aa || Math.hypot(aa.cx - arc.cx, aa.cz - arc.cz) > JOINT.touch * 2) return null;
    spans.push(span);
    faces.outer.push(aa.r + aa.half, ba.r + ba.half);
    faces.inner.push(aa.r - aa.half, ba.r - ba.half);
  }
  for (const outward of [true, false]) {
    const list = outward ? faces.outer : faces.inner;
    const face = outward ? maxOf(list) : minOf(list);
    const spread = maxOf(list) - minOf(list);
    if (spread > COVER.proudMax - COVER.proud + 1e-9) continue;
    for (const step of COVER.facets)
      for (const mid of [true, false]) {
        // (facet centres on whole 15° turns: mid-span centres only where half a step is one)
        if (mid && (step / 2) % 15 !== 0) continue;
        const angles = new Set<number>();
        for (const [lo, hi] of spans) {
          const count = Math.round((hi - lo) / step);
          if (count < 1 || Math.abs(count * step - (hi - lo)) > 1) {
            angles.clear();
            break;
          }
          for (let k = 0; k < (mid ? count : count + 1); k++)
            angles.add(((Math.round(lo + (mid ? step / 2 : 0) + k * step) % 360) + 360) % 360);
        }
        if (angles.size === 0) continue;
        const laid: BandPiece[] = [];
        // (each facet's ends on the band's radius, its middle within it: a chord, as facets round a curve stand)
        const rad = face + (outward ? COVER.proud : -COVER.proud);
        const chord = 2 * Math.abs(rad) * Math.sin((step * Math.PI) / 360);
        const half = lengthOf(piece) / 2;
        if (2 * half < chord - JOINT.touch || half >= rad) continue;
        const m = Math.sqrt(rad * rad - half * half);
        let ok = true;
        for (const deg of [...angles].sort((x, y) => x - y)) {
          const phi = (deg * Math.PI) / 180;
          const radial: [number, number] = [Math.cos(phi), Math.sin(phi)];
          const tangent: [number, number] = [-radial[1], radial[0]];
          const turned = turnedAlong(piece, tangent, false) ?? turnedAlong(piece, tangent, true);
          if (!turned) {
            ok = false;
            break;
          }
          // (the band's face toward the course's face at the radius asked: its outer face outward, its inner inward)
          const [r0, r1] = along(
            { asset: piece.variant.wanted, geom: piece.variant.geom, x: 0, y: 0, z: 0, yaw: turned.yaw },
            radial,
          );
          const cn = outward ? m - r1 : m - r0;
          const cu = -(turned.g0 + turned.g1) / 2;
          for (const y of rowYs(piece, rows, top, gap))
            laid.push({
              p: {
                piece,
                x: arc.cx + radial[0] * cn + tangent[0] * cu,
                y,
                z: arc.cz + radial[1] * cn + tangent[1] * cu,
                yaw: turned.yaw,
              },
              proud: COVER.proud + spread,
            });
        }
        if (ok && laid.length > 0) return laid;
      }
  }
  return null;
}

/** The span of an arc piece's own arc (degrees, low to high, about its corner): the ways to its two end faces. */
function arcSpan(p: Pose): [number, number] | undefined {
  const arc = arcOf(p);
  if (!arc) return undefined;
  const ang = ([x, z]: readonly [number, number]): number => (Math.atan2(z, x) * 180) / Math.PI;
  // (whole 15° turns: a quarter turn's arc runs between quarter turns)
  let a0 = Math.round(ang(arc.ends[0]) / 15) * 15;
  let a1 = Math.round(ang(arc.ends[1]) / 15) * 15;
  if (a1 < a0) [a0, a1] = [a1, a0];
  // (the short way round)
  if (a1 - a0 > 180) [a0, a1] = [a1, a0 + 360];
  return [a0, a1];
}

/**
 * May a band piece stand where it is laid? Its plan, its proud depth in from its edges, lies over the courses (a piece of
 * either part there at the band's heights) or is hidden; it stands into no piece but the two parts' and its own band's.
 */
function bandFits(t: Thing, run: Run, q: BandPiece, id: number): boolean {
  const first = run.slits[0];
  if (!first) return false;
  const lo = first.lower[0];
  const up = first.upper[0];
  const qp = poseOf(q.p);
  const qb = drawnBox(qp);
  if (t.laid.some((l) => l.run !== id && clash(l.box, qb))) return false;
  for (const n of t.near(qb.min[0], qb.min[2], qb.max[0], qb.max[2])) {
    const f = t.flat[n];
    // (another piece may hold it only where it is buried in it all its height: a floor slab at the joint)
    if (
      f &&
      f.k !== lo &&
      f.k !== up &&
      clash(f.box, qb) &&
      (f.box.min[1] > qb.min[1] + MEET || f.box.max[1] < qb.max[1] - MEET)
    )
      return false;
  }
  const courses = [lo, up].flatMap((k) =>
    (t.parts[k] ?? []).map(poseOf).filter((p) => {
      const b = drawnBox(p);
      return b.max[1] >= qb.min[1] - MEET && b.min[1] <= qb.max[1] + MEET && clashXZ(b, qb);
    }),
  );
  for (const [x, z] of planSamples(qp, q.proud + MEET)) {
    if (courses.some((p) => planHolds(p, x, z, MEET))) continue;
    if (t.hidden?.(x, z, qb.min[1], qb.max[1])) continue;
    if (insideOther(t, x, z, qb.min[1], qb.max[1], (k) => k === lo || k === up)) continue;
    return false;
  }
  return true;
}

const clashXZ = (a: Box, b: Box): boolean =>
  Math.min(a.max[0], b.max[0]) >= Math.max(a.min[0], b.min[0]) - MEET &&
  Math.min(a.max[2], b.max[2]) >= Math.max(a.min[2], b.min[2]) - MEET;

/**
 * Steps b and c over the slits given (see the header), in order: each slit's overlap, then a band along each run of
 * those left. What they lay joins the parts (a copy its own course's part, a band the lower course's), with that part's
 * group. The slits closed, the copies laid and the bands.
 */
export function coverSlits(parts: Placed[][], slits: readonly CoverSlit[], ctx: CoverCtx): CoverResult {
  const t = thingOf(parts, ctx.hidden);
  const closed = new Set<CoverSlit>();
  const lay = (to: number, p: Placed, run: number): void => {
    const group = parts[to]?.[0]?.group;
    parts[to]?.push(group ? { ...p, group } : p);
    t.laid.push({ box: drawnBox(poseOf(p)), run });
  };
  const overlaps: CoverSlit[] = [];
  for (const s of slits) {
    const c = overlapFor(t, s);
    if (!c) continue;
    lay(c.to, c.p, -1);
    closed.add(s);
    overlaps.push(s);
  }
  const bands: Array<{ lower: number; upper: number; pieces: number }> = [];
  const pool = ctx.pool ?? [];
  if (pool.length > 0)
    runsOf(
      t,
      slits.filter((s) => !closed.has(s)),
    ).forEach((run, id) => {
      const band = bandFor(t, run, pool, id);
      const first = run.slits[0];
      if (!band || !first) return;
      for (const q of band) lay(first.lower[0], q.p, id);
      for (const s of run.slits) closed.add(s);
      bands.push({ lower: first.lower[0], upper: first.upper[0], pieces: band.length });
    });
  return { closed, overlaps, bands };
}
