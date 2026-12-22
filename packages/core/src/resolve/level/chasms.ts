/**
 * The chasm terrain op (part of step 4, terrain "over"): rifts, chasms and river channels cut into open floor.
 * Reads: the op (course, width, depth, floor, bridges), the cells' state and heights, the plan's own features (a
 * wandering channel keeps off them). Writes: cell heights, floors and flags along the cut, and its own record,
 * ChasmRecords: `channels` (the course of a long rift or river), `falls` and `upperReach` (a stepped river's falls,
 * pools and upper reaches) and `bridgeRequests` (the op's bridges, laid later by resolve/level/bridges.ts). Also the
 * river-course helpers that path ops share.
 */
import type { TerrainOp, Vec2 } from "../../contracts/plan";
import { PLAN_LIMITS } from "../../contracts/plan";
import type { ResolvedChannel, ResolvedFall } from "../../contracts/resolved";
import { CELL, CELL_FLAG } from "../../contracts/resolved";
import { featureInfo, rotatedSize } from "../../gen/catalog";
import { ValueNoise } from "../../gen/noise";
import { bandOffsets } from "../../gen/shapes";
import { elementSeed, subSeed } from "../../util/hash";
import { type ChasmGeometry, type ChasmSample, chasmGeometry, chasmSampleAt } from "../chasm";
import { type ChannelCell, type ReachPlan, planReaches } from "../falls";
import { materialOrdinal } from "../materials";
import { maxOf } from "../../util/lists";
import { STILL_WATER, crosses, riverCourse, riverMargins } from "../water";
import type { BridgeRequest } from "./bridges";
import type { ResolveGrid } from "./grid";

/** What the chasm ops leave for later stages. Written only here (applyChasm); everyone else reads it. */
export class ChasmRecords {
  /** Generator 3: the course of each long rift or river (ResolvedLevel.channels). */
  readonly channels: ResolvedChannel[] = [];
  /** Generator 3: the falls of stepped rivers (ResolvedLevel.falls). */
  readonly falls: ResolvedFall[] = [];
  /** The cells of a stepped river's upper reaches, which lie above the board's water plane (waterSurface.ts). */
  readonly upperReach = new Set<number>();
  /** The bridges the ops ask for, in op order: laid by the bridge pass after the area bridges. */
  readonly bridgeRequests: BridgeRequest[] = [];
  /** Generator 9: the banks those bridges stand on, which the board's ragged outline leaves (stepOutline). */
  readonly landings = new Set<number>();
}

/** Generator 3: a long rift or river strays from the line between its ends by about this share of its length. */
const WANDER_SHARE = 0.2;
/** Samples (half a cell each) of the pool at the foot of a fall. */
const POOL_LENGTH = 7;
/** A pool is cut only into ground at most this far (a tile) above its level. */
const POOL_MAX_BANK_Q = 4;

/**
 * A river's inner points are drawn off the border, but never onto higher ground than the plan put them on (a brook at
 * the foot of a terrace stays at its foot): a moved point that would climb goes back where it was drawn.
 */
function keepOffHighGround(work: ResolveGrid, drawn: readonly Vec2[], course: Vec2[]): Vec2[] {
  const hAt = (p: Vec2): number => {
    const i = work.idx(Math.round(p[0]), Math.round(p[1]));
    return i < 0 ? 0 : (work.height[i] as number);
  };
  const original = new Set(drawn.map(cellKey));
  const offset = startAdded(drawn, course);
  return course.map((p, k) => {
    const d = drawn[k - offset];
    if (!d || original.has(cellKey(p))) return p;
    return hAt(p) > hAt(d) ? ([d[0], d[1]] as Vec2) : p;
  });
}

const cellKey = (p: Vec2): string => `${p[0]},${p[1]}`;

/** How many points a course has before the first drawn one (1 or 0): the others line up, as only its ends are added to. */
const startAdded = (drawn: readonly Vec2[], course: readonly Vec2[]): number =>
  course.length > drawn.length && !drawn.some((d) => cellKey(d) === cellKey(course[0] as Vec2)) ? 1 : 0;

