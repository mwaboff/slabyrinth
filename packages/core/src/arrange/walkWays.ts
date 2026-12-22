/**
 * The ways an author states (contracts/plan.ts Assembly.ways: a door that opens, a ladder), each held to what makes it
 * believable (generator 9; read by arrange/assemblyWalk.ts). A level way goes through at most three pieces, each a
 * doorway by its size, over a floor with no long gap; a climb has something to hold all the way up, a free shaft beside
 * it, and a step off at both ends. A wall and a ladder measure alike, and a door and a panel: the verdict names what the
 * way holds or goes through, for the reader to judge.
 */
import type { Assembly } from "../contracts/plan";
import { listForHint } from "../util/strings";
import type { V3 } from "./curve";
import {
  inWay,
  seen,
  WALK,
  type Limits,
  type Place,
  type Places,
  type Solid,
  type WalkSpace,
} from "./walkSpace";

export type Way = NonNullable<Assembly["ways"]>[number];

export const WAY = {
  /** A level way's ends are where people stand; a climb's may be written at what is climbed. */
  ends: 0.4,
  climbEnds: 1.25,
  /** Pieces a level way may go through, each this wide and this tall over the feet. */
  doors: 3,
  doorWide: 0.8,
  doorTall: 1.5,
  /** The longest stretch with no floor under a level way. */
  gap: 0.5,
  /** Something to hold is within this of the climb, with no longer stretch without it than `reach`. */
  hold: 0.75,
  reach: 0.8,
  /** A held piece at most this thin leaves room beside it. */
  thin: 0.3,
  /** A held piece at most this wide is gone round, where there is room beside it (a ladder; not a panel in a wall). */
  narrow: 1.25,
} as const;

/** What a way came to: whether it holds, why, and the two places it joins. */
export interface WayVerdict {
  readonly ok: boolean;
  readonly why: string;
  readonly joins: readonly [number, number] | null;
}

const num = (v: number): string => String(Math.round(v * 100) / 100);
const across = (b: Solid): readonly [number, number] => {
  const [w, d] = [b.max[0] - b.min[0], b.max[1] - b.min[1]];
  return [Math.min(w, d), Math.max(w, d)];
};
const named = (solids: readonly Solid[]): string => listForHint([...new Set(solids.map((b) => b.name))], 3);

/** The place people stand nearest a written point, or -1. */
export function placeNear(at: Places, p: V3, reach: number, step: number): number {
  let best = -1;
  let least = Infinity;
  at.all.forEach((n, k) => {
    const d = Math.hypot(n.x - p[0], n.z - p[2]);
    const dy = Math.abs(n.y - p[1]);
    if (d > reach || dy > step || d + dy >= least) return;
    [least, best] = [d + dy, k];
  });
  return best;
}

/** Points along a straight line, at most `step` apart, both ends included. */
function pointsAlong(p: V3, q: V3, step: number): V3[] {
  const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[2] - p[2]) / step));
  return Array.from({ length: n + 1 }, (_, k): V3 => {
    const t = k / n;
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
  });
}

/** What a way comes to among the places people can stand; `floorOf`: the places steps join to one, itself first. */
export function wayVerdict(
  way: Way,
  space: WalkSpace,
  at: Places,
  l: Limits,
  floorOf: (place: number) => readonly number[],
): WayVerdict {
  const no = (why: string): WayVerdict => ({ ok: false, why, joins: null });
  const climbs = Math.abs(way.to[1] - way.from[1]) > l.step;
  const ends = [way.from, way.to].map((p) => placeNear(at, p, climbs ? WAY.climbEnds : WAY.ends, l.step));
  const [a = -1, b = -1] = ends;
  const [p, q] = [at.all[a], at.all[b]];
  if (!p) return no("nobody can stand where it starts");
  if (!q) return no("nobody can stand where it ends");
  const foot = (n: Place): V3 => [n.x, n.y, n.z];
  /** The floor a climb leads to, as high as where it is written to end. */
  const top = (k: number, y: number): V3[] =>
    floorOf(k).flatMap((n) => {
      const place = at.all[n];
      return place && Math.abs(place.y - y) <= l.step ? [foot(place)] : [];
    });
  const r = !climbs
    ? level(space, foot(p), foot(q), l)
    : p.y < q.y
      ? climb(space, foot(p), way.from, top(b, q.y), l)
      : climb(space, foot(q), way.to, top(a, p.y), l);
  return r.ok ? { ...r, joins: [a, b] } : no(r.why);
}

type Verdict = Pick<WayVerdict, "ok" | "why">;

/** A line is read this often for the floor under it (tiles). */
const FINE = 0.02;

/** The longest stretch from one point to another with no floor under it within a step; what is `held` or passed is one. */
function longestGap(space: WalkSpace, p: V3, q: V3, held: readonly Solid[], step: number): number {
  const under = space.solids.filter((b) => b.lo <= Math.max(p[1], q[1]) + step);
  let [bare, most] = [0, 0];
  for (const [x, h, z] of pointsAlong(p, q, FINE)) {
    const ground = space.ground(x, z);
    const floor =
      (ground !== null && Math.abs(ground - h) <= step) ||
      under.some((b) => {
        const s = seen(b, x, z);
        return s.away < 1e-9 && (held.includes(b) || Math.abs(s.top - h) <= step);
      });
    bare = floor ? 0 : bare + FINE;
    most = Math.max(most, bare);
  }
  return most;
}

