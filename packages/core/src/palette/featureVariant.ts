/**
 * The ONE answer to "which role does a feature of this type build from, and does its `variant` take there". Realize
 * builds by it (compile/realize/features.ts paletteAsset and featurePool) and the resolver says by it when a plan's
 * variant does nothing (resolve/level/features.ts, generator 8 `saysIgnoredWords`), so the warning and the build cannot
 * disagree. The rules, in one place:
 *   - generator 4 (`sharedSmallThings`): small things on a surface are one family table over two roles
 *     (gen/surfaces.ts): the first role that has the asked family wins, else the first role there is;
 *   - generator 3 (`stallsAndLines`): a stall's variant is the kind of goods it sells, which stands on its
 *     `feature.stall` piece (gen/market.ts stallPieceOf: the kinds with goods share the bare table's);
 *   - the variant takes when the role's variants (before any other narrowing) carry that name; else the default is
 *     built.
 */
import type { RoleName } from "../contracts/compiler";
import type { FeatureType } from "../contracts/plan";
import { stallPieceOf } from "../gen/market";
import { featureRoles } from "../gen/surfaces";
import type { GeneratorProfile } from "../plan/generator";
import { variantNamed } from "./filters";
import type { ResolvedVariant, RoleResolution, VariantFilter } from "./resolve";
import { featureRole } from "./roles";

/** How a caller asks for roles: the first of `roles` that resolves in the feature's theme (realize's `lookup`). */
export type FeatureRoleAsk = (roles: RoleName[], filter?: VariantFilter) => RoleResolution | null;

/** The switches the answer reads. */
export type FeatureVariantRules = Pick<GeneratorProfile, "sharedSmallThings" | "stallsAndLines">;

/** The roles a feature of `type` may be built from, in the order they are asked. */
export function featureRoleList(rules: FeatureVariantRules, type: FeatureType): RoleName[] {
  return rules.sharedSmallThings ? [...featureRoles(type)] : [featureRole(type)];
}

/** The resolution a feature of `type` with `variant` is built from, or null when no role of it resolves. */
export function featureResolution(
  ask: FeatureRoleAsk,
  rules: FeatureVariantRules,
  type: FeatureType,
  variant: string | undefined,
): RoleResolution | null {
  const roles = featureRoleList(rules, type);
  return (
    (roles.length > 1 && variant !== undefined ? ask([...roles], variantNamed(variant)) : null) ??
    ask([...roles])
  );
}

/** The variant name a feature's `variant` asks its role for (a stall's kind: the piece it stands on). */
export function wantedVariant(
  rules: FeatureVariantRules,
  type: FeatureType,
  variant: string | undefined,
): string | undefined {
  return rules.stallsAndLines && type === "stall" && variant !== undefined ? stallPieceOf(variant) : variant;
}

/**
 * The variants of `res` a feature's `variant` picks: undefined when it asks none (the role's own pool), empty when it
 * does nothing there (the default is built).
 */
export function variantPicks(
  res: RoleResolution,
  rules: FeatureVariantRules,
  type: FeatureType,
  variant: string | undefined,
): ResolvedVariant[] | undefined {
  const want = wantedVariant(rules, type, variant);
  return want === undefined ? undefined : res.variants.filter((u) => u.variant === want);
}

/**
 * Whether a feature's `variant` does nothing in its theme: null when it takes, when it has none, or when no role of the
 * type resolves there (nothing is built); else the variant names the roles it would be built from offer (each role of
 * the type that resolves, in order, distinct), for the message.
 */
export function ignoredVariant(
  ask: FeatureRoleAsk,
  rules: FeatureVariantRules,
  type: FeatureType,
  variant: string | undefined,
): { offered: string[] } | null {
  if (variant === undefined) return null;
  const res = featureResolution(ask, rules, type, variant);
  if (res === null) return null;
  if ((variantPicks(res, rules, type, variant)?.length ?? 0) > 0) return null;
  const offered: string[] = [];
  for (const role of featureRoleList(rules, type))
    for (const u of ask([role])?.variants ?? [])
      if (u.variant !== undefined && !offered.includes(u.variant)) offered.push(u.variant);
  return { offered };
}
