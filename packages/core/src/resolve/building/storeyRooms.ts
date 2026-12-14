/**
 * The rooms the storey stage generates (resolve/building/storeys.ts), by the plan copy it writes them into: each room's
 * id with its building. The level stage reads it (resolve/level/areas.ts) to give such a room its `building`, by exact
 * lookup, never from the room id's pattern. Kept for one build (util/build.ts buildTable).
 */
import type { MapPlan } from "../../contracts/plan";
import { buildTable } from "../../util/build";

export const STOREY_ROOMS = buildTable<MapPlan, ReadonlyMap<string, string>>("a storey level's rooms");
