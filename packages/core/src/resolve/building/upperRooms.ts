/**
 * Generator 8 (`upperRooms`, design 09 §1.2-§1.4): the rooms a building's upper storey gets on its storey level
 * (resolve/building/storeys.ts). The storey's plate is laid by the upper-storey layout (storeyLayout.ts `layStorey`) with
 * the programmes of its building's kind (gen/upperProgramme.ts) its cells hold, in a draw weighted by the building's
 * wealth, the way up's hatch its arrival; a storey no programme fits is one room of the row's single kind. Each room is
 * a named room of the storey level (`<building>~s<n>room<k>`), so the level's room stage furnishes and lights it by its
 * kind and its character, drawn from its building's (resolve/character.ts); the doorways between them are openings of
 * the level (`<building>~s<n>inner<k>`), and the walls between rooms come from the ordinary edge rule.
 *
 * Without the switch (unit 2's storeys): one unnamed room per floor height, which nothing furnishes.
 */
import type { Area, Building, MapPlan, Material, Opening, Side, Vec2 } from "../../contracts/plan";
import { BUILD_CONSTANTS } from "../../contracts/plan";
import type { CharacterWealth, ResolvedLevel, ResolvedStructure } from "../../contracts/resolved";
import type { BuildingKindWords } from "../../gen/buildingProgramme";
import { OPPOSITE, SIDE_STEP, SIDES } from "../../gen/gridGeometry";
import { cellsShape } from "../../gen/mask";
import { filledFor, upperProgrammes, upperRow } from "../../gen/upperProgramme";
import { elementSeed, subSeed } from "../../util/hash";
import { createPrng } from "../../util/prng";
import { elementCharacter } from "../character";
import { type DroppedRoom, type LayoutFamily, type LayoutRoom, layGrid, layStorey } from "./storeyLayout";

/** What the upper programme reads of a building's storey. */
export interface UpperStorey {
  /** The building's words its kind is read from. */
  readonly words: BuildingKindWords;
  /** The building's resolved wealth (its programmes' weights), if it has a character. */
  readonly wealth: CharacterWealth | undefined;
  /** The top storey of a building of three storeys or more. */
  readonly top: boolean;
  /** The storey's plate seed (`subSeed(building seed, "rooms:s<n>")`). */
  readonly seed: number;
}

/**
 * What the upper programme reads of building `st` (resolved on plan level `P`) for its storey `n`: the plan's words for
 * it, its resolved wealth (resolve/character.ts `elementCharacter`) and the storey's plate seed.
 */
export function upperStoreyOf(
  plan: MapPlan,
  P: ResolvedLevel,
  st: ResolvedStructure,
  n: number,
  top: boolean,
): UpperStorey {
  const b = plan.levels
    .find((l) => l.id === P.id)
    ?.structures?.find((s): s is Building => s.id === st.id && s.kind !== "enclosure");
  return {
    words: {
      use: b?.use,
      name: b?.name,
      tags: b?.tags,
      notes: b?.notes,
      style: st.style,
      shopfront: st.frontage?.shopfront,
    },
    wealth: elementCharacter(P, st.id)?.wealth,
    top,
    seed: subSeed(elementSeed(plan.seed, st.id, b?.seed), `rooms:s${String(n)}`),
  };
}

/** A storey's rooms as the programme lays them: named rooms over its cells and the doorways between them. */
export interface UpperStoreyRooms {
  /** The programme laid, or "single" (one room of the row's single kind). */
  readonly programme: string;
  readonly family?: LayoutFamily;
  readonly rooms: ReadonlyArray<{ readonly name: string; readonly cells: readonly Vec2[] }>;
  readonly doors: ReadonlyArray<{ readonly kind: "door" | "open"; readonly at: Vec2; readonly side: Side }>;
  readonly dropped: readonly DroppedRoom[];
}

