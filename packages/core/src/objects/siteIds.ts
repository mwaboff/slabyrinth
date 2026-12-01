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
 * ("quay~below", "quay~bed") belongs to the plan level its objects are written on; a plan level is its own. The ONE
 * reading resolve, realize, the estimate, the chunker and every per-level count use, so a build asked for one plan level
 * is that level with its objects whole.
 */
export const planLevelOf = (levelId: string): string => levelId.split("~")[0] as string;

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
