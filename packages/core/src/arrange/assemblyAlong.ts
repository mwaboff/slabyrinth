/**
 * `along` (arrange/assembly.ts): one piece end to end along a path of points, level ([x, z] at `y`) or rising
 * ([x, y, z]), open or closed (the design's §1.3, §1.6 rules 1 and 3, §1.7).
 *
 *   level stretches  props: modules end to end, each turned to its stretch, overlapping by the joint overlap, spread so
 *                    both ends are flush, the outside of each bend closed (arrange/along.ts run); tiles: only on
 *                    stretches running east-west or north-south, end to end at their module, a stretch fitted to whole
 *                    modules (a tie shorter, said);
 *   rising stretches pieces cannot tilt: the `slope` piece along its own measured slope where it is within 5° of the
 *                    stretch's, else level pieces stepped so each overlaps the one below by the joint overlap (tiles:
 *                    in quarter-tile rises); the notes say which. From generator 9 (`slopeLines`) props are one chain
 *                    over the rising stretches in a row, straight up too (arrange/assemblyChain.ts);
 *   curves           generator 9: an arc, or one smooth curve through the points, of props: one chain from end to end;
 *   open ends        each sinks `sink` into what it meets (props: default the joint overlap; tiles: whole grid steps,
 *                    default none, since tile runs meet end to end);
 *   facing           along (default): as laid; out or in: each piece's front (its own south) turned away from or toward
 *                    the middle of the path's points.
 */
import type { AssemblyAlong } from "../contracts/plan";
import { PLAN_LIMITS } from "../contracts/plan";
import { maxOf, minOf, pushAll } from "../util/lists";
import { TILE_STEP_ACROSS, TILE_STEP_UP } from "../util/tileGrid";
import { rotateXZ } from "../util/turn";
import { run } from "./along";
import { chainAlong, levelPiece, type Chain } from "./assemblyChain";
import { varied, type CopyContext } from "./assemblyCopies";
import { colliderExtent, drawnExtent, jointOverlap, modulesIn, num } from "./assemblyFrame";
import { arcLine, distance, drawnOut, smoothLine, type Line, type V3 as Point } from "./curve";
import { headingOf, polyline } from "./path";
import { lengthwise, snapYaw, type ArrangePiece, type Placed, type XZ } from "./piece";
import { transform } from "./transform";

type V3 = [number, number, number];
type Stretch = { a: V3; b: V3 };

/** A measured slope within this of a stretch's is laid along its own slope (degrees). */
const SLOPE_MATCH = 5;

const DEG = 180 / Math.PI;

/** How a part's path is laid, beside what it says. */
export interface AlongWay {
  /** Props are chained at any slope (switch `slopeLines`). */
  readonly slopes: boolean;
  /** A ring about a level line carries the path round: where each point goes, and the heading of the ring's plane. */
  readonly carried?: { readonly to: (p: Point) => Point; readonly heading: number };
}

