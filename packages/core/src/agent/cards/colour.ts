/** The technique cards of the family "Colour" (generator 8, card set 1; agent/cards/card.ts says the format). */
import type { TechniqueCard } from "./card";

export const COLOUR_CARDS: readonly TechniqueCard[] = [
  {
    id: "colour.material-by-level",
    title: "Change material between levels, at a band",
    when: "A tall or layered thing has two or more levels or masses (base, body, cap). Not a small single mass.",
    how: "One option is to take the base from the heavier material available, the body from a lighter one, the cap or roof from a third, changing at a band or ledge, not mid-face. The tone relation is not fixed: a pale heavy base under a darker body, and a dark low mass under a pale band, both read as built. Neighbours differ in material as well as height.",
    numbers:
      "material changes by level in 6 sets; tone readings are screenshot-based. Provisional: screenshot-based, until the colour pass.",
    overlap: "none; hide the change under a band (see surface.floor-line-bands), not with extra pieces.",
    pitfalls:
      "One material at every level reads as a box. A change mid-face with no band reads as a patch. Do not assume dark below.",
    seenIn: "7 sets (one builder's vessel family counted once). Examples: a building front, a vehicle body.",
    tags: "colour material tone base body cap heavy light levels contrast neighbours storey",
  },
  {
    id: "colour.trim-differs-from-face",
    title: "Bands, posts, trim and accents differ from the face",
    when: "You lay bands, posts, caps or skins on a face, or place a rare finer material. Not a deliberately single-material look.",
    how: "One option is to choose each band, post or cap from another piece family than the face under it, one piece along its run. Another is to spend the rarest, finest material on a few edges, thresholds or one focal object only.",
    numbers:
      "bands came from another piece family than the wall above in 5 sets (measured); an accent family was a small share of pieces, about 1.5-6% (2 sets). Tone (a pale band on a dark mass, or the reverse) is provisional: screenshot-based, until the colour pass.",
    overlap: "none; this chooses which piece, not how many.",
    pitfalls:
      "A band cut from the face's own kit reads as a seam. A single-material structure with no accent was also seen (1 set).",
    seenIn: "6 sets. Examples: a building front, a vehicle flank, a gate.",
    tags: "colour trim contrast band post cap face material accent timber stone skin gold finest share",
  },
  {
    id: "colour.zone-by-floor-tone",
    title: "Tell rooms apart by their floor material",
    when: "A level is seen sliced or from above with several rooms. Not a single open room.",
    how: "One option is to give a room of its own purpose a different floor material than the lane or its neighbours, as an inlay patch or the whole floor (an area's `floor`).",
    numbers:
      "a different floor marked a room or zone in 3 sets. Provisional: screenshot-based, until the colour pass.",
    overlap: "Inlays replace floor tiles; they are not stacked.",
    pitfalls: "Neighbouring rooms with the same floor look alike.",
    seenIn: "3 sets. Examples: a public room, a loft, a work area.",
    tags: "colour floor material zone room inlay cutaway slice read purpose threshold",
  },
];
