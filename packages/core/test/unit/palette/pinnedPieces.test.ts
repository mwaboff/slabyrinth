/**
 * The game pieces no bundled palette names that builds use all the same (palette/auto.ts) are a closed list: a piece a
 * TaleSpire update adds joins no palette and moves no map of any generator. The goldens build without a catalog, so
 * this test is the one that sees what a catalog's extra pieces do to a build. The catalog here is made up: the
 * palettes' own pieces, the listed ones under invented names and sizes, and an "update" that adds a twin of every piece
 * of the roles the keyword rules know.
 */
import { describe, expect, it } from "vitest";
import { ROLE_RULES, classifyAsset } from "../../../src/catalog";
import { compileResolved } from "../../../src/compile";
import type {
  AssetCatalog,
  CatalogAsset,
  PaletteCatalog,
  PaletteVariant,
} from "../../../src/contracts/compiler";
import { buildPaletteCatalog, loadPalettes, palettePieces } from "../../../src/palette";
import { JOINING_PIECES } from "../../../src/palette/auto";
import { resolvePlan } from "../../../src/resolve/index";
import { slabCodec } from "../../../src/slab";
import { loadPlan } from "../../fixtures";

function piece(uuid: string, name: string, geom: PaletteVariant["geom"]): CatalogAsset {
  const { size, boundsCenter, originAt } = geom;
  return {
    uuid,
    name,
    kind: originAt === "minCorner" ? "tile" : "prop",
    pack: "Test",
    packId: "p",
    folder: "",
    groupTag: "",
    tags: [],
    deprecated: false,
    interactable: false,
    size,
    footprintCells: { x: Math.ceil(size.x), z: Math.ceil(size.z) },
    boundsCenter,
    boundsMin: {
      x: boundsCenter.x - size.x / 2,
      y: boundsCenter.y - size.y / 2,
      z: boundsCenter.z - size.z / 2,
    },
    originAt,
  };
}
const prop = (uuid: string, name: string, x: number, y: number, z: number): CatalogAsset =>
  piece(uuid, name, { size: { x, y, z }, originAt: "center", boundsCenter: { x: 0, y: y / 2, z: 0 } });

const LISTED = [
  prop("081bf189-f294-493d-9bf0-4d376af05ae5", "Skeleton A", 0.8, 0.5, 0.8),
  prop("795fa09e-9dfb-4598-9865-86a1687ae7f1", "Skeleton B", 0.8, 0.8, 0.8),
  prop("bd168898-2b21-497e-83f5-592e029d839c", "Skeleton C", 0.9, 0.4, 0.9),
  prop("446a4482-bdf0-469e-b92a-ea3eb3b28f0b", "Crystal A", 0.6, 0.8, 0.6),
  prop("e169321e-1d08-43d7-adbb-4a02f24f302e", "Crystal B", 0.4, 0.3, 0.4),
  prop("e2ebe195-de8d-4720-905a-60c5346b9e4b", "Crystal C", 0.7, 1.2, 0.7),
  prop("327c5fa8-73ef-4536-ad9d-b9b640c1a64f", "Shroomstalk A", 0.6, 1.4, 0.6),
  prop("ae23f0b1-52c4-4b32-a931-bbb451780b37", "Shroomstalk B", 0.7, 2.1, 0.7),
  prop("4bde6efc-01b2-49fd-a027-46008080bf40", "Lantern A", 0.5, 1.1, 0.5),
  prop("856a9c55-c9f9-49e6-acee-f2a82af6c67a", "Street lantern B", 0.4, 2.2, 0.4),
  prop("e2bca806-1ff0-4cba-99d6-60d80dab7e5e", "Lantern C", 0.5, 1, 0.5),
  prop("0424e451-fd2b-428f-8daf-f01d3ccb2d35", "Mushroom single A", 0.3, 0.4, 0.3),
  prop("603f6c03-950c-4e47-9c11-8c4b99592d7b", "Mushroom single B", 0.4, 0.5, 0.4),
  prop("713a3242-e487-416c-b0e7-fcbcc9a43bc4", "Mushroom single C", 0.2, 0.3, 0.2),
  prop("a4fe7419-4c74-469d-9c1f-f0fbfbe02817", "Vine strand A", 0.5, 1.2, 0.3),
  prop("f32d3808-8956-4123-b359-11d68f972fc0", "Vine strand B", 0.8, 0.2, 0.6),
];

/**
 * What each theme's role gains, by the first 8 characters of the piece ids, in the order they are added. A palette
 * change that moves a row moves released maps (a piece a palette names itself is no longer added, to any theme).
 */
const ROWS = {
  "generic feature.bones": "081bf189 795fa09e bd168898",
  "generic feature.crystal": "446a4482 e169321e e2ebe195",
  "generic feature.giant_mushroom": "327c5fa8 ae23f0b1",
  "generic feature.lantern": "4bde6efc 856a9c55 e2bca806",
  "generic feature.mushroom": "0424e451 603f6c03 713a3242",
  "generic feature.vines": "a4fe7419 f32d3808",
  "stone_dungeon feature.bones": "081bf189 795fa09e bd168898",
  "stone_dungeon feature.small_detail": "0424e451 603f6c03 713a3242",
  "cave feature.bones": "081bf189 795fa09e bd168898",
  "cave feature.crystal": "446a4482 e169321e e2ebe195",
  "cave feature.giant_mushroom": "327c5fa8 ae23f0b1",
  "cave feature.mushroom": "0424e451 603f6c03 713a3242",
  "cave feature.small_detail": "0424e451 603f6c03 713a3242",
  "cave feature.vines": "a4fe7419 f32d3808",
  "outdoor feature.small_detail": "0424e451 603f6c03 713a3242",
  "forest feature.small_detail": "0424e451 603f6c03 713a3242",
  "city feature.lantern": "856a9c55",
};

