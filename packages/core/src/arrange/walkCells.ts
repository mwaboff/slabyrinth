/**
 * Where people can go on and through a built thing, read cell by cell for the plan's own walk (generator 9, switch
 * `assemblyWays`): the measure of arrange/assemblyWalk.ts with the thing where it stands, x east and z north, so plan
 * cell (cx, cy) holds x cx..cx+1 and z -cy-1..-cy. It speaks of the ground and of floors no more than a step above it.
 */
import type { Vec2 } from "../contracts/plan";
import { maxOf, minOf } from "../util/lists";
import { placesAndWays, spread } from "./assemblyWalk";
import { HUMAN, solidOf, WALK, WalkSpace, type Ground, type Solid, type WalkPiece } from "./walkSpace";
import { WAY, type Way } from "./walkWays";

export interface CellWalk {
  /** Cells nobody can stand in. */
  readonly blocked: Vec2[];
  /** Sides between two open cells whose standing areas do not touch and that no way joins. */
  readonly walls: Array<{ at: Vec2; side: "E" | "S" }>;
  /** Cells where people stand on its pieces, and how high. */
  readonly floors: Array<{ at: Vec2; y: number }>;
}

/** A built thing where it stands, with its walk measured with nothing beside it, if that is known. */
export interface Standing {
  readonly pieces: readonly WalkPiece[];
  readonly ways: readonly Way[];
  readonly alone?: CellWalk | undefined;
}

/** The points of the walk's lattice in a cell; it is open where people can stand at `STAND` of them or more. */
const ACROSS = Math.round(1 / WALK.grid);
const POINTS = ACROSS ** 2;
const STAND = 3;

/** A cell and the eight round it. */
const round = ([x, y]: Readonly<Vec2>): string[] =>
  [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => `${x + dx},${y + dy}`));

/** The cells a piece's box reaches into. */
function reached({ x, z, c, s, min, max }: Solid): Vec2[] {
  const corners = [min[0], max[0]].flatMap((u) =>
    [min[1], max[1]].map((v) => [x + u * c + v * s, z - u * s + v * c]),
  );
  const [xs, ys] = [corners.map(([px = 0]) => px), corners.map(([, pz = 0]) => -pz)];
  const out: Vec2[] = [];
  for (let cy = Math.floor(minOf(ys)); cy < maxOf(ys); cy++)
    for (let cx = Math.floor(minOf(xs)); cx < maxOf(xs); cx++) out.push([cx, cy]);
  return out;
}

/**
 * The walk of each of some things: those with pieces in the same or in neighbouring cells are measured as one, since a
 * wall may be made of several and a gap too narrow lie between two. Each is told the cells its own pieces reach into
 * and those round them.
 */
export function cellWalks(things: readonly Standing[], ground: Ground): CellWalk[] {
  const cells = things.map(
    ({ pieces }) => new Map(pieces.flatMap((p) => reached(solidOf(p))).map((c) => [String(c), c] as const)),
  );
  const first = things.map((_, k) => k);
  const groupOf = (k: number): number => {
    const up = first[k] ?? k;
    return up === k ? k : groupOf(up);
  };
  const owner = new Map<string, number>();
  for (const [k, mine] of cells.entries()) {
    for (const c of mine.values())
      for (const n of round(c)) {
        const other = owner.get(n);
        if (other !== undefined) first[groupOf(k)] = groupOf(other);
      }
    for (const c of mine.keys()) owner.set(c, k);
  }
  const groups = new Map<number, Standing[]>();
  for (const [k, t] of things.entries()) groups.set(groupOf(k), [...(groups.get(groupOf(k)) ?? []), t]);
  const walks = new Map<number, CellWalk>();
  for (const [g, all] of groups)
    walks.set(
      g,
      (all.length === 1 ? all[0]?.alone : undefined) ??
        cellWalk(all.flatMap((t) => t.pieces), all.flatMap((t) => t.ways), ground), // prettier-ignore
    );
  return cells.map((mine, k) => {
    const near = new Set([...mine.values()].flatMap(round));
    const here = ({ at }: { at: Vec2 }): boolean => near.has(String(at));
    const { blocked, walls, floors } = walks.get(groupOf(k)) ?? { blocked: [], walls: [], floors: [] };
    return {
      blocked: blocked.filter((at) => here({ at })),
      walls: walls.filter(here),
      floors: floors.filter(here),
    };
  });
}

