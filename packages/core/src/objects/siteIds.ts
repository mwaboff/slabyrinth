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
 * guide only ever names plan levels. Which kind of added level it is: `isSiteLevel`, `storeyLevelOf`.
 */
export const planLevelOf = (levelId: string): string => levelId.split("~")[0] as string;

/** The tags of the levels a composed object's site stage adds (resolve/objectSite.ts): decks below, upper and raised decks, its water's bed. */
export const SITE_LEVEL_TAGS = ["below", "upper", "above", "bed"] as const;
export type SiteLevelTag = (typeof SITE_LEVEL_TAGS)[number];

const SITE_LEVEL = new RegExp(`^[^~]+~(?:${SITE_LEVEL_TAGS.join("|")})\\d*$`);

/**
 * Whether a built level is one a composed object's site stage added ("quay~below", "quay~bed2"): it holds only its
 * objects' places. Narrower than "not a plan level" (`planLevelOf(id) !== id`): a building's storey level is not one, so
 * what is said about it is never handed to an object.
 */
export const isSiteLevel = (levelId: string): boolean => SITE_LEVEL.test(levelId);

/**
 * The level that holds storey `storey` (1 = the first upper floor) of every building on plan level `planLevel`, each at
 * its own floor height (generator 8, design 09: one level per storey index).
 */
export const storeyLevelId = (planLevel: string, storey: number): string => `${planLevel}~s${String(storey)}`;

/** A storey level's id (`storeyLevelId`, with a cluster letter or not: "street~s1", "street~s1b"), read back; else null. */
export function storeyLevelOf(levelId: string): { planLevel: string; storey: number } | null {
  const m = /^([^~]+)~s(\d+)[a-z]?$/.exec(levelId);
  return m ? { planLevel: m[1] as string, storey: Number(m[2]) } : null;
}

/** The building an element of a storey level belongs to (its rooms and doors are "<building>~s<n>..."), or null. */
export function storeyBuildingOf(elementId: string | undefined): string | null {
  const m = elementId === undefined ? null : /^([^~]+)~s\d+[a-z]/.exec(elementId);
  return m?.[1] ?? null;
}

/**
 * An issue or diagnostic raised on a building's storey level, said on its plan level with the storey named: "(storey 1
 * of building inn)" after its message ("(storey 1)" when no building is known), the building from its element, else
 * from `buildingAt` (the building whose room holds its
 * cell on that level). Anything else is returned as it is. The one fold of what storey levels say: resolve's issues and
 * the build's diagnostics pass through it, so the app and the model only ever see plan level ids.
 */
export function inStoreyWords<
  T extends {
    readonly levelId?: string | undefined;
    readonly message: string;
    readonly elementId?: string | undefined;
    readonly cell?: readonly [number, number] | undefined;
  },
>(said: T, buildingAt?: (levelId: string, cell: readonly [number, number]) => string | undefined): T {
  const at = said.levelId === undefined ? null : storeyLevelOf(said.levelId);
  if (at === null || said.levelId === undefined) return said;
  const building =
    storeyBuildingOf(said.elementId) ??
    (said.cell !== undefined ? buildingAt?.(said.levelId, said.cell) : undefined) ??
    null;
  return {
    ...said,
    levelId: at.planLevel,
    message: `${said.message} (storey ${String(at.storey)}${building !== null ? ` of building ${building}` : ""})`,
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
