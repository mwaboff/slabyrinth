/**
 * Generator 8 (`saysIgnoredWords`): a word a plan writes on its own feature that the build ignores is said as a
 * no_effect warning (resolve/level/features.ts), by the one test realize builds by (palette/featureVariant.ts). The
 * warning and the build must never disagree: a warning on a variant that IS built is a false message, and a variant
 * realize drops without a warning is the silence this switch ends.
 */
import { describe, expect, it } from "vitest";
import { realize } from "../../../src/compile";
import type { AssetAvailability, PaletteCatalog } from "../../../src/contracts/compiler";
import {
  FEATURE_TYPES,
  STALL_KINDS,
  type Feature,
  type FeatureType,
  type GeneratorVersion,
  type MapPlan,
  type PlanIssue,
} from "../../../src/contracts/plan";
import { GOODS_FAMILIES, ROOM_FAMILIES } from "../../../src/gen/surfaces";
import { loadPalettes } from "../../../src/palette";
import { featureRoleList } from "../../../src/palette/featureVariant";
import { generatorProfile } from "../../../src/plan/generator";
import { resolvePlan } from "../../../src/resolve/index";
import { oneLevelPlan } from "../../fixtures/planBuilder";

const cat = loadPalettes();
const THEMES = Object.keys(cat.palettes);
const RULES = generatorProfile({ generator: 8 });

/** Every variant name any bundled palette lists for the roles a type is built from, a few the code names, one unknown. */
function variantsOf(type: FeatureType): string[] {
  const names = new Set<string>();
  for (const p of Object.values(cat.palettes))
    for (const role of featureRoleList(RULES, type))
      for (const v of p.roles[role]?.variants ?? []) if (v.variant !== undefined) names.add(v.variant);
  if (type === "stall") for (const k of STALL_KINDS) names.add(k);
  if (featureRoleList(RULES, type).length > 1)
    for (const f of [...GOODS_FAMILIES, ...ROOM_FAMILIES]) names.add(f);
  names.add("no-such-look");
  return [...names].sort();
}

/** A board of one theme with one feature of every type for every variant name, each on its own cell. */
function everyVariantPlan(theme: string, generator: GeneratorVersion): MapPlan {
  const features: Feature[] = [];
  const side = 64;
  let n = 0;
  for (const type of FEATURE_TYPES) {
    if (type === "custom") continue;
    for (const variant of variantsOf(type)) {
      const at: [number, number] = [2 + (n % 20) * 3, 2 + Math.floor(n / 20) * 3];
      features.push({ id: `f${String(n)}`, type, at, variant });
      n++;
    }
  }
  return oneLevelPlan({
    generator,
    w: side,
    h: Math.max(side, 6 + Math.ceil(n / 20) * 3),
    theme,
    level: { features },
  });
}

/** The plan features a resolve warned have an ignored variant, and the ones realize built without their variant. */
function saidAndBuilt(plan: MapPlan, palettes: PaletteCatalog): { said: string[]; dropped: string[] } {
  const resolved = resolvePlan(plan, palettes);
  const said = resolved.issues
    .filter((i) => i.code === "no_effect" && / sets variant /.test(i.message))
    .map((i) => i.elementId ?? "");
  const ids = new Set(plan.levels.flatMap((l) => l.features.map((f) => f.id)));
  const dropped = realize(resolved, palettes, {})
    .diagnostics.filter((d) => d.code === "variant_unknown" && ids.has(d.elementId ?? ""))
    .map((d) => d.elementId ?? "");
  return { said: [...said].sort(), dropped: [...dropped].sort() };
}

const featureIssues = (issues: readonly PlanIssue[]): PlanIssue[] =>
  issues.filter((i) => i.code === "no_effect" && i.message.startsWith("feature "));

function onePlan(theme: string, f: Feature, generator: GeneratorVersion = 8): MapPlan {
  return oneLevelPlan({ generator, w: 12, h: 12, theme, level: { features: [f] } });
}

