import { GENERATOR_VERSIONS, type GeneratorVersion } from "../contracts/plan";

/**
 * What each generator version does (architecture §2.7): one profile of named behaviour switches per version, the one
 * way to gate behaviour on a plan's generator. Code reads the switch, never a version number:
 *
 *   const gen = generatorProfile(plan);            // a plan, a resolved plan, or a placement grid's version
 *   if (gen.coveredStalls) { ...built from parts... }
 *
 * A profile has three kinds of data, each declared once below and built into every version's profile:
 *   - SWITCHES: named booleans, each declared with the generator it starts in and a one-line description;
 *   - TUNINGS: numbers a generator sets, as steps (the value from a generator on);
 *   - VOCABULARY: plan words a generator understands beyond the base set.
 *
 * A switch is on in its first generator and in every later one, by construction, so the SWITCHES table read top to
 * bottom is the changelog of the generators. Generators 1 to 9 are released: what they turn on is frozen, and so is
 * their output (test/golden/generator2 to generator9). None is open after 0.8.0: the next behaviour change first opens
 * generator 10, and its switches start there. A later generator never switches an old behaviour off: it adds a new
 * switch for the new behaviour, and the code reads the new one first. How a generator is opened and released:
 * CONTRIBUTING.md.
 *
 * Palette roles carry their own first generator (`minGenerator` in the palette data, palette/resolve.ts): palettes
 * are data, generated and user-written, so they name a version rather than a switch. A test keeps the roles of the
 * vocabulary below in step with it (test/unit/plan/generatorProfile.test.ts).
 *
 * Review policy: the design review is advice about the build, not the
 * build, so its output is NOT frozen per generator: a new note may run on an older generator's plan when what it
 * measures is true there. Its advice must hold for the plan's own generator: a note whose action relies on newer
 * behaviour ("name the room and the generator dresses it") is gated on that behaviour's switch or words its action by
 * it (review/interiors.ts room_bare and room_unlit, review/review.ts opening_hidden).
 */

/** One switch: the generator it starts in, and what it does (the sentence says what is on from that generator). */
interface SwitchDeclaration {
  readonly since: GeneratorVersion;
  readonly description: string;
  /**
   * The switch of the same open generator this one refines (a later rule over the same behaviour). "This switch on, its
   * base off" is a state no plan can have, so before the generator is released the refinement is folded into its base
   * and the base's old path deleted: a test fails while a released generator still holds one
   * (test/unit/plan/generatorProfile.test.ts).
   */
  readonly refines?: string;
}

const on = (since: GeneratorVersion, description: string, refines?: string): SwitchDeclaration =>
  refines === undefined ? { since, description } : { since, description, refines };

