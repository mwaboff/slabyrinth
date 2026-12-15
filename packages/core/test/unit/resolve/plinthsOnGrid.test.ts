/**
 * Generator 8 (`tilesOnGrid`), plinths (resolve/recipes/walls.ts): a plinth is laid exactly where generator 7 lays one,
 * no more, in the same material. Its piece stands a fraction of a tile proud of its wall, which a tile on the game's
 * grid cannot, so a tile is replaced by a prop of the same material where one exists; with none (the bundled palettes
 * have no stone course prop), the tile course stands out by the piece's measured depth on its module, where the
 * keep-clear rule allows it.
 */
import { describe, expect, it } from "vitest";
import type { StoredPlan } from "../../fixtures";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan, withoutStatedStoreys } from "../../fixtures";

const pal = bundledPalettes();
/** Every palette asset's name and whether it is a tile (a min-corner piece). */
const info = new Map(
  Object.values(pal.palettes).flatMap((p) =>
    Object.values(p.roles).flatMap((r) =>
      r.variants.map(
        (v) => [v.asset, { tile: v.geom.originAt === "minCorner", name: v.name ?? v.asset }] as const,
      ),
    ),
  ),
);
const material = (asset: string): string => {
  const name = info.get(asset)?.name ?? asset;
  if (/wood|timber|plank|log|beam|harbou?r|rafter/i.test(name)) return "wood";
  if (/stone|brick|marble|concrete|rock|castle|dungeon/i.test(name)) return "stone";
  return "other";
};

/** The plinths of `name` at `generator` (the same buildings at both: `withoutStatedStoreys`): per instance, its assets. */
function plinths(name: StoredPlan, generator: 7 | 8): Map<string, string[]> {
  const resolved = resolvePlan(withoutStatedStoreys(loadPlan(name, { generator })), pal);
  return new Map(
    resolved.levels.flatMap((L) =>
      (L.arrangements ?? [])
        .filter((inst) => inst.recipe === "plinths")
        .map((inst) => [inst.id, inst.pieces.map((p) => p.asset)] as const),
    ),
  );
}

// the plans with plinths at generator 7, and rooms of stone and interiors that have none
const PLANS: StoredPlan[] = [
  "ground-and-walls-v1",
  "market-street-v3",
  "two-quarters-v1",
  "gable-ends-street-v1",
  "single-room",
  "gull-wharf-natural-v1",
  "interiors-lineup-v1",
  "inn-interior-v1",
  "two-rooms-door",
  "keep-dungeon-v8",
];

describe("plinths at generator 8: where generator 7 lays them, in its material", () => {
  it.each(PLANS)("%s: no plinth generator 7 has not, none of another material", (name) => {
    const at7 = plinths(name, 7);
    const at8 = plinths(name, 8);
    for (const [id, assets] of at8) {
      expect(at7.has(id), `${id}: a plinth generator 7 has not`).toBe(true);
      const was = new Set((at7.get(id) ?? []).map(material));
      for (const a of assets) expect(was.has(material(a)), `${id}: ${info.get(a)?.name ?? a}`).toBe(true);
    }
  });

  it("the stone yard wall keeps its stone course, standing out on its module", () => {
    const at7 = [...plinths("ground-and-walls-v1", 7).values()].flat();
    const at8 = [...plinths("ground-and-walls-v1", 8).values()].flat();
    expect(at8.every((a) => material(a) === "stone")).toBe(true);
    expect(at8.length).toBeGreaterThanOrEqual(0.9 * at7.length);
  });

  it("the interiors gain nothing", () => {
    for (const name of ["interiors-lineup-v1", "inn-interior-v1", "two-rooms-door"] as StoredPlan[])
      expect(plinths(name, 8).size, name).toBe(0);
  });
});
