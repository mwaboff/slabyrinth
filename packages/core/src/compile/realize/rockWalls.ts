/**
 * Realize, rock wall pass: the full-cell wall columns the wall runs gathered (generator 2: reaching down to the
 * level's lowest floor and varying in height), and the generator-3 rock mass behind and over cave walls
 * (gen/cavewall.ts), which replaces the columns it covers.
 * Reads: the full-cell columns (walls.ts), `outsideGround`, the solid shell (solidShell.ts: which solid cells the rock
 * may take), the level's edges, features and cells, the levels above (ceiling). Writes: wall and feature placements
 * (and corrects the boxes of turned tiles).
 */
import type { Placement } from "../../contracts/compiler";
import type { ThemeId } from "../../contracts/plan";
import { CELL, CELL_FLAG, EDGE } from "../../contracts/resolved";
import {
  planCaveWall,
  type CaveWallInput,
  type CoverRect,
  type WallFace,
  type WallShape,
} from "../../gen/cavewall";
import { measuredShape } from "../../palette/pieceShape";
import { ValueNoise } from "../../gen/noise";
import { mapWideLevels } from "../../objects/siteIds";
import { levelCeiling } from "../../plan/levels";
import { ONE_CELL } from "../../palette/filters";
import type { ResolvedVariant } from "../../palette/resolve";
import {
  CAVE_CAP_ROLE,
  CAVE_MASS_ROLE,
  CLIFF_CREST_ROLE,
  CLIFF_FACE_ROLE,
  NATURAL_WALL_ROLE,
  featureRole,
} from "../../palette/roles";
import { placementBox, rotateXZ, storedPosition } from "../geometry";
import { h32Utf16, hashUnitUtf16 } from "../../util/hash";
import { snapTile, TILE_STEP_ACROSS, TILE_STEP_UP, tileGridBelow } from "../../util/tileGrid";
import { ROCK_WALL_CLOSED, WALL_SAMPLE_INSET } from "../verify/limits";
import { seeThroughFaces, type SightLine } from "./rockSight";
import { maxOf, minOf } from "../../util/lists";

/** A raised column stands this far over the highest line of sight it closes (tiles: a reading's step up). */
const SIGHT_HEADROOM = 0.25;
import { EPS, type RealizeLevel } from "./level";
import type { SolidShellPlan } from "./solidShell";
import type { FullCellColumn, FullCellColumns } from "./walls";

/** A face of the rock mass: a column cell of a cave wall, with its theme. */
type MassFace = WallFace & { theme: ThemeId };

/** A wall face of the rock mass and its column: where it stands, whether it is built, how to build or raise it. */
export interface LeftColumn {
  readonly x: number;
  readonly y: number;
  /** The lowest and the highest base of the edges it closes, and their top. */
  readonly base: number;
  readonly high: number;
  readonly top: number;
  /** Was the column built as fill (no mass piece closed the face)? */
  built: boolean;
  readonly build: () => void;
  /** Lays blocks over the column's top up to `to` (absolute tiles), under the level above; returns how many. */
  readonly extend: (to: number) => number;
}

/**
 * The rock walls of a level; returns the rock mass's face columns (generator 8 `tilesOnGrid`: `closeOpenedFaces`
 * builds or raises the column of a face left open).
 */