const plain = loadPalettes();
const own = palettePieces(plain.palettes).map((p) => piece(p.asset, p.name, p.geom));
/** The update: a new piece like each one those roles already have, with ids that sort before every other. */
const update = Object.values(plain.palettes)
  .flatMap((p) => ROLE_RULES.flatMap((r) => p.roles[r.role]?.variants ?? []))
  .map((v, i) => piece(`00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, v.name ?? "", v.geom));

const bare = buildPaletteCatalog([], own);
const today = buildPaletteCatalog([], { assets: [...own, ...LISTED] } as unknown as AssetCatalog);
const updated = buildPaletteCatalog([], [...own, ...LISTED, ...update]);

/** The variants `cat` has beyond the bundled palettes, by theme and role. */
function added(cat: PaletteCatalog): Record<string, PaletteVariant[]> {
  const out: Record<string, PaletteVariant[]> = {};
  for (const [theme, p] of Object.entries(cat.palettes))
    for (const [role, def] of Object.entries(p.roles)) {
      const bundled = plain.palettes[theme]?.roles[role]?.variants ?? [];
      expect(def.variants.slice(0, bundled.length)).toEqual(bundled);
      if (def.variants.length > bundled.length) out[`${theme} ${role}`] = def.variants.slice(bundled.length);
    }
  return out;
}

describe("the listed game pieces", () => {
  it("are these 16, each in its role: one more, one fewer or one moved fails here", () => {
    // (the rows below are read through the made-up catalog, which would not show a listed piece it does not hold)
    const ids = (first: number, last: number): string[] => LISTED.slice(first, last).map((a) => a.uuid);
    expect(JOINING_PIECES).toEqual({
      "feature.bones": ids(0, 3),
      "feature.crystal": ids(3, 6),
      "feature.giant_mushroom": ids(6, 8),
      "feature.lantern": ids(8, 11),
      "feature.mushroom": ids(11, 14),
      "feature.small_detail": ids(11, 14),
      "feature.vines": ids(14, 16),
    });
    expect(LISTED).toHaveLength(16);
  });

  it("join the roles they are listed for, behind the palette's own pieces, at a low weight", () => {
    const rows = added(today);
    expect(
      Object.fromEntries(
        Object.entries(rows).map(([k, vs]) => [k, vs.map((v) => v.asset.slice(0, 8)).join(" ")]),
      ),
    ).toEqual(ROWS);
    expect(rows["city feature.lantern"]).toEqual([
      {
        asset: "856a9c55-c9f9-49e6-acee-f2a82af6c67a",
        name: "Street lantern B (auto)",
        geom: {
          size: { x: 0.4, y: 2.2, z: 0.4 },
          originAt: "center",
          boundsCenter: { x: 0, y: 1.1, z: 0 },
          lengthAxis: "square",
        },
        footprint: [1, 1],
        weight: 0.2,
      },
    ]);
  });

  it("are left out one by one when the install lacks them or the game retired them", () => {
    const [lacking, retired] = LISTED.map((a) => a.uuid);
    const install = LISTED.filter((a) => a.uuid !== lacking).map((a) => ({
      ...a,
      deprecated: a.uuid === retired,
    }));
    const cat = buildPaletteCatalog([], [...own, ...install]);
    expect(added(cat)["cave feature.bones"]?.map((v) => v.asset)).toEqual([LISTED[2]?.uuid]);
    expect(cat.availability.status(lacking ?? "")).toBe("missing");
    expect(added(bare)).toEqual({});
    expect(added(buildPaletteCatalog([], null))).toEqual({});
  });
});

describe("a piece a TaleSpire update adds", () => {
  it("joins no palette", () => {
    // the pieces are ones the keyword rules know, for most roles: nothing but the closed list keeps them out
    expect(new Set(update.flatMap((a) => classifyAsset(a).map((c) => c.role))).size).toBeGreaterThan(20);
    expect(added(updated)).toEqual(added(today));
    expect(JSON.stringify(updated.palettes) === JSON.stringify(today.palettes)).toBe(true);
  });

  const build = (plan: ReturnType<typeof loadPlan>, cat: PaletteCatalog): string => {
    const resolved = resolvePlan(plan, cat);
    const bundle = compileResolved(resolved, cat, slabCodec, { createdAt: "t", plan });
    return JSON.stringify([resolved, bundle]);
  };

  it.each([4, 6, 8, 9] as const)("moves no map of generator %i", (generator) => {
    for (const name of ["cave", "smugglers-grotto-v3", "dressed-forest", "stated-character-v1"] as const) {
      const plan = loadPlan(name, { generator });
      const before = build(plan, today);
      expect(build(plan, updated) === before, name).toBe(true);
      // the plan uses listed pieces, so a change of what those roles hold would show
      expect(build(plan, bare) === before, name).toBe(false);
    }
  });
});