/** Every behaviour switch, grouped by the generator it starts in. The names are what call sites read. */
const SWITCHES = {
  // ── generator 2 (released in 0.1.2) ──
  underHeightField: on(
    2,
    "An under-layer `height` op sets the height of every cell in its shape, rock included (areas opened later inherit it).",
  ),
  naturalThemeWalls: on(
    2,
    "An area in a theme whose wall style is natural rock gets rock walls, not the built wall.",
  ),
  roads: on(2, "Roads: sidewalks and crossings, pavements and frontages, vehicles parked in the kerb lane."),
  naturalPaths: on(
    2,
    'Natural paths wind like trails (a style "straight" path does not), with broken kerbs and spurs to what they serve.',
  ),
  riverCourses: on(
    2,
    "A river or brook crosses the map from one board edge to another, off the high ground.",
  ),
  raggedTerrainEdges: on(2, "Height ops and platforms on natural ground get ragged edges by default."),
  ramps: on(2, "Stairs ops can be rock ramps; ramp cells stay clear of dressing."),
  organicBands: on(
    2,
    "The bands of an uneven op wander like an organic outline (no straight or square stair-steps).",
  ),
  scatterKeepsClear: on(2, "Generated dressing keeps off reserved, bridge and step cells."),
  realPieceSizes: on(
    2,
    "The placer knows the rock band's pieces at their real size (no band where a theme has none).",
  ),
  featureLift: on(2, "A placement's `lift` raises the piece."),
  naturalLevelOutline: on(2, "A level of natural ground gets an irregular outline instead of its rectangle."),
  dressWholeLevel: on(2, "A dress op with no area dresses the whole level, region by region."),
  naturalScatter: on(
    2,
    "Natural pieces scatter in drifts and clumps and stand only where the ground carries them.",
  ),
  cliffRockBand: on(2, "Natural cliff runs are recorded and faced by the dressing's rock band."),
  foundation: on(
    2,
    "A level has a foundation under its ground, the outside ground reaches down to it, and the water level is set.",
  ),
  rockWallSkirt: on(
    2,
    "Rock walls reach down to the level's lowest floor, vary in height, turn their blocks and stop under the floor above.",
  ),
  buildings: on(2, "Buildings and enclosures (level.structures)."),
  designReview: on(
    2,
    "The agent runs the design review (and the substitution note) on the plan after each change.",
  ),

  // ── generator 3 (released in 0.2.0) ──
  wanderingChannels: on(
    3,
    "Rifts and rivers stray from the line between their ends (bridges span them square), are recorded as channels, rivers run in reaches.",
  ),
  wildPlatforms: on(
    3,
    "In a natural or cave level a platform is rock with a ragged outline unless the plan asks for worked stone.",
  ),
  roundedRises: on(3, "A gentle rise on natural ground is one rounded mound of fewer, taller steps."),
  roughenedLumps: on(3, "Small lumps and natural rises lose their square corners and get bitten sides."),
  floorOpenings: on(3, "Floor openings look into the level below (rubble heaps, checks on both levels)."),
  explainedLinkRuns: on(
    3,
    "A link that does not fit says how long a run its rise needs and where it would lie.",
  ),
  voidIsBasePlane: on(3, "A void cell's ground is the base plane, not the stale height it kept."),
  realPieceOutlines: on(3, "The placer knows pieces' real outlines and the cells off the board."),
  stallsAndLines: on(3, "Market stalls and lines strung overhead."),
  wallMountSnap: on(
    3,
    "A wall-mounted piece asked for a cell without a wall snaps to the nearest wall face within one cell.",
  ),
  subCellOffsets: on(3, "A placement's sub-cell `offset` shifts the piece (within half a tile)."),
  furnitureOffWalls: on(3, "Blocking furniture set against a wall stands clear of it."),
  spursReachTargets: on(
    3,
    "A trail spur ends exactly at its focal point and at the cell outside a building's door.",
  ),
  defaultCliffBands: on(3, "Natural regions get a default rock band along their rises."),
  waterLevelChecks: on(
    3,
    "Fords are meant to be wet, and water above the board's water plane is reported dry.",
  ),
  buildingVariety: on(
    3,
    "Buildings vary along a street: style overrides, no repeated wall-and-roof pair, varied entrances.",
  ),
  wholeFacades: on(
    3,
    "No blank wall: windows on every long face, corners keep their wall, no chimney on a hip roof.",
  ),
  legibleCondition: on(
    3,
    "Weathered and ruined buildings read from the game camera: growth, ragged holes, stepped ruins, roof valleys.",
  ),
  roofValleys: on(
    3,
    "Roofs that meet merge into valleys, and a chimney is a shorter stack on a breast (ResolvedStructure.valleys).",
  ),
  floorFamilies: on(
    3,
    "A floor is one dominant tile family, a tonally close second only in feathered patches with a cause.",
  ),
  cliffToneRule: on(3, "One rock tone per cliff; loose rock near a cliff follows it."),
  restingCliffBand: on(
    3,
    "Rock band pieces rest on the ground or on rock, plan with their real outline, turn and slide, and hide the face.",
  ),
  turnedFloorTiles: on(3, "A field of 1x2 floor pieces lies both ways round."),
  rockGroundFaces: on(3, "Natural ground shows rock where its face is bare, never earth-coloured fill."),
  boardEdgeExits: on(
    3,
    "A passage that reaches the board edge is an exit: no rock column outside the bounds.",
  ),
  caveRockMass: on(
    3,
    "A cave wall is a mass of rock (gen/cavewall.ts), the wall column only its closing skin.",
  ),
  naturalStanding: on(3, "A natural standing piece (a stalagmite) is never a wall block."),
  supportedParts: on(3, "Set pieces put things on things (parts on a support, toppers on tables)."),
  levelFootprints: on(3, "Dressed furniture stands on one height (no footprint across a step)."),
  waterBody: on(
    3,
    "Water is dressed as one body (sunk boulders, shallows plants, shore rock, stepping stones).",
  ),
  causedGroundCover: on(
    3,
    "Ground cover grows in fewer, denser drifts tied to a cause (damp ground, a camp, a tree).",
  ),
  litLandmarks: on(3, "A landmark is lit: a floor light beside it when none stands near."),
  levelsJudgedTogether: on(3, "The review judges levels joined by links and floor openings as one map."),
  depthInTiles: on(3, "The review counts depth in whole tiles (half-tile lumps are not depth)."),

  // ── generator 4 (released in 0.3.0) ──
  caveOutlines: on(4, "Natural cave chambers and corridors get ragged outlines (resolve/caveOutline.ts)."),
  caveRelief: on(4, "A flat cave floor gets shelves (resolve/caveRelief.ts)."),
  roomFloors: on(4, "Each room of a built interior gets a floor of its own and a step above the corridor."),
  accentTops: on(
    4,
    "A platform top much paler than the room's floor takes a closer tone (resolve/interiorFloors.ts accentTop).",
  ),
  lowOpeningRims: on(
    4,
    "A floor opening's rim is low (a collapse none, with debris on its edge; a shaft a kerb; a balcony a railing).",
  ),
  rubbleMounds: on(4, "The rubble under a collapse heaps into a mound."),
  wallFootRubble: on(4, "Rough interiors get rubble at the foot of their walls."),
  roomRecipes: on(
    4,
    "Rooms are dressed and lit from their purpose (gen/rooms4.ts recipes); naming a room is enough.",
  ),
  doorwaysKeepClear: on(4, "A blocking piece keeps one more cell back from a doorway."),
  coveredStalls: on(4, "Covered market stalls built from parts (base, counters, posts, canopy)."),
  roomClassification: on(
    4,
    "Each area is classified once in resolve (purpose, abandoned, finish) for the compiler and the review.",
  ),
  interiorWallTops: on(4, "Built interior walls vary in height (rough tops) and settle beside raised rooms."),
  solidShell: on(
    4,
    "A built interior is carved into a solid mass: cap, skirt and strips (compile/shell.ts).",
  ),
  flushRaisedFloors: on(
    4,
    "A floor raised no more than its own slab abuts its neighbour's slab, with no fill course.",
  ),
  exactWallTops: on(
    4,
    "Wall pieces and posts stop a quarter or half tile short where the edge says (sinking into the slab).",
  ),
  solidCaveRock: on(4, "Cave rock is solid, filled from its foot with no see-through gap."),
  secretDoorPlug: on(4, "A secret door is one removable plug in the wall line, reported to the GM."),
  sharedSmallThings: on(
    4,
    "Small things on surfaces (clutter, goods) share one family table over both roles (gen/surfaces.ts).",
  ),
  everyStepVerified: on(4, "Verify checks every step of a stair run, not only the last."),
  outlineRoomReading: on(
    4,
    "The outline shows how each room was read: its purpose (stated or from its words), abandoned or not.",
  ),
  wallNoteInFaceTheme: on(
    4,
    "Verify's wall-style substitution note asks each wall's own theme, not the level's first theme.",
  ),
  naturalCaveReview: on(
    4,
    "The review measures natural caves (hollow rock mass, flat floors, square outlines).",
  ),
  floorAccentReview: on(4, "The review flags floor accents much paler than their room."),
  closedRoofs: on(4, "Pitched roofs leave no open roof cell; the review measures roof gaps."),
  resolveWithCompilePalettes: on(
    4,
    "The resolver decides from the palettes the plan is compiled with (palette/view.ts resolveView).",
  ),
  openingKindTraits: on(
    4,
    "Opening tests read the opening-kind table's traits (a passage, a window) where they named one kind (gen/openingKinds.ts).",
  ),
  paletteThemeDefaults: on(
    4,
    "A theme's default floors and wall style come from the palette that supplies it, a user theme's included (resolve/themes.ts themeDefaults).",
  ),
  piecesInCellTheme: on(
    4,
    "Piece sizes (a rock band's pieces, the support a small thing rests on) are asked of the anchor cell's theme, the one the piece is built in, not the level's (resolve/level/grid.ts pieceTheme).",
  ),
  reachBlamesPathBlocker: on(
    4,
    "Verify names, for each area the build cuts off, the first blocker on the plan's way to it, and looks for a broken link from the plan's entry level (plan/links.ts entryLevelId), not the first blocker found anywhere or the highest level.",
  ),
  columnsCloseHighestFloor: on(
    4,
    "A rock wall column is a low stretch only where it still stands closed above the highest floor it walls in, not only the lowest (compile/realize/rockWalls.ts).",
  ),
  buildingReach: on(
    4,
    "A building's chimneys and windows keep out of the cells another building reaches (its footprint and the wall ring its walls, eaves and chimneys stand in: resolve/building/faces.ts reachedByOther).",
  ),
  lowMassesOffNeighbours: on(
    4,
    "A drawn building design never puts a lower ground mass (a lean-to, a twin's second mass, an ell's wing) against another building: the design is drawn again (resolve/structure.ts drawDesigns).",
  ),
  partyWallsOutsideTaller: on(
    4,
    "A party wall between two buildings is hosted outside the one whose walls stand higher there (the earlier one on a tie), the wall that closes the edge's full height (resolve/structure.ts afterOpenings).",
  ),
  waysInKeepClear: on(
    4,
    "No generated blocking piece stands in, or reaches with its real outline over, a cell in front of a way in: both sides of a door, archway or gap, and the lane before a stall's front (resolve/level/features.ts FeatureWork.blocksWayIn).",
  ),
  windowsInOneVolume: on(
    4,
    "A ground-storey window stands in the wall of one volume, never across the joint where a lower one (a lean-to) meets it.",
  ),
  quietYardZones: on(
    4,
    "An enclosure with no floor of its own is a plain zone with no walls field, so it raises no no_effect warning about walls the plan never set (resolve/structure.ts addEnclosureYards).",
  ),
  mountsOnBuiltWalls: on(
    4,
    "A room recipe hangs a torch or shelf only on a wall edge a wall piece stands on: not a rock wall on the board's edge when that edge is an exit (PlacementGrid.wallBuilt).",
  ),
  edgePiecesByBox: on(
    4,
    "A half-cell edge piece whose origin is not its box's min corner (palette geom boundsCenter: the palisade gate) is placed by its box, so it stands on the fence's half cell on any side (compile/realize/edges.ts placeEdgePiece).",
  ),
  gatesTiled: on(
    4,
    "An enclosure's gateway is filled with the longest gate pieces that fit, end to end, as a wide door is; a span no piece fits stays open with a note that says so (compile/realize/structures/enclosures.ts).",
  ),
  channelFloorWhole: on(
    4,
    "A chasm's part-way shelves never split its floor (lava, water, the pit) into pieces that touch only at a corner: a rift or river stays one edge-connected body at its narrowest (resolve/level/chasms.ts wholeFloorShelves).",
  ),
  lightsOffLandmarks: on(
    4,
    "The floor light that lights a landmark stands clear of the landmark's real outline (a tree's crown is wider than its footprint), never inside it (gen/setpieces.ts lightLandmarks).",
  ),
  ceilingOverRooms: on(
    4,
    "A room recipe's things lifted onto furniture or a shelf stay under the floor of the level above (gen/rooms4.ts underCeiling, PlacementGrid.headroom).",
  ),
  linesClearPorches: on(
    4,
    "An overhead line hangs no lantern or flag over a building's roofed porch (it would hang into the porch roof); the rope still runs to the wall (resolve/level/market.ts stepLine).",
  ),
  marketFurnitureOffWalls: on(
    4,
    "The market's blocking pieces set against a wall (a trade's barrel or crate outside its door) stand clear of it, as other generated furniture does (resolve/level/features.ts offWalls).",
  ),
  pasteBesideMap: on(
    4,
    "A build of more than one chunk is pasted from bare ground beside the map: the shared box is padded so its centre (the paste anchor) is the middle of a cell south of the map's south edge, with clear cells between them (compile/chunk.ts besideMapBox).",
  ),

  // ── generator 5 (released in 0.4.0) ──
  arrangements: on(
    5,
    "Arrangement instances a resolve stage attaches (ResolvedLevel.arrangements: palette pieces composed by the arrange/ operators) are built, one element each (compile/realize/arrangements.ts).",
  ),
  layeredProps: on(
    5,
    "Props of different elements may overlap (layered dressing pastes whole in game): verify warns only when two pieces of blocking furniture stand in one spot, reports other overlaps as info, and no longer says TaleSpire drops them.",
  ),
  jambPosts: on(
    5,
    "Detail recipe: a slender post at each jamb of a door or window on a seen wall, storey high, in the wall style's own post (resolve/recipes/walls.ts).",
  ),
  cornerPosts: on(
    5,
    "Detail recipe: a slender post standing at each outer corner of a seen wall, where the theme has one (resolve/recipes/walls.ts).",
  ),
  bandCourses: on(
    5,
    "Detail recipe: a band course along a building's outside floor lines (every one, or the first floor's), a thin beam of the theme or a floor slab of the trim's material showing (resolve/recipes/walls.ts).",
  ),
  plinths: on(
    5,
    "Detail recipe: a low course where a seen wall meets the ground with no footing of its own, past windows and broken by doors (resolve/recipes/walls.ts).",
  ),
  pilasters: on(
    5,
    "Detail recipe: pilasters on seen blank wall runs longer than 4 tiles, at the joints of bays phase-locked to the openings (resolve/recipes/walls.ts).",
  ),
  layeredGround: on(
    5,
    "Detail recipe: layered ground cover by what the place is, laid in clusters: an anchor piece (a bush, a larger rock, a tall tuft) with two to four smaller companions round it, more of them where ground meets a wall, fence or path, flat pieces overlapping at free turns, low pieces leaning over a path's edge, sunk as deep as the floor under them takes it; the cover share is of the whole place's ground for every variant. Outdoors it is laid to a share of what is seen (each piece's inscribed ellipse times the share its kind fills, util/visibleCover.ts; the box measure read 30-42 % where the street showed 10-15 %): the band a tile from an edge gets 1.6 times the place's share, a corner more, the open middle 0.15 times it as anchored clumps only; flat cover (litter, pebbles) lies only within two cells of a door's apron, a lane or a path, and only soil takes a piece deep (resolve/recipes/ground.ts).",
  ),
  ownWallsFirst: on(
    5,
    "A building's walls in a style whose only pieces in its theme are another setting's kit borrowed from the generic palette (gen/wallStyles.ts `settingKit`: desert plaster, an abandoned village's planks) are built in the theme's own wall instead, and its trims ask the theme's own posts (compile/realize/structures/context.ts, resolve/recipes/walls.ts).",
  ),
  readableTrims: on(
    5,
    "Trims read at street distance: a contrasting trim is drawn more often where the theme has one of its own; a post or band of the wall's own piece family stands further proud (a corner post may then be as thick as a jamb's), a band of the wall's own material is doubled by a second course stepped back under it, and a plinth shows taller and prouder (resolve/recipes/treatments.ts, walls.ts).",
  ),
  qualityNotes: on(
    5,
    "The review advises from the quality meter where plan words can act: a blocked lane between a room's doors, unlit outside doors, a flat roofline, alike facades in a row (review/qualityNotes.ts).",
  ),
  roomKinds: on(
    5,
    "A room's words name a finer kind (shop, stable, lounge, classroom, command, ward; a parlour is a lounge, a dormitory a barracks), furnished from its row of the room-kind table (gen/roomTraits.ts) and written as the purpose that hosts it.",
  ),
  companionGroups: on(
    5,
    "A room's anchor comes with its companions (a bed's nightstand and chest, a counter's stools and back store, a desk's chair), placed by the room-kind table's rule (facing the door, at a window, free-standing, on the axis) with the way from the door kept clear; a rug lies under the group; a room down to 3 floor tiles gets its minimum set (gen/rooms4/groups.ts).",
  ),
  exactWayInReach: on(
    5,
    "A generated blocking piece set square where it stands is kept out of a doorway by its real outline there, not by its outline turned any way, so furniture in a small room may stand beside its door (resolve/level/features.ts blocksWayIn).",
  ),
  occupancyLights: on(
    5,
    "A room is lit by who uses it: a light on each table, desk and nightstand, a light either side of a shared room's main door, lights per 10 floor tiles from the room-kind table, at least one in every lived-in room down to 3 tiles, a corridor one per 8 tiles of its length (gen/rooms4/occupancy.ts).",
  ),
  reviewByKind: on(
    5,
    "The review judges a room by its kind's row of the room-kind table (gen/roomTraits.ts roomTargets): bare below half its props per 10 tiles, adrift below its near-wall share (floor-group and station-row kinds not judged), a hall carried by columns, level changes or water is not bare; a room with none of its kind's anchors gets anchor_missing (review/interiors.ts).",
  ),
  deadEndReview: on(
    5,
    "The review notes rooms with one way on and nothing in them, when more than one (dead_end_empty, review/layoutNotes.ts).",
  ),
  roomSizeReview: on(
    5,
    "The review notes a complex whose rooms are all near one size (rooms_same_size, review/layoutNotes.ts).",
  ),
  corridorShareReview: on(
    5,
    "The review notes a complex whose corridors take a large share of its floor (corridor_heavy, review/layoutNotes.ts).",
  ),
  entrancesReview: on(
    5,
    "The review notes a large complex with a single way in (entrances_few, review/layoutNotes.ts).",
  ),
  wayBackReview: on(
    5,
    "The review notes an area the party reaches by a one-way drop with no walk back (drop_trap_dead, review/layoutNotes.ts).",
  ),
  waterUnderFloors: on(
    5,
    "A level's water surface and range stay a quarter tile under the dry floors of other levels inside its water's footprint (a ship's hold in the harbour), and a water_level warning names a floor the lowest sensible water would still flood (resolve/level/waterSurface.ts capWaterUnderOtherFloors).",
  ),
  wholeFloorEdges: on(
    5,
    "A floor's ragged pieces (broken-ended boards, gen/pieceFacts.ts `ragged`) are left out where the role has whole ones, so a floor's odd edge row is no comb of notches (compile/realize/floors.ts).",
  ),
  dryLandCover: on(
    5,
    "Ground cover lays no land plants (grass, flowers, bushes, plant cover) on a cell whose floor lies under its level's water surface (the water plane the GM raises); rocks and rubble may stay (resolve/recipes/ground.ts).",
  ),
  windowSpanClosed: on(
    5,
    "A window span no window piece of the theme fits (a 1-wide window where the pieces are 2 wide) is built as plain wall, not left as a hole, and the role_missing warning names the width the theme's windows come in (compile/realize/openings.ts).",
  ),
  wallFootGrowth: on(
    5,
    "Detail recipe: growth at the foot of a worn, ramshackle or ruined building's walls with no door, more away from its doors and least on its street face (resolve/recipes/condition.ts).",
  ),
  breachRubble: on(
    5,
    "Detail recipe: a ruin's rubble graded by distance from each breach, big blocks near the wall, piles further, small stones furthest (resolve/recipes/condition.ts).",
  ),
  guardianPair: on(
    5,
    "Detail recipe: a mirrored guardian pair flanking a sacred or formal building's main door, 1.25-2.5 from its axis (resolve/recipes/threshold.ts).",
  ),
  approachLights: on(
    5,
    "Detail recipe: a mirrored light pair where a sacred or formal building's approach meets the ground, beside the way (resolve/recipes/threshold.ts).",
  ),
  ruinBays: on(
    5,
    "A ruined building is a sound building that lost a few whole bays (about one per 25-35 tiles of long wall): a ragged breach, the roof and upper floors open above it, a notch in the opposite wall, its other walls level, rubble graded from the breach (resolve/building/ruinBays.ts).",
  ),
  roofPatches: on(
    5,
    "A worn or ramshackle building's roof has small irregular patches re-laid as a repair of the same roof: its own kit's weathered pieces, else a kit of the same tone and family (the roof-kit facts, resolve/roofKits.ts), else no patch at all (its treatment draws whether and how much; resolve/building/wear.ts, compile/realize/structures/roofPiece.ts).",
  ),
  porchWear: on(
    5,
    "A worn or ramshackle building's porch may sag one step (0.25) at its outer edge and stand on posts of two kinds; the building's own eave never sags (resolve/building/wear.ts, compile/realize/structures/attachments.ts).",
  ),
  placementOrder: on(
    5,
    "A room's loose things are set by its kind's order (gen/roomTraits.ts): square and regular in a tidy room (a study, a shrine, a ward), as hands left them in a lived-in, working or messy one (turned in 15° steps, shifted a little, seats a little askew); structure and big furniture stay on quarter turns, and a building's condition never turns anything (gen/rooms4/order.ts).",
  ),
  floorGroups: on(
    5,
    "A room whose kind calls for it gets things standing free of its walls: table groups with seats facing in, staggered 2-3 tiles apart with a lane between them and from every door to each; desks in rows facing the master's desk; bunks, beds and stalls in rows along the long walls with an aisle; stock in rows with aisles; a work table on the axis. Groups vary within a room and between rooms of a kind; a small room keeps what it has (gen/rooms4/floor.ts).",
  ),
  lightRegimes: on(
    5,
    "A room's lights follow a light level and a regime: the scene's and each room's level as their characters resolve them (resolve/character.ts: its kind's default and range, gen/lightLevels.ts), each level a visibly different step by what its pools cover, and one regime per room drawn from those its kind allows, neighbours differing (lit surfaces, a threshold pair, a focal glow, a wall rhythm, a dim store), with pieces chosen by their reach (gen/lightReach.ts). A light stands on the floor only where it is meant to (a brazier, a lantern stand), never in a lane, a door's apron or a corridor; a corridor is lit at its doors and junctions; a lived-in room of 3 tiles or more keeps a light, an abandoned one its dark (gen/rooms4/regimes.ts).",
  ),
  characterCascade: on(
    5,
    "Every level, zone, building and area has a character (light, condition, wealth) resolved once from what it states, its own words and mood, and the scope around it with a little variety (resolve/character.ts); room light levels, a building's decay and window lights, the treatments' condition and richness, ground wear, a room's prop density and order, and the review read it (ResolvedLevel.character).",
  ),
  anchorLandings: on(
    5,
    "A room whose anchor group (a bed, a counter) finds no spot outside its doors' full clearance keeps only a landing at each door, as a small room does, so a small bedroom still gets its bed (gen/rooms4/furnish.ts).",
  ),
  sleepingCorners: on(
    5,
    "A one-room dwelling is a room with zones: its programme names a sleeping corner beside the hearth, furnished with a bed or a cot group after the room's own anchor (gen/buildingProgramme.ts, gen/rooms4/furnish.ts).",
  ),
  freeCounters: on(
    5,
    "A free-standing anchor (a shop counter, a bar) stands free facing the main door wherever it can: its staff lane may run along a window wall, and with no room for a lane two rows deep it keeps one row behind it (its back store left out) before it falls back to standing against a wall (gen/rooms4/groups.ts).",
  ),
  roomMiddles: on(
    5,
    "A study, office or library gets a floor group between its shelved walls (a reading table with its chairs, or a low table and seats), as many as its floor takes, and a small parlour (18 to 29 tiles) a seating group off its walls (gen/roomTraits.ts floor plans).",
  ),
  keptRoomsClean: on(
    5,
    "A room in use and kept intact (a furnished purpose, not abandoned, its character's condition intact: resolve/character.ts) has no rubble or debris at the foot of its rough walls or at its doorways, whatever its stone; worn, ruined and abandoned rooms and passages keep it (resolve/level/rooms.ts stepWallFootRubble).",
  ),
  bedsideLights: on(
    5,
    "In a bright or flooded room a group whose companion carries a light (a bed and its nightstand) keeps the cell at its head for a standing light, which the room's lights then stand there, so the wall lining and the standing room never take it first (gen/rooms4/groups.ts, gen/rooms4/regimes.ts).",
  ),
  sensibleLights: on(
    5,
    "A light must make sense where it stands before it serves a light level (owner: a little less light rather than goofy props): no outdoor piece in a furnished room (gen/pieceFacts.ts `setting`: a street lantern, a beach torch, a campfire), an open fire (a brazier, a floor torch) only in a room whose kind takes fire (a hearth, a forge, a guard room, a hall, an altar), nothing free-standing off the walls but the room's focal piece. Bright and flooded rooms get more candles and lanterns on more of their furniture and more wall lights, never stronger props; where those run out the room stays a little dimmer than its level (gen/rooms4/regimes.ts).",
    "lightRegimes",
  ),
  pieceFacts: on(
    5,
    "Piece choice reads the one table of facts measured in game (gen/pieceFacts.ts): a run of wall, fence or railing takes level pieces only, a piece with a taller end post only at a run's end, turned so the post ends the run, and a raking stair rail never stands on a level run (in the wall runs and the objects' stand-ins); a piece that only glows is kept out of an ordinary room's things (compile/realize/walls.ts, compile/realize/features.ts, objects/lexicon.ts).",
  ),
  plinthUnderPorch: on(
    5,
    "A building's plinth runs under its porches, so a porch stands on the base at the building's floor and not in the air past the plinth's edge (resolve/building/fittings.ts drawPlinth).",
  ),
  buildingRooms: on(
    5,
    "A building's ground storey is split into the rooms of a programme drawn for its kind (an inn's taproom at the street door with its kitchen and store behind, a shop floor and its store, a workshop, a house's kitchen or hall and a bedroom; gen/buildingProgramme.ts): synthetic room areas over the footprint with walls between them and interior doorways, every room reached from the street door, no partition through a window or door, a chimney breast in a hearth room; a small building is one room with zones, a tiny one a single room. The room stage furnishes and lights them like any room. Ruins, open buildings and footprints the plan's own rooms cover stay as they are; upper storeys are untouched (resolve/building/rooms.ts).",
  ),
  twinnedPairs: on(
    5,
    "A mirrored pair (a guardian pair, approach lights) is one piece twinned, both standing or neither: the pair takes the nearest offset where both sides are clear, and the keep-clear rule refusing one side refuses the pair (resolve/recipes/threshold.ts, a recipe's `whole`).",
  ),
  roofKitFacts: on(
    5,
    "Roof choices read the roof-kit facts (resolve/roofKits.ts): a hip roof in a kit whose corner piece is a spiked tip is built as a gable (no row of spikes up its hips; resolve/structure.ts, resolve/building/volumes.ts).",
  ),
  leanUnderMain: on(
    5,
    "A drawn lean-to stands on the house's own footing (it stood a footing course higher), and a drawn design whose lower mass (a lean-to, a wing, a twin's second half) would still reach the main ridge is drawn again (resolve/structureVariety.ts, resolve/structure.ts).",
  ),
  readableNeighbours: on(
    5,
    "A drawn building differs from each neighbour (within twelve cells) and from every building of the same built wall on its level on at least two axes read from the street: built wall, roof colour, roof form and storeys; a draw that cannot is the one with the fewest such pairs (resolve/structure.ts drawDesigns).",
  ),
  themeOwnRange: on(
    5,
    "The style draw takes the theme's own range first (resolve/themeRange.ts): wall materials the theme's palettes build themselves keep their weight and borrowed ones a third of it; a theme whose own roof kit is flat (the city's) draws flat roofs in it beside the pitched ones (resolve/structure.ts drawDesigns).",
  ),
  chimneyScale: on(
    5,
    "A chimney breast is three wide at its foot only on a gable face of nine cells or more (a third of the face at most); on a smaller house it is one stack (compile/realize/structures/attachments.ts).",
  ),
  raggedRuins: on(
    5,
    "A ruin's breach tapers over two cells each side in stubs of uneven height; the roof is open right across over the breach only and has fallen in partway over its tapers (a ragged edge, and one bay no longer takes most of a small house's roof); the rubble grows with the breach's width; a ruin whose roof is gone keeps no porch post (resolve/building/ruinBays.ts, resolve/recipes/condition.ts, compile/realize/structures/attachments.ts).",
    "ruinBays",
  ),
  ramshackleSigns: on(
    5,
    'Worn and ramshackle read apart at street distance: a ramshackle building may draw a lean-to shelter on one blank face off the street (detail recipe leanToShelter: a lower roof of its own kit on two kinds of post, plank ends, clutter under it; treatment family "addition"), and boards up three windows in five where a worn one boards one in five (resolve/recipes/condition.ts, resolve/building/condition.ts).',
  ),
  linesClearCanopies: on(
    5,
    "An overhead line keeps clear of the canopies and awnings over shop fronts at their built height (resolve/building/canopy.ts, the answer realize lays them by): its rope is raised over one it passes above, as high as its wall anchors hold it, and hangs nothing over it; a line its anchors cannot hold that high is dropped (resolve/level/market.ts stepLine).",
  ),
  postsAtBuildingCorners: on(
    5,
    "A building's corner posts stand at the corners of its outline only: where no cell round the corner is filled at that storey (its own, another volume's, an earlier building's: resolve/structureFaces.ts storeyFill, the walk its walls are laid by). Where two volumes meet in a straight wall, or a wing's corner meets the main volume's wall, no post is laid half a tile into the next volume's room.",
  ),
  featureOutlinesClear: on(
    5,
    "The detail recipes keep clear of what a wall-hung feature's piece really covers, its widest variant's outline turned with it, not only its cells: a corner post or a band no longer stands in the end of a wall rack wider than its cell (resolve/recipes/keepClear.ts).",
  ),
  roomsKeepALight: on(
    5,
    "A lived-in room of three tiles or more keeps a light at every light level, not only when drawn dark or dim, and its main pieces' tops are asked before a wall: a moderate kitchen whose regime found no sensible place (counters and a cauldron along every wall cell beside its cooking group, no seat, its door landings taking the rest) gets a light on a counter or a wall (gen/rooms4/regimes.ts lightByLevel).",
    "lightRegimes",
  ),
  topLightFallback: on(
    5,
    "A piece whose top takes a lantern (a counter, a workbench) takes a single candle where the theme has no lantern piece, so a work surface still holds a light (a ship's galley: gen/rooms4/groups.ts lightOn).",
  ),
  tradePropsOnOneFloor: on(
    5,
    "A trade's props outside its door stand on one floor height, where they are pushed against the front as well (resolve/level/grid.ts oneFloorUnder asks each cell its feature base): a bench across a lowered doorway cell and the raised pavement beside it is not set there (resolve/level/market.ts stepTradeProps).",
  ),
  wallsUnderCeiling: on(
    5,
    "A wall inside a building's ground storey (a partition between its rooms, the wall over an interior doorway) never stands above the storey's wall top, the floor above it: the level wall pass asks the storey for its height and lays whole pieces from the floor up, then one more aligned to that top (over its own course, never down into a doorway), where stacking whole pieces stood half a tile or more into the room above (compile/realize/walls.ts, openings.ts).",
  ),
  shelvesWithinWalls: on(
    5,
    "A shelf plank wider than its cell (the palette's widest variant, asked of the palette) stands inward where the wall it hangs on ends (a corner, a doorway, a window), so it never reaches past the wall; on a stretch of wall shorter than the plank both ways it is left out (gen/rooms4/things.ts addShelf).",
  ),
  deadEndVignettes: on(
    5,
    "A room of the complex with one way on and nothing in it (the review's own walk, resolve/layoutRooms.ts) gets a small set against its far wall, drawn per room from a weighted table with a plain option (a cache, remains and loot, stores, a figure: gen/complexLayout.ts); the plain option only while the map's bare dead ends stay within the review's allowance (resolve/level/deadEnds.ts).",
  ),
  doorsByRole: on(
    5,
    "A route corridor whose openings the plan leaves unnamed opens into each room by the room's role (an arch into a hall or a crypt, a locked door into a treasury or cells, a door into a room in use, double doors where the corridor is two wide, a gap into a passage or a room with no purpose), drawn per level with a plain option (every one a gap, as before) and only where a wall stands to hang it in (gen/complexLayout.ts DOOR_BY_ROLE, resolve/level/openings.ts).",
  ),
  companionsClearPosts: on(
    5,
    "A group's companion set beside its anchor (a cell's bucket at the head of its cot) keeps out of the 0.5 square a corner post takes at a corner of its cell, as a piece pushed into a corner does: it steps out of the post the short way, and where that would take it further out of its cell it stands elsewhere or not at all (gen/rooms4/groups.ts poseAt).",
  ),
  grandHalls: on(
    5,
    "A great hall, a throne room or a temple nave of at least 120 floor tiles and 10 across is laid out as a hall (the room-kind table's floor plan of mode hall, gen/roomTraits.ts): its long axis kept clear end to end, column pairs at the third points across drawn per room (a pier at every bay, a pair at each third point of the length, or none), long tables or benches along the axis in the side bays, and its anchor (the high table, the throne, the altar) at a wall, never free on the axis (gen/rooms4/floor.ts placeHall).",
  ),
  cellRows: on(
    5,
    "A long room of a kind with a cell row in the room-kind table (prison cells, stable stalls, ward bays, bunk alcoves: gen/roomTraits.ts CELL_ROWS) is, drawn per room with a plain option, lined along one or both long walls with like cells: partitions between them, a shared front on the aisle (bars, a wall, a half wall or none) with a doorway in each at the row's pitch, each cell dressed with its kit, one left empty now and then and one in disorder, the aisle with its own set and lights (resolve/level/cellRows.ts, rooms.ts dressCellRow).",
  ),
  darkCellRows: on(
    5,
    "A cell row in a room whose light level is dark (its character's light, stated or from its words: resolve/character.ts) keeps its dark as a dark room does (one light or none, gen/lightLevels.ts): its cells are furnished without lights and its aisle gets one light per 50 tiles at most, none under 8 (resolve/level/rooms.ts dressCellRow; a barracks stated dark had a torch in every bunk and a row of them in its aisle).",
    "cellRows",
  ),
  decayWhereItBelongs: on(
    5,
    "Rubble, debris and remains belong only where a place's condition or kind calls for them (gen/roomTraits.ts showsDecay): a room in use (a furnished purpose, not abandoned) that is intact or weathered and not of a kind that keeps its dead (a crypt, cells) gets no rubble or debris at its wall foot, no rubble or remains in its layered ground (a piece the facts call remains, gen/pieceFacts.ts, is left out of its floor cover) and no remains in a dead end's set; and no wall-foot pile stands on a cell a room's furnisher kept clear (the way through, a hall's axis, standing room). Ramshackle, ruined and abandoned rooms, crypts and cells, passages and the plan's own collapses and dress ops keep theirs (resolve/level/rooms.ts, resolve/recipes/ground.ts, resolve/level/deadEnds.ts).",
    "keptRoomsClean",
  ),
  lightsAgainstSomething: on(
    5,
    "A light on a room's floor stands against a wall or a window, or beside a piece that is no light (furniture, a pier), whichever pass forms it (gen/rooms4/lights.ts floorLight: the generator-4 rounds, lights by occupancy, a cell row's aisle; gen/rooms4/regimes.ts standBeside, the focal glow too), and an open fire only where the room's kind takes one when the kind is known (a cell row's aisle asks its kit's row); where none fits the room stays a little dimmer (owner: no brazier in the middle of a ward's or a stable's aisle).",
    "sensibleLights",
  ),
  doorsStayJoined: on(
    5,
    "A room's furnisher never cuts one of its doorways (a door, an archway, a flight of steps) off from its main door: the way check walks from the main door, not from every doorway at once (a bar's stool and a chest no longer close the way to the kitchen door behind the bar), and a blocking companion (a seat, a stand) keeps off the doors' landings as its anchor does (gen/rooms4/room.ts keepsWay, groups.ts pickCompanion).",
  ),
  sacredReads: on(
    5,
    "A sacred building (its words: shrine, temple, chapel ...) may draw a raised form (structure treatment sacredForm): a base with steps toward its street face, its door at the middle of that face, and no hearth stack (resolve/structure.ts planBuilding).",
  ),
  statedCharacter: on(
    5,
    "A level, area or building's stated light, condition and wealth (the plan fields; a building's condition may be ramshackle) win over its words, mood and the place around it, and are what the places inside it vary from; a stated ruined room is wreckage as its words would make it (resolve/character.ts, gen/roomPurpose.ts classifyRoom).",
    "characterCascade",
  ),
  closedWornRoofs: on(
    5,
    "Only a ruin's roof is open: a worn building's roof keeps every piece (its wear shows as patches, in a kit of another colour where its own kit has no worn pieces and none of its tone is near), a ramshackle one has at most one small ragged hole off its eaves with boards under it; and a roof piece over an open cell (a hole, a ruin's lost bay) is laid cell by cell round it, so an opening follows its own ragged cells and never a piece's rectangle (resolve/building/condition.ts, wear.ts, compile/realize/structures/roofPiece.ts, roofs.ts).",
    "roofPatches",
  ),
  landingsKeepClear: on(
    5,
    "Where people step on and off a level link are ways in like a door's sides (plan/links.ts linkLandingsOnLevel): a flight of stairs' or a ramp's foot and landing (the cells before its first step and beyond its last), and on the upper level the cells round where a ladder or a spiral stair comes up through its stairwell (a hatch or a drop has none; the cells round a ladder's or a spiral stair's foot on its lower level are not listed): nothing generated and blocking stands in them or reaches over them (resolve/level/features.ts inWayIn; a study's chair and a dress op's rubble on a stair's landing cut off every level above it); and a room's furnisher counts those cells as ways in, keeping them joined to its doors (gen/rooms4/room.ts findThresholds: the opening above a ladder is no floor of the room, so its edges never made it a doorway).",
  ),
  bandsClearBridges: on(
    5,
    "A cliff's rock band keeps off a bridge's deck, no cell of a rock's box over it, and leaves a gap where a deck meets the edge, as it does for links and paths (gen/cliffband.ts fitTurned, route; a cliff face set over the top of a plank walkway climbing to a plateau cut the walkway and its watchtower off, hillside-v5).",
  ),
  pilesKeepWay: on(
    5,
    "A blocking rubble pile at a rough wall's foot or a doorway's jamb never cuts the floor round it: where the open cells it touches would no longer meet round it (resolve/level/features.ts cutsFloor), it is low debris instead (resolve/level/rooms.ts stepWallFootRubble; a corner pile closed the strip between a cell's bunk and a ladder's opening, keep-dungeon-v8).",
  ),
  roofFormsFit: on(
    5,
    "A drawn building's roof form fits its theme and its footprint: a shed is its main roof only over a span the roof-type table allows (resolve/roofTypes.ts maxSpan: 3 cells; deeper, its high side stood as a bare wall taller than the house), else a gable; a skirt in a kit whose corner is a spiked tip is a gable too (its corners stood as spikes, as a hip's ridges did: roofKitFacts); and a theme with no flat roof kit of its own (themeRange: wood_town's flat tops were laid in floor tiles) draws flat roofs at a small share of their weight, so a timber village is pitched unless the plan says otherwise (resolve/structure.ts drawDesigns).",
    "themeOwnRange",
  ),
  wealthLooks: on(
    5,
    "A place's wealth shows from the street as weighted pools per wealth step (resolve/wealthLooks.ts): a building's wall materials by their finish (rough planks poor, dressed stone and brick rich; the street draw counts a wall at the wrong end of its wealth as a failure; a poor building's rough wall built in the theme's own wall takes its rough variant family, wood_town's rural planks; a worn building keeps a borrowed kit of rough finish only, no desert plaster in a timber town), a well-off quarter's roofs leaning to the kit its first well-off building drew, trims firmer per step (WEALTH_WEIGHT_FIRM: each step more framed, banded and contrasting than the one below), and a rich building's door dressed now and then by its wealth (resolve/wealthLooks.ts DOOR_DRESSING: a light pair at its approach, a guardian pair only where its kind's door suits one, gen/buildingProgramme.ts guardedDoor: a mansion, a temple, a keep, never an inn or a shop) (resolve/structure.ts drawDesigns, recipes/treatments.ts, compile/realize/structures/context.ts).",
    "characterCascade",
  ),

  // ── generator 6 (released in 0.5.0) ──
  restSurfaces: on(
    6,
    "A thing set on a piece (a jug on a workbench, books on a desk, a candle on an altar, goods on a stall's table) stands on the piece's real top surface, measured from the game's meshes (palette/restHeights.ts, written by `npm run render -- rests`), not on its collider box's top, which reaches its highest point (a bench's raised back: the jugs hung 0.35 over the work top); a piece never measured keeps its box top (palette/restSurface.ts, read by the palette view's `rest` and compile/stalls.ts).",
  ),
  tilesStoredByFootprint: on(
    6,
    "A tile (a corner-origin piece) the cave rock mass turns is stored at the min corner of its turned footprint at every turn, the game's rule (compile/geometry.ts storedPosition, as arrangements and the scene renderer place it), so it stands centred where the mass plan put it; before, it was stored as if turned about its corner, and at any turn but 0 the game put it up to its own size off its plan, into the floor beside the wall (camp sacks, a chest and crystals ended up inside the rock). The cave-mass review reads such a piece the same way. And a tile is turned in quarter turns only, by the cave wall plan (gen/cavewall.ts WallShape.quarterTurns) and by an arrangement (compile/realize/arrangements.ts: a fallen wall's rubble blocks): the game draws a tile at no other turn (an in-between turn is drawn as the quarter turn below it, the owner's paste test of 2026-11-26; util/turn.ts quarterTurn), so its plan outline is the one the game draws.",
  ),
  measuredFloorCover: on(
    6,
    "A floor is laid only from pieces whose measured top covers their cells: a piece whose top leaves an open patch of a tenth of a tile² or more (palette/topCover.ts, read from the game's meshes by `npm run render -- rests` into palette/coverHoles.ts: a rounded-corner cave tile's wedge, broken boards' gapped ends) is left out of the floor laying when its role has whole ones, whatever its name; a piece never measured counts as whole (compile/realize/floors.ts wholePieces, with the ragged pieces generator 5 already leaves out).",
  ),
  unevenTops: on(
    6,
    "A thing set on a piece of furniture stands on the part of the top under it, at that part's measured height (palette/restGrid.ts: a grid of rest heights over each piece's top, read from the game's meshes by `npm run render -- rests` into palette/restGrids.ts), looked up with the support's final variant and turn (compile/restOn.ts, util/turn.ts); a thing over a part that cannot hold it (a chest's rounded lid off its crest, an anvil's horn, past a desk's edge) or set beside the top moves to the nearest part that can (compile/realize/settle.ts, after every support is laid). What a thing stands on is the support the resolver set it on (a raised piece whose footprint holds the thing's cell and whose height range holds its base), so a thing lifted for a taller variant of its support is set on the variant built, and a thing on a piece never measured moves with that piece and stands on its box top. Verify judges the support by the same grid: a part under the thing's centre that holds things, or one its own outline reaches (compile/restOn.ts surfaceTopAt).",
  ),
  storeyHeadroom: on(
    6,
    "A thing a room recipe lifts onto furniture or a shelf in a building's ground storey stays under that storey's wall top, where the floor of the storey above, the attic deck or the roof begins (resolve/level/grid.ts headroomAt: the lowest ground-storey wall top of the building volumes over the cell, as well as the floor of a plan level stacked above); before, only plan levels were counted, and jars on a tall shelf stood 85-94% inside the upper storey's floor.",
  ),
  railedDeckEdges: on(
    6,
    "Every edge of an object's raised walking surface with a drop below it is railed, with gaps only where a way crosses: a vessel's raised deck is railed across its break over the main deck too (its ladder comes up through the deck; objects/makers/shell.ts kitHullParts), a gangway crosses the bulwark only where it takes away no more than one short rail piece (objects/composed.ts bulwarkOpening, resolve/objectSite.ts), never through the curved bow fence (the barge's bow stood 4 tiles open on the moored side), and the rail on its side is laid up to its cell and on from it; a rail across the hull closes its ends with the side's short pieces. objects/facing.ts openDeckEdges is the check: a unit test holds every recipe of OBJECT_RECIPES to it across its sizes and seeds (test/unit/objects/railedEdges.test.ts); verify does not run it on a build (it has no code for it).",
  ),
  seenCover: on(
    6,
    "Ground cover is laid only where it can be seen: a bed more than a tile under the level's water surface (the plane the GM raises, which hides it) takes no rock or rubble either (resolve/recipes/ground.ts; generator 5 kept rocks there, 377 of them over the harbour basin's bed, 5 tiles under the vessels' waterline).",
  ),
  hangUnderCover: on(
    6,
    "A thing hung under a cover hangs from the cover's real underside over its point, measured from the game's meshes seen from below (palette/hangGrids.ts, written by `npm run render -- rests`; compile/restOn.ts undersideAt): a market stall's lantern hangs from the lowest canopy piece over it (compile/stalls.ts), not from its box's underside, under which a sloping cloth awning leaves 0.65 of air (the lanterns hung in mid-air), nor from its top surface, which a thick canopy's underside is below; a canopy never measured keeps the box's underside.",
  ),

  // ── generator 7 (released in 0.6.0) ──
  closedRoofEnds: on(
    7,
    "A roof end always closes. Every wall-like part of a building (the gable fill under a roof's free ends, a ground storey's footing course, the corbel course under an overhang) ends its role chain in the theme's own wall, as storey walls do (palette/roles.ts wallPartChain): the gable of a plaster storey in a timber town had no piece at all, while the storey under it fell back to the theme's wall. And a rise under the roof shorter than every piece of the chain (the cell beside each eave, a tile and a half under a deck) is closed by one piece set with its top at the roof's underside and its foot reaching down over the storey's own wall below, never over a door or window there (compile/realize/structures/pieces.ts stackEdge `reachDown`, courses.ts `solid`): it stood open on every gable, shed side and lean-to end of a kit with only two-tile walls; a short piece of the style (its wall_short, over_door or footing) is tried first. And a face of a pitched volume on the building's outline whose outside cell another volume's roof ends up covering once the roofs are merged (a one-cell lean-to under the house's eave, a wing's eave where the main roof's overhang won the valley) is filled up to that roof, not its own dropped one (resolve/roof.ts mergedRoofUnderside, compile/realize/structures/roofs.ts).",
  ),
  stairsFindRise: on(
    7,
    "A stairs op is a way up along its line: where its ends stand at one height or the rise is not between them for its whole width (a ragged height edge wandered up to 3 cells off the drawn outline the ends were put on), it is laid as one straight flight for its whole width across the nearest rise along its line within 6 cells past either end, with at least a cell of run per tile of rise; with no rise in reach it warns no_effect and names the nearest rise's cells and a from and to across it (resolve/level/waysUp.ts stairsSpan).",
  ),
  pathWaysUp: on(
    7,
    "A path op whose painted cells cross a rise of more than half a tile gets a way up over its width at the real edge (one straight band, where the ragged edge differs per column), its kind chosen by the rise, the free run along the path either side of the edge (no building, its wall ring or door approach, water, bridge, link or placed feature) and the route: a graded slope in half-tile steps where there is run for it (a road or a path 3 or more wide at a cart's 2.5 cells per tile; a narrower foot path at 2, and only up a bank of 1.5 tiles or less), a flight of steps where there is less (a cell per tile), a ladder against the face of its middle column where there is room for neither (resolve/level/waysUp.ts stepPathWaysUp; a slope is recorded as one of the level's ramps).",
  ),
  laddersOnTallSteps: on(
    7,
    "A stair edge rising more than 1.25 tiles (a path's ladder way up, a stairs op steeper than a tile per cell) is climbed by a stack of the theme's ladder standing against the face in the lower cell, up to the higher floor (compile/realize/links.ts layStairEdges); before, a step piece stood at its foot, or nothing.",
  ),
  composedObjects: on(
    7,
    "A level's `objects` (a body and its parts: the plan word `Level.objects`) are built: each is placed as a site (resolve/objects.ts, resolve/objectSite.ts), its body and parts made by the makers of the composed recipe (objects/composed.ts, objects/makers/), its storeys the decks and rooms aboard (a hold storey under the main deck, a cabin under each raised deck) on the levels a storey under and over the object's own, never plan levels of the model's; the board's water plane is the lowest waterline.",
  ),
  waterIsNoPlace: on(
    7,
    "An area whose floor is not walked (a harbour, a moat, a lake, a lava pool: the floor material most of its cells have, deep water or lava by the `walked` trait of resolve/materials.ts, whatever rocks or an outcrop stand in it) is swum or sailed, not walked to: it is never the walk's start, even keyed first (resolve/playability.ts WalkGraph.starts), never reported sealed or unreachable by playability or by verify (checkAreaReach, compile/verify/reachability.ts), never named as the area to open a door into (neighbourArea), and never asked for a way up as a keyed place (checkGroundReach); and the open-ground walk asks a way on foot only onto ground people walk on, so a piece of deep water under its banks never asks for stairs. Before, a harbour's water half a tile or more under its quay was an unreachable room; keyed first it was the walk's start, so every quay and jetty beyond it was unreachable; an outcrop in it made it a room again, whose hint was a door into the water.",
  ),
  hullProportions: on(
    7,
    "A body's hull follows its own proportions (objects/body.ts): with no stated beam the ship kit's hull builds it only when the form's own beam (a share of its length) is near the kit's narrowest, so a short body is a narrow planked hull, never widened into a tub; a body with rooms aboard is never narrower than 4. Before, every decked body on the kit's grid was 8 wide.",
  ),
  boatsWhole: on(
    7,
    "A small open boat reads whole (objects/makers/shell.ts, fitting.ts): a joint plug taller than its side is left out rather than standing proud of the gunwale, and a ship's boat may hang slung outside the rail on davits (`opts.place` \"outside\") as well as stand in the waist. Before, a low hull's plugs stood up to a tile above its gunwale.",
  ),
  mastsFromBody: on(
    7,
    "A mast is sized from its body (objects/makers/mast.ts): its girth from the beam (a thin pole on a small boat, the ship kit's mast only where the body is broad enough for it), its height when unstated from the length and its place along (the tallest near the middle), stages that thin upward and overlap at a doubling with a top there, and yards whose count and lengths step down with height in proportion to the beam (a panel rig's battens by its height). Before, the kit's mast stood on any body, every tall mast had the same three yards and a panel rig battens every 1.4.",
  ),
  bedUnderWater: on(
    7,
    "The bed laid under a hull in the plan's own water is never higher than that water's own floor round it (resolve/objectSite.ts settle): an open boat's shallow keel no longer stands a ring of mud above the water tiles. Before, the bed was a quarter tile under the keel whatever the water's floor.",
  ),
  laddersEndAtDeck: on(
    7,
    "A ladder (a vertical link) ends at the floor it serves: the last piece of its stack is set down to overlap the one under it so its top is the upper floor's (compile/realize/links.ts layVerticalLink). Before, a stack of whole pieces could stand up to a piece's height proud of the deck it climbs to.",
  ),
  hullTimberRooms: on(
    7,
    "The rooms aboard a decked body (its cabins, hold rooms and houses on deck) are walled in wood in every theme: a theme with no wood wall of its own borrows the catalog's first theme that has one (resolve/objectSite.ts). Before, they took such a theme's own wall (stone in a city).",
  ),
  hullSaid: on(
    7,
    "A decked composed object's shell says which hull it was built as (objects/composed.ts hullSaid): the ship kit's grid hull, or planked on 15° facets with why not the kit and what would build it (an object_part_made info, shown in the outline). Before, an unstated beam chose silently.",
  ),
  hintRanking: on(
    7,
    "A custom feature's hint picks among the catalog's matches by the ranking a composed object's part by hint uses (palette/hintRank.ts), on the facts the catalog and the palettes hold: a whole thing (a prop, a role that names it) over a part of a structure, a tile or a pile of one, then the size asked, then the plainest name. Before, the catalog search's own order (its first match of a plausible size).",
  ),
  mastsOwnBreak: on(
    7,
    "A derelict body's masts each break at a height of their own, 0.35 to 0.65 of it by the object's seed (objects/composed.ts resolveMasts); a mast's stated `opts.broken` breaks it there on any body. Before, every derelict mast stood at half its height.",
  ),
  oneWaterPlane: on(
    7,
    "The paste instructions say the board's water level once when every level with water asks for the same plane (a harbour's bed and the hold of a moored ship share the one plane TaleSpire has), without a level id; levels that ask for different planes are each named as before (compile/chunk.ts finishBundle).",
  ),
  previewSaysResolve: on(
    7,
    "The build estimate (compile_preview, the app's badge) reports the resolve stage's warnings and errors with their hints, as the build itself does (compile/compile.ts resolveDiagnostics): a part of an object built short of what it asked or not at all (object_part_unbuilt), a line through a floor. Before, the estimate carried only the realize and verify checks, so a plan whose parts came out empty previewed clean.",
  ),
  groundWalkCheck: on(
    7,
    "Playability walks the open ground of a level on base ground from where people come onto it (the board-edge cells of its paths, else the board edge's lowest dry ground; and the plan's entrances, not the outside of every door): a building door, a keyed place, or a piece of open ground of 12 cells or more beside a building or holding a placed feature or 6 cells of path that the walk (steps, slopes, ladders and links count; water is swum) does not reach is warned unreachable, naming what is cut off, with a stairs op across the nearest rise at its real edge as the fix (resolve/playability.ts checkGroundReach).",
  ),
  hullEndsTuck: on(
    7,
    "A body's ends follow the storeys over them (objects/body.ts endTuck): under the deck on the rim each end draws in toward the keel by the body's own tuck (about a tenth of the beam, more on a taller hull), a planked hull course by course and narrower at a square end, the ship kit's square end block slid in under the gallery that overhangs it; nothing lower ever stands further out at an end than what is over it. Before, the lowest storey stood out square at the back below and beyond the storeys over it.",
  ),
  sparsClearDecks: on(
    7,
    "Every spar keeps standing headroom over the deck and houses actually under it along its whole length (objects/makers/overhead.ts): a yard with its furled sail, a boom over a raised deck aft of its mast, a gaff; one that cannot clear is moved up its mast or left out and said. A gaff is built only carrying its set sail (furled, the sail lies on its boom with the gaff lowered on it). Before, a fore-and-aft boom stood 1.8 over the mast's own deck, so aft of a raised deck's break it lay across that deck, and a furled sail's gaff stood bare.",
  ),
  sailShapes: on(
    7,
    "A sail along the body is rows of sail-cloth pieces laid into one another to its shape (objects/makers/sail.ts, arrange/fused.ts): a gaff sail a trapezoid over the mast's lower stage, its leech the slanted sail piece's cut; a panel sail beside its mast, battened, its leech curved; sized from the stage, the room aft and the beam; the sail as laid keeps its rig's proportion and a gaff shorter than its boom, else it is furled and said. A square-rigged ship's fore-and-aft mast carries square sails over its lower stage. Every sail, set or furled, and the spar that carries it hang off the mast as built at the heights they span (makers/solids.ts standingIn: a cluster of poles, a stage set forward, the kit's wide base): a square yard against the mast's forward face, its cloth just forward of it. Before, both were a wall of small sail pieces in two layers the full height of the mast, and a sail beside its mast was placed by one pole's width, through the outer poles of a cluster.",
  ),

  // ── generator 8 (released in 0.7.0) ──
  tilesOnGrid: on(
    8,
    "Every tile realize stores has its min corner on the half-tile grid across and the quarter-tile grid up, at a quarter turn (util/tileGrid.ts). The cave rock mass and its foot stones are planned on the grid (gen/cavewall.ts: each piece laid where the game draws it as it is chosen, so cover, fit and closure are judged there, and no two like pieces turned alike stand side by side near the floor), and the solid shell's cap and strips are laid on the grid step at or below flush; the mass counts cover on its pieces' measured outlines, and a see-through slit left in the rock as drawn gets a column (compile/realize/rockSight.ts); a wall's plinth, a fraction of a tile proud, is laid where generator 7 lays one, of a prop of the same material, else of its tile course on its module standing out by its measured depth where the keep-clear rule allows (resolve/recipes/walls.ts). The net behind every stage (compile/realize/tileGrid.ts) moves any tile still off the grid: the tiles of one part (a declared group in its whole, else the touching pieces of an element), and tiles of other parts touching them at the same remainder, by one vector toward closure, never into space the plan keeps clear or into a half of an open cell neither its own place nor the game's snap took, and never joined worse than the game's own snap would leave them; the part's props with them; a prop resting on or hung on a moved tile (within a reach that grows with the tile's measured roughness) re-seated, a tile there only counted (left), a prop standing against a face that moved away counted (stranded); every move counted on the realized set, by the stage that laid it. Before, a stage could store a tile off the grid, which the game draws up to a quarter tile across or an eighth up from where it was stored.",
  ),
  jointsClosed: on(
    8,
    "Composed objects' makers and the detail recipes declare their parts (ResolvedArrangementPiece.group: the part's path and role, surface, member, part, rests or apart; buildings, wall runs and terrain do not yet) and pass them through the shared joint closer (arrange/joints.ts), which reads joints inside one part only: a member's sections are seated on one axis (arrange/member.ts: each on the previous section's measured centreline, its foot kept where the maker fastened it, slid into the last until its near end is buried; a section whose own line still leaves it is reported); a hole in a surface's run is filled with the kit's own shorter pieces; a slit between a surface's courses is closed with the kit's joint piece the kit table lists for that joint's shape (palette/kits.ts) where it reaches across the slit as laid. Makers declare shells, sides and storeys as surfaces, a railing as an open surface and spars as members (objects/recipe.ts closeParts); a detail recipe's instance is one part (nothing in it is closed yet). Before, pieces were placed by their boxes and a joint was left as the box arithmetic left it.",
  ),
  partsConnected: on(
    8,
    "The build checks that a declared member's consecutive pieces meet on their measured ends (verify_member_broken) and that a declared part touches the rest of its element on the pieces' measured envelopes (verify_part_detached), never on collider boxes (compile/verify/joints.ts; review notes member_broken and part_detached). Before, support and clash read boxes only, which touched where the real pieces were apart.",
  ),
  surfaceSeams: on(
    8,
    "The build checks every declared surface (not marked open) for a slit between its courses or a hole in its runs of 0.1 tile or more on the pieces' measured shapes (verify_surface_open, compile/verify/joints.ts; review note surface_open). Before, gaps were probed only at fixed heights along planned wall runs.",
  ),
  assemblies: on(
    8,
    "Assemblies and their placements on the ground are resolved and built (resolve/level/assemblies.ts: before the level's features, a solid placement's cells reserved, its parts through the shared joint closer; compile/realize/arrangements.ts places each piece from its snapshot, no palette, within PLAN_LIMITS.assemblyPiecesPerMap): MapPlan.assemblies are expanded into pieces by their parts' operators (arrange/assembly.ts: run, stack, grid, ring, mirror, group, use, along; a run's length and a stack's height filled with the last copy flush, a tile's run and course fitted to its module, a closed ring's count raised until neighbours overlap, every tile at a quarter turn and on the game's grid, the moves said) and placed through Level.stamps (a placement naming `assembly` is valid; one naming `stampId` stays stamp_unsupported; mounts other than the ground are refused, not yet built). The build checks each placement on its pieces' measured shapes (compile/verify/assemblies.ts): a group of touching pieces that neither its ground nor another thing holds (verify_assembly_floating) and pairs of pieces with large faces in one plane, not those the operators overlap by construction (verify_assembly_flicker); a ground placement whose base is over floor of more than one height or over cells with no floor gets one finding for the placement (verify_assembly_ground, which also says a base its lift sinks below the floor), and its pieces are never judged one by one as props (Solid.modelWritten). Before, every non-empty Level.stamps was stamp_unsupported.",
  ),
  shapeHelpers: on(
    8,
    "An assembly's revolve and loft parts are built (arrange/assemblyRevolve.ts, assemblyLoft.ts, laid through arrange/assemblyShell.ts): revolve, a round surface of one prop in rings course on course along its shape's or profile's line, each ring of a facet count that divides 24 (15° turns) with its facets overlapping past every corner, courses overlapping up and across so no slit shows from the side or above, alternate courses turned between joints, the last course flush with the top, cap on the top and band round each course joint sunk into the shell; loft, any outline (a rounded rectangle or a polygon) inset course by course, its sides and its corner arcs (faceted so one piece spans a facet) overlapping past every corner, a tile only on sides east-west or north-south and as a kit's curved corner at a quarter turn, top laid over the last course and band round each joint. Corners reach past by the overlap plus how much narrower the piece's measured ends are than its depth, courses over by the overlap plus the dips in its measured top; each band, a cap and a top are parts of their own under the part's group (`<path>/band/<k>`, `/cap`, `/top`). Overlaps never leave two faces of one piece in one plane while util/tileGrid.ts TILE_GRID_ASSUMED says they flicker (the overlapping piece stands arrange/fused.ts PROUD off it). Each helper's pieces are read by the build's own seam readings before they are handed back (arrange/shellSeams.ts): a shell is built closed and held, or the part is refused naming what does not close (a fold, a step the piece cannot close, a cap wider open than it spans, a radius under the piece's depth, a top that cannot cover, a tile side off the axes or off its module), or a note says what was changed (a height the rings reach, a rectangle fitted to the tile's module). Each piece states its place in its shell (arrange/piece.ts Placed.shell) and the assembly flicker check spares the shell's own joints. Before, both were refused as not built yet.",
  ),
  flightsStayOpen: on(
    8,
    "A wall run never closes a flight of steps: an edge a stairs op, a platform's or a path's way up made a stair edge keeps it, and an added wall run (the plan's own, a plinth's rim, a yard's wall) leaves a gap there (resolve/level/edges.ts stepWallRuns), still the run's for anything that asks: a door or gate placed on that edge stands in the run, with its style and height (ResolveGrid.runOverFlight). Before, a run laid after the stairs walled the flight over and kept its steps at the wall's foot: a keep's plinth rim closed the stairs op the unreachable warning's hint asked for, so the same warning came back.",
  ),
  lowRimGaps: on(
    8,
    "A plinth no higher than a walkable step (half a tile) with steps as its approach leaves its rim open before each door, as a taller one does where its flight comes down (resolve/structure.ts plinthElements). Before, it got no flight and so no gap: its rim closed every door (a keep's half-tile base sealed the gatehouse).",
  ),
  saysIgnoredWords: on(
    8,
    "A feature the plan writes says, as a no_effect warning, a word the build ignores (resolve/level/features.ts stepExplicitFeatures): a variant its type does not take in the theme of its cell where its role resolves there (palette/featureVariant.ts, the one test realize's featurePool builds by: the stall-kind map and the shared small-thing families included), a hint on a type other than custom, and a variant on a custom feature. Before, each was dropped without a word (realize's variant_unknown is an info note the estimate never carried).",
  ),
  ceilingPerCell: on(
    8,
    "The level above or below a cell is asked cell by cell (resolve/levelGrid.ts levelOver, levelUnder): the level whose floor over that cell has the nearest underside above this level's floor top there (or the nearest top below its underside), each floor read from its level's elevation plus the cell's own height, and its underside where the build's fill under a raised floor's edge ends (resolve/levelGrid.ts floorFoot, the rule compile/realize/fill.ts lays by). The ceiling things are lifted under (resolve/level/grid.ts headroomAt: a room raised a quarter tile has its floor's underside a quarter tile higher), what a floor opening looks into (resolve/level/floorOpenings.ts: each cell the level under it, the rubble of a collapse heaped on each) and what a piece pokes into (compile/verify/levelAbove.ts: one warning per level poked into, and a piece wholly above that floor's top is over it, not through it) all ask it. Before, each took the next level up or down by elevation for the whole map, and that level's elevation as its floor everywhere.",
  ),
  buildingStoreyTags: on(
    8,
    'A building\'s paste layers count its storeys across the whole building (resolve/structureFaces.ts buildingStorey): a volume standing on another (a tower\'s next stage, a lantern on its shaft) carries on from the storeys under it, so a stacked tower is "storey:0", "storey:1", "storey:2" from the ground up. Before, each volume counted its own storeys from 0, and every stage of a stacked tower was "storey:0".',
  ),
  storeyLevels: on(
    8,
    "A building's upper storeys are levels of their own, one per storey index (resolve/building/storeys.ts): \"<level>~s<n>\" holds storey n of every building on that plan level, each at its own floor height (a cell's floor height over the level's elevation, the lowest storey floor top less half a tile, kept off every other level's elevation in quarter steps). A storey gets its rooms (upperRooms) and a ladder up from the storey under it, against a wall, when the building is no ruin, the storey has walls, a roof or storey over it, six cells and two across, two tiles of standing room over half its cells, a way up from below, and no other level's floor inside it (else a structure_invalid warning naming that level and the height to set) and no room of the plan at its floor (the plan's own: the shell lays no floor of its own under that plan level's rooms and stairwells, and keeps it where the level has no room; resolve/structureFaces.ts storeyFloorsLaid). The plan is resolved once without storeys to read its buildings, then with them; the storey level owns the floor of its rooms (no shell floor or flat roof under them, no fill), its pieces are pasted with their storey and move to its level, and it folds into its plan level for chunks, estimates, builds and every word said about it (objects/siteIds.ts). Before, upper storeys were empty shells with no way up.",
  ),
  softStoreyHints: on(
    8,
    "The hints that say how far apart levels stand give the true minimum, 2.5 (2-tall walls and a 0.5 floor, plan/levels.ts LEVEL_GAP_WORDS): link_blocked offers to space the levels closer, but not under 2.5 apart, only while they stand further apart than that (resolve/resolvePlan.ts), and verify_pokes_into_level_above says levels stand at least 2.5 apart (compile/verify/levelAbove.ts). Before, they asked for 3.5.",
  ),
  upperRooms: on(
    8,
    "A building's upper storey gets rooms of its kind (resolve/building/upperRooms.ts): a programme of room units drawn for its kind, wealth and size (gen/upperProgramme.ts: an inn's guest rooms, some with their own washroom, a shared washroom and a linen store off the landing; a house's owner's bedroom; offices, flats, a laboratory, a guardhouse's bunkroom and armoury, a temple's study, a barn's hay store; a kind with no row repeats its own ground storey's private rooms), laid on the storey's plate with the ladder's hatch in the landing (resolve/building/storeyLayout.ts), else one room of the kind. The rooms are named rooms of the storey level, furnished and lit by their kind, their character drawn from their building's (so a dark building's upstairs is dark); the doorways between them are the level's openings; partitions stand to the storey's own wall top; a floor whose rooms are lit gets no lit-window lights. Before, each storey was one unnamed, empty room.",
  ),
  growthOffJambs: on(
    8,
    "A building's wall-foot growth (its style's vines detail: compile/realize/structures/details.ts) keeps off the cells in front of and beside every opening of its ground storey, windows as well as doorways: a window's jambs take the detail recipes' posts (resolve/recipes/walls.ts jambPosts), and a bush set before a window stood in its post. Before, growth kept off doorways only.",
  ),
  statedStoreys: on(
    8,
    "A building whose plan states its storeys (a count, or a list) has that many storeys when its style draws a design for it (a lone wing with no roof or volumes of its own): the design is drawn with the stated count, and a design that still comes out with another (its massing adds or drops a storey) is not taken, so the building is built from the style's own profile, as one with a roof or volumes is (resolve/structure.ts drawDesigns). Before, a drawn design chose its own count and the plan's was ignored (a three-storey inn could come out with two, a four-storey wizard's tower with eight).",
  ),

  // ── generator 9 (released in 0.8.0) ──
  memberOwnLine: on(
    9,
    "An assembly's member is read on the line its pieces were laid along, bent, turned or rising (arrange/joints.ts ownLineBreaks): two sections with a gap between their ends, or a piece touching none of the rest, is verify_member_broken, and it may be held anywhere along it. Before, every member had to be one straight line, so a bent path, a rising one, a path off the 15 degree turns and a run of blocky pieces were all reported as broken.",
  ),
  assemblyHeldAnyWay: on(
    9,
    "The 3D check holds a piece of an assembly by whatever its real surface touches, in any direction (scene3d checks/support.ts), the rule and the slack the build's own check reads by (compile/verify/assemblies.ts floatingGroups). Before, the 3D check held a loose piece only from below, so an arm fixed to a post's side was said to float in the close-up and to stand in the build.",
  ),
  levelsMeetWalls: on(
    9,
    "The review's levels_close note asks for the height at which the wall tops meet the floor above (wall height plus the 0.5 floor), and says to raise wallHeight with a floor set higher (review/review.ts stackedLevels). Before, it asked for one more tile of air over the walls: followed, the floor above stood on nothing and a slit showed all round under it.",
  ),
  assembliesAreFocal: on(
    9,
    "The review's no_focal_point counts an assembly the level places as its focal point, when it is big or tall and not one of many alike (review/review.ts builtFocal, REVIEW.focus). Before, only the palette's focal features, an enclosure or a courtyard counted, so a hall with a great built centrepiece was told that nothing stands out.",
  ),
  reviewSeesBuilt: on(
    9,
    "The review counts what the plan builds and lays itself: an assembly's cells are used ground (blank_lot, dead_space: review/review.ts builtCells), a place of assemblies alone is not told that it stands whole (review/brief.ts), and gravel laid on a level of other ground is a made bed, not bare natural ground (bare_ground). Before, a yard with a great built thing in it was a blank lot, and a track bed was told to grow bushes.",
  ),
  crowdingNamed: on(
    9,
    "What takes the room is named: an area_empty names the areas that hold the area's cells (resolve/level/output.ts coveredBy), and a design is told of a part that takes over half the pieces it may have (arrange/assembly.ts partsOf). Before, an area with no cells was told that it may be empty, outside the level or covered, and a design heard of its pieces only when it had too many.",
  ),
  heldFloorsCount: on(
    9,
    "A height op over a cave's floor that finds the height it sets is not said to change nothing (resolve/level/caves.ts withdrawHeldFloors): it keeps that floor flat and its walls as drawn. Before, the no_effect warning said to remove it, and without it the cave's own shelves rose back over the floor and half buried the walls.",
  ),
  freeSpotsApart: on(
    9,
    "The free spots named to features that cannot stand where they were asked for can all be taken together: none lies on a cell another feature of the plan asks for, nor on a spot already named to another. Before, each was found alone, and two features asked for in one wall were sent to the same cell.",
  ),
  backedRoomWords: on(
    9,
    "A word with two meanings (cells, hall, bar, bed ...: gen/doubleWords.ts) names what a room is for only as the whole name or in company: another word of that use in the room's name, tags or notes or in what the map says of itself, or a word of the place where it has that meaning; otherwise the room is furnished plainly (the kind `common`). Before, the word alone decided: the cells of a comb became a gaol nobody keeps, with rubble on its floors.",
  ),
  keptRoomsSwept: on(
    9,
    "A kept-up room is swept: a room or corridor with no wear on a built floor takes no ground cover, and one the plan states intact (itself, or the place around it when its own words say nothing: resolve/character.ts statedIntact) has no wear, no rubble at its walls and no remains, whatever its theme's finish or its kind. `roomDress: false` keeps ground cover and wall-foot rubble out of the level's rooms too. Before, a polished hall stated intact on a level that asked for no dressing was strewn with pebbles, rubble and bones.",
  ),
  slopeLines: on(
    9,
    "An assembly's line of props is laid at any slope (arrange/assemblyChain.ts): a stretch straight up is built, and each piece of a rising stretch stands as far along as still overlaps the one before, on the written line. Before, an upright stretch was refused, and a rising one took a piece for every step up and every length along, more than its line needs.",
  ),
  assemblyWalk: on(
    9,
    "Where people can go on, in and under an assembly is measured from its pieces where it stands (arrange/assemblyWalk.ts), and told: a way it states that fails is a warning, a floor it states that nobody can stand on or reach is a note (verify_assembly_walk). A lifted placement is meant to hang: nothing under it is a note, not a warning. A design placed with `use` brings its floors along, so pieces standing on them stay where they are. Before, nothing was measured, a lift was a warning, and a used design's floors were forgotten.",
  ),
  roundBodies: on(
    9,
    "An assembly's `sweep` is built: a round hollow body round a path in any direction (arrange/assemblyBody.ts), in level courses of the listed piece that suits its thickness, single pieces where it is about one thick, and refused when lines of sight from inside get out through its skin. Before, the word was unknown.",
  ),
  bodyOpenings: on(
    9,
    "A `sweep` takes cuts, boxes no piece of its skin reaches into, and level floors cut to fit its inside (arrange/bodyFloor.ts); a floor counts as one people are meant to stand on, and is a warning where nobody can reach it. Before, the words were unknown.",
  ),
  assemblyWays: on(
    9,
    'A placed assembly with no claim takes the space its pieces take, measured where it stands (arrange/walkCells.ts): people go wherever they leave room, the cells nobody can stand in are kept from other things, what the plan sets on its floor stands on it, and assembly_overlaps speaks of the ways it blocks and of pieces that run through each other. `claim: "none"` is built: decoration that blocks nothing. Before, every placement was solid over all its cells and "none" was refused.',
  ),
  relativesJoin: on(
    9,
    "The pieces a plan remembers of the GM's install (MapPlan.relatives, written by the app when the plan is made) join the palette roles of the piece each is a relative of, at half its weight (palette/relatives.ts palettesOf), wherever that plan is resolved, built, checked, drawn or reviewed. Before, a piece no palette names was only for assemblies.",
  ),
  waterAsDrawn: on(
    9,
    "Water drawn as a line that does not cross the map is laid where it is drawn, and does not wander off it: along the map's edges, with both ends on one edge, or a ring (resolve/water.ts crosses). A crossing river is laid as before, and a feature_moved note says where, when that is not where it was drawn. Before, every such line was taken for a river, its inner points were pushed a fifth of the map inland and it was carried on to the opposite edge, and nothing said so.",
  ),
  courseWhole: on(
    9,
    "A chasm, rift or channel is cut from end to end (resolve/chasm.ts joinCourse): the cells its centre line runs through are cut and joined side by side, and only a stray cell beside it goes. Before, the chamfered corners of a narrow, slanting course cut it into pieces and only the largest was kept, so a stream two cells wide lost whole stretches, most often its ends, and nothing said so.",
  ),
  bridgeFindsBanks: on(
    9,
    "A chasm's bridge stands where there is floor beyond both its ends, the nearest such place to where it was asked for, at most 8 cells along the chasm (resolve/level/chasms.ts spanWithBanks), and the ragged outline of the map leaves those banks. Before, it was laid at the very place asked for, and ended over nothing where the chasm or stream ran along the map's edge.",
  ),
  waterNamed: on(
    9,
    'What the walk says of water is true of water (resolve/playability.ts): an area of water that lies open to the ground but below its banks, like a channel an op cuts, is nobody\'s place (WalkGraph.channel), and a place or ground only water cuts off names that water and asks for a bridge (cutByWater). Before, such an area was "walled in", with an error, and a room a river ran through could not be reached, with no word of the river.',
  ),
  dressingHasPiece: on(
    9,
    "Generated dressing is only what can be built (resolve/level/features.ts addGenerated): where its cell's theme has no piece for it (a cliff's rocks where the cliff runs on into a built theme), it is built in the first of the level's themes that has one, and left out when none has. Before, it was dropped by the build, with a warning no edit of the plan could answer.",
  ),
} as const satisfies Record<string, SwitchDeclaration>;