export function layRockWalls(
  lv: RealizeLevel,
  fullCells: FullCellColumns,
  shellPlan: SolidShellPlan,
): LeftColumn[] {
  const { L, elev } = lv;
  const { resolved, seed, profile } = lv.ctx;
  // the extra blocks never rise through the floor of a level stacked above (verify_pokes_into_level_above); a
  // building's storey level holds only its buildings' storeys, no ceiling over the rest of the map
  const ceiling = levelCeiling(mapWideLevels(resolved.levels), elev);
  const wallNoise = new ValueNoise(h32Utf16(`${seed}:${L.id}:walltops`));
  const massFaces: MassFace[] = [];
  /** The columns of the mass faces, built after the mass where no mass piece closes the face cell. */
  const columnLater = new Map<string, () => void>();
  const planned: LeftColumn[] = [];
  for (const c of fullCells.values()) {
    const col = planColumn(lv, c, ceiling, wallNoise);
    if (!col) continue;
    // generator 3: the column is only the fill of a wall of rock mass (gen/cavewall.ts); it is built below, where no
    // mass piece closes the face cell
    if (profile.caveRockMass && c.roleName === NATURAL_WALL_ROLE) {
      massFaces.push({ x: c.x, y: c.y, base: col.base, top: col.top, edgeBase: c.base, theme: c.theme });
      columnLater.set(`${c.x},${c.y}`, col.build);
      planned.push({
        x: c.x,
        y: c.y,
        base: c.base,
        high: c.highestBase,
        top: c.top,
        built: false,
        build: col.build,
        extend: col.extend,
      });
    } else col.build();
  }
  if (massFaces.length > 0) layRockMass(lv, massFaces, shellPlan, ceiling, columnLater);
  // the wall columns left as fill (all of them where no mass was planned)
  for (const build of columnLater.values()) build();
  for (const c of planned) c.built = columnLater.has(`${String(c.x)},${String(c.y)}`);
  return planned;
}

/**
 * Generator 8 (`tilesOnGrid`): after the grid net, the face columns the mass had closed are built where the face is
 * open after all: the face cell's middle, from a sample over its foot to ROCK_WALL_CLOSED up (the verifier's points),
 * not inside a wall or fill piece of the level; or a line of sight crossing the rock there as drawn (rockSight.ts: a
 * slit between the mass's pieces their boxes do not show). Returns how many it built.
 */
export function closeOpenedFaces(lv: RealizeLevel, left: readonly LeftColumn[]): number {
  if (!lv.ctx.profile.tilesOnGrid || left.length === 0) return 0;
  const { placements, ctx } = lv;
  const solidNow = (): Placement[] =>
    placements.filter((p) => p.role === "wall" || p.role === "wall_post" || p.role === "fill");
  const solid = solidNow();
  // the faces a line of sight crosses through the rock as drawn (rockSight.ts): a slit between the mass's pieces
  const sightOf = (cols?: readonly LeftColumn[]): Map<string, SightLine[]> =>
    seeThroughFaces(
      lv.L,
      ctx.frame,
      solidNow().flatMap((p) => {
        const info = ctx.placed.get(p);
        return info ? [{ asset: p.asset, geom: info.geom, box: info.box, turn: ctx.turns.get(p) ?? 0 }] : [];
      }),
      cols && new Set(cols.map((c) => `${String(c.x)},${String(c.y)}`)),
    );
  const covered = (x: number, z: number, y: number): boolean =>
    solid.some((p) => {
      const b = ctx.placed.get(p)?.box;
      // (the point strictly inside, as the verifier reads it: a box whose side the grid put on the point does not hold it)
      return (
        !!b &&
        b.min.x < x - 0.005 &&
        b.max.x > x + 0.005 &&
        b.min.z < z - 0.005 &&
        b.max.z > z + 0.005 &&
        b.min.y <= y + 0.01 &&
        b.max.y >= y - 0.01
      );
    });
  const key = (c: LeftColumn): string => `${String(c.x)},${String(c.y)}`;
  let built = 0;
  // the faces open at the verifier's points
  for (const c of left) {
    if (c.built) continue;
    const at = ctx.frame.point(c.x + 0.5, c.y + 0.5);
    // (each edge it closes is sampled from its own base: the lowest and the highest)
    const heights = [c.base, c.high].flatMap((b) => [
      b + WALL_SAMPLE_INSET,
      Math.min(c.top, b + ROCK_WALL_CLOSED) - WALL_SAMPLE_INSET,
    ]);
    if (heights.every((h) => covered(at.x, at.z, h))) continue;
    c.build();
    c.built = true;
    built++;
  }
  // then each face a line of sight crosses: its column built, or raised over the line, or one stood where the walls
  // planned none; until none is crossed (a column that closes one face can leave a notch beside the next)
  const byKey = new Map(left.map((c) => [key(c), c]));
  for (let round = 0; round < SIGHT_ROUNDS; round++) {
    let changed = 0;
    // (a line by a cell's edge runs between this cell's piece and the next one's: both get their column, which meet
    // flush where pieces that stop short of their boxes leave a slit)
    const todo = new Map<string, SightLine[]>();
    for (const [k, lines] of sightOf()) {
      const [x = 0, y = 0] = k.split(",").map(Number);
      for (const l of lines) {
        const step = l.across < SIGHT_EDGE ? -1 : l.across > 1 - SIGHT_EDGE ? 1 : 0;
        const ns = l.side === "N" || l.side === "S";
        for (const [cx, cy] of step === 0 ? [[x, y]] : [[x, y], ns ? [x + step, y] : [x, y + step]]) {
          if (lv.V.inBounds(cx ?? x, cy ?? y) && lv.V.cell(cx ?? x, cy ?? y).open) continue;
          const kk = `${String(cx)},${String(cy)}`;
          todo.set(kk, [...(todo.get(kk) ?? []), l]);
        }
      }
    }
    for (const [k, lines] of todo) {
      const [x = 0, y = 0] = k.split(",").map(Number);
      if (!lv.V.inBounds(x, y)) continue;
      let c = byKey.get(k);
      if (!c) {
        c = faceColumn(lv, x, y, minOf(lines.map((l) => l.floor)));
        if (!c) continue;
        byKey.set(k, c);
      }
      if (!c.built) {
        c.build();
        c.built = true;
        changed++;
      } else if (c.extend(maxOf(lines.map((l) => l.height)) + SIGHT_HEADROOM) > 0) changed++;
    }
    built += changed;
    if (changed === 0) break;
  }
  return built;
}

