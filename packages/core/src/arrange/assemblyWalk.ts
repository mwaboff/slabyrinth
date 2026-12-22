/**
 * Where people can go on, in and under a built thing (generator 9, switch `assemblyWalk`), measured from its pieces
 * where they stand: the places a figure can stand (arrange/walkSpace.ts), which of them are reached from the open
 * ground round it, by steps and by the ways its author states (arrange/walkWays.ts), and for a floor that is not, the
 * one thing that shuts it. Pieces, floors and ways only: no word for a kind of thing, so a tower, a cart and a tree
 * house are measured alike.
 */
import type { V3 } from "./curve";
import type { Deck } from "./piece";
import { edgeDistance, inPolygon } from "./scatter";
import { HUMAN, WALK, WalkSpace, type Ground, type Limits, type Places, type WalkPiece } from "./walkSpace";
import { placeNear, WAY, wayVerdict, type Way, type WayVerdict } from "./walkWays";

/** A floor of the thing: standing places joined by steps, or the ground under or inside it. */
export interface WalkFloor {
  readonly lo: number;
  readonly hi: number;
  /** Square tiles people can stand on. */
  readonly area: number;
  readonly reached: boolean;
  /** Reached only by a stated way. */
  readonly byWay: boolean;
  /** Most of it has something over it. */
  readonly covered: boolean;
  readonly ground: boolean;
  readonly at: V3;
  /** What shuts it, when it is not reached. */
  readonly why?: string;
}

export interface WalkResult {
  /** The floors worth telling, reached ones and those people are meant to use, the largest first. */
  readonly floors: readonly WalkFloor[];
  readonly ways: ReadonlyArray<{ readonly way: Way; readonly verdict: WayVerdict }>;
  /** Of each deck, the share people can stand on, and the share of that they reach. */
  readonly decks: ReadonlyArray<{ readonly deck: Deck; readonly stands: number; readonly reached: number }>;
}

/** The smallest floor worth telling (square tiles). */
const TOLD_AREA = 1;
/** How far in from its edge a deck is read (tiles): on the edge half of a figure's base is over the side. */
const DECK_EDGE = 0.2;

/** The places people reach under some limits, with the ways that hold under them. */
interface Reached {
  readonly at: Places;
  readonly verdicts: readonly WayVerdict[];
  /** By place: 0 not reached, 1 reached, 2 only by a stated way. */
  readonly places: Uint8Array;
  /** By cell of open ground: 1 reached. */
  readonly open: Uint8Array;
}

/** Lattice steps a figure takes: one point on, or over a gap one point wide (boards laid a little apart). */
const STEPS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [2, 0],
  [-2, 0],
  [0, 2],
  [0, -2],
] as const;

/**
 * Spreads from some spots to every spot steps join them to. A spot is a place (its index), or a cell of open ground
 * (-1 - cell). `enter` marks a spot and says whether it was new and may be entered.
 */
function spread(
  space: WalkSpace,
  at: Places,
  from: readonly number[],
  step: number,
  enter: (spot: number) => boolean,
): void {
  const queue = from.filter(enter);
  for (const spot of queue) {
    const place = at.all[spot];
    const cell = place?.cell ?? -1 - spot;
    const y = place?.y ?? space.ground(...space.pointOf(cell)) ?? 0;
    for (const [di, dj] of STEPS) {
      const next = space.beside(cell, di, dj);
      if (next < 0) continue;
      const column = space.column(next);
      if (column < 0) {
        const under = space.ground(...space.pointOf(next));
        if (under !== null && Math.abs(under - y) <= step && enter(-1 - next)) queue.push(-1 - next);
        continue;
      }
      for (const k of at.over[column] ?? [])
        if (Math.abs((at.all[k]?.y ?? Infinity) - y) <= step && enter(k)) queue.push(k);
    }
  }
}

function reachedWith(space: WalkSpace, ways: readonly Way[], l: Limits): Reached {
  const at = space.places(l);
  const verdicts = ways.map((w) => wayVerdict(w, space, at, l));
  const places = new Uint8Array(at.all.length);
  const open = new Uint8Array(space.nx * space.nz);
  const enter =
    (as: number) =>
    (spot: number): boolean => {
      const [of, i] = spot < 0 ? [open, -1 - spot] : [places, spot];
      if (of[i] !== 0) return false;
      of[i] = as;
      return true;
    };
  const edge: number[] = [];
  for (let cell = 0; cell < open.length; cell++)
    if (
      [1, -1].some((d) => space.beside(cell, d, 0) < 0 || space.beside(cell, 0, d) < 0) &&
      space.column(cell) < 0 &&
      space.ground(...space.pointOf(cell)) !== null
    )
      edge.push(-1 - cell);
  spread(space, at, edge, l.step, enter(1));
  // (a way joins its two ends either way; one may lead on to another)
  for (let more = true; more;) {
    more = false;
    for (const v of verdicts) {
      const [a, b] = v.joins ?? [0, 0];
      if (v.joins === null || (places[a] === 0) === (places[b] === 0)) continue;
      spread(space, at, [places[a] === 0 ? a : b], l.step, enter(2));
      more = true;
    }
  }
  return { at, verdicts, places, open };
}

