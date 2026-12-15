/**
 * Built interiors (generator 4): room floors and steps before the edges (step 4), and, with the features (step 9),
 * the default dressing of rooms by purpose and the rubble at the foot of rough walls.
 * Reads: the areas' room class (purpose, abandoned), interior character and rough finish, the theme's floors and the
 * palette's floor tile sizes and room pieces, which areas a corridor opens on, link cells, the walls, and read-only,
 * the level's openings and the rims of its floor openings.
 * Writes: room floor materials and the quarter-tile step of a room entered from a corridor (cell heights), the
 * rooms' furniture, things on it and lights (via gen/rooms4), and the wall-foot rubble features (FeatureWork).
 */
import type { AreaKind, Material, Side, Vec2 } from "../../contracts/plan";
import { MATERIALS, PLAN_LIMITS } from "../../contracts/plan";
import type { ResolvedFeature, ResolvedOpening } from "../../contracts/resolved";
import { CELL, CELL_FLAG, EDGE } from "../../contracts/resolved";
import { featureInfo, rotatedSize } from "../../gen/catalog";
import { SIDES, SIDE_STEP } from "../../gen/gridGeometry";
import { isGap, openingWidth } from "../../gen/openingKinds";
import type { PlacementGrid, ScatterResult } from "../../gen/placementGrid";
import { furnishedPurpose } from "../../gen/roomPurpose";
import type { SceneLight } from "../../gen/lightLevels";
import {
  SMALLEST_FURNISHED,
  type LitNeighbour,
  type RoomLightPlan,
  drawLighting,
  dressRoom,
  dressSet,
  lightArea,
} from "../../gen/rooms4";
import { ROOM_TRAITS, roomTakesFire, showsDecay } from "../../gen/roomTraits";
import type { CellRowRecord, CellRowRecords } from "./cellRows";
import { isUnevenWallStyle } from "../../gen/wallStyles";
import { linkCellsOnLevel } from "../../plan/links";
import { elementSeed, h32, hashUnit, subSeed } from "../../util/hash";
import { maxOf, minOf } from "../../util/lists";
import { characterAt, lightIndex } from "../character";
import { storeyLevelOf } from "../../objects/siteIds";
import { FAMILY_ROTATION, purposeFloor } from "../interiorFloors";
import { isBuiltFloor } from "../materials";
import type { FeatureWork } from "./features";
import type { FloorOpeningRecords } from "./floorOpenings";
import type { AreaInfo, ReadOnly, ResolveGrid } from "./grid";
import { type RoomLaid, type RoomShare, essentialsOf } from "../roomDetail";

/** Room floors and the step above the corridor (stepRoomFloors). */
const ROOM_FLOORS = {
  /** A room of more cells keeps to floors that come in big tiles (a 1x1-only tile would take four times the pieces). */
  bigRoomCells: 36,
  /** The smallest tile (in cells) a big room's floor may come in; a floor the palette gives no size for counts as it. */
  bigTileCells: 4,
  /** A room of fewer cells is not raised. */
  minStepCells: 4,
  /** How far a room entered from a corridor is raised (quarter tiles): a step a miniature always climbs. */
  stepQ: 1,
} as const;

/** Rubble at the foot of rough walls (stepWallFootRubble). */
const WALL_FOOT = {
  /** Chance of a pile on a cell against one rough wall. */
  oneWall: 0.28,
  /** Chance of a pile on a cell in a corner (against two or more). */
  corner: 0.5,
  /** Chance a corner pile in a room (never in a corridor) is blocking rubble rather than low debris. */
  blocking: 0.35,
  /** Share of doorways that get piles at their jambs. */
  jambShare: 0.5,
  /** Most piles at one doorway (of its four flanking cells). */
  jambPiles: 2,
  /** Added to a doorway's index so its draw never repeats a cell's draw from the same seed (any large prime). */
  jambSeedOffset: 7919,
} as const;

/** The default dressing of rooms (stepRoomRecipes). */
const RECIPES = {
  /** An area with fewer floor cells is left as it is. */
  minCells: 6,
  /** The plan furnished a room itself when it placed at least this many features per 10 floor cells. */
  ownPer10Cells: 2,
  /** Cells per light (gen/rooms4 lightArea) in a corridor and in a room. */
  corridorLightEvery: 18,
  roomLightEvery: 12,
} as const;

