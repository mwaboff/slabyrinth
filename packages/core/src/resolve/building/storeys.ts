/**
 * Generator 8 (`storeyLevels`, design 09 §3): a building's upper storeys as levels of their own, one level per storey
 * index. `<level>~s<n>` (objects/siteIds.ts storeyLevelId) holds storey n of every building on plan level `<level>`, each
 * at its own floor height: the level's elevation is its lowest storey floor top less the floor's slab (kept off every
 * other level's elevation in quarter-tile steps), and each building's room sets its cells' floor height over it.
 *
 * The stage reads the plan's buildings from a resolve of the plan without storeys (`first`) and returns a copy of the
 * plan with the storey levels, their rooms and the ladders up to them added; resolvePlan resolves that copy. A storey
 * gets one room (unnamed: not furnished) and a ladder from the storey under it when it passes `storeyOpen`; one with
 * another level's floor inside it, or in the air under it over the storey below, stays closed with a warning (with
 * every storey over it); one whose floor a room of the plan lies at is the plan's
 * (it gets nothing). A generated ladder's exact shape (its rise the building's own floor-to-floor height at its cell) is
 * registered for the build (plan/links.ts registerLinkShape), so every reader of its cells agrees.
 */
import type {
  Area,
  Level,
  LevelLink,
  MapPlan,
  Material,
  Opening,
  OpeningKind,
  PlanIssue,
  Side,
  Vec2,
} from "../../contracts/plan";
import { BUILD_CONSTANTS } from "../../contracts/plan";
import {
  EDGE,
  type ResolvedLevel,
  type ResolvedPlan,
  type ResolvedStructure,
  type ResolvedVolume,
} from "../../contracts/resolved";
import { OPPOSITE, SIDE_STEP, SIDES } from "../../gen/gridGeometry";
import { isPassage, openingTests } from "../../gen/openingKinds";
import { planLevelOf, storeyLevelId, storeyLevelOf } from "../../objects/siteIds";
import { generatorProfile } from "../../plan/generator";
import { registerLinkShape } from "../../plan/links";
import { cloneJson } from "../../util/canonical";
import { h32Utf16 } from "../../util/hash";
import { maxOf, minOf, pushAll } from "../../util/lists";
import { exhaustive } from "../../util/never";
import { gableRoof, hipRoof, mergeRoofs, ringLayer, roofOwners, shedRoof, type RoofPiece } from "../roof";
import { roofKitInfo } from "../roofKits";
import type { RoleName } from "../../contracts/compiler";
import type { ResolvePalettes } from "../../palette/resolve";
import { roofPieceRoles, roofRole } from "../../palette/roles";
import { resolveView } from "../../palette/view";
import { isPitchedRoof, ROOF_TYPE_INFO } from "../roofTypes";
import { STOREY_STAGE } from "./storeyRooms";
import { LevelGrid, sideEdgeIndex, sideOrient } from "../levelGrid";
import { buildingStorey, mainVolumeId, structureNeighbours, volumesOf, volumeTag } from "../structureFaces";
import { storeyAreas, type UpperStorey, upperStoreyOf } from "./upperRooms";

/** What a storey needs to get a room (design 09 §1.1). */
export const STOREY_ROOM = {
  /** Fewest cells, and fewest across. */
  minCells: 6,
  minWidth: 2,
  /** Clear height a figure stands in (tiles), over at least this share of the cells. */
  standing: 2,
  standingShare: 0.5,
  /** A plan floor within this of a storey's floor top is the storey's own (the plan lays it out). */
  ownFloor: 0.25,
  /** Storey indices per plan level (PLAN_LIMITS-sized: a building has at most 12 storeys). */
  maxStorey: 11,
} as const;

/** Elevations of two levels closer than this are one. */
const SAME = 1e-6;

const key = (x: number, y: number): string => `${String(x)},${String(y)}`;

/** One building's storey n as the stage reads it: its cells with the floor top and wall top over each. */
interface StoreyCells {
  readonly n: number;
  readonly cells: Map<string, { x: number; y: number; floorTop: number; wallTop: number; floor: Material }>;
  /** It is its volume's top storey with nothing over it (no roof, no storey, no volume on it). */
  readonly open: boolean;
  readonly walls: boolean;
  /** Another volume's roof stands in its air (`upperStoreys`). */
  readonly roofIn: boolean;
}

/** A roof piece's plan rectangle (cells) and the heights it fills. */
interface RoofBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly bottom: number;
  readonly top: number;
}

