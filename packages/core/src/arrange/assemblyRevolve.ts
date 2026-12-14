/**
 * `revolve` (arrange/assembly.ts, switch `shapeHelpers`): a round surface from rings of one prop, course on course
 * (the design's §1.3, §1.6, §1.7; laid by arrange/assemblyShell.ts). Its line is a shape's (dome: a quarter ellipse
 * from `radius` at the bottom to the axis at `height`; bowl: from the axis at the bottom to `radius` at `height`; cone:
 * straight from `radius` to `topRadius`; cylinder: straight up) or the `profile` written, [radius, height] bottom first.
 *
 *   courses  rings are laid along the line from its first point to its last, each as far on as keeps it closed with
 *            the ring before: up by no more than the piece's drawn height less the course overlap and the dips in its
 *            measured top (no slit seen from the side) and in or out by no more than its drawn depth less the overlap
 *            across (no slit seen from above), a ring added between two whose polygons' corners would still leave one;
 *            the line's last point always takes a ring; a ring's band ends at its point where the line runs away from
 *            the face as it rises (the ring under the line), else starts there, kept between the line's lowest and
 *            highest points (the first course flush with the bottom, the last with the top), and never apart in height
 *            from the ring two before it within a depth of it seen from above when the ring between stands at another
 *            radius; a ring never reaches past the axis (an outer face's radius is at least the piece's depth);
 *   rings    a regular polygon of facets about the centre, its count the fewest dividing 24 that let one piece span
 *            a facet with the overlap past both corners (the face side's and the far side's), 24 with several pieces
 *            a facet where even that is too few; the face (`out`: the outer side, the pieces' fronts looking out;
 *            `in`: the inner side, fronts looking in) on the line's radius; every other ring turned by about half a
 *            facet in 15° steps (none where half a facet is under 15°), so facet joints do not line up;
 *   planes   while TILE_GRID_ASSUMED.sameOverlapFlickers says one piece overlapped in one plane flickers: a ring over
 *            one of the same outline stands PROUD out of its plane, two at one height side by side twice PROUD apart,
 *            and within a ring every other piece PROUD higher (assemblyShell.ts layOutline);
 *   band     a ring of the band piece round each joint between rings at different heights, centred on the joint,
 *            sunk into the shell's face by its joint overlap (outside for face out, inside for face in); none where a
 *            ring over it overhangs it (nobody would see it);
 *   cap      the cap piece on the axis, sunk into the top ring by its course overlap; raised clear of the ring's top
 *            plane where TILE_GRID_ASSUMED.sharedPlaneFlickers says different pieces in one plane flicker.
 * Props only: a tile is refused by the expander before this runs (its facets turn in 15° steps).
 */
import type { AssemblyRevolve } from "../contracts/plan";
import { PLAN_LIMITS } from "../contracts/plan";
import { maxOf, minOf, pushAll } from "../util/lists";
import type { CopyContext } from "./assemblyCopies";
import { drawnSpan, num } from "./assemblyFrame";
import {
  courseOverlap,
  courseStep,
  facetsFor,
  layOutline,
  measured,
  PROUD,
  roundOutline,
  sharesPlane,
  type FaceSide,
  type Measured,
  type Stretch,
} from "./assemblyShell";
import { planeOffset } from "./fused";
import { JOINT } from "./jointsShape";
import type { ArrangePiece, PieceGroup, Placed, ShellPlace, XZ } from "./piece";

/**
 * What a shape helper reads beyond a copying operator's context: the flicker assumptions (util/tileGrid.ts), and the
 * part's group path (its band, cap and top are parts of their own under it).
 */
export interface ShellContext extends CopyContext {
  readonly overlapFlickers: boolean;
  readonly planeFlickers: boolean;
  readonly path: string;
}

