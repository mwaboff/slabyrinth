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

/** One id the storey stage generated, and what it is. */
export interface StoreyName {
  readonly kind: "level" | "room" | "ladder";
  readonly planLevel: string;
  readonly storey: number;
  /** The building it belongs to (none for a storey level, which holds several). */
  readonly building?: string;
}

/** The ids the storey stage generated in a build, exactly (`storeyNames`). Empty: nothing to fold. */
export type StoreyNames = ReadonlyMap<string, StoreyName>;

/**
 * Every id a build's storey stage generated, read from the resolved plan as data, never from an id's pattern: a storey
 * level is a level the plan does not have (its id holds "~") whose areas are a building's (`building`); each of its areas
 * is that building's room, and so is an opening of its rooms (a window; generator 8's doorway between two of them) and
 * a thing furnishing them; a link up into it is that building's ladder (the building whose room holds its arrival). A
 * building's storeys are numbered by their floor tops, lowest first. Empty for a plan with no storey level (every
 * generator up to 7), so nothing is ever rewritten there.
 */
export function storeyNames(resolved: {
  readonly levels: readonly {
    readonly id: string;
    readonly elevation: number;
    readonly bounds: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
    readonly areas: readonly { readonly id: string; readonly building?: string }[];
    readonly cells: { readonly area: readonly number[]; readonly height: readonly number[] };
    readonly openings?: readonly { readonly id: string; readonly sides: readonly (string | null)[] }[];
    readonly features?: readonly { readonly id: string; readonly at: readonly [number, number] }[];
  }[];
  readonly links?: readonly {
    readonly id: string;
    readonly toLevel: string;
    readonly arrival: readonly [number, number];
  }[];
}): StoreyNames {
  const out = new Map<string, StoreyName>();
  // each building's floor on each level the plan does not have: the lowest top of its rooms there (one per level,
  // however many rooms it has there)
  const floors = new Map<string, Map<string, number>>();
  const storeyLevels = resolved.levels.filter(
    (L) => planLevelOf(L.id) !== L.id && L.areas.some((a) => a.building !== undefined),
  );
  for (const L of storeyLevels)
    L.areas.forEach((a, k) => {
      if (a.building === undefined) return;
      const own = floors.get(a.building) ?? new Map<string, number>();
      let top = own.get(L.id) ?? Infinity;
      for (let i = 0; i < L.cells.area.length; i++)
        if (L.cells.area[i] === k + 1) top = Math.min(top, L.elevation + (L.cells.height[i] ?? 0) / 4);
      floors.set(a.building, own.set(L.id, top));
    });
  const storeyOf = new Map<string, number>();
  for (const own of floors.values())
    [...own].sort((p, q) => p[1] - q[1]).forEach(([level], n) => storeyOf.set(level, n + 1));
  for (const L of storeyLevels) {
    const storey = storeyOf.get(L.id) ?? 1;
    const planLevel = planLevelOf(L.id);
    out.set(L.id, { kind: "level", planLevel, storey });
    for (const a of L.areas)
      if (a.building !== undefined) out.set(a.id, { kind: "room", planLevel, storey, building: a.building });
    // an opening of its rooms (the shell's window out of one, generator 8's doorway between two of one building) is
    // that building's storey, said as its rooms are
    const buildingOf = new Map(L.areas.map((a) => [a.id, a.building]));
    for (const o of L.openings ?? []) {
      const [p, q] = o.sides.map((s) => (s === null ? undefined : buildingOf.get(s)));
      const building = p ?? q;
      if (building !== undefined && (p === undefined || q === undefined || p === q))
        out.set(o.id, { kind: "room", planLevel, storey, building });
    }
    // and a thing its rooms are furnished with, the building's whose room holds its cell
    for (const f of L.features ?? []) {
      const [x, y] = f.at;
      const building =
        L.areas[(L.cells.area[(y - L.bounds.y) * L.bounds.w + (x - L.bounds.x)] ?? 0) - 1]?.building;
      if (building !== undefined) out.set(f.id, { kind: "room", planLevel, storey, building });
    }
  }
  for (const lk of resolved.links ?? []) {
    const L = storeyLevels.find((q) => q.id === lk.toLevel);
    if (L === undefined) continue;
    const [x, y] = lk.arrival;
    const i = (y - L.bounds.y) * L.bounds.w + (x - L.bounds.x);
    const building = L.areas[(L.cells.area[i] ?? 0) - 1]?.building;
    const level = out.get(L.id);
    if (building !== undefined && level !== undefined)
      out.set(lk.id, { kind: "ladder", planLevel: level.planLevel, storey: level.storey, building });
  }
  return out;
}

