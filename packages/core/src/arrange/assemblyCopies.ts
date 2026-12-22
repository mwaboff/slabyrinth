/**
 * The copying operators of an assembly (arrange/assembly.ts): `run` (copies along a step, by count or to fill a
 * length), `stack` (copies straight up, by count or to fill a height), `grid` (copies across x and z) and `ring`
 * (copies about a vertical line). Each takes its parts already expanded and returns the copies in the part's frame.
 *
 * End rules, the same for every operator (the design's §1.3, §1.6 rule 1, §1.7):
 *   props  a length or height is filled with the last copy pulled back flush with its end (the overlap grows, never a
 *          hole); a run whose copies would not touch (its step longer than a copy's drawn extent along it less the
 *          joint overlap) has its step shortened so they do, and says so, unless the part is meant apart or rests
 *          (an open part keeps its connection checks, so its copies are joined too);
 *   tiles  a step is the copy's module on the grid (its collider extent along the step, so neighbours touch), a rise
 *          its collider height on the quarter grid; a length or height is fitted to whole modules: the kit's own
 *          shorter piece of the same profile where the plan's pieces hold one, else the span changed to the nearest
 *          whole number of modules (a tie shorter); every change said. An open or apart part keeps its written step,
 *          on grid steps.
 * A ring's step is a multiple of 15°; a closed ring's count is raised until neighbours overlap by the joint overlap,
 * measured on their drawn extents.
 */
import type {
  AssemblyGrid,
  AssemblyPiece,
  AssemblyRing,
  AssemblyRun,
  AssemblyStack,
} from "../contracts/plan";
import { PLAN_LIMITS } from "../contracts/plan";
import { pushAll } from "../util/lists";
import { TILE_STEP_ACROSS, TILE_STEP_UP } from "../util/tileGrid";
import { rotateXZ } from "../util/turn";
import {
  colliderExtent,
  drawnExtent,
  holdsTile,
  isTile,
  jointOverlap,
  modulesIn,
  num,
  on15,
  type ExpandLog,
  type SnapshotPieces,
} from "./assemblyFrame";
import { JOINT } from "./jointsShape";
import { vary } from "./modifiers";
import { headingOf } from "./path";
import { centreOf, type GroupRole, type Placed } from "./piece";
import { transform } from "./transform";

type V3 = readonly [number, number, number];

/** What a copying operator needs from the expansion: measures, the log, its own name and seed, and a refusal. */
export interface CopyContext {
  readonly snaps: SnapshotPieces;
  readonly log: ExpandLog;
  /** The part as notes name it. */
  readonly label: string;
  /** Names every draw of the part's `vary` (the assembly and the part's path). */
  readonly seed: string;
  /** The role the part's pieces take (written, else the operator's default). */
  readonly role: GroupRole;
  readonly open: boolean;
  /** Every piece snapshot of the plan (a tile run's shorter piece of the same profile is looked up here). */
  readonly table: Readonly<Record<string, AssemblyPiece>>;
  /** Refuses the part (assembly_invalid): what is wrong, and the fix. */
  readonly refuse: (message: string, hint: string) => void;
  /**
   * Copy `k` of the operator's parts as one instance: a group a part below it carries is that copy's own (its path
   * gains the copy's index), so copies never join into one group across the operator (arrange/assembly.ts).
   */
  readonly copy: (child: readonly Placed[], k: number) => Placed[];
  /** The key of a piece (by uuid) in the part's assembly, as the notes name it. */
  readonly keyOf: (uuid: string) => string;
}

/** A tile part that keeps its written step (on grid steps) rather than its module. */
const tilesFree = (c: CopyContext): boolean => c.open || c.role === "apart";
/**
 * A prop part whose copies need not touch: one meant apart (the signed text's one exception), or dressing that rests
 * (it holds by resting, not on its neighbours). An open part keeps its connection checks, so its copies are joined.
 */
const propsFree = (c: CopyContext): boolean => c.role === "apart" || c.role === "rests";

const round9 = (v: number): number => Math.round(v * 1e9) / 1e9 + 0;
/** `v` on a grid of `step`, the nearest point, never zero when `v` is not. */
function gridStep(v: number, step: number): number {
  if (Math.abs(v) < 1e-9) return 0;
  const n = Math.round(v / step);
  return round9((n === 0 ? Math.sign(v) : n) * step);
}
const unitOf = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Too many pieces: refused before they are made. */
function overBudget(copies: number, child: readonly Placed[], c: CopyContext): boolean {
  if (copies * child.length <= PLAN_LIMITS.piecesPerAssembly) return false;
  c.refuse(
    `it makes ${copies} copies of ${child.length} piece(s), over ${PLAN_LIMITS.piecesPerAssembly} pieces`,
    "use fewer copies, or larger pieces",
  );
  return true;
}

