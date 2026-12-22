/**
 * The words of piece search: the measured shape classes and colour families a piece's facts are told by, and a table
 * of general synonyms that ties the words of a piece's name, folder and tags to each other and to the shapes they
 * usually have ("wheel" is round and stands upright, "panel" is flat). Words only: no asset id, no name of a piece, no
 * kind of thing a piece may belong to, so a search for a word works the same on any catalog and any build.
 */

/** The measured shape classes (scene3d geom/pieceShape.ts reads them from a piece's mesh). */
export const PIECE_SHAPE_CLASSES = [
  "round",
  "curved",
  "flat",
  "panel",
  "post",
  "long",
  "block",
  "slope",
  "upright_round",
  "hollow",
  "organic",
  "pile",
] as const;
export type PieceShapeClass = (typeof PIECE_SHAPE_CLASSES)[number];

/** What a search may ask a piece's shape to be: a measured class, or "glow" (it gives or shows light). */
export type PieceShapeWord = PieceShapeClass | "glow";

/** The colour families a piece's read colours are told by (hue, and the neutrals). */
export const PIECE_COLOUR_FAMILIES = [
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "brown",
  "grey",
  "white",
  "black",
] as const;
export type PieceColourFamily = (typeof PIECE_COLOUR_FAMILIES)[number];

/**
 * The material families a search may ask a piece's colour to be (find_pieces `colour` metal, wood, stone): a mesh's
 * read colours cannot tell a material, so these are told by the words of a piece's name, kit and tags (lower case,
 * singular, as pieceWordStem leaves them).
 */
export const PIECE_MATERIAL_WORDS = {
  metal: [
    "metal",
    "metallic",
    "iron",
    "steel",
    "bronze",
    "brass",
    "copper",
    "gold",
    "golden",
    "silver",
    "tin",
    "chrome",
    "rust",
    "rusty",
  ],
  wood: ["wood", "wooden", "timber", "plank", "log", "oak", "pine", "bamboo", "wicker"],
  stone: [
    "stone",
    "rock",
    "brick",
    "cobble",
    "cobblestone",
    "marble",
    "granite",
    "slate",
    "masonry",
    "concrete",
  ],
} as const satisfies Record<string, readonly string[]>;
export type PieceMaterialFamily = keyof typeof PIECE_MATERIAL_WORDS;

const MATERIAL_OF: ReadonlyMap<string, PieceMaterialFamily> = new Map(
  (Object.entries(PIECE_MATERIAL_WORDS) as Array<[PieceMaterialFamily, readonly string[]]>).flatMap(
    ([family, ws]) => ws.map((w) => [w, family] as const),
  ),
);
/** The material family a word (as pieceWordStem leaves it) speaks of: "brick" is stone. */
export const pieceMaterialOf = (word: string): PieceMaterialFamily | undefined => MATERIAL_OF.get(word);

/** One group of words that mean the same in a piece search, and the shapes such a piece usually has. */
export interface PieceWordGroup {
  readonly words: readonly string[];
  readonly shapes: readonly PieceShapeWord[];
}