/** The name of a behaviour switch: a key of SWITCHES, so a misspelt `profile.name` is a compile error. */
export type SwitchName = keyof typeof SWITCHES;

/** A value a generator sets, from that generator on (until a later step replaces it). */
interface TuningStep<T> {
  readonly since: GeneratorVersion;
  readonly value: T;
}

/** How a ragged floor opening is cut: noise grain and threshold of the rim bites, share kept, lobe threshold. */
export interface OpeningOutlineTuning {
  readonly grain: number;
  readonly cut: number;
  readonly keepShare: number;
  readonly lobeCut: number;
}

/**
 * The detail budget (plan §5): detail pieces per footprint tile by what the tile is (a room or corridor, a built
 * exterior: building footprints, courtyards and bridges, natural ground), and the ceiling of a whole map; a level's own
 * ceiling is ARRANGE_LIMITS.piecesPerLevel. Read by resolve/recipes/budget.ts only.
 */
export interface DetailBudgetTuning {
  readonly interior: number;
  readonly builtExterior: number;
  readonly natural: number;
  readonly perMap: number;
}

/** Numbers a generator sets. Each tuning starts with a step for generator 1; a later step replaces it from there on. */
const TUNINGS = {
  openingOutline: [
    { since: 1, value: { grain: 1.6, cut: 0.3, keepShare: 0.55, lobeCut: 0.74 } },
    // deeper bites at a coarser grain, so the outline reads as broken rather than as a nibbled rectangle
    { since: 4, value: { grain: 2.2, cut: 0.36, keepShare: 0.45, lobeCut: 0.6 } },
  ],
  // (only detail recipes read it, and they start in generator 5)
  detailBudget: [
    {
      since: 1,
      value: { interior: 3, builtExterior: 2, natural: 1.5, perMap: 24000 } satisfies DetailBudgetTuning,
    },
  ],
} as const satisfies Record<string, readonly [TuningStep<unknown>, ...TuningStep<unknown>[]]>;

