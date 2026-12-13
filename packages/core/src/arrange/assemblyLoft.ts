/**
 * `loft` (arrange/assembly.ts, switch `shapeHelpers`): a closed outline built up in courses (the design's §1.3, §1.6,
 * §1.7; laid by arrange/assemblyShell.ts). The outline is a rectangle `we` by `ns` centred at `at`, or the polygon
 * `points` (about `at`), either with its corners rounded by `outline.corner`.
 *
 *   courses  one per entry of `courses`, bottom first: the outline moved in by that inset (each side moved square to
 *            itself, its corners mitred; an inset that turns a side round or leaves none is refused), its rounded
 *            corners' radius less the inset (an outside corner's, never under 0) or more (an inside corner's), a radius
 *            no larger than the sides beside it hold; each course a drawn height less the course overlap over the one
 *            under it (props), or its collider height on the quarter grid (tiles, so courses touch), its insets on the
 *            half-tile grid (said where they moved);
 *   faces    the side piece along each side, its outer drawn side on the course's outline and its front looking out;
 *            a rounded corner's arc as the fewest facets one corner piece (else the side piece) spans with the overlap
 *            past both ends, or sharp where that piece is so much longer than a facet that it would stand out past the
 *            side beside it by more than its own depth; sides and facets overlap past every corner (assemblyShell.ts
 *            layOutline); a course over
 *            one of the same outline stands PROUD off its plane while TILE_GRID_ASSUMED.sameOverlapFlickers says so;
 *   tiles    a tile only on sides running east-west or north-south (another refuses the part, naming it, as every
 *            operator does); a tile corner piece, a kit's curved tile, is laid one per square outside corner at the
 *            quarter turn that puts its curve outward (its measured inside toward the outline's middle), the corner
 *            then as round as the tile, said; at another corner it would turn off a quarter turn: refused;
 *   band     the band piece round each course joint, corners included, its inner side sunk into the outer of the two
 *            courses' faces by its joint overlap, centred on the joint;
 *   top      the top piece laid in rows over the last course's outline (every place whose middle is inside it, or
 *            that reaches over its open inside), props overlapping by their joint overlap on four planes PROUD apart
 *            while TILE_GRID_ASSUMED.sameOverlapFlickers says so (tiles touching at their module), sunk into the course
 *            by its course overlap, raised PROUD where its top would share a plane with the course's while
 *            TILE_GRID_ASSUMED.sharedPlaneFlickers says so.
 */
import type { AssemblyLoft } from "../contracts/plan";
import { PLAN_LIMITS } from "../contracts/plan";
import { maxOf, minOf, pushAll } from "../util/lists";
import { TILE_STEP_ACROSS, TILE_STEP_UP } from "../util/tileGrid";
import { rotateXZ } from "../util/turn";
import { drawnSpan, jointOverlap, num } from "./assemblyFrame";
import { inGroup, type ShellContext } from "./assemblyRevolve";
import {
  cornerTurns,
  courseOverlap,
  courseStep,
  FLICKER_BAND,
  layOutline,
  measured,
  outwardOf,
  PROUD,
  sharesPlane,
  signedArea,
  type FaceSide,
  type Measured,
  type Stretch,
} from "./assemblyShell";
import { faceRoughness, measuredShape } from "../palette/pieceShape";
import { planeOffset } from "./fused";
import type { ArrangePiece, Placed, XZ } from "./piece";

/** The pieces a loft names. */
export interface LoftPieces {
  readonly piece: ArrangePiece;
  readonly corner?: ArrangePiece;
  readonly top?: ArrangePiece;
  readonly band?: ArrangePiece;
}

const OUT: FaceSide = { line: "outer", front: "out" };

/** Most facets a rounded corner takes. */
const MAX_FACETS = 24;

