/**
 * Composed objects placed as sites (generator 5's sites; generator 7's plan word `Level.objects` reaches them through
 * resolve/objects.ts): an object (a body and its parts, the plan word's `ComposedObject`) on a level, turned into what
 * the level stages already understand, so a decked object is a place:
 *   (a) its pieces, built whole by the composed recipe's makers (objects/composed.ts), as arrangement instances on the
 *       level its hull stands on;
 *   (b) an area for every deck at its height on the level whose floor is there (the main deck on the object's own
 *       level, raised decks one storey up), and rooms for the spaces inside: the deck below split by the vessel's
 *       programme (objects/vesselProgramme.ts) with the ground-storey splitter (resolve/building/rooms.ts), a cabin
 *       under each raised deck; with doorways between rooms, doors from the main deck into the cabins, ladders
 *       through hatches between decks, and a gangway from the main deck across the bulwark to the quay beside it.
 * Rooms are ordinary plan areas (kind room, a purpose), so the room furnisher, lighting, review and verify treat them
 * like any room; decks are open courtyards with no walls of their own (the hull is their wall). Every cell comes from
 * the hull's outline at that height (objects/place.ts `wholeCellsInside`), and a room stands half a cell in from the
 * hull's inside so its walls stay within the planking.
 *
 * Steps (`resolveWithObjects`): `expandObjectSites` adds the areas, openings, links and any missing level to a copy of
 * the plan and drops the plan's own features from the footprint; `resolvePlan` resolves it; `placeObjectSites` adds
 * the instances, drops generated features that landed in a footprint, and re-hashes. The body's storeys are the decks
 * and rooms here (a hold storey under the main deck, a cabin under each raised deck), never the plan's own levels.
 * Deterministic: everything follows from the plan, the specs and the palettes.
 */
import type {
  Area,
  AreaId,
  ComposedObject,
  Level,
  LevelId,
  LevelLink,
  MapPlan,
  Material,
  ObjectStoreyUse,
  Opening,
  PlanIssue,
  RoomPurpose,
  Side,
  Vec2,
} from "../contracts/plan";
import { MATERIALS, ROOM_PURPOSES } from "../contracts/plan";
import {
  CELL,
  CELL_FLAG,
  type ResolvedArrangement,
  type ResolvedCharacter,
  type ResolvedLevel,
  type ResolvedPlan,
} from "../contracts/resolved";
import { planPointOf, type Placed } from "../arrange";
import { elementCharacter, wealthIndex } from "./character";
import type { Wealth } from "../objects/body";
import { placedBox } from "../arrange/piece";
import { asOneBuild } from "../palette/silhouette";
import { SIDE_STEP, SIDES } from "../gen/gridGeometry";
import { forEachMaskCell } from "../gen/mask";
import { shell } from "../gen/pieceFacts";
import { rasterizeShape } from "../gen/shapes";
import type { RoomKind } from "../gen/roomPurpose";
import type { BuildingKindRow } from "../gen/buildingProgramme";
import {
  AFLOAT,
  SETTING_FAMILY,
  WAY_GAP,
  buildObject,
  bulwarkOpening,
  composed,
  composedLayout,
  composedParamsOf,
  type ComposedParams,
  createKit,
  formKind,
  objectTurn,
  placeObject,
  VESSEL_CABINS,
  VESSEL_HOLDS,
  VESSEL_STOREYS,
  storeyId,
  wholeCellsInside,
  siteAreaId,
  siteGroundId,
  areaObject,
  type BuiltObject,
  type GroundAt,
  type PlacedObject,
} from "../objects";
import { createPlanRoles } from "../palette/planRoles";
import { isDecked } from "../plan/composedObjects";
import { generatorProfile } from "../plan/generator";
import type { ResolvePalettes } from "../palette/resolve";
import { cloneJson } from "../util/canonical";
import { h32Utf16 } from "../util/hash";
import { maxOf, minOf, pushAll } from "../util/lists";
import { rotateXZ } from "../util/turn";
import { insetConvex } from "../objects/outline";
import { cellsInside } from "../objects/place";
import { splitGroundStorey, type GroundStorey } from "./building/rooms";
import { isWater } from "./materials";
import { waterRangeOf } from "./level/waterSurface";
import { resolvePlan, resolvedHash, type ResolveOptions } from "./resolvePlan";

/**
 * An object placed as a site: the plan word's object and the level whose floor its main deck stands at (the quay's
 * level for a moored vessel). Its seed is the plan's and its id unless given.
 */
export type ObjectSpec = ComposedObject & {
  readonly level: LevelId;
  readonly seed?: string | number;
};

/** A site as expanded: the built object, where it stands, and the plan elements it added. */
/**
 * How people come aboard a body: across a gangway (or straight over the rail onto the quay beside it); "open" for a
 * body with no deck to walk (a rowing boat); "at_sea" when no dry ground of its level lies within reach on either
 * side (its decks are their own island: legitimate, nothing to report); "none" with the true cause and its fix when
 * ground lies near but the build could not lay a way (the wrong side, past the gangway's reach, at another height).
 */
export type Boarding =
  | { readonly kind: "gangway" | "open" | "at_sea" }
  | { readonly kind: "none"; readonly why: string; readonly hint: string };

export interface ObjectSite {
  readonly spec: ObjectSpec;
  readonly built: BuiltObject;
  readonly placed: PlacedObject;
  /** Where its frame stands: plan point, absolute height of its datum (a vessel's waterline), turn. */
  readonly anchor: { readonly at: readonly [number, number]; readonly base: number; readonly turn: number };
  /**
   * The water plane it floats on (absolute): the board's one plane. An open body's datum is on it; a decked body's
   * main deck stands at its level's floor and its hull reaches under the plane to its hold's floor.
   */
  readonly waterline: number;
  /** Its keel and its deck's top (absolute): the plane lies between them. */
  readonly keel: number;
  readonly deckTop: number;
  /** The surface of the plan's water under it when that surface stands within a quarter tile of its deck or over it. */
  readonly shallow: number | null;
  /** Footprint cells over dry floor of the plan (not afloat there). */
  readonly dry: readonly Vec2[];
  /** The plan's own features its footprint left out, with their levels. */
  readonly dropped: ReadonlyArray<{ readonly id: string; readonly level: LevelId }>;
  /** The elevation of the level its main deck is on. */
  readonly deckElevation: number;
  /** The level its hull stands on. */
  readonly hullLevel: LevelId;
  /** Every level the object has areas on, with the ids of those areas. */
  readonly areas: ReadonlyMap<LevelId, ReadonlySet<AreaId>>;
  /** The rooms aboard: area id, level, name, the room-kind it is furnished as, and where it is (deck name). */
  readonly rooms: ReadonlyArray<{
    readonly id: AreaId;
    readonly level: LevelId;
    readonly name: string;
    readonly kind: RoomKind;
    readonly cells: readonly Vec2[];
  }>;
  /** The decks: area id, level, name, cells. */
  readonly decks: ReadonlyArray<{
    readonly id: AreaId;
    readonly level: LevelId;
    readonly name: string;
    readonly cells: readonly Vec2[];
  }>;
  /** The main deck's area id (the place every room is reached from), when it has one. */
  readonly mainDeck: AreaId | null;
  /** The gangway's cells (deck edge outward, the landing last), empty when none. */
  readonly gangway: readonly Vec2[];
  /** How people come aboard (`Boarding`). */
  readonly boarding: Boarding;
  /** Plan cells the object stands in on every level of it (its footprint and keep-clear ring). */
  readonly blocked: readonly Vec2[];
}

const key = (c: readonly [number, number]): string => `${c[0]},${c[1]}`;

/** A cell list as a plan shape (an explicit mask). */
function maskOf(cells: readonly Vec2[]): Area["shape"] {
  const xs = cells.map((c) => c[0]);
  const ys = cells.map((c) => c[1]);
  const x0 = minOf(xs);
  const y0 = minOf(ys);
  const set = new Set(cells.map(key));
  const rows: string[] = [];
  for (let y = y0; y <= maxOf(ys); y++) {
    let r = "";
    for (let x = x0; x <= maxOf(xs); x++) r += set.has(key([x, y])) ? "#" : ".";
    rows.push(r);
  }
  return { type: "cells", x: x0, y: y0, rows };
}

/**
 * What a person reads for a level the site stage adds, by the storeys it holds: the decks below (the holds and their
 * rooms), the upper decks of a hull of wall storeys (its upper storeys and main deck over the deck level), or the
 * raised decks over its main deck.
 */
type SiteLevelTag = "below" | "upper" | "above" | "bed";
const ADDED_LEVEL_NAME: Readonly<Record<SiteLevelTag, string>> = {
  below: "below decks",
  upper: "upper decks",
  above: "raised decks",
  // (the floor of the plan's own water under its objects: a model reads its water area's bed, never a site's level)
  bed: "its water's bed",
};
/** The most levels of one kind one plan level may get (one per hull depth or deck height of its objects). */
const MAX_BEDS = 12;
/** The floor a body's decks and rooms aboard are paved with (the object's closer is told it: `paving`). */
const ABOARD_FLOOR: Material = "wood_plank";

/** The names of the levels the site stage may add for the objects on each of the plan's levels, by their ids. */
export function siteLevelNames(plan: Pick<MapPlan, "levels">): Map<string, string> {
  const out = new Map<string, string>();
  for (const lv of plan.levels)
    for (const tag of ["below", "upper", "above", "bed"] as const) {
      out.set(`${lv.id}~${tag}`, `${lv.name}, ${ADDED_LEVEL_NAME[tag]}`);
      for (let k = 2; k <= MAX_BEDS; k++)
        out.set(`${lv.id}~${tag}${k}`, `${lv.name}, ${ADDED_LEVEL_NAME[tag]}`);
    }
  return out;
}