/** The pieces of an `along` part; null when it is refused (c.refuse says why). */
export function alongPieces(
  part: AssemblyAlong,
  pieces: readonly ArrangePiece[],
  slope: ArrangePiece | undefined,
  c: CopyContext,
  way: AlongWay,
): Placed[] | null {
  const drawn = lineOf(part, c);
  const piece = pieces[0];
  if (drawn === null || piece === undefined) return null;
  const { closed, curved } = drawn;
  const pts = drawn.points.map((p): V3 => [...(way.carried?.to(p) ?? p)]);
  /** The middle of the pieces on the path, not the bottom of level ones: round a level line it is true all round. */
  const middle = drawn.upright || way.carried !== undefined;
  const tile = pieces.find((p) => p.measures.kind === "tile");
  if (tile !== undefined && (curved || pieces.length > 1)) {
    c.refuse(
      `${c.keyOf(tile.variant.uuid)} is a tile, and ${curved ? "a curve" : "a list of pieces"} is laid from props`,
      `Use a prop of the same shape (find_pieces like:${tile.variant.uuid.slice(0, 8)} kind:prop).`,
    );
    return null;
  }
  if (slope !== undefined && pieces.length > 1) {
    c.refuse("it gives a list of pieces and a slope piece", "leave slope out, or give one piece");
    return null;
  }
  const module = lengthwise(pieces.length > 1 ? levelPiece(pieces, c.snaps) : piece);
  const len = colliderExtent(module, [1, 0, 0]);
  const reach = drawnExtent(module, [1, 0, 0], c.snaps);
  const overlap = tile ? 0 : jointOverlap(module, [1, 0, 0], c.snaps);
  const stretches: Stretch[] = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i] as V3;
    const b = pts[(i + 1) % pts.length] as V3;
    if ((way.slopes ? distance(a, b) : level(a, b)) < 1e-9) {
      c.refuse(
        `stretch ${i + 1} (point ${i + 1} to ${((i + 1) % pts.length) + 1}) has no length${way.slopes ? "" : " across"}`,
        way.slopes
          ? "leave repeated points out"
          : "pieces cannot tilt: build an upright run with stack, and leave repeated points out",
      );
      return null;
    }
    stretches.push({ a: [...a], b: [...b] });
  }
  // which stretches are one run: level ones (their bends closed together), chained ones; any other is laid alone
  const flat = (s: Stretch): boolean => Math.abs(s.b[1] - s.a[1]) < 1e-9;
  const chained = (s: Stretch): boolean =>
    curved || (way.slopes && !tile && !flat(s) && !onSlope(s, slope, c));
  if (!closed) sinkEnds(stretches, part.sink, tile !== undefined, overlap, chained);
  // refused before a piece is made when the path would take more than an assembly may hold
  const estimate = way.slopes ? fewestAlong(stretches, pieces, slope, c) : piecesAlong(stretches, piece, c);
  if (estimate > PLAN_LIMITS.piecesPerAssembly) {
    c.refuse(
      `its path takes ${way.slopes ? "at least" : "about"} ${estimate} pieces, over ${PLAN_LIMITS.piecesPerAssembly}`,
      "use a longer piece, or a shorter path",
    );
    return null;
  }
  const runs: Array<{ how: "level" | "chain" | "alone"; first: number; of: Stretch[] }> = [];
  for (const [i, s] of stretches.entries()) {
    const how = chained(s) ? "chain" : flat(s) ? "level" : "alone";
    const last = runs[runs.length - 1];
    const joins = how === "chain" || (how === "level" && Math.abs((last?.of[0]?.a[1] ?? 0) - s.a[1]) < 1e-9);
    if (last?.how === how && joins) last.of.push(s);
    else runs.push({ how, first: i, of: [s] });
  }

  const out: Placed[] = [];
  for (const r of runs) {
    const whole = r.of.length === stretches.length;
    const beside = stretches[r.first - 1] ?? stretches[r.first + r.of.length];
    let laid: Placed[] | null;
    if (r.how === "chain") {
      const points = [(r.of[0] as Stretch).a, ...r.of.map((s) => s.b)];
      // (an end inside the path reaches into the run beside it, as an outer one sinks into what it meets)
      const inner = [r.first > 0 || closed, r.first + r.of.length < stretches.length || closed] as const;
      const line: Line =
        whole && closed
          ? { points: points.slice(0, -1), closed }
          : drawnOut({ points, closed: false }, inner[0] ? overlap : 0, inner[1] ? overlap : 0);
      const heading =
        beside && level(beside.a, beside.b) > 1e-9
          ? headingOf(beside.b[0] - beside.a[0], beside.b[2] - beside.a[2])
          : way.carried?.heading;
      const chain = chainAlong(
        line,
        pieces,
        { middle, ...(curved ? {} : { corners: inner }), ...(heading !== undefined ? { heading } : {}) },
        c.snaps,
      );
      laid = chain.pieces;
      c.log.notes.push(chainNote(chain, r, curved, c));
    } else if (r.how === "level")
      laid = tile
        ? tilesAlong(r.of, module, len, c)
        : propsAlong(
            r.of,
            module,
            len,
            reach,
            overlap,
            closed && whole,
            middle ? drawnExtent(module, [0, 1, 0], c.snaps) / 2 : 0,
          );
    else laid = rising(r.of[0] as Stretch, r.first + 1, module, len, overlap, tile !== undefined, slope, c);
    if (laid === null) return null;
    pushAll(out, laid);
  }
  // each section's place along the path, before any is skipped (a skipped one leaves its neighbours apart)
  const sections = out.map((p, index) => ({
    ...p,
    section: { path: c.seed, index, of: out.length, closed },
  }));
  return varied(facing(sections, pts, part.face ?? "along"), part.vary, c.seed);
}

