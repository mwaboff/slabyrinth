/**
 * Reading a level's grid: the one place that knows how a level's cells and edges are indexed (the layout is the
 * resolved contract's, contracts/resolved.ts `EdgeGrid`), and the questions every stage asks of a resolved level.
 *
 * Two layers:
 *  - Index arithmetic over a grid of w x h cells in LOCAL coordinates (lx = x - bounds.x, ly = y - bounds.y). Plain
 *    functions over the grid's size, no allocation: the resolver's writable grid (resolve/level/grid.ts `ResolveGrid`)
 *    and every reader that loops over a level in local coordinates (the wall-height passes, the shell planner, the
 *    review's cave measures, the 2D display list, playability) index with these.
 *  - `LevelGrid`: a read-only view of one ResolvedLevel in PLAN coordinates (the realize passes, verify, the review's
 *    interior notes): in-bounds, cell index, the cell as the build reads it, the edge on a side of a cell, whether a wall
 *    stands there and which cell holds its strip.
 *
 * Why two grids and not one: `ResolveGrid` owns the typed arrays every resolve stage writes in turn and exists only while
 * a level resolves; `LevelGrid` reads the contract's arrays once the level is final, and must never write them. They
 * share the arithmetic below, so an index means the same in both. The generators' own vocabulary (sides, steps,
 * opposite sides, edge kinds and cell flags as numbers) is gen/gridGeometry.ts, which this module reads; edge kinds and
 * flags are the contract's `EDGE` and `CELL_FLAG` either way.
 *
 * Edge layout (contracts/resolved.ts): horizontal edges ("h") are w x (h+1), index ly*w + lx is the NORTH edge of
 * (lx, ly), ly == h is the south border; vertical edges ("v") are (w+1) x h, index ly*(w+1) + lx is the WEST edge of
 * (lx, ly), lx == w is the east border. A side of a cell names one of them: N and S are horizontal, W and E vertical.
 * Every index function returns -1 outside the grid. The lint rule in eslint.config.js rejects the vertical stride
 * `(w + 1)` anywhere else in packages/core/src, so no reader computes an edge index by hand again.
 */
import { BUILD_CONSTANTS, type Side, type ThemeId, type Material } from "../contracts/plan";
import {
  CELL,
  CELL_FLAG,
  EDGE,
  type EdgeGrid,
  type ResolvedLevel,
  type ResolvedPlan,
} from "../contracts/resolved";
import { GENERIC_THEME } from "../palette/resolve";
import { areaObject, isObjectBody, objectOf, storeyLevelOf } from "../objects/siteIds";
import type { GeneratorProfile } from "../plan/generator";
import { isCliffGround, isWater } from "./materials";

/**
 * Is an area (a resolved one, or the resolver's AreaInfo) part of a building's ground storey: the building's own area,
 * or (generator 5, `buildingRooms`) a room it is split into? Ask this, not `kind === "building"`, of a cell's area.
 */
export function partOfBuilding(a: {
  readonly kind: string;
  readonly building?: string | undefined;
}): boolean {
  return a.kind === "building" || a.building !== undefined;
}

/**
 * The building whose room (or own area) holds plan cell `cell` of level `levelId` of a resolved plan (`partOfBuilding`),
 * or undefined: what names the building an issue on a storey level is about (objects/siteIds.ts inStoreyWords).
 */
export function storeyBuildingAt(
  resolved: Pick<ResolvedPlan, "levels"> | undefined,
): (levelId: string, cell: readonly [number, number]) => string | undefined {
  return (levelId, [x, y]) => {
    const L = resolved?.levels.find((l) => l.id === levelId);
    if (L === undefined) return undefined;
    const i = cellIndex(L.bounds, x - L.bounds.x, y - L.bounds.y);
    const a = i < 0 ? undefined : L.areas[(L.cells.area[i] ?? 0) - 1];
    return a === undefined || !partOfBuilding(a) ? undefined : (a.building ?? a.id);
  };
}