export function walkOf(
  pieces: readonly WalkPiece[],
  o: { readonly decks: readonly Deck[]; readonly ways: readonly Way[]; readonly ground: Ground },
): WalkResult {
  if (pieces.length === 0) return { floors: [], ways: [], decks: [] };
  const space = new WalkSpace(
    pieces,
    o.ground,
    o.ways.flatMap((w) => [w.from, w.to]),
    WAY.climbEnds,
  );
  const r = reachedWith(space, o.ways, HUMAN);
  const meant = (f: WalkFloor): boolean =>
    f.covered ||
    o.decks.some((d) => d.y >= f.lo - 0.3 && d.y <= f.hi + 0.3) ||
    o.ways.some((w) => [w.from, w.to].some((p) => !f.ground && p[1] >= f.lo - 0.5 && p[1] <= f.hi + 0.5));
  const whyShut = shutBy(space, o.ways, r);
  const floors = floorsOf(space, r)
    .filter(({ floor }) => floor.area >= TOLD_AREA && (floor.reached || meant(floor)))
    .sort((a, b) => b.floor.area - a.floor.area)
    .map(({ floor, spots }): WalkFloor => (floor.reached ? floor : { ...floor, why: whyShut(floor, spots) }));
  return {
    floors,
    ways: o.ways.map((way, k) => ({
      way,
      verdict: r.verdicts[k] ?? { ok: false, why: "", joins: null },
    })),
    decks: o.decks.map((deck) => deckShare(space, r, deck)),
  };
}

/** How a spot (a place, or a cell of open ground) is reached: 0 not, 1 reached, 2 only by a stated way. */
const stateOf = (r: Reached, spot: number): number => (spot < 0 ? r.open[-1 - spot] : r.places[spot]) ?? 0;

/** The floors: places joined by steps and reached alike; and the ground under it people reach, and the ground shut in. */
function floorsOf(space: WalkSpace, r: Reached): Array<{ floor: WalkFloor; spots: ReadonlySet<number> }> {
  const { all } = r.at;
  const area = WALK.grid ** 2;
  const out: Array<{ floor: WalkFloor; spots: ReadonlySet<number> }> = [];
  const seen = (spot: number): number => stateOf(r, spot);
  const tell = (spots: readonly number[], ground: boolean): void => {
    const some = spots[spots.length >> 1];
    if (some === undefined) return;
    const of = spots.flatMap((k) => all[k] ?? []);
    const [x, z] = space.pointOf(all[some]?.cell ?? -1 - some);
    const ys = of.length > 0 ? of.map((p) => p.y) : [space.ground(x, z) ?? 0];
    const [lo, hi] = [ys.reduce((a, b) => Math.min(a, b)), ys.reduce((a, b) => Math.max(a, b))];
    out.push({
      floor: {
        lo,
        hi,
        area: spots.length * area,
        reached: seen(some) !== 0,
        byWay: spots.filter((k) => seen(k) === 2).length * 2 > spots.length,
        covered: ground || of.filter((p) => p.covered).length * 2 > of.length,
        ground,
        at: [x, all[some]?.y ?? lo, z],
      },
      spots: new Set(spots),
    });
  };
  const taken = new Uint8Array(all.length);
  all.forEach((p, k) => {
    if (p.ground || taken[k] === 1) return;
    const reached = r.places[k] !== 0;
    const spots: number[] = [];
    spread(space, r.at, [k], HUMAN.step, (q) => {
      if (q < 0 || taken[q] === 1 || all[q]?.ground === true || (r.places[q] !== 0) !== reached) return false;
      taken[q] = 1;
      spots.push(q);
      return true;
    });
    tell(spots, false);
  });
  // the ground: shut in, under something, and reached by a way
  const ground: [number[], number[], number[]] = [[], [], []];
  const onGround = (spot: number, covered: boolean): void => {
    const s = seen(spot);
    if (s !== 1 || covered) ground[s === 0 ? 0 : s === 1 ? 1 : 2].push(spot);
  };
  all.forEach((p, k) => {
    if (p.ground) onGround(k, p.covered);
  });
  for (let cell = 0; cell < r.open.length; cell++)
    if (r.open[cell] !== 1 && space.column(cell) < 0 && space.ground(...space.pointOf(cell)) !== null)
      onGround(-1 - cell, false);
  for (const spots of ground) tell(spots, true);
  return out;
}