/** The outline as written, about `at`, its repeated and straight-through points left out; anticlockwise. */
function outlineOf(part: AssemblyLoft): XZ[] {
  const [ax, az] = part.at ?? [0, 0];
  const o = part.outline;
  const raw: XZ[] =
    "points" in o
      ? o.points.map(([x, z]) => [ax + x, az + z] as const)
      : [
          [ax - o.we / 2, az - o.ns / 2],
          [ax + o.we / 2, az - o.ns / 2],
          [ax + o.we / 2, az + o.ns / 2],
          [ax - o.we / 2, az + o.ns / 2],
        ];
  const pts: XZ[] = [];
  for (const p of raw) {
    const last = pts[pts.length - 1];
    if (last === undefined || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-9) pts.push(p);
  }
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (first && last && pts.length > 1 && Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-9)
    pts.pop();
  const turns = cornerTurns(pts);
  const kept = pts.filter((_, i) => Math.abs(turns[i] ?? 0) > 1e-9);
  return signedArea(kept) < 0 ? kept.reverse() : kept;
}

/** Do two stretches cross (not at a shared end)? */
function crosses(a: XZ, b: XZ, c: XZ, d: XZ): boolean {
  const o = (p: XZ, q: XZ, r: XZ): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(a, b, c);
  const d2 = o(a, b, d);
  const d3 = o(c, d, a);
  const d4 = o(c, d, b);
  return d1 * d2 < -1e-12 && d3 * d4 < -1e-12;
}

/** Does a closed outline cross itself? */
function selfCrossing(pts: readonly XZ[]): boolean {
  const n = pts.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (crosses(pts[i] as XZ, pts[(i + 1) % n] as XZ, pts[j] as XZ, pts[(j + 1) % n] as XZ)) return true;
    }
  return false;
}

/** The outline moved in by `inset`, each side square to itself, its corners mitred; null when a side turns round or vanishes. */
function insetOf(pts: readonly XZ[], inset: number): XZ[] | null {
  if (inset === 0) return [...pts];
  const n = pts.length;
  const out: XZ[] = pts.map((v, i) => {
    const na = outwardOf(pts[(i + n - 1) % n] as XZ, v);
    const nb = outwardOf(v, pts[(i + 1) % n] as XZ);
    const k = inset / (1 + na[0] * nb[0] + na[1] * nb[1]);
    return [v[0] - k * (na[0] + nb[0]), v[1] - k * (na[1] + nb[1])] as const;
  });
  for (let i = 0; i < n; i++) {
    const a = pts[i] as XZ;
    const b = pts[(i + 1) % n] as XZ;
    const p = out[i] as XZ;
    const q = out[(i + 1) % n] as XZ;
    const keeps = (b[0] - a[0]) * (q[0] - p[0]) + (b[1] - a[1]) * (q[1] - p[1]);
    if (keeps <= 1e-9 || Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-6) return null;
  }
  return selfCrossing(out) ? null : out;
}

/** One corner of a course: the points its arc's facets run between (one point for a sharp corner), or a corner tile. */
type Corner = { kind: "points"; points: XZ[] } | { kind: "tile"; from: XZ; to: XZ; at: XZ; turn: number };

/** The unit vector of a math angle (radians, x east, z north, anticlockwise). */
const u = (a: number): XZ => [Math.cos(a), Math.sin(a)];

/**
 * The corners of one course's outline: each rounded by its radius into the fewest facets the corner piece spans (see
 * the header), a corner tile's square, or sharp.
 */