/**
 * What a shape helper lays on its surface is not the surface: each band (one round each joint) and a cap are parts
 * (they must touch the rest), a top a surface of its own, each its own group under the part's path (`<path>/band/<k>`,
 * `/cap`, `/top`), so a seam check never reads the gaps between bands as the surface's.
 */
export function inGroup(
  a: readonly Placed[],
  c: ShellContext,
  what: "band" | "cap" | "top",
  k = 0,
): Placed[] {
  const path = what === "band" ? `${c.path}/band/${String(k)}` : `${c.path}/${what}`;
  const group: PieceGroup = { path, role: what === "top" ? "surface" : "part" };
  // (`k`: the band's joint, the course under it; the cap's or the top's course, the one it lies on)
  const shell: ShellPlace = { shell: c.seed, course: k, kind: what };
  return a.map((p) => ({ ...p, group, shell }));
}

/** A course's own pieces, stated as its shell's (Placed.shell): course `k` of the part's shell. */
export function inCourse(a: readonly Placed[], c: ShellContext, k: number): Placed[] {
  const shell: ShellPlace = { shell: c.seed, course: k, kind: "course" };
  return a.map((p) => ({ ...p, shell }));
}

/** The pieces a revolve names, already checked to be props. */
export interface RevolvePieces {
  readonly piece: ArrangePiece;
  readonly cap?: ArrangePiece;
  readonly band?: ArrangePiece;
}

/** Points of a dome's or a bowl's quarter curve. */
const CURVE_STEPS = 24;
/** Points per tile along the line when it is walked for courses. */
const WALK_STEP = 0.01;
/** Two rings this near in radius and height (tiles; the slab's hundredth) are one ring. */
const SAME_RING = 0.01;

type RH = readonly [r: number, h: number];

/**
 * One ring as laid: its face radius, drawn bottom (and where the line put it, before a lift off a neighbour's plane),
 * facet count and first facet's bearing, and its plane parity.
 */
interface Ring {
  readonly r: number;
  readonly y: number;
  readonly laid: number;
  readonly lifted: boolean;
  readonly n: number;
  readonly from: number;
  readonly row: number;
}

/** The line a revolve follows: its profile, or its shape's; null when it is refused (c.refuse says why). */
function lineOf(part: AssemblyRevolve, c: CopyContext): RH[] | null {
  // (a word written that this shape does not read is said, never dropped)
  if (part.topRadius !== undefined && part.shape !== "cone")
    c.log.notes.push(`${c.label}: topRadius ${num(part.topRadius)} is not used: only a cone narrows to it`);
  if (part.profile !== undefined) {
    if (part.shape !== undefined) {
      c.refuse("it has both shape and profile", "give shape (with radius and height) or profile, not both");
      return null;
    }
    return part.profile.map(([r, h]) => [r, h] as const);
  }
  if (part.shape === undefined) {
    c.refuse(
      "it has neither shape nor profile",
      "give shape (dome, bowl, cone or cylinder) with radius and height, or profile [[radius, height], ...]",
    );
    return null;
  }
  const { radius: R, height: H } = part;
  if (R === undefined || H === undefined) {
    c.refuse(`a ${part.shape} needs radius and height`, "give radius and height (tiles)");
    return null;
  }
  const quarter = (f: (t: number) => RH): RH[] =>
    Array.from({ length: CURVE_STEPS + 1 }, (_, i) => f(((i / CURVE_STEPS) * Math.PI) / 2));
  switch (part.shape) {
    case "cylinder":
      return [
        [R, 0],
        [R, H],
      ];
    case "cone":
      return [
        [R, 0],
        [part.topRadius ?? 0, H],
      ];
    case "dome":
      return quarter((t) => [R * Math.cos(t), H * Math.sin(t)]);
    case "bowl":
      return quarter((t) => [R * Math.sin(t), H * (1 - Math.cos(t))]);
  }
}