/** The level's cells as a box (inclusive), for courses that run to the board edge. */
const boardBox = (work: ResolveGrid): { x0: number; y0: number; x1: number; y1: number } => ({
  x0: work.bx,
  y0: work.by,
  x1: work.bx + work.w - 1,
  y1: work.by + work.h - 1,
});

/** A drawn point whose nearest water lies this many cells away or more is told of. */
const MOVED = 3;
/** At most this many such points are named. */
const MOVED_NAMED = 4;

/**
 * The course water drawn as a line is laid on: a river's crosses the map from one board edge to another, off the border
 * in between (generator 2; still water keeps its course). Generator 9 (`waterAsDrawn`): one that does not cross the map
 * is laid as drawn (`asDrawn`: nor does it wander), and one laid elsewhere than drawn says where (`tellMoved`).
 */
export function waterCourse(
  work: ResolveGrid,
  op: { readonly id: string; readonly width: number },
  drawn: readonly Vec2[],
): { readonly course: readonly Vec2[]; readonly asDrawn: boolean } {
  if (!work.profile.riverCourses || STILL_WATER.test(op.id)) return { course: drawn, asDrawn: false };
  const box = boardBox(work);
  if (work.profile.waterAsDrawn && !crosses(drawn, box, op.width)) return { course: drawn, asDrawn: true };
  return { course: keepOffHighGround(work, drawn, riverCourse(drawn, box, op.width)), asDrawn: false };
}

/**
 * Generator 9 (`waterAsDrawn`): says where the water `laid` of a river lies, when that is not where it was `drawn`: the
 * drawn points it misses with the water nearest them, and how far it runs on past its drawn ends (`waterCourse`). Only
 * open ground is judged: no water is laid in the rock between and round the rooms, wherever a river is drawn through it.
 */
export function tellMoved(
  work: ResolveGrid,
  op: { readonly id: string; readonly width: number },
  drawn: readonly Vec2[],
  course: readonly Vec2[],
  laid: Iterable<number>,
  path: string,
): void {
  if (!work.profile.waterAsDrawn || course === drawn) return;
  const water = [...laid]
    .filter((i) => ((work.flags[i] as number) & CELL_FLAG.WATER) !== 0)
    .map((i) => work.cellXY(i));
  if (water.length === 0) return;
  const far = (a: Vec2, b: Vec2): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
  const words = (p: Vec2): string => `[${cellKey(p)}]`;
  const off = (a: Vec2, b: Vec2): number => (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]);
  const nearest = (from: Vec2): Vec2 => water.reduce((a, b) => (off(from, b) < off(from, a) ? b : a));
  const open = (p: Vec2): boolean => {
    const i = work.idx(p[0], p[1]);
    return i >= 0 && work.state[i] === CELL.OPEN && work.objectAt(i) === null;
  };
  const missed = drawn
    .filter(open)
    .map((from) => ({ from, to: nearest(from) }))
    .filter(({ from, to }) => far(from, to) >= MOVED);
  /** The water past a drawn end: nearest where the open ground from there toward the course's own end stops. */
  const past = (from: Vec2, end: Vec2): Array<{ readonly to: Vec2 }> => {
    const n = far(from, end);
    let last = from;
    for (let k = 0; k <= n; k++) {
      const [dx, dy] = [((end[0] - from[0]) * k) / n, ((end[1] - from[1]) * k) / n];
      const p: Vec2 = [Math.round(from[0] + dx), Math.round(from[1] + dy)];
      if (!open(p)) break;
      last = p;
    }
    const to = nearest(last);
    return far(from, to) >= MOVED && off(to, last) < off(from, last) ? [{ to }] : [];
  };
  const offset = startAdded(drawn, course);
  const onward = [
    ...(offset > 0 ? past(drawn[0] as Vec2, course[0] as Vec2) : []),
    ...(course.length > drawn.length + offset ? past(drawn.at(-1) as Vec2, course.at(-1) as Vec2) : []),
  ];
  const cell = (missed[0] ?? onward[0])?.to;
  if (cell === undefined) return;
  const { x, y } = riverMargins(boardBox(work), op.width);
  const within = x === y ? String(x) : `${String(x)} (W, E) or ${String(y)} (N, S)`;
  const named = missed
    .slice(0, MOVED_NAMED)
    .map(({ from, to }) => `nearest ${words(from)} is at ${words(to)}`);
  const rest = missed.length > MOVED_NAMED ? `, and ${String(missed.length - MOVED_NAMED)} more points lie off it` : ""; // prettier-ignore
  const says = [
    ...(missed.length > 0
      ? [
          `the water ${named.join(", ")}${rest} (up to ${String(maxOf(missed.map((m) => far(m.from, m.to))))} cells away: a river winds across the map and keeps off its edges between its ends)`,
        ]
      : []),
    ...(onward.length > 0
      ? [
          `it runs on past its drawn ${onward.length > 1 ? "ends" : "end"} to ${onward.map((e) => words(e.to)).join(" and ")}`,
        ]
      : []),
  ];
  work.issue("info", "feature_moved", `"${op.id}" is not laid as drawn: ${says.join("; ")}.`, {
    path,
    elementId: op.id,
    cell,
    hint: `Fine for a river that crosses the map; a chasm's meander 0 keeps it from winding. Water along an edge stays as drawn when its points keep within ${within} cells of that edge, or when both its ends lie on one edge${onward.length > 0 ? "; water that ends inside the map does with pond or lake in its id" : ""}.`,
  });
}

