/**
 * Generator 8 (`roomDetailShare`, design 09 §1.8): the detail of the rooms the resolver makes of buildings (their
 * ground storeys' rooms and their upper storeys') scales with how many there are, within the map's interior budget
 * (the tuning `interiorBudget`), so a town or a tall tower is not furnished in full in its first rooms and left bare in
 * its last.
 *
 * A room's full cost F is what the room stage lays in it at full detail, counted as the furnisher lays it (the first
 * resolve's own count, FeatureWork.roomPieces): the kind's props per 10 tiles is not that count (the lining stops on its
 * fill long before it, so it is 4 to 9 times what is laid) and is not used. Its essentials E are its kind's minimum set
 * (gen/roomTraits.ts), plus one light unless the set names one or the room's drawn light is dark (a light the set names
 * counted once, and not at all in a dark room). At or under the budget nothing changes. Over it the plan is resolved
 * again with each room's share: a keyed building's rooms keep F (they are filled first), every other room gets
 * E + α(F − E) pieces, one α for the whole map, set so the map's total meets the budget (0 when the keyed rooms and
 * the essentials alone pass it: no room ever goes under its essentials).
 *
 * What each room got is data for the model's text (roomDetailOf): its full cost, essentials, the pieces it was given
 * and laid, and the share it was furnished at.
 */
import type { ElementId, MapPlan } from "../contracts/plan";
import type { ResolvedLevel } from "../contracts/resolved";
import type { RoomKind } from "../gen/roomPurpose";
import { ROOM_TRAITS } from "../gen/roomTraits";
import type { ResolveLevelState } from "./level/state";

/** A room's cost, as the first resolve measured it. */
export interface RoomCost {
  readonly id: ElementId;
  /** F: the pieces the room stage laid in it at full detail. */
  readonly full: number;
  /** E: its kind's minimum set and its light (essentialsOf). */
  readonly essentials: number;
  /** Its building has a key: it keeps full detail. */
  readonly keyed: boolean;
}

/** What the room stage laid in a room (resolve/level/features.ts FeatureWork.roomPieces). */
export interface RoomLaid {
  /** The pieces it laid. */
  readonly laid: number;
  /** E: the room's kind's minimum set and its light (essentialsOf, by its drawn light). */
  readonly essentials: number;
  /** The pieces it was given when thinned (absent: full detail). */
  readonly given?: number;
}

/** A room's cost and the pieces it is given (the room stage reads it: resolve/level/grid.ts LevelContext.roomDetail). */
export interface RoomShare {
  /** F: the pieces it takes at full detail. */
  readonly full: number;
  /** E: its kind's minimum set and its light. */
  readonly essentials: number;
  /** The pieces it is given (F when it is not thinned). */
  readonly pieces: number;
}

/** What a room was given and what it got (roomDetailOf). */
export interface RoomDetail extends RoomShare {
  /** The pieces the room stage laid in it. */
  readonly laid: number;
  /** The share of its full detail it was furnished at, 0..100: the pieces laid of F, 100 when not thinned. */
  readonly percent: number;
}

/** E: a kind's minimum set, plus one light unless the set names one; a dark room has no light. */
export function essentialsOf(kind: RoomKind, dark: boolean): number {
  const minimum = ROOM_TRAITS[kind].minimum;
  const namesLight = minimum.includes("light");
  if (dark) return minimum.length - (namesLight ? 1 : 0);
  return minimum.length + (namesLight ? 0 : 1);
}

/**
 * Each room's pieces when the rooms' full costs pass the budget (null at or under it): keyed rooms full, every other
 * room E + α(F − E) (rounded), one α for the map.
 */