/** A tile run's step: along its axis the copy's module (open or apart: the written step on grid steps). */
function tileStep(step: V3, child: readonly Placed[], c: CopyContext): V3 {
  const [sx, sy, sz] = step;
  const free = tilesFree(c);
  const along = (v: number, axis: V3, grid: number): number => {
    if (Math.abs(v) < 1e-9) return 0;
    if (free) return gridStep(v, grid);
    return round9(Math.sign(v) * colliderExtent(child, axis));
  };
  const flatX = Math.abs(sx) > 1e-9;
  const flatZ = Math.abs(sz) > 1e-9;
  const out: V3 =
    flatX && flatZ
      ? [gridStep(sx, TILE_STEP_ACROSS), gridStep(sy, TILE_STEP_UP), gridStep(sz, TILE_STEP_ACROSS)]
      : flatX || flatZ
        ? [
            along(sx, [1, 0, 0], TILE_STEP_ACROSS),
            gridStep(sy, TILE_STEP_UP),
            along(sz, [0, 0, 1], TILE_STEP_ACROSS),
          ]
        : [0, free ? gridStep(sy, TILE_STEP_UP) : riseOf(child, sy), 0];
  return out;
}

/** Says a tile step changed (written → laid). */
function noteStep(written: readonly number[], laid: readonly number[], c: CopyContext): void {
  if (laid.every((v, i) => Math.abs(v - (written[i] ?? 0)) <= 1e-9)) return;
  const list = (v: readonly number[]): string => `[${v.map(num).join(", ")}]`;
  c.log.notes.push(
    `${c.label}: step ${list(written)} → ${list(laid)}, ${tilesFree(c) ? "on the tile grid" : "the module of its tiles, so they touch"}`,
  );
}

/** A course of tiles' rise: its collider height, down to the quarter grid (so courses touch or overlap), at least a step. */
function riseOf(child: readonly Placed[], written: number): number {
  const h = colliderExtent(child, [0, 1, 0]);
  const down = Math.floor(h / TILE_STEP_UP + 1e-9) * TILE_STEP_UP;
  return round9(Math.sign(written || 1) * Math.max(TILE_STEP_UP, down));
}

/** A prop run's step, shortened where its copies would not touch. */
function touchingStep(step: V3, child: readonly Placed[], c: CopyContext): V3 {
  const len = Math.hypot(step[0], step[1], step[2]);
  const dir = unitOf(step);
  const reach = drawnExtent(child, dir, c.snaps) - jointOverlap(child, dir, c.snaps);
  if (reach <= 0 || len <= reach + 1e-9) return step;
  const k = reach / len;
  const out: V3 = [round9(step[0] * k), round9(step[1] * k), round9(step[2] * k)];
  c.log.notes.push(
    `${c.label}: step ${num(len)} → ${num(reach)}, so the copies touch (a copy reaches ${num(reach + jointOverlap(child, dir, c.snaps))} along it, overlap ${num(jointOverlap(child, dir, c.snaps))})`,
  );
  return out;
}

/** Offsets along a unit direction that fill `span` from the first copy's near side, the last flush with its end. */
function fillOffsets(span: number, size: number, pitch: number): number[] {
  if (pitch <= 0 || span <= size + 1e-9) return [0];
  const n = Math.ceil((span - size) / pitch - 1e-9) + 1;
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? span - size : i * pitch));
}

/**
 * The kit's own shorter piece of a tile's profile among the plan's pieces: same kit, a tile, the same collider height
 * and depth across the run, its length along it `rest` (to JOINT.touch). Null when the plan holds none.
 */
function shorterPiece(tile: Placed, along: "x" | "z", rest: number, c: CopyContext): AssemblyPiece | null {
  const own = c.snaps.snapshotOf(tile);
  if (own?.kit === undefined) return null;
  const quarter = Math.round(tile.yaw / 90) % 2 !== 0;
  const ownAlong = (along === "x") !== quarter ? "x" : "z";
  const ownAcross = ownAlong === "x" ? "z" : "x";
  for (const p of Object.values(c.table))
    if (
      p.id !== own.id &&
      p.kit === own.kit &&
      p.kind === "tile" &&
      Math.abs(p.size.y - own.size.y) <= JOINT.touch &&
      Math.abs(p.size[ownAcross] - own.size[ownAcross]) <= JOINT.touch &&
      Math.abs(p.size[ownAlong] - rest) <= JOINT.touch
    )
      return p;
  return null;
}

