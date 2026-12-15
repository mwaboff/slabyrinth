/**
 * What the storey stage generated (resolve/building/storeys.ts), by the plan copy it writes it into: each room's id with
 * its building, and the ids of the ladders it laid. The level stage reads it by exact lookup, never from an id's
 * pattern: a generated room gets its `building` (resolve/level/areas.ts), and a generated ladder's foot costs the room it
 * stands in no more than the cell it is climbed from (`generatedLinkCells`: the furnisher and the zones keep its way
 * along the wall, not through the room's middle). Kept for one build (util/build.ts buildTable).
 */
import type { MapPlan, Vec2 } from "../../contracts/plan";
import { linkCellsOnLevel } from "../../plan/links";
import { buildTable } from "../../util/build";

export interface StoreyStageIds {
  /** Each generated room's id, with its building. */
  readonly rooms: ReadonlyMap<string, string>;
  /** The ids of the generated ladders. */
  readonly ladders: ReadonlySet<string>;
  /**
   * Generator 8 (`upperRooms`): the faces "x,y,side" of a storey's cells against another building's whose wall (the
   * party wall one of their shells builds, outside itself) stands in cell x,y. The storey level hosts that edge there,
   * so its rooms are furnished and kept clear beside the wall where it stands (resolve/level/edges.ts).
   */
  readonly partyWalls?: ReadonlySet<string>;
}

export const STOREY_STAGE = buildTable<MapPlan, StoreyStageIds>("what the storey stage generated");

/** The cells of the level the resolver's own ladders stand on (none in a plan the storey stage did not write). */
export function generatedLinkCells(plan: MapPlan, levelId: string): Vec2[] {
  const ladders = STOREY_STAGE.get(plan)?.ladders;
  if (ladders === undefined || ladders.size === 0) return [];
  return linkCellsOnLevel(
    { levels: plan.levels, links: plan.links.filter((l) => ladders.has(l.id)) },
    levelId,
  );
}