/** The general synonym table: each word in at most one group, lower case, singular. */
export const PIECE_WORD_GROUPS: readonly PieceWordGroup[] = [
  // round things
  { words: ["wheel", "disc", "disk", "rim", "dial"], shapes: ["round", "upright_round"] },
  { words: ["ring", "hoop", "loop"], shapes: ["round", "upright_round", "hollow"] },
  { words: ["barrel", "cask", "keg", "drum", "cylinder"], shapes: ["round"] },
  { words: ["ball", "sphere", "orb", "globe"], shapes: ["round"] },
  { words: ["bowl", "basin", "tub", "dish", "cauldron", "pot", "vat"], shapes: ["hollow", "round"] },
  { words: ["dome", "cupola"], shapes: ["round", "curved", "hollow"] },
  // members
  { words: ["pole", "post", "rod", "stake", "staff", "shaft", "stick", "pin"], shapes: ["post", "long"] },
  { words: ["column", "pillar", "pier", "support"], shapes: ["post", "round"] },
  {
    words: ["beam", "plank", "rafter", "joist", "girder", "timber", "log", "board"],
    shapes: ["long", "flat"],
  },
  { words: ["pipe", "tube", "duct", "conduit", "hose"], shapes: ["long", "round"] },
  { words: ["rope", "chain", "cable", "cord", "wire", "line"], shapes: ["long"] },
  {
    words: ["rail", "railing", "handrail", "balustrade", "banister", "fence", "bar"],
    shapes: ["long", "panel"],
  },
  // surfaces
  { words: ["panel", "plate", "sheet", "slat"], shapes: ["flat", "panel"] },
  { words: ["wall", "partition", "screen", "divider"], shapes: ["panel"] },
  { words: ["floor", "tile", "slab", "paving", "flagstone"], shapes: ["flat"] },
  { words: ["roof", "shingle", "thatch"], shapes: ["slope", "panel"] },
  { words: ["window", "pane", "glass"], shapes: ["panel"] },
  { words: ["door", "gate", "hatch", "shutter"], shapes: ["panel"] },
  { words: ["cloth", "drape", "curtain", "banner", "flag", "tarp", "canvas"], shapes: ["panel", "organic"] },
  { words: ["rug", "carpet", "mat"], shapes: ["flat"] },
  { words: ["arch", "archway", "vault"], shapes: ["curved"] },
  { words: ["curve", "bend", "elbow", "arc"], shapes: ["curved"] },
  // rises
  { words: ["slope", "ramp", "incline", "ledge"], shapes: ["slope"] },
  { words: ["stair", "step", "staircase", "stairway"], shapes: ["slope"] },
  { words: ["ladder", "rung"], shapes: ["long", "panel"] },
  // blocks and heaps
  { words: ["box", "crate", "chest", "case", "trunk", "cube", "block", "brick"], shapes: ["block"] },
  { words: ["pile", "heap", "mound", "stack", "hoard"], shapes: ["pile"] },
  { words: ["rock", "stone", "boulder", "pebble", "rubble"], shapes: ["organic", "pile", "block"] },
  { words: ["debris", "scrap", "junk", "wreckage", "litter"], shapes: ["pile", "organic"] },
  // growing things
  { words: ["tree", "branch", "root", "stump", "twig"], shapes: ["organic"] },
  {
    words: ["bush", "shrub", "hedge", "plant", "flower", "fern", "grass", "vine", "moss", "weed"],
    shapes: ["organic"],
  },
  { words: ["mushroom", "fungus", "toadstool"], shapes: ["organic", "round"] },
  // light
  {
    words: ["lamp", "light", "lantern", "torch", "candle", "brazier", "glow", "fire", "flame"],
    shapes: ["glow"],
  },
  { words: ["crystal", "gem", "jewel"], shapes: ["glow", "organic"] },
  // seats and tops
  { words: ["table", "desk", "counter", "bench", "workbench"], shapes: ["block", "flat"] },
  { words: ["chair", "stool", "seat", "throne", "sofa", "couch"], shapes: ["block"] },
  { words: ["shelf", "rack", "cabinet", "cupboard", "dresser", "bookcase"], shapes: ["panel", "block"] },
  { words: ["bed", "cot", "bunk", "hammock"], shapes: ["block", "flat"] },
  // fittings
  { words: ["sign", "plaque", "placard", "poster", "painting", "frame"], shapes: ["panel", "flat"] },
  { words: ["statue", "figure", "bust", "idol", "sculpture"], shapes: ["organic", "post"] },
  { words: ["vent", "grate", "grille", "grid"], shapes: ["flat", "panel"] },
  { words: ["machine", "engine", "generator", "console", "terminal", "computer"], shapes: ["block"] },
  { words: ["bottle", "jar", "jug", "vase", "flask", "urn"], shapes: ["round", "hollow"] },
  { words: ["bag", "sack", "pouch", "bundle"], shapes: ["organic", "pile"] },
];

/** A word as the table spells it: lower case, its plural ending taken off, "gray" as "grey". */
export function pieceWordStem(word: string): string {
  const w = word.trim().toLowerCase();
  if (w === "gray") return "grey";
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  // boxes, benches, glasses lose "es"; cases, vases, bases only their "s"
  if (w.length > 4 && /(ch|sh|x|ss|zz)es$/.test(w)) return w.slice(0, -2);
  // a singular that ends in s (moss, canvas, debris, cactus) keeps it
  if (w.length > 3 && w.endsWith("s") && !/(ss|is|us|as)$/.test(w)) return w.slice(0, -1);
  return w;
}

const GROUP_OF: ReadonlyMap<string, PieceWordGroup> = new Map(
  PIECE_WORD_GROUPS.flatMap((g) => g.words.map((w) => [w, g] as const)),
);

/**
 * The words a search word stands for (itself and its synonyms, singular) and the shapes such a piece usually has; a
 * word the table does not hold stands for itself alone, with no shape.
 */
export function pieceWordsFor(word: string): { words: string[]; shapes: PieceShapeWord[] } {
  const w = pieceWordStem(word);
  const g = GROUP_OF.get(w) ?? GROUP_OF.get(word.trim().toLowerCase());
  return g ? { words: [...g.words], shapes: [...g.shapes] } : { words: [w], shapes: [] };
}