/** A cell whose unhosted part is narrower than this (either way) has no free centre (`LevelGrid.freeCentre`). */
export const MIN_FREE_SPAN = 0.2;

/** A grid's size in cells (a ResolvedLevel's `bounds`, a ResolveGrid). */
export interface GridSize {
  readonly w: number;
  readonly h: number;
}

/** Which edge grid: "h" = horizontal edges (the N and S sides of cells), "v" = vertical edges (W and E). */
export type EdgeOrient = "h" | "v";

/** The edge grid a side of a cell lies in. */
export const sideOrient = (side: Side): EdgeOrient => (side === "N" || side === "S" ? "h" : "v");

// ───────────────────────────── index arithmetic (local coordinates) ─────────────────────────────

/** How many edges one orientation has: w x (h+1) horizontal, (w+1) x h vertical. */
export const edgeCount = (g: GridSize, orient: EdgeOrient): number =>
  orient === "h" ? g.w * (g.h + 1) : (g.w + 1) * g.h;

/** Index of cell (lx, ly), -1 outside the grid. */
export function cellIndex(g: GridSize, lx: number, ly: number): number {
  return lx < 0 || ly < 0 || lx >= g.w || ly >= g.h ? -1 : ly * g.w + lx;
}

/** Index of the horizontal edge north of cell (lx, ly) (ly == h: the south border), -1 outside. */
export function hEdgeIndex(g: GridSize, lx: number, ly: number): number {
  return lx < 0 || lx >= g.w || ly < 0 || ly > g.h ? -1 : ly * g.w + lx;
}

/** Index of the vertical edge west of cell (lx, ly) (lx == w: the east border), -1 outside. */
export function vEdgeIndex(g: GridSize, lx: number, ly: number): number {
  return lx < 0 || lx > g.w || ly < 0 || ly >= g.h ? -1 : ly * (g.w + 1) + lx;
}

/** Index of the edge of one grid whose cell (the one it is the N or W edge of) is (lx, ly), -1 outside. */
export function edgeIndex(g: GridSize, orient: EdgeOrient, lx: number, ly: number): number {
  return orient === "h" ? hEdgeIndex(g, lx, ly) : vEdgeIndex(g, lx, ly);
}

/** Index (in the side's grid, `sideOrient`) of the edge on `side` of cell (lx, ly), -1 outside. */
export function sideEdgeIndex(g: GridSize, lx: number, ly: number, side: Side): number {
  switch (side) {
    case "N":
      return hEdgeIndex(g, lx, ly);
    case "S":
      return hEdgeIndex(g, lx, ly + 1);
    case "W":
      return vEdgeIndex(g, lx, ly);
    case "E":
      return vEdgeIndex(g, lx + 1, ly);
  }
}

/**
 * Edges as lines: an orientation's edges lie on `edgeLines` lines (rows of h edges, columns of v edges), each
 * `edgeLineLength` long; `edgeOnLine` is the edge at position `pos` along line `line` (h: row line, column pos; v: column
 * line, row pos). For passes that walk the edges in runs.
 */
export const edgeLines = (g: GridSize, orient: EdgeOrient): number => (orient === "h" ? g.h + 1 : g.w + 1);
export const edgeLineLength = (g: GridSize, orient: EdgeOrient): number => (orient === "h" ? g.w : g.h);
export function edgeOnLine(g: GridSize, orient: EdgeOrient, line: number, pos: number): number {
  return orient === "h" ? hEdgeIndex(g, pos, line) : vEdgeIndex(g, line, pos);
}

/** Local column of edge `i`: the x of the cell it is the N (h) or W (v) edge of, which is also its start vertex. */
export function edgeCol(g: GridSize, orient: EdgeOrient, i: number): number {
  return orient === "h" ? i % g.w : i % (g.w + 1);
}

/** Local row of edge `i` (see `edgeCol`). */
export function edgeRow(g: GridSize, orient: EdgeOrient, i: number): number {
  const stride = orient === "h" ? g.w : g.w + 1;
  return (i - (i % stride)) / stride;
}

