/**
 * Slabyrinth — Map Plan IR (intermediate representation), schema "slabyrinth/plan@1".
 *
 * NORMATIVE CONTRACT. Copy verbatim into packages/core/src/contracts/plan.ts.
 * Changes require architect sign-off and a schema version bump if not backward compatible.
 *
 * Coordinate conventions (see docs/architecture.md §2.2):
 *  - One cell = one TaleSpire tile = 5 ft.
 *  - Plan space is a single global 2D integer grid shared by ALL levels:
 *      x grows EAST, y grows SOUTH (screen convention, origin top-left).
 *  - "Cell (x,y)" covers the unit square [x, x+1) × [y, y+1).
 *  - "Vertex (x,y)" is the grid corner at the top-left of cell (x,y). Polygons and wall
 *    runs use vertex coordinates; areas/features use cell coordinates.
 *  - Heights are in tiles (1.0 = 5 ft) and MUST be multiples of 0.25 (TaleSpire vertical snap).
 *  - The compiler maps plan (x, y, height) → TaleSpire (x, up, z) with north = +z (§4.4).
 *
 * All ids are plan-wide unique across every element kind (levels, areas, openings, wall runs,
 * features, terrain ops, links, labels). Ids are chosen by the author (model or user) and are
 * stable across edits.
 */

export const PLAN_SCHEMA = "slabyrinth/plan@1" as const;
/**
 * Version of the deterministic generators and resolution rules (blob, cave, noise, scatter, dress, routing,
 * terrain layering). New plans get the current version; a plan keeps the version it was created with, so saved
 * maps resolve exactly as before (architecture §2.7).
 *  1: the original rules.
 *  2: a `height` terrain op with layer "under" sets the height of EVERY cell in its shape (rock included), so the
 *     areas that later open those cells inherit it unless they set their own floorHeight. In version 1 such an op
 *     only touched cells that were already open, which on a solid base is none of them.
 *     Released in 0.1.2 and frozen since (golden tests in test/golden/generator2 pin it).
 *  3: cliffs, cave walls, growth, floor openings, stalls and overhead lines, trades. Released in 0.2.0 and
 *     frozen since (golden tests in test/golden/generator3 pin it).
 *  4: ragged cave outlines and stepped cave floors, room floors and dressing by purpose, covered market stalls,
 *     roof fills and ridge caps, secret doors. Released in 0.3.0 and frozen since (test/golden/generator4 pins it).
 *  5: rooms furnished by kind, buildings split into rooms, light, upkeep and wealth per place, street treatments,
 *     wear and ruins, halls and cells, ships from the ship kit, a review by room kind. Released in 0.4.0 and frozen
 *     since (test/golden/generator5 pins it).
 *  6: things stand on the real tops of furniture, floors laid from pieces that cover their cells, headroom under an
 *     upper storey, rails on raised deck edges, tiles turned in quarter turns and stored where the game draws them.
 *     Released in 0.5.0 and frozen since (test/golden/generator6 pins it).
 *  7: a way up wherever a path or stairs meets a rise, a walk check over open ground, roof ends closed in every wall
 *     style, things built whole from a body and its parts (ships, barges, boats, rafts). Released in 0.6.0 and frozen
 *     since (test/golden/generator7 pins it).
 *  8: things the model builds from the game's pieces (assemblies, placed through Level.stamps on the ground),
 *     pieces placed on their measured shapes with every joint closed and every part connected, every tile stored
 *     on the game's grid, furnished rooms on the upper storeys of buildings, reached by ladders. Released in
 *     0.7.0 and frozen since (test/golden/generator8 pins it).
 *  9: opened after 0.7.0; builds exactly as 8 until its first switch. Released in 0.8.0 and frozen since
 *     (test/golden/generator9 pins it).
 *  What each version does is its profile in plan/generator.ts (`generatorProfile(plan)`): new behaviour is a named
 *  switch, off in the released profiles and on from the open generator; code reads the switch, never the number.
 */