/** What a generated id reads as in the plan's own words. */
function storeyPhrase(n: StoreyName): string {
  const s = String(n.storey);
  if (n.kind === "level") return `${n.planLevel} (storey ${s})`;
  if (n.kind === "ladder") return `the ladder to storey ${s} of building ${n.building ?? ""}`;
  return `storey ${s} of building ${n.building ?? ""}`;
}

/**
 * Text that names a storey level or one of its generated rooms or ladders, in the plan's own words: "street (storey
 * 1)", "storey 1 of building inn", "the ladder to storey 1 of building inn". Only the exact ids in `names` are read
 * (whole, the longest first); no other text is touched. The one writer of those words.
 */
export function storeyWords(text: string, names: StoreyNames): string {
  let out = text;
  for (const id of [...names.keys()].sort((a, b) => b.length - a.length)) {
    if (!out.includes(id)) continue;
    const escaped = id.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");
    out = out.replace(
      // (the whole id: an id going on with "~" is another element's, a building's own volume named like a storey's)
      new RegExp(`(?<![A-Za-z0-9_~-])${escaped}(?![A-Za-z0-9_~-])`, "g"),
      storeyPhrase(names.get(id) as StoreyName),
    );
  }
  return out;
}

/**
 * An issue or diagnostic in the plan's own words about a building's storeys, by exact lookup in `names`: one raised on a
 * storey level is said on its plan level with the storey named, "(storey 1 of building inn)" after its message ("(storey
 * 1)" when no building is known; the building from its element, else from `buildingAt`, the building whose room holds
 * its cell there); its message and hint name storey levels and their rooms and ladders as `storeyWords` does; its
 * element and elements are the building (once each). Anything else, and everything when `names` is empty, is returned as
 * it is. The one fold of what storey levels say: resolve's issues and the build's diagnostics pass through it, so the
 * app and the model only ever see plan level ids.
 */
export function inStoreyWords<
  T extends {
    readonly levelId?: string | undefined;
    readonly message: string;
    readonly hint?: string | undefined;
    readonly elementId?: string | undefined;
    readonly elementIds?: readonly string[] | undefined;
    readonly cell?: readonly [number, number] | undefined;
  },
>(
  said: T,
  names: StoreyNames,
  buildingAt?: (levelId: string, cell: readonly [number, number]) => string | undefined,
): T {
  if (names.size === 0) return said;
  const level = said.levelId === undefined ? undefined : names.get(said.levelId);
  const own = (id: string): string => names.get(id)?.building ?? id;
  const building = said.elementId === undefined ? undefined : names.get(said.elementId)?.building;
  const ids = said.elementIds === undefined ? undefined : [...new Set(said.elementIds.map(own))];
  const message = storeyWords(said.message, names);
  const hint = said.hint === undefined ? undefined : storeyWords(said.hint, names);
  const idsMoved = ids !== undefined && ids.join("\n") !== (said.elementIds ?? []).join("\n");
  if (level?.kind !== "level") {
    if (message === said.message && hint === said.hint && building === undefined && !idsMoved) return said;
    return {
      ...said,
      message,
      ...(hint !== undefined ? { hint } : {}),
      ...(building !== undefined ? { elementId: building } : {}),
      ...(ids !== undefined ? { elementIds: ids } : {}),
    };
  }
  const named =
    building ??
    (said.cell !== undefined && said.levelId !== undefined
      ? buildingAt?.(said.levelId, said.cell)
      : undefined);
  return {
    ...said,
    levelId: level.planLevel,
    message: `${message} (storey ${String(level.storey)}${named !== undefined ? ` of building ${named}` : ""})`,
    ...(hint !== undefined ? { hint } : {}),
    ...(building !== undefined ? { elementId: building } : {}),
    ...(ids !== undefined ? { elementIds: ids } : {}),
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