/** The line walked in short steps (consecutive repeats left out). */
function walked(line: readonly RH[]): RH[] {
  const out: RH[] = [];
  for (let i = 0; i < line.length; i++) {
    const a = line[i] as RH;
    const b = line[i + 1];
    if (out.length === 0) out.push(a);
    if (b === undefined) break;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(d / WALK_STEP));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const p: RH = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const last = out[out.length - 1] as RH;
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-9) out.push(p);
    }
  }
  return out;
}

/**
 * The course points along the line (indices of `pts`): from its first point, each the farthest on that keeps every
 * point between within `up` in height and `across` in radius of the one before; the last point always. Then, where
 * two rings would still leave a gap seen from above at the worst bearing (`meets`: one's corner over the other's
 * facet), a point is added halfway between them.
 */
function coursePoints(
  pts: readonly RH[],
  up: number,
  across: number,
  meets: (a: RH, b: RH) => boolean,
): number[] {
  const out: number[] = [0];
  let i = 0;
  while (i < pts.length - 1) {
    const from = pts[i] as RH;
    let j = i;
    while (j + 1 < pts.length) {
      const q = pts[j + 1] as RH;
      if (Math.abs(q[1] - from[1]) > up + 1e-9 || Math.abs(q[0] - from[0]) > across + 1e-9) break;
      j++;
    }
    // (a step shorter than the walk's own: the line jumps further than a course may; take the next point)
    if (j === i) j = i + 1;
    out.push(j);
    i = j;
  }
  for (let k = 0; k + 1 < out.length && out.length < pts.length;) {
    const a = out[k] as number;
    const b = out[k + 1] as number;
    if (b - a > 1 && !meets(pts[a] as RH, pts[b] as RH)) out.splice(k + 1, 0, Math.floor((a + b) / 2));
    else k++;
  }
  return out;
}

/** The stretches of the walked line narrower than `depth` (by index), their heights and their least radius. */
function narrowStretches(
  pts: readonly RH[],
  depth: number,
): Array<{ i0: number; i1: number; from: number; to: number; r: number }> {
  const out: Array<{ i0: number; i1: number; from: number; to: number; r: number }> = [];
  let start = -1;
  pts.forEach(([r], i) => {
    const inside = r < depth;
    if (inside && start < 0) start = i;
    if ((!inside || i === pts.length - 1) && start >= 0) {
      const i1 = inside ? i : i - 1;
      const hs = pts.slice(start, i1 + 1).map((q) => q[1]);
      out.push({
        i0: start,
        i1,
        from: minOf(hs),
        to: maxOf(hs),
        r: minOf(pts.slice(start, i1 + 1).map((q) => q[0])),
      });
      start = -1;
    }
  });
  return out;
}

/** About half a facet in 15° steps: how far every other ring turns. */
const stagger = (n: number): number => 15 * Math.floor(180 / n / 15 + 1e-9);