/** The level at `elevation`: the plan's own, else a new empty one (void base, the deck level's bounds and theme). */
function levelAt(plan: MapPlan, deck: Level, elevation: number, tag: SiteLevelTag): Level {
  const found = plan.levels.find((l) => l.elevation === elevation);
  if (found) return found;
  let id = `${deck.id}~${tag}`;
  for (let k = 2; plan.levels.some((l) => l.id === id); k++) id = `${deck.id}~${tag}${k}`;
  const made: Level = {
    id,
    name: `${deck.name}, ${ADDED_LEVEL_NAME[tag]}`,
    elevation,
    bounds: { ...deck.bounds },
    base: { type: "void" },
    ...(deck.theme !== undefined ? { theme: deck.theme } : {}),
    areas: [],
    openings: [],
    walls: [],
    features: [],
    terrain: [],
    labels: [],
  };
  plan.levels.push(made);
  plan.levels.sort((a, b) => a.elevation - b.elevation);
  return made;
}

/** The purpose a room kind is planned with (its own word when it is one, else none: the name says it). */
const purposeOf = (kind: RoomKind): RoomPurpose | undefined =>
  (ROOM_PURPOSES as readonly string[]).includes(kind) ? (kind as RoomPurpose) : undefined;

/** Where a plan cell's centre lies in the vessel's own frame: station along the length (bow +), side (port +). */
interface Station {
  readonly x: number;
  readonly z: number;
}

/** The ladders, doors and gangway lanes of one vessel, chosen over its cells. */
class VesselLayout {
  constructor(
    readonly at: readonly [number, number],
    readonly turn: number,
  ) {}

  /** A cell's centre in the recipe's frame (bow +x, port +z): the object frame (bow +z) turned back by 90°. */
  station(c: readonly [number, number]): Station {
    const r = rotateXZ(c[0] + 0.5 - this.at[0], -(c[1] + 0.5 - this.at[1]), -this.turn);
    return { x: r.z, z: -r.x };
  }
}

/** Boundary edges from cells of `a` to cells of `b`: the cell in `a` and the side toward `b`, in grid order. */
function sharedEdges(a: readonly Vec2[], b: ReadonlySet<string>): Array<{ at: Vec2; side: Side }> {
  const out: Array<{ at: Vec2; side: Side }> = [];
  for (const c of a)
    for (const s of SIDES) {
      const [dx, dy] = SIDE_STEP[s];
      if (b.has(key([c[0] + dx, c[1] + dy]))) out.push({ at: c, side: s });
    }
  return out;
}

/** An object's condition by its place's upkeep (gen/buildingCondition.ts scale: intact .. ruined). */
const OBJECT_CONDITION_OF: Readonly<Record<ResolvedCharacter["condition"], "new" | "worn" | "derelict">> = {
  intact: "new",
  weathered: "worn",
  ramshackle: "worn",
  ruined: "derelict",
};

/**
 * What an object takes from the character of the place it stands in (the area under its centre, else its level: asked
 * of the plan resolved without objects, `elementCharacter`): its wealth, and its condition unless it states its own.
 */
function placeLook(
  L0: ResolvedLevel | undefined,
  spec: ObjectSpec,
): { condition?: "new" | "worn" | "derelict"; wealth?: Wealth } {
  if (!L0) return {};
  const lx = spec.at[0] - L0.bounds.x;
  const ly = spec.at[1] - L0.bounds.y;
  const inside = lx >= 0 && ly >= 0 && lx < L0.bounds.w && ly < L0.bounds.h;
  const area = inside ? L0.areaIds[(L0.cells.area[ly * L0.bounds.w + lx] as number) - 1] : undefined;
  const c = (area !== undefined ? elementCharacter(L0, area) : null) ?? elementCharacter(L0, L0.id);
  if (!c) return {};
  return {
    wealth: wealthIndex(c),
    ...(spec.condition === undefined ? { condition: OBJECT_CONDITION_OF[c.condition] } : {}),
  };
}

/** What an open storey's deck is called aboard, by its use (a storey of rooms is named by its rooms). */
const STOREY_NAMES: Readonly<Record<ObjectStoreyUse, string>> = {
  gun_deck: "Gun deck",
  berth: "Berth deck",
  hold: "Hold",
};

/**
 * The deck below split into the vessel's rooms: the largest rectangle of its cells (the parallel midship body) goes
 * to the splitter, entered on the face toward the stern (the hold, the public room, takes the after part; the rooms
 * behind it lie forward); the cells of the tapering ends join the room they touch.
 */
function holdRooms(
  cells: readonly Vec2[],
  layout: VesselLayout,
  row: BuildingKindRow,
  seed: number,
): {
  rooms: Array<{ name: string; kind: RoomKind; cells: Vec2[] }>;
  doorways: Array<{ kind: "door" | "open"; at: Vec2; side: Side; width: number }>;
} {
  if (cells.length === 0) return { rooms: [], doorways: [] };
  const set = new Set(cells.map(key));
  // the midship rectangle: the widest rows across the beam, in one run along the length
  const along = cells.map((c) => layout.station(c));
  const byStation = new Map<number, Vec2[]>();
  cells.forEach((c, i) => {
    const s = Math.round((along[i] as Station).x * 2) / 2;
    const l = byStation.get(s);
    if (l) l.push(c);
    else byStation.set(s, [c]);
  });
  const widest = maxOf([...byStation.values()].map((l) => l.length));
  const stations = [...byStation.keys()].sort((p, q) => p - q);
  let best: number[] = [];
  let cur: number[] = [];
  for (const s of stations) {
    if ((byStation.get(s)?.length ?? 0) === widest) cur.push(s);
    else cur = [];
    if (cur.length > best.length) best = [...cur];
  }
  const rect = best.flatMap((s) => byStation.get(s) ?? []);
  const rectSet = new Set(rect.map(key));
  // the virtual street door: the middle cell of the rectangle's face toward the stern
  const sternmost = minOf(rect.map((c) => layout.station(c).x));
  const face = rect.filter((c) => Math.abs(layout.station(c).x - sternmost) < 0.25);
  face.sort((p, q) => layout.station(p).z - layout.station(q).z);
  const door = face[Math.floor(face.length / 2)] as Vec2;
  const out = SIDES.find((s) => {
    const [dx, dy] = SIDE_STEP[s];
    const n: Vec2 = [door[0] + dx, door[1] + dy];
    return !rectSet.has(key(n)) && layout.station(n).x < sternmost;
  }) as Side;
  const g: GroundStorey = {
    id: "hold",
    cells: rect,
    openings: [{ kind: "door", at: door, side: out, width: 1 }],
    hearths: [],
    kind: "barn",
    seed,
  };
  const split = splitGroundStorey(g, row);
  const rooms = (split?.rooms ?? [{ name: row.single.name, kind: row.single.kind, cells: rect }]).map(
    (r) => ({
      name: r.name,
      kind: r.kind,
      cells: [...r.cells],
    }),
  );
  // the ends: each cell joins the room of the nearest rectangle cell it reaches through the hold's cells (breadth first)
  const owner = new Map<string, number>();
  rooms.forEach((r, i) => {
    for (const c of r.cells) owner.set(key(c), i);
  });
  let frontier = rect.filter((c) => owner.has(key(c)));
  while (frontier.length > 0) {
    const next: Vec2[] = [];
    for (const c of frontier)
      for (const s of SIDES) {
        const [dx, dy] = SIDE_STEP[s];
        const n: Vec2 = [c[0] + dx, c[1] + dy];
        if (!set.has(key(n)) || owner.has(key(n))) continue;
        const i = owner.get(key(c)) as number;
        owner.set(key(n), i);
        rooms[i]?.cells.push(n);
        next.push(n);
      }
    frontier = next.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  }
  for (const r of rooms) r.cells.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  return { rooms, doorways: (split?.doorways ?? []).map((d) => ({ ...d, at: [d.at[0], d.at[1]] as Vec2 })) };
}

/** A seed number from a spec's seed (or the plan's and the spec's id). */
const seedOf = (plan: MapPlan, spec: ObjectSpec): number =>
  h32Utf16(String(spec.seed ?? `${String(plan.seed)}:${spec.id}`));

/** How far (cells) a vessel is moved off the quay at most, before it is left where it was asked. */
export const BERTH_SHIFT = 8;

/**
 * Where a moored vessel lies: at its asked point, or moved away from its moored side, a cell at a time, until its hull
 * stands clear of the quay (the landing's cells): a hull never eats the wharf it is moored to. Unmoved when no shift
 * within BERTH_SHIFT clears it.
 */
function offTheQuay(
  built: BuiltObject,
  asked: readonly [number, number],
  turn: number,
  landing: ReadonlySet<string>,
  side: 1 | -1,
  under: (p: readonly [number, number]) => readonly Vec2[] = () => [],
): readonly [number, number] {
  const hits = (p: readonly [number, number]): boolean =>
    [...placeObject(built, { id: "berth", anchor: { at: p, base: 0, turn } }).footprint, ...under(p)].some(
      (c) => landing.has(key(c)),
    );
  if (!hits(asked)) return asked;
  // the whole-cell step toward the moored side (the largest port-ward station), taken the other way
  const layout = new VesselLayout(asked, turn);
  const toward = [...SIDES]
    .map((s) => SIDE_STEP[s])
    .sort(
      (p, q) =>
        side *
        (layout.station([asked[0] + q[0], asked[1] + q[1]]).z -
          layout.station([asked[0] + p[0], asked[1] + p[1]]).z),
    )[0];
  if (!toward) return asked;
  for (let k = 1; k <= BERTH_SHIFT; k++) {
    const p: readonly [number, number] = [asked[0] - k * toward[0], asked[1] - k * toward[1]];
    if (!hits(p)) return p;
  }
  return asked;
}

/**
 * Why a decked body afloat has no way aboard, from what lies off each side of the deck on its bottom's rim: ground
 * past the gangway's reach, ground only on the other side, ground at another height; or none near at all (at sea).
 */
