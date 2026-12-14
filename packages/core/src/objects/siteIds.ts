/**
 * The ids of an object placed as a site (resolve/objectSite.ts), one reading for every stage: the object's own areas
 * are `<object>~~<part>` (its decks, rooms, gangway), its arrangement instances `<object>`, `<object>#<n>` (one object
 * split into instances) and `<object>@<level>` (its pieces on another level). The one question the stages ask:
 * which object owns this element.
 */

/** The object an instance or a site area belongs to, or null for an element no object placed. */
export function objectOf(elementId: string | undefined): string | null {
  if (elementId === undefined || elementId === "") return null;
  const m = /^([^#@~]+)([#@~].*)?$/.exec(elementId);
  return m?.[1] ?? null;
}

/** The recipe word an object's own arrangement instances carry: `object:<recipe>` (objects/place.ts writes it). */
const OBJECT_RECIPE_PREFIX = "object:";

/** The recipe of an instance of an object's body built by `recipe`. */
export const objectBodyRecipe = (recipe: string): string => `${OBJECT_RECIPE_PREFIX}${recipe}`;

/**
 * Is an arrangement instance part of an object's own body (its hull, decks, rails, masts: whatever placeObject laid,
 * however the object was split into instances or levels), not a thing furnishing one of its rooms? Read from the mark
 * the build puts on the instance, never from its id.
 */
export const isObjectBody = (a: { readonly recipe: string }): boolean =>
  a.recipe.startsWith(OBJECT_RECIPE_PREFIX);

/**
 * The plan level a built level belongs to: a level a composed object's site stage added for its decks or its bed
 * ("quay~below", "quay~bed") belongs to the plan level its objects are written on, and a level of its buildings' upper
 * storeys ("street~s1", generator 8: `storeyLevelOf`) to the plan level its buildings stand on; a plan level is its own.
 * The ONE folding reading resolve, realize, the estimate, the chunker and every per-level count use, so a build asked
 * for one plan level is that level with its objects and its buildings' storeys whole, and a build record or a paste
 * guide only ever names plan levels. What a storey level says is folded onto its plan level before anything else
 * reads it (`inStoreyWords`), so the objects' readers of site levels never see one.
 */
export const planLevelOf = (levelId: string): string => levelId.split("~")[0] as string;

/**
 * The level that holds storey `storey` (1 = the first upper floor) of every building on plan level `planLevel`, each at
 * its own floor height (generator 8, design 09: one level per storey index).
 */
export const storeyLevelId = (planLevel: string, storey: number): string => `${planLevel}~s${String(storey)}`;

/**
 * The levels that stand over the whole map: every level but a building's storey level, which holds only its buildings'
 * storeys (generator 8). The readers of "the next level up" for the whole of a level ask these (the cap over a rock
 * wall, a cave's shelves); what is over one cell is asked cell by cell (resolve/levelGrid.ts levelOver).
 */
export const mapWideLevels = <T extends { readonly id: string }>(levels: readonly T[]): T[] =>
  levels.filter((l) => storeyLevelOf(l.id) === null);

/** A storey level's id (`storeyLevelId`, with a cluster letter or not: "street~s1", "street~s1b"), read back; else null. */
export function storeyLevelOf(levelId: string): { planLevel: string; storey: number } | null {
  const m = /^([^~]+)~s(\d+)[a-z]?$/.exec(levelId);
  return m ? { planLevel: m[1] as string, storey: Number(m[2]) } : null;
}

/** The building an element of a storey level belongs to (its rooms and ladders are "<building>~s<n>..."), or null. */
export function storeyBuildingOf(elementId: string | undefined): string | null {
  const m = elementId === undefined ? null : /^([^~]+)~s\d+[a-z]/.exec(elementId);
  return m?.[1] ?? null;
}

/** A doorway between the rooms of a building's storey (generator 8, `upperRooms`): "<building>~s<n>inner<k>". */
export const isStoreyDoorway = (id: string): boolean => /^[^~]+~s\d+inner\d+$/.test(id);

/**
 * A storey level's generated elements as they are written in text: "<building>~s<n>room<k>", "<building>~s<n>ladder",
 * and (generator 8, `upperRooms`) the doorways between its rooms, "<building>~s<n>inner<k>".
 */
const STOREY_ELEMENT = /\b([A-Za-z0-9_-]+)~s(\d+)(room|ladder|inner)\d*/g;

/**
 * Text that names a building's storey level or one of its generated elements, in the plan's own words: a storey level
 * ("street~s1", one of `storeyIds`) reads "street (storey 1)", a storey's room "storey 1 of building inn", its ladder
 * "the ladder to storey 1 of building inn". No storey level's internal id reaches the GM or the model as something to
 * edit. The one writer of those words (`inStoreyWords` passes every issue and diagnostic through it).
 */
export function storeyWords(text: string, storeyIds: readonly string[] = []): string {
  let out = text.replace(STOREY_ELEMENT, (_whole, b: string, n: string, kind: string) =>
    kind === "ladder" ? `the ladder to storey ${n} of building ${b}` : `storey ${n} of building ${b}`,
  );
  for (const id of storeyIds) {
    const at = storeyLevelOf(id);
    if (at === null || !out.includes(id)) continue;
    // (the whole id only: not inside "bigstreet~s1" or "street~s12")
    const whole = new RegExp(`(?<![A-Za-z0-9_-])${id.replace(/[-]/g, "\\-")}(?![0-9a-z])`, "g");
    out = out.replace(whole, `${at.planLevel} (storey ${String(at.storey)})`);
  }
  return out;
}

/**
 * An issue or diagnostic in the plan's own words about a building's storeys: one raised on a storey level is said on its
 * plan level with the storey named, "(storey 1 of building inn)" after its message ("(storey 1)" when no building is
 * known; the building from its element, else from `buildingAt`, the building whose room holds its cell on that level);
 * its message and hint name storey levels and their elements as `storeyWords` does, and its element is the building.
 * Anything else is returned as it is. The one fold of what storey levels say: resolve's issues and the build's
 * diagnostics pass through it, so the app and the model only ever see plan level ids.
 */
export function inStoreyWords<
  T extends {
    readonly levelId?: string | undefined;
    readonly message: string;
    readonly hint?: string | undefined;
    readonly elementId?: string | undefined;
    readonly cell?: readonly [number, number] | undefined;
  },
>(
  said: T,
  buildingAt?: (levelId: string, cell: readonly [number, number]) => string | undefined,
  storeyIds: readonly string[] = [],
): T {
  const at = said.levelId === undefined ? null : storeyLevelOf(said.levelId);
  const building = storeyBuildingOf(said.elementId);
  const words = (t: string): string => storeyWords(t, storeyIds);
  const message = words(said.message);
  const hint = said.hint === undefined ? undefined : words(said.hint);
  if (at === null || said.levelId === undefined) {
    if (message === said.message && hint === said.hint && building === null) return said;
    return {
      ...said,
      message,
      ...(hint !== undefined ? { hint } : {}),
      ...(building !== null ? { elementId: building } : {}),
    };
  }
  const named =
    building ?? (said.cell !== undefined ? buildingAt?.(said.levelId, said.cell) : undefined) ?? null;
  return {
    ...said,
    levelId: at.planLevel,
    message: `${message} (storey ${String(at.storey)}${named !== null ? ` of building ${named}` : ""})`,
    ...(hint !== undefined ? { hint } : {}),
    ...(building !== null ? { elementId: building } : {}),
  };
}

/** Whether a built level belongs to one of the plan levels asked for (none asked: every level). */
export const builtLevelIn = (levelId: string, asked: ReadonlySet<string> | null | undefined): boolean =>
  asked === null || asked === undefined || asked.has(levelId) || asked.has(planLevelOf(levelId));

/** An object's own area id for one of its parts. */
export const siteAreaId = (object: string, part: string): string => `${object}${SITE_AREA}${part}`;

/**
 * The mark between an object's id and its area's part: two tildes, so an object's area never reads as a building's
 * room (`<building>~room<n>`, resolve/building/rooms.ts), which has one.
 */
const SITE_AREA = "~~";

/** The parts of a site that are the ground an object stands in, not a place: the water cut under its hull, its bed. */
const SITE_GROUND = ["water", "bed"] as const;

/** An object's ground area id: the water cut under its hull, or the bed under its keel. */
export const siteGroundId = (object: string, part: (typeof SITE_GROUND)[number]): string =>
  siteAreaId(object, part);

/** Whether an area is ground an object stands in (nobody walks to it, nothing is said about it), not a place. */
export const isSiteGround = (areaId: string | undefined): boolean =>
  areaId !== undefined && SITE_GROUND.some((p) => areaId.endsWith(`${SITE_AREA}${p}`));

/** Whether an area is one an object placed (`<object>~~<part>`), and which. */
export function areaObject(areaId: string | undefined): string | null {
  return areaId !== undefined && areaId.includes(SITE_AREA) ? objectOf(areaId) : null;
}