/**
 * Generator 4 (switch `roomFloors`), built interiors (level base solid): rooms are told apart by floor and sit a step
 * above the corridor (resolve/interiorFloors.ts).
 *  (a) a room whose floor is the theme default (the model writes `flagstone` on every room, which says nothing) takes
 *      the floor its purpose asks for in the theme's floor family (gen/roomPurpose.ts, from the purpose the room was
 *      classified with once), else the first built floor that none of the rooms or corridors beside it mostly uses;
 *      corridor-like rooms (a landing, a passage), abandoned rooms and floors the plan chose on purpose are left alone;
 *  (b) a room a corridor opens on (a door or an unwalled boundary, not a wall it merely touches: see
 *      roomsOpeningOnCorridors), with no floorHeight and no height of its own (no dais, hole, steps or link)
 *      is raised a quarter tile; the lip at its door is the step. A miniature climbs half a tile, so a quarter is
 *      always walkable, and walls take their height from the lower floor (resolve/wallspan.ts), so tops stay put.
 * Rooms that hold a link end (stairs, ladder) keep their floor height: the climb lands on the level's own floor top.
 */
export function stepRoomFloors(work: ResolveGrid): void {
  if (!work.profile.roomFloors || work.level.base.type !== "solid") return;
  const rooms = work.areas.filter(
    (a) =>
      a.kind === "room" &&
      !a.isZone &&
      !a.isRoute &&
      !a.isBridge &&
      !a.floorNone &&
      a.area.shape.type !== "route",
  );
  if (rooms.length === 0) return;
  // cells that hold a link end on this level (lower run, the well above it, the landing)
  const linkCells = new Set<number>();
  for (const c of linkCellsOnLevel(work.plan, work.level.id)) {
    const i = work.idx(c[0], c[1]);
    if (i >= 0) linkCells.add(i);
  }
  const cellsOf = new Map<number, number[]>();
  const nbrs = new Map<number, Set<number>>();
  for (const a of work.areas) {
    if (a.isZone) continue;
    cellsOf.set(a.index, work.areaCells(a.index));
  }
  for (const [ai, cells] of cellsOf) {
    const set = new Set<number>();
    for (const i of cells) {
      const [x, y] = work.cellXY(i);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const j = work.idx(x + dx, y + dy);
        if (j < 0 || work.state[j] !== CELL.OPEN) continue;
        const o = work.ownerAt(j)?.index ?? -1;
        if (o >= 0 && o !== ai) set.add(o);
      }
    }
    nbrs.set(ai, set);
  }
  // the floor an area mostly has (a dais or a painted patch does not count)
  const famOf = (ai: number): Material | undefined => {
    const count = new Map<number, number>();
    for (const i of cellsOf.get(ai) ?? []) {
      const m = work.mat[i] as number;
      if (m > 0) count.set(m, (count.get(m) ?? 0) + 1);
    }
    const top = [...count].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0];
    return top === undefined ? undefined : MATERIALS[top[0] - 1];
  };
  // (a) floors
  for (const info of rooms) {
    const td = work.ctx.themeDefaults(info.theme);
    if (!isBuiltFloor(td.floor)) continue;
    if (info.area.floor !== undefined && info.area.floor !== td.floor) continue;
    // the floor stays inside the theme's floor family: stone and earth below ground, wood and a few domestic tiles in
    // an inhabited timber building (the theme's interior character, resolve/themes.ts)
    const family = info.interior.floorFamily;
    const purpose = purposeFloor(info.room.purpose, family);
    // a corridor in all but name keeps the corridor's floor; an abandoned room keeps the level's default floor
    if (purpose === "keep" || info.room.abandoned) continue;
    const ns = [...(nbrs.get(info.index) ?? [])];
    const used = new Set<Material>(ns.map(famOf).filter((m): m is Material => m !== undefined));
    const rotation = FAMILY_ROTATION[family];
    const start =
      elementSeed(work.plan.seed, `${work.level.id}~${info.area.id}~floorfam`, undefined) % rotation.length;
    // a timber building keeps a room's purpose floor even when its neighbours share it (wood beside wood is one building);
    // the difference rule only picks among the rest
    const cand: Material[] = [
      ...(purpose !== null ? [purpose] : []),
      ...rotation.map((_, k) => rotation[(start + k) % rotation.length] as Material),
    ];
    const nCells = (cellsOf.get(info.index) ?? []).length;
    // a big room keeps to floors that come in big tiles
    const { bigRoomCells, bigTileCells } = ROOM_FLOORS;
    const pick = cand.find(
      (m) =>
        (!used.has(m) || (family === "timber" && m === purpose)) &&
        isBuiltFloor(m) &&
        (nCells <= bigRoomCells ||
          (work.ctx.palette.floorTileArea(info.theme, m) ?? bigTileCells) >= bigTileCells),
    );
    if (pick === undefined || pick === td.floor) continue;
    // the room's cells that still hold the floor it claimed (a dais or a painted patch keeps its own)
    const cells = cellsOf.get(info.index) ?? [];
    for (const i of cells)
      if (work.mat[i] === info.floorMat && work.laysOwnFloor(i, info.index)) work.setMaterial(i, pick);
  }
  // (b) a step above the corridor, for a room you enter from one
  const joined = roomsOpeningOnCorridors(work, nbrs);
  for (const info of rooms) {
    if (info.area.floorHeight !== undefined) continue;
    const cells = cellsOf.get(info.index) ?? [];
    if (cells.length < ROOM_FLOORS.minStepCells) continue;
    if (!joined.has(info.index)) continue;
    const clean = cells.every(
      (i) =>
        work.height[i] === 0 &&
        work.laysOwnFloor(i, info.index) &&
        !linkCells.has(i) &&
        ((work.flags[i] as number) &
          (CELL_FLAG.NO_FLOOR |
            CELL_FLAG.LINK |
            CELL_FLAG.STEPS |
            CELL_FLAG.BRIDGE |
            CELL_FLAG.WATER |
            CELL_FLAG.STAIRWELL)) ===
          0,
    );
    if (!clean) continue;
    for (const i of cells) work.height[i] = ROOM_FLOORS.stepQ;
  }
}