/** Of a deck, away from its edge, the share people can stand on and the share of that they reach. */
function deckShare(space: WalkSpace, r: Reached, deck: Deck): WalkResult["decks"][number] {
  const inside = (x: number, z: number, edge: number): boolean =>
    inPolygon(deck.corners, x, z) && edgeDistance(deck.corners, x, z) >= edge;
  for (const edge of [DECK_EDGE, 0]) {
    let [all, stands, reached] = [0, 0, 0];
    for (let cell = 0; cell < space.nx * space.nz; cell++) {
      if (!inside(...space.pointOf(cell), edge)) continue;
      all++;
      const on = (r.at.over[space.column(cell)] ?? []).filter(
        (k) => Math.abs((r.at.all[k]?.y ?? Infinity) - deck.y) <= 0.3,
      );
      if (on.length > 0) stands++;
      if (on.some((k) => r.places[k] !== 0)) reached++;
    }
    if (all > 0) return { deck, stands: stands / all, reached: stands > 0 ? reached / stands : 0 };
  }
  return { deck, stands: 0, reached: 0 };
}

const num = (v: number): string => String(Math.round(v * 100) / 100);

/** What may give, one thing at a time, from the least: its values, and what a floor it opens is told. */
const GIVES = [
  {
    key: "headroom",
    values: [1.9, 1.75, 1.5, 1.25],
    says: (v: number) =>
      `there are only about ${num(v)} tiles of headroom on the way, and people need ${num(HUMAN.headroom)}`,
  },
  {
    key: "radius",
    values: [0.25, 0.2, 0.125],
    says: (v: number) => `the way is only about ${num(2 * v + 0.05)} wide, and people need 0.8`,
  },
  {
    key: "step",
    values: [0.65, 0.75, 1, 1.25, 1.5, 2],
    says: (v: number) => `there is a step of about ${num(v)} on the way, and people step ${num(WALK.step)}`,
  },
] as const;

/** Why a floor is not reached: the least that lets people through, else the one piece that shuts it, else how it lies. */
function shutBy(
  space: WalkSpace,
  ways: readonly Way[],
  r: Reached,
): (f: WalkFloor, spots: ReadonlySet<number>) => string {
  const tried = new Map<string, Reached>();
  const opens = (f: WalkFloor, l: Limits): boolean => {
    const key = `${String(l.step)} ${String(l.headroom)} ${String(l.radius)}`;
    const got = tried.get(key) ?? reachedWith(space, ways, l);
    tried.set(key, got);
    const k = placeNear(got.at, f.at, WALK.grid / 2, 0.15);
    return k >= 0 ? got.places[k] !== 0 : f.ground && got.open[space.cellAt(f.at[0], f.at[2])] === 1;
  };
  return (f, spots) => {
    // (most shut places stay shut whatever gives: one try with everything loose says so)
    const loose = Object.fromEntries(
      GIVES.map((g) => [g.key, g.values[g.values.length - 1]]),
    ) as unknown as Limits;
    if (opens(f, loose))
      for (const g of GIVES)
        // (over what stands on the ground nobody steps: it shuts the ground in)
        if (!(f.ground && g.key === "step"))
          for (const v of g.values) if (opens(f, { ...HUMAN, [g.key]: v })) return g.says(v);
    const door = closingPiece(space, r, f, spots);
    if (door !== null)
      return `"${door}" closes the way; if it opens or has an opening, state a way through it (ways)`;
    const under = space.ground(f.at[0], f.at[2]);
    return !f.ground && !f.covered && (under === null || f.lo - under > HUMAN.step)
      ? "nothing leads up to it"
      : "it is closed all round";
  };
}

/**
 * The piece that may be its door: as tall and wide as a doorway, with people on one side of it and this floor on the
 * other, and no more than two of its kind stand so (a wall is many alike).
 */
function closingPiece(space: WalkSpace, r: Reached, f: WalkFloor, spots: ReadonlySet<number>): string | null {
  const between = new Map<string, number>();
  const spotAt = (p: V3): number | null => {
    const place = placeNear(r.at, p, WAY.ends, HUMAN.step);
    const cell = space.cellAt(p[0], p[2]);
    const under = space.ground(p[0], p[2]);
    if (place >= 0) return place;
    const open =
      cell >= 0 && space.column(cell) < 0 && under !== null && Math.abs(under - p[1]) <= HUMAN.step;
    return open ? -1 - cell : null;
  };
  for (const b of space.solids) {
    const [w, d] = [b.max[0] - b.min[0], b.max[1] - b.min[1]];
    if (b.lo > f.hi + HUMAN.step || b.hi < f.lo + WAY.doorTall || Math.max(w, d) < WAY.doorWide) continue;
    const [mx, mz] = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2];
    const off = Math.min(w, d) / 2 + WALK.radius + WALK.grid;
    const sides = [-1, 1].flatMap((side) => {
      const [u, v] = w >= d ? [mx, mz + side * off] : [mx + side * off, mz];
      return spotAt([b.x + u * b.c + v * b.s, Math.max(b.lo, f.lo), b.z - u * b.s + v * b.c]) ?? [];
    });
    if (sides.some((k) => stateOf(r, k) !== 0) && sides.some((k) => spots.has(k)))
      between.set(b.name, (between.get(b.name) ?? 0) + 1);
  }
  const [least] = [...between].sort((a, b) => a[1] - b[1]);
  return least && least[1] <= 2 ? least[0] : null;
}