/** The pieces of a `revolve` part; null when it is refused (c.refuse says why). */
export function revolvePieces(part: AssemblyRevolve, p: RevolvePieces, c: ShellContext): Placed[] | null {
  const line = lineOf(part, c);
  if (line === null) return null;
  const pts = walked(line);
  if (pts.length < 2) {
    c.refuse("its profile has no length", "give at least two different [radius, height] points");
    return null;
  }
  const m = measured(p.piece, c.snaps);
  const faceOut = (part.face ?? "out") === "out";
  const side: FaceSide = faceOut ? { line: "outer", front: "out" } : { line: "inner", front: "in" };
  const up = courseStep(m);
  const acrossOverlap = courseOverlap(m.depth);
  const reserve = c.overlapFlickers ? planeOffset(1, 1) : 0;
  const across = m.depth - acrossOverlap - reserve > 0.01 ? m.depth - acrossOverlap - reserve : m.depth / 2;
  const lo = minOf(pts.map((q) => q[1]));
  const hi = maxOf(pts.map((q) => q[1]));
  const base = part.base ?? 0;
  const centre: XZ = part.centre;
  // where each ring stands, each closed with the one before (see the header)
  const placed: Array<{ r: number; y: number }> = [];
  // (seen from above, two rings meet where the outer one's body at its corner reaches the inner one's face at its
  // facet's middle, less the overlap: a polygon's corner stands further out than its facets)
  const faceOf = (r0: number): number => (faceOut ? Math.max(r0, m.depth) : Math.max(r0, JOINT.touch));
  const meets = (a: RH, b: RH): boolean => {
    const [inner, outer] =
      faceOf(a[0]) <= faceOf(b[0]) ? [faceOf(a[0]), faceOf(b[0])] : [faceOf(b[0]), faceOf(a[0])];
    const n = facetsFor(m, faceOut ? outer : outer + m.depth, side);
    const outerFrom = (faceOut ? outer - m.depth : outer) / Math.cos(Math.PI / n);
    const innerTo = faceOut ? inner : inner + m.depth;
    return outerFrom <= innerTo - acrossOverlap + 1e-9;
  };
  // a ring narrower than the piece is deep would cross the axis: only the line's last ring into the axis (closing it)
  // may be drawn out to the piece's depth, and only where the line stays that narrow for no more than one course
  const key = c.keyOf(p.piece.variant.uuid);
  const narrow = narrowStretches(pts, m.depth);
  const tooNarrow = narrow.find((s) => s.to - s.from > up + 1e-9);
  if (tooNarrow !== undefined) {
    c.refuse(
      `${key} (${num(m.depth)} deep) is deeper than the radius between ${num(tooNarrow.from)} and ${num(tooNarrow.to)} high, where the radius falls to ${num(tooNarrow.r)}: rings of it there would cross the axis`,
      "use a thinner piece, or a larger radius: the radius may be under the piece's depth for one course at most",
    );
    return null;
  }
  // (of the points in one narrow stretch, one ring: its first where the stretch starts the line, else its last)
  const chosen = coursePoints(pts, up, across, meets).filter((i, _, all) => {
    const s = narrow.find((q) => i >= q.i0 && i <= q.i1);
    if (s === undefined) return true;
    const inS = all.filter((j) => j >= s.i0 && j <= s.i1);
    return s.i0 === 0 ? i === inS[0] : i === inS[inS.length - 1];
  });
  const points = chosen.map((i) => pts[i] as RH);
  for (const [k, [r0, h]] of points.entries()) {
    // (an outer face never reaches past the axis; an inner one keeps a hole no wider than a touch)
    const r = faceOf(r0);
    // its band ends at its point where the line runs away from the face as it rises (the ring under the line), else
    // starts there; within the line's height, and never apart from the ring before
    const [nr, nh] = points[k + 1] ?? points[k - 1] ?? [r0, h];
    const later = points[k + 1] !== undefined;
    const rising = (later ? nh - h : h - nh) >= 0;
    const inward = later ? nr < r0 : r0 < nr;
    const away = Math.abs(nr - r0) > 1e-9 && (faceOut ? inward === rising : inward !== rising);
    let y = hi - lo < m.height ? lo : Math.min(Math.max(away ? h - m.height : h, lo), hi - m.height);
    const prev = placed[placed.length - 1];
    if (prev !== undefined) y = Math.min(Math.max(y, prev.y - up), prev.y + up);
    // (nor from the ring two before it, within a depth of it seen from above, when the ring between stands at another
    // radius: then nothing stands in the slit between the two)
    const twoBack = placed[placed.length - 2];
    if (
      prev !== undefined &&
      twoBack !== undefined &&
      Math.abs(twoBack.r - r) < m.depth &&
      Math.abs(prev.r - twoBack.r) > JOINT.touch
    )
      y = Math.min(Math.max(y, twoBack.y - up), twoBack.y + up);
    // (a ring where one already stands adds nothing: a line that turns back to a radius it had, on a piece taller than
    // the turn, comes back to a ring it laid, its height held to the same bounds; to the hundredth a slab keeps)
    if (placed.some((g) => Math.abs(g.r - r) < SAME_RING && Math.abs(g.y - y) < SAME_RING)) continue;
    placed.push({ r, y });
  }
  // their facets, turns and planes
  const rings: Ring[] = [];
  for (const { r, y } of placed) {
    const prev = rings[rings.length - 1];
    const n = facetsFor(m, faceOut ? r : r + m.depth, side);
    const from = (rings.length % 2) * stagger(n);
    let row = 0;
    let lifted = false;
    if (prev !== undefined && c.overlapFlickers) {
      // one outline over the last: out of its plane; two at one height side by side: one lifted off the other's
      if (prev.n === n && prev.from === from && sharesPlane(prev.r, r)) row = 1 - prev.row;
      if (sharesPlane(prev.laid, y)) lifted = !prev.lifted;
    }
    // (twice PROUD: each ring's own pieces stand on two planes PROUD apart, assemblyShell.ts layOutline)
    rings.push({ r, laid: y, y: y + (lifted ? 2 * PROUD : 0), lifted, n, from, row });
  }
  // refused before a piece is made when the rings would take more than an assembly may hold
  const estimate = rings.reduce(
    (sum, g) =>
      sum +
      g.n *
        Math.max(1, Math.ceil((2 * Math.PI * (g.r + m.depth)) / g.n / Math.max(0.05, m.length - m.overlap))),
    0,
  );
  if (estimate > PLAN_LIMITS.piecesPerAssembly) {
    c.refuse(
      `it would make about ${String(estimate)} pieces, over ${String(PLAN_LIMITS.piecesPerAssembly)}`,
      "use a larger piece, or a smaller shape",
    );
    return null;
  }
  const top = rings.reduce((best, g) => (g.y > best.y ? g : best), rings[0] as Ring);
  // a cap sits on the top ring only where it spans the ring's opening and laps onto it
  let capped: Placed[] = [];
  if (p.cap !== undefined) {
    const cap = capOn(p.cap, top, m, faceOut, centre, base, c);
    if (cap === null) return null;
    capped = inGroup(cap, c, "cap", rings.indexOf(top));
  }
  // the shape's height as built, said where it is not the height written (a shape lower than one course of its piece)
  const built = maxOf(rings.map((g) => g.laid)) + m.height - minOf(rings.map((g) => g.laid));
  if (Math.abs(built - (hi - lo)) > JOINT.touch + JOINT.reading)
    c.log.notes.push(`${c.label}: height ${num(hi - lo)} → ${num(built)}, as rings of ${key} reach`);
  const out: Placed[] = [];
  rings.forEach((g, k) => pushAll(out, inCourse(ring(centre, g, m, side, base, c), c, k)));
  if (p.band !== undefined)
    pushAll(out, bands(rings, m, measured(p.band, c.snaps), centre, faceOut, base, c));
  pushAll(out, capped);
  return out;
}