export function detailShares(rooms: readonly RoomCost[], budget: number): Map<ElementId, number> | null {
  const total = rooms.reduce((a, r) => a + r.full, 0);
  if (total <= budget) return null;
  // a room that lays fewer than its essentials keeps what it lays
  const floor = (r: RoomCost): number => Math.min(r.essentials, r.full);
  let fixed = 0;
  let spread = 0;
  for (const r of rooms) {
    if (r.keyed) fixed += r.full;
    else {
      fixed += floor(r);
      spread += r.full - floor(r);
    }
  }
  const alpha = spread > 0 ? Math.min(1, Math.max(0, (budget - fixed) / spread)) : 0;
  const out = new Map<ElementId, number>();
  for (const r of rooms) {
    const e = floor(r);
    out.set(r.id, r.keyed ? r.full : Math.round(e + alpha * (r.full - e)));
  }
  return out;
}

/** The share a room was furnished at: the pieces laid of its full cost, 100 when not thinned. */
export function percentOf(full: number, laid: number): number {
  return laid >= full ? 100 : Math.floor((100 * laid) / full);
}

/** Each room the room stage furnished by kind on these levels at full detail, with its cost; keyed by its building. */
export function roomCosts(plan: MapPlan, levels: readonly ResolveLevelState[]): RoomCost[] {
  const keyed = keyedBuildings(plan);
  return levels.flatMap(({ grid, features }) =>
    [...features.roomPieces].map(([id, r]): RoomCost => {
      const building = grid.areas[grid.areaIndexById.get(id) ?? -1]?.building;
      return {
        id,
        full: r.laid,
        essentials: r.essentials,
        keyed: building !== undefined && keyed.has(building),
      };
    }),
  );
}

/** The rooms' shares when their full costs pass the budget (LevelContext.roomDetail); null at or under it. */
export function roomShares(costs: readonly RoomCost[], budget: number): Map<ElementId, RoomShare> | null {
  const pieces = detailShares(costs, budget);
  if (pieces === null) return null;
  return new Map(
    costs.map((c) => [c.id, { full: c.full, essentials: c.essentials, pieces: pieces.get(c.id) ?? c.full }]),
  );
}

/** What a level's rooms were given and got (recordRoomDetail), from its room stage and the shares it was given. */
export function laidDetail(
  laid: ReadonlyMap<ElementId, RoomLaid>,
  shares: ReadonlyMap<ElementId, RoomShare> | undefined,
): Map<ElementId, RoomDetail> {
  const out = new Map<ElementId, RoomDetail>();
  for (const [id, r] of laid) {
    const full = shares?.get(id)?.full ?? r.laid;
    out.set(id, {
      full,
      essentials: r.essentials,
      pieces: r.given ?? full,
      laid: r.laid,
      percent: r.given === undefined ? 100 : percentOf(full, r.laid),
    });
  }
  return out;
}

/** What each level's generated rooms were given and got, by the resolved level (written by resolvePlan.ts). */
const ROOM_DETAIL = new WeakMap<ResolvedLevel, ReadonlyMap<ElementId, RoomDetail>>();

/** Records a resolved level's rooms (resolvePlan.ts, generator 8 `roomDetailShare`). */
export function recordRoomDetail(level: ResolvedLevel, rooms: ReadonlyMap<ElementId, RoomDetail>): void {
  if (rooms.size > 0) ROOM_DETAIL.set(level, rooms);
}

/**
 * The rooms the resolver made of buildings in a resolved plan, by id, with what each was given and got (its share in
 * `percent`): every such room furnished by its kind, on every level. Empty for a plan below generator 8, and for a
 * resolved plan this process did not resolve (the record is not part of the resolved contract: a copy carries none).
 */
export function roomDetailOf(resolved: { readonly levels: readonly ResolvedLevel[] }): Map<ElementId, RoomDetail> {
  const out = new Map<ElementId, RoomDetail>();
  for (const level of resolved.levels) for (const [id, d] of ROOM_DETAIL.get(level) ?? []) out.set(id, d);
  return out;
}

/** The building a plan's room belongs to has a key (Building.key): the GM said it matters. */
export function keyedBuildings(plan: MapPlan): ReadonlySet<string> {
  const out = new Set<string>();
  for (const level of plan.levels)
    for (const s of level.structures ?? []) if (s.kind !== "enclosure" && s.key !== undefined) out.add(s.id);
  return out;
}