/** The rooms of one storey plate (one floor height) with the hatch the ladder comes up through. */
export function upperStoreyRooms(
  u: UpperStorey,
  cells: readonly Vec2[],
  hatch: Vec2,
  windows: readonly Opening[],
  onward: readonly Vec2[] = [],
): UpperStoreyRooms {
  const { row } = upperRow(u.words);
  const prng = createPrng(subSeed(u.seed, "programme"));
  const programmes = upperProgrammes(row, cells.length, u.top, u.wealth, () => prng.next());
  // the hatch is open (the ladder's stairwell): a figure steps off it onto the cell beside it, away from the wall the
  // ladder stands against where it can
  const inPlate = new Set(cells.map(([x, y]) => `${String(x)},${String(y)}`));
  const has = (s: Side): boolean =>
    inPlate.has(`${String(hatch[0] + SIDE_STEP[s][0])},${String(hatch[1] + SIDE_STEP[s][1])}`);
  const off = SIDES.find((s) => has(s) && !has(OPPOSITE[s])) ?? SIDES.find(has);
  const at: Vec2 = off === undefined ? hatch : [hatch[0] + SIDE_STEP[off][0], hatch[1] + SIDE_STEP[off][1]];
  const plate = {
    cells,
    seed: u.seed,
    arrival: { kind: "ladder" as const, at, cells: [hatch, at], ...(onward.length > 0 ? { onward } : {}) },
    openings: windows.flatMap((o) =>
      o.at ? [{ kind: o.kind, at: [o.at.x, o.at.y] as Vec2, side: o.at.side, width: o.width ?? 1 }] : [],
    ),
  };
  // (each programme's repeatable unit repeats up to what the storey holds: gen/upperProgramme.ts filledFor)
  const laid =
    layStorey<LayoutRoom>(
      plate,
      programmes
        .map((p) => filledFor(p, cells.length))
        .map((p) => ({ id: p.id, landing: p.landing, units: p.units })),
    ) ??
    // a plate no set lays: rooms of the row's single kind, each its ordinary size, off the landing
    layGrid<LayoutRoom>(plate, row.programmes[0].landing, row.single);
  if (laid)
    return {
      programme: laid.set,
      family: laid.family,
      rooms: laid.rooms.map((r) => ({ name: r.room.name, cells: r.cells })),
      doors: laid.doorways.map((d) => ({ kind: d.kind, at: d.at, side: d.side })),
      dropped: laid.dropped,
    };
  return { programme: "single", rooms: [{ name: row.single.name, cells }], doors: [], dropped: [] };
}

/**
 * The id of a room (`<building>~s<n>room<k>`) or of a doorway between rooms (`<building>~s<n>inner<k>`) of a building's
 * storey: the one place these ids are made (objects/siteIds.ts reads them back).
 */
export const storeyElementId = (building: string, n: number, kind: "room" | "inner", k: number): string =>
  `${building}~s${String(n)}${kind}${String(k)}`;

/** A storey's cells as the storey stage reads them. */
interface StoreyCell {
  readonly x: number;
  readonly y: number;
  readonly floorTop: number;
  readonly floor: Material;
}

/**
 * The areas and doorways of building `building`'s storey `n` on a storey level at `elevation`: one plate per floor
 * height (a building's volumes may stand their storey n at different heights). With the upper programme (`upper`), the
 * plate the ladder comes up in is laid out in rooms and any other is one room of its row's single kind; without it,
 * each plate is one unnamed room.
 */
export function storeyAreas(
  building: string,
  n: number,
  cells: Iterable<StoreyCell>,
  elevation: number,
  ladders: readonly Vec2[],
  onward: readonly Vec2[],
  windows: readonly Opening[],
  upper: UpperStorey | null,
): { areas: Area[]; doors: Opening[] } {
  const byTop = new Map<number, StoreyCell[]>();
  for (const c of cells) byTop.set(c.floorTop, [...(byTop.get(c.floorTop) ?? []), c]);
  const areas: Area[] = [];
  const doors: Opening[] = [];
  for (const [top, plate] of [...byTop.entries()].sort((a, b) => a[0] - b[0])) {
    const floor = plate[0]?.floor;
    const xy = plate.map((c): Vec2 => [c.x, c.y]);
    const room = (name: string | undefined, roomCells: readonly Vec2[], landing = false): void => {
      areas.push({
        id: storeyElementId(building, n, "room", areas.length + 1),
        kind: "room",
        shape: cellsShape(roomCells),
        floorHeight: top - BUILD_CONSTANTS.floorThickness - elevation,
        ...(floor !== undefined ? { floor } : {}),
        ...(name !== undefined ? { name } : {}),
        ...(landing ? { walls: "perimeter" as const } : {}),
      });
    };
    if (upper === null) {
      room(undefined, xy);
      continue;
    }
    // (each plate is laid from the ladder coming up in it: storeys.ts gives every floor height one where it can)
    const inPlate = (l: Vec2): boolean => plate.some((c) => c.x === l[0] && c.y === l[1]);
    const ladder = ladders.find(inPlate);
    if (ladder === undefined) {
      room(upperRow(upper.words).row.single.name, xy);
      continue;
    }
    const laid = upperStoreyRooms(upper, xy, ladder, windows, onward.filter(inPlate));
    // the landing builds no wall toward its rooms ("perimeter": only its outer walls, the shell's, with their windows):
    // the rooms off it build theirs, standing in the rooms, so a corridor 1 wide keeps its width in a theme of thick
    // walls (between two areas the larger hosts the wall: resolve/level/edges.ts)
    // (a laid set's first room is its landing; a storey no layout fits is one room, walled as any)
    laid.rooms.forEach((r, i) => {
      room(r.name, r.cells, i === 0 && laid.programme !== "single");
    });
    for (const d of laid.doors)
      doors.push({
        id: storeyElementId(building, n, "inner", doors.length + 1),
        kind: d.kind,
        at: { x: d.at[0], y: d.at[1], side: d.side },
        width: 1,
      });
  }
  return { areas, doors };
}