/** The first cell of edge `i` (north of an h edge, west of a v edge) as a cell index, -1 outside the grid. */
export function edgeFirstCell(g: GridSize, orient: EdgeOrient, i: number): number {
  const lx = edgeCol(g, orient, i);
  const ly = edgeRow(g, orient, i);
  return orient === "h" ? cellIndex(g, lx, ly - 1) : cellIndex(g, lx - 1, ly);
}

/** The second cell of edge `i` (south of an h edge, east of a v edge) as a cell index, -1 outside the grid. */
export function edgeSecondCell(g: GridSize, orient: EdgeOrient, i: number): number {
  return cellIndex(g, edgeCol(g, orient, i), edgeRow(g, orient, i));
}

// ───────────────────────────── a resolved level, read-only (plan coordinates) ─────────────────────────────

/** One cell of a resolved level as the build reads it. Outside the level: not open, no floor, height 0. */
export interface LevelCell {
  inBounds: boolean;
  open: boolean;
  /** Open, with floor (no NO_FLOOR flag) and a floor material. */
  floor: boolean;
  /** Floor height relative to the level's elevation, in tiles. */
  height: number;
  material: Material | null;
  /** The cell's effective theme; the grid's default theme outside the level. */
  theme: ThemeId;
  /** Display area index + 1 (0 = none). */
  area: number;
  flags: number;
}

/**
 * The theme of a resolved level's cell `i` (a local index; `fallback` for a cell with none): the one theme reader of a
 * resolved level, as ResolveGrid.themeAt is while it resolves.
 */
export function cellTheme(level: ResolvedLevel, i: number, fallback: ThemeId): ThemeId {
  return level.themes[(i >= 0 ? level.cells.theme[i] : 0) ?? 0] ?? fallback;
}

/**
 * The theme a resolved element (a feature, a link, an opening) is built in: its own, or, when it has none (`""`, the
 * resolver's "inherit"), the theme of where it stands (`inherited`: its anchor cell's, an opening's wall face's). The
 * one reader of that convention: the realize passes, verify and the review ask it.
 */
export function elementTheme(own: ThemeId, inherited: ThemeId): ThemeId {
  return own === "" ? inherited : own;
}

/**
 * The theme a resolved element anchored at plan cell `at` of `level` is built in: its own, else that cell's
 * (`elementTheme` over `cellTheme`; `fallback` for a cell with none). For readers that hold the level, not a LevelGrid.
 */
export function elementThemeAt(
  own: ThemeId,
  level: ResolvedLevel,
  at: readonly [number, number],
  fallback: ThemeId,
): ThemeId {
  const i = cellIndex(level.bounds, at[0] - level.bounds.x, at[1] - level.bounds.y);
  return elementTheme(own, cellTheme(level, i, fallback));
}

export class LevelGrid implements GridSize {
  /** Plan coordinates of the level's first cell. */
  readonly x0: number;
  readonly y0: number;
  readonly w: number;
  readonly h: number;
  /** `outcropCells`, once asked. */
  private outcrops: ReadonlySet<number> | undefined;
  /** `objectAt`'s cells, once asked. */
  private objects: ReadonlyMap<number, string> | undefined;

  /**
   * `defaultTheme` is the theme of a cell outside the level or without one (the realizer's palette fallback; readers
   * that never ask a cell's theme keep "generic"). `profile` is the plan's generator's: what is built under a floor
   * (`floorFootAt`) depends on it, and a grid made without it refuses that question.
   */
  constructor(
    readonly level: ResolvedLevel,
    readonly defaultTheme: ThemeId = GENERIC_THEME,
    readonly profile?: GeneratorProfile,
  ) {
    this.x0 = level.bounds.x;
    this.y0 = level.bounds.y;
    this.w = level.bounds.w;
    this.h = level.bounds.h;
  }

  inBounds(x: number, y: number): boolean {
    return cellIndex(this, x - this.x0, y - this.y0) >= 0;
  }