/**
 * Every roof piece of a building's pitched, ring and spire roofs where compile/realize/structures/roofs.ts lays it,
 * from the same geometry (resolve/roof.ts): the first layer's pitched roofs merged into valleys (`roofOwners`,
 * `mergeRoofs`: a lower wing's eave under a taller roof is not laid), over the wall ring of each rectangle (the eaves),
 * from the top storey's wall top (and the attic deck); later layers stacked as layRoof stacks them; a spire as two
 * courses of a hip's rings per cell inward; a corner piece of a kit with a spiked tip a tile taller. A flat roof is a
 * level top over its own cells and lays nothing here. A volume another stands on is skipped (its top is that one's
 * floor).
 */
function roofPieceBoxes(
  st: ResolvedStructure,
  vols: readonly ResolvedVolume[],
  /** Whether the building's theme has a piece of one of `roles` (the lookup realize lays a roof piece by). */
  has: (roles: readonly RoleName[]) => boolean,
): RoofBox[] {
  const holes = new Set(st.chimneys.map((c) => key(c.at[0], c.at[1])));
  const merged = st.valleys ? mergeRoofs(roofOwners(vols, holes, st.roofFill === true)) : undefined;
  const out: RoofBox[] = [];
  // (a piece realize finds no role for is not laid; a run-2 piece falls back to two one-cell slopes)
  const laid = (kit: string, kind: RoofPiece["kind"]): boolean =>
    has([
      ...roofPieceRoles(kit, kind),
      ...(kind === "slope2x2" ? [roofRole(kit, "slope2")] : []),
      ...(kind === "slope2" || kind === "slope2x2" ? [roofRole(kit, "slope")] : []),
    ]);
  const add = (p: RoofPiece, at: number, tall: number, kit: string): void => {
    if (!laid(kit, p.kind)) return;
    const tip = roofKitInfo(kit)?.cornerTip === true;
    const rise = p.kind === "slope2" || p.kind === "slope2x2" ? 2 : 1;
    const bottom = p.kind === "cap" ? at + p.course - 1 : at + p.course;
    out.push({
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      bottom,
      top: bottom + rise * tall + (tip && p.kind === "corner" ? 1 : 0),
    });
  };
  for (const v of vols) {
    const top = v.storeys[v.storeys.length - 1];
    if (top === undefined || v.roof.gableOnly || vols.some((o) => o.on === v.id)) continue;
    let base = top.wallTop;
    let rect = { ...top.rect };
    v.roof.layers.forEach((layer, li) => {
      const first = li === 0;
      const kit = layer.style;
      if (first && v.roof.deck && isPitchedRoof(layer.type)) base = top.wallTop + 0.5;
      switch (layer.type) {
        case "gable": {
          let ridgeTop = 0;
          (first ? v.rects : [{ ...rect, ridge: layer.ridge }]).forEach((w, wi) => {
            const g = gableRoof(w, holes);
            ridgeTop = Math.max(ridgeTop, g.ridgeTop);
            for (const p of (first ? merged?.get(`${v.id}#${String(wi)}`) : undefined) ?? g.pieces)
              add(p, base, 1, kit);
          });
          base += ridgeTop;
          return;
        }
        case "hip":
        case "shed": {
          const PITCHED = {
            hip: () => hipRoof(rect, holes),
            shed: () => shedRoof(rect, layer.low, holes, st.roofFill === true),
          };
          const g = PITCHED[layer.type]();
          for (const p of (first ? merged?.get(`${v.id}#0`) : undefined) ?? g.pieces) add(p, base, 1, kit);
          base += g.top;
          return;
        }
        case "skirt":
        case "stepped": {
          const RING = { skirt: "slope", stepped: "step" } as const;
          const g = ringLayer(rect, layer.courses, RING[layer.type], first, holes);
          for (const p of g.pieces) add(p, base, 1, kit);
          base += layer.courses;
          if (g.inner) rect = g.inner;
          return;
        }
        case "spire": {
          if (has([roofRole(kit, "shell")])) {
            // a shell spire (compile/realize/structures/spire.ts layShellSpire): its eave band, a ring of one-tile
            // slopes a cell outside the walls; the shell itself stands over its own cells
            const band = ringLayer(
              { x: rect.x - 1, y: rect.y - 1, w: rect.w + 2, h: rect.h + 2 },
              1,
              "slope",
              false,
            );
            for (const p of band.pieces) add(p, base, 1, kit);
            return;
          }
          // (each ring of a hip laid twice, a tile over the other: two tiles a course)
          const g = hipRoof(rect);
          for (const p of g.pieces) add({ ...p, course: 2 * p.course }, base, 2, kit);
          base += 2 * g.top;
          return;
        }
        case "flat":
          base += 0.5;
          return;
        case "none":
          return;
        default:
          exhaustive(layer.type, "roof type");
      }
    });
  }
  return out;
}

