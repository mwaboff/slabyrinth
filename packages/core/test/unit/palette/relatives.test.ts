/**
 * The pieces a plan remembers of the GM's install (MapPlan.relatives, palette/relatives.ts), on an invented install: a
 * twin of every palette piece that may have one, under made-up ids. They join the palettes of that plan only, everywhere
 * the plan is resolved, built, checked or reviewed, and the map is the same with and without a scanned catalog.
 */
import { describe, expect, it } from "vitest";
import { compileResolved, createCompilePlan, estimate } from "../../../src/compile";
import type { PaletteCatalog } from "../../../src/contracts/compiler";
import { GENERATOR_VERSIONS, type MapPlan } from "../../../src/contracts/plan";
import {
  buildPaletteCatalog,
  bundledPalettes,
  palettesOf,
  resolvePalettesData,
  resolvePalettesFromData,
  takesRelatives,
} from "../../../src/palette";
import { parsePlan, validatePlan } from "../../../src/plan";
import { reviewDesign } from "../../../src/review";
import { qualityOfBuild } from "../../../src/review/qualityMap";
import { planRules, resolvePlan } from "../../../src/resolve";
import { slabCodec } from "../../../src/slab";
import { loadPlan } from "../../fixtures";
import {
  OWN_ASSETS as OWN,
  PALETTE_ENTRIES as ENTRIES,
  TWINS,
  TWIN_ASSETS as NEW,
  isTwin,
  withTwins,
} from "../../fixtures/relatives";

type Relatives = NonNullable<MapPlan["relatives"]>;

const BUNDLED = bundledPalettes().palettes;
/** Rooms, a cave, a forest and a town: floors, walls, rock, ruins and furniture. */
const PLANS = ["cave", "smugglers-grotto-v3", "dressed-forest", "stated-character-v1"] as const;
const plans = PLANS.map((name) => loadPlan(name, { generator: 9 }));

const slabs = (plan: MapPlan, palettes: PaletteCatalog): string[] =>
  compileResolved(resolvePlan(plan, palettes), palettes, slabCodec, { createdAt: "t", plan }).chunks.map(
    (c) => c.slab,
  );
const piecesOf = (slab: readonly string[]): string[] =>
  slab.flatMap((s) => slabCodec.decode(s).assets.map((a) => a.uuid));

describe("the palettes of a plan that remembers pieces", () => {
  const base = bundledPalettes();
  const id = Object.keys(TWINS)[0] ?? "";
  const one = { [id]: TWINS[id] } as Relatives;
  const plan = { generator: 9 as const, relatives: one };

  it("hold each beside its palette piece, behind the role's own, at half the weight", () => {
    const joined = palettesOf(plan, base).palettes;
    let added = 0;
    for (const { theme, role, v } of ENTRIES) {
      if (v.asset !== TWINS[id]?.of || !takesRelatives(role)) continue;
      const own = BUNDLED[theme]?.roles[role]?.variants ?? [];
      const now = joined[theme]?.roles[role]?.variants ?? [];
      expect(now.slice(0, own.length)).toEqual(own);
      const entry = now.find((x) => x.asset === id);
      expect(entry).toMatchObject({ name: TWINS[id].name, weight: (v.weight ?? 1) / 2 });
      expect(entry?.facing).toEqual(v.facing);
      expect(entry?.alternates).toBeUndefined();
      added++;
    }
    expect(added).toBeGreaterThan(0);
  });

  it("are the very same ones without the field, and in every released generator", () => {
    expect(palettesOf({ generator: 9 }, base)).toBe(base);
    for (const generator of GENERATOR_VERSIONS.filter((g) => g < 9))
      expect(palettesOf({ generator, relatives: TWINS }, base)).toBe(base);
  });

  it("are made once per plan content, and never joined twice", () => {
    const joined = palettesOf(plan, base);
    expect(palettesOf({ generator: 9, relatives: structuredClone(one) }, base)).toBe(joined);
    expect(palettesOf(plan, joined)).toBe(joined);
    // another plan's, asked with the first one's palettes: its own only
    const other = Object.keys(TWINS)[1] ?? "";
    const second = palettesOf({ generator: 9, relatives: { [other]: TWINS[other] } as Relatives }, joined);
    const names = Object.values(second.palettes).flatMap((p) =>
      Object.values(p.roles).flatMap((d) => d.variants.map((v) => v.asset)),
    );
    expect(names).toContain(other);
    expect(names).not.toContain(id);
  });

  it("gain none in a role where a wrong piece breaks something: doors, stairs, lights, roofs, joints, markers", () => {
    // a twin of every piece of every role, asked for whether or not its role takes any
    const all: Relatives = {};
    for (const [i, { v }] of ENTRIES.entries())
      all[`22222222-0000-4000-8000-${String(i).padStart(12, "0")}`] = {
        of: v.asset,
        name: "Twin",
        size: v.geom.size,
        originAt: v.geom.originAt,
        boundsCenter: v.geom.boundsCenter,
      };
    const joined = palettesOf({ generator: 9, relatives: all }, base).palettes;
    const grew = new Set<string>();
    for (const [theme, p] of Object.entries(joined))
      for (const [role, d] of Object.entries(p.roles))
        if (d.variants.length > (BUNDLED[theme]?.roles[role]?.variants.length ?? 0)) grew.add(role);
    expect(grew.size).toBeGreaterThan(20);
    for (const role of grew)
      expect(role).not.toMatch(
        /^(opening|window|stairs|step|link|ramp|gate|light|wall_light|roof|chimney|joint|marker|marking|ship|stall)\b/,
      );
    for (const role of ["feature.torch_sconce", "feature.lantern", "feature.table"])
      expect(grew).not.toContain(role);
  });
});