/**
 * Plan vocabulary a generator adds to what the one before understood: feature types (wherever a plan names one: a
 * feature, a scatter op), level fields and area fields.
 *
 * The rule, the same for every kind: a word used below its generator is refused by validation (plan/validate.ts
 * `checkVocabulary`, an error with code `schema`). That is what the released generator did before the word existed,
 * since its own schema did not know it, so a released generator's plans validate exactly as they did when it shipped.
 * The schema accepts the word for every generator (one schema serves every plan); validation holds each plan to its
 * own generator's words. A new kind of word gets a key here and a check there.
 */
interface VocabularyDeclaration {
  readonly featureTypes: readonly string[];
  readonly levelFields: readonly string[];
  readonly areaFields: readonly string[];
  /**
   * Fields of the plan itself (MapPlan) that exist only from a generator on. Optional: absent below 8, so the
   * released profiles keep their exact shape; read as empty when absent.
   */
  readonly planFields?: readonly string[];
  /** Words an assembly is written in, as plan/assemblies.ts `wordsOf` names them. Optional as planFields is. */
  readonly assemblyWords?: readonly string[];
}

/** The words each generator adds; one that adds none has no row. */
const VOCABULARY: Readonly<Partial<Record<GeneratorVersion, VocabularyDeclaration>>> = {
  4: { featureTypes: ["clutter", "shelf_line"], levelFields: ["roomDress"], areaFields: ["purpose"] },
  7: { featureTypes: [], levelFields: ["objects"], areaFields: [] },
  8: { featureTypes: [], levelFields: [], areaFields: [], planFields: ["assemblies", "pieces", "kits"] },
  9: {
    featureTypes: [],
    levelFields: [],
    areaFields: [],
    planFields: ["relatives"],
    assemblyWords: [
      "ring axis",
      "ring centre of 3",
      "along smooth",
      "along list of pieces",
      "along arc",
      "sweep",
      "ways",
    ],
  },
};