/** Every upper storey of a building, by its building-wide index (resolve/structureFaces.ts buildingStorey). */
function upperStoreys(st: ResolvedStructure, has: (roles: readonly RoleName[]) => boolean): StoreyCells[] {
  const vols = volumesOf(st);
  const by = new Map<
    number,
    { cells: StoreyCells["cells"]; open: boolean; walls: boolean; roofIn: boolean }
  >();
  for (const v of vols) {
    const roofed = v.roof.layers.some((l) => !ROOF_TYPE_INFO[l.type].bare) || vols.some((o) => o.on === v.id);
    v.storeys.forEach((sp, s) => {
      const n = buildingStorey(vols, v.id, s);
      if (n < 1) return;
      const e = by.get(n) ?? { cells: new Map(), open: false, walls: true, roofIn: false };
      for (const [x, y] of sp.cells)
        if (!e.cells.has(key(x, y)))
          e.cells.set(key(x, y), { x, y, floorTop: sp.floorTop, wallTop: sp.wallTop, floor: sp.floor });
      if (s === v.storeys.length - 1 && !roofed) e.open = true;
      if (sp.walls === null) e.walls = false;
      by.set(n, e);
    });
  }
  // a roof's pieces, as realize lays them, inside a storey's own cells and air (its floor slab up to its wall top): a
  // bartizan's spire whose eave ring reaches over the tower's shaft beside it. That storey is no room (`roofIn`).
  const pieces = roofPieceBoxes(st, vols, has);
  for (const e of by.values())
    for (const c of e.cells.values())
      if (
        pieces.some(
          (p) =>
            c.x >= p.x &&
            c.x < p.x + p.w &&
            c.y >= p.y &&
            c.y < p.y + p.h &&
            p.bottom < c.wallTop - SAME &&
            p.top > c.floorTop - BUILD_CONSTANTS.floorThickness + SAME,
        )
      )
        e.roofIn = true;
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([n, e]) => ({ n, ...e }));
}

/** Why a storey gets no room (null: it gets one), before what the other levels and the way up say. */
function storeyClosed(sc: StoreyCells): string | null {
  if (sc.open) return "open";
  if (!sc.walls) return "open";
  if (sc.roofIn) return "roof";
  const cells = [...sc.cells.values()];
  if (cells.length < STOREY_ROOM.minCells) return "small";
  const xs = cells.map((c) => c.x);
  const ys = cells.map((c) => c.y);
  if (Math.min(maxOf(xs) - minOf(xs), maxOf(ys) - minOf(ys)) + 1 < STOREY_ROOM.minWidth) return "small";
  const standing = cells.filter((c) => c.wallTop - c.floorTop >= STOREY_ROOM.standing - SAME).length;
  if (standing < cells.length * STOREY_ROOM.standingShare) return "low";
  return null;
}

/** A storey's rooms and the ladder up to it, as the stage writes them. */
interface StoreyPlan {
  readonly building: string;
  readonly planLevel: string;
  readonly n: number;
  readonly sc: StoreyCells;
  readonly ladder: Vec2;
  /** The floor top under the ladder (the storey below's at its cell). */
  readonly lowerTop: number;
  /**
   * Generator 8 (`upperRooms`): the ladders up to the storey's other floor heights (a volume standing its storey n higher
   * or lower), one each by the same rule, so no plate of the storey is sealed; with the floor top under each.
   */
  readonly plateLadders: ReadonlyArray<{ readonly at: Vec2; readonly lowerTop: number }>;
  /** The shell's windows in the storey's walls, as the storey level's openings (the shell builds them). */
  readonly windows: Opening[];
  /** Generator 8 (`upperRooms`): what the upper programme reads of the building (null: one unnamed room). */
  readonly upper: UpperStorey | null;
  /** Generator 8 (`upperRooms`): where its party walls stand (`partyWalls`; empty without `upperRooms`). */
  readonly party: ReadonlySet<string>;
}

/**
 * The faces of a building's storey against another building of its plan level, each as "x,y,side" of the cell its
 * wall stands in: a shell hangs its wall outside itself, and the shared wall is the earlier neighbour's where its
 * courses span this storey (resolve/structureFaces.ts structureNeighbours `party`: it stands in this storey's cell),
 * else this building's own (in the neighbour's cell).
 */
