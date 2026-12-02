/**
 * Why a maker built nothing for a part, in the plan's words (the `object_part_unbuilt` issue: resolve/objects.ts).
 * Validation refuses what no body of the form can build (plan/composedObjects.ts); what remains depends on the
 * palettes (a theme without the ship kit's pieces), on the kit's hull (a body the kit does not build), on room along
 * the waist, or on the piece budget's level of detail.
 */
import type { ComposedPart, MakerContext } from "./context";

const KIT_HULL =
  "it needs the ship kit's hull: a flat or deep body with a square back, no stated beam, no raised front, a length of 10, 12, 14 … in a theme with the ship kit";

export function unbuiltWhy(p: ComposedPart, ctx: MakerContext): string {
  const hull = ctx.frame.hull !== null;
  switch (p.make) {
    case "shell":
      return "the theme has no piece for a hull (no plank and no ship kit)";
    case "mast":
      return "the theme has no pole piece or ship-kit mast";
    case "spar":
      return "the theme has no timber piece or ship-kit bowsprit";
    case "band":
      return hull
        ? "the ship kit's hull carries its own wale: a band is built only on a planked shell"
        : ctx.lod < 2
          ? "left out at the coarser level of detail the piece budget chose"
          : "the theme has no plank piece";
    case "bay_row":
      if (p.opts?.bay === "guns" && !hull) return `guns are the ship kit's cannon: ${KIT_HULL}`;
      if (!ctx.surfaces.some((s) => s.id === "deck")) return "the body has no main deck to stand them on";
      return "no free station along the waist (the masts, the hatch, the ways across and the other rows take them), or the theme has no piece for it";
    case "fitting":
      switch (p.opts?.fitting) {
        case "capstan":
          // (no room for it is the maker's own note, objects/makers/fitting.ts)
          return hull ? "the theme has no ship-kit capstan" : `a capstan is the ship kit's: ${KIT_HULL}`;
        case "helm":
        case "anchor":
          return `the theme has no ship-kit ${p.opts.fitting}`;
        case "boat":
          return "no clear stretch of the waist is long enough for it (between two masts, or aft of the tallest mast, without a way across)";
        case "coils":
          return "the mast it is on was not built, or the theme has no fitting piece";
        default:
          return "the theme has no piece for it";
      }
    case "row":
    case "house":
      // (each says its own why: objects/makers/onDeck.ts)
      return "the theme has no piece for it";
    case "pole":
      return "the theme has no pole piece";
    case "line":
      // (the maker says its own why: objects/makers/line.ts)
      return "the theme has no rope piece";
  }
}