/** Copies of `child` moved by `offsets` along `dir`, each marked as its copy (`CopyContext.copy`). */
const copiesAlong = (
  child: readonly Placed[],
  dir: V3,
  offsets: readonly number[],
  c: CopyContext,
): Placed[] =>
  offsets.flatMap((t, k) => transform(c.copy(child, k), { dx: dir[0] * t, dy: dir[1] * t, dz: dir[2] * t }));

/**
 * Copies laid by copiesAlong with the flush joint stated (Placed.flush) when the last copy was pulled back (its offset
 * nearer the one before it than `pitch`): its pieces are the joint's pulled side, the copy before it the side it was
 * pulled onto, each piece with its place in its copy.
 */
function withFlush(
  laid: Placed[],
  size: number,
  offsets: readonly number[],
  pitch: number,
  c: CopyContext,
): Placed[] {
  const n = offsets.length;
  const last = offsets[n - 1];
  const before = offsets[n - 2];
  if (last === undefined || before === undefined || last - before >= pitch - 1e-9 || size === 0) return laid;
  return laid.map((p, i) => {
    const k = Math.floor(i / size);
    if (k < n - 2) return p;
    const side = { joint: c.seed, pulled: k === n - 1, index: i % size };
    return { ...p, flush: [...(p.flush ?? []), side] };
  });
}

/** The key (Assembly.pieces) of the first tile of `child`, as the notes name a module. */
const moduleKey = (child: readonly Placed[], c: CopyContext): string => {
  const tile = child.find(isTile);
  return tile ? c.keyOf(tile.piece.variant.uuid) : "its tiles";
};

/** A part's `vary`: props shifted and turned, tiles kept, both skipped. */
export function varied(a: Placed[], v: AssemblyRun["vary"], seed: string): Placed[] {
  if (v === undefined) return a;
  return [
    ...vary(a, {
      seed,
      along: v.shift ?? 0,
      across: v.shift ?? 0,
      yaw: v.turn ?? 0,
      empty: v.skip ?? 0,
      keep: isTile,
    }),
  ];
}

/** `run`: copies 0..n-1 moved by `step` each, by `count`, or filling `length` along the step. */
export function runCopies(part: AssemblyRun, child: readonly Placed[], c: CopyContext): Placed[] | null {
  const written: V3 = part.step;
  if (Math.hypot(written[0], written[1], written[2]) < 1e-9) {
    c.refuse("its step is zero", "give step the move from one copy to the next, e.g. [1, 0, 0]");
    return null;
  }
  if (part.count === undefined && part.length === undefined) {
    c.refuse(
      "it has neither count nor length",
      "give count (copies) or length (tiles to fill along the step)",
    );
    return null;
  }
  const tiles = holdsTile(child);
  // (one copy has no neighbour to touch)
  const alone = part.length === undefined && (part.count ?? 1) <= 1;
  const step = tiles
    ? tileStep(written, child, c)
    : propsFree(c) || alone
      ? written
      : touchingStep(written, child, c);
  if (tiles) noteStep(written, step, c);
  const pitch = Math.hypot(step[0], step[1], step[2]);
  const dir = unitOf(step);
  if (part.length === undefined) {
    const n = part.count ?? 1;
    if (overBudget(n, child, c)) return null;
    return varied(
      copiesAlong(
        child,
        dir,
        Array.from({ length: n }, (_, i) => i * pitch),
        c,
      ),
      part.vary,
      c.seed,
    );
  }
  const length = part.length;
  if (tiles && !tilesFree(c)) {
    // fitted to the module: whole copies, then the kit's shorter piece, else the length changed by under a module
    const whole = Math.floor(length / pitch + JOINT.touch / pitch);
    const rest = length - whole * pitch;
    const axis = Math.abs(dir[0]) > 0.5 ? "x" : Math.abs(dir[2]) > 0.5 ? "z" : null;
    const only = child.length === 1 ? child[0] : undefined;
    if (rest > JOINT.touch && whole >= 1 && axis !== null && only !== undefined && isTile(only)) {
      const short = shorterPiece(only, axis, rest, c);
      if (short !== null) {
        if (overBudget(whole + 1, child, c)) return null;
        const near = -colliderExtent(child, dir) / 2 + (only.x * dir[0] + only.z * dir[2]);
        const at = near + whole * pitch + rest / 2 - (only.x * dir[0] + only.z * dir[2]);
        const [lastOne] = c.copy([only], whole);
        const last: Placed = {
          ...(lastOne ?? only),
          piece: c.snaps.piece(short),
          x: only.x + dir[0] * at,
          z: only.z + dir[2] * at,
        };
        c.log.notes.push(`${c.label}: ends in ${c.keyOf(short.id)}, the kit's shorter piece.`);
        return varied(
          [
            ...copiesAlong(
              child,
              dir,
              Array.from({ length: whole }, (_, i) => i * pitch),
              c,
            ),
            last,
          ],
          part.vary,
          c.seed,
        );
      }
    }
    const n = modulesIn(length, pitch);
    if (Math.abs(n * pitch - length) > JOINT.touch)
      c.log.notes.push(
        `${c.label}: length ${num(length)} → ${num(n * pitch)} to fit the module of ${moduleKey(child, c)} (${num(pitch)}).`,
      );
    if (overBudget(n, child, c)) return null;
    return varied(
      copiesAlong(
        child,
        dir,
        Array.from({ length: n }, (_, i) => i * pitch),
        c,
      ),
      part.vary,
      c.seed,
    );
  }
  const size = tiles ? colliderExtent(child, dir) : drawnExtent(child, dir, c.snaps);
  const offsets = fillOffsets(length, size, pitch);
  if (overBudget(offsets.length, child, c)) return null;
  return varied(
    withFlush(copiesAlong(child, dir, offsets, c), child.length, offsets, pitch, c),
    part.vary,
    c.seed,
  );
}

