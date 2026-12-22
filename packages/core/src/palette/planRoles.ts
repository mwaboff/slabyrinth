/**
 * The ONE answer to "which pieces does role R have in theme T, for a plan of generator G, built with these palettes".
 *
 * Realize builds from it (compile/realize/context.ts `lookup`, which adds the diagnostics), verify judges the build by
 * it (compile/verify/context.ts) and the palette view the resolver and the design review ask goes through it
 * (palette/view.ts). Before, each built its own resolver: verify saw roles the plan's generator hides (`minGenerator`)
 * and fell back to another theme than realize for a theme with no palette, so it could judge a wall realize did not
 * build. The rules, in one place:
 *   - generator: a role introduced after the plan's generator (`minGenerator`) does not exist for it;
 *   - theme fallback: a theme with no palette of its own is asked as the default theme;
 *   - default theme: `generic` when the catalog has it, else its first palette.
 * Answers are memoized for the life of the object (one build, or one palette view).
 */
import type { RoleName } from "../contracts/compiler";
import type { Material, ThemeId } from "../contracts/plan";
import { minOf } from "../util/lists";
import { own } from "../util/own";
import {
  GENERIC_THEME,
  resolveRole,
  type ResolveOutcome,
  type ResolvePalettes,
  type ResolvedVariant,
  type VariantFilter,
} from "./resolve";
import { measuredShape } from "./pieceShape";
import { floorRole, wallRole } from "./roles";
import { wallTopMaterial } from "./wallTop";
import { traitPool, traitQueryKey, type TraitPool, type TraitQuery } from "./traitPools";

export interface PlanRoles {
  /** The generator whose roles are visible (`minGenerator` at most this). */
  readonly generator: number;
  /** The theme a theme with no palette is asked as. */
  readonly defaultTheme: ThemeId;
  /** Whether the catalog has a palette for the theme (else it is asked as `defaultTheme`). */
  hasPalette(theme: ThemeId): boolean;
  /** The theme the catalog is asked in for `theme`: itself when it has a palette, else `defaultTheme`. */
  paletteTheme(theme: ThemeId): ThemeId;
  /** The role in the theme (asked as `paletteTheme(theme)`), through the palette's fallback chain; memoized. */
  resolve(theme: ThemeId, role: RoleName, filter?: VariantFilter): ResolveOutcome;
  /** The theme's pieces of a shape across its roles (asked as `paletteTheme(theme)`; palette/traitPools.ts); memoized. */
  pool(theme: ThemeId, query: TraitQuery): TraitPool;
  /** Every role the theme's palette and the default theme's list (the roles a piece may be looked up in by name). */
  roleNames(theme: ThemeId): readonly RoleName[];
  /**
   * What a wall of `style` in the theme is made of as the palette builds it (palette/wallTop.ts wallTopMaterial: the
   * wall's own role resolved, then its style's surface or its palette's floor), or undefined when nothing names it.
   */
  wallMaterial(theme: ThemeId, style: string): Material | undefined;
}

/** The theme a catalog asks for a theme it has no palette for: `generic` when it has one, else its first palette. */
export function defaultThemeOf(catalog: ResolvePalettes): ThemeId {
  const ids = Object.keys(catalog.palettes);
  return ids.includes(GENERIC_THEME) ? GENERIC_THEME : (ids[0] ?? GENERIC_THEME);
}

/**
 * The role answers of `catalog` for `generator`. One build makes one and hands it on (realize puts it on the realized
 * set for verify; the palette view keeps its own per catalog), so its memo lives as long as the build that asks.
 */
export function createPlanRoles(catalog: ResolvePalettes, generator: number): PlanRoles {
  const defaultTheme = defaultThemeOf(catalog);
  const hasPalette = (theme: ThemeId): boolean => own(catalog.palettes, theme) !== undefined;
  const paletteTheme = (theme: ThemeId): ThemeId => (hasPalette(theme) ? theme : defaultTheme);
  const answers = new Map<string, ResolveOutcome>();
  const pools = new Map<string, TraitPool>();
  const roles: PlanRoles = {
    generator,
    defaultTheme,
    hasPalette,
    paletteTheme,
    resolve(theme, role, filter) {
      const t = paletteTheme(theme);
      const k = `${t}\u0000${role}\u0000${filter?.key ?? ""}`;
      let r = answers.get(k);
      if (!r) {
        r = resolveRole(catalog, t, role, filter, generator);
        answers.set(k, r);
      }
      return r;
    },
    roleNames(theme) {
      const of = (t: ThemeId): string[] => Object.keys(own(catalog.palettes, t)?.roles ?? {});
      return [...new Set([...of(paletteTheme(theme)), ...of(defaultTheme)])].sort();
    },
    wallMaterial(theme, style) {
      return wallTopMaterial(catalog.palettes, style, roles.resolve(theme, wallRole(style)).resolution);
    },
    pool(theme, query) {
      const t = paletteTheme(theme);
      const k = `${t}\u0000${traitQueryKey(query)}`;
      let p = pools.get(k);
      if (!p) {
        p = traitPool(catalog, t, query, generator);
        pools.set(k, p);
      }
      return p;
    },
  };
  return roles;
}

/**
 * How thick the floor of `material` in `theme` is at least: the thinnest piece of its floor role (any of them may be the
 * one realize lays, compile/realize/floors.ts), undefined when the role has none (no floor piece is laid there). What a
 * piece sunk into the floor may sink into (util/sunk.ts).
 */
export function thinnestFloor(roles: PlanRoles, theme: ThemeId, material: string): number | undefined {
  const vs = floorPieces(roles, theme, material);
  return vs.length === 0 ? undefined : minOf(vs.map((v) => v.geom.size.y));
}

/** The pieces the floor of `material` in `theme` is laid with (its floor role's, as realize resolves it). */
function floorPieces(roles: PlanRoles, theme: ThemeId, material: string): readonly ResolvedVariant[] {
  return roles.resolve(theme, floorRole(material)).resolution?.variants ?? [];
}

/**
 * How thick the floor of `material` in `theme` is at least, drawn: the thinnest measured piece of its floor role (any of
 * them may be the one realize lays), undefined when the role has none or any of them is not measured (no constant
 * stands in for a piece's size). A plan's relative is read as the piece it stands beside: they were matched by their
 * drawn boxes, on one collider (palette/relatives.ts).
 */
export function thinnestDrawnFloor(roles: PlanRoles, theme: ThemeId, material: string): number | undefined {
  const vs = floorPieces(roles, theme, material);
  const hs = vs.map((v) => {
    const s = measuredShape(v.relativeOf ?? v.wanted, v.geom);
    return s ? s.visible[4] - s.visible[1] : undefined;
  });
  return hs.length === 0 || hs.some((h) => h === undefined) ? undefined : minOf(hs.map((h) => h ?? 0));
}
