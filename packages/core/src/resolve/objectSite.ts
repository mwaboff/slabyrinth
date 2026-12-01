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
  type ResolvedLevel,
  type ResolvedPlan,
} from "../contracts/resolved";
import { planPointOf, type Placed } from "../arrange";
import { placedBox } from "../arrange/piece";
import { SIDE_STEP, SIDES } from "../gen/gridGeometry";
import { forEachMaskCell } from "../gen/mask";
import { shell } from "../gen/pieceFacts";
import { rasterizeShape } from "../gen/shapes";
import type { RoomKind } from "../gen/roomPurpose";
import {
  AFLOAT,
  WAY_GAP,
  buildObject,
  bulwarkOpening,
  composed,
  composedLayout,
  composedParamsOf,
  createKit,
  formKind,
  objectTurn,
  placeObject,
  VESSEL_CABINS,
  VESSEL_HOLDS,
  wholeCellsInside,
  siteAreaId,
  siteGroundId,
  areaObject,
  type BuiltObject,
  type PlacedObject,
} from "../objects";
import { createPlanRoles } from "../palette/planRoles";
import { generatorProfile } from "../plan/generator";
import type { ResolvePalettes } from "../palette/resolve";
import { cloneJson } from "../util/canonical";
import { h32Utf16 } from "../util/hash";
import { maxOf, minOf, pushAll } from "../util/lists";
import { rotateXZ } from "../util/turn";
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
 * rooms) or the raised decks over the deck level.
 */
type SiteLevelTag = "below" | "above" | "bed";
const ADDED_LEVEL_NAME: Readonly<Record<SiteLevelTag, string>> = {
  below: "below decks",
  above: "raised decks",
  // (the floor of the plan's own water under its objects: a model reads its water area's bed, never a site's level)
  bed: "its water's bed",
};
/** The most levels of one kind one plan level may get (one per hull depth or deck height: at most 6 objects). */
const MAX_BEDS = 6;

