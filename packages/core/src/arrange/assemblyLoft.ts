/**
 * `loft` (arrange/assembly.ts, switch `shapeHelpers`): a closed outline built up in courses (the design's §1.3, §1.6,
 * §1.7; laid by arrange/assemblyShell.ts). The outline is a rectangle `we` by `ns` centred at `at`, or the polygon
 * `points` (about `at`), either with its corners rounded by `outline.corner`.
 *
 *   courses  one per entry of `courses`, bottom first: the outline moved in by that inset (each side moved square to
 *            itself, its corners mitred; an inset that turns a side round or leaves none is refused), every course's
 *            corners rounded by the same radius (no larger than the sides beside them hold) into the same facets, so
 *            each course's corner stands over the one under it as its sides do; each course a drawn height less the
 *            course overlap and the dips in its measured top over the one under it (props), or its collider height on
 *            the quarter grid (tiles, so courses touch), its insets on the half-tile grid (said where they moved);
 *   faces    the side piece along each side, its outer drawn side on the course's outline and its front looking out;
 *            a rounded corner's arc as the fewest facets one corner piece (else the side piece) spans with the overlap
 *            past both ends, or sharp where that piece is so much longer than a facet that it would stand out past the
 *            side beside it by more than its own depth; sides and facets overlap past every corner (assemblyShell.ts
 *            layOutline); a course over one of the same outline stands PROUD off its plane while
 *            TILE_GRID_ASSUMED.sameOverlapFlickers says so;
 *   tiles    a tile only on sides running east-west or north-south (a side at a slant, or a rounded corner's facet,
 *            refuses the part, naming it); at a square corner of tiles the sides running one way run through it and
 *            the sides running the other way butt against them, whichever changes the outline least; every run is
 *            whole modules of its tile: a rectangle's sides are fitted to the nearest whole module (an exact half
 *            module shorter) and the change said (the signed text of the design's §1.6 rule 1), a polygon whose runs
 *            are not whole is refused, naming the run; a tile corner piece, a kit's curved tile, is laid one per square
 *            outside corner at the quarter turn that turns its measured inside toward the outline's middle (a piece
 *            whose inside was never measured is refused: which way it turns is not known); at another corner it would
 *            turn off a quarter turn: refused;
 *   band     the band piece round each course joint, corners included, its inner side sunk into the outer of the two
 *            courses' faces by its joint overlap, centred on the joint;
 *   top      the top piece laid in rows over the last course's open inside (its outline less its depth, less how far
 *            the top laps into the course), every piece within the course's outline: rows spread from edge to edge
 *            of the inside (props overlapping by their joint overlap; tiles touching at their module), a piece that
 *            would stand past the outline moved in until it does not; every point of the inside is then read covered
 *            (a point left open takes a piece of its own) or the top is refused (a smaller piece covers it); while
 *            TILE_GRID_ASSUMED.sameOverlapFlickers says so, each prop stands on the lowest of planes PROUD apart that
 *            no piece laid before it and overlapping it is on; sunk into the course by its course overlap, raised PROUD
 *            where its top would share a plane with the course's while TILE_GRID_ASSUMED.sharedPlaneFlickers says so.
 */
import type { AssemblyLoft } from "../contracts/plan";
import { PLAN_LIMITS } from "../contracts/plan";
import { maxOf, minOf, pushAll } from "../util/lists";
import { TILE_STEP_ACROSS, TILE_STEP_UP } from "../util/tileGrid";
import { rotateXZ } from "../util/turn";
import { drawnSpan, jointOverlap, modulesIn, num, turnedTile } from "./assemblyFrame";
import { inCourse, inGroup, type ShellContext } from "./assemblyRevolve";
import {
  cornerTurns,
  courseOverlap,
  courseStep,
  endsOf,
  FLICKER_BAND,
  layOutline,
  measured,
  onAxis,
  outwardOf,
  PROUD,
  sharesPlane,
  signedArea,
  type FaceSide,
  type Measured,
  type Stretch,
} from "./assemblyShell";
import { planShape } from "../palette/planMeasures";
import { faceRoughness, measuredShape } from "../palette/pieceShape";
import { JOINT } from "./jointsShape";
import { headingOf } from "./path";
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

/** The outline's points as written, about `at`, repeats left out (in the order written). */
function writtenOutline(part: AssemblyLoft): XZ[] {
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
  return pts;
}