  /** Cell index of (x, y), -1 outside the level. */
  index(x: number, y: number): number {
    return cellIndex(this, x - this.x0, y - this.y0);
  }

  /** The edges of one orientation. */
  edges(orient: EdgeOrient): EdgeGrid {
    return orient === "h" ? this.level.hEdges : this.level.vEdges;
  }

  /** Horizontal edge north of cell (x, y); y may be the row below the level (its south border). -1 outside. */
  hEdge(x: number, y: number): number {
    return hEdgeIndex(this, x - this.x0, y - this.y0);
  }

  /** Vertical edge west of cell (x, y); x may be the column right of the level (its east border). -1 outside. */
  vEdge(x: number, y: number): number {
    return vEdgeIndex(this, x - this.x0, y - this.y0);
  }

  /** Index (into `edges(sideOrient(side))`) of the edge on `side` of cell (x, y), -1 outside. */
  edgeIndex(x: number, y: number, side: Side): number {
    return sideEdgeIndex(this, x - this.x0, y - this.y0, side);
  }

  /** Kind (EDGE) of the edge on `side` of cell (x, y); NONE outside the level. */
  edgeKind(x: number, y: number, side: Side): number {
    const i = this.edgeIndex(x, y, side);
    return i < 0 ? EDGE.NONE : (this.edges(sideOrient(side)).kind[i] ?? EDGE.NONE);
  }

  /** Does a wall (EDGE.WALL) stand on `side` of cell (x, y)? */
  wallOn(x: number, y: number, side: Side): boolean {
    return this.edgeKind(x, y, side) === EDGE.WALL;
  }

  /**
   * Is the strip of the wall or opening on `side` of cell (x, y) in this cell? (EdgeGrid `host`: a wall or door piece
   * stands in the half cell on its host's side.) False when that edge is neither, or outside the level.
   */
  hostedOn(x: number, y: number, side: Side): boolean {
    const i = this.edgeIndex(x, y, side);
    if (i < 0) return false;
    const g = this.edges(sideOrient(side));
    const kind = g.kind[i] ?? EDGE.NONE;
    if (kind !== EDGE.WALL && kind !== EDGE.OPENING) return false;
    // host 1 = the edge's second cell: the cell whose N or W side it is
    return ((g.host[i] ?? 1) === 1) === (side === "N" || side === "W");
  }

  /** The theme an element standing at (x, y) is built in: its own, else that cell's (`elementTheme`). */
  themeAt(own: ThemeId, x: number, y: number): ThemeId {
    return elementTheme(own, this.cell(x, y).theme);
  }

  /** The cell at (x, y) as the build reads it (a new object; see `LevelCell`). */
  cell(x: number, y: number): LevelCell {
    const i = this.index(x, y);
    if (i < 0)
      return {
        inBounds: false,
        open: false,
        floor: false,
        height: 0,
        material: null,
        theme: this.defaultTheme,
        area: 0,
        flags: 0,
      };
    const L = this.level;
    const c = L.cells;
    const flags = c.flags[i] ?? 0;
    const mat = c.material[i] ?? 0;
    const open = (c.state[i] ?? CELL.VOID) === CELL.OPEN;
    return {
      inBounds: true,
      open,
      floor: open && (flags & CELL_FLAG.NO_FLOOR) === 0 && mat > 0,
      height: (c.height[i] ?? 0) / 4,
      material: mat > 0 ? (L.materials[mat - 1] ?? null) : null,
      theme: cellTheme(L, i, this.defaultTheme),
      area: c.area[i] ?? 0,
      flags,
    };
  }