function partyWalls(P: ResolvedLevel, st: ResolvedStructure, sc: StoreyCells): Set<string> {
  const others = new Set<string>();
  for (const o of P.structures ?? [])
    if (o !== st && o.kind === "building") for (const [x, y] of o.cells) others.add(key(x, y));
  const vols = volumesOf(st);
  const nb = structureNeighbours(P, st, vols);
  const out = new Set<string>();
  for (const c of sc.cells.values())
    for (const side of SIDES) {
      const [dx, dy] = SIDE_STEP[side];
      const [nx, ny] = [c.x + dx, c.y + dy];
      if (!others.has(key(nx, ny)) || sc.cells.has(key(nx, ny))) continue;
      const sp = vols
        .flatMap((v) => v.storeys)
        .find(
          (s) => Math.abs(s.floorTop - c.floorTop) < SAME && s.cells.some(([x, y]) => x === c.x && y === c.y),
        );
      if (sp === undefined) continue;
      out.add(nb.party(sp, nx, ny) ? `${key(c.x, c.y)},${side}` : `${key(nx, ny)},${OPPOSITE[side]}`);
    }
  return out;
}

/**
 * The windows a building's shell sets in the walls of its storey n, as openings of the storey level, with the ids the
 * shell's pieces of them carry: the level's walls are open there, so a room sees its windows and the build's wall and
 * opening checks find the shell's pieces, and the storey level's own passes leave every opening to the shell
 * (resolve/structureFaces.ts structureClaims).
 */
function storeyWindows(
  st: ResolvedStructure,
  sc: StoreyCells,
  isWindow: (k: OpeningKind) => boolean,
): Opening[] {
  const vols = volumesOf(st);
  const main = mainVolumeId(vols);
  const n = sc.n;
  // (in an outer wall of the storey: its cell inside, the cell across outside)
  const outer = (x: number, y: number, side: Side): boolean =>
    sc.cells.has(key(x, y)) && !sc.cells.has(key(x + SIDE_STEP[side][0], y + SIDE_STEP[side][1]));
  return st.upperOpenings.flatMap((u, i): Opening[] =>
    isWindow(u.kind) &&
    buildingStorey(vols, u.volume ?? main, u.storey) === n &&
    outer(u.at[0], u.at[1], u.side)
      ? [
          {
            // the id the shell's pieces of this window carry (resolve/structureFaces.ts openingsByStorey)
            id: `${volumeTag(st, main, u.volume ?? main)}~u${String(u.storey)}${u.kind}${String(i)}`,
            kind: u.kind,
            at: { x: u.at[0], y: u.at[1], side: u.side },
            width: Math.max(1, Math.min(3, u.width)) as 1 | 2 | 3,
          },
        ]
      : [],
  );
}

/** The cells either side of every opening of a plan level: no ladder stands in a way in or before a window. */
function doorwayCells(L: ResolvedLevel): Set<string> {
  const out = new Set<string>();
  for (const o of L.openings) {
    const [sx, sy] = o.start;
    for (let k = 0; k < o.width; k++) {
      const pair: Vec2[] =
        o.orientation === "h"
          ? [
              [sx + k, sy - 1],
              [sx + k, sy],
            ]
          : [
              [sx - 1, sy + k],
              [sx, sy + k],
            ];
      for (const [x, y] of pair) out.add(key(x, y));
    }
  }
  return out;
}

/**
 * Where a ladder from the storey below climbs to storey `sc`: a cell of both storeys with standing room over it, out of
 * every way in, chimney and earlier ladder, against an outer wall where one is (design 09 §2.3: a ladder stands against
 * a wall), drawn by the building's seed. Null when none is.
 */
function ladderCell(
  sc: StoreyCells,
  below: ReadonlySet<string>,
  blocked: ReadonlySet<string>,
  seed: number,
  rank: (x: number, y: number) => number = () => 0,
): Vec2 | null {
  const cells = [...sc.cells.values()].filter(
    (c) =>
      below.has(key(c.x, c.y)) &&
      !blocked.has(key(c.x, c.y)) &&
      c.wallTop - c.floorTop >= STOREY_ROOM.standing - SAME,
  );
  if (cells.length === 0) return null;
  const walled = cells.filter((c) =>
    SIDES.some((s) => {
      const [dx, dy] = SIDE_STEP[s];
      return !sc.cells.has(key(c.x + dx, c.y + dy)) && !below.has(key(c.x + dx, c.y + dy));
    }),
  );
  const any = walled.length > 0 ? walled : cells;
  // the best ranked of them (the room below's furnished middle kept whole: `groundRank`)
  const best = minOf(any.map((c) => rank(c.x, c.y)));
  const pool = any.filter((c) => rank(c.x, c.y) === best);
  const c = pool[seed % pool.length] as (typeof pool)[number];
  return [c.x, c.y];
}