/** A line within this of a face cell's edge (as a share of the cell) runs by the joint with the next cell's piece. */
const SIGHT_EDGE = 0.1;

/** Rounds of the line-of-sight closing (each round's columns can leave a notch beside the next face). */
const SIGHT_ROUNDS = 4;

/**
 * Generator 8: a column of the theme's natural wall blocks (1x1) for rock cell (x, y), where the walls planned none:
 * stacked on the grid from the step at or below `from` less a step (its foot hidden under the floor beside it), one
 * block when built, raised block by block, under the level above; undefined when the palette has no such block.
 */
function faceColumn(lv: RealizeLevel, x: number, y: number, from: number): LeftColumn | undefined {
  const { L, V, elev, emit, blockTurn } = lv;
  const { lookup, pick, frame, resolved } = lv.ctx;
  const r1 = lookup(L.id, V.cell(x, y).theme, [NATURAL_WALL_ROLE], ONE_CELL);
  const v = r1 ? pick(r1.variants, `${L.id}:wallblock:${String(x)},${String(y)}`) : undefined;
  if (!v) return undefined;
  const ceiling = levelCeiling(mapWideLevels(resolved.levels), elev);
  const m = frame.rectMin(x, y, 1, 1);
  const base = tileGridBelow(from - TILE_STEP_UP, TILE_STEP_UP);
  let raised = 0;
  const extend = (to: number): number => {
    let added = 0;
    while (base + raised * v.unitHeight < to - EPS && base + (raised + 1) * v.unitHeight <= ceiling + EPS) {
      emit(
        v,
        "wall",
        m.x,
        base + raised * v.unitHeight,
        m.z,
        v.rot + blockTurn(v, `${String(x)},${String(y)}:${String(raised)}`),
        {
          cell: [x, y],
          elementId: NATURAL_WALL_ROLE,
        },
      );
      raised++;
      added++;
    }
    return added;
  };
  return {
    x,
    y,
    base,
    high: from,
    top: base,
    built: false,
    build: () => {
      extend(base + v.unitHeight);
    },
    extend,
  };
}