  /**
   * The centre (plan coordinates) of the part of cell (x, y) no wall or door strip stands in, or null when less than
   * `minSpan` is left either way: the point the 2D map's open floor is judged at (verify's open-floor check, the recipe
   * engine's keep-clear rule).
   */
  freeCentre(x: number, y: number, minSpan: number = MIN_FREE_SPAN): [number, number] | null {
    let x0 = x,
      x1 = x + 1,
      y0 = y,
      y1 = y + 1;
    if (this.hostedOn(x, y, "W")) x0 += 0.5;
    if (this.hostedOn(x, y, "E")) x1 -= 0.5;
    if (this.hostedOn(x, y, "N")) y0 += 0.5;
    if (this.hostedOn(x, y, "S")) y1 -= 0.5;
    if (x1 - x0 < minSpan || y1 - y0 < minSpan) return null;
    // an outer corner of a building diagonal to this cell (walls on both neighbours, hosted on this side) carries a
    // corner post in this cell's corner quarter: when that quarter is all that is left free, the cell is not open floor
    const quarter = (qx: number, qy: number): boolean =>
      x0 >= qx - 0.01 && x1 <= qx + 0.51 && y0 >= qy - 0.01 && y1 <= qy + 0.51;
    if (
      (quarter(x + 0.5, y + 0.5) && this.hostedOn(x + 1, y, "S") && this.hostedOn(x, y + 1, "E")) ||
      (quarter(x, y + 0.5) && this.hostedOn(x - 1, y, "S") && this.hostedOn(x, y + 1, "W")) ||
      (quarter(x + 0.5, y) && this.hostedOn(x + 1, y, "N") && this.hostedOn(x, y - 1, "E")) ||
      (quarter(x, y) && this.hostedOn(x - 1, y, "N") && this.hostedOn(x, y - 1, "W"))
    )
      return null;
    return [(x0 + x1) / 2, (y0 + y1) / 2];
  }

  /**
   * Cell indices of the level's outcrops: solid rock columns up to the cell's top, built with no floor tile
   * (compile/realize/floors.ts, fill.ts).
   */
  outcropCells(): ReadonlySet<number> {
    this.outcrops ??= new Set(
      (this.level.outcrops ?? []).flatMap((o) =>
        o.cells.map(([x, y]) => this.index(x, y)).filter((i) => i >= 0),
      ),
    );
    return this.outcrops;
  }

  /**
   * The composed object whose ground plan cell (x, y) of the finished level is, or null: a cell of one of its own areas
   * (decks, rooms aboard, gangway, the water cut and bed it stands in) or one its body's pieces cover on this level. The
   * resolved level's reading of resolve/level/grid.ts `ResolveGrid.objectAt`, for the passes after resolve (realize,
   * verify, the review): nothing of the level's own is laid there.
   */
  objectAt(x: number, y: number): string | null {
    if (this.objects === undefined) {
      const m = new Map<number, string>();
      const L = this.level;
      for (let i = 0; i < L.cells.area.length; i++) {
        const o = areaObject(L.areaIds[(L.cells.area[i] ?? 0) - 1]);
        if (o !== null) m.set(i, o);
      }
      for (const a of L.arrangements ?? []) {
        if (!isObjectBody(a)) continue;
        const o = objectOf(a.id);
        if (o === null) continue;
        for (const [cx, cy] of a.cells) {
          const i = this.index(cx, cy);
          if (i >= 0 && !m.has(i)) m.set(i, o);
        }
      }
      this.objects = m;
    }
    return this.objects.get(this.index(x, y)) ?? null;
  }

  /** Absolute walkable floor top of (x, y): elevation + floor thickness (0.5) + the cell's height. */
  top(x: number, y: number): number {
    const i = this.index(x, y);
    return this.level.elevation + (i < 0 ? 0 : (this.level.cells.height[i] ?? 0) / 4) + 0.5;
  }

  // (a FloorStack: the per-cell level above and below, `levelOver` / `levelUnder`)
  get elevation(): number {
    return this.level.elevation;
  }

  floorHeightAt(x: number, y: number): number {
    const i = this.index(x, y);
    return i < 0 ? 0 : (this.level.cells.height[i] ?? 0) / 4;
  }

  hasFloorAt(x: number, y: number): boolean {
    return this.cell(x, y).floor;
  }

  /** The ground beside a cell as the fill under a raised floor reads it, for `floorFootAt`. */
  private besideGround: ((x: number, y: number) => number) | undefined;