/**
 * Rooms (area indexes) a corridor opens on: a plan opening between the two (by `between` or by an `at` edge with a
 * cell of each on its sides), a route corridor that ends on the room, or a shared boundary where no wall stands
 * (neither area builds walls, as in stepEdges). A room that only touches a corridor across a solid wall is not one.
 * Runs before the openings are placed, so it reads the plan's openings, not the edges.
 */
function roomsOpeningOnCorridors(
  work: ResolveGrid,
  nbrs: ReadonlyMap<number, ReadonlySet<number>>,
): Set<number> {
  const out = new Set<number>();
  const kindOf = (ai: number | undefined): AreaKind | undefined =>
    ai === undefined || ai < 0 ? undefined : work.areas[ai]?.kind;
  const pair = (a: number | undefined, b: number | undefined): void => {
    if (a === undefined || b === undefined) return;
    if (kindOf(a) === "room" && kindOf(b) === "corridor") out.add(a);
    if (kindOf(b) === "room" && kindOf(a) === "corridor") out.add(b);
  };
  for (const o of work.level.openings) {
    if (o.between) pair(work.areaIndexById.get(o.between[0]), work.areaIndexById.get(o.between[1]));
    else if (o.at) {
      const [dx, dy] = SIDE_STEP[o.at.side];
      const width = openingWidth(o);
      // the run extends east along a horizontal edge (N/S side), south along a vertical one
      for (let k = 0; k < width; k++) {
        const x = o.at.x + (o.at.side === "N" || o.at.side === "S" ? k : 0);
        const y = o.at.y + (o.at.side === "E" || o.at.side === "W" ? k : 0);
        pair(work.owner(work.idx(x, y)) - 1, work.owner(work.idx(x + dx, y + dy)) - 1);
      }
    }
  }
  for (const info of work.areas) {
    const s = info.area.shape;
    if (info.kind !== "corridor" || s.type !== "route") continue;
    for (const end of [s.from, s.to])
      if (typeof end === "string") {
        const ai = work.areaIndexById.get(end);
        if (ai !== undefined && kindOf(ai) === "room") out.add(ai);
      }
  }
  for (const [ai, set] of nbrs) {
    if (kindOf(ai) !== "room") continue;
    for (const o of set)
      if (kindOf(o) === "corridor" && work.modeOf(ai + 1) !== "auto" && work.modeOf(o + 1) !== "auto")
        out.add(ai);
  }
  return out;
}