/**
 * One full-cell column: its span and how to build it, or null when the palette has no 1x1 piece. Generator 2
 * (`rockWallSkirt`): rock walls reach down to the lowest floor of the level (nothing below the room shows from outside)
 * and vary in height like a natural cave (0, 1 or 2 extra blocks from seeded value noise).
 */
function planColumn(
  lv: RealizeLevel,
  c: FullCellColumn,
  ceiling: number,
  wallNoise: ValueNoise,
): { base: number; top: number; build: () => void; extend: (to: number) => number } | null {
  const { L, elev, blockTurn, emit } = lv;
  /** The column's cell as its seeded picks name it. */
  const k = `${c.x},${c.y}`;
  const { seed, profile, frame, lookup, pick } = lv.ctx;
  const rockSkirt = profile.rockWallSkirt;
  const r1 = lookup(L.id, c.theme, [c.roleName], ONE_CELL);
  const v = r1 ? pick(r1.variants, `${L.id}:wallblock:${k}`) : undefined;
  if (!v) return null;
  const m = frame.rectMin(c.x, c.y, 1, 1);
  let base = c.base;
  let top = c.top;
  // generator 4 (`columnsCloseHighestFloor`): a low stretch must still close the highest floor it walls in (verify
  // measures every face it closes, ROCK_WALL_CLOSED above that face's floor), not only the lowest
  const floorTop = profile.columnsCloseHighestFloor ? c.highestBase : c.base;
  if (rockSkirt) {
    base = Math.min(base, elev + lv.outsideGround);
    // clustered: broad noise picks masses (up to 3 blocks taller) and a few lower stretches (1 block down, never
    // below a tile above the floor), a per-cell hash breaks up runs of equal columns
    const nz = wallNoise.sample(c.x / 4, c.y / 4) * 0.8 + hashUnitUtf16(seed, c.x, c.y, "wt") * 0.2;
    let extra = nz < 0.22 ? -1 : nz < 0.45 ? 0 : nz < 0.62 ? 1 : nz < 0.8 ? 2 : 3;
    // generator 3: the column is the closing skin of a wall of rock mass (gen/cavewall.ts): lower, in uneven runs
    if (profile.caveRockMass && c.roleName === NATURAL_WALL_ROLE) extra = nz < 0.3 ? -1 : nz < 0.72 ? 0 : 1;
    if (extra < 0 && top - v.unitHeight < floorTop + ROCK_WALL_CLOSED) extra = 0;
    // a column that closes the mouth of a chasm or pit (its wall reaches below the floor) is never one of the low
    // stretches, and stands at least a block taller, so nothing glows over it from inside
    if (c.base < elev + 0.5 - 0.75) extra = Math.max(extra, 1);
    while (extra > 0 && top + extra * v.unitHeight > ceiling + EPS) extra--;
    top += extra * v.unitHeight;
  }
  const n = Math.max(1, Math.ceil((top - base) / v.unitHeight - EPS));
  // generator 2: a block that would rise through the floor above is dropped to sit just under it (overlapping the
  // block below), so a stacked cave keeps its wall closed without poking into the level above
  const yAt = (s: number): number => {
    const y = base + s * v.unitHeight;
    return rockSkirt && y + v.unitHeight > ceiling + EPS && ceiling - v.unitHeight >= base - EPS
      ? ceiling - v.unitHeight
      : y;
  };
  const block = (s: number, y: number): void => {
    emit(v, "wall", m.x, y, m.z, v.rot + (rockSkirt ? blockTurn(v, `${k}:${s}`) : 0), {
      cell: [c.x, c.y],
      elementId: c.roleName,
    });
  };
  const build = (): void => {
    for (let s = 0; s < n; s++) block(s, yAt(s));
  };
  // (blocks over the column's top, never into the level above)
  let raised = n;
  const extend = (to: number): number => {
    let added = 0;
    while (base + raised * v.unitHeight < to - EPS && base + (raised + 1) * v.unitHeight <= ceiling + EPS) {
      block(raised, base + raised * v.unitHeight);
      raised++;
      added++;
    }
    return added;
  };
  return { base, top: base + n * v.unitHeight, build, extend };
}