/**
 * How well a ground cell suits a ladder's foot for the room it stands in (lower is better): beside a doorway, on the
 * wall band where the way in is kept clear already, so the way to the ladder never cuts through the room's furnished
 * middle (design 09 §2.3). (Preferring a side room over the building's largest was measured and left out: a small store
 * then lost its whole stock to the ladder, 38 pieces lost over the stored plans against 30 without it.) Never, where
 * another cell will do, a cell a wall between two of the building's rooms stands on (that partition's half-cell strip
 * lies in the cell the ladder stands in the middle of).
 */
function groundRank(L: ResolvedLevel, building: string): (x: number, y: number) => number {
  const g = { w: L.bounds.w, h: L.bounds.h };
  const mine = (x: number, y: number): boolean => {
    const lx = x - L.bounds.x;
    const ly = y - L.bounds.y;
    if (lx < 0 || ly < 0 || lx >= g.w || ly >= g.h) return false;
    const a = L.areas[(L.cells.area[ly * g.w + lx] ?? 0) - 1];
    return a !== undefined && (a.building === building || a.id === building);
  };
  const partition = (x: number, y: number): boolean =>
    SIDES.some((s) => {
      const i = sideEdgeIndex(g, x - L.bounds.x, y - L.bounds.y, s);
      const kind = (sideOrient(s) === "h" ? L.hEdges : L.vEdges).kind[i];
      return kind === EDGE.WALL && mine(x + SIDE_STEP[s][0], y + SIDE_STEP[s][1]);
    });
  const passages = new Set<string>();
  for (const o of L.openings) {
    if (!isPassage(o.kind)) continue;
    const [sx, sy] = o.start;
    for (let k = 0; k < o.width; k++)
      if (o.orientation === "h") passages.add(key(sx + k, sy - 1)).add(key(sx + k, sy));
      else passages.add(key(sx - 1, sy + k)).add(key(sx, sy + k));
  }
  const near = (x: number, y: number, d: number): boolean =>
    SIDES.some((s) => passages.has(key(x + SIDE_STEP[s][0] * d, y + SIDE_STEP[s][1] * d)));
  return (x, y) => (partition(x, y) ? 2 : near(x, y, 1) ? 0 : 1);
}

export interface StoreyStage {
  /** The plan copy with the storey levels, rooms and ladders added. */
  readonly plan: MapPlan;
  /** What the stage says (a storey another level's floor runs through). */
  readonly issues: PlanIssue[];
}

/**
 * The storey stage: from the plan and its resolve without storeys, the copy to resolve with them, or null when no
 * building has a storey to add.
 */