describe("a plan that remembers pieces builds with them", () => {
  it("the same map with and without a scanned catalog, on this PC or another", () => {
    const none = buildPaletteCatalog([], null);
    const scanned = buildPaletteCatalog([], [...OWN, ...NEW]);
    for (const plan of plans) {
      const built = slabs(withTwins(plan), none);
      expect(piecesOf(built).some(isTwin), plan.title).toBe(true);
      expect(slabs(withTwins(plan), scanned)).toEqual(built);
      // and without the field the new pieces of the catalog are nobody's
      expect(slabs(plan, scanned)).toEqual(slabs(plan, buildPaletteCatalog([], OWN)));
    }
  });

  it("without the pieces this PC's game lacks, as with any palette piece", () => {
    const lacking = buildPaletteCatalog([], OWN);
    for (const plan of plans) {
      const built = slabs(withTwins(plan), lacking);
      expect(piecesOf(built).some(isTwin)).toBe(false);
      expect(built.length).toBeGreaterThan(0);
    }
  });

  it("is a valid plan of generator 9 and of no earlier one", () => {
    const rules = planRules(bundledPalettes());
    const errors = (p: MapPlan): string[] =>
      validatePlan(p, rules)
        .issues.filter((i) => i.severity === "error")
        .map((i) => `${i.code} ${i.path ?? ""}`);
    expect(errors(withTwins(loadPlan("cave", { generator: 9 })))).toEqual([]);
    for (const generator of GENERATOR_VERSIONS.filter((g) => g < 9)) {
      const plan = loadPlan("cave", { generator });
      expect(errors(plan)).toEqual([]);
      expect(errors(withTwins(plan)).join(), `generator ${String(generator)}`).toMatch(/relatives/);
    }
  });

  // a map file from anywhere may say anything of a piece, and the build fills runs and heights by its size: a plan with
  // one of these ran out of memory or threw
  const crafted: Array<[side: "size" | "boundsCenter", values: readonly number[]]> = [
    ["size", [1e300, 1e9, 1e6, 17, 0.001, 1e-6, 0, -1]],
    ["boundsCenter", [1e300, 1e6, 17, -17, -1e6]],
  ];
  const withPiece = (side: "size" | "boundsCenter", axis: "x" | "y" | "z", value: number): MapPlan => {
    const [id = "", twin] = Object.entries(TWINS)[0] ?? [];
    if (!twin) throw new Error("no twin");
    return {
      ...loadPlan("cave", { generator: 9 }),
      relatives: { [id]: { ...twin, [side]: { ...twin[side], [axis]: value } } },
    };
  };
  it.each(crafted)("is refused when a piece's %s is none a piece has", (side, values) => {
    for (const axis of ["x", "y", "z"] as const) {
      for (const value of values) {
        const plan = withPiece(side, axis, value);
        expect(parsePlan(plan).ok, `${axis} ${String(value)}`).toBe(false);
        expect(validatePlan(plan, planRules(bundledPalettes())).ok).toBe(false);
      }
      // the game's own reach 8 tiles, and centres 4
      for (const value of side === "size" ? [0.03, 8, 16] : [-16, -4, 0, 4, 16])
        expect(parsePlan(withPiece(side, axis, value)).ok, `${axis} ${String(value)}`).toBe(true);
    }
  });
});

describe("every way to a plan's map takes the pieces it remembers", () => {
  /** Palettes that count how often their pieces are looked at. */
  function counted(cat: PaletteCatalog): { palettes: PaletteCatalog; looks: () => number } {
    let n = 0;
    const { palettes, ...rest } = cat;
    const out = Object.defineProperty({ ...rest }, "palettes", {
      enumerable: true,
      get: () => {
        n++;
        return palettes;
      },
    }) as PaletteCatalog;
    return { palettes: out, looks: () => n };
  }

  const ways: Array<[string, (plan: MapPlan, palettes: PaletteCatalog) => unknown]> = [
    ["the resolve (the preview, the model's views)", (p, c) => resolvePlan(p, c)],
    ["the checks", (p, c) => validatePlan(p, planRules(c))],
    ["the build", (p, c) => compileResolved(resolvePlan(p, c), c, slabCodec, { plan: p })],
    ["the build from the plan", (p, c) => createCompilePlan({ resolvePlan })(p, c, slabCodec)],
    ["the estimate", (p, c) => estimate(resolvePlan(p, c), c, { plan: p })],
    ["the review", (p, c) => reviewDesign(p, resolvePlan(p, c), c)],
    ["the quality meter", (p, c) => qualityOfBuild(p, resolvePlan(p, c), c)],
  ];

  it.each(ways)("%s", (_, run) => {
    for (const plan of plans.map(withTwins)) {
      const { palettes, looks } = counted(buildPaletteCatalog([], null));
      // the plan's palettes are made here; from now on nothing has a reason to look at the ones without its pieces
      palettesOf(plan, palettes);
      const made = looks();
      run(plan, palettes);
      expect(looks(), plan.title).toBe(made);
    }
  });

  it("and the 2D preview, from the palettes main sends it, whether or not this PC has the pieces", () => {
    for (const catalog of [null, [...OWN, ...NEW], OWN, [...OWN, ...NEW.filter((_, i) => i % 2 === 0)]]) {
      const main = buildPaletteCatalog([], catalog);
      const sent = structuredClone(
        resolvePalettesData(
          main,
          catalog?.map((a) => a.uuid),
        ),
      );
      for (const plan of plans.map(withTwins))
        expect(resolvePlan(plan, resolvePalettesFromData(sent)).hash).toBe(resolvePlan(plan, main).hash);
    }
  });
});