function cornersOf(
  pts: readonly XZ[],
  radii: readonly number[],
  mc: Measured,
  tileCorner: { size: number; turnFor: (inward: XZ) => number | null } | null,
): Corner[] | { refused: true } {
  const n = pts.length;
  const turns = cornerTurns(pts);
  const out: Corner[] = [];
  for (let i = 0; i < n; i++) {
    const v = pts[i] as XZ;
    const turn = turns[i] ?? 0;
    const n1 = outwardOf(pts[(i + n - 1) % n] as XZ, v);
    const n2 = outwardOf(v, pts[(i + 1) % n] as XZ);
    const d1: XZ = [-n1[1], n1[0]];
    const d2: XZ = [-n2[1], n2[0]];
    if (tileCorner !== null && turn > 1e-9) {
      // a kit's curved tile, one per outside corner, at the quarter turn that turns its inside toward the middle
      const inward: XZ = [-(n1[0] + n2[0]), -(n1[1] + n2[1])];
      const q = Math.abs(turn - Math.PI / 2) < 1e-6 ? tileCorner.turnFor(inward) : null;
      if (q === null) return { refused: true };
      const s = tileCorner.size;
      out.push({
        kind: "tile",
        from: [v[0] - d1[0] * s, v[1] - d1[1] * s],
        to: [v[0] + d2[0] * s, v[1] + d2[1] * s],
        at: [v[0] - (n1[0] + n2[0]) * (s / 2), v[1] - (n1[1] + n2[1]) * (s / 2)],
        turn: q,
      });
      continue;
    }
    // (with a corner tile an inside corner stays sharp: the tile's curve rounds an outside corner only)
    const rho = tileCorner !== null ? 0 : (radii[i] ?? 0);
    if (rho <= 1e-9) {
      out.push({ kind: "points", points: [v] });
      continue;
    }
    const sigma = turn > 0 ? 1 : -1;
    const t1: XZ = [
      v[0] - d1[0] * rho * Math.tan(Math.abs(turn) / 2),
      v[1] - d1[1] * rho * Math.tan(Math.abs(turn) / 2),
    ];
    const o: XZ = [t1[0] - sigma * rho * n1[0], t1[1] - sigma * rho * n1[1]];
    const a1 = Math.atan2(n1[1], n1[0]);
    // the fewest facets one corner piece spans with the overlap past both ends
    let f = 1;
    for (; f < MAX_FACETS; f++) {
      const each = Math.abs(turn) / f;
      const edge = 2 * rho * Math.tan(each / 2);
      if (edge + 2 * (mc.overlap + mc.endShort) <= mc.length + 1e-9) break;
    }
    const step = turn / f;
    // (a piece longer than its facet stands out past the side beside it; more than its own depth, the corner is sharp)
    const spare = (mc.length - 2 * rho * Math.tan(Math.abs(step) / 2) - 2 * (mc.overlap + mc.endShort)) / 2;
    if (spare * Math.sin(Math.abs(step) / 2) > mc.depth) {
      out.push({ kind: "points", points: [v] });
      continue;
    }
    const normals = [a1, ...Array.from({ length: f }, (_, k) => a1 + (k + 0.5) * step), a1 + turn];
    const points: XZ[] = [];
    for (let k = 0; k + 1 < normals.length; k++) {
      const p = normals[k] as number;
      const q = normals[k + 1] as number;
      const w = u((p + q) / 2);
      const r = (sigma * rho) / Math.cos((q - p) / 2);
      points.push([o[0] + w[0] * r, o[1] + w[1] * r]);
    }
    out.push({ kind: "points", points });
  }
  return out;
}

/** Each corner's radius at an inset, no larger than the sides beside it hold (see the header). */
function radiiAt(pts: readonly XZ[], corner: number, inset: number): number[] {
  const n = pts.length;
  const turns = cornerTurns(pts);
  const radii = turns.map((t) => (t > 0 ? Math.max(0, corner - inset) : corner + inset));
  const tangent = (i: number): number => (radii[i] ?? 0) * Math.tan(Math.abs(turns[i] ?? 0) / 2);
  const scale = radii.map(() => 1);
  for (let i = 0; i < n; i++) {
    const a = pts[i] as XZ;
    const b = pts[(i + 1) % n] as XZ;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const need = tangent(i) + tangent((i + 1) % n);
    if (need > len) {
      const k = len / need;
      scale[i] = Math.min(scale[i] ?? 1, k);
      scale[(i + 1) % n] = Math.min(scale[(i + 1) % n] ?? 1, k);
    }
  }
  return radii.map((r, i) => r * (scale[i] ?? 1));
}