export function addStoreyLevels(
  plan: MapPlan,
  first: ResolvedPlan,
  palettes: ResolvePalettes,
): StoreyStage | null {
  const issues: PlanIssue[] = [];
  // (the role lookup realize lays a building's pieces by, in its theme)
  const view = resolveView(plan, palettes);
  const isWindow = openingTests(generatorProfile(plan)).window;
  const upperRooms = generatorProfile(plan).upperRooms;
  const grids = new Map(first.levels.map((l) => [l.id, new LevelGrid(l)]));
  const planned: StoreyPlan[] = [];
  for (const P of first.levels) {
    if (planLevelOf(P.id) !== P.id) continue;
    const gp = grids.get(P.id) as LevelGrid;
    const doors = doorwayCells(P);
    const reserved = new Set(
      (P.reserved ?? []).map((i) =>
        key(P.bounds.x + (i % P.bounds.w), P.bounds.y + Math.floor(i / P.bounds.w)),
      ),
    );
    const pi = plan.levels.findIndex((l) => l.id === P.id);
    for (const st of P.structures ?? []) {
      if (st.kind !== "building" || st.condition === "ruined" || st.ruin !== undefined) continue;
      const chimneys = new Set(st.chimneys.map((c) => key(c.at[0], c.at[1])));
      // no ladder stands before a window of any storey (its sill light, its view)
      const windows = new Set(
        st.upperOpenings.flatMap((u) =>
          Array.from({ length: u.width }, (_, k) =>
            u.side === "N" || u.side === "S" ? key(u.at[0] + k, u.at[1]) : key(u.at[0], u.at[1] + k),
          ),
        ),
      );
      // the storey below: the ground storey's floored cells out of the ways in
      let below = new Set(st.cells.filter(([x, y]) => gp.hasFloorAt(x, y)).map(([x, y]) => key(x, y)));
      let belowTop = (x: number, y: number): number => gp.top(x, y);
      let lastLadders: string[] = [];
      const probe = view.probe(st.theme);
      const ups = upperStoreys(st, (roles) => probe(roles) !== null);
      for (const sc of ups) {
        if (sc.n > STOREY_ROOM.maxStorey || storeyClosed(sc) !== null) break;
        // another level's floor in the storey's air, or in the air under it over the storey below, closes it (warned);
        // a plan room at its floor makes it the plan's
        let own = false;
        let inWay: { level: string; under: boolean } | null = null;
        for (const c of sc.cells.values()) {
          // (the air under the storey's floor, down to the floor of the storey below, where that storey is under it)
          const from = below.has(key(c.x, c.y)) ? belowTop(c.x, c.y) + STOREY_ROOM.ownFloor : c.floorTop;
          for (const [id, g] of grids) {
            if (id === P.id || !g.hasFloorAt(c.x, c.y)) continue;
            const t = g.top(c.x, c.y);
            if (Math.abs(t - c.floorTop) <= STOREY_ROOM.ownFloor + SAME) own = true;
            else if (t > from && t < c.wallTop + BUILD_CONSTANTS.floorThickness + SAME)
              inWay ??= { level: id, under: t < c.floorTop };
          }
        }
        if (own) break;
        const lowest = minOf([...sc.cells.values()].map((c) => c.floorTop));
        if (inWay !== null) {
          issues.push({
            severity: "warning",
            code: "structure_invalid",
            message: `building "${st.id}": its storey ${String(sc.n)} (floor at ${String(lowest)}) and any storey over it get no rooms: the floor of level ${planLevelOf(inWay.level)} runs through ${inWay.under ? "the storey under it" : "it"}`,
            hint: inWay.under
              ? `to make that level's floor this storey's floor, put it at ${String(lowest)} there (elevation ${String(lowest - BUILD_CONSTANTS.floorThickness)} where it has no floorHeight; the whole level moves); keep that level's floor out of the building's cells; or, if it is meant to be inside the storey under it (a gallery), leave it: this storey and every storey over it stay empty`
              : `to make that level's floor this storey's floor, put it at ${String(lowest)} there (elevation ${String(lowest - BUILD_CONSTANTS.floorThickness)} where it has no floorHeight; the whole level moves), or keep that level's floor out of the building's cells`,
            levelId: P.id,
            elementId: st.id,
            path: `/levels/${String(pi)}`,
          });
          break;
        }
        const blocked = new Set([...doors, ...reserved, ...chimneys, ...windows, ...lastLadders]);
        // (from the ground: the room below's middle kept whole; upstairs the rooms are not furnished yet)
        const rank = sc.n === 1 ? groundRank(P, st.id) : undefined;
        const at = ladderCell(
          sc,
          below,
          blocked,
          h32Utf16(`${String(plan.seed)}:${st.id}:ladder:${String(sc.n)}`),
          rank,
        );
        if (at === null) break;
        // generator 8 (`upperRooms`): each other floor height of the storey gets a ladder of its own, by the same rule
        const plateLadders: Array<{ at: Vec2; lowerTop: number }> = [];
        if (upperRooms) {
          const plates = new Map<number, StoreyCells["cells"]>();
          for (const [k, c] of sc.cells) {
            const plate = plates.get(c.floorTop) ?? new Map<string, typeof c>();
            plates.set(c.floorTop, plate.set(k, c));
          }
          const taken = new Set([...blocked, key(at[0], at[1])]);
          for (const [top, cells] of [...plates].sort((a, b) => a[0] - b[0])) {
            if (cells.has(key(at[0], at[1]))) continue;
            const seed = h32Utf16(`${String(plan.seed)}:${st.id}:ladder:${String(sc.n)}:${String(top)}`);
            const pa = ladderCell({ ...sc, cells }, below, taken, seed, rank);
            if (pa === null) continue;
            taken.add(key(pa[0], pa[1]));
            plateLadders.push({ at: pa, lowerTop: belowTop(pa[0], pa[1]) });
          }
        }
        planned.push({
          building: st.id,
          planLevel: P.id,
          n: sc.n,
          sc,
          ladder: at,
          lowerTop: belowTop(at[0], at[1]),
          plateLadders,
          windows: storeyWindows(st, sc, isWindow),
          // (the top storey of a building of three storeys or more takes its row's top programmes)
          upper: upperRooms
            ? upperStoreyOf(plan, P, st, sc.n, ups.length >= 2 && sc === ups[ups.length - 1])
            : null,
          party: upperRooms ? partyWalls(P, st, sc) : new Set(),
        });
        lastLadders = [at, ...plateLadders.map((l) => l.at)].map(([x, y]) => key(x, y));
        below = new Set(sc.cells.keys());
        const cellsBelow = sc.cells;
        belowTop = (x, y) => cellsBelow.get(key(x, y))?.floorTop ?? 0;
      }
    }
  }
  if (planned.length === 0) return issues.length > 0 ? { plan, issues } : null;
  return { plan: withStoreys(plan, planned), issues };
}