/** The plan vocabulary one generator understands (what it added and what the generators before it did). */
export interface GeneratorVocabulary {
  readonly featureTypes: ReadonlySet<string>;
  readonly levelFields: ReadonlySet<string>;
  readonly areaFields: ReadonlySet<string>;
  readonly planFields?: ReadonlySet<string>;
  readonly assemblyWords?: ReadonlySet<string>;
}

export type GeneratorProfile = {
  readonly version: GeneratorVersion;
  /** Plan vocabulary this generator understands beyond the base set. */
  readonly vocabulary: GeneratorVocabulary;
} & { readonly [K in SwitchName]: boolean } & {
  readonly [K in keyof typeof TUNINGS]: (typeof TUNINGS)[K][number]["value"];
};

/** What a switch is and when it starts, by name: the table the profiles are built from. */
export const SWITCH_DECLARATIONS: Readonly<Record<SwitchName, SwitchDeclaration>> = SWITCHES;

const SWITCH_NAMES = Object.keys(SWITCHES) as SwitchName[];

function profileFor(version: GeneratorVersion): GeneratorProfile {
  const upTo = GENERATOR_VERSIONS.filter((v) => v <= version);
  const switches = Object.fromEntries(SWITCH_NAMES.map((name) => [name, SWITCHES[name].since <= version]));
  const tunings = Object.fromEntries(
    Object.entries(TUNINGS).map(([name, steps]) => [
      name,
      steps.filter((s) => s.since <= version).reduce((_, s) => s, steps[0]).value,
    ]),
  );
  const words = (key: keyof VocabularyDeclaration): ReadonlySet<string> =>
    new Set(upTo.flatMap((v) => VOCABULARY[v]?.[key] ?? []));
  return {
    version,
    ...switches,
    ...tunings,
    vocabulary: {
      featureTypes: words("featureTypes"),
      levelFields: words("levelFields"),
      areaFields: words("areaFields"),
      ...Object.fromEntries(
        (["planFields", "assemblyWords"] as const).flatMap((key) =>
          upTo.some((v) => VOCABULARY[v]?.[key] !== undefined) ? [[key, words(key)]] : [],
        ),
      ),
    },
  } as GeneratorProfile;
}