export function cellWalk(pieces: readonly WalkPiece[], ways: readonly Way[], ground: Ground): CellWalk {
  const space = new WalkSpace(
    pieces,
    ground,
    ways.flatMap((w) => [w.from, w.to]),
    WAY.climbEnds,
  );
  const { at, verdicts } = placesAndWays(space, ways, HUMAN);
  const cellAt = (x: number, z: number): string => `${Math.floor(x)},${Math.floor(-z)}`;
  const toCell = (cell: string) => cell.split(",").map(Number) as [number, number];

  // Only the cells a piece is within reach of are read, and those round them: any other is open ground, joined to the
  // next (a big ring has far more of it than of pieces). Of each the points with ground under them, and, when it is
  // whole on the lattice, the height of its ground.
  const own = new Set(space.columnCells.map((p) => cellAt(...space.pointOf(p))));
  const cellOf = new Map<number, string>();
  const held = new Map<string, number>();
  /** Where people stand at a point, on the ground or a step up (a spot as `spread` names it: a place, or -1 - point). */
  const low = new Map<number, number>();
  for (const cell of new Set([...own].flatMap((c) => round(toCell(c))))) {
    const [cx, cy] = toCell(cell);
    let [whole, y] = [0, 0];
    for (let k = 0; k < POINTS; k++) {
      const i = k % ACROSS;
      const p = space.cellAt(cx + (i + 0.5) * WALK.grid, ((k - i) / ACROSS + 0.5) * WALK.grid - cy - 1);
      const under = p < 0 ? null : ground(...space.pointOf(p));
      if (under === null) continue;
      [whole, y] = [whole + 1, under];
      cellOf.set(p, cell);
      const column = space.column(p);
      const spot =
        column < 0
          ? -1 - p
          : at.over[column]?.filter((s) => Math.abs((at.all[s]?.y ?? Infinity) - under) <= HUMAN.step).at(-1);
      if (spot !== undefined) low.set(p, spot);
    }
    if (whole === POINTS) held.set(cell, y);
  }
  const pointOf = (spot: number): number => at.all[spot]?.cell ?? -1 - spot;

  // the largest standing area of each cell: one that pieces split counts as that alone
  const area = new Map<number, number>();
  const best = new Map<string, number[]>();
  for (const [p, spot] of low) {
    if (area.has(p)) continue;
    const cell = cellOf.get(p) ?? "";
    const mine: number[] = [];
    spread(space, at, [spot], HUMAN, (s) => {
      const q = pointOf(s);
      if (low.get(q) !== s || area.has(q) || cellOf.get(q) !== cell) return false;
      area.set(q, p);
      mine.push(q);
      return true;
    });
    if (mine.length > (best.get(cell)?.length ?? 0)) best.set(cell, mine);
  }

  // the cells people step between, and those a level way that holds joins, whatever stands in them
  const joined = new Set<string>();
  const crossed = new Set<string>();
  const join = (a: string, b: string): void => {
    joined.add(`${a}|${b}`).add(`${b}|${a}`);
  };
  for (const [cell, mine] of best) {
    const seen = new Set<number>();
    const from = low.get(mine[0] ?? -1);
    if (from === undefined) continue;
    spread(space, at, [from], HUMAN, (s) => {
      const q = pointOf(s);
      const other = cellOf.get(q) ?? "";
      if (low.get(q) !== s || area.get(q) !== area.get(best.get(other)?.[0] ?? -1)) return false;
      if (other !== cell) join(cell, other);
      if (other !== cell || seen.has(q)) return false;
      seen.add(q);
      return true;
    });
  }
  for (const [k, { from, to }] of ways.entries()) {
    if (verdicts[k]?.ok !== true || Math.abs(to[1] - from[1]) > HUMAN.step) continue;
    const n = Math.max(1, Math.ceil((Math.hypot(to[0] - from[0], to[2] - from[2]) * 4) / WALK.grid));
    let last = cellAt(from[0], from[2]);
    for (let i = 0; i <= n; i++) {
      const cell = cellAt(from[0] + ((to[0] - from[0]) * i) / n, from[2] + ((to[2] - from[2]) * i) / n);
      crossed.add(cell);
      if (cell !== last) join(last, cell);
      last = cell;
    }
  }

  const isOpen = (cell: string): boolean => crossed.has(cell) || (best.get(cell)?.length ?? 0) >= STAND;
  const out: CellWalk = { blocked: [], walls: [], floors: [] };
  const cells = [...held].map(([cell, y]) => [cell, y, ...toCell(cell)] as const);
  for (const [cell, y, cx, cy] of cells.sort((a, b) => a[3] - b[3] || a[2] - b[2])) {
    if (!isOpen(cell)) {
      out.blocked.push([cx, cy]);
      continue;
    }
    const beside = [
      ["E", `${cx + 1},${cy}`],
      ["S", `${cx},${cy + 1}`],
    ] as const;
    for (const [side, other] of beside) {
      const next = held.get(other);
      // (where the ground itself steps up more, the plan's own ledge or stair says who passes)
      if (next === undefined || !isOpen(other) || Math.abs(next - y) > HUMAN.step) continue;
      if (!joined.has(`${cell}|${other}`)) out.walls.push({ at: [cx, cy], side });
    }
    const mine = best.get(cell) ?? [];
    const on = mine.flatMap((p) => at.all[low.get(p) ?? -1] ?? []).filter((p) => !p.ground);
    const heights = on.map((p) => p.y).sort((a, b) => a - b);
    if (on.length * 2 > mine.length) out.floors.push({ at: [cx, cy], y: heights[on.length >> 1] ?? y });
  }
  return out;
}