/** `stack`: copies straight up by `rise`, by `count`, or filling `height` (the last course flush with the top). */
export function stackCopies(part: AssemblyStack, child: readonly Placed[], c: CopyContext): Placed[] | null {
  if (part.count === undefined && part.height === undefined) {
    c.refuse("it has neither count nor height", "give count (courses) or height (tiles to fill)");
    return null;
  }
  const tiles = holdsTile(child);
  let rise = part.rise;
  if (tiles) {
    rise = tilesFree(c) ? gridStep(part.rise, TILE_STEP_UP) : riseOf(child, part.rise);
    if (Math.abs(rise - part.rise) > 1e-9)
      c.log.notes.push(
        `${c.label}: rise ${num(part.rise)} → ${num(rise)}, ${tilesFree(c) ? "on the quarter-tile grid" : "the height of its tiles, so the courses touch"}`,
      );
  }
  const up: V3 = [0, 1, 0];
  let offsets: number[];
  if (part.height === undefined) offsets = Array.from({ length: part.count ?? 1 }, (_, i) => i * rise);
  else if (tiles && !tilesFree(c)) {
    const n = modulesIn(part.height, rise);
    if (Math.abs(n * rise - part.height) > JOINT.touch)
      c.log.notes.push(
        `${c.label}: height ${num(part.height)} → ${num(n * rise)} to fit the module of ${moduleKey(child, c)} (${num(rise)}).`,
      );
    offsets = Array.from({ length: n }, (_, i) => i * rise);
  } else
    offsets = fillOffsets(
      part.height,
      tiles ? colliderExtent(child, up) : drawnExtent(child, up, c.snaps),
      rise,
    );
  if (overBudget(offsets.length, child, c)) return null;
  return withFlush(copiesAlong(child, up, offsets, c), child.length, offsets, rise, c);
}

/** `grid`: counts[0] copies along x by step[0] times counts[1] along z by step[1]. */
export function gridCopies(part: AssemblyGrid, child: readonly Placed[], c: CopyContext): Placed[] | null {
  const [nx, nz] = part.counts;
  if (overBudget(nx * nz, child, c)) return null;
  let [sx, sz] = part.step;
  if (holdsTile(child)) {
    const fitted: [number, number] = [tileStep([sx, 0, 0], child, c)[0], tileStep([0, 0, sz], child, c)[2]];
    noteStep([sx, sz], fitted, c);
    [sx, sz] = fitted;
  }
  const out: Placed[] = [];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++)
      pushAll(out, transform(c.copy(child, j * nx + i), { dx: i * sx, dz: j * sz }));
  return varied(out, part.vary, c.seed);
}

/** Copy counts whose step round a circle is a multiple of 15° (the turns a piece has). */
const ROUND_COUNTS = [1, 2, 3, 4, 6, 8, 12, 24] as const;