/**
 * Generator 3 (`caveRockMass`): the rock mass behind and over the wall columns (gen/cavewall.ts), one plan per theme.
 * A face cell the mass closes loses its column (`columnLater`).
 */
function layRockMass(
  lv: RealizeLevel,
  massFaces: readonly MassFace[],
  shellPlan: SolidShellPlan,
  ceiling: number,
  columnLater: Map<string, () => void>,
): void {
  const { L, V, placements, topOf, emit, rebox } = lv;
  const { seed, profile, frame, orientation } = lv.ctx;
  const { shell } = shellPlan;
  const { edgeBlocked, taken } = massKeepClear(lv);
  const inLevelState = (x: number, y: number): number =>
    V.inBounds(x, y) ? (L.cells.state[(y - L.bounds.y) * V.w + (x - L.bounds.x)] ?? CELL.VOID) : -1;
  for (const theme of new Set(massFaces.map((f) => f.theme))) {
    const { vars, shapes } = massShapes(lv, theme);
    if (!shapes.some((s) => s.family !== "toe")) continue;
    const faces = massFaces.filter((f) => f.theme === theme);
    const plan = planCaveWall({
      seed: h32Utf16(`${seed}:${L.id}:cavemass`),
      faces,
      bounds: { x: L.bounds.x, y: L.bounds.y, w: V.w, h: V.h },
      // (a level of rooms and caves: the cells the shell owns are not the rock's, gen/solidMass.ts)
      rock: (x, y) => inLevelState(x, y) === CELL.SOLID && (shell?.rockMayTake(x, y) ?? true),
      open: (x, y) => V.cell(x, y).open,
      floorTop: (x, y) => topOf(V.cell(x, y)),
      toeOk: (x, y) => {
        const c = V.cell(x, y);
        return (
          c.floor &&
          (c.flags & (CELL_FLAG.PATH | CELL_FLAG.LINK | CELL_FLAG.WATER | CELL_FLAG.NO_FLOOR)) === 0 &&
          !taken.has(`${x},${y}`) &&
          !edgeBlocked.has(`${x},${y}`) &&
          // (never on a composed object's ground: resolve/levelGrid.ts LevelGrid.objectAt)
          V.objectAt(x, y) === null
        );
      },
      shapes,
      ceiling,
      // generator 4: solid rock, filled from the foot with no see-through gap
      ...(profile.solidCaveRock ? { solidCaveRock: true } : {}),
      // generator 8: its tiles laid on the game's grid as the plan chooses them
      ...(profile.tilesOnGrid ? { grid: massGrid(lv, vars) } : {}),
    });
    for (const f of faces) if (!plan.columns.has(`${f.x},${f.y}`)) columnLater.delete(`${f.x},${f.y}`);
    for (const pc of plan.pieces) {
      const q = vars[pc.shape];
      if (!q) continue;
      const deg = (((frame.planDegreesToWorld(pc.rot) + q.rot) % 360) + 360) % 360;
      const c = frame.point(pc.cx, pc.cy);
      const src: Placement["source"] = {
        cell: [Math.floor(pc.cx), Math.floor(pc.cy)],
        elementId: pc.family === "toe" ? "cave_foot" : pc.family === "cap" ? "cave_cap" : "cave_mass",
      };
      const role = pc.family === "toe" ? "feature" : "wall";
      // generator 6 (`tilesStoredByFootprint`): a tile is stored at the min corner of its turned footprint at every
      // turn, the game's rule (compile/geometry.ts storedPosition), so it stands centred where it was planned; before,
      // it was stored as if turned about its corner, and stood up to its own size off its plan (in the floor beside it)
      if (profile.tilesStoredByFootprint && q.geom.originAt === "minCorner") {
        const at = storedPosition(q.geom, c.x, pc.base, c.z, deg * frame.o.rotSense);
        emit(q, role, at.x, at.y, at.z, deg, src);
        continue;
      }
      const off = rotateXZ(q.geom.boundsCenter.x, q.geom.boundsCenter.z, deg * frame.o.rotSense);
      emit(q, role, c.x - off.x, pc.base, c.z - off.z, deg, src);
      // a tile (corner-origin) piece turned off the quarter turns: its box is the turned outline's (the box of a
      // corner-origin piece is only right for quarter turns)
      const last = placements[placements.length - 1];
      if (last && q.geom.originAt === "minCorner")
        rebox(
          last,
          placementBox(
            { ...q.geom, originAt: "other" },
            last.x,
            last.y,
            last.z,
            last.rot * orientation.rotSense,
          ),
        );
    }
  }
}

