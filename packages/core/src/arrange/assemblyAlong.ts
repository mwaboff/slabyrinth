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
 *                    in quarter-tile rises); the notes say which;
 *   open ends        each sinks `sink` into what it meets (props: default the joint overlap; tiles: whole grid steps,
 *                    default none, since tile runs meet end to end);
 *   facing           along (default): as laid; out or in: each piece's front (its own south) turned away from or toward
 *                    the middle of the path's points.
 */
import type { AssemblyAlong } from "../contracts/plan";
import { PLAN_LIMITS } from "../contracts/plan";
import { TILE_STEP_ACROSS, TILE_STEP_UP } from "../util/tileGrid";
import { rotateXZ } from "../util/turn";
import { pushAll } from "../util/lists";
import { run } from "./along";
import { varied, type CopyContext } from "./assemblyCopies";
import { colliderExtent, drawnExtent, jointOverlap, modulesIn, num, onQuarter } from "./assemblyFrame";
import { headingOf, polyline } from "./path";
import { lengthwise, snapYaw, type ArrangePiece, type Placed, type XZ } from "./piece";
import { transform } from "./transform";

type V3 = [number, number, number];

/** A measured slope within this of a stretch's is laid along its own slope (degrees). */
const SLOPE_MATCH = 5;

const DEG = 180 / Math.PI;

/** The pieces of an `along` part; null when it is refused (c.refuse says why). */
export function alongPieces(
  part: AssemblyAlong,
  piece: ArrangePiece,
  slope: ArrangePiece | undefined,
  c: CopyContext,
): Placed[] | null {
  const y0 = part.y ?? 0;
  const pts: V3[] = part.path.map((p) => (p.length === 3 ? [p[0], p[1], p[2]] : [p[0], y0, p[1]]));
  const closed = part.closed === true;
  if (closed && pts.length < 3) {
    c.refuse("a closed path needs at least three points", "add points, or leave closed out");
    return null;
  }
  const module = lengthwise(piece);
  const tile = piece.measures.kind === "tile";
  const len = colliderExtent(module, [1, 0, 0]);
  const drawn = drawnExtent(module, [1, 0, 0], c.snaps);
  const overlap = tile ? 0 : jointOverlap(module, [1, 0, 0], c.snaps);
  const stretches: Array<{ a: V3; b: V3 }> = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i] as V3;
    const b = pts[(i + 1) % pts.length] as V3;
    if (Math.hypot(b[0] - a[0], b[2] - a[2]) < 1e-9) {
      c.refuse(
        `stretch ${i + 1} (point ${i + 1} to ${((i + 1) % pts.length) + 1}) has no length across`,
        "pieces cannot tilt: build an upright run with stack, and leave repeated points out",
      );
      return null;
    }
    stretches.push({ a: [...a], b: [...b] });
  }
  if (!closed) sinkEnds(stretches, part.sink, tile, overlap);
  // refused before a piece is made when the path would take more than an assembly may hold
  const height = colliderExtent(module, [0, 1, 0]);
  const reach = Math.max(1e-3, Math.min(len, drawn) - overlap);
  const rise = Math.max(1e-3, height - (tile ? TILE_STEP_UP : overlap));
  const estimate = stretches.reduce((sum, s) => {
    const h = Math.hypot(s.b[0] - s.a[0], s.b[2] - s.a[2]);
    return sum + Math.max(Math.ceil(h / reach), Math.ceil(Math.abs(s.b[1] - s.a[1]) / rise)) + 2;
  }, 0);
  if (estimate > PLAN_LIMITS.piecesPerAssembly) {
    c.refuse(
      `its path takes about ${estimate} pieces, over ${PLAN_LIMITS.piecesPerAssembly}`,
      "use a longer piece, or a shorter path",
    );
    return null;
  }

  const out: Placed[] = [];
  // level stretches in a row are one run (its bends closed together); a rising stretch is laid alone
  let level: Array<{ a: V3; b: V3 }> = [];
  const flush = (): boolean => {
    if (level.length === 0) return true;
    const laid = tile
      ? tilesAlong(level, module, len, c)
      : propsAlong(level, module, len, drawn, overlap, closed && level.length === stretches.length);
    level = [];
    if (laid === null) return false;
    pushAll(out, laid);
    return true;
  };
  for (const [i, s] of stretches.entries()) {
    const flat = Math.abs(s.b[1] - s.a[1]) < 1e-9;
    const sameLevel = level.length === 0 || Math.abs((level[0] as { a: V3 }).a[1] - s.a[1]) < 1e-9;
    if (flat && sameLevel) {
      level.push(s);
      continue;
    }
    if (!flush()) return null;
    if (flat) {
      level.push(s);
      continue;
    }
    const laid = rising(s, i + 1, module, len, overlap, tile, slope, c);
    if (laid === null) return null;
    pushAll(out, laid);
  }
  if (!flush()) return null;
  return varied(facing(out, pts, part.face ?? "along"), part.vary, c.seed);
}

