/**
 * Pieces of the user's game that no bundled palette names and builds use all the same: with a scanned catalog that has
 * them, they join the roles below as low-weight variants, with the size and pivot the catalog gives. A theme takes one
 * only into a role it defines itself, and only when the piece shares a name word with that role's own pieces there.
 *
 * The list is closed, for every generator. It is what a keyword search over the whole catalog found on 2026-12-21.
 * That search used to run on every load, so a piece a TaleSpire update added could change maps of released generators.
 * Never add to it, change it or search again here: that moves every map built with a catalog.
 */
import type { CatalogAsset, Palette, PaletteVariant } from "../contracts/compiler";
import { footprintOf } from "../catalog/classify";
import { geomOf } from "../catalog/derive";

const SINGLE_MUSHROOMS = [
  "0424e451-fd2b-428f-8daf-f01d3ccb2d35",
  "603f6c03-950c-4e47-9c11-8c4b99592d7b",
  "713a3242-e487-416c-b0e7-fcbcc9a43bc4",
];

/** Role → asset ids, in the order they join it (picks are seeded by position); pinned by pinnedPieces.test.ts. */
export const JOINING_PIECES: Readonly<Record<string, readonly string[]>> = {
  "feature.bones": [
    "081bf189-f294-493d-9bf0-4d376af05ae5",
    "795fa09e-9dfb-4598-9865-86a1687ae7f1",
    "bd168898-2b21-497e-83f5-592e029d839c",
  ],
  "feature.crystal": [
    "446a4482-bdf0-469e-b92a-ea3eb3b28f0b",
    "e169321e-1d08-43d7-adbb-4a02f24f302e",
    "e2ebe195-de8d-4720-905a-60c5346b9e4b",
  ],
  "feature.giant_mushroom": ["327c5fa8-73ef-4536-ad9d-b9b640c1a64f", "ae23f0b1-52c4-4b32-a931-bbb451780b37"],
  "feature.lantern": [
    "4bde6efc-01b2-49fd-a027-46008080bf40",
    "856a9c55-c9f9-49e6-acee-f2a82af6c67a",
    "e2bca806-1ff0-4cba-99d6-60d80dab7e5e",
  ],
  "feature.mushroom": SINGLE_MUSHROOMS,
  "feature.small_detail": SINGLE_MUSHROOMS,
  "feature.vines": ["a4fe7419-4c74-469d-9c1f-f0fbfbe02817", "f32d3808-8956-4123-b359-11d68f972fc0"],
};

/** Pick weight of a listed piece; a palette's own pieces default to 1. */
const WEIGHT = 0.2;

const nameWords = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 3 && !["prop", "large", "small", "medium"].includes(w));

/** Copies of the palettes with the listed pieces `assets` has appended. */
export function withAutoVariants(
  palettes: Record<string, Palette>,
  assets: readonly CatalogAsset[],
): Record<string, Palette> {
  // a piece any palette names itself is never added again
  const known = new Set<string>();
  for (const p of Object.values(palettes))
    for (const r of Object.values(p.roles))
      for (const v of r.variants) {
        known.add(v.asset.toLowerCase());
        for (const a of v.alternates ?? []) known.add(a.toLowerCase());
      }
  const usable = new Map(assets.filter((a) => !a.deprecated).map((a) => [a.uuid.toLowerCase(), a] as const));
  const out: Record<string, Palette> = {};
  for (const [id, p] of Object.entries(palettes)) {
    const roles = { ...p.roles };
    for (const [role, uuids] of Object.entries(JOINING_PIECES)) {
      const def = roles[role];
      if (!def) continue;
      const words = new Set(def.variants.flatMap((v) => nameWords(v.name ?? "")));
      const extra: PaletteVariant[] = [];
      for (const uuid of uuids) {
        const a = usable.get(uuid);
        if (!a || known.has(uuid) || !nameWords(a.name).some((w) => words.has(w))) continue;
        extra.push({
          asset: a.uuid,
          name: `${a.name} (auto)`,
          geom: geomOf(a),
          footprint: footprintOf(a),
          weight: WEIGHT,
        });
      }
      if (extra.length === 0) continue;
      roles[role] = { ...def, variants: [...def.variants, ...extra] };
    }
    out[id] = { ...p, roles };
  }
  return out;
}