/** A storey's box (its cells' bounds), and how many cells a box holds. */
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const boxOf = (p: StoreyPlan): Box => {
  const cs = [...p.sc.cells.values()];
  return {
    x0: minOf(cs.map((c) => c.x)),
    y0: minOf(cs.map((c) => c.y)),
    x1: maxOf(cs.map((c) => c.x)),
    y1: maxOf(cs.map((c) => c.y)),
  };
};
const area = (b: Box): number => (b.x1 - b.x0 + 3) * (b.y1 - b.y0 + 3);
const join = (a: Box, b: Box): Box => ({
  x0: Math.min(a.x0, b.x0),
  y0: Math.min(a.y0, b.y0),
  x1: Math.max(a.x1, b.x1),
  y1: Math.max(a.y1, b.y1),
});

/**
 * The storeys of one plan level and storey index, in clusters, each one storey level (design 09 §3.2: a level's cost
 * follows its box, so a storey level that would be mostly empty is split): two clusters join while the box they would
 * share holds no more than `CLUSTER_SPREAD` times the cells of their members' own boxes (a diagonal chain never joins into one box over its gaps). In a fixed order (by their boxes'
 * corners), the first named `<level>~s<n>`, the next `<level>~s<n>b`, `c` ...
 */
const CLUSTER_SPREAD = 2;
function clusters(storeys: readonly StoreyPlan[]): StoreyPlan[][] {
  // (`own`: the sum of the members' own boxes, so a chain of storeys never grows into one box over their gaps)
  let groups = storeys.map((p) => ({ box: boxOf(p), own: area(boxOf(p)), members: [p] }));
  for (let merged = true; merged;) {
    merged = false;
    groups.sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0);
    outer: for (let i = 0; i < groups.length; i++)
      for (let j = i + 1; j < groups.length; j++) {
        const a = groups[i] as (typeof groups)[number];
        const b = groups[j] as (typeof groups)[number];
        const both = join(a.box, b.box);
        if (area(both) > CLUSTER_SPREAD * (a.own + b.own)) continue;
        groups = [
          ...groups.filter((g) => g !== a && g !== b),
          { box: both, own: a.own + b.own, members: [...a.members, ...b.members] },
        ];
        merged = true;
        break outer;
      }
  }
  return groups
    .sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0)
    .map((g) => [...g.members].sort((p, q) => (p.building < q.building ? -1 : 1)));
}

/** The cluster letter of the k-th storey level of one index: none, then b, c, ... (objects/siteIds.ts storeyLevelOf). */
const clusterId = (planLevel: string, n: number, k: number): string =>
  `${storeyLevelId(planLevel, n)}${k === 0 ? "" : String.fromCharCode(97 + Math.min(k, 25))}`;