/**
 * Generator 4 (switch `wallFootRubble`), rough interiors (level base solid, no structures, dungeon wall styles):
 * rubble at the foot of the walls and either side of about half the doorways, so the join of wall and floor is soft
 * (about 1 pile per 10 floor tiles of a room, the reference interior has 1.1). Low debris mostly; blocking rubble only
 * in a corner or at a jamb of a room, never in a corridor, and never reaching over the cells in front of a doorway
 * (FeatureWork.addGenerated refuses it; a jamb then gets debris). Never on a link, steps, a doorway cell, a cell that
 * holds a feature, or a collapse rim; and (generator 5, `pilesKeepWay`) blocking rubble never where it would cut the
 * floor round it (FeatureWork.cutsFloor): debris instead.
 */
export function stepWallFootRubble(
  work: ResolveGrid,
  features: FeatureWork,
  floorOpenings: ReadOnly<FloorOpeningRecords>,
  openings: readonly ResolvedOpening[],
): void {
  if (!work.profile.wallFootRubble || work.level.base.type !== "solid" || work.structs) return;
  const seed = elementSeed(work.plan.seed, `${work.level.id}~footrubble`, undefined);
  const u = (k: string, i: number): number => hashUnit(seed, k, i);
  const roughSide = (x: number, y: number, s: Side): boolean => {
    const se = work.sideEdge(x, y, s);
    return se !== null && se.e.kind[se.i] === EDGE.WALL && isUnevenWallStyle(se.e.style[se.i]);
  };
  const sides = SIDES;
  // a room someone uses (a furnished purpose, not abandoned) whose character is intact (resolve/character.ts) and the
  // plan does not dress itself (a dress op over a hall as a ruin keeps its rubble)
  const dressed = new Set(
    work.level.terrain.flatMap((op) => (op.op === "dress" && op.area ? [op.area] : [])),
  );
  const kept = new Map<string, boolean>();
  const keptRoom = (a: AreaInfo): boolean => {
    let k = kept.get(a.area.id);
    if (k === undefined) {
      const condition = characterAt(work, a.area.id)?.condition ?? "intact";
      k =
        !dressed.has(a.area.id) &&
        (work.profile.decayWhereItBelongs
          ? // generator 5 (decayWhereItBelongs): the one question, kept or weathered (gen/roomTraits.ts showsDecay)
            !showsDecay({
              room: a.kind === "room",
              purpose: a.room.purpose,
              kind: a.room.kind ?? a.room.purpose,
              abandoned: a.room.abandoned,
              condition,
            })
          : a.kind === "room" &&
            furnishedPurpose(a.room.purpose) &&
            !a.room.abandoned &&
            condition === "intact");
      kept.set(a.area.id, k);
    }
    return k;
  };
  const plain = (i: number): boolean => {
    if (i < 0 || work.state[i] !== CELL.OPEN || features.occupied(i)) return false;
    // generator 5 (decayWhereItBelongs): nothing on a cell a room's furnisher kept clear (the way through, an axis)
    if (work.profile.decayWhereItBelongs && features.isKeptClear(i)) return false;
    const f = work.flags[i] as number;
    if (
      f &
      (CELL_FLAG.NO_FLOOR |
        CELL_FLAG.LINK |
        CELL_FLAG.STEPS |
        CELL_FLAG.FEATURE |
        CELL_FLAG.STAIRWELL |
        CELL_FLAG.BRIDGE |
        CELL_FLAG.WATER)
    )
      return false;
    // only a rough interior has rubble at the wall foot: not a kept-up timber or plaster room (unless abandoned), and
    // not a cell outside every room (the same rule the compiler reads back, resolve/wallTops.ts roughCells)
    const shown = work.areaAt(i);
    if (shown?.rough !== true) return false;
    // generator 5 (keptRoomsClean): a room in use and kept intact has no rubble, whatever its stone (a shop, a ward)
    if (work.profile.keptRoomsClean && keptRoom(shown)) return false;
    const [x, y] = work.cellXY(i);
    for (const s of sides) {
      const k = work.edgeKindAt(x, y, s);
      if (k === EDGE.OPENING || k === EDGE.STAIR) return false;
    }
    return true;
  };
  const rims = new Set<number>();
  for (const fo of floorOpenings.holes) for (const c of fo.rimCells) rims.add(c);
  const info = { debris: featureInfo("debris"), rubble: featureInfo("rubble") };
  const placed = new Set<number>();
  let n = 0;
  const put = (i: number, type: "debris" | "rubble"): boolean => {
    if (placed.has(i) || rims.has(i) || !plain(i)) return false;
    const [x, y] = work.cellXY(i);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) if (placed.has(work.idx(x + dx, y + dy))) return false;
    const size = rotatedSize(info[type].size, 0);
    const c: Vec2 = [x, y];
    if (work.featureProblem(type, c, size, undefined) !== null) return false;
    // generator 5 (pilesKeepWay): a blocking pile never cuts the floor round it (a corner beside a bunk and a ladder's
    // opening is the only way along a strip)
    if (work.profile.pilesKeepWay && info[type].blocking && features.cutsFloor(c, size)) return false;
    const rf: ResolvedFeature = {
      id: `walls#foot${n}`,
      type,
      generatedBy: "walls",
      at: c,
      size,
      rot: 0,
      rotFine: (h32(`${seed}:rot:${i}`) % 24) * 15,
      baseHeight: work.featureBase(i, 0),
      theme: work.themeAt(i),
      blocking: info[type].blocking,
    };
    const shown = work.areaAt(i);
    if (shown) rf.area = shown.area.id;
    // a jamb pile stands beside the doorway, never in front of it or reaching over it (refused there, generator 4)
    if (!features.addGenerated(rf)) return false;
    n++;
    placed.add(i);
    return true;
  };
  const inCorridor = (i: number): boolean => work.ownerAt(i)?.kind === "corridor";
  // the foot of the walls
  for (let i = 0; i < work.n; i++) {
    if (!plain(i)) continue;
    const [x, y] = work.cellXY(i);
    const walls = sides.filter((s) => roughSide(x, y, s)).length;
    if (walls === 0) continue;
    const p = walls >= 2 ? WALL_FOOT.corner : WALL_FOOT.oneWall;
    if (u("foot", i) >= p) continue;
    // (generator 5, pilesKeepWay: where rubble would cut the floor, low debris softens the corner instead)
    const block =
      walls >= 2 &&
      !inCorridor(i) &&
      u("blk", i) < WALL_FOOT.blocking &&
      !(work.profile.pilesKeepWay && features.cutsFloor([x, y], rotatedSize(info.rubble.size, 0)));
    put(i, block ? "rubble" : "debris");
  }
  // either side of about half the doorways: the cells flanking the opening along its wall
  openings.forEach((op, k) => {
    if (isGap(op.kind) || u("jamb", k + WALL_FOOT.jambSeedOffset) >= WALL_FOOT.jambShare) return;
    const [sx, sy] = op.start;
    const flank: Vec2[] =
      op.orientation === "h"
        ? [
            [sx - 1, sy - 1],
            [sx - 1, sy],
            [sx + op.width, sy - 1],
            [sx + op.width, sy],
          ]
        : [
            [sx - 1, sy - 1],
            [sx, sy - 1],
            [sx - 1, sy + op.width],
            [sx, sy + op.width],
          ];
    const picks = flank
      .map((c, j) => ({ c, j, r: u("jc", k * 4 + j) }))
      .filter(({ c, j }) => {
        // the cell must stand against the wall the opening is in: even flanks lie north (west) of the line, so the wall is on their S (E) side
        const side: Side = op.orientation === "h" ? (j % 2 === 0 ? "S" : "N") : j % 2 === 0 ? "E" : "W";
        return roughSide(c[0], c[1], side);
      })
      .sort((a, b) => a.r - b.r)
      .slice(0, WALL_FOOT.jambPiles);
    for (const { c, j } of picks) {
      const i = work.idx(c[0], c[1]);
      if (i < 0) continue;
      // blocking rubble whose outline would reach over the doorway's front is refused: low debris softens the jamb
      if (!inCorridor(i) && j % 2 === 0) {
        if (!put(i, "rubble")) put(i, "debris");
      } else put(i, "debris");
    }
  });
}