/** The names of the levels the site stage may add for the objects on each of the plan's levels, by their ids. */
export function siteLevelNames(plan: Pick<MapPlan, "levels">): Map<string, string> {
  const out = new Map<string, string>();
  for (const lv of plan.levels)
    for (const tag of ["below", "above", "bed"] as const) {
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

/**
 * The deck below split into the vessel's rooms: the largest rectangle of its cells (the parallel midship body) goes
 * to the splitter, entered on the face toward the stern (the hold, the public room, takes the after part; the rooms
 * behind it lie forward); the cells of the tapering ends join the room they touch.
 */
function holdRooms(
  cells: readonly Vec2[],
  layout: VesselLayout,
  kind: "ship" | "barge",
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
  const split = splitGroundStorey(g, VESSEL_HOLDS[kind]);
  const rooms = (
    split?.rooms ?? [
      { name: VESSEL_HOLDS[kind].single.name, kind: VESSEL_HOLDS[kind].single.kind, cells: rect },
    ]
  ).map((r) => ({
    name: r.name,
    kind: r.kind,
    cells: [...r.cells],
  }));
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
): readonly [number, number] {
  const hits = (p: readonly [number, number]): boolean =>
    placeObject(built, { id: "berth", anchor: { at: p, base: 0, turn } }).footprint.some((c) =>
      landing.has(key(c)),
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

/** How many cells a gangway may cross between the hull and the quay; further, the vessel has none. */
export const GANGWAY_REACH = 3;

/**
 * The cells a gangway may land on, per level: the plan's own dry ground (every area with a floor that is not water),
 * before any object adds its decks.
 */
const LANDING_KINDS: ReadonlySet<string> = new Set(["courtyard", "zone", "bridge"]);

function landingsOf(plan: MapPlan): Map<LevelId, Set<string>> {
  const out = new Map<LevelId, Set<string>>();
  for (const lv of plan.levels) {
    const s = new Set<string>();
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
      if (anchor.base + q.y >= under) continue;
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
  const bed = levelAt(plan, deckLevel, Math.floor((keel - 0.25 - 0.5) * 4) / 4, "bed");
  addArea(bed, {
    id: siteGroundId(spec.id, "bed"),
    kind: "courtyard",
    name: "Bed under the hull",
    shape: maskOf(water),
    floor: "mud",
    walls: "none",
  });
  return { dry, bed };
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
  const kit = createKit(roles, theme);
  // the rooms aboard are walled in wood where the theme has wood walls of their own, else in the theme's own wall (a
  // style the theme lacks is built with its plain wall anyway, and reported as a substitution the plan never asked for)
  const wood = roles.resolve(theme, "wall.wood");
  const roomWall = wood.resolution?.role === "wall.wood" ? { wallStyle: "wood" as const } : {};
  const moored = spec.boardFrom === "right" ? "starboard" : "port";
  const params = composedParamsOf(spec, spec.seed ?? `${String(plan.seed)}:${spec.id}`);
  const { frame: design, masts } = composedLayout(params, kit);
  if (design.form === "open")
    return plainVessel(plan, spec, deckLevel, buildObject(composed, params, kit), design, plane, ground);
  const kind = formKind(design.form) as "ship" | "barge";
  const first = buildObject(composed, params, kit);
  const turn = objectTurn(first, spec.heading);
  // a decked body afloat is moored: moved off the quay it would stand on, boarded by a gangway (setting "water")
  const afloat = AFLOAT[design.setting];
  const at = afloat ? offTheQuay(first, spec.at, turn, landing, moored === "port" ? 1 : -1) : spec.at;
  const layout = new VesselLayout(at, turn);
  const E = deckLevel.elevation;
  // afloat, its waterline lies ON the board's one plane: a body whose own deck height would hold its waterline above
  // the plane (a flat barge beside a deep ship, whose deeper hull sets the plane) sinks to it, its decks `sink` under
  // the level's floor (on the quarter-tile grid, so within an eighth of a tile of the plane)
  const sink = afloat && plane !== undefined ? Math.round((plane - (E + 0.5 - design.deck)) * 4) / 4 : 0;
  // a frame height (relative to the main deck) → the level whose floor is there
  const levelFor = (dy: number): Level =>
    dy === 0 ? deckLevel : levelAt(plan, deckLevel, E + sink + dy, dy < 0 ? "below" : "above");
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
      floor: "wood_plank",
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
      floor: "wood_plank",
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
  const mainCells = main ? cellsOf(main.polygon) : [];
  deckArea(deckLevel, siteAreaId(spec.id, "deck"), mainName, mainCells);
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
    const upper = levelFor(s.y - design.deck);
    const deckCells = cellsOf(s.polygon);
    deckArea(upper, siteAreaId(spec.id, r.surface), r.name, deckCells);
    const cabin = VESSEL_CABINS[kind][r.end];
    const id = siteAreaId(spec.id, `cabin-${r.end}`);
    // a cabin is covered by its raised deck: only the cells under it
    const under = new Set(deckCells.map(key));
    const cells = cellsOf(c.polygon).filter((q) => under.has(key(q)));
    room(levelFor(c.floorY - design.deck), id, cabin.name, cabin.kind, cells);
    if (cells.length > 0) cabins.push({ end: r.end, id, cells, upper, deckCells: under });
  }

  // ── the deck below: the vessel's programme ──
  const holdSpace = space.get("hold");
  const holdLevel = holdSpace ? levelFor(holdSpace.floorY - design.deck) : deckLevel;
  const holdCells = holdSpace ? cellsOf(holdSpace.polygon) : [];
  const split = holdRooms(holdCells, layout, kind, seedOf(plan, spec));
  const holdIds: AreaId[] = [];
  split.rooms.forEach((r, i) => {
    const id = siteAreaId(spec.id, `hold-${i + 1}`);
    room(holdLevel, id, r.name, r.kind, r.cells);
    holdIds.push(id);
  });
  split.doorways.forEach((dw, i) =>
    holdLevel.openings.push({
      id: `${spec.id}~holddoor-${i + 1}`,
      kind: dw.kind,
      at: { x: dw.at[0], y: dw.at[1], side: dw.side },
      width: Math.min(3, Math.max(1, dw.width)) as 1 | 2 | 3,
    }),
  );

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
    deckLevel.openings.push(op);
    doorCells.add(key(mid.at));
    const [dx, dy] = SIDE_STEP[mid.side];
    doorCells.add(key([mid.at[0] + dx, mid.at[1] + dy]));
    joined.add(cab.id);
  }
  // a ladder from a cell of `from` (best first) up to `to` (cells above, on the next level up)
  const ladder = (
    id: string,
    lower: Level,
    from: readonly Vec2[],
    upper: Level,
    above: ReadonlySet<string>,
    avoid: (c: Vec2) => boolean,
  ): Vec2 | null => {
    const c = from.find((q) => above.has(key(q)) && !avoid(q)) ?? from.find((q) => above.has(key(q)));
    if (!c) return null;
    links.push({ id, kind: "ladder", from: { level: lower.id, at: [c[0], c[1]] }, to: { level: upper.id } });
    return c;
  };
  // the main hatch: from the hold (its public room first, nearest its middle, clear of the masts and the doorways)
  const doorwayCells = new Set(
    split.doorways.flatMap((dw) => {
      const [dx, dy] = SIDE_STEP[dw.side];
      return [key(dw.at), key([dw.at[0] + dx, dw.at[1] + dy])];
    }),
  );
  const byMiddle = (cells: readonly Vec2[]): Vec2[] => {
    const mx = cells.reduce((s, c) => s + c[0], 0) / Math.max(1, cells.length);
    const my = cells.reduce((s, c) => s + c[1], 0) / Math.max(1, cells.length);
    return [...cells].sort(
      (p, q) =>
        Math.hypot(p[0] - mx, p[1] - my) - Math.hypot(q[0] - mx, q[1] - my) || p[1] - q[1] || p[0] - q[0],
    );
  };
  const pub = split.rooms[0];
  const holdAll = split.rooms.flatMap((r) => r.cells);
  if (holdSpace && pub && mainCells.length > 0) {
    const order = [...byMiddle(pub.cells), ...byMiddle(holdAll)];
    const c = ladder(
      `${spec.id}~hatch`,
      holdLevel,
      order,
      deckLevel,
      mainSet,
      // (never in front of a cabin's door from the main deck: the ladder would stand in its way)
      (q) => mastNear(q) || doorwayCells.has(key(q)) || doorCells.has(key(q)),
    );
    if (c) clear.push(layout.station(c).x);
  }
  // a cabin no door joins to the main deck is reached from the hold below it
  for (const cab of cabins) {
    if (joined.has(cab.id) || !holdSpace) continue;
    const under = new Set(cab.cells.map(key));
    ladder(`${cab.id}~hatch`, holdLevel, byMiddle(holdAll), deckLevel, under, (q) =>
      doorwayCells.has(key(q)),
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
    const usedBelow = new Set(links.filter((l) => l.to.level === deckLevel.id).map((l) => key(l.from.at)));
    ladder(
      `${cab.id}~ladder`,
      deckLevel,
      order,
      cab.upper,
      cab.deckCells,
      (q) => doorCells.has(key(q)) || usedBelow.has(key(q)),
    );
  }

  // ── the gangway: from the main deck's edge on the moored side, square across, to the quay it is moored to ──
  const side = moored === "port" ? 1 : -1;
  const gangway: Vec2[] = [];
  let gangwayAt: number | null = null;
  if (mainCells.length > 0 && afloat) {
    const used = new Set(links.map((l) => key(l.from.at)));
    // generator 6 (`railedDeckEdges`): a way crosses the rail only where it takes away one short rail piece at most
    const railCut = generatorProfile(plan.generator).railedDeckEdges;
    const candidates = byMiddle(mainCells).filter(
      (c) =>
        !mastNear(c) &&
        !clear.some((x) => Math.abs(x - layout.station(c).x) < 1.2) &&
        !(railCut && bulwarkOpening(first, layout.station(c).x, side) > WAY_GAP),
    );
    // the row across the deck at a candidate's station, its outermost cell on the moored side
    const outermost = (c: Vec2): Vec2 | null => {
      const sx = layout.station(c).x;
      const row = mainCells.filter((q) => Math.abs(layout.station(q).x - sx) < 0.25);
      const best = row.sort((p, q) => side * (layout.station(q).z - layout.station(p).z))[0];
      return best ?? null;
    };
    // the shortest crossing to the landing (the level's own dry ground at deck height), nearest midships first; the
    // landing's cell stays the quay's (the gangway is only the cells between)
    let best: { cells: Vec2[]; at: number } | null = null;
    for (const c of candidates) {
      const edge = outermost(c);
      if (!edge || used.has(key(edge))) continue;
      const step = SIDES.map((s) => SIDE_STEP[s]).find(([dx, dy]) => {
        const n: Vec2 = [edge[0] + dx, edge[1] + dy];
        return side * (layout.station(n).z - layout.station(edge).z) > 0.5;
      });
      if (!step) continue;
      const cells: Vec2[] = [];
      let cur: Vec2 = [edge[0] + step[0], edge[1] + step[1]];
      while (!landing.has(key(cur)) && cells.length < GANGWAY_REACH) {
        cells.push(cur);
        cur = [cur[0] + step[0], cur[1] + step[1]];
      }
      if (!landing.has(key(cur))) continue;
      if (!best || cells.length < best.cells.length) best = { cells, at: layout.station(edge).x };
      if (best.cells.length <= 1) break;
    }
    if (best) {
      pushAll(gangway, best.cells);
      gangwayAt = best.at;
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

  // ── the object, built again with its lanes and its gangway port ──
  const built = buildObject(
    composed,
    { ...params, clear, ...(gangwayAt !== null ? { gangway: { x: gangwayAt, side } } : {}) },
    kit,
  );
  const base = E + sink + 0.5 - design.deck;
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
  const hullCells = unionCells(placed.footprint, cellsBelow(built, { at, base, turn }, E));
  const settled = settle(plan, spec, deckLevel, hullCells, keel, own, ground, addArea);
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
  built: BuiltObject,
  design: { readonly deck: number; readonly draft: number },
  plane: number | undefined,
  ground: ReadonlyMap<LevelId, ResolvedLevel>,
): ObjectSite {
  const turn = objectTurn(built, spec.heading);
  const at = spec.at;
  // afloat on the board's one water plane (the plan's water, else the decked bodies' waterline) when there is one,
  // else at the level's floor
  const base = plane ?? level.elevation + 0.5 - design.deck;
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
  const hullCells = unionCells(
    placed.footprint,
    cellsBelow(built, { at, base, turn }, level.elevation + 0.5),
  );
  const settled = settle(plan, spec, level, hullCells, keel, new Set(), ground, (lv, a) => {
    lv.areas.push(a);
    const s = areas.get(lv.id) ?? new Set<AreaId>();
    s.add(a.id);
    areas.set(lv.id, s);
  });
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
  const landings = landingsOf(plan);
  // what the plan has without its objects: where its water is, and its surface
  const ground = groundOf(plan, palettes);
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
    return frame.form === "open" || !AFLOAT[frame.setting] ? [] : [lv.elevation + 0.5 - frame.deck];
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
  const hits = new Map<LevelId, { n: number; cell: Vec2; part: string }>();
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
        const h = hits.get(L.id) ?? { n: 0, cell: c, part: p.name };
        h.n++;
        hits.set(L.id, h);
      }
    }
  return [...hits].map(([levelId, h]) => {
    // a floor under the waterline is the ground the hull floats over: its keel reaches down into it (the water there is
    // too shallow); one over it is a floor the masts or decks rise through
    const L = levels.find((l) => l.id === levelId);
    const under = L !== undefined && L.elevation + 0.5 < site.waterline;
    return {
      severity: "warning" as const,
      code: "object_overlaps_structure" as const,
      message: under
        ? `object "${site.spec.id}": its hull reaches down through the floor of level "${levelId}" under it (${h.n} of its pieces, e.g. its ${h.part} at ${h.cell[0]},${h.cell[1]}): the water there is too shallow for it`
        : `object "${site.spec.id}": ${h.n} of its pieces rise through the floor of level "${levelId}" (e.g. its ${h.part} at ${h.cell[0]},${h.cell[1]}), which is not the object's own`,
      hint: under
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

/** The plan resolved with its objects placed as sites (see the file header). */
export function resolveWithObjects(
  plan: MapPlan,
  specs: readonly ObjectSpec[],
  palettes: ResolvePalettes,
  opts: ResolveOptions = {},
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