/** The path as written: its points, or a curve's (`curved`; `upright`: an arc about a level line); null when refused. */
export function lineOf(
  part: Pick<AssemblyAlong, "path" | "y" | "closed" | "smooth">,
  c: CopyContext,
): (Line & { curved: boolean; upright: boolean }) | null {
  const no = (message: string, hint: string): null => {
    c.refuse(message, hint);
    return null;
  };
  const { path } = part;
  if (!Array.isArray(path)) {
    if (part.y !== undefined || part.closed !== undefined || part.smooth !== undefined)
      return no(
        "its path is an arc, which takes no y, closed or smooth",
        "the arc's centre [x, y, z] sets its height, and a full circle closes on itself",
      );
    const [from, to] = [path.from ?? 0, path.to ?? 360];
    if (to <= from || to > from + 360)
      return no(
        `its arc runs from ${num(from)} to ${num(to)}`,
        "to is above from, by at most 360: across the start write 300 to 420",
      );
    return { ...arcLine(path), curved: true, upright: path.axis !== "y" };
  }
  const y0 = part.y ?? 0;
  const points = path.map((p): Point => (p.length === 3 ? p : [p[0], y0, p[1]]));
  if (part.closed === true && points.length < 3)
    return no("a closed path needs at least three points", "add points, or leave closed out");
  if (part.smooth === true && points.length < 3)
    return no("a smooth curve needs at least three points", "add points, or leave smooth out");
  const line: Line = { points, closed: part.closed === true };
  const curved = part.smooth === true;
  return { ...(curved ? smoothLine(line) : line), curved, upright: false };
}

/**
 * The fewest pieces a path can take of those it may be laid from, were none to overlap the next: what is refused before
 * a piece is made would be refused once laid (arrange/assembly.ts counts what is).
 */
function fewestAlong(
  stretches: readonly Stretch[],
  pieces: readonly ArrangePiece[],
  slope: ArrangePiece | undefined,
  c: CopyContext,
): number {
  const sizeOf = (p: ArrangePiece): { long: number; tall: number } => {
    const m = lengthwise(p);
    const most = (d: Point): number =>
      Math.max(1e-3, colliderExtent(m, [...d]), drawnExtent(m, [...d], c.snaps));
    return { long: most([1, 0, 0]), tall: most([0, 1, 0]) };
  };
  const sizes = pieces.map(sizeOf);
  const own = slope && sizeOf(slope);
  const sum = stretches.reduce((sum, s) => {
    const h = level(s.a, s.b);
    if (own && onSlope(s, slope, c)) return sum + h / own.long;
    return sum + minOf(sizes.map((z) => Math.max(h / z.long, Math.abs(s.b[1] - s.a[1]) / z.tall)));
  }, 0);
  return Math.ceil(sum);
}

/** About how many pieces a path takes of one piece before generator 9 (an upper reading, for the limit). */
function piecesAlong(stretches: readonly Stretch[], piece: ArrangePiece, c: CopyContext): number {
  const module = lengthwise(piece);
  const tile = piece.measures.kind === "tile";
  const overlap = tile ? 0 : jointOverlap(module, [1, 0, 0], c.snaps);
  const reach = Math.max(
    1e-3,
    Math.min(colliderExtent(module, [1, 0, 0]), drawnExtent(module, [1, 0, 0], c.snaps)) - overlap,
  );
  const rise = Math.max(1e-3, colliderExtent(module, [0, 1, 0]) - (tile ? TILE_STEP_UP : overlap));
  return stretches.reduce((sum, s) => {
    const across = Math.ceil(level(s.a, s.b) / reach);
    return sum + Math.max(across, Math.ceil(Math.abs(s.b[1] - s.a[1]) / rise)) + 2;
  }, 0);
}

/** A line this many times as thick as its piece is across is said to be thick for it. */
const THICK_LINE = 2.5;

/** What the chain is made of and how thick it is, for the write result. */
function chainNote(
  { pieces, thick }: Chain,
  r: { first: number; of: readonly Stretch[] },
  curved: boolean,
  c: CopyContext,
): string {
  const counts = new Map<string, number>();
  for (const p of pieces) {
    const key = c.keyOf(p.piece.variant.uuid);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // (a piece's thickness as a line: the greater of its two shorter sides)
  const over = thick.filter((t, k) => {
    const { x = 0, y = 0, z = 0 } = pieces[k]?.piece.variant.geom.size ?? {};
    return t > THICK_LINE * ([x, y, z].sort((a, b) => a - b)[1] ?? 0);
  });
  const advice =
    over.length > 0
      ? `; up to ${num(maxOf(over))} thick, since none can tilt: a piece about as long as it is tall makes it thinner`
      : "";
  const of = [...counts].map(([key, k]) => `${String(k)} ${key}`).join(", ");
  const last = r.first + r.of.length;
  const what = curved
    ? "its curve"
    : last === r.first + 1
      ? `stretch ${String(last)}`
      : `stretches ${String(r.first + 1)} to ${String(last)}`;
  return `${c.label}: ${what} laid as a chain of level pieces, each overlapping the next: ${of}${advice}`;
}

/** How far apart two points are seen from above. */
const level = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[2] - a[2]);