/** The open path's two ends pushed out by `sink` along their stretches (props: default the joint overlap). */
function sinkEnds(
  stretches: Array<{ a: V3; b: V3 }>,
  sink: number | undefined,
  tile: boolean,
  overlap: number,
): void {
  const by = tile ? Math.ceil((sink ?? 0) / TILE_STEP_ACROSS - 1e-9) * TILE_STEP_ACROSS : (sink ?? overlap);
  if (by <= 0) return;
  const push = (from: V3, to: V3): void => {
    const h = Math.hypot(to[0] - from[0], to[2] - from[2]);
    to[0] += ((to[0] - from[0]) / h) * by;
    to[2] += ((to[2] - from[2]) / h) * by;
  };
  const first = stretches[0];
  const last = stretches[stretches.length - 1];
  if (first) push(first.b, first.a);
  if (last) push(last.a, last.b);
}

/** Props along level stretches in a row: arrange/along.ts run, each module's pitch its drawn length less the overlap. */
function propsAlong(
  level: ReadonlyArray<{ a: V3; b: V3 }>,
  module: readonly Placed[],
  len: number,
  drawn: number,
  overlap: number,
  closed: boolean,
): Placed[] {
  const points: XZ[] = level.map((s) => [s.a[0], s.a[2]]);
  if (!closed) {
    const last = level[level.length - 1] as { b: V3 };
    points.push([last.b[0], last.b[2]]);
  }
  const share = len > 0 ? 1 - (drawn - overlap) / len : 0;
  const y = (level[0] as { a: V3 }).a[1];
  return [...transform(run(module, { path: polyline(points, closed), overlap: share }), { dy: y })];
}

/** Tiles along level stretches: east-west or north-south only, end to end at their module. */
function tilesAlong(
  level: ReadonlyArray<{ a: V3; b: V3 }>,
  module: readonly Placed[],
  len: number,
  c: CopyContext,
): Placed[] | null {
  const out: Placed[] = [];
  for (const s of level) {
    const dx = s.b[0] - s.a[0];
    const dz = s.b[2] - s.a[2];
    const heading = headingOf(dx, dz);
    if (!onQuarter(heading)) {
      c.refuse(
        `its tiles would lie along a stretch at ${num(snapYaw(heading))}° (from [${num(s.a[0])}, ${num(s.a[2])}]); a tile lies only east-west or north-south`,
        "use a prop of like shape for an along that turns off the quarter turns, or straighten the path",
      );
      return null;
    }
    const h = Math.hypot(dx, dz);
    const count = modulesIn(h, len);
    if (Math.abs(count * len - h) > 0.02)
      c.log.notes.push(
        `${c.label}: stretch ${num(h)} → ${num(count * len)}, the module of its tiles is ${num(len)}`,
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

/** One rising stretch: the slope piece along its own slope, else level pieces stepped with the joint overlap. */
function rising(
  s: { a: V3; b: V3 },
  index: number,
  module: readonly Placed[],
  len: number,
  overlap: number,
  tile: boolean,
  slope: ArrangePiece | undefined,
  c: CopyContext,
): Placed[] | null {
  const dx = s.b[0] - s.a[0];
  const dz = s.b[2] - s.a[2];
  const dy = s.b[1] - s.a[1];
  const h = Math.hypot(dx, dz);
  const heading = headingOf(dx, dz);
  const angle = Math.atan2(Math.abs(dy), h) * DEG;
  const slopeRise = slope === undefined ? undefined : c.snaps.snapshotOf(slope)?.ends?.slope;
  if (
    slope !== undefined &&
    slopeRise !== undefined &&
    Math.abs(Math.atan(Math.abs(slopeRise)) * DEG - angle) <= SLOPE_MATCH
  ) {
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
  if (tile && !onQuarter(heading)) {
    c.refuse(
      `its tiles would lie along a rising stretch at ${num(snapYaw(heading))}°; a tile lies only east-west or north-south`,
      "use a prop of like shape, or straighten the path",
    );
    return null;
  }
  const height = colliderExtent(module, [0, 1, 0]);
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