/**
 * Generator 8 (`tilesOnGrid`): where the game draws a mass piece as layRockMass stores it (CaveWallInput.grid): the
 * centre at which its stored corner (its turned footprint's, plus the variant's offset) stands on the half-tile grid,
 * and its base at or below on the quarter-tile grid.
 */
function massGrid(lv: RealizeLevel, vars: readonly ResolvedVariant[]): NonNullable<CaveWallInput["grid"]> {
  const { frame } = lv.ctx;
  // (a plan step south is a world step along z, either way)
  const zSign = frame.planVector(0, 1).z;
  return {
    centre: (shape, cx, cy, rot) => {
      const q = vars[shape.id];
      if (!q) return [cx, cy];
      const deg = (((frame.planDegreesToWorld(rot) + q.rot) % 360) + 360) % 360;
      const c = frame.point(cx, cy);
      const at = storedPosition(q.geom, c.x, 0, c.z, deg * frame.o.rotSense);
      const [x, z] = [at.x + q.offset.x, at.z + q.offset.z];
      return [cx + snapTile(x, TILE_STEP_ACROSS) - x, cy + (snapTile(z, TILE_STEP_ACROSS) - z) * zSign];
    },
    base: (shape, b) => {
      const off = vars[shape.id]?.offset.y ?? 0;
      return tileGridBelow(b + off, TILE_STEP_UP) - off;
    },
  };
}

/**
 * Generator 8: a mass piece's drawn cover over the plan at each quarter turn (CaveWallInput shapes' `cover`), from its
 * measured shape (palette/pieceShapes.ts): its drawn box, less the quadrant at the inside corner of a corner or a curve
 * (where a corner piece has no rock), turned and stored as layRockMass stores it. None when it was never measured.
 */
function measuredCover(lv: RealizeLevel, q: ResolvedVariant): Pick<WallShape, "cover"> {
  const m = measuredShape(q.wanted, q.geom);
  if (!m) return {};
  const { frame } = lv.ctx;
  const [x0, , z0, x1, , z1] = m.visible;
  const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  // the drawn box in the piece's own axes (x east, z north at turn 0), less the inside quadrant
  const local: Array<[number, number, number, number]> =
    (m.outline === "corner" || m.outline === "curve") && m.inside
      ? m.inside.startsWith("S")
        ? [[x0, x1, mz, z1], m.inside.endsWith("W") ? [mx, x1, z0, mz] : [x0, mx, z0, mz]]
        : [[x0, x1, z0, mz], m.inside.endsWith("W") ? [mx, x1, mz, z1] : [x0, mx, mz, z1]]
      : [[x0, x1, z0, z1]];
  const zSign = frame.planVector(0, 1).z;
  const cover: Record<number, CoverRect[]> = {};
  for (const rot of [0, 90, 180, 270]) {
    const cw = ((((frame.planDegreesToWorld(rot) + q.rot) % 360) + 360) % 360) * frame.o.rotSense;
    cover[rot] = local.map(([a0, a1, b0, b1]) => {
      const corners = [rotateXZ(a0, b0, cw), rotateXZ(a1, b1, cw)];
      // world offsets to plan offsets (a plan step south is a world step along z, either way)
      const xs = corners.map((c) => c.x);
      const ys = corners.map((c) => c.z * zSign);
      return { x0: minOf(xs), x1: maxOf(xs), y0: minOf(ys), y1: maxOf(ys) };
    });
  }
  return { cover };
}

