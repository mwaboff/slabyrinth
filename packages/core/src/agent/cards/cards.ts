/**
 * The technique card set, in the index's family order: released with tools-1.14.0 (0.7.0) and frozen with it, and still
 * the set the working tools version serves (a later set goes in a file of its own, as the tool texts do).
 */
import type { TechniqueCard } from "./card";
import { COLOUR_CARDS } from "./colour";
import { DETAIL_CARDS } from "./detail";
import { JOIN_CARDS } from "./join";
import { SCALE_CARDS } from "./scale";
import { SCENE_CARDS } from "./scene";
import { SHAPE_CARDS } from "./shape";
import { SURFACE_CARDS } from "./surface";

export const TECHNIQUE_CARDS: readonly TechniqueCard[] = [
  ...SHAPE_CARDS,
  ...JOIN_CARDS,
  ...SURFACE_CARDS,
  ...COLOUR_CARDS,
  ...SCALE_CARDS,
  ...DETAIL_CARDS,
  ...SCENE_CARDS,
];