/**
 * Chasm op (§2.5): cuts open floor cells `depth` tiles down along a meandering course, optionally changes the
 * bottom's material, and queues its bridges for the bridge pass.
 */
export function applyChasm(
  work: ResolveGrid,
  op: Extract<TerrainOp, { op: "chasm" }>,
  path: string,
  out: ChasmRecords,
): void {
  const seed = elementSeed(work.plan.seed, op.id, op.seed);
  const clip = work.rasterClip();
  const wet = op.floor === "water_shallow" || op.floor === "water_deep";
  const { course, asDrawn } = wet ? waterCourse(work, op, op.points) : { course: op.points, asDrawn: false };
  const wander = work.profile.wanderingChannels;
  // generator 3: a long rift, chasm or river strays visibly from the line between its ends (a fifth of its length)
  const geo = chasmGeometry(
    course,
    op.width,
    op.meander ?? 0.5,
    seed,
    {
      x0: clip.x0,
      y0: clip.y0,
      x1: clip.x1,
      y1: clip.y1,
    },
    {
      whole: work.profile.courseWhole,
      ...(wander && op.meander !== 0 && !STILL_WATER.test(op.id)
        ? { wander: asDrawn ? 0 : WANDER_SHARE, avoid: explicitFeatureCells(work) }
        : {}),
    },
  );
  if (wander && geo.samples.length > 16 && !STILL_WATER.test(op.id))
    out.channels.push({
      id: op.id,
      kind: wet ? "river" : "rift",
      centre: geo.samples.filter((_, k) => k % 2 === 0).map((s) => [s.x, s.y] as Vec2),
      widths: geo.widths.filter((_, k) => k % 2 === 0).map((w) => Math.round(w * 10) / 10),
    });
  // a water channel needs room for TaleSpire's board-wide water plane (an imprecise slider): a tile deep leaves half
  // a tile between "bed covered" and "banks flooded"
  const depthQ = Math.round((wet ? Math.max(1, op.depth ?? 1) : (op.depth ?? 3)) * 4);
  if (wet && op.depth !== undefined && op.depth < 1)
    work.issue(
      "warning",
      "water_level",
      `chasm "${op.id}" is a water channel only ${op.depth} deep; it is cut 1 tile deep`,
      {
        path,
        elementId: op.id,
        hint: "water in TaleSpire is a board-wide plane: a channel at least 1 tile deep keeps it in the channel and off the banks",
      },
    );
  const cut = new Set<number>();
  let outside = 0;
  // ledges part-way down (deep chasms): rim cells where a noise field is high stop at about half depth, keeping the
  // ground they were cut from, so the walls step down in places instead of dropping sheer everywhere
  const geoSet = new Set(geo.cells.map(([x, y]) => `${x},${y}`));
  const shelfNoise = new ValueNoise(subSeed(seed, "shelf"));
  const shelfQ = depthQ >= 8 ? 2 * Math.round(depthQ / 4) : 0;
  // generator 3: a river runs at one level. Its bed follows the channel's low side (a lower quartile of the ground it
  // crosses), so a bank it clips on a terrace is cut down to that bed instead of raising the board-wide water surface
  let lowSide = Infinity;
  // a river that drops 2 tiles or more is split into reaches at different levels with a fall between them
  let reaches: ReachPlan | null = null;
  if (wet && wander && !STILL_WATER.test(op.id)) {
    const grounds: number[] = [];
    const chan: ChannelCell[] = [];
    for (const [x, y] of geo.cells) {
      const i = work.idx(x, y);
      if (i >= 0 && work.state[i] === CELL.OPEN) {
        grounds.push(work.height[i] as number);
        chan.push({ i, x, y });
      }
    }
    grounds.sort((m, n) => m - n);
    if (grounds.length > 0) lowSide = grounds[Math.floor((grounds.length - 1) * 0.25)] as number;
    reaches = planReaches(geo.samples, chan, geo.widths, (x, y) => {
      const i = work.idx(x, y);
      return i >= 0 && work.state[i] === CELL.OPEN ? (work.height[i] as number) : null;
    });
  }
  const isRim = (x: number, y: number): boolean =>
    [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ].some(([nx, ny]) => !geoSet.has(`${nx},${ny}`));
  const wantsShelf = (x: number, y: number): boolean =>
    shelfQ > 0 && isRim(x, y) && shelfNoise.sample(x / 3, y / 3) > 0.62;
  // generator 4: the shelves leave the channel's floor whole (`channelFloorWhole`)
  const shelves = work.profile.channelFloorWhole ? wholeFloorShelves(work, geo.cells, wantsShelf) : null;
  for (const [x, y] of geo.cells) {
    const i = work.idx(x, y);
    if (i < 0) {
      outside++;
      continue;
    }
    if (!work.reshapable(i)) continue;
    const cur = work.height[i] as number;
    if (shelves ? shelves.has(i) : wantsShelf(x, y)) {
      work.height[i] = Math.max(PLAN_LIMITS.minHeight * 4, cur - shelfQ);
      cut.add(i);
      continue;
    }
    const level = reaches ? (reaches.low[reaches.reachOf.get(i) ?? 0] ?? lowSide) : lowSide;
    work.height[i] = Math.max(PLAN_LIMITS.minHeight * 4, Math.min(cur, level) - depthQ);
    if (reaches && (reaches.reachOf.get(i) ?? 0) < reaches.low.length - 1) out.upperReach.add(i);
    if (op.floor === "none") {
      work.flags[i] = ((work.flags[i] as number) | CELL_FLAG.NO_FLOOR) & ~(CELL_FLAG.WATER | CELL_FLAG.PATH);
      work.mat[i] = 0;
    } else if (op.floor !== undefined) {
      work.setMaterial(i, op.floor);
      work.flags[i] = (work.flags[i] as number) & ~(CELL_FLAG.NO_FLOOR | CELL_FLAG.PATH);
    }
    cut.add(i);
  }
  if (cut.size === 0) {
    work.issue(
      "warning",
      "no_effect",
      `chasm "${op.id}" cut nothing: its course crosses no open floor${outside > 0 ? " inside the level" : ""}`,
      {
        path,
        elementId: op.id,
        hint: "run it through an area (a chasm only cuts floor that an area or ground has opened); list it in the level's terrain, which is applied after the areas",
      },
    );
    return;
  }
  if (wet) tellMoved(work, op, op.points, course, cut, path);
  (op.bridges ?? []).forEach((b, k) => {
    const bid = `${op.id}~b${k + 1}`;
    const s = chasmSampleAt(geo, b.at ?? 0.5);
    if (!s) return;
    const spanOf = (at: ChasmSample): BridgeSpanCells => spanAcross(work, cut, at, b.width ?? 2, wander);
    const { cells, vertical } =
      (work.profile.bridgeFindsBanks ? spanWithBanks(work, geo.samples, s, spanOf, out.landings) : null) ??
      spanOf(s);
    if (cells.length === 0) {
      work.issue(
        "warning",
        "no_effect",
        `bridge ${k + 1} of chasm "${op.id}" found no chasm cell to span at at=${b.at ?? 0.5}`,
        {
          path: `${path}/bridges/${k}`,
          elementId: op.id,
          hint: "move it (at 0..1 along the chasm) to where the chasm crosses open floor",
        },
      );
      return;
    }
    out.bridgeRequests.push({
      id: bid,
      elementId: op.id,
      path: `${path}/bridges/${k}`,
      cells: [...new Set(cells)].sort((a, c) => a - c),
      floorMat: materialOrdinal(b.floor ?? "flagstone"),
      deck: null,
      railing: b.railing === "none" ? null : b.railing,
      broken: [],
      crumble: b.crumble ?? 0,
      seed: subSeed(seed, `bridge${k}`),
      axis: vertical ? "v" : "h",
      ...(b.span !== undefined ? { span: b.span } : {}),
      ...(b.arch !== undefined ? { arch: b.arch } : {}),
    });
  });
  if (reaches) cutFalls(work, op, geo, reaches, geoSet, depthQ, out);
}