/**
 * A ring's copies and the degrees between them, as written: `count` round, or `every` apart; null when refused.
 * `turning`: the copies turn with the ring, as a piece can: in steps of 15°.
 */
export function ringTurns(
  part: AssemblyRing,
  c: CopyContext,
  turning: boolean,
): { count: number; step: number } | null {
  if (part.count === undefined && part.every === undefined) {
    c.refuse(
      "it has neither count nor every",
      "give count (copies round) or every (degrees between copies, 15, 30, …)",
    );
    return null;
  }
  let step: number;
  let count: number;
  if (part.every !== undefined) {
    if (turning && !on15(part.every)) {
      c.refuse(
        `every ${num(part.every)}° is not a multiple of 15`,
        "a piece turns in 15° steps: use every 15, 30, 45, 60, 90, …",
      );
      return null;
    }
    step = part.every;
    const round = 360 / step;
    if (part.count === undefined && Math.abs(round - Math.round(round)) > 1e-9) {
      c.refuse(
        `every ${num(step)}° does not go round in whole copies`,
        "give count as well (an arc), or every 15, 30, 45, 60, 90, 120 or 180",
      );
      return null;
    }
    count = part.count ?? Math.round(round);
  } else {
    count = part.count ?? 1;
    step = 360 / count;
    if (turning && !on15(step)) {
      c.refuse(
        `${count} copies round are ${num(step)}° apart, not a multiple of 15`,
        `a piece turns in 15° steps: use count ${ROUND_COUNTS.join(", ")} round, or every with count for an arc`,
      );
      return null;
    }
  }
  return { count, step };
}

/**
 * `ring`: copies about the vertical line through `centre`, `every` degrees apart or `count` round. The parts as written
 * are the first copy; facing out, in or along the circle, they are first turned about their own footprint centre so
 * their front (the frame's south) faces that way at their bearing; keep only moves them.
 */
export function ringCopies(part: AssemblyRing, child: readonly Placed[], c: CopyContext): Placed[] | null {
  if (part.centre.length === 3) {
    c.refuse(
      "its centre has three numbers, and it goes round an upright line",
      "give centre [x, z], or axis x or z to go round a level line",
    );
    return null;
  }
  const turns = ringTurns(part, c, true);
  if (turns === null) return null;
  let { count, step } = turns;
  const [cx, cz] = part.centre;
  const [mx, mz] = centreOf(child);
  const radius = Math.hypot(mx - cx, mz - cz);
  const bearing = radius < 1e-9 ? 0 : headingOf(mx - cx, mz - cz);
  const face = part.face ?? "out";
  // the frame's front (its south) has heading 90; a turn t points it to 90 + t
  const turn0 = face === "out" ? bearing - 90 : face === "in" ? bearing + 90 : face === "along" ? bearing : 0;
  const first = turn0 === 0 ? [...child] : transform(child, { turn: turn0, about: [mx, mz] });
  if (part.closed === true) {
    if (
      part.count !== undefined &&
      part.every !== undefined &&
      Math.abs(part.count * part.every - 360) > 1e-9
    ) {
      c.refuse(
        "a closed ring goes all the way round, so count and every cannot both be given",
        "give count or every, not both",
      );
      return null;
    }
    const t = rotateXZ(1, 0, bearing + 90);
    const tangent: V3 = [t.x, 0, t.z];
    const width = drawnExtent(first, tangent, c.snaps);
    const reach = width - jointOverlap(first, tangent, c.snaps);
    const closes = (n: number): boolean =>
      radius < 1e-9 || 2 * radius * Math.sin(Math.PI / n) <= reach + 1e-9;
    const raised = ROUND_COUNTS.find((n) => n >= count && closes(n));
    const n = raised ?? 24;
    if (raised === undefined)
      c.log.notes.push(
        `${c.label}: closed needs more than 24 copies at radius ${num(radius)} (a copy is ${num(width)} wide): its joints stay open; use a wider piece or a smaller radius`,
      );
    if (n !== count) c.log.notes.push(`${c.label}: count ${count} → ${n}, so neighbours overlap`);
    count = n;
    step = 360 / n;
  }
  if (overBudget(count, child, c)) return null;
  const out: Placed[] = [];
  for (let k = 0; k < count; k++) {
    if (face === "keep") {
      const at = rotateXZ(mx - cx, mz - cz, k * step);
      pushAll(out, transform(c.copy(first, k), { dx: cx + at.x - mx, dz: cz + at.z - mz }));
    } else pushAll(out, transform(c.copy(first, k), { turn: k * step, about: [cx, cz] }));
  }
  return out;
}