/** The open path's two ends pushed out by `sink` along their stretches (props: default the joint overlap). */
function sinkEnds(
  stretches: Stretch[],
  sink: number | undefined,
  tile: boolean,
  overlap: number,
  chained: (s: Stretch) => boolean,
): void {
  const by = tile ? Math.ceil((sink ?? 0) / TILE_STEP_ACROSS - 1e-9) * TILE_STEP_ACROSS : (sink ?? overlap);
  if (by <= 0) return;
  const push = (s: Stretch, from: V3, to: V3): void => {
    const h = chained(s) ? distance(from, to) : level(from, to);
    if (h < 1e-9) return;
    if (chained(s)) to[1] += ((to[1] - from[1]) / h) * by;
    to[0] += ((to[0] - from[0]) / h) * by;
    to[2] += ((to[2] - from[2]) / h) * by;
  };
  const first = stretches[0];
  const last = stretches[stretches.length - 1];
  if (first) push(first, first.b, first.a);
  if (last) push(last, last.a, last.b);
}

/** Props along level stretches in a row: arrange/along.ts run, each module's pitch its drawn length less the overlap. */
function propsAlong(
  stretches: readonly Stretch[],
  module: readonly Placed[],
  len: number,
  drawn: number,
  overlap: number,
  closed: boolean,
  below: number,
): Placed[] {
  const points: XZ[] = stretches.map((s) => [s.a[0], s.a[2]]);
  if (!closed) {
    const last = stretches[stretches.length - 1] as { b: V3 };
    points.push([last.b[0], last.b[2]]);
  }
  const share = len > 0 ? 1 - (drawn - overlap) / len : 0;
  const y = (stretches[0] as { a: V3 }).a[1] - below;
  return [...transform(run(module, { path: polyline(points, closed), overlap: share }), { dy: y })];
}

/** Tiles along level stretches: east-west or north-south only, end to end at their module. */
function tilesAlong(
  stretches: readonly Stretch[],
  module: readonly Placed[],
  len: number,
  c: CopyContext,
): Placed[] | null {
  const out: Placed[] = [];
  for (const s of stretches) {
    const dx = s.b[0] - s.a[0];
    const dz = s.b[2] - s.a[2];
    // (a stretch off the quarter turns turns its tiles off them: the expander refuses the part, arrange/assembly.ts)
    const heading = headingOf(dx, dz);
    const h = Math.hypot(dx, dz);
    const count = modulesIn(h, len);
    if (Math.abs(count * len - h) > 0.02)
      c.log.notes.push(
        `${c.label}: length ${num(h)} → ${num(count * len)} to fit the module of ${c.keyOf((module[0] as Placed).piece.variant.uuid)} (${num(len)}).`,
      );
    for (let k = 0; k < count; k++) {
      const t = len / 2 + k * len;
      pushAll(
        out,
        transform(module, {
          turn: heading,
          dx: s.a[0] + (dx / h) * t,
          dy: s.a[1],
          dz: s.a[2] + (dz / h) * t,
        }),
      );
    }
  }
  return out;
}

/** Which way along its own x a piece's drawn top rises (+1, -1), from its measured ends; 0 when not measured. */
function risesToward(piece: ArrangePiece, c: CopyContext, yaw: number): number {
  const ends = c.snaps.snapshotOf(piece)?.ends;
  if (ends === undefined) return 0;
  // the module's local +x is the piece's own east at yaw 0, its own south at yaw 90
  const [hi, lo] = Math.round(yaw / 90) % 2 === 0 ? [ends.E?.hi, ends.W?.hi] : [ends.S?.hi, ends.N?.hi];
  if (hi === undefined || lo === undefined || Math.abs(hi - lo) < 1e-9) return 0;
  return hi > lo ? 1 : -1;
}

/** Whether the slope piece's own measured slope is the stretch's. */
function onSlope(s: Stretch, slope: ArrangePiece | undefined, c: CopyContext): boolean {
  const rise = slope === undefined ? undefined : c.snaps.snapshotOf(slope)?.ends?.slope;
  const angle = Math.atan2(Math.abs(s.b[1] - s.a[1]), level(s.a, s.b)) * DEG;
  return rise !== undefined && Math.abs(Math.atan(Math.abs(rise)) * DEG - angle) <= SLOPE_MATCH;
}