/** The cut cells a chasm's bridge spans, and whether it runs N-S. */
interface BridgeSpanCells {
  readonly cells: number[];
  readonly vertical: boolean;
}

/** The cells a bridge spans at a sample of the course: square across the cut, N–S where it runs mostly E–W, else E–W. */
function spanAcross(
  work: ResolveGrid,
  cut: ReadonlySet<number>,
  s: ChasmSample,
  width: number,
  shortest: boolean,
): BridgeSpanCells {
  let vertical = Math.abs(s.tx) >= Math.abs(s.ty);
  const px = Math.floor(s.x);
  const py = Math.floor(s.y);
  if (shortest) {
    // generator 3: a bridge takes the shortest span across the cut, square to the channel there (a wandering rift
    // can run either way at its sample): measure the cut cells in a line along each axis through the sample
    const spanAlong = (vert: boolean): number => {
      let n = 0;
      for (const dir of [-1, 1])
        for (let step = 0; step < 64; step++) {
          const i = work.idx(vert ? px : px + dir * (step + 1), vert ? py + dir * (step + 1) : py);
          if (i < 0 || !cut.has(i)) break;
          n++;
        }
      return n;
    };
    const sv = spanAlong(true);
    const sh = spanAlong(false);
    if (sv !== sh) vertical = sv < sh;
  }
  const [lo, hi] = bandOffsets(width);
  const cells: number[] = [];
  for (let o = lo; o <= hi; o++) {
    const sx = vertical ? px + o : px;
    const sy = vertical ? py : py + o;
    const start = work.idx(sx, sy);
    if (start < 0 || !cut.has(start)) continue;
    cells.push(start);
    for (const dir of [-1, 1]) {
      for (let step = 1; step < 64; step++) {
        const i = work.idx(vertical ? sx : sx + dir * step, vertical ? sy + dir * step : sy);
        if (i < 0 || !cut.has(i)) break;
        cells.push(i);
      }
    }
  }
  return { cells, vertical };
}