/** An outline with its straight-through points left out, anticlockwise. */
function cleaned(pts: readonly XZ[]): XZ[] {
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
 * How each corner of the outline is rounded, the same in every course: its facet count (0: sharp), from its turn and
 * the radius, the fewest facets one corner piece spans with the overlap past both ends, sharp where that piece would
 * stand out past the side beside it by more than its own depth (see the header).
 */
function facetPlan(pts: readonly XZ[], radius: number, mc: Measured): number[] {
  return cornerTurns(pts).map((turn) => {
    if (radius <= 1e-9) return 0;
    const reach = mc.overlap + mc.endShort;
    // (a count whose facets turn by whole 15° steps from the sides where the turn allows: no facet half way between)
    const deg = (Math.abs(turn) * 180) / Math.PI;
    const onSteps = (f: number): boolean => Math.abs(deg / f / 2 / 15 - Math.round(deg / f / 2 / 15)) < 1e-6;
    const aligned = Array.from({ length: MAX_FACETS }, (_, k) => k + 1).some(onSteps);
    let f = 1;
    for (; f < MAX_FACETS; f++)
      if (
        (!aligned || onSteps(f)) &&
        2 * radius * Math.tan(Math.abs(turn) / f / 2) + 2 * reach <= mc.length + 1e-9
      )
        break;
    if (aligned && !onSteps(f))
      f = [...Array.from({ length: MAX_FACETS }, (_, k) => k + 1)].reverse().find(onSteps) ?? f;
    const step = Math.abs(turn) / f;
    const spare = (mc.length - 2 * radius * Math.tan(step / 2) - 2 * reach) / 2;
    return spare * Math.sin(step / 2) > mc.depth ? 0 : f;
  });
}

/** The corners of one course's outline: rounded by its radii into the planned facets, a corner tile's square, or sharp. */
function cornersOf(
  pts: readonly XZ[],
  radii: readonly number[],
  facets: readonly number[],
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
    const f = facets[i] ?? 0;
    if (rho <= 1e-9 || f === 0) {
      out.push({ kind: "points", points: [v] });
      continue;
    }
    const sigma = turn > 0 ? 1 : -1;
    const t = rho * Math.tan(Math.abs(turn) / 2);
    const t1: XZ = [v[0] - d1[0] * t, v[1] - d1[1] * t];
    const o: XZ = [t1[0] - sigma * rho * n1[0], t1[1] - sigma * rho * n1[1]];
    const a1 = Math.atan2(n1[1], n1[0]);
    const step = turn / f;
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

/** Each corner's radius, no larger than the sides beside it hold. */
function radiiAt(pts: readonly XZ[], corner: number): number[] {
  const n = pts.length;
  const turns = cornerTurns(pts);
  const radii = turns.map(() => corner);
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
        side: i,
        // (a side meets a corner tile: tiles touch it, props overlap into it)
        ...(c.kind === "tile" ? { before: m.overlap + m.endShort } : {}),
        ...(next.kind === "tile" ? { after: m.overlap + m.endShort } : {}),
      });
    if (next.kind === "points")
      for (let k = 0; k + 1 < next.points.length; k++) {
        out.push({ a: next.points[k] as XZ, b: next.points[k + 1] as XZ, m: mc, facet: true });
      }
  }
  return out;
}