export const GENERATOR_VERSION = 9 as const;
/** Generator versions a reader accepts. */
export type GeneratorVersion = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export const GENERATOR_VERSIONS: readonly GeneratorVersion[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

// ───────────────────────────── primitives ─────────────────────────────

/** /^[a-z][a-z0-9_]{0,31}$/ — unique plan-wide. */
export type Id = string;
export type LevelId = Id;
export type AreaId = Id;
export type ElementId = Id;

/** Integer pair. Cell coordinates unless the field says "vertex". */
export type Vec2 = readonly [x: number, y: number];
export type Side = "N" | "E" | "S" | "W";
export type Rotation = 0 | 90 | 180 | 270;
/** Tiles; multiple of 0.25. */
export type Height = number;
/** Unsigned 32-bit integer. */
export type Seed = number;

/** Theme id; must name a palette theme known to the installed palette catalog (validation: warning + fallback). */
export type ThemeId = string;

export type MapKind =
  | "dungeon" | "cave" | "building" | "tower" | "town" | "outdoor" | "mixed";

/** Surface materials (what a cell's floor/ground is made of). Palette maps each to assets via role `floor.<material>`. */
export const MATERIALS = [
  "flagstone", "stone_tile", "marble", "brick", "cobble", "wood_plank", "carpet",
  "rock", "dirt", "grass", "sand", "gravel", "mud", "snow", "ice", "swamp",
  "water_shallow", "water_deep", "lava", "bridge_wood",
  "asphalt", "concrete",   // appended 2026-11-20 (roads and pavements; any theme maps them through its palette)
] as const;
export type Material = (typeof MATERIALS)[number];

export const WALL_STYLES = [
  "wall",        // theme default wall
  "stone", "brick", "wood", "cave_rock", "plaster",
  "palisade", "fence", "hedge", "low_wall", "railing", "iron_bars", "ruined",
  "railing_stone",   // stone parapet (bridges, balconies); appended 2026-11-19
  "concrete", "metal", "panel", // modern building walls (concrete, metal sheet, white panel); appended 2026-11-20
  "marble",      // buff dressed stone (civic, banks); appended 2026-11-20
  "dark_stone", "timber", // dark dressed stone; half-timbered panels (wizard tower treatments); appended 2026-11-20
] as const;
export type WallStyle = (typeof WALL_STYLES)[number];

export const OPENING_KINDS = [
  "door", "double_door", "locked_door", "secret_door", "portcullis",
  "archway",   // framed opening, no leaf
  "open",      // simply removes the wall segment
  "window", "arrow_slit", "bars",
] as const;
export type OpeningKind = (typeof OPENING_KINDS)[number];

export const LINK_KINDS = ["stairs", "spiral_stairs", "ladder", "ramp", "trapdoor", "pit_drop"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/**
 * Closed catalog of semantic feature types. Palette maps each to assets via role `feature.<type>`.
 * "custom" requires `hint` and is resolved by palette keyword search (warning if unresolved).
 */
export const FEATURE_TYPES = [
  // furniture
  "table", "round_table", "chair", "bench", "stool", "bed", "bunk_bed", "wardrobe", "bookshelf",
  "desk", "chest", "barrel", "crate", "sack", "shelf", "counter", "bar_counter", "throne",
  "rug", "cauldron", "anvil", "forge", "weapon_rack", "armor_stand", "cage", "stocks",
  // architecture / dressing
  "pillar", "statue", "altar", "fountain", "well", "brazier", "torch_wall", "candelabra",
  "banner_wall", "painting_wall", "sarcophagus", "coffin", "tomb", "bones", "rubble",
  "web", "debris", "pool", "lever", "trap", "trap_plate", "chandelier",
  // outdoor
  "tree", "dead_tree", "pine_tree", "bush", "rock", "boulder", "stump", "log", "mushroom",
  "flowers", "tall_grass", "reeds", "campfire", "tent", "cart", "wagon", "fence_post",
  "signpost", "standing_stone", "grave",
  // caves and set dressing (additive, 2026-11-19)
  "stalagmite", "stalactite", "rock_formation", "cave_in", "crystal", "giant_mushroom",
  "root", "root_large", "roots_wall", "vines", "tree_large",
  // ritual, encounter and lights (additive, 2026-11-19)
  "candles", "skull_pile", "spawn_point", "torch_floor", "lantern", "magic_fire", "lava_glow", "fire_pit",
  // tall pieces, mining and hanging dressing (additive, 2026-11-19 round 2)
  "monolith", "cave_column", "statue_large", "mine_cart", "rails", "mine_support", "chains",
  // theme-neutral slots (additive, 2026-11-19): each theme's palette decides what fills them
  "landmark", "tall_marker", "formation", "cluster_tall", "undergrowth", "ground_cover",
  "accent_light", "edge_dressing", "small_detail", "wall_dressing",
  // water's edge (additive, 2026-11-19 round 3)
  "bank_dressing", "jetty",
  // built places (additive, 2026-11-20 city street): a vehicle parked along a road edge (a cart or wagon in a
  // medieval town, a car or taxi in a modern one), seating (a bench, a log, a picnic table), signage on a frontage
  "vehicle", "seating", "signage",
  // cliffs as rock bands (additive, 2026-11-20): a long low face rock and a rounded crest boulder
  // (palette roles cliff.formation_face / cliff.formation_crest; themes without natural rock keep a built face)
  "cliff_face", "cliff_crest",
  // markets (additive, generator 3): a stall by kind of goods (variant), small goods standing on a stall or table,
  // and the pieces of an overhead line (the line itself is Level.lines; these are what it resolves to)
  "stall", "goods", "overhead", "line_post",
  // interiors (additive, generator 4): small things the room recipes stand on tables, counters, desks and shelves
  // (variant = the family: table, study, store, tools, shelf), and a wall-mounted shelf plank they stand on
  "clutter", "shelf_line",
  "custom",
] as const;
export type FeatureType = (typeof FEATURE_TYPES)[number];

export const DRESS_PRESETS = [
  "tavern", "library", "barracks", "bedroom", "kitchen", "storeroom", "throne_room",
  "shrine", "crypt", "prison", "forge", "laboratory", "treasury", "ruin", "camp",
  // composed set pieces (additive, 2026-11-19): authored groups, not weighted scatter
  "ritual_circle", "overgrown", "cavern", "collapse", "crystal_grotto", "campsite",
  "shrine_ruin", "bone_pit", "mine_works", "mushroom_grove", "barricade",
  "natural_clusters", "woodland", "forest", "dense_forest",
  // built places (additive, 2026-11-20): kerb-side rhythm on a street, a service alley, a square
  "street", "alley", "plaza",
] as const;
export type DressPreset = (typeof DRESS_PRESETS)[number];

/**
 * What a room is for (generator 4): Area.purpose, else read from its words; ResolvedArea.purpose carries the result.
 * gen/roomPurpose.ts holds what each purpose implies (floor, dressing, lights, whether it is a passage).
 */
export const ROOM_PURPOSES = [
  "tavern", "dining", "kitchen", "library", "study", "armoury", "barracks", "bedroom", "storeroom", "shrine",
  "crypt", "prison", "forge", "laboratory", "treasury", "washroom", "throne_room", "ruin", "passage",
] as const;
export type RoomPurpose = (typeof ROOM_PURPOSES)[number];

/**
 * A place's character (generator 5; additive 2026-11-23, owner's sign-off in docs/decisions.md): optional stated
 * values on a level (the scene), an area (a zone is a quarter; any other area a room, yard or space) and a building.
 * Omitted, as usual, generator 5 reads the place's words, else the place around it, else the theme. Stated, the value
 * wins over the words and the place around it, and the places inside it take it as theirs to vary from. Released
 * generators (1 to 4) ignore them, apart from `Building.condition` (see there).
 *  - light: how many lights mark the places in use, from dark (none) to flooded; not the board's brightness, which is
 *    the GM's board lighting.
 *  - condition: how kept it is. A stated ruined room is wreckage (sparse, rubble), and a ruined level or zone is a
 *    ruined place its contents draw from, as the word "ruined" in their names makes them. A building's own words never
 *    make it a ruin; its condition does.
 *  - wealth: how plain or rich its trims and contents are.
 */
export const PLACE_LIGHTS = ["dark", "dim", "moderate", "bright", "flooded"] as const;
export type PlaceLight = (typeof PLACE_LIGHTS)[number];
export const PLACE_CONDITIONS = ["intact", "weathered", "ramshackle", "ruined"] as const;
export type PlaceCondition = (typeof PLACE_CONDITIONS)[number];
export const PLACE_WEALTHS = ["poor", "modest", "wealthy", "lavish"] as const;
export type PlaceWealth = (typeof PLACE_WEALTHS)[number];

export type AreaKind =
  | "room"        // built interior: floor + walls (default walls "auto")
  | "corridor"    // built interior passage (default walls "auto")
  | "cave"        // natural interior: rock floor, cave_rock walls (default walls "auto")
  | "building"    // footprint of a structure in an outdoor/town map (default walls "auto")
  | "courtyard"   // built exterior floor, no walls of its own (default walls "perimeter")
  | "zone"        // semantic only: never changes cells' material/walls; used for key/notes/hit-test
  /**
   * A walkable deck spanning a drop (chasm, river, pit): open air underneath (nothing is filled below it), the floor
   * beneath stays where it was, railings on the edges that face the drop. Deck height = floorHeight, or the height
   * of the highest floor it touches (its ends). Never gets area walls (default walls "none"); no automatic key.
   */
  | "bridge";

/**
 * Wall generation on an area's boundary edges (§2.4 wall rule):
 *  - "auto":      wall on every boundary edge (toward non-open cells AND toward other areas' cells)
 *  - "perimeter": wall only toward non-open cells (void/solid); open toward neighbouring areas
 *  - "none":      never demands a wall
 * An edge between two different open regions gets a wall iff at least one side is "auto".
 */
export type WallMode = "auto" | "perimeter" | "none";

// ───────────────────────────── shapes ─────────────────────────────

/** Cell-set shapes. Rasterization rule: a cell is inside iff its CENTER (x+0.5, y+0.5) is inside, unless stated. */
export type Shape =
  | { type: "rect"; x: number; y: number; w: number; h: number }
  /** Vertex coordinates; simple polygon (may be non-orthogonal); even-odd fill; 3..64 points. */
  | { type: "polygon"; points: Vec2[] }
  /** Center in cell units (may be .5); radius in cells. */
  | { type: "circle"; cx: number; cy: number; r: number }
  | { type: "ellipse"; cx: number; cy: number; rx: number; ry: number }
  /** Organic blob: circle perturbed by seeded radial noise; roughness 0..1. Always 4-connected. */
  | { type: "blob"; cx: number; cy: number; r: number; roughness?: number; seed?: Seed }
  /** Cellular-automaton cave inside the rect; fill 0.3..0.7 (default 0.45), steps 0..8 (default 4). Largest region kept; always 4-connected. */
  | { type: "cave"; x: number; y: number; w: number; h: number; fill?: number; steps?: number; seed?: Seed }
  /** Explicit mask: rows of '#' (in) / '.' (out), top-left at (x,y); max 64×64. */
  | { type: "cells"; x: number; y: number; rows: string[] }
  /** Thick polyline through cell centers; consecutive points must be axis-aligned; width 1..5 cells. */
  | { type: "path"; points: Vec2[]; width?: number }
  /**
   * Corridor router: L-shaped path between two endpoints. Endpoint = an area id (uses that area's
   * anchor cell, §2.5) or explicit cell. bend "hv" = horizontal leg first. Only claims cells not owned
   * by other areas. Auto-creates openings of `openings` kind where it meets each endpoint area.
   */
  | {
      type: "route";
      from: AreaId | Vec2;
      to: AreaId | Vec2;
      width?: 1 | 2 | 3;
      bend?: "hv" | "vh";
      openings?: OpeningKind;
    };

// ───────────────────────────── elements ─────────────────────────────

export interface Area {
  id: AreaId;
  kind: AreaKind;
  name?: string;              // ≤ 80 chars; shown in room key
  /**
   * Room-key number/label shown on the map, e.g. "4", "A3". Unique PLAN-wide. When an area of kind
   * room/cave/building/courtyard is added without a key, applyOps assigns the next free integer
   * (max numeric key + 1), so numbering continues across levels and stays stable across versions.
   * Corridors/zones get no automatic key. A "renumber" op compacts numbers on request: the entry level
   * first (plan.entryLevel, else the level whose elevation is nearest 0), then the levels above it in
   * ascending order, then the levels below it in descending order, so room 1 is where the party starts.
   */
  key?: string;               // ≤ 8 chars
  /** Where the key badge is drawn (cell); default = resolved anchor. */
  labelAt?: Vec2;
  shape: Shape;
  /**
   * Omitted: theme default for room/corridor/cave/building/courtyard; "keep underlying" for zone. "none" = hole/chasm (open, no floor).
   * Generator 4, a room in a built interior (level base solid): a floor equal to the theme's default floor counts as
   * "no preference", like an omitted one, and the room takes the floor of its purpose (the model writes the default on
   * every room, which says nothing); so such a room cannot ask for exactly the default floor. Any other floor is kept.
   */
  floor?: Material | "none";
  /** Floor offset relative to level elevation, tiles, −4..+4, multiple of 0.25 (dais +0.5, pit −1). Omitted = keep the underlying height. */
  floorHeight?: Height;
  walls?: WallMode;           // default per AreaKind (see AreaKind docs)
  wallStyle?: WallStyle;      // default "wall" (cave: "cave_rock")
  wallHeight?: Height;        // default level.wallHeight; 0.25..8
  theme?: ThemeId;
  notes?: string;             // GM notes; ≤ 2000 chars; never compiled
  readAloud?: string;         // boxed text for players; ≤ 1500 chars
  encounter?: string;         // system-flavoured encounter line(s); ≤ 1000 chars
  tags?: string[];            // ≤ 8 tags, each ≤ 24 chars
  /**
   * Generator 4: what the room is for, when its name does not say ("The Grey Hall of Oaths" used as a dining hall).
   * Wins over the purpose read from the name, tags and notes; omitted = read from them. It sets the room's default
   * floor, furniture and lights; "passage" keeps the floor and height of the corridors it joins, "ruin" has nothing
   * to furnish. Words of neglect or wreckage in the name or tags ("Derelict chapel") still mark it abandoned.
   * Below generator 4 it is an error (validation), so plans for released generators validate as before.
   */
  purpose?: RoomPurpose;
  /** Generator 5: the area's stated character (see PLACE_LIGHTS); omitted = read from its words and the place around it. */
  light?: PlaceLight;
  condition?: PlaceCondition;
  wealth?: PlaceWealth;
  /** kind "bridge" only: wall style of the railings on the edges that face a drop (default "low_wall"); "none" = no railings. */
  railing?: WallStyle | "none";
  /** kind "bridge" only: deck cells that have fallen away (holes; the floor below shows through). ≤ 64. */
  broken?: Vec2[];
  /** kind "bridge" only: 0..0.6, fraction of deck cells crumbled away, chosen deterministically so a way across always remains. */
  crumble?: number;
  /** kind "bridge" only: the bridge's build (see BridgeSpan). Default "arch" for stone decks, "plank" for wood. */
  span?: BridgeSpan;
  /** kind "bridge" only: how far the middle of the deck rises above its ends, tiles 0..2 (default by span). */
  arch?: number;
}

/**
 * How a bridge is built (generator 2):
 *  - "arch":    stone; the deck rises toward the middle in 0.25 steps, stone piers under it, stone parapet.
 *  - "flat":    a level deck, piers under long spans, parapet or railing.
 *  - "plank":   wooden planks, rope-style railing, a slight sag in the middle, no piers.
 *  - "natural": a natural rock span or fallen column: rough rock deck, no railing, a slight hump, no piers.
 */
export type BridgeSpan = "arch" | "flat" | "plank" | "natural";

/** Door/window/arch on cell edges. Exactly one of `between` or `at` is required. */
export interface Opening {
  id: ElementId;
  kind: OpeningKind;
  /**
   * Two areas sharing a boundary; "@outside" may stand for "any non-area cell" (exterior door).
   * Placed on the shared boundary edge run at `position` (0..1 along the canonical ordering, default 0.5).
   */
  between?: [AreaId | "@outside", AreaId | "@outside"];
  position?: number;
  /** Explicit: the `side` edge of cell (x,y). */
  at?: { x: number; y: number; side: Side };
  /** Edges spanned, extending east (horizontal edge) or south (vertical edge) from the anchor edge. Default 1 ("double_door" default 2). */
  width?: 1 | 2 | 3;
  label?: string;
  notes?: string;
  /** Hidden in the player view (secret doors are always GM-only). */
  gmOnly?: boolean;
}

/** Explicit wall additions/removals along grid VERTICES; consecutive points axis-aligned; 2..64 points. */
export interface WallRun {
  id: ElementId;
  op: "add" | "remove";
  points: Vec2[];
  style?: WallStyle;
  height?: Height;
}

export interface Feature {
  id: ElementId;
  type: FeatureType;
  /** Anchor cell (top-left of footprint). */
  at: Vec2;
  /** Facing; 0 = "front faces south/toward viewer", clockwise. Default 0. */
  rot?: Rotation;
  /** Footprint in cells before rotation; default from palette role (usually [1,1]). */
  size?: readonly [w: number, h: number];
  /** Wall-mounted: attach to this edge of the anchor cell (torch_wall, banner_wall, painting_wall…). */
  wall?: Side;
  /** Extra vertical offset in tiles on top of the cell floor height (e.g. item on a table). */
  lift?: Height;
  /** Palette variant name hint, e.g. "ornate", "broken". Unknown variants fall back to default (info). */
  variant?: string;
  /** Required when type === "custom": free-text asset hint, e.g. "giant mushroom". */
  hint?: string;
  label?: string;
  notes?: string;
  /** Hidden in the player view (traps default true). */
  gmOnly?: boolean;
}

/**
 * Terrain layer: "under" ops run BEFORE areas (areas override them — e.g. outdoor ground, roads);
 * "over" ops run AFTER areas (e.g. water flooding a cave, a dais inside a chapel). Default "under".
 * paint/noise/path/height only affect OPEN cells; they never open rock or void.
 */
export type TerrainLayer = "under" | "over";

/** Deterministic terrain/generation operations, applied in array order within their layer (§2.5 resolution order). */
export type TerrainOp =
  | { id: ElementId; op: "paint"; shape: Shape; material: Material; layer?: TerrainLayer }
  | { id: ElementId; op: "height"; shape: Shape; /** add to current height */ delta?: Height; /** or set absolute (relative to level) */ set?: Height; /** soften edges into 0.25 steps over n cells */ smooth?: number; layer?: TerrainLayer;
      /** Generator 2: "ragged" breaks the shape's outline with noise (natural ground); default ragged on open-air levels, else clean. */
      edge?: "ragged" | "clean" }
  /** Patchy material mix: seeded value noise; cells with noise < coverage get `material`. scale = feature size in cells (2..32). */
  | { id: ElementId; op: "noise"; shape: Shape; material: Material; coverage: number; scale?: number; seed?: Seed; layer?: TerrainLayer }
  /** Road/river/trail along a polyline of cell centers (any direction; rasterized with given width). jitter 0..1 meanders deterministically. */
  /**
   * Give `points`, or `connect`: areas (their anchor cell), features (their cell) or cells to join in order with
   * L-shaped legs; the path winds between them with jitter. `kerb` edges it with kerb pieces (kerb.<material>).
   */
  | { id: ElementId; op: "path"; points?: Vec2[]; connect?: Array<ElementId | Vec2>; width: number; material: Material; jitter?: number; seed?: Seed; layer?: TerrainLayer; kerb?: boolean;
      /**
       * Generator 2: "natural" winds (meandering centreline, width varying ±, ragged edges, wider at the points it
       * connects; jitter = how much, default 0.5); "straight" keeps the legs ruler-straight (paved roads, corridors).
       * Default: natural for natural ground materials (dirt, gravel, grass, sand, mud, snow, rock), else straight.
       */
      style?: "natural" | "straight";
      /**
       * Generator 2, road form (implies style "straight", jitter ignored): a pavement strip `width` cells wide on each
       * side of the carriageway, of `material`, `raise` tiles above it (0..1, default 0.25: a thick pavement tile
       * stands a kerb's height above a thin road tile). It stops at building lots and at other roads' carriageways;
       * where roads meet, the carriageways merge. `kerb` defaults to true here: a continuous kerb line along the
       * pavement, with gaps at crossings and junction mouths.
       */
      sidewalk?: { width: number; material: Material; raise?: Height };
      /** Generator 2, road form: pedestrian crossings at these fractions (0..1) of the road's length, 2 cells wide, kept clear. */
      crossings?: number[] }
  /** Generate features in a region. density 0..1 = probability per eligible cell before spacing; minSpacing in cells. */
  | {
      id: ElementId; op: "scatter";
      feature: FeatureType;
      shape?: Shape;                       // default: whole level
      exclude?: Shape[];                   // ≤ 8
      density: number;
      minSpacing?: number;                 // default 1
      avoid?: Array<"water" | "paths" | "areas" | "walls" | "features" | "links">;  // default ["water","walls","features","links"]
      variants?: string[];
      randomRotation?: boolean;            // default true (organic) / false (built)
      seed?: Seed;
    }
  /** Furnish an area from a preset table (deterministic). density 0..1 (default 0.5). */
  /** Generator 2: `area` omitted (or the level's id) dresses the whole level: the open ground and each zone. */
  | { id: ElementId; op: "dress"; area?: AreaId; preset: DressPreset; density?: number; seed?: Seed }
  /**
   * Chasm / crevasse / ravine: a meandering trench cut `depth` tiles down into the floor along a polyline of cell
   * centres (any direction). Only cells that are already open (inside areas, or ground) are cut; its sides become
   * cliffs (rock faces in the build). Always applied after the areas, in array order with the "over" ops.
   * `bridges` span it at fractions of its length, square across the chasm, from rim to rim.
   */
  | {
      id: ElementId; op: "chasm";
      points: Vec2[];                      // 2..64 cell centres
      width: number;                       // average width in cells, 1..12
      depth?: Height;                      // tiles below the floor it cuts, 0.5..4 (default 3)
      meander?: number;                    // 0..1 (default 0.5): how much the course and the width wander
      floor?: Material | "none";           // bottom: lava, water_deep… (default: keep the floor material); "none" = bottomless
      bridges?: ChasmBridge[];             // ≤ 4
      seed?: Seed;
    }
  /**
   * Tiered platform (dais, stepped pyramid, terrace, sunken pit): `tiers` rings, each `inset` cells inside the one
   * below and `rise` tiles higher (negative = steps down into a pit). Cut into open floor only. Steps of 0.5 or
   * less are walkable everywhere; `stairs` adds a flight of steps (stair assets) on those sides of the shape.
   * Applied with the over layer, in array order.
   */
  | {
      id: ElementId; op: "platform";
      shape: Shape;
      tiers?: number;                      // 1..5 (default 3)
      rise?: Height;                       // per tier, -2..2, not 0 (default 0.5)
      inset?: number;                      // cells per tier, 1..4 (default 1)
      material?: Material;                 // floor of every tier (default: keep)
      topMaterial?: Material;              // floor of the top tier (default: material)
      stairs?: Side[];                     // sides that get a flight of steps (2 cells wide) up to the top
      /** "ragged": organic, wandering contours (natural mounds, terraces, hills); "clean": crisp built tiers. Default ragged on open-air levels for natural materials, else clean. */
      edge?: "ragged" | "clean";
    }
  /**
   * A straight flight of stairs between two floor cells on one row or column: the cells between them step evenly from
   * `from`'s height to `to`'s; every edge on the way is a stair (walkable, stair assets in the build). For a ledge
   * down to a floor, a way down into a dry chasm, steps up to a terrace. Applied with the over layer, in array order.
   */
  | { id: ElementId; op: "stairs"; from: Vec2; to: Vec2; width?: number /* 1..3, default 1 */;
      /**
       * Generator 2: "ramp" = a natural rock ramp up a cliff instead of a flight of stairs: any direction (diagonal
       * suits it), width 3..6 (default 4), climbing in half-tile steps at about 1 tile per 2.5–4 cells, rock floor.
       * Unverified in game for minis; stairs stay the default.
       */
      style?: "stairs" | "ramp" }
  /**
   * Uneven ground: seeded gentle bumps and hollows (heights in 0.25 steps, neighbours never more than 0.5 apart, so
   * it stays walkable) on the open, non-bridge floor in `shape` (default: the whole level) minus `exclude`.
   * amount = largest change in tiles (0.25..1, default 0.5); scale = bump size in cells (3..12, default 6).
   */
  | { id: ElementId; op: "uneven"; shape?: Shape; exclude?: Shape[]; amount?: Height; scale?: number; seed?: Seed }
  /**
   * Outcrop: a rock mass, column or buttress rising `height` tiles (0.5..4, default 2) out of the open floor of
   * `shape`, with natural cliff sides (any setting: a crag on a hillside, a pillar of rock in a hall or cave).
   * Material `material` (default rock) on top. Applied with the over layer, in array order.
   */
  | { id: ElementId; op: "outcrop"; shape: Shape; height?: Height; material?: Material }
  /**
   * Generator 3: an opening in a floor so the level below shows through. The cells of `shape` that are open floor
   * lose their floor (the area keeps them, so no wall rings the hole); the lower level is checked to have open floor
   * under them. kind "collapse" (default): ragged outline, a low broken edge, and a heap of rubble on the floor below;
   * "shaft": clean outline with a railing round it; "balcony": like shaft, meant for a hall or gallery looking down
   * into a room below. `rim` overrides the edge style (default ruined for a collapse, iron_bars otherwise; "none" =
   * an unguarded edge). `rubble` false = no rubble below a collapse. `edge` overrides the outline.
   */
  | { id: ElementId; op: "floor_opening"; shape: Shape; kind?: "collapse" | "shaft" | "balcony";
      edge?: "ragged" | "clean"; rim?: WallStyle | "none"; rubble?: boolean };

/** A bridge across a chasm terrain op (resolved like an area of kind "bridge"). */
export interface ChasmBridge {
  /** Where along the chasm, 0..1 of its length (default 0.5). */
  at?: number;
  /** Cells wide, 1..4 (default 2). */
  width?: number;
  /** Deck material (default flagstone). */
  floor?: Material;
  /** Railing wall style (default "low_wall"); "none" = no railings. */
  railing?: WallStyle | "none";
  /** 0..0.6: fraction of deck cells crumbled away (a way across always remains). Default 0. */
  crumble?: number;
  /** How the bridge is built (default "arch"; "plank" when floor is wood). */
  span?: BridgeSpan;
  /** Rise of the deck's middle above its ends, tiles 0..2 (default by span). */
  arch?: number;
}

/** What fills cells not covered by any area/terrain. */
export type LevelBase =
  | { type: "solid" }                         // unbuilt rock; rendered as rock; dungeon default
  | { type: "void" }                          // nothing (air); upper floors of towers
  | { type: "ground"; material: Material };   // every cell is OPEN built ground (outdoor)

export interface Level {
  id: LevelId;
  name: string;
  /** Floor elevation of this level in tiles, relative to plan origin. Levels are ordered by elevation (ties forbidden). */
  elevation: Height;
  /**
   * Generator 2: depth of the solid foundation under the level's edge (tiles, 0..4), so raised land has thickness
   * seen from the side. Default 2 on open-air levels (base ground), 0 otherwise; never less than the lowest floor.
   */
  foundation?: Height;
  /**
   * Generator 2, open-air natural levels: "natural" (default) gives the board a ragged, rounded outline with a strip
   * of low ground round it; "rect" keeps the full rectangle. Built-up levels (buildings, roads) stay rectangular.
   */
  outline?: "natural" | "rect";
  /** Generator 3: `false` turns off the default rock band on rises of 2 tiles or more in natural regions no dress op covers. */
  cliffBands?: false;
  /**
   * Generator 4: `false` turns off the default dressing of rooms (an area of kind room whose name, tags or notes tell its
   * purpose, no dress op over it and few features of its own gets that purpose's furniture, things on it and lights).
   */
  roomDress?: false;
  /** Default wall height for this level (tiles). Default 2 (10 ft); used for stacking checks. */
  wallHeight?: Height;
  /** Region of the global grid this level occupies (cells). 1..160 per side. */
  bounds: { x: number; y: number; w: number; h: number };
  base: LevelBase;
  theme?: ThemeId;
  areas: Area[];          // ≤ 200; painter order (later claims cells), routes excepted
  openings: Opening[];    // ≤ 400
  walls: WallRun[];       // ≤ 200
  features: Feature[];    // ≤ 2000
  terrain: TerrainOp[];   // ≤ 64
  labels: Label[];        // ≤ 200
  /**
   * Generator 8: placements of the plan's assemblies (`StampRef.assembly`), ≤ PLAN_LIMITS.stampsPerLevel. A placement
   * naming `stampId` (an imported slab, docs/architecture.md §9.2) is still reserved: validation reports
   * "stamp_unsupported" for it, and for any placement on a plan below generator 8.
   */
  stamps?: StampRef[];
  /** Buildings and enclosures (generator 2): see `Structure`. ≤ PLAN_LIMITS.structuresPerLevel. */
  structures?: Structure[];
  /** Generator 3: rows or clusters of market stalls laid out in a rectangle. ≤ 8. */
  stalls?: StallRow[];
  /** Generator 3: lines strung overhead (lanterns, lights, flags) between two walls or posts. ≤ 12. */
  lines?: OverheadLine[];
  /**
   * Generator 7: things built whole as a body and its parts (a ship, a barge, a boat), never as rooms and custom
   * features: see `ComposedObject`. ≤ PLAN_LIMITS.objectsPerLevel.
   */
  objects?: ComposedObject[];
  notes?: string;
  /** Generator 5: the scene's stated character (see PLACE_LIGHTS); omitted = read from the map's and the level's words. */
  light?: PlaceLight;
  condition?: PlaceCondition;
  wealth?: PlaceWealth;
}

/**
 * What a market stall sells. fruit, vegetables, magic and weapons are real stall pieces with the goods built in;
 * spices is a spice-counter kit piece; empty is a bare table; bread, dairy, fish, potions and grain are a bare table
 * with those goods standing on it (the goods are props resting on the table top).
 */
export const STALL_KINDS = [
  "fruit", "vegetables", "spices", "magic", "weapons", "empty",
  "bread", "dairy", "fish", "potions", "grain",
] as const;
export type StallKind = (typeof STALL_KINDS)[number];

/**
 * A row or cluster of market stalls in a rectangle (generator 3). The long side of the rectangle is the row. Deep
 * enough (aisle + 2 cells), two rows stand back to back along the outer edges facing each other across a clear aisle;
 * otherwise one row stands along the side away from `facing`. Spacing is irregular (gaps of 0 to 3 cells), kinds come
 * from `goods` in shuffled order, a stall is 2 cells wide and 1 deep. Cells already taken (a well, a building) are
 * skipped, never built over.
 */
export interface StallRow {
  id: ElementId;
  area: { x: number; y: number; w: number; h: number };
  /** Kinds on offer, used in shuffled rotation so neighbours differ. Default: fruit, vegetables, bread, dairy, potions, spices. */
  goods?: StallKind[];
  /** The side a lone row faces (default S). Two rows each face the aisle. */
  facing?: Side;
  /** Most stalls to place (default: as many as fit). */
  count?: number;
  /** Clear aisle between two rows, cells (default 2, 1..4). */
  aisle?: number;
  seed?: Seed;
}

/**
 * A line strung overhead between two points on one row or column of cells (generator 3): ropes with hanging lanterns,
 * a string of lights, or flags. Each end is anchored on a building wall within 3 cells beyond the end, else on a post
 * the generator adds on the end cell; a line that can be anchored neither way is dropped with a warning. The line
 * hangs `height` tiles above the ground (2 to 3, default 2.3) and its pieces are spaced along it.
 */
export interface OverheadLine {
  id: ElementId;
  from: Vec2;
  to: Vec2;
  /** lanterns (default): rope with lanterns hung along it; lights: a string of lights; flags: rope with hanging cloth flags. */
  kind?: "lanterns" | "lights" | "flags";
  height?: number;
  /** Cells between hung pieces (default 3, 2..6). */
  spacing?: number;
}

// ───────────────────────────── composed objects (generator 7, owner sign-off 2026-11-30) ─────────────────────────────

/**
 * A thing built whole: a body and the parts that make it (a composition of parts, never a kind of vehicle). Its body
 * is built by its one `shell` part; every other part is made by the maker its `make` names, at a place along the body
 * or on another part. Every object floats: a decked body's deck on its bottom's rim stands at this level's floor and
 * its waterline under it; the board's one water plane (which the GM raises) is the lowest of those waterlines, and an
 * open body floats on it. A decked body's decks and rooms (its storeys, a cabin under each raised deck) are areas the
 * object adds on this level and on levels a storey (2.5 tiles) apart under and over it, furnished and walked like any
 * room, with ladders between them. Never plan levels or rooms of your own for its decks.
 *
 * The body's frame: `along` runs from the back (0) to the front (1) as a share of the length. Only what the build
 * honours is accepted; the lists grow as the makers do (in an open generator; generators 1 to 8 are frozen).
 */
export interface ComposedObject {
  id: ElementId;
  /** The cell under the body's centre (whole cells). */
  at: Vec2;
  /** Where the front points, degrees clockwise from north. Quarter turns only: the body's deck tiles turn no finer. */
  heading: ObjectHeading;
  /**
   * Default: the condition of the place it lies in (the area under it, else its level): intact is "new", weathered
   * or ramshackle "worn", ruined "derelict". "worn" weathers a plank-banded shell's planking (the ship kit's hull has no worn look); "derelict"
   * does too and breaks every mast at a height of its own (0.35 to 0.65 of it; a mast's `opts.broken` says where),
   * keeping one yard under the break at most and no sails.
   */
  condition?: ObjectCondition;
  /**
   * The side people board from, looking forward (default "left"): a gangway from the main deck across the rail to dry
   * ground of this level at most 3 cells away (the body moves up to 8 cells off ground it would stand on).
   */
  boardFrom?: "left" | "right";
  body: ObjectBody;
  /** Exactly one `shell`, then the other parts; ≤ PLAN_LIMITS.partsPerObject. */
  parts: ObjectPart[];
}

export const OBJECT_HEADINGS = [0, 90, 180, 270] as const;
export type ObjectHeading = (typeof OBJECT_HEADINGS)[number];
export const OBJECT_CONDITIONS = ["new", "worn", "derelict"] as const;
export type ObjectCondition = (typeof OBJECT_CONDITIONS)[number];

/**
 * A body's form: "open" a low open hull with no deck to walk and no rooms (a rowing boat: seats and oars are its
 * fittings); "flat" a low decked hull whose waist lies open over its hold, a raised deck at the back over a cabin and
 * a short deck at the front (a barge); "deep" a high-sided decked hull, its main deck railed over the hold (a ship).
 * A decked body (flat or deep) has its hold one storey under the main deck, split into rooms by its form. "raft" a
 * deck with no hull: a flat platform of deck tiles on floats (logs or barrels) just over the water, square ended, no
 * hold, no raised decks; things stand on it (houses, rows, fittings by hint) and people board it as a deck.
 */
export const OBJECT_FORMS = ["open", "flat", "deep", "raft"] as const;
export type ObjectForm = (typeof OBJECT_FORMS)[number];
/** The shape of the back end in plan: "square" (a transom, the default), "round" or "pointed" (a second bow). */
export const OBJECT_ENDS = ["square", "round", "pointed"] as const;
export type ObjectEnd = (typeof OBJECT_ENDS)[number];
/** A raised deck over one end, a storey over the main deck, with a cabin under it. */
export const OBJECT_RAISED = ["back", "front"] as const;
export type ObjectRaised = (typeof OBJECT_RAISED)[number];

/**
 * What a storey inside a decked body is for: "hold" stores (and, with no "berth" storey, the crew's berth and galley
 * beside them); "berth" the crew's quarters (a mess, a berth, a galley); "gun_deck" an open deck with a row of gun ports
 * along each side, a gun behind each (the ship kit's hull only; never the bottom storey, which lies under the water).
 */
export const OBJECT_STOREY_USES = ["hold", "berth", "gun_deck"] as const;
export type ObjectStoreyUse = (typeof OBJECT_STOREY_USES)[number];

/** One storey inside a decked body: 2.5 tiles, a deck to walk under the one above. */
export interface ObjectStorey {
  use: ObjectStoreyUse;
}

/**
 * The body. In a theme with the ship kit, a flat or deep body with no raised front, a length of 10, 12, 14 … (4 + 2n +
 * 4: the kit's bow, side sections and stern) and a beam the kit builds (8, or 10 with a flat strip between its halves)
 * is built from the kit's hull tiles: a square back is the kit's transom, a round or pointed back its bow turned aft;
 * any other body's sides are planked bands on 15° facets.
 */
export interface ObjectBody {
  /** Tiles, 3..60 (a 3-long dinghy up). */
  length: number;
  form: ObjectForm;
  /**
   * Full width in tiles, 1.5..16; default 0.36 (open), 0.34 (flat) or 0.27 (deep) of the length, on the kit's hull
   * the kit's beam nearest to that.
   */
  beam?: number;
  back?: ObjectEnd;
  /** The front end's shape in plan: "pointed" (the default), "round", or "square" (a punt's or a pram's square bow). */
  front?: ObjectEnd;
  /**
   * How high the side stands over the water to the main deck, tiles 0.25..3; default by form (open 0.3, flat 0.65,
   * deep 1.25). A stated freeboard builds a planked hull (the kit's hull has its own).
   */
  freeboard?: number;
  /**
   * How far the side's top rises from the waist to each end, tiles 0..3; default by form (open 0.3, flat 0.15, deep
   * 0.2). A stated sheer builds a planked hull.
   */
  sheer?: number;
  /**
   * Raised decks over the ends (each a cabin under it), default ["back"] on a decked body. A flat body has exactly
   * ["back"]; an open body none.
   */
  raised?: ObjectRaised[];
  /**
   * The storeys inside a deep body under its main deck, bottom up, 1..4 (default one: [{use: "hold"}]). The bottom
   * storey is the hold in the hull's bottom; each storey over it adds a wall storey (2.5 tall) to the hull, so a taller
   * hull is more storeys. The storey on the bottom's rim (the main deck of a one-storey hull, else the second storey)
   * stands at this level's floor; people board there. A flat body has one storey, its hold; an open body none.
   */
  storeys?: ObjectStorey[];
}

/**
 * The makers. "shell": the body (hull, rails, decks, the raised decks and their cabins); exactly one, it takes no
 * other field. "mast": an upright with its yards and sails at `at.along` (the nearest whole tile), `size.height` from
 * its deck to its head (unstated: 0.8 of a decked body's length, 0.65 of an open boat's or a raft's, less toward the
 * ends), sized from the body: its girth about a ninth of the beam, in stages thinning upward with a top at each
 * doubling (one stage under 8 tall, two under 16, else three), its yards 1 under 8 tall, 2 under 16, 3 under 30, else
 * 4, the lowest 1.4 x the beam and each above 0.72 of the one under it; `opts.sails`; over a flat body's open waist it
 * steps on the deck just forward of it. "spar": a bowsprit forward and up from the
 * front end, 0.3 of the length (the ship kit's own on its hull); no other field. "band": a rubbing strake round a
 * plank-banded shell at the deck line (none on the ship kit's hull); no other field. "bay_row": one station repeated
 * along both sides of the main deck from the back deck's break forward (`opts.bay`, `repeat`), a station skipped where
 * a mast, a hatch, a way across or another station stands. "fitting": one thing by `opts.fitting`, where it belongs;
 * or a thing by `opts.hint` (free words, matched by name to a piece of the theme's palettes, ranked as a custom
 * feature's matches are: a whole thing of a deck's size first) at
 * `at: { along, across?, deck? }`, facing `opts.facing`; the build says what it became (`object_part_made`). "row": a
 * thing (`opts.hint`) repeated along the side (`opts.side`: both, the default, left or right; `repeat` count and pitch),
 * facing out, `opts.place` "on" the rail (the default), "outside" it, or "over" it (lying across it, half outboard).
 * "house": a small house or shelter on the main deck at `at.along` (`at.across` off the centre line), `size` length,
 * width and height; `opts.walls` "walled" (a room with a door onto the deck, the default) or "open" (on corner posts),
 * `opts.roof` "roof" (the default), "canopy" or "none". "pole": a bare upright (a funnel, a flagpole) at `at.along` (`at.across` off the centre line),
 * `size.height`; no rig. A mast's `opts.rig`: "square" (yards across, the default), "fore_and_aft" (one slanted yard
 * along the body), "panel" (stiffened panel sails one over another) or "bare" (no yards); `opts.broken` breaks it at
 * that share of its height (a derelict body's masts break at about half). "line": a rope between two points, `from`
 * and `to` (shrouds, stays, a mooring line, a washing line, an anchor cable: one maker), each a point on another part
 * (`{ on, where }`: a mast's or a pole's foot, mid or top, a square-rigged mast's lowest yard end, the rail beside it;
 * a spar's end or foot: read from what that part's maker built) or a point in the object's frame
 * (`{ along, across?, height? }`, along -1..2 and across -30..30 so a point may lie off the object: a quay's bollard;
 * height on the object over the deck there, off it over the floor of the level it stands at, 0 resting on it); `opts.sag` (0..0.3 of the span, default 0.03),
 * `opts.side` both (mirrored across the centre line) or one side, `opts.hint` the rope's piece. Pieces turn only about
 * the upright, so a line keeps to its pieces' own slope: level ropes on a gentle run (sagging), a rope modelled on a
 * slope or a shroud's net near its slope (straight), uprights on a drop; an end fixed up a mast or a pole slides along
 * it to fit and the build says so. A run no piece reads along as one line, too short for any rope piece, or with none
 * in the theme, builds nothing and says why.
 */
export const OBJECT_MAKES = [
  "shell",
  "mast",
  "spar",
  "band",
  "bay_row",
  "fitting",
  "row",
  "house",
  "pole",
  "line",
] as const;
export type ObjectMake = (typeof OBJECT_MAKES)[number];
export const OBJECT_SAILS = ["furled", "set", "none"] as const;
export type ObjectSails = (typeof OBJECT_SAILS)[number];
/**
 * A bay row's station (a decked body): "guns" the ship kit's cannon on the kit's hull, muzzles out over the rail
 * (default 3 a side, 4 apart); "stores" a barrel, crate or coil against each rail (default as many as fit, 2.2 apart).
 * A part a maker builds nothing for (no piece in the theme, not the kit's hull, no free station) is reported by the
 * build as `object_part_unbuilt`, with why.
 */
export const OBJECT_BAYS = ["guns", "stores"] as const;
export type ObjectBay = (typeof OBJECT_BAYS)[number];
/**
 * A fitting, each where it belongs: "coils" belaying fittings round a mast's foot (`at: { on: <mast>, where: "foot" }`);
 * "helm" just aft of the raised back deck's break on it, else 2.5 from the back; "anchor" a pair hung at the bow;
 * "capstan" on the centre line between the back deck's break and the tallest mast (on the ship kit's hull); "lantern"
 * on the rail of a decked body, one each side at the back and one at the bow; "boat" a ship's boat in the longest
 * clear stretch of a deep body's waist, or with `opts.place` "outside" slung over the side on davits (`opts.side`
 * left or right); "thwarts" two seats across an open body; "oars" a pair each side of an open
 * body. Helm, anchor and capstan are the ship kit's pieces (none without it). Only "coils" takes `at`.
 */
export const OBJECT_FITTINGS = ["coils", "helm", "anchor", "capstan", "lantern", "boat", "thwarts", "oars"] as const;
export type ObjectFitting = (typeof OBJECT_FITTINGS)[number];

/** Which deck a part stands on: the main deck (the default), the raised deck at the back, or at the front. */
export const OBJECT_DECKS = ["main", "back", "front"] as const;
export type ObjectDeck = (typeof OBJECT_DECKS)[number];
export const OBJECT_RIGS = ["square", "fore_and_aft", "panel", "bare"] as const;
export type ObjectRig = (typeof OBJECT_RIGS)[number];
export const OBJECT_SIDES = ["both", "left", "right"] as const;
export const OBJECT_ROW_PLACES = ["on", "outside", "over"] as const;
export const OBJECT_FACINGS = ["forward", "aft", "out", "in"] as const;
export const OBJECT_HOUSE_WALLS = ["walled", "open"] as const;
export const OBJECT_HOUSE_ROOFS = ["roof", "canopy", "none"] as const;

/**
 * Where a part stands: a share along the body (0 back .. 1 front), `across` tiles off the centre line (+ left, looking
 * forward; a fitting by hint and a house), on a `deck`; or on another part.
 */
export type ObjectPlace = { along: number; across?: number; deck?: ObjectDeck } | { on: string; where: "foot" };
/** Where on another part a line is fixed (a mast's or pole's foot, mid or top; a yard's end; the rail beside it). */
export const OBJECT_WHERES = ["foot", "mid", "top", "end", "rim"] as const;
export type ObjectWhere = (typeof OBJECT_WHERES)[number];
/** One end of a line: a point on another part, or a point in the object's frame (it may lie off the object). */
export type ObjectLineEnd =
  | { on: string; where: ObjectWhere }
  | { along: number; across?: number; height?: number };

export interface ObjectPart {
  /** Unique within the object; other parts attach to it by this id. */
  id: string;
  make: ObjectMake;
  /**
   * A mast's or a pole's place (required, `along`); a house's (required, `along`, optionally `across`); a fitting by hint
   * (required: `along`, optionally `across` and `deck`); a "coils" fitting's (required, `on` a mast).
   */
  at?: ObjectPlace;
  /**
   * A mast's or a pole's height over its deck, tiles 3..60 (a pole's required, a mast's else its body's); a house's length, width (1..12) and height
   * (1.5..4, required all three). No other part takes a size.
   */
  size?: { height?: number; length?: number; width?: number };
  /** A bay row's or a row's stations per side and their spacing along the body: count 1..12, pitch 1..8 tiles. */
  repeat?: { count?: number; pitch?: number };
  /** A line's two ends (required both, a line only). */
  from?: ObjectLineEnd;
  to?: ObjectLineEnd;
  /**
   * Per maker: a mast's `sails` (default "furled"), `rig` and `broken`; a bay row's `bay` (required); a fitting's
   * `fitting` or `hint` (one of them, required) and `facing`; a row's `hint` (required), `side` and `place`; a house's
   * `walls` and `roof`.
   */
  opts?: {
    sails?: ObjectSails;
    bay?: ObjectBay;
    fitting?: ObjectFitting;
    /** Free words naming a stock piece (2..40 characters). */
    hint?: string;
    rig?: ObjectRig;
    /** The share of the mast's height it breaks at, 0.2..0.9. */
    broken?: number;
    side?: (typeof OBJECT_SIDES)[number];
    place?: (typeof OBJECT_ROW_PLACES)[number];
    facing?: (typeof OBJECT_FACINGS)[number];
    walls?: (typeof OBJECT_HOUSE_WALLS)[number];
    roof?: (typeof OBJECT_HOUSE_ROOFS)[number];
    /** A line's sag at its middle, a share of its span, 0..0.3. */
    sag?: number;
  };
}

// ───────────────────────────── structures (generator 2, additive 2026-11-20) ─────────────────────────────

/**
 * Roof strategies (one per roof layer). Built: "gable", "hip", "shed" (also lean-tos), "flat" (deck + parapet),
 * "skirt" (rings of slope round the top, a mansard or a skirt below the next layer), "stepped" (rings of steps),
 * "spire" (a tapering shell with flared bands and a finial; "cone" is its alias), "none". Accepted and reported
 * (`structure_invalid` warning) and built as "flat" until their strategy lands: "dome", "vault".
 */
export const ROOF_TYPES = ["gable", "flat", "none", "hip", "shed", "cone", "dome", "skirt", "stepped", "spire", "vault"] as const;
export type RoofType = (typeof ROOF_TYPES)[number];

/** Pieces attached to a building. Built today: "porch". The others are reported and skipped until they land. */
export const ATTACHMENT_TYPES = ["porch", "lean_to", "balcony", "outside_stairs"] as const;
export type AttachmentType = (typeof ATTACHMENT_TYPES)[number];

/**
 * A building or an enclosure. Buildings and yards are built from a STYLE PROFILE (data: storey height, wall courses,
 * window rhythm, roof defaults, door lights…) plus palette roles, so a cottage, a keep, a ruin, a desert house or a
 * modern block differ by data, not code. Every field below overrides the profile.
 */
export type Structure = Building | Enclosure;

export interface Building {
  id: ElementId;
  kind?: "building";
  name?: string;              // ≤ 80, shown in the room key
  key?: string;               // room-key label, unique plan-wide (like Area.key)
  theme?: ThemeId;
  /** Style profile id (e.g. "cottage", "keep", "ruin", "modern", "desert", "tower"); default "cottage". */
  style?: string;
  /**
   * Variety seed: choices the plan leaves open (door face, window offset, porch or not, chimney…) are drawn from the
   * style profile's ranges with this seed (default: from the plan seed and the id). Same seed, same building.
   */
  seed?: Seed;
  /**
   * Ground plan. Either `wings` (rectangles whose union is the footprint; each carries its own ridge) or `footprint`
   * (any cell shape). Pitched roofs need wings (or a rect footprint); other footprints get a flat roof (warning).
   */
  wings?: Array<{ x: number; y: number; w: number; h: number; ridge?: "ew" | "ns" }>;
  /**
   * State of the building: intact, weathered (worn, a few broken pieces, overgrown in places) or ruined (broken wall
   * tops, breaches, upper storeys partly gone, roof fallen in, rubble and growth at its foot, no lights, doorways
   * empty). Default: the style's (ruin is ruined). ramshackle (additive 2026-11-23, generator 5): standing and roofed
   * but patched, boarded and propped (a lean-to); generators 1 to 4 build it as weathered. Generator 5 reads this as
   * the building's stated condition (PLACE_CONDITIONS); upkeep words in its name, tags or notes still make an intact or
   * weathered one ramshackle, as they always did.
   */
  condition?: PlaceCondition;
  /** Generator 5: the building's stated light and wealth (see PLACE_LIGHTS); omitted = read from its words and quarter. */
  light?: PlaceLight;
  wealth?: PlaceWealth;
  /**
   * How overgrown a weathered or ruined building is (generator 3): none; light (a few vines and heaps at the foot);
   * medium (vines on about a fifth of the wall); heavy (vines and creepers climbing from the ground on a third to
   * half of the wall, bushes at the wall feet and inside, plants on the wall tops, trees in a roofless part). Default:
   * light for weathered, medium for ruined. Set heavy for overgrown, ivy-covered, reclaimed or abandoned places.
   */
  growth?: "none" | "light" | "medium" | "heavy";
  /**
   * Character: how the request's adjectives bend the form (any style). twisted (the shaft corkscrews storey by
   * storey), leaning (storeys step progressively one way), crooked (small random offsets, uneven storeys), top_heavy
   * (upper storeys wider), squat, slender. Overhangs are intended.
   */
  character?: Array<"twisted" | "leaning" | "crooked" | "top_heavy" | "squat" | "slender">;
  /** Shorthand for one wing (wings: [{x, y, w, h}]); ignored when wings, volumes or a footprint is given. */
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  footprint?: Shape;
  /** Number of storeys (1..12) or one entry per storey, ground first. Default 1. */
  storeys?: number | Storey[];
  /** Wall height of each storey above its floor, tiles (default from the style: 2 for a cottage, 3 for a block). */
  storeyHeight?: number;
  /**
   * Massing: boxes of their own height and roof. A volume without `on` stands on the ground (its ground storey
   * joins the building's ground storey); with `on` it stands on that volume's roof (a tower on a block, a rooftop
   * shed, a penthouse). When given, `volumes` replaces wings/footprint/storeys/roof at the top level.
   */
  volumes?: Volume[];
  /** Raised base under the building: a plinth, terrace or crag top, with a rim and steps or a ramp to each door. */
  plinth?: Plinth;
  /** Corner treatment of every storey: "chamfer" cuts each outer corner cell (an octagon-like plan). */
  corners?: "square" | "chamfer";
  roof?: Roof | "none";
  /** Doors, windows, arches on the outside walls, by face and position. */
  openings?: StructureOpening[];
  /** Automatic window rhythm on walls without openings of their own (default from the style). */
  windows?: "none" | "sparse" | "regular" | "dense";
  /** Chimney breasts in the wall line: a face and a position along it. */
  chimneys?: Array<{ side: Side; position?: number }>;
  attachments?: Attachment[];
  /** Roof furniture slots (defaults from the style): dormers, a clutter field on flat roofs, a mast, finials. */
  roofFurniture?: { dormers?: boolean; clutter?: number; mast?: boolean; finial?: boolean; hut?: boolean };
  /**
   * The face toward the street, road or square: the door (when none is given), a shopfront and the entrance lights
   * go there. Default: a face the seed picks.
   */
  front?: Side;
  /**
   * What the building is for (shop, apartments, office, warehouse, garage, townhouse, tavern, workshop, civic …): an
   * open word the style maps to weights for massing, roof, elevation and material. Default: the style's mix.
   */
  use?: string;
  /** Ground storey on the front face as a shopfront: wide glazing and a sign band (default from the style). */
  shopfront?: boolean;
  /** Light anchors (defaults from the style): lit windows ("warm", "glow" coloured, or "none"), door lights, entrance strips. */
  lighting?: { windows?: "none" | "warm" | "glow"; colour?: string; doors?: boolean; strips?: boolean };
  notes?: string;
  readAloud?: string;
  encounter?: string;
  tags?: string[];
}

export interface Storey {
  /** Wall style of this storey (default from the style profile); "none" = posts only / open. */
  walls?: WallStyle | "none";
  /** Ground storey only: a lower course of another style (stone footing under timber); "none" = no footing. */
  footing?: WallStyle | "none";
  /** Floor of this storey (default from the style profile / theme). */
  floor?: Material;
  windows?: "none" | "sparse" | "regular" | "dense";
  /** Cells this storey steps in on every side from the one below (0..2; default 0). Stepping out is reserved. */
  inset?: number;
  /** Wall height of this storey (tiles; default the building's / volume's storeyHeight). */
  height?: number;
  /** What covers the ring a set-in leaves: "skirt" (a ring of roof slope), "plain" ledge, "crenellated" ledge. */
  seam?: "skirt" | "plain" | "crenellated";
}

/** One box of a building's massing. */
export interface Volume {
  /** Short local id (unique within the building), e.g. "main", "tower". */
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Stand on this volume's roof (its cells must lie on that volume's top). */
  on?: string;
  storeys?: number | Storey[];
  storeyHeight?: number;
  corners?: "square" | "chamfer";
  roof?: Roof | "none";
  /** Ridge of a pitched roof (default along the longer side). */
  ridge?: "ew" | "ns";
}

/** A raised base. Its top is the building's ground floor; its sides are built from the face material's cliff roles. */
export interface Plinth {
  /** Tiles above the ground (0.5..6). */
  height: number;
  /** Cells of base around the footprint (1..4, default 1). */
  margin?: number;
  /** Faces the base reaches out from (default all four); a stoop on a terrace reaches out on the street face only. */
  sides?: Side[];
  /** Floor material of the base top; its cliff/fill roles build the sides (default from the style). */
  face?: Material;
  /** Rim on the base edge: a wall style, or "none" (default from the style). */
  rim?: WallStyle | "none";
  /** Way up to each door: "steps" (default) or "none". */
  approach?: "steps" | "none";
}

export interface Roof {
  /** The first (or only) layer's strategy. */
  type: RoofType;
  /**
   * Further layers stacked on this one, bottom to top: a skirt or stepped layer leaves a flat top the next layer
   * stands on (e.g. [{type:"skirt"}, {type:"spire"}] for a tower). The first layer is this Roof itself.
   */
  layers?: RoofLayer[];
  /** skirt / stepped: courses (rings) of the layer (default 1). spire: flared bands (default 1). */
  courses?: number;
  /** shed: the low side (default S). */
  low?: Side;
  /** Ridge direction for pitched roofs (default: along each wing's longer side). */
  ridge?: "ew" | "ns";
  /** Roof kit (palette roles roof.<style>.*), e.g. "slate", "thatch", "shingle"; default from the style profile. */
  style?: string;
  /** Attic deck on the top storey's walls (the pitched roof sits on it). Default from the style profile. */
  deck?: boolean;
  /** 0..0.6: fraction of roof pieces built broken (ruins). Default 0: an intact, continuous roof. */
  broken?: number;
  /** Flat roofs: parapet wall style (default from the style profile); "none" = no parapet. */
  parapet?: WallStyle | "none";
}

/** One stacked roof layer (see Roof.layers). */
export interface RoofLayer {
  type: RoofType;
  style?: string;
  ridge?: "ew" | "ns";
  courses?: number;
  low?: Side;
  parapet?: WallStyle | "none";
}

export interface StructureOpening {
  kind: OpeningKind;
  /** Outside face of the building. */
  side: Side;
  /** 0..1 along that face's longest straight run (default 0.5). */
  position?: number;
  /** 0 = ground storey (default). */
  storey?: number;
  width?: 1 | 2 | 3;
}

export interface Attachment {
  type: AttachmentType;
  side: Side;
  /** 0..1 along that face (default 0.5). */
  position?: number;
  /** Cells along the face (1..8, default 3). */
  width?: number;
  /** Cells out from the face (1..3, default 2). */
  depth?: number;
  floor?: Material;
  /** Porch roof: "flat" (default) or "none". */
  roof?: "flat" | "none";
}

/** A yard: floor, a fence or wall around it, and gates. Dressing of other areas stays out of it. */
export interface Enclosure {
  id: ElementId;
  kind: "enclosure";
  name?: string;
  key?: string;
  theme?: ThemeId;
  /** Yard cells: rect or orthogonal polygon. */
  shape: Shape;
  /** Fence / wall style (default "fence"); "none" = an open yard. */
  wall?: WallStyle | "none";
  gates?: Array<{ side: Side; position?: number; width?: 1 | 2 | 3 }>;
  /** Yard floor (default: keep the ground). */
  floor?: Material;
  notes?: string;
}

/**
 * A placement. Generator 8: of one of the plan's assemblies (`assembly`), built as its pieces at this cell. Reserved:
 * of an imported slab (`stampId`, a key into ProjectFile.stamps; its assets are opaque, never reverse-compiled; not
 * built yet). Exactly one of `assembly` and `stampId`.
 */
export interface StampRef {
  id: ElementId;
  /** Reserved: key into ProjectFile.stamps. */
  stampId?: string;
  /** Generator 8: the id of an entry of MapPlan.assemblies. */
  assembly?: ElementId;
  /**
   * An assembly: the cell under its origin (the middle of its footprint, on its base). A stamp: the cell of its
   * footprint's top-left (after rotation).
   */
  at: Vec2;
  /** Quarter turn, clockwise seen from above. An assembly mounted on a wall face takes its turn from the face. */
  rot: Rotation;
  /**
   * Generator 8, assemblies: the origin moved by less than a tile, tiles east (dx) and north (dz), -0.99..0.99. For an
   * assembly that holds a tile, the moved origin then goes to the half-tile grid, and down to the quarter-tile grid in
   * y, so its tiles stand on the game's grid as designed (the build reports the move).
   */
  shift?: readonly [dx: number, dz: number];
  /**
   * Vertical offset of the base above where the mount puts it (tiles, multiple of 0.25). Generator 9: a lifted assembly is
   * meant to hang, so nothing under it is a note, not a warning.
   */
  lift?: Height;
  /** Generator 8, assemblies: how it sits. Default { to: "ground" }. */
  on?: AssemblyMount;
  /**
   * Generator 8, assemblies: the space it takes. Default "solid"; from generator 9 measured: people go wherever its pieces
   * leave room, and nothing else is placed where they do not.
   */
  claim?: AssemblyClaim;
  name?: string;
  description?: string;
  /** Cells (stamp-local, before rotation) the user marked as connection points (entrances). */
  connections?: Array<{ at: Vec2; side: Side; label?: string }>;
  notes?: string;
}

/**
 * Where an assembly's base is. ground: the floor top of the cell `at` (inside a room, on a street or on open ground).
 * roof: the top of that building's highest roof deck or flat roof. face: hung on the wall on side `side` of the cell
 * `at`, its back (its own +z side) against the wall's outer face, `height` tiles above the cell's floor (default 0).
 */
export type AssemblyMount =
  | { to: "ground" }
  | { to: "roof"; building: ElementId }
  | { to: "face"; side: Side; height?: Height };

/**
 * The space a placed assembly takes on the plan grid (the cells its pieces cover, a cell counted when a quarter of it
 * is covered). solid: those cells block walking and dressing. none: small decoration that never blocks.
 */
export const ASSEMBLY_CLAIMS = ["solid", "none"] as const;
export type AssemblyClaim = (typeof ASSEMBLY_CLAIMS)[number];

/** A point or a step in an assembly's frame: tiles, x east, y up, z north. */
export type Tiles3 = readonly [x: number, y: number, z: number];
/** A point on the ground of an assembly's frame: tiles, x east, z north. */
export type TilesXZ = readonly [x: number, z: number];

/**
 * Generator 8: a thing built from the game's pieces by the plan's author, defined once and placed by `StampRef`s.
 * Its frame: x east, y up, z north, tiles; the origin on the ground at the middle of its footprint; its front faces
 * south (-z) before a placement turns it. A piece stands with its collider footprint's centre at `at` and its bottom
 * at `at[1]`, turned `turn` degrees clockwise seen from above (a multiple of 15; a tile's a multiple of 90, see
 * AssemblyPart). Every placement builds the same pieces.
 */
export interface Assembly {
  /** Plan-wide unique, like every element id. */
  id: ElementId;
  /** ≤ 60 characters. */
  name: string;
  /** What it should measure, tiles (west-east, north-south, tall, as CompileEstimate reports); the scale check compares. */
  meant?: { we?: number; ns?: number; tall?: number };
  /**
   * The pieces it uses: a key /^[a-z][a-z0-9_]{0,23}$/ the parts name → a full uuid, whose snapshot is in
   * MapPlan.pieces (one table for the whole plan, so a piece used by many designs is stored once). ≤ 64 entries.
   */
  pieces: Record<string, string>;
  /** ≤ PLAN_LIMITS.partsPerAssembly written parts (nested parts counted); expands to ≤ piecesPerAssembly pieces. */
  parts: AssemblyPart[];
  /**
   * Floors other pieces stand on, in its frame: x0 < x1, z0 < z1, y the top. ≤ 8. Generator 9: the build measures whether
   * people can stand on them and get there, and says so. A sweep's `floors` count without being written here.
   */
  decks?: Array<{ x0: number; z0: number; x1: number; z1: number; y: number }>;
  /**
   * Generator 9: ways people go that the pieces' sizes do not show, from one standing place to another, in its frame. ≤ 8.
   * A rise over 0.55 is a climb: there is something to hold all the way up, and room beside it. Any piece within reach counts as
   * something to hold, so the result names it. A level way passes through at most three pieces, each at least 0.8 wide and tall
   * enough to be a doorway by itself (from the feet to 1.5 above them or more): they are taken to open or to have an opening,
   * and the result names them. Elsewhere a floor lies within 0.55 of the way, with gaps of at most 0.5. A way that breaks any of
   * this fails. A design placed inside another with `use` brings its decks and ways along.
   */
  ways?: Array<{ from: Tiles3; to: Tiles3 }>;
  notes?: string;
}

/**
 * One piece of the catalog as the assembly was written with it: everything the build needs, so the plan never needs
 * the catalog (compiler.ts dependency rule). The author writes only an id (or an 8+ hex digit prefix of it); the app
 * fills the rest from the user's catalog and its measured piece facts when the assembly is written.
 */
export interface AssemblyPiece {
  /** Full uuid, lower case. */
  id: string;
  name: string;
  /**
   * As the game's index lists it. tile: drawn with its footprint's min corner on a half-tile grid across and a
   * quarter-tile grid up, at quarter turns only; prop: drawn where it is stored, turned in 15° steps about its centre.
   */
  kind: "tile" | "prop";
  /** Collider size at turn 0, tiles (x east-west, y up, z north-south). */
  size: { x: number; y: number; z: number };
  originAt: "minCorner" | "center" | "other";
  boundsCenter: { x: number; y: number; z: number };
  /** The drawn mesh's box relative to the footprint centre at the collider's bottom, when measured. */
  visible?: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
  /**
   * Where the drawn shape really starts and ends, when measured (piece shape facts, read from the mesh's own vertices,
   * exact to the mesh): for each side at turn 0 (N, E, S, W), the mesh's lowest and highest point within 0.05 of that
   * end and its extent across it; and the rise per tile along the piece's length when its mesh slopes. Helpers chain
   * pieces on these, and core's joint checks measure the gap between chained neighbours from them, not from boxes.
   */
  ends?: { N?: PieceEnd; E?: PieceEnd; S?: PieceEnd; W?: PieceEnd; slope?: number };
  /** The piece family (kit) it belongs to, as the measured kit table names it; absent when none. */
  kit?: string;
  /** Fallback descriptor: shape class, colour family and a few words, to find a replacement when it is missing. */
  like?: string[];
}

/**
 * A kit's measured facts (the measuring pass, the same for every family; palette/measured.ts MeasuredKit for the
 * bundled kits): its module (the common visible heights, widths and rises of its pieces); `low` when it is lower than
 * its family's main kit (no course joint is measured on it); `leaf` when its surfaces are leaves set in an opening
 * (no seam to close); and, per joint shape, the fits that close such a joint, best first. A fit is listed only when
 * the measured fit test passes where the game draws it (the joint piece, a tile, laid at the neighbouring grid point
 * where it closes best; its rim within 0.02 of the face it closes; a cap covering at least 0.6 of the run end it
 * closes), never by a look. `surfaces` lists, per shape, the kit's surface pieces, so a lookup answers as
 * palette/kits.ts does: the fits; none (`[]`); not a seam to close (`null`: `leaf`, or `low` for a course); not
 * measured (`undefined`: a piece not listed for that shape). The plan holds only the fits and surfaces of pieces its
 * assemblies use.
 */
export type KitJointShape = "straight" | "inner" | "outer" | "curve" | "end";

export interface KitSnapshot {
  /** Visible measured sizes; a tile's pitch on the grid is its collider size (AssemblyPiece.size). */
  module: { heights: number[]; widths: number[]; rises?: number[] };
  low?: boolean;
  leaf?: boolean;
  /** Per shape, the kit's surface pieces (full uuids, lower case); a piece not listed is not measured for it. */
  surfaces: Partial<Record<KitJointShape, string[]>>;
  joints: Partial<Record<KitJointShape, KitJointFit[]>>;
}

/**
 * One measured fit (palette/measured.ts MeasuredJointFit without its off-grid reference values): the joint piece, the
 * surface piece it closes on, its quarter turn relative to the surface at turn 0, its offset (its collider's footprint
 * centre and bottom less the surface's, at the surface's turn 0, tiles, on the game's grid with the surface's corner on
 * it), its signed gap there (a course: positive proud, negative set back; a cap: its face off the run's end, negative
 * sunk into the run), how far it is sunk into the surface, and for a cap the run end it closes and, for a corner cap,
 * the run ends ("<piece>:<side>") its side faces meet. `piece`, `on` and the piece ids in `meets` are full uuids, lower
 * case.
 */
export interface KitJointFit {
  piece: string;
  on: string;
  turn: 0 | 90 | 180 | 270;
  offset: readonly [x: number, y: number, z: number];
  gap: number;
  sunk: number;
  end?: "N" | "E" | "S" | "W";
  meets?: Partial<Record<"N" | "E" | "S" | "W", string[]>>;
}

/** One end of a piece's drawn shape: heights (tiles above the collider's bottom) and the extent across, at turn 0. */
export interface PieceEnd { lo: number; hi: number; across: readonly [from: number, to: number] }

/** Fields every part may carry. */
export interface AssemblyPartCommon {
  /** /^[a-z][a-z0-9_]{0,31}$/, unique within the assembly: lets an edit address the part. */
  id?: string;
  /** Fine detail: its pieces are thinned first when a budget is exceeded. */
  detail?: boolean;
  /** A surface meant to have gaps (a railing, a screen of bars, a ruin): the seam checks skip it. */
  open?: boolean;
  /**
   * What the part's pieces must do, for the joint closer and the connection and seam checks:
   * surface: one continuous face (neighbours closed, every joint, straight or curved, horizontal or vertical);
   * member: one body end to end (each piece's real surface meets the next);
   * part: one touching group attached to the rest of the assembly;
   * rests: dressing that counts as attached when it rests on something (the support check);
   * apart: meant to stand free (loose cargo, rubble, a thing hanging free on purpose): no connection check.
   * Default by operator: revolve, loft, sweep, a closed ring, stack with height → surface; along, run with length → member;
   * grid → rests; anything else → part. `open` keeps a surface's or member's connection checks but skips its seams.
   */
  role?: "surface" | "member" | "part" | "rests" | "apart";
  /** For the author; never built. ≤ 200 characters. */
  note?: string;
}

/**
 * Small seeded imperfection: shifts (tiles, ≤ 0.25), turns (degrees, a multiple of 15, ≤ 45), skips (share, ≤ 0.3).
 * Shifts and turns move props only; a varied part's tiles keep their places. Skips apply to both.
 */
export interface AssemblyVary { shift?: number; turn?: number; skip?: number }

/** One piece. */
export interface AssemblyPieceAt extends AssemblyPartCommon { piece: string; at: Tiles3; turn?: number }
/**
 * Copies 0..n-1 moved by `step` each; with `length` (tiles along the step) the copies fill it, the last flush (tiles:
 * fitted to their module first, `01-design.md` §1.6 rule 1). A run
 * whose copies would not touch (a step longer than a copy's measured extent along it, end to end, less the joint overlap) is built
 * with the step shortened to keep them joined, and the result says so, unless the part is `apart`.
 */
export interface AssemblyRun extends AssemblyPartCommon {
  op: "run"; step: Tiles3; count?: number; length?: number; vary?: AssemblyVary; parts: AssemblyPart[];
}
/**
 * Copies straight up by `rise`; with `height` they fill it, the last course flush with the top (tiles: fitted to their
 * module first, `01-design.md` §1.6 rule 1).
 */
export interface AssemblyStack extends AssemblyPartCommon {
  op: "stack"; rise: number; count?: number; height?: number; parts: AssemblyPart[];
}
/** counts[0] copies along x by step[0] times counts[1] along z by step[1]. */
export interface AssemblyGrid extends AssemblyPartCommon {
  op: "grid"; step: TilesXZ; counts: readonly [nx: number, nz: number]; vary?: AssemblyVary; parts: AssemblyPart[];
}
/**
 * Copies about the vertical line through `centre`, `every` degrees apart (a multiple of 15) or `count` round; each
 * copy moved round and turned (face out, in, along the circle) or only moved (keep). closed: the count is raised until
 * neighbours overlap.
 */
export interface AssemblyRing extends AssemblyPartCommon {
  op: "ring";
  /** Generator 9: three numbers with `axis`, two without; anything else is refused. */
  centre: TilesXZ | Tiles3;
  /**
   * Generator 9: copies round the level line through `centre` along x or z; the first stands where the parts are written, the
   * next the way AssemblyArc counts. `every` may be any angle. An `along` or `sweep` directly in the ring has its path carried
   * round and is laid again there; any other part is moved round without turning, since pieces cannot tilt. Refused with it:
   * `face`, `closed`, and `cuts`, `floors` or `stretch` on a sweep in it.
   */
  axis?: "x" | "z";
  count?: number; every?: number; face?: "out" | "in" | "along" | "keep"; closed?: boolean; parts: AssemblyPart[];
}
/** The parts and a copy reflected across x = line (axis "x") or z = line (axis "z"), turned to point the reflected way. */
export interface AssemblyMirror extends AssemblyPartCommon {
  op: "mirror"; axis: "x" | "z"; line: number; pieceAxis?: "x" | "z"; parts: AssemblyPart[];
}
/** The parts in their own frame, turned about its origin and moved to `at`. */
export interface AssemblyGroup extends AssemblyPartCommon {
  op: "group"; at?: Tiles3; turn?: number; parts: AssemblyPart[];
}
/** Another assembly of the plan, turned and moved like a group (depth ≤ PLAN_LIMITS.assemblyDepth, no cycles). */
export interface AssemblyUse extends AssemblyPartCommon { op: "use"; assembly: ElementId; at?: Tiles3; turn?: number }
/**
 * Generator 9: a circle or an arc as a path, in degrees from `from` up to `to` (default 0 and 360; `to` is above `from` and
 * at most 360 more; across the start write 300 to 420). A full circle closes on itself. axis "y": level, 0 east, 90 north.
 * axis "z": upright, facing south: 0 east, 90 the top, 180 west. axis "x": upright, facing east: 0 north, 90 the top, 180 south.
 */
export interface AssemblyArc { centre: Tiles3; radius: number; axis: "x" | "y" | "z"; from?: number; to?: number }
/**
 * One piece (or, where the path rises, `slope`) end to end along a path: points [x, z] at height `y`, or [x, y, z]
 * where it rises or falls. 15° facets, overlapping joints, the end flush. Pieces cannot tilt, so a rising stretch is
 * built from the `slope` piece along its own measured slope where it matches within 5°, else from level pieces
 * stepped so each overlaps the one below by the joint overlap; the result says which. `sink`: how far each end goes
 * into what it meets (tiles, default the joint overlap). Generator 9: an upright stretch is built too, and each piece of a
 * rising one stands as far on as still overlaps the one before.
 */
export interface AssemblyAlong extends AssemblyPartCommon {
  op: "along";
  /** Generator 9: or up to 4 pieces: at each place the one that makes the thinnest line at the slope there; then no `slope`. */
  piece: string | string[];
  slope?: string;
  /** Generator 9: or an arc; then no `y` or `closed`. */
  path: Array<TilesXZ | Tiles3> | AssemblyArc;
  y?: number; closed?: boolean;
  /** Generator 9: one smooth curve through three or more points, instead of straight stretches. */
  smooth?: boolean;
  face?: "out" | "in" | "along"; sink?: number; vary?: AssemblyVary;
}
/**
 * Generator 9: a round hollow body with a closed skin round a path in any direction, built in level courses. Props only.
 */
export interface AssemblySweep extends AssemblyPartCommon {
  op: "sweep";
  /** Or up to 4 pieces: at each place the biggest that suits the thickness there. */
  piece: string | string[];
  /** One point alone makes a ball. An arc has no `closed`. */
  path: Tiles3[] | AssemblyArc;
  /** As in along. */
  closed?: boolean; smooth?: boolean;
  /**
   * From the path to the outside of the skin, tiles, 0.1..40. A list changes it along the path: as many numbers as points, one at
   * each; any other count, and on an arc, spread evenly by length from start to end. A closed path comes back to the first number.
   * The skin is one piece thick, inward: the piece's shorter side at the flanks, its height at the top and the bottom.
   */
  radius: number | number[];
  /**
   * Wider or narrower round the path along x, y and z, 0.2..5 each, default [1, 1, 1]: distances from the path are divided by
   * these before they are compared with the radius, so 0.4 for y makes a low body. In the part's frame, before any turn.
   */
  stretch?: Tiles3;
  /** Ends without a skin. Default: both closed, flat and square to the path. Refused on a closed path and a single point. */
  openEnds?: "start" | "end" | "both";
  /**
   * Boxes cut out of the skin, two opposite corners each, in the part's frame (turned and moved with the part). ≤ 8. No piece
   * of the skin reaches into one: a piece that would is moved out of it or left out.
   */
  cuts?: Array<{ from: Tiles3; to: Tiles3 }>;
  /**
   * Level floors cut to fit the inside, y the height of the top. ≤ 4. A floor that lies in the bottom skin takes its place there.
   * A cut that starts below a floor's top and ends above it goes through, unless it also opens the skin beside the floor and
   * starts no more than 0.5 below that top: then it is a way in and leaves the floor whole. A cut that starts below the body counts
   * from the body's lowest point.
   */
  floors?: Array<{ y: number; piece: string }>;
}
/**
 * A round surface from rings of one piece, course on course, seams closed by construction: shape dome, bowl, cone
 * (radius at the bottom, `topRadius` at the top, default 0) or cylinder, of `radius` and `height`; or a `profile` of
 * [radius, height] points, bottom first. face out (default) or in. cap: a piece on the top; band: a piece laid round
 * every course joint.
 */
export interface AssemblyRevolve extends AssemblyPartCommon {
  op: "revolve"; piece: string; centre: TilesXZ; base?: number;
  shape?: "dome" | "bowl" | "cone" | "cylinder"; radius?: number; height?: number; topRadius?: number;
  profile?: ReadonlyArray<readonly [radius: number, height: number]>;
  face?: "out" | "in"; cap?: string; band?: string;
}
/**
 * A closed outline built up in courses, seams closed by construction: the outline is a rounded rectangle (ns, we,
 * corner radius) centred at `at`, or any polygon `points` (≤ 32, [x, z]) with its corners rounded by `corner`; one
 * course per entry of `courses` (its inset from the outline, tiles, bottom first; a growing inset leans the face in,
 * a shrinking one out); the side piece along every course (corner: another piece for the rounded corners), top: a
 * piece laid over the last course, band: a piece laid round every course joint, corners included.
 */
export interface AssemblyLoft extends AssemblyPartCommon {
  op: "loft"; piece: string; corner?: string; top?: string; band?: string; at?: TilesXZ; base?: number;
  outline: { ns: number; we: number; corner?: number } | { points: TilesXZ[]; corner?: number };
  courses: number[];
}

/**
 * Tiles and props in every part: the game draws a tile with its footprint's min corner on a half-tile grid across
 * (x, z) and a quarter-tile grid up (y), at quarter turns only, and a prop exactly where it is stored, turned in 15°
 * steps. So a part lays a tile only at a quarter turn (one that would turn it otherwise is `assembly_invalid`), steps,
 * overlaps and sinks it only in grid steps, and stores it at the grid point that closes its joint, else the nearest;
 * props keep every fraction. revolve lays props only. The write result lists the tiles moved.
 */
export type AssemblyPart =
  | AssemblyPieceAt | AssemblyRun | AssemblyStack | AssemblyGrid | AssemblyRing | AssemblyMirror | AssemblyGroup
  | AssemblyUse | AssemblyAlong | AssemblySweep | AssemblyRevolve | AssemblyLoft;

/** Vertical connection between two levels. */
export interface LevelLink {
  id: ElementId;
  kind: LinkKind;
  /** Lower end. For stairs/ramp: first cell of the run on the lower level. */
  from: { level: LevelId; at: Vec2 };
  /**
   * Upper end. `at` may be omitted for stairs/ramp/ladder/spiral_stairs/trapdoor/pit_drop and is then computed
   * (§2.6). If given it must equal the computed cell or validation fails with the expected value in the hint.
   */
  to: { level: LevelId; at?: Vec2 };
  /** Direction of ascent along the run (stairs/ramp). Default "N". */
  dir?: Side;
  width?: 1 | 2;
  label?: string;
  notes?: string;
}

export interface Label {
  id: ElementId;
  text: string;            // ≤ 60 chars; 2D only, never compiled
  at: Vec2;
  size?: "s" | "m" | "l";
}

export interface MapPlan {
  schema: typeof PLAN_SCHEMA;
  generator: GeneratorVersion;
  id: string;              // uuid v4, assigned by app on creation
  title: string;           // ≤ 80
  summary?: string;        // ≤ 1000
  kind: MapKind;
  /** Root seed; element seeds default to hash(rootSeed, elementId) (§2.7). */
  seed: Seed;
  theme: ThemeId;          // map default theme
  levels: Level[];         // 1..8
  /** Level where the party enters (UI orders tabs from here; elevationIndex 0). Default: lowest |elevation|. */
  entryLevel?: LevelId;
  links: LevelLink[];      // ≤ 64
  /** Generator 8: things built from the game's pieces, placed by Level.stamps. ≤ PLAN_LIMITS.assemblies. */
  assemblies?: Assembly[];
  /**
   * Generator 8: the snapshot of every piece an assembly names, and of every joint piece of the kits in `kits`, by full
   * uuid (the app writes it; the author never does). Pieces nothing needs any more are dropped when the plan is stored.
   */
  pieces?: Record<string, AssemblyPiece>;
  /**
   * Generator 8: the kit facts of every kit an assembly's pieces belong to, as measured on the machine that wrote it
   * (the app writes it): so the joint closer works for any kit, measured once, and the build never reads a cache.
   * Each holds only the fits and surfaces of pieces the plan's assemblies use.
   */
  kits?: Record<string, KitSnapshot>;
  /** Generator 9: pieces of the GM's install that no bundled palette names, each laid beside a relative one does. */
  relatives?: Record<string, {
    of: string;                                  // the palette piece whose entries it copies
    name: string;
    size: { x: number; y: number; z: number };
    originAt: "minCorner" | "center" | "other";
    boundsCenter: { x: number; y: number; z: number };
  }>;
  notes?: string;          // ≤ 4000
}

// ───────────────────────────── validation results ─────────────────────────────

export type Severity = "error" | "warning" | "info";

/** Stable machine-readable codes; messages are for humans/model. Extend only by appending. */
export type PlanIssueCode =
  | "schema"                  // structural/type error (from Zod)
  | "id_format" | "id_duplicate" | "ref_unknown"
  | "bounds_exceeded"         // element outside level bounds / size limits
  | "limit_exceeded"          // count limits
  | "height_step"             // not a multiple of 0.25
  | "level_order"             // duplicate elevation
  | "shape_invalid"           // degenerate polygon, non axis-aligned path, mask too big…
  | "opening_no_boundary"     // `between` areas don't share an edge / `at` edge not on a wall
  | "opening_overlap"
  | "link_mismatch"           // link endpoints not consistent (expected cell in hint)
  | "link_blocked"            // link cells not open / collide
  | "feature_blocked"         // feature footprint on non-open cell or crosses a wall
  | "feature_overlap"
  | "area_empty"              // shape rasterizes to 0 cells (or fully overridden)
  | "area_disconnected"       // area cells not 4-connected
  | "unreachable"             // area not reachable from any other area/outside (warning)
  | "theme_unknown"
  | "custom_unresolved"
  | "key_duplicate"
  | "stamp_unsupported"       // reserved field used by a v1 build
  // playability (walkability on the resolved grid; also emitted by the compiler verify stage)
  | "opening_blocked"         // a door/archway has no walkable approach cell on a side it serves
  | "opening_dead_end"        // a door opens into rock / air / off the map (not marked as an exit)
  | "reachable_secret_only"   // an area is reachable only through a secret door (info)
  | "link_approach_blocked"   // stairs/ladder have no free cell at the foot or on the landing
  | "link_run_blocked"        // a stair/ramp run crosses a wall or doorway
  | "passage_blocked"         // furniture plugs a corridor
  | "feature_not_at_wall"     // shelf/wardrobe-type feature not touching any wall
  | "seat_detached"           // chair/stool/bench near a table but not touching it
  | "area_sealed"             // an area has no opening, passage or link at all
  | "route_dead_end"          // a route corridor never opens into its destination
  | "no_effect"               // an element changes nothing (terrain op on rock, zone floorHeight…); warning with the fix
  | "bridge_unanchored"       // a bridge does not reach walkable floor at both ends
  | "stairs_invalid"          // a stairs op is not on one row/column, or rises more than 1 tile per cell
  | "water_level"             // dry floor lies below the level's water surface (TaleSpire's water plane would flood it)
  | "structure_invalid"       // a building or enclosure that cannot be built as written (overlap, no face, door onto nothing…)
  | "line_unanchored"         // an overhead line has no wall or free post cell at one end (dropped), or is not straight
  | "opening_no_floor_below"  // a floor_opening with solid rock, void or no floor under it on the level below (generator 3)
  | "feature_moved"           // a feature was moved to where it belongs (a vehicle on a pavement or across a road → the kerb lane); info
  | "object_invalid"          // a composed object that cannot be built as written (a part with a field its maker does not take, attached to nothing, off the map…)
  | "object_part_unbuilt"     // a part of a composed object its maker built nothing for, or less than it asked (no piece in the theme, no room for it…); warning with why
  | "object_overlaps_structure" // a composed object's pieces rise through a floor of the map that is not its own (a bridge, a walkway over the hull)
  | "object_part_made"        // what a composed object's part by hint became: the piece's name, its size and which way it faces; info
  | "assembly_invalid"        // generator 8: an assembly that cannot be expanded (unknown piece key, a turn off the 15° grid, a tile turned off a quarter turn, a cycle, over its limits); error
  | "assembly_unplaced"       // an assembly no placement uses; info
  | "assembly_overlaps"       // a solid placement over a road carriageway, a stair run, a structure, an object or another solid placement; warning; generator 9: any claim but none that blocks a road, stair or link, stands over a wall, or runs through another placement
  | "assembly_mount_invalid"  // a roof mount on a building without a roof deck, a face mount on a cell side with no wall; error
  | "assembly_piece_missing"; // a piece the user's catalog lacks (the build drops it), with its fallback words; warning

export interface PlanIssue {
  severity: Severity;
  code: PlanIssueCode;
  message: string;
  /** JSON-pointer-ish path into the plan, e.g. "/levels/0/areas/3/shape/w". */
  path?: string;
  elementId?: ElementId;
  levelId?: LevelId;
  cell?: Vec2;
  /** Concrete corrective suggestion for the model, e.g. "to.at should be [12,4]". */
  hint?: string;
}

export interface ValidationResult {
  ok: boolean;             // no "error" issues
  issues: PlanIssue[];
}

/**
 * TaleSpire build facts the resolver needs (docs/talespire-slab-format.md, docs/talespire-assets.md §5).
 * level.elevation is the BOTTOM of the level's floor tiles; walkable floor top = elevation + floorThickness.
 * Stairs/ramps: run length (cells) = ceil(rise / stairRisePerCell); rise = Δ elevation between the two levels.
 */
export const BUILD_CONSTANTS = {
  floorThickness: 0.5,
  storeyHeight: 2.5,       // recommended elevation step between stacked levels
  wallHeight: 2,           // default Level.wallHeight
  stairRisePerCell: 1,
  verticalSnap: 0.25,
} as const;

/** Hard limits (also enforced by Zod). */
export const PLAN_LIMITS = {
  levels: 8,
  levelSide: 320,
  /** Cells of all levels together (sum of bounds w × h): 8 levels of 160 × 160, so a large level means fewer levels. */
  totalCells: 204800,
  areasPerLevel: 200,
  openingsPerLevel: 400,
  wallRunsPerLevel: 200,
  featuresPerLevel: 2000,
  terrainOpsPerLevel: 64,
  labelsPerLevel: 200,
  structuresPerLevel: 32,
  objectsPerLevel: 6,
  partsPerObject: 40,
  /** Generator 8. */
  assemblies: 32,
  partsPerAssembly: 160,
  piecesPerAssembly: 1024,
  assemblyDepth: 3,
  /** Every placement on a level, the ones districts make included. */
  stampsPerLevel: 400,
  /** Pieces of all assembly placements on the map; their own budget, apart from the recipes' per-level cap. */
  assemblyPiecesPerMap: 12000,
  /** MapPlan.assemblies, pieces and kits together, as JSON; planJsonBytes keeps holding the rest of the plan. */
  assembliesJsonBytes: 512 * 1024,
  links: 64,
  polygonPoints: 64,
  maskSide: 64,
  generatedFeaturesPerLevel: 6000,
  planJsonBytes: 512 * 1024,
  minHeight: -4,
  maxHeight: 8,
} as const;

// ───────────────────────────── design brief (UX §5.1; lives in the project, not in the plan) ─────────────────────────────

export type BriefSource = "ai" | "user";
export interface BriefField<T> { value: T; source: BriefSource }

/** All fields optional; the UI shows a readiness line once mapType is set. User values always win over AI updates. */
export interface DesignBrief {
  mapType?: BriefField<string>;                     // "Dungeon", "Tower", "Wilderness/Forest", free text…
  system?: BriefField<"daggerheart" | "dnd5e" | "other">;
  party?: BriefField<{ tier?: number; level?: number; size?: number }>;
  footprint?: BriefField<{ preset: "small" | "medium" | "large" | "custom"; widthSq: number; heightSq: number }>;
  levels?: BriefField<{ count: number; names: string[] }>;
  tone?: BriefField<string>;                        // ≤ 80 chars
  mustInclude?: BriefField<string[]>;
  avoid?: BriefField<string[]>;
  theme?: BriefField<ThemeId>;                      // preferred palette theme (UX open question §15.4)
}