/**
 * Generator 5 (freeCounters): a room's main door, the cell inside a doorway that leads out of the rooms (to the street,
 * a yard, a passage or no area at all) rather than into another room; none when every doorway leads into a room.
 */
function mainDoorOf(
  work: ResolveGrid,
  grid: PlacementGrid,
  cells: ReadonlyArray<readonly [number, number]>,
): { mainDoor?: [number, number] } {
  for (const [x, y] of cells)
    for (const s of SIDES) {
      if (work.edgeKindAt(x, y, s) !== EDGE.OPENING || grid.windowOn?.(x, y, s) === true) continue;
      const [dx, dy] = SIDE_STEP[s];
      const across = work.idx(x + dx, y + dy);
      const kind = across < 0 ? undefined : work.areaAt(across)?.kind;
      if (kind !== "room") return { mainDoor: [x, y] };
    }
  return {};
}

/**
 * Generator 5 (cellRows): a room lined with cells (resolve/level/cellRows.ts), dressed cell by cell with its kit (the
 * kit kind's furnisher: its minimum set first in a cell this small), an empty cell left bare, a messy one set one order
 * messier; then its aisle: the row's aisle set (a guard's table) and lights. True when the level's cap was reached.
 */
function dressCellRow(
  work: ResolveGrid,
  features: FeatureWork,
  grid: PlacementGrid,
  info: AreaInfo,
  row: CellRowRecord,
  cells: ReadonlyArray<[number, number]>,
  seed: number,
): boolean {
  const cap = PLAN_LIMITS.generatedFeaturesPerLevel;
  const area = info.area;
  const ch = characterAt(work, area.id);
  const kit = ROOM_TRAITS[row.spec.kit];
  const { abandoned } = info.room;
  // generator 5 (darkCellRows): a dark room's row keeps its dark: no light in a cell, one in the aisle at most
  const dark = work.profile.darkCellRows && ch !== null && lightIndex(ch) === 0;
  const commit = (id: string, res: ScatterResult | null): boolean => {
    if (res === null) return false;
    features.commitGenerated(id, res.placements);
    if (res.keptClear) features.keepClearOf(res.keptClear);
    return res.capped;
  };
  const inCell = new Set<string>();
  for (const [k, c] of row.cells.entries()) {
    for (const [x, y] of c.cells) inCell.add(`${x},${y}`);
    if (c.empty) continue;
    const character =
      ch !== null && c.messy ? { ...ch, condition: "ramshackle" as const } : (ch ?? undefined);
    const res = dressRoom(grid, {
      purpose: kit.host,
      kind: row.spec.kit,
      abandoned,
      areaIndex: info.index + 1,
      areaCells: c.cells.map(([x, y]) => [x, y] as [number, number]),
      density: 1,
      seed: subSeed(seed, `cell${k}`),
      remaining: cap - features.generated,
      // every cell its kind's kit (the first group: a cot and a bucket, a bed and its stand), not a new set each
      firstGroup: 0,
      ...(character !== undefined ? { character } : {}),
      ...(dark ? { unlit: true } : {}),
    });
    if (commit(`${area.id}~cell${k}`, res)) return true;
  }
  const aisle = cells
    .filter(([x, y]) => !inCell.has(`${x},${y}`))
    .map(([x, y]) => [x, y] as [number, number]);
  if (row.spec.aisleSet !== undefined) {
    const res = dressSet(grid, {
      group: row.spec.aisleSet,
      family: "table",
      areaIndex: info.index + 1,
      areaCells: aisle,
      seed: subSeed(seed, "aisle"),
      remaining: cap - features.generated,
    });
    if (commit(`${area.id}~aisle`, res)) return true;
  }
  const lit = lightArea(grid, {
    areaIndex: info.index + 1,
    areaCells: aisle,
    seed: subSeed(seed, "aisleLights"),
    remaining: cap - features.generated,
    every: RECIPES.roomLightEvery,
    // (a dark row: an abandoned place's rule, one light per 50 tiles at most)
    abandoned: abandoned || dark,
    ...(work.profile.occupancyLights ? { occupancy: {} } : {}),
    // generator 5 (lightsAgainstSomething): an open fire only where the row's kind takes one (a guard's aisle, not a
    // ward's or a stable's)
    ...(work.profile.lightsAgainstSomething ? { fire: roomTakesFire(row.spec.kit) } : {}),
  });
  return commit(`${area.id}~room`, lit);
}