/** The quarter turn that turns a piece's measured inside corner toward `inward`; null when no quarter turn does. */
function turnToward(inside: "SW" | "SE" | "NE" | "NW", inward: XZ): number | null {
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

/** The face points of a course's stretches, in order (its outline as laid, facets included). */
const facePoints = (stretches: readonly Stretch[]): XZ[] => stretches.map((s) => s.a);

/** A tile on a side at a slant (neither east-west nor north-south), refused naming the side as written. */
function slantedTile(c: ShellContext, piece: ArrangePiece, side: string): void {
  c.refuse(
    `${c.keyOf(piece.variant.uuid)} is a tile and lies only along sides running east-west or north-south; its side ${side} runs at a slant.`,
    `Use a prop of the same shape (find_pieces like:${piece.variant.uuid.slice(0, 8)} kind:prop), or move the outline's points so every side runs east-west or north-south.`,
  );
}

/**
 * A side of the outline as the model wrote it, "from [x1, z1] to [x2, z2]": the written points (as in `points`, about
 * `at`, in the model's own order) at the ends of the cleaned outline's side `i` (a laid course's stretch carries it,
 * whatever its inset, corners and winding); null when the outline was written as a rectangle (no points).
 */
function writtenSide(
  part: AssemblyLoft,
  written: readonly XZ[],
  outline: readonly XZ[],
  i: number,
): string | null {
  if (!("points" in part.outline)) return null;
  const n = outline.length;
  const p = outline[i];
  const q = outline[(i + 1) % n];
  const jp = written.findIndex((w) => w === p);
  const jq = written.findIndex((w) => w === q);
  if (p === undefined || q === undefined || jp < 0 || jq < 0) return null;
  // (the cleaned outline runs anticlockwise: written clockwise, its side runs the other way round)
  const reversed = signedArea(written) < 0;
  const [from, to] = reversed ? [written[jq], written[jp]] : [written[jp], written[jq]];
  if (from === undefined || to === undefined) return null;
  const [ax, az] = part.at ?? [0, 0];
  const pt = (v: XZ): string => `[${num(v[0] - ax)}, ${num(v[1] - az)}]`;
  return `from ${pt(from)} to ${pt(to)}`;
}

/** One course as laid: its outline (fitted), corners, stretches and inset. */
interface Course {
  readonly outline: XZ[];
  readonly corners: Corner[];
  readonly stretches: Stretch[];
  readonly inset: number;
}

/** The pieces of a `loft` part; null when it is refused (c.refuse says why). */
export function loftPieces(part: AssemblyLoft, p: LoftPieces, c: ShellContext): Placed[] | null {
  const written = writtenOutline(part);
  if (written.length >= 4 && selfCrossing(written)) {
    c.refuse("its outline crosses itself", "list the points in order round the outline");
    return null;
  }
  const outline = cleaned(written);
  if (outline.length < 3 || Math.abs(signedArea(outline)) < 1e-9) {
    c.refuse("its outline has no area", "give at least three points round an area");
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
    // which way a curved tile turns is its measured inside (the tables', else the plan's own facts); never a guess
    const shape = measuredShape(cornerPiece.variant.wanted, cornerPiece.variant.geom);
    const inside = shape?.inside;
    if (inside === undefined) {
      const key = c.keyOf(cornerPiece.variant.uuid);
      const why =
        shape === undefined
          ? `${key} is a tile whose shape was never measured, so whether it curves, and which way, is not known`
          : shape === planShape(cornerPiece.variant.wanted)
            ? `${key} is a tile whose measured facts do not say whether it curves, or which way`
            : shape.outline === "straight"
              ? `${key} is a straight tile: it cannot turn a corner`
              : `${key} is a tile that does not curve about a corner, so it cannot turn one`;
      // (what leaving the corner out does here: tile sides on the axes meet square, once the outline's corners are
      // sharp; props overlap at any corner; tile sides at a slant are refused whatever the corner)
      const square = outline.every((a, i) => onAxis({ a, b: outline[(i + 1) % outline.length] as XZ }));
      c.refuse(
        why,
        !m.tile
          ? "leave corner out (the sides then overlap at each corner), or use a prop as the corner piece"
          : !square
            ? "use props for the sides and the corner piece; a tile side must run east-west or north-south"
            : radius > 0
              ? "leave corner out and set the outline's corner to 0 (the tile sides then meet square at each corner), or use a prop as the corner piece"
              : "leave corner out (the tile sides then meet square at each corner)",
      );
      return null;
    }
    const g = cornerPiece.variant.geom.size;
    const size = Math.max(g.x, g.z);
    if (part.outline.corner !== undefined && Math.abs(size - radius) > 1e-9)
      c.log.notes.push(
        `${c.label}: outline corner ${num(radius)} → ${num(size)}, the size of ${c.keyOf(cornerPiece.variant.uuid)}`,
      );
    tileCorner = { size, turnFor: (inward: XZ) => turnToward(inside, inward) };
  }
  const facets = facetPlan(outline, radius, mc);
  // (a laid side named as the model wrote it; else, a rectangle written by its sides, by its laid ends about `at`)
  const sideName = (s: Stretch): string => {
    const [ax, az] = part.at ?? [0, 0];
    const pt = (v: XZ): string => `[${num(v[0] - ax)}, ${num(v[1] - az)}]`;
    return (
      (s.side !== undefined ? writtenSide(part, written, outline, s.side) : null) ??
      `from ${pt(s.a)} to ${pt(s.b)}`
    );
  };
  // each course's outline, corners and stretches: tiles only along sides east-west or north-south, every run of them
  // whole modules (see the header)
  const courses: Course[] = [];
  for (const [k, inset] of insets.entries()) {
    let at = insetOf(outline, inset);
    if (at === null) {
      c.refuse(
        `course ${k + 1}'s inset ${num(inset)} leaves no outline`,
        "use smaller insets, or a larger outline",
      );
      return null;
    }
    const lay = (pts: XZ[]): { corners: Corner[]; stretches: Stretch[] } | null => {
      const corners = cornersOf(pts, radiiAt(pts, radius), facets, tileCorner);
      if ("refused" in corners) {
        // (the kit's curved tile the model gave, at a corner that is not square: the signed words, a hint that does
        // not offer it back)
        const id = (cornerPiece as ArrangePiece).variant.uuid;
        turnedTile(
          c.keyOf(id),
          id,
          c.refuse,
          `Use a prop as the corner piece (find_pieces like:${id.slice(0, 8)} kind:prop), or move the outline's points so its corners are square.`,
        );
        return null;
      }
      const stretches = stretchesOf(corners, m, mc);
      // (a rounded corner's facet of tiles turns off a quarter turn: the curved piece's words; a side at a slant: its own)
      const slant = stretches.find((s) => s.m.tile && !onAxis(s));
      if (slant !== undefined) {
        const id = slant.m.piece.variant.uuid;
        if (slant.facet === true) turnedTile(c.keyOf(id), id, c.refuse);
        else slantedTile(c, slant.m.piece, sideName(slant));
        return null;
      }
      return { corners, stretches: m.tile ? squareTiles(stretches, m) : stretches };
    };
    let laid = lay(at);
    if (laid === null) return null;
    if (m.tile) {
      const fitted = fitTiles(at, laid.stretches, m, c, k, sideName);
      if (fitted === null) return null;
      if (fitted !== at) {
        at = fitted;
        laid = lay(at);
        if (laid === null) return null;
      }
    }
    courses.push({ outline: at, ...laid, inset });
  }
  // refused before a piece is made when the courses would take more than an assembly may hold
  const perimeter = (pts: readonly XZ[]): number =>
    pts.reduce((s, a, i) => {
      const b = pts[(i + 1) % pts.length] as XZ;
      return s + Math.hypot(b[0] - a[0], b[1] - a[1]);
    }, 0);
  const last = courses[courses.length - 1];
  const topCount =
    p.top !== undefined && last !== undefined ? estimateTop(p.top, last.outline, m.depth, c) : 0;
  const estimate =
    courses.reduce(
      (s, g) =>
        s +
        Math.ceil(perimeter(g.outline) / Math.max(0.05, Math.min(m.length, mc.length) - m.overlap)) +
        g.corners.length,
      0,
    ) + topCount;
  if (estimate > PLAN_LIMITS.piecesPerAssembly) {
    c.refuse(
      `it would make about ${String(estimate)} pieces, over ${String(PLAN_LIMITS.piecesPerAssembly)}`,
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
    const course = layOutline(g.stretches, y, OUT, c.snaps, row, c.overlapFlickers);
    for (const corner of g.corners)
      if (corner.kind === "tile" && p.corner !== undefined)
        course.push({ piece: p.corner, x: corner.at[0], y, z: corner.at[1], yaw: corner.turn });
    pushAll(out, inCourse(course, c, k));
  });
  if (p.band !== undefined) {
    const b = measured(p.band, c.snaps);
    const sink = courseOverlap(b.depth);
    const bandFacets = facetPlan(outline, tileCorner ? tileCorner.size : radius, b);
    let bandRow = 0;
    let lastInset: number | null = null;
    for (let k = 0; k + 1 < courses.length; k++) {
      const inset = Math.min(insets[k] ?? 0, insets[k + 1] ?? 0) + sink;
      const at = insetOf(outline, inset);
      if (at === null) continue;
      const corners = cornersOf(at, radiiAt(at, tileCorner ? tileCorner.size : radius), bandFacets, null);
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
  if (p.top !== undefined && last !== undefined) {
    const courseTop = base + (courses.length - 1) * rise + m.height;
    // (it laps into the course by the course's joint overlap across, past the roughness of the course's faces)
    const rough = faceRoughness(p.piece.variant.wanted, p.piece.variant.geom);
    const lap = Math.min(m.depth / 2, courseOverlap(m.depth) + rough);
    const top = topOver(p.top, facePoints(last.stretches), m.depth, lap, rough, courseTop, c);
    if (top === null) return null;
    pushAll(out, inGroup(top, c, "top", courses.length - 1));
  }
  return out;
}

/**
 * Which tile side runs through each square corner of tiles (the other butts against it), chosen so the runs are as
 * near whole modules as can be: at each such corner one of its two sides covers the corner's square (reaching to the
 * corner at an outside corner, a depth past it at an inside one) and the other stops against it (a depth short of the
 * corner at an outside corner, at it at an inside one). Round the outline the choices are read as a chain, the least
 * sum of every run's distance from whole modules kept (a tie: the first side found running through). Returns the
 * stretches with those ends written.
 */
function squareTiles(stretches: readonly Stretch[], m: Measured): Stretch[] {
  const n = stretches.length;
  const D = m.moduleDepth;
  const turnAt = (k: number): number => {
    const a = stretches[(k + n - 1) % n] as Stretch;
    const b = stretches[k] as Stretch;
    let d = Math.atan2(b.b[1] - b.a[1], b.b[0] - b.a[0]) - Math.atan2(a.b[1] - a.a[1], a.b[0] - a.a[0]);
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  };
  // the corners where a choice is made: both sides tiles meeting there (no corner piece between), a quarter turn
  const square = stretches.map((s, k) => {
    const prev = stretches[(k + n - 1) % n] as Stretch;
    const meet = Math.hypot(prev.b[0] - s.a[0], prev.b[1] - s.a[1]) < 1e-6;
    return meet && s.m.tile && prev.m.tile && Math.abs(Math.abs(turnAt(k)) - Math.PI / 2) < 1e-6;
  });
  const outside = stretches.map((_, k) => turnAt(k) > 0);
  const ends = endsOf(stretches, OUT);
  // a side's end at corner k: covering it (through) or against it (butt)
  const reach = (k: number, through: boolean): number =>
    through ? (outside[k] ? 0 : D) : outside[k] ? -D : 0;
  const misfitOf = (k: number, before: number, after: number): number => {
    const s = stretches[k] as Stretch;
    if (!s.m.tile) return 0;
    const run = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) + before + after;
    return Math.abs(run - m.module * modulesIn(run, m.module));
  };
  // choice at corner k: 1 the side going out of it runs through, 0 the side coming in does
  let best: { cost: number; choice: number[] } = { cost: Infinity, choice: [] };
  for (const first of [1, 0]) {
    if (!square[0] && first === 0) continue;
    // cost[k][x]: least misfit of sides 0..k-1 with corner k's choice x; from[k][x]: corner k-1's choice
    const cost: number[][] = [[0, 0]];
    const from: number[][] = [[0, 0]];
    for (let k = 1; k <= n; k++) {
      const row = [Infinity, Infinity];
      const back = [0, 0];
      for (const x of [0, 1]) {
        const corner = k % n;
        if (!square[corner] && x === 0) continue;
        if (k === n && square[0] && x !== first) continue;
        for (const p of [0, 1]) {
          const at = cost[k - 1]?.[p] ?? Infinity;
          if (at === Infinity || (k - 1 === 0 && square[0] && p !== first)) continue;
          if (!square[k - 1] && p === 0) continue;
          const side = k - 1;
          const [b0, a0] = ends[side] ?? [0, 0];
          const before = square[side] ? reach(side, p === 1) : b0;
          const after = square[corner] ? reach(corner, x === 0) : a0;
          const v = at + misfitOf(side, before, after);
          if (v < (row[x] ?? Infinity) - 1e-12) {
            row[x] = v;
            back[x] = p;
          }
        }
      }
      cost.push(row);
      from.push(back);
    }
    const end = square[0] ? first : 1;
    const total = cost[n]?.[end] ?? Infinity;
    if (total < best.cost - 1e-12) {
      const choice = new Array<number>(n + 1).fill(1);
      choice[n] = end;
      for (let k = n; k > 0; k--) choice[k - 1] = from[k]?.[choice[k] ?? 1] ?? 1;
      best = { cost: total, choice };
    }
  }
  return stretches.map((s, k) => {
    if (!s.m.tile) return s;
    const c0 = best.choice[k] ?? 1;
    const c1 = best.choice[k + 1] ?? 1;
    return {
      ...s,
      ...(square[k] ? { before: reach(k, c0 === 1) } : {}),
      ...(square[(k + 1) % n] ? { after: reach((k + 1) % n, c1 === 0) } : {}),
    };
  });
}

/**
 * A course of tiles fitted to whole modules (the design's §1.6 rule 1 (b)): unchanged when every run is whole; a
 * rectangle's sides changed to the nearest whole module about its middle (an exact half module shorter), each change
 * said in the signed words with the sides it changed; else (a polygon whose runs are not whole) refused, naming the
 * course and the side as written (`name`). Only the first course's change is said (another's follows from its inset).
 */
function fitTiles(
  pts: XZ[],
  stretches: readonly Stretch[],
  m: Measured,
  c: ShellContext,
  course: number,
  name: (s: Stretch) => string,
): XZ[] | null {
  const said = course === 0;
  const ends = endsOf(stretches, OUT);
  const runs = stretches.map((s, i) => {
    const [before, after] = ends[i] ?? [0, 0];
    return { s, run: Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) + before + after };
  });
  const whole = (run: number): boolean => Math.abs(run - m.module * modulesIn(run, m.module)) <= JOINT.touch;
  const bad = runs.filter((r) => r.s.m === m && !whole(r.run));
  if (bad.length === 0) return pts;
  const xs = pts.map((q) => q[0]);
  const zs = pts.map((q) => q[1]);
  const rectangle = pts.length === 4 && pts.every((a, i) => onAxis({ a, b: pts[(i + 1) % 4] as XZ }));
  const key = c.keyOf(m.piece.variant.uuid);
  if (!rectangle) {
    const r = bad[0] as { s: Stretch; run: number };
    // (a run as squareTiles reaches it: through an outside corner 0, against one -depth; through an inside one
    // +depth, against one 0)
    const d = num(m.moduleDepth);
    c.refuse(
      `course ${String(course + 1)}'s side of ${key} ${name(r.s)} runs ${num(r.run)}, not a whole number of ${key}'s module (${num(m.module)})`,
      `use a prop of the same shape (find_pieces like:${m.piece.variant.uuid.slice(0, 8)} kind:prop), or move the outline's points so every run of ${key} is a whole number of ${num(m.module)}: a side's run is its length, less ${d} at each outside corner where it ends against the side across, plus ${d} at each inside corner it runs through`,
    );
    return null;
  }
  const [x0, x1, z0, z1] = [minOf(xs), maxOf(xs), minOf(zs), maxOf(zs)];
  // a side's run running through both its square corners, or butting against them at both (a corner tile's or a
  // rounded corner's end stays as laid)
  const sideRun = (ew: boolean, through: boolean): number => {
    const k = stretches.findIndex((s) => s.m === m && Math.abs(s.b[1] - s.a[1]) < 1e-6 === ew);
    const s = stretches[k];
    if (s === undefined) return ew ? x1 - x0 : z1 - z0;
    const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    const prev = stretches[(k + stretches.length - 1) % stretches.length] as Stretch;
    const next = stretches[(k + 1) % stretches.length] as Stretch;
    const [before, after] = ends[k] ?? [0, 0];
    const end = (other: Stretch, given: number): number =>
      other.m.tile && !other.facet ? (through ? 0 : -m.moduleDepth) : given;
    return len + end(prev, before) + end(next, after);
  };
  const fitSpan = (len: number, run: number): number => len - run + m.module * modulesIn(run, m.module);
  // the sides running one way through the corners, whichever changes the outline least (a tie: east-west)
  const fitted = [true, false].map((ewThrough) => {
    const we = fitSpan(x1 - x0, sideRun(true, ewThrough));
    const ns = fitSpan(z1 - z0, sideRun(false, !ewThrough));
    return { we, ns, change: Math.abs(we - (x1 - x0)) + Math.abs(ns - (z1 - z0)) };
  });
  const { we, ns } =
    (fitted[1] as (typeof fitted)[number]).change < (fitted[0] as (typeof fitted)[number]).change - 1e-9
      ? (fitted[1] as (typeof fitted)[number])
      : (fitted[0] as (typeof fitted)[number]);
  if (said) {
    // the signed words (05 §4.7: a span fitted to its module), followed by the sides it changed (both of a
    // rectangle's sides that way)
    const fit = (was: number, now: number, sides: string): string =>
      `${c.label}: length ${num(was)} → ${num(now)} to fit the module of ${key} (${num(m.module)}), its ${sides} sides.`;
    if (Math.abs(we - (x1 - x0)) > JOINT.touch) c.log.notes.push(fit(x1 - x0, we, "east-west"));
    if (Math.abs(ns - (z1 - z0)) > JOINT.touch) c.log.notes.push(fit(z1 - z0, ns, "north-south"));
  }
  const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  return [
    [cx - we / 2, cz - ns / 2],
    [cx + we / 2, cz - ns / 2],
    [cx + we / 2, cz + ns / 2],
    [cx - we / 2, cz + ns / 2],
  ];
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

/** The rectangle's corners, anticlockwise. */
const rect = (x0: number, z0: number, x1: number, z1: number): XZ[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

/** Does an outline's edge cross a rectangle's? */
function edgesCross(poly: readonly XZ[], r: readonly XZ[]): boolean {
  for (let i = 0; i < poly.length; i++)
    for (let j = 0; j < r.length; j++)
      if (crosses(poly[i] as XZ, poly[(i + 1) % poly.length] as XZ, r[j] as XZ, r[(j + 1) % r.length] as XZ))
        return true;
  return false;
}

/** Does a rectangle lie within an outline (its corners inside, no corner of the outline inside it, no edges crossing)? */
function within(poly: readonly XZ[], r: readonly XZ[]): boolean {
  const [x0, z0] = r[0] as XZ;
  const [x1, z1] = r[2] as XZ;
  return (
    r.every(([x, z]) => inside(poly, x, z)) &&
    !poly.some(([x, z]) => x > x0 + 1e-9 && x < x1 - 1e-9 && z > z0 + 1e-9 && z < z1 - 1e-9) &&
    !edgesCross(poly, r)
  );
}

/** Do a rectangle and an outline share any ground? */
function meets(poly: readonly XZ[], r: readonly XZ[]): boolean {
  const [x0, z0] = r[0] as XZ;
  const [x1, z1] = r[2] as XZ;
  return (
    r.some(([x, z]) => inside(poly, x, z)) ||
    poly.some(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1) ||
    edgesCross(poly, r)
  );
}

/** The top piece's footprint and step: drawn (a prop) or collider (a tile), and the step its rows take. */
function topFrame(
  top: ArrangePiece,
  c: ShellContext,
): {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y0: number;
  y1: number;
  px: number;
  pz: number;
  tile: boolean;
} {
  const one: Placed = { piece: top, x: 0, y: 0, z: 0, yaw: 0 };
  const tile = top.measures.kind === "tile";
  const g = top.variant.geom.size;
  const [x0, x1] = tile ? [-g.x / 2, g.x / 2] : drawnSpan([one], [1, 0, 0], c.snaps);
  const [z0, z1] = tile ? [-g.z / 2, g.z / 2] : drawnSpan([one], [0, 0, 1], c.snaps);
  const [y0, y1] = tile ? [0, g.y] : drawnSpan([one], [0, 1, 0], c.snaps);
  // (props overlap by the joint overlap; tiles touch at their module)
  const ox = tile ? 0 : jointOverlap([one], [1, 0, 0], c.snaps);
  const oz = tile ? 0 : jointOverlap([one], [0, 0, 1], c.snaps);
  return { x0, x1, z0, z1, y0, y1, px: Math.max(0.05, x1 - x0 - ox), pz: Math.max(0.05, z1 - z0 - oz), tile };
}

/** About how many top pieces cover an outline (for the piece limit, before any is laid). */
function estimateTop(top: ArrangePiece, outline: readonly XZ[], depth: number, c: ShellContext): number {
  const f = topFrame(top, c);
  const open = insetOf(outline, depth / 2) ?? [...outline];
  return Math.ceil(Math.abs(signedArea(open)) / (f.px * f.pz));
}

/** The top over the last course (see the header); null when it cannot cover the course's inside (refused). */
function topOver(
  top: ArrangePiece,
  world: readonly XZ[],
  depth: number,
  lap: number,
  rough: number,
  courseTop: number,
  c: ShellContext,
): Placed[] | null {
  const f = topFrame(top, c);
  // the rows run along the outline's longest side (a prop's turn to 15°; a tile's stays on the grid), so an outline
  // turned is topped as it is unturned: laid in that side's frame, then turned back
  const turn = f.tile ? 0 : rowTurn(world);
  const outline = world.map(([x, z]): XZ => {
    const q = rotateXZ(x, z, -turn);
    return [q.x, q.z];
  });
  const [w, d] = [f.x1 - f.x0, f.z1 - f.z0];
  // what it must cover: the course's inside, less how far it laps into the course (the course covers the rest)
  const open = insetOf(outline, Math.max(0, depth - lap));
  const key = c.keyOf(top.variant.uuid);
  const refuse = (): null => {
    c.refuse(
      `its top ${key} (${num(w)} by ${num(d)}) cannot cover the inside of the last course within its outline`,
      `use a smaller top piece, or leave top out`,
    );
    return null;
  };
  if (open === null) {
    // (the course's pieces meet across its inside: nothing is left open for a top)
    c.refuse(
      `its last course leaves no open inside for its top ${key} to cover`,
      "leave top out: the course's own pieces close it",
    );
    return null;
  }
  const spread = (
    lo: number,
    hi: number,
    size: number,
    step: number,
  ): { n: number; pitch: number; first: number } => {
    const span = hi - lo;
    const n = span <= size + 1e-9 ? 1 : Math.ceil((span - size) / step - 1e-9) + 1;
    const pitch = f.tile ? step : n > 1 ? (span - size) / (n - 1) : 0;
    const middle = lo + (span - (n - 1) * pitch - size) / 2;
    // (tiles' corners on the game's grid: the rows start at the grid step nearest the middle)
    const first = f.tile ? Math.round(middle / TILE_STEP_ACROSS) * TILE_STEP_ACROSS : n === 1 ? middle : lo;
    return {
      n: f.tile ? n + 1 : n,
      pitch,
      first: f.tile && first > lo + 1e-9 ? first - TILE_STEP_ACROSS : first,
    };
  };
  const gx = spread(minOf(open.map((q) => q[0])), maxOf(open.map((q) => q[0])), w, f.px);
  const gz = spread(minOf(open.map((q) => q[1])), maxOf(open.map((q) => q[1])), d, f.pz);
  // a place within the outline (grown by a touch, so a place flush with it is within)
  const fits = (ax: number, az: number): boolean =>
    within(outline, rect(ax + JOINT.touch, az + JOINT.touch, ax + w - JOINT.touch, az + d - JOINT.touch));
  // (moved in by a quarter of the piece at a time, a tile by grid steps, at most its own size, toward the middle)
  const nudges: XZ[] = [];
  const unit = f.tile ? TILE_STEP_ACROSS : Math.min(w, d) / 4;
  for (let r = 1; r * unit <= Math.max(w, d) + 1e-9; r++)
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const)
      nudges.push([dx * r * unit, dz * r * unit]);
  const kept: Array<{ ax: number; az: number; i: number; j: number; moved: boolean }> = [];
  for (let j = 0; j < gz.n; j++)
    for (let i = 0; i < gx.n; i++) {
      const [ax, az] = [gx.first + i * gx.pitch, gz.first + j * gz.pitch];
      if (!meets(open, rect(ax, az, ax + w, az + d))) continue;
      if (fits(ax, az)) {
        kept.push({ ax, az, i, j, moved: false });
        continue;
      }
      const moved = nudges
        .map(([dx, dz]) => [ax + dx, az + dz] as const)
        .find(([bx, bz]) => fits(bx, bz) && meets(open, rect(bx, bz, bx + w, bz + d)));
      if (moved) kept.push({ ax: moved[0], az: moved[1], i, j, moved: true });
    }
  // every point of the course's hole covered by some piece, else refused: the hole is what the course's inner faces
  // leave open (in from the outline by the course's depth, less how rough those faces are and a touch); the rows lap
  // further into the course where they can, but a corner the piece cannot reach into within the outline is the
  // course's own there
  const hole = insetOf(outline, Math.max(0, depth - rough - JOINT.touch)) ?? [];
  const step = Math.min(0.1, Math.max(0.02, Math.min(w, d) / 4));
  const [ox0, ox1, oz0, oz1] =
    hole.length === 0
      ? [0, 0, 0, 0]
      : [
          minOf(hole.map((q) => q[0])),
          maxOf(hole.map((q) => q[0])),
          minOf(hole.map((q) => q[1])),
          maxOf(hole.map((q) => q[1])),
        ];
  const held = (x: number, z: number): boolean =>
    kept.some((k) => x >= k.ax - 1e-9 && x <= k.ax + w + 1e-9 && z >= k.az - 1e-9 && z <= k.az + d + 1e-9);
  // (a point no row covers takes a piece of its own over it, within the outline: the nearest place that holds it)
  const grid = (v: number): number => (f.tile ? Math.round(v / TILE_STEP_ACROSS) * TILE_STEP_ACROSS : v);
  const fifths = [0.5, 0.3, 0.7, 0.1, 0.9, 0, 1];
  for (let x = ox0 + step / 2; x < ox1; x += step)
    for (let z = oz0 + step / 2; z < oz1; z += step) {
      if (!inside(hole, x, z) || held(x, z)) continue;
      let placed = false;
      for (const fx of fifths) {
        for (const fz of fifths) {
          const [ax, az] = [grid(x - w * fx), grid(z - d * fz)];
          if (x < ax - 1e-9 || x > ax + w + 1e-9 || z < az - 1e-9 || z > az + d + 1e-9 || !fits(ax, az))
            continue;
          kept.push({ ax, az, i: kept.length, j: 0, moved: true });
          placed = true;
          break;
        }
        if (placed) break;
      }
      if (!placed) return refuse();
    }
  // (nothing laid at all, as where no piece fits within the outline: refused, never dropped)
  if (kept.length === 0) return refuse();
  // (overlapping props on planes PROUD apart: each on the lowest plane no piece before it that it overlaps is on, so
  // no two overlapping tops share one, the rows' and the pieces moved in or added alike)
  const planes: number[] = [];
  kept.forEach((k, n) => {
    const taken = new Set(
      kept
        .slice(0, n)
        .flatMap((o, m) =>
          Math.min(o.ax, k.ax) + w - Math.max(o.ax, k.ax) > 1e-6 &&
          Math.min(o.az, k.az) + d - Math.max(o.az, k.az) > 1e-6
            ? [planes[m] ?? 0]
            : [],
        ),
    );
    let plane = 0;
    while (taken.has(plane)) plane++;
    planes.push(plane);
  });
  const lift = (n: number): number => (f.tile || !c.overlapFlickers ? 0 : (planes[n] ?? 0) * PROUD);
  // sunk into the course: the highest plane by the overlap (a tile by the smallest grid step up that reaches it), the
  // ones under it deeper, so no plane stands clear of the course; none whose top shares the course top's plane
  const sink = courseOverlap(f.y1 - f.y0);
  const highest = maxOf(kept.map((_, n) => lift(n)));
  const nominal =
    courseTop - (f.tile ? Math.ceil(sink / TILE_STEP_UP - 1e-9) * TILE_STEP_UP : sink) - highest;
  const shares = (b: number): boolean =>
    c.planeFlickers && kept.some((_, n) => Math.abs(b + lift(n) + (f.y1 - f.y0) - courseTop) < FLICKER_BAND);
  // (else a step up, as little as keeps the highest plane in the course, or down, deeper into it)
  const rise = f.tile ? TILE_STEP_UP : PROUD;
  const bottom = [0, 1, -1, -2, -3, -4].map((k) => nominal + k * rise).find((b) => !shares(b)) ?? nominal;
  return kept.map((k, n) => {
    const at = rotateXZ(k.ax - f.x0, k.az - f.z0, turn);
    return { piece: top, x: at.x, y: bottom - f.y0 + lift(n), z: at.z, yaw: turn };
  });
}

/** The turn a top's rows take: along the outline's longest side, to the nearest 15° within a quarter turn. */
function rowTurn(outline: readonly XZ[]): number {
  let best = 0;
  let longest = 0;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length] as XZ;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > longest + 1e-6) {
      longest = len;
      best = headingOf(b[0] - a[0], b[1] - a[1]);
    }
  });
  const quarter = (((Math.round(best / 15) * 15) % 90) + 90) % 90;
  return quarter;
}