/** One rising stretch: the slope piece along its own slope, else level pieces stepped with the joint overlap. */
function rising(
  s: Stretch,
  index: number,
  module: readonly Placed[],
  len: number,
  overlap: number,
  tile: boolean,
  slope: ArrangePiece | undefined,
  c: CopyContext,
): Placed[] {
  const dx = s.b[0] - s.a[0];
  const dz = s.b[2] - s.a[2];
  const dy = s.b[1] - s.a[1];
  const h = Math.hypot(dx, dz);
  const heading = headingOf(dx, dz);
  if (slope !== undefined && onSlope(s, slope, c)) {
    const sm = lengthwise(slope);
    const sLen = colliderExtent(sm, [1, 0, 0]);
    const sOver = slope.measures.kind === "tile" ? 0 : jointOverlap(sm, [1, 0, 0], c.snaps);
    const toward = risesToward(slope, c, (sm[0] as Placed).yaw);
    // the piece's own rise must point up the stretch
    const turn = heading + (toward * Math.sign(dy) < 0 ? 180 : 0);
    const count = h <= sLen ? 1 : Math.ceil((h - sLen) / Math.max(1e-6, sLen - sOver) - 1e-9) + 1;
    const pitch = count > 1 ? (h - sLen) / (count - 1) : 0;
    const out: Placed[] = [];
    for (let k = 0; k < count; k++) {
      const t = count === 1 ? h / 2 : sLen / 2 + k * pitch;
      // the piece's bottom where the stretch is lowest under it
      const low = s.a[1] + ((dy >= 0 ? t - sLen / 2 : t + sLen / 2) * dy) / h;
      pushAll(out, transform(sm, { turn, dx: s.a[0] + (dx / h) * t, dy: low, dz: s.a[2] + (dz / h) * t }));
    }
    c.log.notes.push(`${c.label}: stretch ${index} rises on its slope piece along its own slope`);
    return out;
  }
  const height = colliderExtent(module, [0, 1, 0]);
  if (h < 1e-9) return uprightTiles(s, index, module, height, c);
  const maxRise = Math.max(tile ? TILE_STEP_UP : 1e-3, height - (tile ? TILE_STEP_UP : overlap));
  const step = Math.max(1e-6, len - overlap);
  let count = h <= len ? 1 : Math.ceil((h - len) / step - 1e-9) + 1;
  count = Math.max(count, Math.ceil(Math.abs(dy) / maxRise - 1e-9) + 1);
  // a stretch shorter than its pieces stands them over each other (pitch 0), each a step up
  const pitch = count > 1 ? Math.max(0, h - len) / (count - 1) : 0;
  const out: Placed[] = [];
  for (let k = 0; k < count; k++) {
    const t = count === 1 || h < len ? h / 2 : len / 2 + k * pitch;
    const raw = count > 1 ? (k * dy) / (count - 1) : 0;
    const up = tile ? Math.round(raw / TILE_STEP_UP) * TILE_STEP_UP : raw;
    pushAll(
      out,
      transform(module, {
        turn: heading,
        dx: s.a[0] + (dx / h) * t,
        dy: s.a[1] + up,
        dz: s.a[2] + (dz / h) * t,
      }),
    );
  }
  c.log.notes.push(
    `${c.label}: stretch ${index} rises ${num(dy)} in ${count} level pieces stepped ${num(count > 1 ? dy / (count - 1) : 0)}${slope !== undefined ? " (its slope piece's own slope is more than 5° off)" : ""}`,
  );
  return out;
}

/** Tiles straight up (generator 9): one on another at their height on the quarter grid, fitted to whole tiles. */
function uprightTiles(
  s: Stretch,
  index: number,
  module: readonly Placed[],
  height: number,
  c: CopyContext,
): Placed[] {
  const rise = Math.max(TILE_STEP_UP, Math.floor(height / TILE_STEP_UP + 1e-9) * TILE_STEP_UP);
  const count = modulesIn(Math.abs(s.b[1] - s.a[1]), rise);
  c.log.notes.push(`${c.label}: stretch ${index} stands ${count} tiles on each other, ${num(rise)} each`);
  return Array.from({ length: count }, (_, k) =>
    transform(module, { dx: s.a[0], dy: Math.min(s.a[1], s.b[1]) + k * rise, dz: s.a[2] }),
  ).flat();
}

/** Each piece's front turned away from (out) or toward (in) the middle of the path's points; along: as laid. */
function facing(a: Placed[], pts: readonly V3[], face: "out" | "in" | "along"): Placed[] {
  if (face === "along") return a;
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const mz = pts.reduce((s, p) => s + p[2], 0) / pts.length;
  return a.map((p) => {
    const front = rotateXZ(0, -1, p.yaw);
    const away = front.x * (p.x - mx) + front.z * (p.z - mz);
    return (face === "out") === away >= 0 ? p : { ...p, yaw: snapYaw(p.yaw + 180) };
  });
}