function whyNotBoarded(
  deck: readonly Vec2[],
  side: 1 | -1,
  layout: VesselLayout,
  landing: ReadonlySet<string>,
  L0: ResolvedLevel | undefined,
): Boarding {
  const name = (s: 1 | -1): string => (s === 1 ? "left" : "right");
  if (deck.length === 0)
    return {
      kind: "none",
      why: "it has no deck at its level's floor to board from",
      hint: "give it a main deck (a decked form) or a storey over its hold",
    };
  const inDeck = new Set(deck.map(key));
  // the fewest cells a way would cross off side `s` to dry ground at the deck's level (`land`) or at any height (`dry`)
  const off = (s: 1 | -1): { land: number; dry: number } => {
    let land = Infinity;
    let dry = Infinity;
    for (const c of deck) {
      const out = SIDES.find((q) => {
        const [dx, dy] = SIDE_STEP[q];
        return s * (layout.station([c[0] + dx, c[1] + dy]).z - layout.station(c).z) > 0.5;
      });
      if (!out) continue;
      const [dx, dy] = SIDE_STEP[out];
      let cur: Vec2 = [c[0] + dx, c[1] + dy];
      if (inDeck.has(key(cur))) continue;
      for (let d = 0; d <= SEA_SEARCH; d++, cur = [cur[0] + dx, cur[1] + dy]) {
        if (landing.has(key(cur))) {
          land = Math.min(land, d);
          break;
        }
        if (underAt(L0, cur) === "dry") {
          dry = Math.min(dry, d);
          break;
        }
      }
    }
    return { land, dry };
  };
  const mine = off(side);
  const other = off(side === 1 ? -1 : 1);
  if (mine.land <= GANGWAY_REACH)
    return {
      kind: "none",
      why: `every cell of its deck's edge toward the ground off its ${name(side)} side holds a ladder`,
      hint: "move a mast or the object a cell along the bank",
    };
  if (mine.land < Infinity)
    return {
      kind: "none",
      why: `dry ground lies ${mine.land} cells off its ${name(side)} side, past a gangway's reach of ${GANGWAY_REACH}`,
      hint: `move it ${mine.land - GANGWAY_REACH} cells toward that ground`,
    };
  if (other.land < Infinity) {
    const s = name(side === 1 ? -1 : 1);
    return {
      kind: "none",
      why: `boardFrom "${name(side)}" faces open water; dry ground lies ${other.land} cells off its ${s} side`,
      hint: `write boardFrom "${s}"${other.land > GANGWAY_REACH ? ` and move it ${other.land - GANGWAY_REACH} cells toward that ground` : ""}`,
    };
  }
  if (Math.min(mine.dry, other.dry) < Infinity)
    return {
      kind: "none",
      why: "the dry ground beside it is not at its level's floor: a gangway steps half a tile at most",
      hint: "make the bank's floor level with the level's floor (floorHeight 0 near the object), or move the object beside such ground",
    };
  return { kind: "at_sea" };
}

/** How many cells a gangway may cross between the hull and the quay; further, the vessel has none. */
export const GANGWAY_REACH = 3;

/** How far (cells) from a deck's edge dry ground counts as near: past it a body is at sea. */
export const SEA_SEARCH = GANGWAY_REACH + BERTH_SHIFT;

/**
 * The cells a gangway may land on, per level: the plan's own dry ground (every open area with a floor that is not
 * water, and the level's base ground no area covers, within a walkable step of the level's floor), before any object
 * adds its decks. The base ground is read from the plan resolved without its objects (`ground`).
 */
const LANDING_KINDS: ReadonlySet<string> = new Set(["courtyard", "zone", "bridge"]);

function landingsOf(plan: MapPlan, ground: ReadonlyMap<LevelId, ResolvedLevel>): Map<LevelId, Set<string>> {
  const out = new Map<LevelId, Set<string>>();
  for (const lv of plan.levels) {
    const s = new Set<string>();
    const L = ground.get(lv.id);
    if (L)
      for (let i = 0; i < L.bounds.w * L.bounds.h; i++) {
        const f = L.cells.flags[i] as number;
        if (L.cells.state[i] !== CELL.OPEN || (f & (CELL_FLAG.NO_FLOOR | CELL_FLAG.WATER)) !== 0) continue;
        if (Math.abs((L.cells.height[i] ?? 0) / 4) > 0.5) continue;
        const a = L.areas[(L.cells.area[i] as number) - 1];
        if (a && !LANDING_KINDS.has(a.kind)) continue;
        s.add(key([L.bounds.x + (i % L.bounds.w), L.bounds.y + Math.floor(i / L.bounds.w)]));
      }
    const clip = {
      x0: lv.bounds.x,
      y0: lv.bounds.y,
      x1: lv.bounds.x + lv.bounds.w - 1,
      y1: lv.bounds.y + lv.bounds.h - 1,
    };
    for (const a of lv.areas) {
      // (a room, a building, a corridor or a cave is not a quay: a hull is never shifted into one, nor boarded from it)
      if (!LANDING_KINDS.has(a.kind)) continue;
      // (a floor the schema does not know is not dry ground: validation refuses the plan, resolve must not throw)
      if (a.floor === "none" || (a.floor !== undefined && (!MATERIALS.includes(a.floor) || isWater(a.floor))))
        continue;
      forEachMaskCell(rasterizeShape(a.shape, { planSeed: plan.seed, clip }), (x, y) => s.add(key([x, y])));
    }
    out.set(lv.id, s);
  }
  return out;
}

/** What the plan, resolved without its objects, has at a cell: water, open air (void, no floor), or dry floor. */
type Under = "water" | "air" | "dry";

function underAt(L: ResolvedLevel | undefined, c: readonly [number, number]): Under {
  if (!L) return "air";
  const lx = c[0] - L.bounds.x;
  const ly = c[1] - L.bounds.y;
  if (lx < 0 || ly < 0 || lx >= L.bounds.w || ly >= L.bounds.h) return "air";
  const i = ly * L.bounds.w + lx;
  const f = L.cells.flags[i] as number;
  if (L.cells.state[i] === CELL.VOID || (L.cells.state[i] === CELL.OPEN && (f & CELL_FLAG.NO_FLOOR) !== 0))
    return "air";
  return L.cells.state[i] === CELL.OPEN && (f & CELL_FLAG.WATER) !== 0 ? "water" : "dry";
}

/**
 * The plan cells a built object's pieces below `under` (absolute) stand in, by their boxes: its hull under the deck,
 * whose kit blocks reach past the deck's outline at the bow and stern corners.
 */