/** Every generator's profile, by version. */
export const GENERATOR_PROFILES: Readonly<Record<GeneratorVersion, GeneratorProfile>> = Object.fromEntries(
  GENERATOR_VERSIONS.map((v) => [v, profileFor(v)]),
) as Record<GeneratorVersion, GeneratorProfile>;

/**
 * The profile of a plan's generator. Takes a plan, a resolved plan or a version number (a placement grid's
 * `generator`); it is a table lookup that returns the same object for the same version, so call it where it is needed.
 */
export function generatorProfile(subject: { readonly generator: number } | number): GeneratorProfile {
  const version = typeof subject === "number" ? subject : subject.generator;
  const profile = (GENERATOR_PROFILES as Partial<Record<number, GeneratorProfile>>)[version];
  if (!profile)
    throw new Error(`unknown generator version ${String(version)} (known: ${GENERATOR_VERSIONS.join(", ")})`);
  return profile;
}

/**
 * Plan vocabulary that exists only from a generator on, with that generator: derived from the profiles' `vocabulary`.
 * Validation refuses a word below its generator (see VocabularyDeclaration).
 */
export const VOCABULARY_SINCE: {
  readonly [K in keyof GeneratorVocabulary]-?: Readonly<Record<string, GeneratorVersion>>;
} = (() => {
  const since = { featureTypes: {}, levelFields: {}, areaFields: {}, planFields: {}, assemblyWords: {} } as {
    [K in keyof GeneratorVocabulary]-?: Record<string, GeneratorVersion>;
  };
  for (const v of [...GENERATOR_VERSIONS].reverse())
    for (const kind of Object.keys(since) as Array<keyof GeneratorVocabulary>)
      for (const word of GENERATOR_PROFILES[v].vocabulary[kind] ?? []) since[kind][word] = v;
  return since;
})();
