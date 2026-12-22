/**
 * An invented install's new pieces for the tests of MapPlan.relatives: a twin of every bundled palette piece that may
 * have one, under a made-up id and name, with its palette piece's own collider.
 */
import type { CatalogAsset, PaletteVariant } from "../../src/contracts/compiler";
import type { MapPlan } from "../../src/contracts/plan";
import { bundledPalettes, palettePieces, takesRelatives } from "../../src/palette";
import { RelativePieceSchema } from "../../src/plan";

type Relatives = NonNullable<MapPlan["relatives"]>;

/** Every entry of the bundled palettes, by theme and role. */
export const PALETTE_ENTRIES = Object.entries(bundledPalettes().palettes).flatMap(([theme, p]) =>
  Object.entries(p.roles).flatMap(([role, d]) => d.variants.map((v) => ({ theme, role, v }))),
);

/** What a plan made with that install remembers: the twins, by id. */
export const TWINS: Relatives = {};
{
  const done = new Set<string>();
  for (const { role, v } of PALETTE_ENTRIES) {
    if (!takesRelatives(role) || (v.parts ?? []).length > 0 || done.has(v.asset)) continue;
    const { size, originAt, boundsCenter } = v.geom;
    const twin = { of: v.asset, name: `Twin ${String(done.size + 1)}`, size, originAt, boundsCenter };
    // (a decal has next to no height: a plan cannot remember one)
    if (!RelativePieceSchema.safeParse(twin).success) continue;
    TWINS[`11111111-0000-4000-8000-${String(done.size).padStart(12, "0")}`] = twin;
    done.add(v.asset);
  }
}
export const isTwin = (id: string): boolean => Object.hasOwn(TWINS, id.toLowerCase());

export const withTwins = (plan: MapPlan): MapPlan => ({ ...plan, relatives: TWINS });

function asset(uuid: string, name: string, geom: Omit<PaletteVariant["geom"], "lengthAxis">): CatalogAsset {
  const { size, boundsCenter: c, originAt } = geom;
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
    boundsCenter: c,
    boundsMin: { x: c.x - size.x / 2, y: c.y - size.y / 2, z: c.z - size.z / 2 },
    originAt,
  };
}
/** The palettes' own pieces as a scanned catalog lists them, and the twins an update added to it. */
export const OWN_ASSETS = palettePieces(bundledPalettes().palettes).map((p) =>
  asset(p.asset, p.name, p.geom),
);
export const TWIN_ASSETS = Object.entries(TWINS).map(([id, t]) => asset(id, t.name, t));