/** A bridge moves at most this many samples (half a cell each) along the chasm to stand on both banks. */
const BRIDGE_REACH = 16;

/** The board's ragged outline leaves this many cells of the bank at each end of a bridge. */
const LANDING = 2;

/**
 * Generator 9 (`bridgeFindsBanks`): the span nearest the asked sample with floor beyond both its ends (a brook along the
 * map's edge has no far bank here and there), its banks kept (`landings`); null when there is none within reach.
 */
function spanWithBanks(
  work: ResolveGrid,
  samples: readonly ChasmSample[],
  asked: ChasmSample,
  spanOf: (at: ChasmSample) => BridgeSpanCells,
  landings: Set<number>,
): BridgeSpanCells | null {
  /** The floor `on` cells beyond the end of a span toward `d` (its farthest row, as the bridge pass asks: endOk). */
  const bank = ({ cells, vertical }: BridgeSpanCells, d: -1 | 1, on: number): number[] => {
    const along = (i: number): number => d * work.cellXY(i)[vertical ? 1 : 0];
    const end = maxOf(cells.map(along));
    const beyond = (i: number, n: number): number => {
      const [x, y] = work.cellXY(i);
      return vertical ? work.idx(x, y + d * n) : work.idx(x + d * n, y);
    };
    return cells
      .filter((i) => along(i) === end && work.isFloor(beyond(i, 1)))
      .map((i) => beyond(i, on))
      .filter((j) => work.isFloor(j));
  };
  const k0 = samples.indexOf(asked);
  for (let off = 0; off <= BRIDGE_REACH; off++)
    for (const k of off === 0 ? [k0] : [k0 - off, k0 + off]) {
      const s = samples[k];
      const span = s && spanOf(s);
      if (!span || bank(span, -1, 1).length === 0 || bank(span, 1, 1).length === 0) continue;
      for (const d of [-1, 1] as const)
        for (let on = 1; on <= LANDING; on++) for (const j of bank(span, d, on)) landings.add(j);
      return span;
    }
  return null;
}

