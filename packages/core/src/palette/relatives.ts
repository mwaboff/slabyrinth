/**
 * Pieces of the GM's install that no bundled palette names, joined to the palettes of one plan (generator 9,
 * `relativesJoin`). The plan remembers them (MapPlan.relatives: the app finds them when the plan is made, scene3d
 * geom/relatives.ts, and writes them down once), so a TaleSpire update never changes a saved map, and the map is the
 * same on another PC.
 *
 * `palettesOf` is the one place they join: everything that has a plan and palettes (the resolve, the build, its checks,
 * the 2D preview, the 3D view, the review) asks it, so all of them see the same pieces. A relative takes every entry of
 * its palette piece in the roles that take relatives, with the entry's facing, offset and tone, its own size, and half
 * the weight, behind the role's own pieces.
 */
import { lengthAxisOf } from "../catalog/derive";
import type { Palette, PaletteVariant, RoleName } from "../contracts/compiler";
import type { FeatureType, MapPlan } from "../contracts/plan";
import { FEATURE_INFO } from "../gen/catalog";
import { generatorProfile } from "../plan/generator";
import { canonicalJson } from "../util/canonical";
import { own } from "../util/own";
import type { ResolvePalettes } from "./resolve";
import { roleFamily } from "./roles";
import { borrowRisk } from "./traits";

type Relatives = NonNullable<MapPlan["relatives"]>;

/**
 * The role families whose pieces are only looked at, stood on or walked past, so another piece of the same shape does
 * as well. Every other family takes none, a new one too until it is added here: doors, windows, stairs, ladders and
 * lights do something, roofs, chimneys and joints must fit each other, a ship's and a stall's parts are built into one
 * body, and markers mean something.
 */
const FAMILIES: ReadonlySet<string> = new Set([
  "floor",
  "fill",
  "bed",
  "cliff",
  "ledge",
  "pier",
  "wall",
  "wall_post",
  "facade",
  "facade_post",
  "footing",
  "feature",
  "ruin_block",
  "ruin_growth",
  "ruin_prop",
  "ruin_rubble",
]);

/** Does the role take relatives? Of the features: no light, nothing for the GM only, nothing other things stand on. */
export function takesRelatives(role: RoleName): boolean {
  const family = roleFamily(role);
  if (!FAMILIES.has(family) || borrowRisk(role) !== null) return false;
  return (
    family !== "feature" || own(FEATURE_INFO, role.slice(family.length + 1) as FeatureType)?.support !== true
  );
}

/** A relative's pick weight, as a share of its palette piece's. */
const WEIGHT_SHARE = 0.5;

/** The entry a relative takes from its palette piece's entry `v`. */
function entryBeside(v: PaletteVariant, asset: string, p: Relatives[string]): PaletteVariant {
  const entry: PaletteVariant = {
    ...v,
    asset,
    name: p.name,
    geom: {
      size: p.size,
      originAt: p.originAt,
      boundsCenter: p.boundsCenter,
      lengthAxis: lengthAxisOf(p.size),
    },
    weight: (v.weight ?? 1) * WEIGHT_SHARE,
  };
  // its palette piece's stand-ins are not its own; it stacks by the same courses only when it is as tall
  delete entry.alternates;
  delete entry.alternateGeom;
  if (p.size.y !== v.geom.size.y) delete entry.stack;
  return entry;
}

/** The palettes with the relatives' entries behind each role's own (copies; a palette that gains none is the same). */
function withRelatives(
  palettes: ResolvePalettes["palettes"],
  relatives: Relatives,
): ResolvePalettes["palettes"] {
  // (in id order: picks are seeded by position, so the order is the plan's content, not its key order)
  const joining = Object.entries(relatives)
    .map(([id, p]) => ({ id: id.toLowerCase(), of: p.of.toLowerCase(), piece: p }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const joined = (p: Palette): Palette => {
    const roles: Palette["roles"] = { ...p.roles };
    for (const [role, def] of Object.entries(p.roles)) {
      if (!takesRelatives(role)) continue;
      const named = new Set(def.variants.map((v) => v.asset.toLowerCase()));
      const more = joining.flatMap(({ id, of, piece }) =>
        named.has(id)
          ? []
          : def.variants
              // (a piece that is one part of a built-up whole has no relative there)
              .filter((v) => v.asset.toLowerCase() === of && (v.parts ?? []).length === 0)
              .map((v) => entryBeside(v, id, piece)),
      );
      if (more.length > 0) roles[role] = { ...def, variants: [...def.variants, ...more] };
    }
    return { ...p, roles };
  };
  return Object.fromEntries(Object.entries(palettes).map(([theme, p]) => [theme, joined(p)]));
}

/** The palettes of the last plans asked for, by the palettes they were made from and the relatives' content. */
const made = new WeakMap<object, Map<string, ResolvePalettes>>();
/** What each of them was made from, so that palettes with relatives are never given them twice. */
const madeFrom = new WeakMap<object, { base: ResolvePalettes; key: string }>();
const keys = new WeakMap<Relatives, string>();
/** Kept per palettes object: one per map opened, and each shares all but the changed roles with the palettes. */
const KEPT = 4;

/**
 * The palettes `plan` is resolved, built and judged with: `palettes` with the plan's relatives joined, the very same
 * object when it has none or its generator does not know them. One object per palettes and relatives (the palette view
 * and the callers' memos are kept per object), and asking again with the result gives the result.
 */
export function palettesOf<P extends ResolvePalettes>(
  plan: Pick<MapPlan, "generator" | "relatives">,
  palettes: P,
): P {
  const { relatives } = plan;
  if (relatives === undefined || !generatorProfile(plan).relativesJoin) return palettes;
  let key = keys.get(relatives);
  if (key === undefined) keys.set(relatives, (key = canonicalJson(relatives)));
  const from = madeFrom.get(palettes);
  if (from?.key === key) return palettes;
  // (made from P, by spreading it: the base and its copies are of one type)
  const base = (from?.base ?? palettes) as P;
  const byKey = made.get(base) ?? new Map<string, ResolvePalettes>();
  made.set(base, byKey);
  let out = byKey.get(key) as P | undefined;
  if (out === undefined) {
    out = {
      ...base,
      palettes: withRelatives(base.palettes, relatives),
      relatives: new Map(Object.entries(relatives).map(([id, p]) => [id.toLowerCase(), p.of.toLowerCase()])),
    };
    madeFrom.set(out, { base, key });
  }
  byKey.delete(key);
  byKey.set(key, out);
  for (const old of byKey.keys()) if (byKey.size > KEPT) byKey.delete(old);
  return out;
}