  floorFootAt(x: number, y: number): number {
    const profile = this.profile;
    if (profile === undefined)
      throw new Error(
        "LevelGrid.floorFootAt needs the plan's generator profile (new LevelGrid(level, theme, profile))",
      );
    const c = this.cell(x, y);
    // a deck has air under it; an object's deck or room stands on its hull (compile/realize/fill.ts)
    if (
      !c.floor ||
      (c.flags & CELL_FLAG.BRIDGE) !== 0 ||
      carriedFloor(this.level.id, this.level.areaIds[c.area - 1], this.level.areas[c.area - 1]?.building)
    )
      return c.height;
    if (this.besideGround === undefined) {
      const L = this.level;
      const outside = groundOutside(L, profile.foundation);
      const under = new Map<number, number>();
      for (const b of L.bridges ?? [])
        b.cells.forEach(([bx, by], j) => under.set(this.index(bx, by), (b.under[j] ?? b.deck) / 4));
      this.besideGround = (bx, by) => {
        const i = this.index(bx, by);
        if (i < 0) return outside;
        const g = under.get(i);
        if (g !== undefined) return g;
        const n = this.cell(bx, by);
        return n.open ? n.height : 0;
      };
    }
    const ground = this.besideGround;
    const lowest = Math.min(ground(x, y - 1), ground(x + 1, y), ground(x, y + 1), ground(x - 1, y));
    return floorFoot(
      {
        height: c.height,
        lowestBeside: lowest,
        material: c.material,
        outcrop: this.outcropCells().has(this.index(x, y)),
      },
      profile.flushRaisedFloors,
    );
  }
}

/**
 * Whether an area's floor is carried by what it belongs to, with nothing built under it: a composed object's deck or
 * room stands on its hull, and (generator 8, a storey level) a building's storey room on the building's walls. Realize
 * lays no fill under it (compile/realize/fill.ts) and the level above reads no fill there (`floorFootAt`).
 */
export function carriedFloor(
  levelId: string,
  areaId: string | undefined,
  building: string | undefined,
): boolean {
  return areaObject(areaId) !== null || (building !== undefined && storeyLevelOf(levelId) !== null);
}

/** The lowest ground of a level (relative tiles, at most 0): its open cells and the ground under its bridges. */
export function lowestGround(L: ResolvedLevel): number {
  let lowest = 0;
  for (let i = 0; i < L.bounds.w * L.bounds.h; i++)
    if (L.cells.state[i] === CELL.OPEN) lowest = Math.min(lowest, (L.cells.height[i] ?? 0) / 4);
  for (const b of L.bridges ?? []) for (const q of b.under) lowest = Math.min(lowest, q / 4);
  return lowest;
}

/**
 * The ground outside a level's bounds as realize builds its edge (tiles over its elevation): with a foundation
 * (generator 2, `foundation`) its lowest ground or the foundation's depth, whichever is lower; else 0.
 */
export function groundOutside(L: ResolvedLevel, foundation: boolean): number {
  return foundation ? Math.min(lowestGround(L), -(L.foundation ?? 0)) : 0;
}

/**
 * How far down the solid under a floor cell reaches (tiles over its level's elevation), given the lowest ground beside
 * it: an outcrop's rock column stands from that ground or the level's base, whichever is lower; any other floor stands
 * on nothing below its own height where it is no higher than the ground beside it, or (generator 4
 * `flushRaisedFloors`) raised no more than its own slab over built ground, else on the fill or cliff blocks realize
 * stacks down to the ground beside it. THE rule: compile/realize/fill.ts lays by it, and the level above a cell reads
 * its underside by it (`floorUndersideOf`), at resolve (ResolveGrid.floorFootAt) and after (`LevelGrid.floorFootAt`).
 */