/** One ring's pieces: its polygon of facets about the centre, the face on its radius. */
function ring(centre: XZ, g: Ring, m: Measured, side: FaceSide, base: number, c: ShellContext): Placed[] {
  const corners = roundOutline(centre, g.r, g.n, g.from);
  const stretches: Stretch[] = corners.map((a, i) => ({ a, b: corners[(i + 1) % corners.length] as XZ, m }));
  return layOutline(stretches, base + g.y, side, c.snaps, g.row, c.overlapFlickers);
}

/** A ring of the band piece round each joint between rings at different heights (see the header). */
function bands(
  rings: readonly Ring[],
  m: Measured,
  b: Measured,
  centre: XZ,
  faceOut: boolean,
  base: number,
  c: ShellContext,
): Placed[] {
  const out: Placed[] = [];
  const sink = courseOverlap(b.depth);
  // the band's inner side sunk into an outer face, its outer side into an inner face; its front out of the shell
  const side: FaceSide = faceOut ? { line: "inner", front: "out" } : { line: "outer", front: "in" };
  let last: { r: number; y: number; row: number } | null = null;
  for (let k = 0; k + 1 < rings.length; k++) {
    const a = rings[k] as Ring;
    const z = rings[k + 1] as Ring;
    if (Math.abs(a.y - z.y) < 3 * PROUD + 1e-9) continue;
    const [lower, upper] = a.y < z.y ? [a, z] : [z, a];
    const joint = (Math.min(lower.y + m.height, upper.y + m.height) + upper.y) / 2;
    const r = faceOut
      ? Math.max(a.r, z.r) + planeOffset(Math.max(a.row, z.row), 0) - sink
      : Math.min(a.r, z.r) + sink;
    const y = joint - b.height / 2;
    // (a band a ring over it overhangs, seen from above, is hidden under it: not laid; nobody would see it)
    const [from, to] = faceOut ? [r, r + b.depth] : [r - b.depth, r];
    const hidden = rings.some((g) => {
      const [g0, g1] = faceOut ? [g.r - m.depth, g.r] : [g.r, g.r + m.depth];
      const over = g.y >= y + b.height - JOINT.touch && g.y - (y + b.height) <= JOINT.slit;
      return over && g0 < to - JOINT.touch && g1 > from + JOINT.touch && (faceOut ? g.r > r : g.r < r);
    });
    if (hidden) continue;
    const row: number =
      last !== null && c.overlapFlickers && sharesPlane(last.r, r) && Math.abs(last.y - y) < b.height
        ? 1 - last.row
        : 0;
    const n = facetsFor(b, faceOut ? r + b.depth : r, side);
    const corners = roundOutline(centre, r, n, 0);
    const stretches: Stretch[] = corners.map((p, i) => ({
      a: p,
      b: corners[(i + 1) % corners.length] as XZ,
      m: b,
    }));
    pushAll(
      out,
      inGroup(layOutline(stretches, base + y, side, c.snaps, row, c.overlapFlickers), c, "band", k),
    );
    last = { r, y, row };
  }
  return out;
}