function cellsBelow(
  built: BuiltObject,
  anchor: { readonly at: readonly [number, number]; readonly base: number; readonly turn: number },
  under: number,
): Vec2[] {
  const out = new Map<string, Vec2>();
  for (const p of built.parts)
    for (const q of p.pieces) {
      // (a piece standing at the level's floor, a wale on the rim, is over it, not under it)
      if (anchor.base + q.y >= under - 0.01) continue;
      const b = placedBox(q);
      const corners = [
        planPointOf(anchor.at, anchor.turn, b.min.x, b.min.z),
        planPointOf(anchor.at, anchor.turn, b.max.x, b.max.z),
      ];
      const x0 = Math.floor(Math.min(corners[0]?.[0] ?? 0, corners[1]?.[0] ?? 0) + 0.05);
      const x1 = Math.ceil(Math.max(corners[0]?.[0] ?? 0, corners[1]?.[0] ?? 0) - 0.05);
      const y0 = Math.floor(Math.min(corners[0]?.[1] ?? 0, corners[1]?.[1] ?? 0) + 0.05);
      const y1 = Math.ceil(Math.max(corners[0]?.[1] ?? 0, corners[1]?.[1] ?? 0) - 0.05);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) out.set(key([x, y]), [x, y]);
    }
  return [...out.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

/**
 * The cells the water gives way to under a hull (generator 7, `bedUnderWater`): of its footprint and the cells its
 * pieces under the deck stand in, those whose centre lies inside its outline (a tenth of a tile out) and those a piece
 * under the deck is centred in (a stem past the outline, the kit's bow blocks: the cells the overlap check reads,
 * `overlapIssues`). A cell the hull only grazes keeps the water's floor up to the hull's side: whole cells cannot follow
 * an outline, and a ring of cut cells round it showed the bed from above and its holes from the side (a plank's box
 * along a pointed bow's facet spans the corner cells round it). Before (generator 7 to this change), every such cell
 * within three quarters of a tile of the outline.
 */
function hullCut(
  plan: Pick<MapPlan, "generator">,
  built: BuiltObject,
  placed: PlacedObject,
  anchor: { readonly at: readonly [number, number]; readonly base: number; readonly turn: number },
  under: number,
): Vec2[] {
  if (!generatorProfile(plan.generator).bedUnderWater)
    return unionCells(placed.footprint, cellsBelow(built, anchor, under));
  const hull = bodyOnly(built);
  const below = cellsBelow(hull, anchor, under);
  // (generator 7, `hullEndsTuck`: where the hull meets the water, its tucked ends in under an overhang)
  const meets = built.waterline ?? built.footprint;
  const keep = new Set(cellsInside(insetConvex(meets, -0.1), anchor.at, anchor.turn).map(key));
  for (const p of hull.parts)
    for (const q of p.pieces) {
      if (anchor.base + q.y >= under - 0.01) continue;
      const pp = planPointOf(anchor.at, anchor.turn, q.x, q.z);
      keep.add(key([Math.floor(pp[0]), Math.floor(pp[1])]));
    }
  return unionCells(placed.footprint, below).filter((c) => keep.has(key(c)));
}

/**
 * The object as its body alone (generator 7): only the shell places it in the map (objects/recipe.ts Part.body): a
 * rope to the quay, a boat slung outboard or a fitting over the side is not hull, so it neither cuts the water, nor
 * stands the object on dry floor, nor moves its berth. A recipe that marks no body part is all body.
 */
function bodyOnly(built: BuiltObject): BuiltObject {
  return built.parts.some((p) => p.body === true)
    ? { ...built, parts: built.parts.filter((p) => p.body === true) }
    : built;
}

/** Two cell lists as one, each cell once, in row order. */
function unionCells(a: readonly Vec2[], b: readonly Vec2[]): Vec2[] {
  const m = new Map<string, Vec2>();
  for (const c of [...a, ...b]) m.set(key(c), c);
  return [...m.values()].sort((p, q) => p[1] - q[1] || p[0] - q[0]);
}

/** How a body sits in what the plan has under it (see `settle`). */
interface Settled {
  /** Footprint cells over dry floor of the plan (the object is not over water there). */
  readonly dry: readonly Vec2[];
  /** The bed level the hull stands with, when it floats in the plan's own water. */
  readonly bed: Level | null;
}

/**
 * A body afloat sits in what the plan says is there (setting "water"). Over open air (a deck level over a bed level, a
 * harbour's basin) it floats on the board's water plane. Over the plan's own water the water gives way to the hull:
 * its cells under the hull lose their floor on the deck level (nothing of the map inside the hull), and a bed level
 * under the keel (`<level>~bed`, a quarter tile under it) carries the hull, so its bottom is never buried in the water's
 * floor tiles nor hangs under the board. Over dry floor it is not afloat: those cells are returned (an error the
 * placement check reports). `own`: the cells of the areas the site laid on the deck level (its decks, its gangway).
 */
function settle(
  plan: MapPlan,
  spec: ObjectSpec,
  deckLevel: Level,
  footprint: readonly Vec2[],
  keel: number,
  own: ReadonlySet<string>,
  ground: ReadonlyMap<LevelId, ResolvedLevel>,
  addArea: (lv: Level, a: Area) => void,
  inside: ReadonlySet<string> = new Set(),
  shallow = false,
): Settled {
  const L0 = ground.get(deckLevel.id);
  const water: Vec2[] = [];
  const dry: Vec2[] = [];
  for (const c of footprint) {
    if (own.has(key(c))) continue;
    const u = underAt(L0, c);
    if (u === "water") water.push(c);
    else if (u === "dry") dry.push(c);
  }
  // generator 7 (`bedUnderWater`): under a body with no rooms aboard (an open boat, a raft: `shallow`) the water gives
  // way only where its keel would be buried in the water's floor; over deeper water it floats with the floor whole
  const floorTop = (c: Vec2): number => {
    if (!L0) return Infinity;
    const i = (c[1] - L0.bounds.y) * L0.bounds.w + (c[0] - L0.bounds.x);
    return L0.elevation + 0.5 + (L0.cells.height[i] ?? 0);
  };
  if (shallow && generatorProfile(plan.generator).bedUnderWater) {
    const buried = water.filter((c) => keel < floorTop(c) + 0.05);
    water.splice(0, water.length, ...buried);
  }
  if (water.length === 0) return { dry, bed: null };
  addArea(deckLevel, {
    id: siteGroundId(spec.id, "water"),
    kind: "courtyard",
    name: "Water under the hull",
    shape: maskOf(water),
    floor: "none",
    walls: "none",
  });
  // (the bed's floor top a quarter tile or more under the keel, on the quarter-tile grid)
  // generator 7 (`bedUnderWater`): never over the water's own floor round the hull (an open boat's keel is shallow:
  // its bed at the keel stood as a ring of mud above the water tiles)
  const underKeel = Math.floor((keel - 0.25 - 0.5) * 4) / 4;
  const waterFloor =
    L0 && generatorProfile(plan.generator).bedUnderWater
      ? minOf(
          water.map((c) => {
            const i = (c[1] - L0.bounds.y) * L0.bounds.w + (c[0] - L0.bounds.x);
            return L0.elevation + (L0.cells.height[i] ?? 0);
          }),
        )
      : Infinity;
  const bed = levelAt(plan, deckLevel, Math.min(underKeel, Math.floor(waterFloor * 4) / 4), "bed");
  // never under the hull's own floors inside it (a barge's hold under its open waist): the hold's floor stands on the
  // hull's bottom, a step over the bed, and would fill the bed's open cells
  const bedCells = water.filter((c) => !inside.has(key(c)));
  if (bedCells.length > 0)
    addArea(bed, {
      id: siteGroundId(spec.id, "bed"),
      kind: "courtyard",
      name: "Bed under the hull",
      shape: maskOf(bedCells),
      floor: "mud",
      walls: "none",
    });
  return { dry, bed };
}

/**
 * The map surface under a point of an object's frame where it is placed (objects/makers/context.ts GroundAt): asked of
 * the plan resolved without its objects, at the cell under the point, the top a figure or a rope would meet there: the
 * first floor down (on the object's own level: a quay, a bank, the ground; past open air, a level under it) unless the
 * board's one water plane lies over it (painted water, or a basin's bed under open air), then the water. Never the bed
 * under the water, on either way the plan lays water. Heights from the frame's datum (`anchor.base`). An object's lines read it for an end off the
 * object (a raft's mooring line to the quay top beside it, makers/line.ts lineEnd); only an object with a line asks.
 */
function groundUnder(
  spec: ObjectSpec,
  plan: MapPlan,
  ground: ReadonlyMap<LevelId, ResolvedLevel>,
  anchor: { readonly at: readonly [number, number]; readonly base: number; readonly turn: number },
  plane: number | undefined,
): GroundAt | undefined {
  if (!spec.parts.some((p) => p.make === "line")) return undefined;
  // (an object afloat sits on the board's one plane: the plan's water's, else its own waterline, its datum)
  const water = plane ?? anchor.base;
  const own = plan.levels.find((l) => l.id === spec.level);
  const levels = [
    ...(own ? [own] : []),
    ...plan.levels
      .filter((l) => own !== undefined && l.elevation < own.elevation)
      .sort((a, b) => b.elevation - a.elevation),
  ].flatMap((l) => {
    const r = ground.get(l.id);
    return r ? [r] : [];
  });
  return (x, z) => {
    // (the frame turned as the built object is, objects/composed.ts turnDraft -90, then placed)
    const r = rotateXZ(x, z, -90);
    const p = planPointOf(anchor.at, anchor.turn, r.x, r.z);
    const c: Vec2 = [Math.floor(p[0]), Math.floor(p[1])];
    // the first floor down (open air on the object's level, a bed level under it) ...
    let floor = -Infinity;
    let what = "the ground";
    for (const L of levels) {
      const under = underAt(L, c);
      if (under === "air") continue;
      if (under === "water") break;
      const i = (c[1] - L.bounds.y) * L.bounds.w + (c[0] - L.bounds.x);
      floor = L.elevation + (L.cells.height[i] ?? 0) / 4 + 0.5;
      const area = L.areaIds[(L.cells.area[i] ?? 0) - 1];
      if (area !== undefined) what = `area "${area}"`;
      break;
    }
    // ... unless the board's one water plane covers it (painted water, or a bed under open air alike)
    return floor > water ? { y: floor - anchor.base, what } : { y: water - anchor.base, what: "the water" };
  };
}

/** The level the plan's water under an object stands on, and its surface, when the object's centre is over it. */
function waterUnder(spec: ObjectSpec, ground: ReadonlyMap<LevelId, ResolvedLevel>): number | null {
  const L0 = ground.get(spec.level);
  return L0?.waterLevel !== undefined && underAt(L0, spec.at) === "water" ? L0.waterLevel : null;
}

/** One vessel expanded into the plan (see the file header). */
function expandVessel(
  plan: MapPlan,
  spec: ObjectSpec,
  palettes: ResolvePalettes,
  landing: ReadonlySet<string>,
  plane: number | undefined,
  ground: ReadonlyMap<LevelId, ResolvedLevel>,
): ObjectSite {
  const deckLevel = plan.levels.find((l) => l.id === spec.level);
  if (!deckLevel) throw new Error(`object ${spec.id}: no level ${spec.level}`);
  const theme = deckLevel.theme ?? plan.theme;
  const roles = createPlanRoles(palettes, plan.generator);
  // (every body is set afloat today, objects/body.ts BodySetting: its parts by hint rank the ship kit's pieces first)
  const kit = createKit(roles, theme, [], SETTING_FAMILY.water);
  // the rooms aboard are walled in wood where the theme has wood walls of their own, else in the theme's own wall (a
  // style the theme lacks is built with its plain wall anyway, and reported as a substitution the plan never asked for)
  const wood = roles.resolve(theme, "wall.wood");
  // generator 7 (`hullTimberRooms`): rooms aboard are of the hull's timber, a theme without wood walls borrowing them
  // from the catalog's first theme that has them (never stone inside a planked hull)
  const woodTheme =
    wood.resolution?.role === "wall.wood" || !generatorProfile(plan.generator).hullTimberRooms
      ? undefined
      : Object.keys(palettes.palettes)
          .sort()
          .find((t) => roles.resolve(t, "wall.wood").resolution?.role === "wall.wood");
  const roomWall =
    wood.resolution?.role === "wall.wood"
      ? { wallStyle: "wood" as const }
      : woodTheme !== undefined
        ? { wallStyle: "wood" as const, theme: woodTheme }
        : {};
  const moored = spec.boardFrom === "right" ? "starboard" : "port";
  // the place's character reaches the object as it reaches a building (resolve/character.ts): its condition when the
  // object states none, its wealth on its trim and fittings
  const params0: ComposedParams = {
    ...composedParamsOf(spec, spec.seed ?? `${String(plan.seed)}:${spec.id}`),
    ...placeLook(ground.get(deckLevel.id), spec),
    // what its decks (courtyards in the level's theme) and its rooms (in their walls' theme) are paved with below: the
    // joint closer reads those floors' layers from the same pieces (objects/recipe.ts closeParts)
    paving: {
      surface: { material: ABOARD_FLOOR },
      space: { material: ABOARD_FLOOR, ...(roomWall.theme !== undefined ? { theme: roomWall.theme } : {}) },
    },
  };
  const unsunk = composedLayout(params0, kit);
  // an open body and a raft have no rooms aboard: placed whole on the water (a raft's platform is its deck)
  if (!isDecked(unsunk.frame))
    return plainVessel(
      plan,
      spec,
      deckLevel,
      (g) => buildObject(composed, g ? { ...params0, ground: g } : params0, kit),
      unsunk.frame,
      plane,
      ground,
    );
  const kind = formKind(unsunk.frame.form) as "ship" | "barge";
  // a decked body afloat is moored: moved off the quay it would stand on, boarded by a gangway (setting "water")
  const afloat = AFLOAT[unsunk.frame.setting];
  const E = deckLevel.elevation;
  // afloat, its waterline lies ON the board's one plane: a body whose own deck height would hold its waterline above
  // the plane (a flat barge beside a deep ship, whose deeper hull sets the plane) sinks to it, its decks `sink` under
  // the level's floor (on the quarter-tile grid, so within an eighth of a tile of the plane)
  const sink = afloat && plane !== undefined ? Math.round((plane - (E + 0.5 - unsunk.frame.rim)) * 4) / 4 : 0;
  // (a planked body sunk: its raised decks lifted back by the sink, over its cabins' storey-tall walls)
  const params = unsunk.frame.hull === null && sink < 0 ? { ...params0, raisedLift: -sink } : params0;
  const { frame: design, masts } = params === params0 ? unsunk : composedLayout(params, kit);
  const first = buildObject(composed, params, kit);
  const turn = objectTurn(first, spec.heading);
  // (moved off the quay by every cell the hull takes under the level's floor: its outline and the skin round it, the
  // same cells the check for dry floor under it reads)
  const skin = (p: readonly [number, number]): Vec2[] =>
    cellsBelow(
      generatorProfile(plan.generator).bedUnderWater ? bodyOnly(first) : first,
      { at: p, base: E + sink + 0.5 - design.rim, turn },
      E,
    );
  const at = afloat ? offTheQuay(first, spec.at, turn, landing, moored === "port" ? 1 : -1, skin) : spec.at;
  const layout = new VesselLayout(at, turn);
  // a frame height (relative to the deck on the bottom's rim, which stands at the level's floor) → the level whose
  // floor is there: below it the decks below, over it the hull's upper storeys and main deck, then the raised decks
  const topDeck = design.deck - design.rim;
  const levelFor = (dy: number): Level =>
    dy === 0
      ? deckLevel
      : levelAt(plan, deckLevel, E + sink + dy, dy < 0 ? "below" : dy <= topDeck ? "upper" : "above");
  // the floor height of an area aboard on `lv`: the main deck's level carries the sink, a level of its own does not
  const aboardHeight = (lv: Level): number => (lv === deckLevel ? sink : 0);
  const cellsOf = (poly: BuiltObject["surfaces"][number]["polygon"]): Vec2[] =>
    wholeCellsInside(poly, at, turn);
  const areaIds = new Map<LevelId, Set<AreaId>>();
  const addArea = (lv: Level, a: Area): void => {
    lv.areas.push(a);
    const s = areaIds.get(lv.id) ?? new Set<AreaId>();
    s.add(a.id);
    areaIds.set(lv.id, s);
  };
  const rooms: Array<{ id: AreaId; level: LevelId; name: string; kind: RoomKind; cells: Vec2[] }> = [];
  const decks: Array<{ id: AreaId; level: LevelId; name: string; cells: Vec2[] }> = [];
  const room = (lv: Level, id: AreaId, name: string, k: RoomKind, cells: Vec2[]): void => {
    if (cells.length === 0) return;
    const purpose = purposeOf(k);
    addArea(lv, {
      id,
      kind: "room",
      name,
      shape: maskOf(cells),
      floor: ABOARD_FLOOR,
      // (at its level's floor whatever it is painted over, the plan's water half a tile down; less a sunk body's sink)
      floorHeight: aboardHeight(lv),
      walls: "auto",
      ...roomWall,
      ...(purpose !== undefined ? { purpose } : {}),
      tags: ["aboard"],
    });
    rooms.push({ id, level: lv.id, name, kind: k, cells });
  };
  const deckArea = (lv: Level, id: AreaId, name: string, cells: Vec2[]): void => {
    if (cells.length === 0) return;
    addArea(lv, {
      id,
      kind: "courtyard",
      name,
      shape: maskOf(cells),
      floor: ABOARD_FLOOR,
      floorHeight: aboardHeight(lv),
      walls: "none",
    });
    decks.push({ id, level: lv.id, name, cells });
  };

  // ── the decks ──
  const surf = new Map(first.surfaces.map((s) => [s.id, s]));
  const space = new Map(first.spaces.map((s) => [s.id, s]));
  const mainName = design.openHold ? "Foredeck" : "Main deck";
  const main = surf.get("deck");
  const mainLevel = levelFor(topDeck);
  // the houses on the main deck (objects/makers/onDeck.ts): rooms on the deck's level, their cells out of the deck's
  const deckAll = main ? cellsOf(main.polygon) : [];
  const houses = first.spaces
    .filter((s) => s.id.startsWith("house:"))
    .map((s) => {
      const inDeck = new Set(deckAll.map(key));
      return {
        part: s.id.slice("house:".length),
        cells: cellsOf(s.polygon).filter((q) => inDeck.has(key(q))),
      };
    })
    .filter((h) => h.cells.length > 0);
  const housed = new Set(houses.flatMap((h) => h.cells.map(key)));
  const mainCells = deckAll.filter((q) => !housed.has(key(q)));
  deckArea(mainLevel, siteAreaId(spec.id, "deck"), mainName, mainCells);
  const houseRooms = houses.map((h) => {
    const id = siteAreaId(spec.id, `house-${h.part}`);
    room(mainLevel, id, "Deckhouse", "storeroom", h.cells);
    return { id, cells: h.cells };
  });
  const raised: Array<{ end: "aft" | "fore"; surface: string; space: string; name: string }> = [
    {
      end: "aft",
      surface: "quarterdeck",
      space: "stern cabin",
      name: kind === "barge" ? "Cabin roof" : "Quarterdeck",
    },
    { end: "fore", surface: "forecastle", space: "forecastle cabin", name: "Forecastle deck" },
  ];
  const cabins: Array<{
    end: "aft" | "fore";
    id: AreaId;
    cells: Vec2[];
    upper: Level;
    deckCells: Set<string>;
  }> = [];
  for (const r of raised) {
    const s = surf.get(r.surface);
    const c = space.get(r.space);
    if (!s || !c) continue;
    const upper = levelFor(s.y - design.rim);
    const deckCells = cellsOf(s.polygon);
    deckArea(upper, siteAreaId(spec.id, r.surface), r.name, deckCells);
    const cabin = VESSEL_CABINS[kind][r.end];
    const id = siteAreaId(spec.id, `cabin-${r.end}`);
    // a cabin is covered by its raised deck: only the cells under it
    const under = new Set(deckCells.map(key));
    const cells = cellsOf(c.polygon).filter((q) => under.has(key(q)));
    room(levelFor(c.floorY - design.rim), id, cabin.name, cabin.kind, cells);
    if (cells.length > 0) cabins.push({ end: r.end, id, cells, upper, deckCells: under });
  }

  // ── the storeys inside, bottom up: the deck below (the hold space) and the wall storeys over it, each by its use ──
  const uses = design.storeys.map((s) => s.use);
  const berthed = uses.includes("berth");
  const decksInside: Array<{ level: Level; cells: Vec2[]; landing: Vec2[]; doorways: Set<string> }> = [];
  design.storeys.forEach((st, k) => {
    const sp = space.get(k === 0 ? "hold" : storeyId(k));
    if (!sp) return;
    const lv = levelFor(sp.floorY - design.rim);
    const cells = cellsOf(sp.polygon);
    const name = STOREY_NAMES[st.use];
    if (st.use === "gun_deck") {
      // an open deck: the deck's cells (inside the hull's walls), the guns at its ports (the shell's)
      const deckSurf = k === 0 ? sp : (surf.get(storeyId(k)) ?? sp);
      const open = cellsOf(deckSurf.polygon);
      deckArea(lv, siteAreaId(spec.id, k === 0 ? "hold-1" : `storey-${k}`), name, open);
      decksInside.push({ level: lv, cells: open, landing: open, doorways: new Set() });
      return;
    }
    // rooms: the hold is the vessel's own row unless a berth deck houses the crew (then stores); a berth deck its row
    const row =
      st.use === "berth" ? VESSEL_STOREYS.berth : berthed ? VESSEL_STOREYS.stores : VESSEL_HOLDS[kind];
    const split = holdRooms(cells, layout, row, seedOf(plan, spec) + k);
    const prefix = k === 0 ? "hold" : `storey-${k}`;
    split.rooms.forEach((r, i) => {
      room(lv, siteAreaId(spec.id, `${prefix}-${i + 1}`), r.name, r.kind, r.cells);
    });
    split.doorways.forEach((dw, i) =>
      lv.openings.push({
        id: `${spec.id}~${prefix}door-${i + 1}`,
        kind: dw.kind,
        at: { x: dw.at[0], y: dw.at[1], side: dw.side },
        width: Math.min(3, Math.max(1, dw.width)) as 1 | 2 | 3,
      }),
    );
    const doorways = new Set(
      split.doorways.flatMap((dw) => {
        const [dx, dy] = SIDE_STEP[dw.side];
        return [key(dw.at), key([dw.at[0] + dx, dw.at[1] + dy])];
      }),
    );
    // the ladders land in the public room (the splitter's first), then anywhere on the deck
    const pub = split.rooms[0]?.cells ?? [];
    decksInside.push({ level: lv, cells: split.rooms.flatMap((r) => r.cells), landing: pub, doorways });
  });
  const holdLevel = decksInside[0]?.level ?? deckLevel;

  // ── doors from the main deck into the cabins, ladders between decks ──
  const mainSet = new Set(mainCells.map(key));
  const links: LevelLink[] = [];
  const clear: number[] = [];
  const mastNear = (c: Vec2): boolean => masts.some((m) => Math.abs(m.x - layout.station(c).x) < 1.6);
  const doorCells = new Set<string>();
  const joined = new Set<AreaId>();
  for (const cab of cabins) {
    const edges = sharedEdges(cab.cells, mainSet);
    if (edges.length === 0) continue;
    edges.sort((p, q) => layout.station(p.at).z - layout.station(q.at).z);
    const mid = edges[Math.floor(edges.length / 2)] as { at: Vec2; side: Side };
    const op: Opening = {
      id: `${cab.id}~door`,
      kind: "door",
      at: { x: mid.at[0], y: mid.at[1], side: mid.side },
    };
    mainLevel.openings.push(op);
    doorCells.add(key(mid.at));
    const [dx, dy] = SIDE_STEP[mid.side];
    doorCells.add(key([mid.at[0] + dx, mid.at[1] + dy]));
    joined.add(cab.id);
  }
  // each house: a door onto the main deck, on its side nearest the centre line (the deck's way along), its middle
  for (const h of houseRooms) {
    const edges = sharedEdges(h.cells, mainSet);
    if (edges.length === 0) continue;
    edges.sort(
      (p, q) =>
        Math.abs(layout.station(p.at).z) - Math.abs(layout.station(q.at).z) ||
        layout.station(p.at).x - layout.station(q.at).x,
    );
    const near = edges.filter((e) => e.side === (edges[0] as { side: Side }).side);
    const mid = near[Math.floor(near.length / 2)] as { at: Vec2; side: Side };
    mainLevel.openings.push({
      id: `${h.id}~door`,
      kind: "door",
      at: { x: mid.at[0], y: mid.at[1], side: mid.side },
    });
    doorCells.add(key(mid.at));
    const [dx, dy] = SIDE_STEP[mid.side];
    doorCells.add(key([mid.at[0] + dx, mid.at[1] + dy]));
  }
  // a ladder from a cell of `from` (best first) up to `to` (cells above, on the next level up)
  const ladder = (
    id: string,
    lower: Level,
    from: readonly Vec2[],
    upper: Level,
    above: ReadonlySet<string>,
    avoid: (c: Vec2) => boolean,
    never: (c: Vec2) => boolean = () => false,
  ): Vec2 | null => {
    // (`avoid` is given up when nothing else is left; `never` is not: a cell another ladder already takes)
    const ok = (q: Vec2): boolean => above.has(key(q)) && !never(q);
    const c = from.find((q) => ok(q) && !avoid(q)) ?? from.find(ok);
    if (!c) return null;
    links.push({ id, kind: "ladder", from: { level: lower.id, at: [c[0], c[1]] }, to: { level: upper.id } });
    return c;
  };
  const byMiddle = (cells: readonly Vec2[]): Vec2[] => {
    const mx = cells.reduce((s, c) => s + c[0], 0) / Math.max(1, cells.length);
    const my = cells.reduce((s, c) => s + c[1], 0) / Math.max(1, cells.length);
    return [...cells].sort(
      (p, q) =>
        Math.hypot(p[0] - mx, p[1] - my) - Math.hypot(q[0] - mx, q[1] - my) || p[1] - q[1] || p[0] - q[0],
    );
  };
  // the hatches: a ladder from each deck inside up to the one over it, the last up to the main deck (each from its
  // public room first, nearest its middle, clear of the masts, the doorways and the ladder that came up into it; the
  // main hatch never in front of a cabin's door)
  const chain = [
    ...decksInside,
    { level: mainLevel, cells: mainCells, landing: mainCells, doorways: doorCells },
  ];
  let arrived: string | null = null;
  for (let k = 0; k + 1 < chain.length; k++) {
    const lo = chain[k] as (typeof chain)[number];
    const hi = chain[k + 1] as (typeof chain)[number];
    if (lo.cells.length === 0 || hi.cells.length === 0) continue;
    const top = k + 2 === chain.length;
    const c = ladder(
      k === 0 && top ? `${spec.id}~hatch` : `${spec.id}~hatch-${k + 1}`,
      lo.level,
      [...byMiddle(lo.landing), ...byMiddle(lo.cells)],
      hi.level,
      new Set(hi.cells.map(key)),
      (q) => mastNear(q),
      // (never in a doorway or in front of a door, never where the ladder below came up)
      (q) => lo.doorways.has(key(q)) || hi.doorways.has(key(q)) || key(q) === arrived,
    );
    arrived = c ? key(c) : null;
    if (c && top) clear.push(layout.station(c).x);
  }
  // a cabin no door joins to the main deck is reached from the deck inside below it
  const below = decksInside[decksInside.length - 1];
  for (const cab of cabins) {
    if (joined.has(cab.id) || !below) continue;
    const under = new Set(cab.cells.map(key));
    ladder(`${cab.id}~hatch`, below.level, byMiddle(below.cells), mainLevel, under, (q) =>
      below.doorways.has(key(q)),
    );
  }
  // each cabin: a ladder up through its raised deck, beside its after or forward wall, off the door's line
  for (const cab of cabins) {
    const far = cab.end === "aft" ? (c: Vec2) => layout.station(c).x : (c: Vec2) => -layout.station(c).x;
    const order = [...cab.cells].sort(
      (p, q) =>
        Math.abs(layout.station(q).z) - Math.abs(layout.station(p).z) ||
        far(q) - far(p) ||
        p[1] - q[1] ||
        p[0] - q[0],
    );
    const usedBelow = new Set(links.filter((l) => l.to.level === mainLevel.id).map((l) => key(l.from.at)));
    // (a ladder needs floor beside it at its foot: never a cell in a tapering end's tip, with no cabin cell around it)
    const inCabin = new Set(cab.cells.map(key));
    const beside = (q: Vec2): number =>
      SIDES.filter((s) => inCabin.has(key([q[0] + SIDE_STEP[s][0], q[1] + SIDE_STEP[s][1]]))).length;
    ladder(
      `${cab.id}~ladder`,
      mainLevel,
      order,
      cab.upper,
      cab.deckCells,
      (q) => doorCells.has(key(q)) || beside(q) < 2,
      (q) => usedBelow.has(key(q)),
    );
  }

  // ── the gangway: from the edge of the deck on the bottom's rim (the main deck of a one-storey hull, else the second
  // storey through an entry port in its side) on the moored side, square across, to the quay it is moored to ──
  const side = moored === "port" ? 1 : -1;
  const gangway: Vec2[] = [];
  let gangwayAt: number | null = null;
  const rimDeck = topDeck === 0 ? mainCells : (decksInside[1]?.cells ?? []);
  if (rimDeck.length > 0 && afloat) {
    const used = new Set(links.map((l) => key(l.from.at)));
    // generator 6 (`railedDeckEdges`): a way crosses the rail only where it takes away one short rail piece at most
    // (an entry port in a storey's side crosses no rail)
    const railCut = generatorProfile(plan.generator).railedDeckEdges && topDeck === 0;
    // (clear of the masts, the hatches and the long rail pieces first; on a deck too short for that, any of its cells:
    // every decked body is boarded when ground lies within reach)
    const clearOf = byMiddle(rimDeck).filter(
      (c) =>
        !mastNear(c) &&
        !clear.some((x) => Math.abs(x - layout.station(c).x) < 1.2) &&
        !(railCut && bulwarkOpening(first, layout.station(c).x, side) > WAY_GAP),
    );
    const rest = byMiddle(rimDeck).filter((c) => !clearOf.includes(c));
    // the row across the deck at a candidate's station, its outermost cell on the moored side
    const outermost = (c: Vec2): Vec2 | null => {
      const sx = layout.station(c).x;
      const row = rimDeck.filter((q) => Math.abs(layout.station(q).x - sx) < 0.25);
      const best = row.sort((p, q) => side * (layout.station(q).z - layout.station(p).z))[0];
      return best ?? null;
    };
    // the shortest crossing to the landing (the level's own dry ground at deck height), nearest midships first; the
    // landing's cell stays the quay's (the gangway is only the cells between)
    let best: { cells: Vec2[]; at: number; edge: Vec2; out: Side } | null = null;
    for (const candidates of [clearOf, rest]) {
      for (const c of candidates) {
        const edge = outermost(c);
        if (!edge || used.has(key(edge))) continue;
        const out = SIDES.find((s) => {
          const [dx, dy] = SIDE_STEP[s];
          const n: Vec2 = [edge[0] + dx, edge[1] + dy];
          return side * (layout.station(n).z - layout.station(edge).z) > 0.5;
        });
        if (!out) continue;
        const step = SIDE_STEP[out];
        const cells: Vec2[] = [];
        let cur: Vec2 = [edge[0] + step[0], edge[1] + step[1]];
        while (!landing.has(key(cur)) && cells.length < GANGWAY_REACH) {
          cells.push(cur);
          cur = [cur[0] + step[0], cur[1] + step[1]];
        }
        if (!landing.has(key(cur))) continue;
        if (!best || cells.length < best.cells.length)
          best = { cells, at: layout.station(edge).x, edge, out };
        if (best.cells.length <= 1) break;
      }
      if (best) break;
    }
    if (best) {
      pushAll(gangway, best.cells);
      gangwayAt = best.at;
      // an entry port into a storey of rooms: a door in the room's side where the gangway comes aboard
      const rimUse = design.storeys[1]?.use;
      if (topDeck !== 0 && rimUse !== undefined && rimUse !== "gun_deck")
        deckLevel.openings.push({
          id: `${spec.id}~entry`,
          kind: "door",
          at: { x: best.edge[0], y: best.edge[1], side: best.out },
        });
    }
    if (gangway.length > 0)
      addArea(deckLevel, {
        id: siteAreaId(spec.id, "gangway"),
        kind: "courtyard",
        name: "Gangway",
        shape: maskOf(gangway),
        floor: "wood_plank",
        // (half way down to a sunk deck: a walkable step from the quay and onto the deck)
        floorHeight: Math.round(sink * 2) / 4,
        walls: "none",
      });
    if (gangwayAt !== null) clear.push(gangwayAt);
  }
  pushAll(plan.links, links);
  const boarding: Boarding = !afloat
    ? { kind: "open" }
    : gangwayAt !== null
      ? { kind: "gangway" }
      : whyNotBoarded(rimDeck, side, layout, landing, ground.get(deckLevel.id));

  // ── the object, built again with its lanes, its gangway port and the map round it (for its lines' ends) ──
  const base = E + sink + 0.5 - design.rim;
  const mapUnder = groundUnder(spec, plan, ground, { at, base, turn }, plane);
  const built = buildObject(
    composed,
    {
      ...params,
      clear,
      ...(gangwayAt !== null ? { gangway: { x: gangwayAt, side } } : {}),
      ...(mapUnder ? { ground: mapUnder } : {}),
    },
    kit,
  );
  const placed = placeObject(built, { id: spec.id, anchor: { at, base, turn } });
  const gangSet = new Set(gangway.map(key));
  const blocked = [...placed.footprint, ...placed.keepClear].filter((c) => !gangSet.has(key(c)));
  // the plan's own features never stand in the object (on any of its levels)
  const blockSet = new Set(blocked.map(key));
  // the hull stands with the level its keel rests on: the highest at or under the keel (a deep berth's bed), else the
  // hold's
  const keel = base - design.draft;
  // what the plan has under the hull: its own water gives way to it (a bed level under the keel), dry floor is reported
  const own = new Set(
    [
      ...decks.filter((d) => d.level === deckLevel.id).flatMap((d) => d.cells),
      ...rooms.filter((r) => r.level === deckLevel.id).flatMap((r) => r.cells),
      ...gangway,
    ].map(key),
  );
  const hullCells = hullCut(plan, built, placed, { at, base, turn }, E);
  // the cells of the site's floors on its levels under the deck level (the hold's rooms and decks)
  const inside = new Set(
    [...decks, ...rooms]
      .filter(
        (a) =>
          (plan.levels.find((l) => l.id === a.level)?.elevation ?? deckLevel.elevation) < deckLevel.elevation,
      )
      .flatMap((a) => a.cells)
      .map(key),
  );
  const settled = settle(plan, spec, deckLevel, hullCells, keel, own, ground, addArea, inside);
  const under = plan.levels
    .filter((l) => l.elevation <= keel + 0.05)
    .sort((a, b) => b.elevation - a.elevation)[0];
  const hullLevel = settled.bed ?? (under && under.elevation < holdLevel.elevation ? under : holdLevel);
  const dropped: Array<{ id: string; level: LevelId }> = [];
  for (const lv of plan.levels)
    if (areaIds.has(lv.id) || lv.id === holdLevel.id || lv.id === hullLevel.id)
      lv.features = lv.features.filter((f) => {
        const out = blockSet.has(key([Math.floor(f.at[0]), Math.floor(f.at[1])]));
        if (out) dropped.push({ id: f.id, level: lv.id });
        return !out;
      });
  // the plan's water under it must let the plane lie at its waterline: its beds at least a quarter tile under it
  const L0 = ground.get(deckLevel.id);
  const lowest = waterUnder(spec, ground) !== null && L0 ? waterRangeOf(L0)[0] : null;
  // (its own: the frame's datum, on the plane within the sink's rounding)
  const waterline = base;
  return {
    spec,
    built,
    placed,
    anchor: { at, base, turn },
    waterline,
    keel,
    deckTop: base + design.deck,
    shallow: lowest !== null && lowest > waterline + 1e-6 ? lowest : null,
    dry: settled.dry,
    dropped,
    deckElevation: E,
    hullLevel: hullLevel.id,
    areas: areaIds,
    rooms,
    decks,
    mainDeck: mainCells.length > 0 ? siteAreaId(spec.id, "deck") : null,
    gangway,
    boarding,
    blocked,
  };
}

/**
 * A vessel with no rooms (a rowing boat: no deck to walk, no hold): placed as a plain object, its deck height at the
 * level's floor like a decked vessel's, the level's own features cleared from its footprint; no areas, rooms or decks.
 */
function plainVessel(
  plan: MapPlan,
  spec: ObjectSpec,
  level: Level,
  /** The object built, given the map round it where it stands (for its lines' ends) once that is known. */
  build: (ground?: GroundAt) => BuiltObject,
  design: { readonly deck: number; readonly draft: number },
  plane: number | undefined,
  ground: ReadonlyMap<LevelId, ResolvedLevel>,
): ObjectSite {
  const first = build();
  const turn = objectTurn(first, spec.heading);
  const at = spec.at;
  // afloat on the board's one water plane (the plan's water, else the decked bodies' waterline) when there is one,
  // else at the level's floor
  const base = plane ?? level.elevation + 0.5 - design.deck;
  const mapUnder = groundUnder(spec, plan, ground, { at, base, turn }, plane);
  const built = mapUnder ? build(mapUnder) : first;
  const placed = placeObject(built, { id: spec.id, anchor: { at, base, turn } });
  const blocked = [...placed.footprint, ...placed.keepClear];
  const blockSet = new Set(blocked.map(key));
  const dropped = level.features
    .filter((f) => blockSet.has(key([Math.floor(f.at[0]), Math.floor(f.at[1])])))
    .map((f) => ({ id: f.id, level: level.id }));
  level.features = level.features.filter(
    (f) => !blockSet.has(key([Math.floor(f.at[0]), Math.floor(f.at[1])])),
  );
  const keel = base - design.draft;
  const areas = new Map<LevelId, Set<AreaId>>();
  const hullCells = hullCut(plan, built, placed, { at, base, turn }, level.elevation + 0.5);
  const settled = settle(
    plan,
    spec,
    level,
    hullCells,
    keel,
    new Set(),
    ground,
    (lv, a) => {
      lv.areas.push(a);
      const s = areas.get(lv.id) ?? new Set<AreaId>();
      s.add(a.id);
      areas.set(lv.id, s);
    },
    new Set(),
    true,
  );
  // its pieces stand with the level its keel is over: its bed in the plan's own water, else the highest of the plan's
  // own at or under it (not a level another object's site added for its decks: `levelAt`'s "<level>~below"), else its own
  const under = plan.levels
    .filter((l) => l.elevation <= keel + 0.05 && !l.id.includes("~"))
    .sort((a, b) => b.elevation - a.elevation)[0];
  return {
    spec,
    built,
    placed,
    anchor: { at, base, turn },
    waterline: base,
    keel,
    deckTop: base + design.deck,
    shallow: null,
    dry: settled.dry,
    dropped,
    deckElevation: level.elevation,
    hullLevel: settled.bed?.id ?? (under && under.elevation < level.elevation ? under.id : level.id),
    areas,
    rooms: [],
    decks: [],
    mainDeck: null,
    gangway: [],
    boarding: { kind: "open" },
    blocked,
  };
}

/**
 * What the plan has without its objects, by level (empty when the plan cannot be resolved: a plan validation refuses,
 * a floor the schema does not know; the site stage never throws on it).
 */
function groundOf(plan: MapPlan, palettes: ResolvePalettes): Map<LevelId, ResolvedLevel> {
  try {
    return new Map(resolvePlan(plan, palettes).levels.map((l) => [l.id, l] as const));
  } catch {
    return new Map();
  }
}

/**
 * The plan with every object's areas, openings, links and levels added, and its own features cleared from the
 * objects' footprints (a copy; the plan passed in is not changed).
 */
export function expandObjectSites(
  plan: MapPlan,
  specs: readonly ObjectSpec[],
  palettes: ResolvePalettes,
): { plan: MapPlan; sites: ObjectSite[] } {
  const out = cloneJson(plan);
  // what the plan has without its objects: where its water is, and its surface; its dry ground to board from
  const ground = groundOf(plan, palettes);
  const landings = landingsOf(plan, ground);
  // the board's one water plane: the lowest waterline of the decked bodies (their main decks stand at a level's floor;
  // the plan's water under them must lie deep enough to set its surface there), else the surface of the plan's own
  // water an open body floats in; an open body floats on it
  const lines = specs.flatMap((s) => {
    const lv = plan.levels.find((l) => l.id === s.level);
    if (!lv) return [];
    const params = composedParamsOf(s, s.seed ?? `${String(plan.seed)}:${s.id}`);
    const { frame } = composedLayout(
      params,
      createKit(createPlanRoles(palettes, plan.generator), lv.theme ?? plan.theme),
    );
    return !isDecked(frame) || !AFLOAT[frame.setting] ? [] : [lv.elevation + 0.5 - frame.rim];
  });
  const surfaces = specs.flatMap((s) => {
    const w = waterUnder(s, ground);
    return w === null ? [] : [w];
  });
  const plane = lines.length > 0 ? minOf(lines) : surfaces.length > 0 ? minOf(surfaces) : undefined;
  const sites = specs.map((s) =>
    expandVessel(out, s, palettes, landings.get(s.level) ?? new Set(), plane, ground),
  );
  return { plan: out, sites };
}

/** Whether a resolved level has a floor at plan cell `c` (open, not cut by a link or a hole). */
function floorAt(lv: ResolvedLevel, c: readonly [number, number]): boolean {
  const lx = c[0] - lv.bounds.x;
  const ly = c[1] - lv.bounds.y;
  if (lx < 0 || ly < 0 || lx >= lv.bounds.w || ly >= lv.bounds.h) return false;
  const i = ly * lv.bounds.w + lx;
  return lv.cells.state[i] === CELL.OPEN && ((lv.cells.flags[i] as number) & CELL_FLAG.NO_FLOOR) === 0;
}

/**
 * A site's instances by level: a piece standing over a floor of a level above the hull's, at or above that level,
 * belongs to it (its floor carries it, and a level's pieces never rise through the floor of the level above); a piece
 * under such a floor that would rise through it (a deck margin tile centred over another floor's cell) is left out,
 * the floor covers it; every other piece stands with the hull.
 */
function instancesByLevel(
  site: ObjectSite,
  levels: readonly ResolvedLevel[],
): Map<LevelId, ResolvedArrangement[]> {
  const { at, base, turn } = site.anchor;
  const hull = levels.find((l) => l.id === site.hullLevel);
  const above = levels
    .filter((l) => hull !== undefined && l.elevation > hull.elevation)
    .sort((a, b) => b.elevation - a.elevation);
  const levelOf = (q: Placed): LevelId | null => {
    const p = planPointOf(at, turn, q.x, q.z);
    const c: Vec2 = [Math.floor(p[0]), Math.floor(p[1])];
    const bottom = base + q.y;
    const lv = above.find((l) => bottom >= l.elevation - 0.05 && floorAt(l, c));
    if (lv) return lv.id;
    const top = bottom + q.piece.variant.geom.size.y;
    // (a hollow shell, the kit hull's planking, encloses the floors inside it: it stays with the hull)
    if (shell(q.piece.variant.name)) return site.hullLevel;
    const through = above.some((l) => top > l.elevation + 0.01 && bottom < l.elevation && floorAt(l, c));
    return through ? null : site.hullLevel;
  };
  const out = new Map<LevelId, ResolvedArrangement[]>();
  for (const lv of [...(hull ? [hull] : []), ...above]) {
    const parts = site.built.parts
      .map((p) => ({ ...p, pieces: p.pieces.filter((q) => levelOf(q) === lv.id) }))
      .filter((p) => p.pieces.length > 0);
    if (parts.length === 0) continue;
    const id = lv.id === site.hullLevel ? site.spec.id : `${site.spec.id}@${lv.id}`;
    out.set(lv.id, placeObject({ ...site.built, parts }, { id, anchor: { at, base, turn } }).instances);
  }
  return out;
}

/**
 * The resolved plan with every site's instances on their levels and the generated features that landed in a site
 * (outside its own areas) removed; re-hashed.
 */
export function placeObjectSites(resolved: ResolvedPlan, sites: readonly ObjectSite[]): ResolvedPlan {
  const byLevel = sites.map((s) => instancesByLevel(s, resolved.levels));
  const levels = resolved.levels.map((lv) => {
    const instances = byLevel.flatMap((m) => m.get(lv.id) ?? []);
    const mine = sites.filter((s) => s.areas.has(lv.id) || s.hullLevel === lv.id);
    if (mine.length === 0 && instances.length === 0) return lv;
    const own = new Set(mine.flatMap((s) => [...(s.areas.get(lv.id) ?? [])]));
    const blocked = new Set(mine.flatMap((s) => s.blocked.map(key)));
    const covers = (f: (typeof lv.features)[number]): Vec2[] => {
      const out: Vec2[] = [];
      for (let y = 0; y < f.size[1]; y++)
        for (let x = 0; x < f.size[0]; x++) out.push([f.at[0] + x, f.at[1] + y]);
      return out;
    };
    const dropped = lv.features.filter(
      (f) => !(f.area !== undefined && own.has(f.area)) && covers(f).some((c) => blocked.has(key(c))),
    );
    const features = lv.features.filter((f) => !dropped.includes(f));
    const flags = [...lv.cells.flags];
    const still = new Set(features.flatMap((f) => covers(f).map(key)));
    for (const f of dropped)
      for (const c of covers(f)) {
        if (still.has(key(c))) continue;
        const lx = c[0] - lv.bounds.x;
        const ly = c[1] - lv.bounds.y;
        if (lx < 0 || ly < 0 || lx >= lv.bounds.w || ly >= lv.bounds.h) continue;
        const i = ly * lv.bounds.w + lx;
        flags[i] = (flags[i] as number) & ~CELL_FLAG.FEATURE;
      }
    return {
      ...lv,
      cells: { ...lv.cells, flags },
      features,
      ...(instances.length > 0 ? { arrangements: [...(lv.arrangements ?? []), ...instances] } : {}),
    };
  });
  // the plan's own dress and scatter ops whose pieces stood by a hull, where nothing of the map stands: said, per op
  // (a site-made or automatic generator, "<level>~bands0", "<area>~room", stays silent)
  const ringIssues: PlanIssue[] = [];
  resolved.levels.forEach((lv, k) => {
    const after = new Set(levels[k]?.features ?? []);
    const dropped = new Map<string, number>();
    for (const f of lv.features)
      if (f.generatedBy !== undefined && !/[~#@]/.test(f.generatedBy) && !after.has(f))
        dropped.set(f.generatedBy, (dropped.get(f.generatedBy) ?? 0) + 1);
    const near = sites
      .filter((s) => s.areas.has(lv.id) || s.hullLevel === lv.id)
      .map((s) => `"${s.spec.id}"`)
      .join(" and ");
    for (const [op, n] of dropped)
      ringIssues.push({
        severity: "info",
        code: "no_effect",
        message: `"${op}": ${n} of its pieces stood right beside object ${near} (the cells kept clear round its hull) and were left out`,
        hint: `the rest of it took effect; to have it all, move the object (its at)`,
        elementId: op,
        levelId: lv.id,
      });
  });
  const issues = [
    ...resolved.issues,
    ...ringIssues,
    ...sites.flatMap((s) => overlapIssues(s, resolved.levels)),
  ];
  const out: ResolvedPlan = { ...resolved, levels, issues, hash: "" };
  out.hash = resolvedHash(out);
  return out;
}

/**
 * Where a site's pieces rise through a floor of the map that is not the object's own (a bridge or a walkway over the
 * hull, another level's floor over its masts): one `object_overlaps_structure` warning per object and level, with the
 * first cell. The pieces stay the object's whichever level carries them.
 */
function overlapIssues(site: ObjectSite, levels: readonly ResolvedLevel[]): PlanIssue[] {
  const { at, base, turn } = site.anchor;
  const hits = new Map<string, { level: LevelId; n: number; cell: Vec2; part: string; line: boolean }>();
  for (const p of site.built.parts)
    for (const q of p.pieces) {
      const pp = planPointOf(at, turn, q.x, q.z);
      const c: Vec2 = [Math.floor(pp[0]), Math.floor(pp[1])];
      const bottom = base + q.y;
      const top = bottom + q.piece.variant.geom.size.y;
      for (const L of levels) {
        if (!floorAt(L, c)) continue;
        const lx = c[0] - L.bounds.x;
        const ly = c[1] - L.bounds.y;
        // (a floor slab: from its cell's height to its floor top, half a tile up; a piece that only grazes it, a hung
        // anchor's fluke dipping a few hundredths into the bed under it, is not through it)
        const slab = L.elevation + (L.cells.height[ly * L.bounds.w + lx] ?? 0) / 4;
        if (top <= slab + 0.1 || bottom >= slab + 0.4) continue;
        const aid = L.areaIds[(L.cells.area[ly * L.bounds.w + lx] ?? 0) - 1];
        if (areaObject(aid) !== null) continue;
        // (a line's rope is said apart, per line: what moves it clear is its ends, not the masts)
        const line = p.hold === "line";
        const k = line ? `${L.id}\u0000${p.name}` : L.id;
        const h = hits.get(k) ?? { level: L.id, n: 0, cell: c, part: p.name, line };
        h.n++;
        hits.set(k, h);
      }
    }
  return [...hits.values()].map((h) => {
    const levelId = h.level;
    // a floor under the waterline is the ground the hull floats over: its keel reaches down into it (the water there is
    // too shallow); one over it is a floor the masts or decks rise through
    const L = levels.find((l) => l.id === levelId);
    const under = L !== undefined && L.elevation + 0.5 < site.waterline;
    return {
      severity: "warning" as const,
      code: "object_overlaps_structure" as const,
      message: h.line
        ? `object "${site.spec.id}": its line "${h.part}" passes through the floor of level "${levelId}" (${h.n} of its pieces, e.g. at ${h.cell[0]},${h.cell[1]}), which is not the object's own`
        : under
          ? `object "${site.spec.id}": its hull reaches down through the floor of level "${levelId}" under it (${h.n} of its pieces, e.g. its ${h.part} at ${h.cell[0]},${h.cell[1]}): the water there is too shallow for it`
          : `object "${site.spec.id}": ${h.n} of its pieces rise through the floor of level "${levelId}" (e.g. its ${h.part} at ${h.cell[0]},${h.cell[1]}), which is not the object's own`,
      hint: h.line
        ? `move the line's ends (from, to) so it runs over that floor: an end off the object at a height over it, or on the floor's own top (height 0 there rests on it)`
        : under
          ? `deepen the water under it (lower that floor of level "${levelId}": its area's floorHeight, or a height op there), or move the object over deeper water`
          : "move the object out from under that floor, lower its masts (size.height), or move the floor",
      elementId: site.spec.id,
      levelId,
      cell: h.cell,
    };
  });
}

/**
 * The cells each object's hull stands in, by level: its footprint on every level from the one its keel stands on up to
 * the one under its main deck (the plan's own levels among them: a basin's bed under a ship moored over open air). On
 * its deck's level its own areas are its ground (decks, rooms, gangway, the water cut under the hull): the rest of its
 * footprint there is what the site read as open air or dry floor, and stays the plan's. With the cells of its own areas
 * this is the object's ground, which the level's own passes keep out of (resolve/level/grid.ts `ResolveGrid.objectAt`).
 */
export function objectGround(
  plan: Pick<MapPlan, "levels">,
  sites: readonly ObjectSite[],
): Map<LevelId, Map<string, string>> {
  const out = new Map<LevelId, Map<string, string>>();
  for (const s of sites) {
    const floor = plan.levels.find((l) => l.id === s.hullLevel)?.elevation ?? s.deckElevation;
    // (the hull's outline and every cell its pieces under the deck reach over: a bow's overhang)
    const cells = unionCells(s.placed.footprint, cellsBelow(s.built, s.anchor, s.deckElevation + 0.5));
    for (const lv of plan.levels) {
      if (lv.elevation < floor || lv.elevation >= s.deckElevation) continue;
      const m = out.get(lv.id) ?? new Map<string, string>();
      for (const c of cells) if (!m.has(key(c))) m.set(key(c), s.spec.id);
      out.set(lv.id, m);
    }
  }
  return out;
}

/** The plan resolved with its objects placed as sites (see the file header). One build (palette/silhouette.ts asOneBuild). */
export function resolveWithObjects(
  plan: MapPlan,
  specs: readonly ObjectSpec[],
  palettes: ResolvePalettes,
  opts: ResolveOptions = {},
): { resolved: ResolvedPlan; plan: MapPlan; sites: ObjectSite[] } {
  return asOneBuild(() => resolveObjectsAndPlan(plan, specs, palettes, opts));
}

function resolveObjectsAndPlan(
  plan: MapPlan,
  specs: readonly ObjectSpec[],
  palettes: ResolvePalettes,
  opts: ResolveOptions,
): { resolved: ResolvedPlan; plan: MapPlan; sites: ObjectSite[] } {
  const ex = expandObjectSites(plan, specs, palettes);
  // afloat: the board's one water plane at the lowest waterline (none sits above the water), unless the caller says
  const lines = ex.sites.map((s) => s.waterline);
  const plane = opts.waterPlane ?? (lines.length > 0 ? minOf(lines) : undefined);
  const resolved = placeObjectSites(
    resolvePlan(ex.plan, palettes, {
      ...opts,
      ...(plane !== undefined ? { waterPlane: plane, waterPlaneEverywhere: true } : {}),
      objectGround: objectGround(ex.plan, ex.sites),
    }),
    ex.sites,
  );
  return { resolved, plan: ex.plan, sites: ex.sites };
}

/** Exported for tests. */
export const _internal = { holdRooms, VesselLayout };