export function floorFoot(
  cell: {
    readonly height: number;
    readonly lowestBeside: number;
    readonly material: Material | null;
    readonly outcrop: boolean;
  },
  flushRaisedFloors: boolean,
): number {
  const { height, lowestBeside, material } = cell;
  if (cell.outcrop) return Math.min(lowestBeside, 0);
  if (height <= lowestBeside + FLOOR_EPS) return height;
  if (
    flushRaisedFloors &&
    height - lowestBeside <= BUILD_CONSTANTS.floorThickness + FLOOR_EPS &&
    material !== null &&
    !isCliffGround(material) &&
    !isWater(material)
  )
    return height;
  return lowestBeside;
}

// ───────────────────────────── the level above and below a cell ─────────────────────────────

/**
 * A level as "which level is over (or under) this cell" reads it: its elevation, the floor height of a plan cell (tiles
 * over the elevation, 0 outside the level), whether it has floor there, and how far down the solid under that floor
 * reaches (`floorFoot`: the floor's own height, or lower where fill stands under it). The resolver's grid
 * (ResolveGrid) and the finished level's (`LevelGrid`) are both one.
 */
export interface FloorStack {
  readonly elevation: number;
  floorHeightAt(x: number, y: number): number;
  hasFloorAt(x: number, y: number): boolean;
  floorFootAt(x: number, y: number): number;
}

/** Floors closer than this (tiles) count as touching. */
const FLOOR_EPS = 1e-6;

/** The top of a level's floor at plan cell (x, y), absolute: its elevation, the cell's height and the floor's slab. */
export const floorTopOf = (l: FloorStack, x: number, y: number): number =>
  l.elevation + l.floorHeightAt(x, y) + BUILD_CONSTANTS.floorThickness;

/**
 * The underside of what a level builds under its floor at plan cell (x, y), absolute: its elevation plus how far down
 * the solid reaches there (the floor's own height, or the fill under a raised floor's edge: `floorFoot`).
 */
export const floorUndersideOf = (l: FloorStack, x: number, y: number): number =>
  l.elevation + l.floorFootAt(x, y);

/**
 * The level over plan cell (x, y) of `self` (generator 8, `ceilingPerCell`): of `levels` (self among them or not), the
 * one with floor at that cell whose floor top there is the nearest above self's floor top there, or null. Each level's
 * floor is read cell by cell (its elevation plus the cell's height), so a level stacked over part of another, or one
 * whose floors stand at different heights (a building's upper storeys, each at its own floor), is over only the cells
 * it covers, at the height it covers them. A level is over the cell however low what it builds under that floor
 * reaches (`floorUndersideOf`): its fill, or this cell's own raised floor, may stand into it, and the clear height
 * between is then nothing or less. Ties: the first in `levels`. THE question "what is above this cell": the ceiling
 * things are lifted under asks it.
 */
export function levelOver<T extends FloorStack>(
  self: FloorStack,
  levels: readonly T[],
  x: number,
  y: number,
): T | null {
  const top = floorTopOf(self, x, y);
  let best: T | null = null;
  let at = Infinity;
  for (const l of levels) {
    if ((l as FloorStack) === self || !l.hasFloorAt(x, y)) continue;
    const lt = floorTopOf(l, x, y);
    if (lt <= top + FLOOR_EPS || lt >= at) continue;
    best = l;
    at = lt;
  }
  return best;
}

/**
 * The level under plan cell (x, y) of `self` (generator 8, `ceilingPerCell`): of `levels`, the one with floor at that
 * cell whose floor top there is the nearest below self's floor top there, or null (`levelOver` the other way: what a
 * floor opening looks into).
 */
export function levelUnder<T extends FloorStack>(
  self: FloorStack,
  levels: readonly T[],
  x: number,
  y: number,
): T | null {
  const top = floorTopOf(self, x, y);
  let best: T | null = null;
  let at = -Infinity;
  for (const l of levels) {
    if ((l as FloorStack) === self || !l.hasFloorAt(x, y)) continue;
    const lt = floorTopOf(l, x, y);
    if (lt >= top - FLOOR_EPS || lt <= at) continue;
    best = l;
    at = lt;
  }
  return best;
}