/** The plan copy with the planned storeys' levels, rooms and ladders. */
function withStoreys(plan: MapPlan, planned: readonly StoreyPlan[]): MapPlan {
  const copy = cloneJson(plan);
  // what this stage generates, by exact id, for the level stage (resolve/building/storeyRooms.ts)
  const rooms = new Map<string, string>();
  const ladders = new Set<string>();
  const party = new Set(planned.flatMap((p) => [...p.party]));
  STOREY_STAGE.set(copy, { rooms, ladders, ...(party.size > 0 ? { partyWalls: party } : {}) });
  const taken = (e: number): boolean => copy.levels.some((l) => Math.abs(l.elevation - e) < SAME);
  const byIndex = new Map<string, StoreyPlan[]>();
  for (const p of planned) {
    const id = storeyLevelId(p.planLevel, p.n);
    byIndex.set(id, [...(byIndex.get(id) ?? []), p]);
  }
  const byLevel = new Map<string, StoreyPlan[]>();
  // the level holding each building's storey n (a ladder climbs from the one holding its storey n - 1)
  const holding = new Map<string, string>();
  for (const [id, storeys] of [...byIndex.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const at = storeyLevelOf(id) as { planLevel: string; storey: number };
    clusters(storeys).forEach((members, k) => {
      const lid = clusterId(at.planLevel, at.storey, k);
      byLevel.set(lid, members);
      for (const p of members) holding.set(`${p.building}|${String(p.n)}`, lid);
    });
  }
  const links: Array<{ link: LevelLink; p: StoreyPlan; c: Vec2; lowerTop: number }> = [];
  for (const [id, storeys] of byLevel) {
    const first = storeys[0] as StoreyPlan;
    const P = copy.levels.find((l) => l.id === first.planLevel) as Level;
    const cells = storeys.flatMap((p) => [...p.sc.cells.values()]);
    let elevation = minOf(cells.map((c) => c.floorTop)) - BUILD_CONSTANTS.floorThickness;
    while (taken(elevation)) elevation -= BUILD_CONSTANTS.verticalSnap;
    const areas: Area[] = [];
    const doors: Opening[] = [];
    for (const p of storeys) {
      // its rooms (one unnamed room per floor height, or the upper programme's: resolve/building/upperRooms.ts)
      // (the ladders up to its next storey stand on it: their feet are kept on the landings)
      const up = planned.find((q) => q.building === p.building && q.n === p.n + 1);
      const next = up ? [up.ladder, ...up.plateLadders.map((l) => l.at)] : [];
      const got = storeyAreas(
        p.building,
        p.n,
        p.sc.cells.values(),
        elevation,
        [p.ladder, ...p.plateLadders.map((l) => l.at)],
        next,
        p.windows,
        p.upper,
      );
      // (every room it generated is the building's, by exact lookup: STOREY_STAGE)
      for (const a of got.areas) rooms.set(a.id, p.building);
      pushAll(areas, got.areas);
      pushAll(doors, got.doors);
    }
    const xs = cells.map((c) => c.x);
    const ys = cells.map((c) => c.y);
    const x0 = minOf(xs) - 1;
    const y0 = minOf(ys) - 1;
    copy.levels.push({
      id,
      name: `${P.name}, storey ${String(first.n)}`,
      elevation,
      bounds: { x: x0, y: y0, w: maxOf(xs) + 2 - x0, h: maxOf(ys) + 2 - y0 },
      base: { type: "void" },
      ...(P.theme !== undefined ? { theme: P.theme } : {}),
      // (unnamed rooms stay empty: no default dressing, no torches; generator 8's `upperRooms` names and furnishes them)
      ...(storeys.some((p) => p.upper !== null) ? {} : { roomDress: false as const }),
      areas,
      openings: [...storeys.flatMap((p) => p.windows), ...doors],
      walls: [],
      features: [],
      terrain: [],
      labels: [],
    });
    for (const p of storeys)
      [{ at: p.ladder, lowerTop: p.lowerTop }, ...p.plateLadders].forEach((l, k) =>
        links.push({
          p,
          c: l.at,
          lowerTop: l.lowerTop,
          link: {
            // (the storey's own ladder, then one per other floor height)
            id: `${p.building}~s${String(p.n)}ladder${k === 0 ? "" : String(k + 1)}`,
            kind: "ladder",
            from: {
              level:
                p.n === 1 ? p.planLevel : (holding.get(`${p.building}|${String(p.n - 1)}`) ?? p.planLevel),
              at: l.at,
            },
            to: { level: id },
          },
        }),
      );
  }
  for (const { link, p, c, lowerTop } of links) {
    copy.links.push(link);
    ladders.add(link.id);
    const top = p.sc.cells.get(key(c[0], c[1]))?.floorTop ?? lowerTop;
    // the link's rise is the building's own floor-to-floor height at its cell, not its levels' elevations
    registerLinkShape(copy.links[copy.links.length - 1] as LevelLink, {
      rise: top - lowerTop,
      length: 1,
      lowerCells: [c],
      upperCells: [[c[0], c[1]]],
      arrival: [c[0], c[1]],
      arrivalCells: [[c[0], c[1]]],
    });
  }
  // (appended after the plan's own levels, so a plan level keeps its index and every path into the plan stays true)
  return copy;
}