function level(space: WalkSpace, p: V3, q: V3, l: Limits): Verdict {
  const y = Math.min(p[1], q[1]);
  const line = pointsAlong(p, q, FINE);
  const met = space.solids.filter((b) => line.some((c) => inWay(b, seen(b, c[0], c[2]), y, l)));
  const gap = longestGap(space, p, q, met, l.step);
  if (gap > WAY.gap + FINE) return { ok: false, why: `there is no floor under it for ${num(gap)} tiles` };
  if (met.length === 0) return { ok: true, why: "open anyway" };
  const top = Math.max(p[1], q[1]);
  const shut = met.filter(
    (b) => b.lo > top + l.step || b.hi < top + WAY.doorTall || across(b)[1] < WAY.doorWide,
  );
  if (shut.length > 0) return { ok: false, why: `${named(shut)} closes it and is no doorway by its size` };
  if (met.length > WAY.doors)
    return {
      ok: false,
      why: `${String(met.length)} pieces stand in it (${named(met)}), and a doorway has at most ${String(WAY.doors)}`,
    };
  return { ok: true, why: `through ${named(met)}, taken to open or to have an opening` };
}

/** A climb from the place `low` at the written foot `at` to a floor (its places; the first near the written end). */
function climb(space: WalkSpace, low: V3, at: V3, floor: readonly V3[], l: Limits): Verdict {
  const high = floor[0] ?? low;
  // what is held: the nearest piece within reach, read up the climb
  const held = new Map<Solid, number>();
  const pitch = 0.2;
  let last = low[1];
  let end: Solid | undefined;
  for (let y = low[1] + 2 * pitch; ; y += pitch) {
    let best: Solid | undefined;
    let least: number = WAY.hold;
    for (const b of y < high[1] ? space.solids : []) {
      if (b.lo > y + 0.3 || b.hi < y - 0.3) continue;
      const { away } = seen(b, at[0], at[2]);
      if (away <= least) [least, best] = [away, b];
    }
    if (!best && y < high[1]) continue;
    const to = Math.min(y, high[1]);
    if (to - last > WAY.reach + pitch / 2)
      return { ok: false, why: `there is nothing to hold between ${num(last)} and ${num(to)}` };
    if (!best) break;
    held.set(best, (held.get(best) ?? 0) + 1);
    [last, end] = [y, best];
  }
  // it steps off from what is held last to the places of the floor nearest that, over no long gap
  const off = floor
    .map((p) => ({ p, away: end ? seen(end, p[0], p[2]).away : 0 }))
    .sort((a, b) => a.away - b.away)
    .filter((t, _, all) => t.away <= (all[0]?.away ?? 0) + 2 * WALK.grid)
    .map((t) => t.p);
  const [near = high] = off;
  const gap = end ? longestGap(space, [end.x, near[1], end.z], near, [end], l.step) : 0;
  if (end && gap > WAY.gap + FINE)
    return {
      ok: false,
      why: `there is a gap of ${num(gap)} between the top of ${named([end])} and the floor there`,
    };
  const tops = off.filter((_, i) => i % Math.ceil(off.length / 8) === 0);
  const thin = (b: Solid): boolean => across(b)[0] <= WAY.thin && b.hi - b.lo > 2 * WAY.thin;
  const slim = { ...l, radius: l.radius / 2 };
  const stands = (b: Solid, x: number, z: number, y: number): boolean => inWay(b, seen(b, x, z), y, slim);
  const names = new Set([...held.keys()].map((b) => b.name));
  /** Is there room at an end of a held piece to go round it at a height? */
  const goesRound = (b: Solid, y: number): boolean =>
    names.has(b.name) &&
    across(b)[1] <= WAY.narrow &&
    [-1, 1].some((side) => {
      const [w, d] = [b.max[0] - b.min[0], b.max[1] - b.min[1]];
      const [mx, mz] = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2];
      const off = side * (Math.max(w, d) / 2 + slim.radius + 0.05);
      const [u, v] = w >= d ? [mx + off, mz] : [mx, mz + off];
      const [x, z] = [b.x + u * b.c + v * b.s, b.z - u * b.s + v * b.c];
      return space.solids.every((o) => !stands(o, x, z, y));
    });
  /** What stands between a point of the shaft and a place at its foot or its top, but what is climbed round or over. */
  const between = (x: number, z: number, to: V3): Solid | undefined => {
    const line = pointsAlong([x, to[1], z], to, WALK.grid / 2);
    return space.solids.find(
      (b) =>
        !(thin(b) && b.hi < to[1] + 1.2) &&
        line.some((c) => stands(b, c[0], c[2], to[1])) &&
        !goesRound(b, to[1]),
    );
  };
  let why = "there is no opening to climb through";
  const n = Math.ceil(WAY.hold / WALK.grid);
  for (let j = -n; j <= n; j++)
    for (let i = -n; i <= n; i++) {
      const [x, z] = [at[0] + i * WALK.grid, at[2] + j * WALK.grid];
      if (Math.hypot(i, j) * WALK.grid > WAY.hold) continue;
      const free = space.solids.every(
        (b) =>
          b.hi <= low[1] + l.step ||
          b.lo >= high[1] + l.headroom - 0.5 ||
          seen(b, x, z).away >= (thin(b) ? 0.02 : 0.2),
      );
      if (!free) continue;
      const below = between(x, z, low);
      const above = below ? [] : tops.map((to) => between(x, z, to));
      if (!below && above.includes(undefined)) {
        const most = [...held].sort((a, b) => b[1] - a[1]).slice(0, 2);
        return { ok: true, why: `a climb, holding ${named(most.map(([b]) => b))}` };
      }
      const [stops = below] = above;
      if (stops) why = `${named([stops])} stands between its ${below ? "foot" : "top"} and the floor there`;
    }
  return { ok: false, why };
}