describe("generator 8 says a feature word the build ignores (saysIgnoredWords)", () => {
  it("warns exactly the variants realize does not build, for every bundled type, variant and theme", () => {
    let warned = 0;
    let taken = 0;
    for (const theme of THEMES) {
      const plan = everyVariantPlan(theme, 8);
      const { said, dropped } = saidAndBuilt(plan, cat);
      expect(said, theme).toEqual(dropped);
      warned += said.length;
      taken += (plan.levels[0]?.features.length ?? 0) - said.length;
    }
    // both sides of the test are exercised
    expect(warned).toBeGreaterThan(0);
    expect(taken).toBeGreaterThan(0);
  });

  it("agrees with the build when an installed catalog lacks some assets (each theme's palette, generic's fallbacks)", () => {
    // every second asset of the catalog missing (uuid order), so variants drop out and roles fall back
    const all = [
      ...new Set(
        Object.values(cat.palettes).flatMap((p) =>
          Object.values(p.roles).flatMap((r) =>
            Array.isArray(r.variants) ? r.variants.map((v) => v.asset.toLowerCase()) : [],
          ),
        ),
      ),
    ].sort();
    const missing = new Set(all.filter((_, i) => i % 2 === 1));
    const availability: AssetAvailability = {
      status: (u) => (missing.has(u.toLowerCase()) ? "missing" : "present"),
      name: () => null,
      search: () => [],
    };
    const partial: PaletteCatalog = { palettes: cat.palettes, availability };
    for (const theme of THEMES) {
      const { said, dropped } = saidAndBuilt(everyVariantPlan(theme, 8), partial);
      expect(said, theme).toEqual(dropped);
    }
  });

  it("never warns a spawn point's boss or minion, a stall kind or a small-thing family in any theme where it is built", () => {
    for (const theme of THEMES) {
      for (const variant of ["boss", "minion"]) {
        const r = resolvePlan(onePlan(theme, { id: "s", type: "spawn_point", at: [5, 5], variant }), cat);
        expect(featureIssues(r.issues), `${theme} ${variant}`).toEqual([]);
      }
      for (const variant of STALL_KINDS) {
        const plan = onePlan(theme, { id: "st", type: "stall", at: [4, 4], variant });
        const { said, dropped } = saidAndBuilt(plan, cat);
        expect(said, `${theme} ${variant}`).toEqual(dropped);
      }
      for (const type of ["goods", "clutter"] as const)
        for (const variant of [...GOODS_FAMILIES, ...ROOM_FAMILIES]) {
          const plan = onePlan(theme, { id: "g", type, at: [4, 4], variant });
          const { said, dropped } = saidAndBuilt(plan, cat);
          expect(said, `${theme} ${type} ${variant}`).toEqual(dropped);
        }
    }
    // the generic palette's spawn variants are reached from every theme
    expect(
      featureIssues(
        resolvePlan(onePlan("cave", { id: "s", type: "spawn_point", at: [5, 5], variant: "boss" }), cat)
          .issues,
      ),
    ).toEqual([]);
  });

  it("says a variant on a named type, with the type's variants or that it has none, in the theme of its cell", () => {
    const r = resolvePlan(
      onePlan("stone_dungeon", { id: "saint", type: "statue", at: [5, 5], variant: "gilded" }),
      cat,
    );
    const [w] = featureIssues(r.issues);
    expect(w).toMatchObject({
      severity: "warning",
      code: "no_effect",
      elementId: "saint",
      path: "/levels/0/features/0",
      message:
        'feature "saint" (statue) sets variant "gilded", which does nothing for it in theme stone_dungeon (it has none): its plain piece is built',
      hint: "If the plain piece is the thing in a plainer look, remove the variant and tell the GM which look it lacks; if it is not the thing the GM asked for, build that thing from pieces if your tools can (write_assembly), else tell the GM the game has no piece for it.",
    });
    const spawn = featureIssues(
      resolvePlan(onePlan("cave", { id: "s", type: "spawn_point", at: [5, 5], variant: "dragon" }), cat)
        .issues,
    );
    expect(spawn.map((i) => i.message)).toEqual([
      'feature "s" (spawn_point) sets variant "dragon", which does nothing for it in theme cave (its variants: boss, minion): its plain piece is built',
    ]);
  });

  it("asks the theme of the feature's cell, not the level's", () => {
    // bones "long" is a cave piece; the generic palette's bones have only "skeleton"
    const zoned = (levelTheme: string, zoneTheme: string): MapPlan =>
      oneLevelPlan({
        generator: 8,
        w: 12,
        h: 12,
        theme: levelTheme,
        level: {
          theme: levelTheme,
          areas: [
            {
              id: "z",
              kind: "room",
              walls: "none",
              shape: { type: "rect", x: 2, y: 2, w: 6, h: 6 },
              theme: zoneTheme,
            },
          ],
          features: [{ id: "b", type: "bones", at: [4, 4], variant: "long" }],
        },
      });
    const inCave = resolvePlan(zoned("generic", "cave"), cat);
    expect(featureIssues(inCave.issues)).toEqual([]);
    expect(saidAndBuilt(zoned("generic", "cave"), cat)).toEqual({ said: [], dropped: [] });
    const inGeneric = featureIssues(resolvePlan(zoned("cave", "generic"), cat).issues);
    expect(inGeneric.map((i) => i.message)).toEqual([
      'feature "b" (bones) sets variant "long", which does nothing for it in theme generic (its variants: skeleton): its plain piece is built',
    ]);
    expect(saidAndBuilt(zoned("cave", "generic"), cat)).toEqual({ said: ["b"], dropped: ["b"] });
  });

  it("names at most six variants, from every role the type is built from", () => {
    // clutter: the small-thing families of both its roles (feature.clutter, then feature.goods)
    const [w] = featureIssues(
      resolvePlan(onePlan("generic", { id: "x", type: "clutter", at: [5, 5], variant: "no-such-look" }), cat)
        .issues,
    );
    const list = /its variants: ([^)]*)\)/.exec(w?.message ?? "")?.[1] ?? "";
    expect(list.split(", ")).toHaveLength(6);
  });

  it("says a hint on a named type and a variant on a custom feature", () => {
    const hinted = featureIssues(
      resolvePlan(onePlan("generic", { id: "c", type: "statue", at: [5, 5], hint: "cannon" }), cat).issues,
    );
    expect(hinted).toEqual([
      expect.objectContaining({
        message:
          'feature "c" (statue) sets hint "cannon", which does nothing for it: a hint is read only on type custom, and statue\'s own piece is built',
        hint: "Remove the hint if statue's own piece is the thing; else make the feature type custom with that hint, or build the thing from pieces if your tools can (write_assembly).",
      }),
    ]);
    const custom = featureIssues(
      resolvePlan(
        onePlan("generic", { id: "k", type: "custom", at: [5, 5], hint: "cannon", variant: "bronze" }),
        cat,
      ).issues,
    );
    expect(custom).toEqual([
      expect.objectContaining({
        message:
          'feature "k" (custom) sets variant "bronze", which does nothing for it: a custom feature is found by its hint and size',
        hint: "Remove the variant; change the hint or size to find another asset.",
      }),
    ]);
  });

  it("says nothing below generator 8", () => {
    for (const theme of THEMES) {
      const plan = everyVariantPlan(theme, 7);
      plan.levels[0]?.features.push(
        { id: "h", type: "statue", at: [1, 1], hint: "cannon" },
        { id: "k", type: "custom", at: [1, 4], hint: "cannon", variant: "bronze" },
      );
      expect(featureIssues(resolvePlan(plan, cat).issues), theme).toEqual([]);
    }
  });
});