/** The cap on the axis, sunk into the top ring (see the header). */
function capOn(
  cap: ArrangePiece,
  top: Ring,
  m: Measured,
  faceOut: boolean,
  centre: XZ,
  base: number,
  c: ShellContext,
): Placed[] | null {
  const one: Placed = { piece: cap, x: 0, y: 0, z: 0, yaw: 0 };
  const [y0, y1] = drawnSpan([one], [0, 1, 0], c.snaps);
  // the top ring's opening: its inner side's distance from the axis at its corners (the widest), and the cap's reach
  const opening = Math.max(0, (faceOut ? top.r - m.depth : top.r) / Math.cos(Math.PI / top.n));
  const [x0, x1] = drawnSpan([one], [1, 0, 0], c.snaps);
  const [z0, z1] = drawnSpan([one], [0, 0, 1], c.snaps);
  const reach = Math.min(-x0, x1, -z0, z1);
  const lap = courseOverlap(m.depth);
  if (opening > 0 && reach < opening + lap) {
    c.refuse(
      `its cap ${c.keyOf(cap.variant.uuid)} (${num(2 * reach)} across) cannot close its top, which is open ${num(2 * opening)} across`,
      `bring the top in to the axis (a dome, a cone with no topRadius, or a profile ending at radius 0), use a cap piece at least ${num(2 * (opening + lap))} across, or leave cap out`,
    );
    return null;
  }
  const ringTop = top.y + m.height;
  let bottom = ringTop - courseOverlap(y1 - y0);
  // (its top in one plane with the ring's: different pieces there flicker while the game is taken to draw them so)
  if (c.planeFlickers && Math.abs(bottom + (y1 - y0) - ringTop) < 2 * PROUD) bottom += 3 * PROUD;
  return [{ piece: cap, x: centre[0], y: base + bottom - y0, z: centre[1], yaw: 0 }];
}