/** The length of a passage: the long side of the box round its cells (a bent passage counts its longer leg). */
function lengthOf(cells: ReadonlyArray<readonly [number, number]>): number {
  const xs = cells.map((c) => c[0]);
  const ys = cells.map((c) => c[1]);
  return Math.max(maxOf(xs) - minOf(xs), maxOf(ys) - minOf(ys)) + 1;
}

/**
 * Generator 4 (switch `roomRecipes`): the default dressing of rooms (gen/rooms4). An area of kind room whose
 * name, tags or notes name a purpose, that no dress op covers and that the plan furnished lightly (under
 * RECIPES.ownPer10Cells features per 10 floor tiles), gets that purpose's furniture, things on it and lights. A room with no purpose, or one the plan
 * furnished itself, still gets its torches; a passage a few. Abandoned places (a crypt, cells, a ruin) stay sparse and
 * keep one light at most. `roomDress: false` on the level turns it off. Runs before the loose rubble and the scatters,
 * so those fill what the furniture leaves and never take a wall run from it.
 */
export function stepRoomRecipes(
  work: ResolveGrid,
  features: FeatureWork,
  cellRows: ReadOnly<CellRowRecords>,
): void {
  if (!work.profile.roomRecipes || work.level.roomDress === false) return;
  const cap = PLAN_LIMITS.generatedFeaturesPerLevel;
  const dressed = new Set<string>();
  for (const op of work.level.terrain) if (op.op === "dress" && op.area !== undefined) dressed.add(op.area);
  const grid = features.placementGrid();
  if (grid.piece4 === undefined) return;
  // generator 5 (lightRegimes): the scene's light level as its character resolved it (resolve/character.ts), and the
  // rooms lit so far
  const sceneCh = work.profile.lightRegimes ? characterAt(work, work.level.id) : null;
  const scene: SceneLight | undefined =
    sceneCh !== null ? { level: lightIndex(sceneCh), colour: sceneCh.tone === "coloured" } : undefined;
  const lit: LitNeighbour[] = [];
  // generator 8 (roomDetailShare): over the map's interior budget, each room the resolver made of a building has its
  // share (resolve/roomDetail.ts); the essentials of those still to come on the level are kept back from the cap
  const shares = work.profile.roomDetailShare ? work.ctx.roomDetail : undefined;
  const ahead = shares !== undefined ? essentialsAhead(work, shares) : null;
  for (const info of work.areas) {
    if (info.kind !== "room" && info.kind !== "corridor") continue;
    const area = info.area;
    const cells = work
      .shownCells(info.index)
      .filter((i) => work.isFloor(i))
      .map((i) => work.cellXY(i));
    // generator 5: a room down to a cell of a cell row is furnished (its minimum set) and lit
    const small = work.profile.companionGroups || work.profile.occupancyLights;
    if (cells.length < (small ? SMALLEST_FURNISHED : RECIPES.minCells)) continue;
    const seed = subSeed(elementSeed(work.plan.seed, `${work.level.id}~${area.id}~room`, undefined), "room");
    // generator 5 (cellRows): a room lined with cells is dressed cell by cell, then its aisle
    const row = cellRows.byArea.get(info.index);
    if (row !== undefined) {
      if (dressCellRow(work, features, grid, info, row as CellRowRecord, cells, seed)) break;
      continue;
    }
    const own = features.all.filter(
      (f) => f.area === area.id && f.generatedBy === undefined && f.type !== "torch_wall",
    ).length;
    const lightly = own * 10 < RECIPES.ownPer10Cells * cells.length;
    // a corridor is never furnished, but its name still says whether it is kept up ("Crypt passage" stays dark)
    const { purpose, abandoned, kind } = info.room;
    const ruin = purpose === "ruin";
    let res: ScatterResult | null = null;
    // generator 8 (roomDetailShare): a room the resolver made of a building, furnished by its kind: what it laid
    let laid: Omit<RoomLaid, "laid"> | null = null;
    if (info.kind === "room" && furnishedPurpose(purpose) && lightly && !dressed.has(area.id)) {
      // the room's light level and regime, its near rooms' regimes weighing less
      let lighting: { plan: RoomLightPlan; scene: SceneLight } | undefined;
      const ch = characterAt(work, area.id);
      if (scene !== undefined && ch !== null) {
        const at: [number, number] = [
          cells.reduce((a, c) => a + c[0] + 0.5, 0) / cells.length,
          cells.reduce((a, c) => a + c[1] + 0.5, 0) / cells.length,
        ];
        const plan = drawLighting({
          kind: kind ?? purpose,
          level: lightIndex(ch),
          seed,
          at,
          neighbours: lit,
          abandoned,
        });
        if (plan.regime !== null) lit.push({ at, regime: plan.regime });
        lighting = { plan, scene };
        features.lightLevels.set(area.id, plan.level);
      }
      // its pieces when thinned: its share, and never so many that the cap leaves the rooms after it no essentials
      const share = info.building !== undefined ? shares?.get(area.id) : undefined;
      const room = cap - features.generated - (ahead?.get(info.index) ?? 0);
      const pieces = share === undefined ? undefined : Math.min(share.pieces, Math.max(0, room));
      const given = share !== undefined && pieces !== undefined && pieces < share.full ? pieces : undefined;
      res = dressRoom(grid, {
        purpose,
        ...(kind !== undefined ? { kind } : {}),
        ...(lighting !== undefined ? { lighting } : {}),
        ...(ch !== null ? { character: ch } : {}),
        ...(info.zones !== undefined ? { zones: info.zones } : {}),
        // generator 5 (freeCounters): the way in from outside or a passage, which a counter faces
        ...(work.profile.freeCounters ? mainDoorOf(work, grid, cells) : {}),
        abandoned,
        areaIndex: info.index + 1,
        areaCells: cells,
        density: 1,
        seed,
        remaining: cap - features.generated,
        have: features.all
          .filter((f) => f.area === area.id && f.generatedBy === undefined)
          .map((f) => f.type),
        ...(given !== undefined ? { pieces: given } : {}),
      });
      if (res !== null && work.profile.roomDetailShare && info.building !== undefined)
        laid = {
          essentials: essentialsOf(kind ?? purpose, lighting?.plan.level === 0),
          ...(given !== undefined ? { given } : {}),
        };
    }
    // generator 8 (`upperRooms`): a building's storey room with no recipe (its landing) is lit as a passage at its own
    // light, from its building's (design 09 §1.5: a wall light at the stair head), and not at all when that is dark
    const storeyCh =
      work.profile.upperRooms && info.building !== undefined && storeyLevelOf(work.level.id) !== null
        ? characterAt(work, area.id)
        : null;
    if (res === null && storeyCh !== null && !ruin && !dressed.has(area.id)) {
      const level = lightIndex(storeyCh);
      if (level > 0)
        res = lightArea(grid, {
          areaIndex: info.index + 1,
          areaCells: cells,
          seed,
          remaining: cap - features.generated,
          every: RECIPES.corridorLightEvery,
          abandoned,
          occupancy: { length: lengthOf(cells), passageLevel: level },
        });
      if (res === null) continue;
    }
    // no recipe (no purpose, the plan's own furnishing, or no pieces to dress with): torches only, never in a ruin or
    // a room a dress op already composed
    if (res === null && !ruin && !dressed.has(area.id)) {
      res = lightArea(grid, {
        areaIndex: info.index + 1,
        areaCells: cells,
        seed,
        remaining: cap - features.generated,
        every: info.kind === "corridor" ? RECIPES.corridorLightEvery : RECIPES.roomLightEvery,
        abandoned,
        // generator 5: a lived-in place down to 3 tiles is lit, a passage by its length
        ...(work.profile.occupancyLights
          ? {
              occupancy:
                info.kind === "corridor"
                  ? {
                      length: lengthOf(cells),
                      // generator 5 (lightRegimes): lit at its doors or junctions by the scene's level
                      ...(scene !== undefined ? { passageLevel: scene.level } : {}),
                    }
                  : {},
            }
          : {}),
      });
    }
    if (res === null) continue;
    const before = features.generated;
    features.commitGenerated(`${area.id}~room`, res.placements);
    if (laid !== null) features.roomPieces.set(area.id, { ...laid, laid: features.generated - before });
    if (res.keptClear) features.keepClearOf(res.keptClear);
    if (res.capped) break;
  }
}

/**
 * Generator 8 (roomDetailShare): for each room of the level by area index, the essentials of the rooms with a share
 * that the room stage reaches after it (its order: the level's areas), kept back from the level's feature cap.
 */
function essentialsAhead(work: ResolveGrid, shares: ReadonlyMap<string, RoomShare>): Map<number, number> {
  const order = work.areas.filter((a) => a.building !== undefined && shares.has(a.area.id));
  const out = new Map<number, number>();
  let after = 0;
  for (let k = order.length - 1; k >= 0; k--) {
    const a = order[k] as AreaInfo;
    out.set(a.index, after);
    after += shares.get(a.area.id)?.essentials ?? 0;
  }
  return out;
}
