/**
 * Where people can go on and through a built thing, read cell by cell for the plan's own walk (generator 9, switch
 * `assemblyWays`): the measure of arrange/assemblyWalk.ts with the thing where it stands, x east and z north, so plan
 * cell (cx, cy) holds x cx..cx+1 and z -cy-1..-cy. It speaks of the ground and of floors no more than a step above it.
 */
import type { Vec2 } from "../contracts/plan";
import { reachedWith, spread } from "./assemblyWalk";
import { HUMAN, WALK, WalkSpace, type Ground, type WalkPiece } from "./walkSpace";
import { WAY, type Way } from "./walkWays";

export interface CellWalk {
  /** Cells nobody can stand in. */
  readonly blocked: Vec2[];
  /** Sides between two open cells whose standing areas do not touch and that no way joins. */
  readonly walls: Array<{ at: Vec2; side: "E" | "S" }>;
  /** Cells where people stand on its pieces, and how high. */
  readonly floors: Array<{ at: Vec2; y: number }>;
}

/** The points of the walk's lattice in a cell; it is open where people can stand at `STAND` of them or more. */
const POINTS = Math.round(1 / WALK.grid) ** 2;
const STAND = 3;

export function cellWalk(pieces: readonly WalkPiece[], ways: readonly Way[], ground: Ground): CellWalk {
  const space = new WalkSpace(
    pieces,
    ground,
    ways.flatMap((w) => [w.from, w.to]),
    WAY.climbEnds,
  );
  const { at, verdicts } = reachedWith(space, ways, HUMAN);
  const points = Array.from({ length: space.nx * space.nz }, (_, p) => p);
  const cellAt = (x: number, z: number): string => `${Math.floor(x)},${Math.floor(-z)}`;
  const cellOf = points.map((p) => cellAt(...space.pointOf(p)));
  const under = points.map((p) => ground(...space.pointOf(p)));
  /** Where people stand at a point, on the ground or a step up (a spot as `spread` names it: a place, or -1 - point). */
  const low = points.map((p): number | undefined => {
    const [y, column] = [under[p], space.column(p)];
    if (y === null || y === undefined) return undefined;
    if (column < 0) return -1 - p;
    return at.over[column]?.filter((k) => Math.abs((at.all[k]?.y ?? Infinity) - y) <= HUMAN.step).at(-1);
  });
  const pointOf = (spot: number): number => at.all[spot]?.cell ?? -1 - spot;

  // the largest standing area of each cell: one that pieces split counts as that alone
  const area = new Int32Array(points.length);
  const best = new Map<string, number[]>();
  for (const p of points) {
    const [spot, cell] = [low[p], cellOf[p] ?? ""];
    if (spot === undefined || area[p] !== 0) continue;
    const mine: number[] = [];
    spread(space, at, [spot], HUMAN, (s) => {
      const q = pointOf(s);
      if (low[q] !== s || area[q] !== 0 || cellOf[q] !== cell) return false;
      area[q] = p + 1;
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
    const from = low[mine[0] ?? -1];
    if (from === undefined) continue;
    spread(space, at, [from], HUMAN, (s) => {
      const q = pointOf(s);
      const other = cellOf[q] ?? "";
      if (low[q] !== s || area[q] !== area[best.get(other)?.[0] ?? -1]) return false;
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

  // the cells the lattice holds whole, each with the height of its ground
  const held = new Map<string, { points: number; y: number }>();
  for (const p of points) {
    const [y, cell] = [under[p], cellOf[p] ?? ""];
    if (y !== null && y !== undefined) held.set(cell, { points: (held.get(cell)?.points ?? 0) + 1, y });
  }
  for (const [cell, h] of held) if (h.points < POINTS) held.delete(cell);
  const isOpen = (cell: string): boolean => crossed.has(cell) || (best.get(cell)?.length ?? 0) >= STAND;
  const out: CellWalk = { blocked: [], walls: [], floors: [] };
  const cells = [...held].map(([cell, h]) => ({ cell, y: h.y, at: cell.split(",").map(Number) as [number, number] })); // prettier-ignore
  for (const {
    cell,
    y,
    at: [cx, cy],
  } of cells.sort((a, b) => a.at[1] - b.at[1] || a.at[0] - b.at[0])) {
    // prettier-ignore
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
      if (!next || !isOpen(other) || Math.abs(next.y - y) > HUMAN.step) continue;
      if (!joined.has(`${cell}|${other}`)) out.walls.push({ at: [cx, cy], side });
    }
    const mine = best.get(cell) ?? [];
    const on = mine.flatMap((p) => at.all[low[p] ?? -1] ?? []).filter((p) => !p.ground);
    const heights = on.map((p) => p.y).sort((a, b) => a - b);
    if (on.length * 2 > mine.length) out.floors.push({ at: [cx, cy], y: heights[on.length >> 1] ?? y });
  }
  return out;
}