/** The stretches of one course's outline: each side, then its far corner's facets. */
function stretchesOf(corners: readonly Corner[], m: Measured, mc: Measured): Stretch[] {
  const out: Stretch[] = [];
  const n = corners.length;
  const last = (c: Corner): XZ => (c.kind === "tile" ? c.to : (c.points[c.points.length - 1] as XZ));
  const first = (c: Corner): XZ => (c.kind === "tile" ? c.from : (c.points[0] as XZ));
  for (let i = 0; i < n; i++) {
    const c = corners[i] as Corner;
    const next = corners[(i + 1) % n] as Corner;
    const a = last(c);
    const b = first(next);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-6)
      out.push({
        a,
        b,
        m,
        // (a side meets a corner tile: tiles touch it, props overlap into it)
        ...(c.kind === "tile" ? { before: m.overlap + m.endShort } : {}),
        ...(next.kind === "tile" ? { after: m.overlap + m.endShort } : {}),
      });
    if (next.kind === "points")
      for (let k = 0; k + 1 < next.points.length; k++)
        out.push({ a: next.points[k] as XZ, b: next.points[k + 1] as XZ, m: mc });
  }
  return out;
}

/** The quarter turn that turns a piece's measured inside corner toward `inward`; null when no quarter turn does. */
function turnToward(piece: ArrangePiece, inward: XZ): number | null {
  const shape = measuredShape(piece.variant.wanted, piece.variant.geom);
  // (a curve or corner piece's inside as measured; one never measured is taken to turn about its south-west corner)
  const inside = shape?.inside ?? "SW";
  const own: XZ = [inside.endsWith("W") ? -1 : 1, inside.startsWith("S") ? -1 : 1];
  for (const q of [0, 90, 180, 270]) {
    const r = rotateXZ(own[0], own[1], q);
    if (
      Math.abs(Math.sign(r.x) - Math.sign(inward[0])) < 1e-9 &&
      Math.abs(Math.sign(r.z) - Math.sign(inward[1])) < 1e-9
    )
      return q;
  }
  return null;
}