/**
 * Generator 4 (`channelFloorWhole`): the shelf cells of a chasm (rim cells cut only part-way down, which keep the ground
 * they were cut from) among those `wantsShelf` picks, in course order, each taken only if the cells cut to the full
 * depth (which carry the op's floor: lava, water, the pit) stay as many edge-connected bodies as before. At a neck one
 * or two cells wide every cell is a rim cell; without this a shelf there leaves the floor in two pits that touch only
 * at a corner, and the review sees a broken rift.
 */
function wholeFloorShelves(
  work: ResolveGrid,
  cells: ReadonlyArray<readonly [number, number]>,
  wantsShelf: (x: number, y: number) => boolean,
): Set<number> {
  const full = new Set<number>();
  for (const [x, y] of cells) {
    const i = work.idx(x, y);
    if (work.reshapable(i)) full.add(i);
  }
  const bodies = (): number => {
    const left = new Set(full);
    let n = 0;
    for (const start of full) {
      if (!left.delete(start)) continue;
      n++;
      const queue = [start];
      for (let q = 0; q < queue.length; q++) {
        const [x, y] = work.cellXY(queue[q] as number);
        for (const [nx, ny] of [
          [x + 1, y],
          [x - 1, y],
          [x, y + 1],
          [x, y - 1],
        ] as const) {
          const j = work.idx(nx, ny);
          if (j >= 0 && left.delete(j)) queue.push(j);
        }
      }
    }
    return n;
  };
  const before = bodies();
  const shelves = new Set<number>();
  for (const [x, y] of cells) {
    const i = work.idx(x, y);
    if (!full.has(i) || !wantsShelf(x, y)) continue;
    full.delete(i);
    if (bodies() > before) full.add(i);
    else shelves.add(i);
  }
  return shelves;
}

/** Cells under the plan's own features (with a one-cell margin): a wandering channel keeps off them when it can. */
function explicitFeatureCells(work: ResolveGrid): Set<string> {
  const out = new Set<string>();
  for (const f of work.level.features) {
    const [w, h] = rotatedSize(f.size ?? featureInfo(f.type).size, f.rot ?? 0);
    for (let y = f.at[1] - 1; y <= f.at[1] + h; y++)
      for (let x = f.at[0] - 1; x <= f.at[0] + w; x++) out.add(`${x},${y}`);
  }
  return out;
}