/** Cells the mass's foot stones keep clear of ("x,y"): within 2 of an opening or stair edge, within 1 of a feature. */
function massKeepClear(lv: RealizeLevel): { edgeBlocked: Set<string>; taken: Set<string> } {
  const { L, V } = lv;
  const edgeBlocked = new Set<string>();
  for (const orient of ["h", "v"] as const) {
    const g = V.edges(orient);
    for (let y = L.bounds.y; y <= L.bounds.y + V.h; y++)
      for (let x = L.bounds.x; x <= L.bounds.x + V.w; x++) {
        const e = orient === "h" ? V.hEdge(x, y) : V.vEdge(x, y);
        if (e < 0 || (g.kind[e] !== EDGE.OPENING && g.kind[e] !== EDGE.STAIR)) continue;
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) edgeBlocked.add(`${x + dx},${y + dy}`);
      }
  }
  const taken = new Set<string>();
  for (const f of L.features)
    for (let y = f.at[1]; y < f.at[1] + f.size[1]; y++)
      for (let x = f.at[0]; x < f.at[0] + f.size[0]; x++)
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) taken.add(`${x + dx},${y + dy}`);
  return { edgeBlocked, taken };
}

/** The pieces a theme builds its rock mass from (`vars[shape.id]` is each shape's variant). */
function massShapes(lv: RealizeLevel, theme: ThemeId): { vars: ResolvedVariant[]; shapes: WallShape[] } {
  const { L } = lv;
  const { lookup } = lv.ctx;
  const vars: ResolvedVariant[] = [];
  const shapes: WallShape[] = [];
  const add = (
    roleName: string,
    family: WallShape["family"],
    ok: (q: ResolvedVariant) => boolean,
    lift?: (q: ResolvedVariant) => number,
  ): void => {
    const r = lookup(L.id, theme, [roleName], undefined, true);
    for (const q of r?.variants ?? []) {
      if (q.weight <= 0 || !ok(q)) continue;
      shapes.push({
        id: vars.length,
        family,
        w: q.geom.size.x,
        d: q.geom.size.z,
        h: q.geom.size.y,
        weight: q.weight,
        ...(lift === undefined ? {} : { lift: lift(q) }),
        // generator 6 (`tilesStoredByFootprint`): the game draws a tile at quarter turns only
        ...(lv.ctx.profile.tilesStoredByFootprint && q.geom.originAt === "minCorner"
          ? { quarterTurns: true }
          : {}),
        // generator 8 (`tilesOnGrid`): its cover is its measured drawn shape, not its collider less a margin
        ...(lv.ctx.profile.tilesOnGrid && q.geom.originAt === "minCorner" ? measuredCover(lv, q) : {}),
      });
      vars.push(q);
    }
  };
  // one rock family per cave: the Cavern kit (cliff.cave_mass), the tone of the wall columns; themes without it build
  // the mass from their own cliff band rock (crest boulders and faces)
  add(CAVE_MASS_ROLE, "A", () => true);
  const kit = shapes.length > 0;
  if (!kit) {
    add(CLIFF_CREST_ROLE, "A", (q) => q.geom.size.y >= 1.2);
    add(CLIFF_FACE_ROLE, "A", () => true);
  }
  // flat sheets close the far part of a deep band
  if (kit) add(CAVE_CAP_ROLE, "cap", () => true);
  // foot stones: the kit's low stone, else small rocks and rubble
  if (kit)
    add(
      CAVE_MASS_ROLE,
      "toe",
      (q) => q.geom.size.y <= 1.05,
      () => 0,
    );
  else {
    add(
      featureRole("rock"),
      "toe",
      (q) => q.geom.size.y <= 0.8 && q.geom.size.x >= 0.9,
      () => 0,
    );
    add(
      featureRole("rubble"),
      "toe",
      (q) => q.geom.size.y <= 0.8 && q.geom.size.x >= 0.8,
      () => 0,
    );
  }
  return { vars, shapes };
}