/** The pieces of a `loft` part; null when it is refused (c.refuse says why). */
export function loftPieces(part: AssemblyLoft, p: LoftPieces, c: ShellContext): Placed[] | null {
  const outline = outlineOf(part);
  if (outline.length < 3 || Math.abs(signedArea(outline)) < 1e-9) {
    c.refuse("its outline has no area", "give at least three points round an area");
    return null;
  }
  if (selfCrossing(outline)) {
    c.refuse("its outline crosses itself", "list the points in order round the outline");
    return null;
  }
  const m = measured(p.piece, c.snaps);
  const mc = p.corner !== undefined ? measured(p.corner, c.snaps) : m;
  const cornerTile = p.corner !== undefined && mc.tile;
  const radius = part.outline.corner ?? 0;
  // course heights: tiles touch on their collider height on the quarter grid; props overlap (the lower piece's step)
  const rise = m.tile
    ? Math.max(TILE_STEP_UP, Math.floor(m.height / TILE_STEP_UP + 1e-9) * TILE_STEP_UP)
    : Math.min(courseStep(m), cornerTile ? Infinity : courseStep(mc));
  const insets = part.courses.map((i, k) => {
    if (!m.tile) return i;
    const on = Math.round(i / TILE_STEP_ACROSS) * TILE_STEP_ACROSS + 0;
    if (Math.abs(on - i) > 1e-9)
      c.log.notes.push(`${c.label}: course ${k + 1} inset ${num(i)} → ${num(on)}, on the tile grid`);
    return on;
  });
  const base = part.base ?? 0;
  const cornerPiece = p.corner;
  let tileCorner: { size: number; turnFor: (inward: XZ) => number | null } | null = null;
  if (cornerTile && cornerPiece !== undefined) {
    const g = cornerPiece.variant.geom.size;
    const size = Math.max(g.x, g.z);
    if (Math.abs(size - radius) > 1e-9)
      c.log.notes.push(
        `${c.label}: corner ${num(radius)} → ${num(size)}, the size of ${c.keyOf(cornerPiece.variant.uuid)}`,
      );
    tileCorner = { size, turnFor: (inward: XZ) => turnToward(cornerPiece, inward) };
  }
  const courses: Array<{ outline: XZ[]; corners: Corner[]; inset: number }> = [];
  for (const [k, inset] of insets.entries()) {
    const at = insetOf(outline, inset);
    if (at === null) {
      c.refuse(
        `course ${k + 1}'s inset ${num(inset)} leaves no outline`,
        "use smaller insets, or a larger outline",
      );
      return null;
    }
    const corners = cornersOf(at, radiiAt(at, radius, inset), mc, tileCorner);
    if ("refused" in corners) {
      const key = c.keyOf((p.corner as ArrangePiece).variant.uuid);
      c.refuse(
        `${key} is a tile and turns only in quarter turns.`,
        `Use a prop of the same shape (find_pieces like:${(p.corner as ArrangePiece).variant.uuid.slice(0, 8)} kind:prop) or the kit's own curved piece.`,
      );
      return null;
    }
    courses.push({ outline: at, corners, inset });
  }
  // refused before a piece is made when the courses would take more than an assembly may hold
  const perimeter = (pts: readonly XZ[]): number =>
    pts.reduce((s, a, i) => {
      const b = pts[(i + 1) % pts.length] as XZ;
      return s + Math.hypot(b[0] - a[0], b[1] - a[1]);
    }, 0);
  const estimate = courses.reduce(
    (s, g) =>
      s +
      Math.ceil(perimeter(g.outline) / Math.max(0.05, Math.min(m.length, mc.length) - m.overlap)) +
      g.corners.length,
    0,
  );
  if (estimate > PLAN_LIMITS.piecesPerAssembly) {
    c.refuse(
      `it makes ${estimate} pieces, over ${PLAN_LIMITS.piecesPerAssembly} pieces`,
      "use a larger piece, or a smaller shape",
    );
    return null;
  }
  const out: Placed[] = [];
  let row = 0;
  courses.forEach((g, k) => {
    const y = base + k * rise;
    const prev = courses[k - 1];
    row =
      prev !== undefined && c.overlapFlickers && !m.tile && sharesPlane(prev.inset, g.inset) ? 1 - row : 0;
    pushAll(out, layOutline(stretchesOf(g.corners, m, mc), y, OUT, c.snaps, row, c.overlapFlickers));
    for (const corner of g.corners)
      if (corner.kind === "tile" && p.corner !== undefined)
        out.push({ piece: p.corner, x: corner.at[0], y, z: corner.at[1], yaw: corner.turn });
  });
  if (p.band !== undefined) {
    const b = measured(p.band, c.snaps);
    const sink = courseOverlap(b.depth);
    let bandRow = 0;
    let lastInset: number | null = null;
    for (let k = 0; k + 1 < courses.length; k++) {
      const inset = Math.min(insets[k] ?? 0, insets[k + 1] ?? 0) + sink;
      const at = insetOf(outline, inset);
      if (at === null) continue;
      const corners = cornersOf(at, radiiAt(at, tileCorner ? tileCorner.size : radius, inset), b, null);
      if ("refused" in corners) continue;
      const joint = base + k * rise + m.height - (m.height - rise) / 2;
      bandRow =
        lastInset !== null && c.overlapFlickers && sharesPlane(lastInset, inset) && b.height > rise
          ? 1 - bandRow
          : 0;
      const side: FaceSide = { line: "inner", front: "out" };
      const laid = layOutline(
        stretchesOf(corners, b, b),
        joint - b.height / 2,
        side,
        c.snaps,
        bandRow,
        c.overlapFlickers,
      );
      pushAll(out, inGroup(laid, c, "band", k));
      lastInset = inset;
    }
  }
  const last = courses[courses.length - 1];
  if (p.top !== undefined && last !== undefined) {
    const courseTop = base + (courses.length - 1) * rise + m.height;
    // (it laps into the course by the course's joint overlap across, past the roughness of the course's faces)
    const rough = faceRoughness(p.piece.variant.wanted, p.piece.variant.geom);
    const lap = courseOverlap(m.depth) + rough;
    pushAll(out, inGroup(topOver(p.top, last.outline, m.depth, lap, courseTop, c), c, "top"));
  }
  return out;
}