/**
 * Falls of a stepped river (generator 3): a pool wider than the channel at the foot of each, the fall recorded on
 * the resolved level (position, direction, width, surfaces and beds, lip and pool cells).
 */
function cutFalls(
  work: ResolveGrid,
  op: Extract<TerrainOp, { op: "chasm" }>,
  geo: ChasmGeometry,
  reaches: ReachPlan,
  geoSet: Set<string>,
  depthQ: number,
  out: ChasmRecords,
): void {
  const n = geo.samples.length;
  const nearBridge = new Set<number>();
  for (const req of out.bridgeRequests)
    if (req.elementId === op.id)
      for (const c of req.cells) {
        nearBridge.add(c);
        for (const j of work.neighbours4(c)) if (j >= 0) nearBridge.add(j);
      }
  const elev = work.level.elevation;
  reaches.falls.forEach((fall, f) => {
    const lowQ = reaches.low[f + 1] as number;
    const from = fall.boundary;
    const to = Math.min(n - 1, from + POOL_LENGTH);
    const pool = new Set<number>();
    for (const [i, fp] of reaches.flowOf)
      if (reaches.reachOf.get(i) === f + 1 && fp >= from && fp <= to) pool.add(i);
    for (let j = from; j <= to; j++) {
      const k = reaches.flow[j] as number;
      const s = geo.samples[k] as ChasmSample;
      // widest in the middle of the pool, a cell and a bit wider than the channel at least
      const mid = 1 - Math.abs(j - (from + to) / 2) / Math.max(1, (to - from) / 2);
      const hw = (geo.widths[k] as number) / 2 + 1 + 0.8 * mid;
      const r = Math.ceil(hw) + 1;
      for (let y = Math.floor(s.y) - r; y <= Math.floor(s.y) + r; y++)
        for (let x = Math.floor(s.x) - r; x <= Math.floor(s.x) + r; x++) {
          const dx = x + 0.5 - s.x;
          const dy = y + 0.5 - s.y;
          if (dx * dx + dy * dy > hw * hw || geoSet.has(`${x},${y}`)) continue;
          const i = work.idx(x, y);
          if (i < 0 || pool.has(i) || nearBridge.has(i) || !work.reshapable(i)) continue;
          const fl = work.flags[i] as number;
          if ((fl & (CELL_FLAG.NO_FLOOR | CELL_FLAG.WATER | CELL_FLAG.PATH | CELL_FLAG.BRIDGE)) !== 0)
            continue;
          if (work.inBuilding(i)) continue;
          const cur = work.height[i] as number;
          // a bank much higher than the pool would leave a tall bare face, and a pool must not eat into the bank of
          // another reach where the course doubles back: keep both
          if (cur - lowQ > POOL_MAX_BANK_Q) continue;
          if (work.neighbours4(i).some((j) => j >= 0 && (reaches.reachOf.get(j) ?? f + 1) !== f + 1))
            continue;
          work.height[i] = Math.max(PLAN_LIMITS.minHeight * 4, Math.min(cur, lowQ) - depthQ);
          if (op.floor !== undefined && op.floor !== "none") work.setMaterial(i, op.floor);
          work.flags[i] = (work.flags[i] as number) & ~(CELL_FLAG.NO_FLOOR | CELL_FLAG.PATH);
          pool.add(i);
        }
    }
    if (f + 1 < reaches.low.length - 1) for (const i of pool) out.upperReach.add(i);
    const upper = reaches.low[f] as number;
    out.falls.push({
      id: `${op.id}~fall${f + 1}`,
      river: op.id,
      at: fall.at,
      side: fall.side,
      width: fall.lip.length,
      top: elev + upper / 4,
      bottom: elev + lowQ / 4,
      bedTop: elev + (upper - depthQ) / 4 + 0.5,
      bedBottom: elev + (lowQ - depthQ) / 4 + 0.5,
      drop: (upper - lowQ) / 4,
      lip: fall.lip.map((i) => work.cellXY(i) as Vec2),
      pool: [...pool].sort((a, b) => a - b).map((i) => work.cellXY(i) as Vec2),
    });
  });
}
