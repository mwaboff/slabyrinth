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
import { inWay, seen, WALK, type Limits, type Places, type Solid, type WalkSpace } from "./walkSpace";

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
  /** The farthest a climb's top is from the floor it leads to. */
  off: 1.5,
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

export function wayVerdict(way: Way, space: WalkSpace, at: Places, l: Limits): WayVerdict {
  const no = (why: string): WayVerdict => ({ ok: false, why, joins: null });
  const climbs = Math.abs(way.to[1] - way.from[1]) > l.step;
  const ends = [way.from, way.to].map((p) => placeNear(at, p, climbs ? WAY.climbEnds : WAY.ends, l.step));
  const [a = -1, b = -1] = ends;
  const [p, q] = [at.all[a], at.all[b]];
  if (!p) return no("nobody can stand where it starts");
  if (!q) return no("nobody can stand where it ends");
  const foot = (n: typeof p): V3 => [n.x, n.y, n.z];
  const r = climbs
    ? p.y < q.y
      ? climb(space, foot(p), way.from, foot(q), l)
      : climb(space, foot(q), way.to, foot(p), l)
    : level(space, foot(p), foot(q), l);
  return r.ok ? { ...r, joins: [a, b] } : no(r.why);
}

type Verdict = Pick<WayVerdict, "ok" | "why">;

function level(space: WalkSpace, p: V3, q: V3, l: Limits): Verdict {
  const y = Math.min(p[1], q[1]);
  const fine = 0.02;
  const line = pointsAlong(p, q, fine);
  const met = space.solids.filter((b) => line.some((c) => inWay(b, seen(b, c[0], c[2]), y, l)));
  // the floor under it, the pieces it goes through standing on theirs
  const under = space.solids.filter((b) => b.lo <= Math.max(p[1], q[1]) + l.step);
  let [bare, most] = [0, 0];
  for (const [x, h, z] of line) {
    const ground = space.ground(x, z);
    const floor =
      (ground !== null && Math.abs(ground - h) <= l.step) ||
      under.some((b) => {
        const s = seen(b, x, z);
        return s.away < 1e-9 && (met.includes(b) || Math.abs(s.top - h) <= l.step);
      });
    bare = floor ? 0 : bare + fine;
    most = Math.max(most, bare);
  }
  if (most > WAY.gap + fine) return { ok: false, why: `there is no floor under it for ${num(most)} tiles` };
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

/** A climb from the place `low` at the written foot `at` to the place `high`. */
function climb(space: WalkSpace, low: V3, at: V3, high: V3, l: Limits): Verdict {
  // what is held: the nearest piece within reach, read up the climb
  const held = new Map<Solid, number>();
  const pitch = 0.2;
  let last = low[1];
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
    last = y;
  }
  const thin = (b: Solid): boolean => across(b)[0] <= WAY.thin && b.hi - b.lo > 2 * WAY.thin;
  /** Nothing stands between a point of the shaft and a place at its foot or its top, but what is held on to. */
  const stepsOff = (x: number, z: number, to: V3): boolean =>
    Math.hypot(to[0] - x, to[2] - z) <= WAY.off &&
    pointsAlong([x, to[1], z], to, WALK.grid / 2).every((c) =>
      space.solids.every(
        (b) =>
          (thin(b) && b.hi < to[1] + 1.2) ||
          !inWay(b, seen(b, c[0], c[2]), to[1], { ...l, radius: l.radius / 2 }),
      ),
    );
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
      if (!stepsOff(x, z, low)) why = "something stands between its foot and the floor there";
      else if (!stepsOff(x, z, high)) why = "something stands between its top and the floor there";
      else {
        const most = [...held].sort((a, b) => b[1] - a[1]).slice(0, 2);
        return { ok: true, why: `a climb, holding ${named(most.map(([b]) => b))}` };
      }
    }
  return { ok: false, why };
}