/** Is a point inside a closed outline (even-odd)? */
function inside(pts: readonly XZ[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i] as XZ;
    const b = pts[j] as XZ;
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

/** The top piece edge to edge over the last course's outline (see the header). */
function topOver(
  top: ArrangePiece,
  outline: readonly XZ[],
  depth: number,
  lap: number,
  courseTop: number,
  c: ShellContext,
): Placed[] {
  const one: Placed = { piece: top, x: 0, y: 0, z: 0, yaw: 0 };
  const tile = top.measures.kind === "tile";
  const [x0, x1] = tile
    ? [-top.variant.geom.size.x / 2, top.variant.geom.size.x / 2]
    : drawnSpan([one], [1, 0, 0], c.snaps);
  const [z0, z1] = tile
    ? [-top.variant.geom.size.z / 2, top.variant.geom.size.z / 2]
    : drawnSpan([one], [0, 0, 1], c.snaps);
  const [y0, y1] = tile ? [0, top.variant.geom.size.y] : drawnSpan([one], [0, 1, 0], c.snaps);
  // (props overlap by the joint overlap, each on its own plane of four while one piece overlapped in one plane
  // flickers; tiles touch at their module)
  const ox = tile ? 0 : jointOverlap([one], [1, 0, 0], c.snaps);
  const oz = tile ? 0 : jointOverlap([one], [0, 0, 1], c.snaps);
  const px = Math.max(0.05, x1 - x0 - ox);
  const pz = Math.max(0.05, z1 - z0 - oz);
  // the rows over the course's open inside (its outline less its depth, and less the reach into the course the top
  // laps over it with): props spread from edge to edge of it, the first and the last flush with it (as a run's ends);
  // tiles at their module, centred on it
  const open = insetOf(outline, Math.max(0, depth - lap)) ?? [...outline];
  const spread = (
    lo: number,
    hi: number,
    w: number,
    step: number,
  ): { n: number; pitch: number; first: number } => {
    const span = hi - lo;
    const n = span <= w + 1e-9 ? 1 : Math.ceil((span - w) / step - 1e-9) + 1;
    const pitch = tile ? step : n > 1 ? (span - w) / (n - 1) : 0;
    const first = tile || n === 1 ? lo + (span - (n - 1) * pitch - w) / 2 : lo;
    return { n, pitch, first };
  };
  const gx = spread(minOf(open.map((q) => q[0])), maxOf(open.map((q) => q[0])), x1 - x0, px);
  const gz = spread(minOf(open.map((q) => q[1])), maxOf(open.map((q) => q[1])), z1 - z0, pz);
  let bottom = courseTop - courseOverlap(y1 - y0);
  if (c.planeFlickers && Math.abs(bottom + (y1 - y0) - courseTop) < FLICKER_BAND) bottom += PROUD;
  const out: Placed[] = [];
  for (let j = 0; j < gz.n; j++)
    for (let i = 0; i < gx.n; i++) {
      const [ax, az] = [gx.first + i * gx.pitch, gz.first + j * gz.pitch];
      const corners: XZ[] = [
        [ax, az],
        [ax + x1 - x0, az],
        [ax + x1 - x0, az + z1 - z0],
        [ax, az + z1 - z0],
      ];
      // (a place over the open inside: a corner of it in the inside, or a corner of the inside under it)
      const over =
        corners.some(([qx, qz]) => inside(open, qx, qz)) ||
        open.some(([qx, qz]) => qx > ax && qx < ax + x1 - x0 && qz > az && qz < az + z1 - z0);
      const lift = !tile && c.overlapFlickers ? planeOffset(j, i) : 0;
      if (over) out.push({ piece: top, x: ax - x0, y: bottom - y0 + lift, z: az - z0, yaw: 0 });
    }
  return out;
}
