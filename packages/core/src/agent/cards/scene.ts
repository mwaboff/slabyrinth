/** The technique cards of the family "Scenes" (generator 8, card set 1; agent/cards/card.ts says the format). */
import type { TechniqueCard } from "./card";

export const SCENE_CARDS: readonly TechniqueCard[] = [
  {
    id: "scene.layered-ground",
    title: "Dress open ground in layers, thickest at boundaries",
    when: "Open ground that reads as one flat surface (a clearing, a cave floor, a trampled field). Not a floor meant to read clean, nor the clear lane. An object's own ground pad: see scale.ground-pad-and-footing.",
    how: "Make the ground a zone with `condition` and `wealth`; the base lays soft ground, pads and cover by them. Add `scatter` of `ground_cover`, `edge_dressing`, `small_detail` (`avoid` paths) hugging fences and wall feet. Layers: soft base, pads 0.25 up where structure or paths are, flat cover, decals, rocks and tufts.",
    numbers:
      "decals over 25–35 % of open ground, at least half within 1.5 of a boundary (1 set); cover 1.5–2 pieces per covered tile, overlapping 0.2–0.4, 50–96 % off the grid (3 sets); rock and weed clusters of 2–4, one per 1–2 tiles of boundary (1 set).",
    overlap:
      "Sink cover and tufts 0.3–0.5 of their height; let cover bleed into walls. Flat pieces overlapping at one height flicker: step each by 0.02 or abut.",
    pitfalls: "Even coverage reads as a carpet. Cover on a lane cell breaks the walk.",
    seenIn: "5 sets. Examples: a work site, an animal pen, a trampled verge.",
    tags: "ground floor decal cover debris mud boundary layers battlefield weeds rocks tufts zone",
  },
  {
    id: "scene.edge-clutter-lane",
    title: "Clutter on the boundary, a clear lane, a zoned space",
    when: "A bounded open space where people work or gather and loose things must not block movement. Not a deliberate open arena or a play clearing.",
    how: "Put loose things against fences, wall feet and large objects; keep the middle clear. Zone it like a room: a marked point within 3 of the gate, stores on the boundary, the work focus mid-space, lanes between. Plan: `dress` the enclosure by its id, or `scatter` `crate`, `barrel`, `edge_dressing` over a shape with the lane in `exclude`.",
    numbers:
      "at least 75 % of loose things within 1 of a boundary or large object, in groups of 2–3 of one kind 0.25–0.35 apart (4 sets); central lane 0.4–0.45 of the width, lanes at least 2 wide and about 90 % empty; boundary clutter over about 30 % of the open ground (3 sets).",
    overlap: "Things in a group touch; sink ground items 0.3–0.5 of their height.",
    pitfalls:
      "Evenly spaced props in a ring read as a fence. One lone item in the open is a focal point; many are litter.",
    seenIn: "5 sets. Examples: a work site, a service alley, a vehicle yard.",
    tags: "clutter edge boundary lane yard wall fence zone stores gate focus walk litter",
  },
  {
    id: "scene.focal-density",
    title: "Gather detail at working points; keep calm between",
    when: "Any area where pieces are limited and the eye should go to openings, working points, ends and one feature. Not where everything is a focal point.",
    how: "Rank the places: entrances, the working point, ends, one feature. Spend detail there first, on the two or three kinds that say what the place is for. Leave plain stretches between. Plan: a high `density` of `scatter` and `dress` presets on small shapes round the ranked places, 0.1–0.2 elsewhere; one cluster, not an even spread; one debris swath, not uniform debris.",
    numbers:
      "detail 2–8 times denser at working points than on calm stretches (4 sets); the busiest 3-tile band at least 3 times the median band; boundary at least 2 times the centre (3 sets); a debris swath over 15–35 % of the area (1 set).",
    overlap: "none; this decides where pieces go, not how they join.",
    pitfalls:
      "Detail spread evenly reads as clutter. A focal point hidden behind a mass fails. Calm stretches must be clear, not unfinished.",
    seenIn:
      "4 sets. Examples: a building front richest at door and roofline; a passage plain between dressed junctions.",
    tags: "focal density detail contrast calm hierarchy cluster swath entrance working point",
  },
  {
    id: "scene.vignette",
    title: "A small cluster or cue that implies an event",
    when: "A corner, island or verge (not a dead end the base fills) where the GM can narrate something (a broken-down object, a spill), or one quiet cue in a tidy place. Not on the main path; not everywhere.",
    how: "One anchor object plus 3–8 related items within 2–3, from three or more categories (litter, a light or warmth source, a personal item), against a boundary. Tidy places get one cue (a seat turned, a dropped tool); working places three or more. A trail: 15–25 decals along one edge. Plan: `dress` `campsite`, `barricade` or `collapse`, or features (`bones`, `crate`, `campfire`, `debris`).",
    numbers:
      "one per 150–300 tile² of dressed area (2 sets); clusters of 4 or more props of 3 or more kinds within 2.5 (3 sets).",
    overlap: "Items rest on or lean against the anchor; sink ground litter 0.3–0.5 of its height.",
    pitfalls:
      "A cluster on the lane blocks it. One category reads as litter. Repeated everywhere it is wallpaper.",
    seenIn: "4 sets. Examples: a wrecked work machine, a dead traveller, an abandoned bivouac.",
    tags: "vignette story event cluster cue trail corner anchor litter narrate sign use",
  },
  {
    id: "scene.threshold-pair",
    title: "A mirrored pair of lights or figures at a threshold",
    when: "An opening, gate, crossing end or focal object that the base does not light: a gap in an enclosure, a free wall gap, a cave mouth, a doorway in an assembly. Buildings light their own doors (`lighting` `doors`): do not hand-place there.",
    how: "Two like pieces mirrored about the opening's axis: `torch_wall` (needs `wall`), `lantern`, `accent_light`, `tall_marker`, `landmark` either side; in an assembly a `mirror`. A glowing window is thin light strips at each jamb. A back or store door gets one light or none.",
    numbers:
      "light each side at ± (half the opening width + 0.3 to 0.4), 1.2–1.4 up (4 sets); like figures ±1.25–1.5 at a door, ±2.0–2.5 at a focal object, ±0.6 for small lights on a raised focal; a ring of 4 facing out on a summit (3 sets).",
    overlap: "none; pairs stand free, a wall light touches its wall.",
    pitfalls: "Only one side lit. Mirrored about the wrong axis. A pair on every door reads as a rule.",
    seenIn: "6 sets. Examples: a gate, a hatch, a cave mouth.",
    tags: "threshold pair light door gate guardian mirror torch lantern symmetric entrance focal figure",
  },
  {
    id: "scene.lights-on-rhythm",
    title: "Lights on the structural rhythm, dark between",
    when: "A long edge, row of supports, path or roofline where light should give depth and scale. Not a place meant dark, nor a flat evenly banded space.",
    how: "Light each bay or support, never an even grid: one per face of a pier at bay intervals; lamps in a row along a path edge facing it; hung lights at each corner and side midpoint under an overhang. Mirror on opposite edges, denser near openings; leave 20–40 % of the floor farther than 3 from a light. Plan: `Level.lines` kind `lanterns`, `dress` `street`, or `lantern` and `accent_light` features on the rhythm.",
    numbers:
      "wall lights 1.5–3 apart at 0.65–0.75 of the storey, about 1 per 4.5 of aisle (4 sets); 0.5–2 lights per 10 floor tiles; path lamps 6–9 apart (2 sets).",
    overlap: "none; lights hang from or touch what carries them.",
    pitfalls: "Even spacing without a reason reads as a grid. Lights on every bay of a place meant dim.",
    seenIn: "5 sets. Examples: a colonnade, a path, a covered platform.",
    tags: "light rhythm bay pitch dark pools lamp row eave corner pier path street spacing",
  },
  {
    id: "scene.light-regime",
    title: "Choose one lighting regime per place",
    when: "Setting how a scene or quarter is lit: mood first (dim, bright, dark), then where lights go. Lights reach about a tile; brightness is the GM's board lighting. Never add lights to brighten a place.",
    how: "State `light` on the level, a zone or a room; the base follows. Gathering places: a light per table or seat group; private spaces at least 1 each; command spaces brightest; stores unlit, one light from the lit side; a grand place one bright focal source and a dim edge; an abandoned place dark, lit only where someone lives. Hand-place only what the base does not light: open ground, assemblies.",
    numbers:
      "per 10 floor tiles, gathering 1.4–4.7; rhythm-lit passages 0.5–2; evenly banded 3–4.3; focal glow 0.4–0.5 plus the focal; stores 0–0.8; abandoned with an occupied pocket about 0.1, 2–3 in the pocket (6 sets).",
    overlap: "none; a light rests on or hangs from what holds it.",
    pitfalls: "Worn is not dark: worn places in use keep their lights.",
    seenIn: "6 sets. Examples: a gathering room, a long passage, a ruined hall.",
    tags: "light regime mood dim bright dark occupancy table candle focal glow store abandoned per 10 tiles",
  },
  {
    id: "scene.entrance-sequence",
    title: "The approach, the door and its porch",
    when: "A main entrance people read from afar and walk to: a front door, a gateway, a long ceremonial approach. Not a back or service door (one marker is enough).",
    how: "Door on the front's axis, reached by a path connected to the cell in front of it. Optionally raise the floor 1 with steps (`plinth` with `approach`, or a roofed `attachments` porch). Light pairs outside and in (offsets: scene.threshold-pair); a sign near the jamb; mirrored planting at the corners, axis clear. Set-back variant: sign at the gate, door 3–5 in. A long approach carries a light pair at every landing, then every 2.0.",
    numbers:
      "platform 1 deep, roof 1 beyond it, 1–2 steps; stair a third of the front's width; one ornament on the axis about 3 out (3 sets).",
    overlap: "none beyond the kit's own joints; steps overlap the platform edge about 0.05.",
    pitfalls: "A path joined to the structure, not its front cell. A porch on every door.",
    seenIn: "6 sets. Examples: a building front, a gate, a ceremonial stair.",
    tags: "entrance approach porch door sign light pair steps axis set-back forecourt path landing",
  },
  {
    id: "scene.growth-at-edges",
    title: "Growth at the foot and in the masonry",
    when: "Where a built edge meets ground (a wall foot, fence line, kerb, an assembly's base) and, in old masonry, on ledges and corners. Buildings get a foot strip from the base by `condition` and `growth`; use this for what it does not plant. Not on a door face or a kept public front.",
    how: "A 1-wide strip of low cover from a flat ground-cover piece, a shrub every 2–3, climbers on unused faces only (amount by condition: scene.wear-by-distance). In old masonry bury a round-crowned plant so only the crown shows, at ledges, pier tops, window heads, inner corners. Plan: `growth`, `wall_dressing` (`vines`, `roots_wall`), `scatter` `ground_cover` over a path-shaped `shape` 1 wide.",
    numbers:
      "strip cover at least 90 % (1 set); weeds sunk 58–97 % of their height along kerbs and wall feet (3 sets); crowns sunk 60–90 %, about two thirds of them at the foot (1 set).",
    overlap: "Sink crowns 0.6–0.9 into masonry; a crown the wall hides is wasted.",
    pitfalls: "Growth on a public front. Even spacing.",
    seenIn: "5 sets. Examples: a building foot, a cave wall, a derelict hull.",
    tags: "growth planting foot wall vines moss weeds ivy crown clump sunk masonry overgrown strip",
  },
  {
    id: "scene.wet-ground",
    title: "Dress the bed under water, or fake a small basin",
    when: "Low ground the board's water will cover (a channel, pool, cistern), or a small basin above the board plane. The GM raises one water plane by hand; a slab holds no second level. Not large raised water.",
    how: "Bed: cut it with `chasm` (floor `water_shallow`, at least a tile deep), then dress it: `scatter` `debris`, `rubble`, `rock`, `bones` with `avoid` not listing water, rock faces at the walls, a sunk platform or broken member; `bank_dressing` on the banks. Basin: in an assembly, thin flat decal pieces just under the rim in 2–3 layers, each 0.02 above the one below, over 6 or more headings.",
    numbers:
      "basin decals thin (a few hundredths), centres a fraction of a decal apart so the surface has no gaps (1 set).",
    overlap:
      "Decals overlap each other only across layers 0.02 apart; keep them 0.02 or more below the rim's top.",
    pitfalls: "A decal basin costs many pieces: small only.",
    seenIn: "3 sets. Examples: a flooded floor, a fountain bowl, a puddle.",
    tags: "water bed basin decal channel pool bank reeds debris wet shallow cistern fountain surface",
  },
  {
    id: "scene.sibling-variety",
    title: "Siblings differ; the units inside one repeat",
    when: "Several things of one kind side by side: plots on a frontage, tents round a fire, stalls in a row, rooms of one use. Not where the brief asks for a uniform issue.",
    how: "Leave unset what the base draws from a seed: give each building its own `use` and a `wings` footprint of its own width and depth, mix `Level.stalls` `goods`, state `wealth` and `condition` per quarter with zones. For a placed assembly write two or three designs; neighbours change heading by a quarter turn and at least one slot. Inside one unit keep the frame regular: identical bays, one token each.",
    numbers:
      "neighbours differ in at least 2 of shape, height, tone, material, use; heights clearly differ somewhere in a row; plot widths 4–12; bays identical within ±0.15 of pitch (3 sets).",
    overlap: "none; this is choice of design, not joins.",
    pitfalls: "A row of equal plots reads as a pattern. Varying every part inside one unit reads as noise.",
    seenIn: "5 sets. Examples: a frontage, a row of pens, a ring of tents.",
    tags: "variety siblings neighbours row street repeat stamped differ plot width use token massing quarter",
  },
  {
    id: "scene.placement-context",
    title: "Place a module by context, facing, grouping, count",
    when: "Placing a premade module or assembly several times (a stall, tent, small landmark, planted plot) so any can swap for any. Not for ground meant to read as wild.",
    how: "State per module: context (road edge, gate, enclosure, door, crossing, clearing, water edge); facing (front toward the nearest path or group centre, nearest quarter turn in `rot`); grouping (alone, pair, ring or arc of 3–6, a row); count per area. Plot modules on one footprint unit (1, 2 in a row, 2 by 2), filled to the edge, 0–2 of lane between. Place with `stamp` and `claim` solid; paths `connect` to the front cell.",
    numbers:
      "front within 2 of a path; clearance footprint plus front run-out plus 1 round; rows at footprint plus 1–2; a structure covers 58–78 % of its unit (2 sets, partly inferred).",
    overlap: "none between modules; their edges stay clear.",
    pitfalls:
      "Neighbours with the same slot values and heading read as stamped. A claim larger than its unit blocks neighbours.",
    seenIn: "2 sets. Examples: stalls facing a lane, tents round a fire, lots along a road.",
    tags: "placement context facing grouping count clearance module stamp ring row path claim unit footprint swap",
  },
  {
    id: "scene.gated-enclosure",
    title: "A fence ring with one worn, dressed gap per side",
    when: "A bounded plot that people or animals enter and leave. Not a sealed place or a single straight run.",
    how: "An `Enclosure` with `wall` (fence, hedge, palisade, low_wall), `gates` where traffic comes from (one centred gap, or one per side on a big plot; width 1–3, two side by side for a wider gap) and `floor`. Dress the gap: bales or crates across it, or a gate of two uprights. Wear patches (mud, trampled soil) at gaps and corners by `scatter` of `ground_cover`. Dress the outside along the boundary.",
    numbers:
      "a gap up to a quarter of its side on big plots; wear on 6–15 % of ground tiles near gaps and corners; outside dressing sparse along the fence, more at corners.",
    overlap: "A gate's uprights sink 0.25; wear tiles lie flat.",
    pitfalls: "A clean gap looks unused. A gap facing away from every path.",
    seenIn: "2 sets. Examples: a paddock, a palisade, a cordon.",
    tags: "enclosure fence gate gap wear yard pen garden palisade hedge boundary worn corner",
  },
  {
    id: "scene.upright-field",
    title: "A dense field of upright things, with a margin or paths",
    when: "A ground area that should read as one crop or one hazard made of many small uprights. Not natural ground, where nothing stands in rows.",
    how: "Tended: plots split by 1-wide paths, rows along the plot's long axis, one kind per plot, tallest at the back, each plant at its own heading. Hazard: thin uprights at near-random spacing on one heading across most of the floor, with a margin for remains, a lost item and a warning on the approach. Plan: `scatter` (`density`, `minSpacing`, `randomRotation`), `bone_pit`; denser than one per cell is an assembly `grid` with `vary`.",
    numbers:
      "plants at about 1.3 times their own width, rows about half that pitch apart, 65–97 % off the grid, height jitter under a tenth of a plant (1 set); hazard uprights cover most of the floor, a margin the rest.",
    overlap: "Uprights on a raised surface sink so only 0.1–0.3 breaks it.",
    pitfalls: "A field with no margin or path is unplayable. Identical headings read as stamped.",
    seenIn: "2 sets. Examples: a vegetable bed, a stake pit, a reed bed.",
    tags: "field rows crops hazard spikes stakes bed margin grid dense uprights garden trap pit",
  },
  {
    id: "scene.asymmetric-planting",
    title: "A big planting on one side, a small one on the other",
    when: "A built mass with an axis (an approach, mirrored pairs) in open ground that needs life: the structure mirrors, the planting does not. Not natural ground with no axis, nor a formal avenue.",
    how: "Group by flank: one large plant or cluster (`landmark`, `cluster_tall`) off the axis on one side and a smaller one (`undergrowth`) off the other; a loose row of tall growth on one flank only; ground within 1.5 of the structure empty. Plan: two `scatter` ops with different `shape`, `density` and `seed`, a ring in `exclude`, the approach clear.",
    numbers:
      "small planting about four fifths as far off the axis as the large one; empty ring at least 1.5 round the structure (3 sets).",
    overlap: "Plants within a group touch and overlap; none reach the structure.",
    pitfalls: "Equal planting on both sides is stamped. A row on both flanks. Planting on the approach axis.",
    seenIn: "3 sets. Examples: a formal garden, trees beside a civic building, rocks at a cave mouth.",
    tags: "planting asymmetric balance trees axis approach flank garden evergreen empty ring scatter",
  },
  {
    id: "scene.ruin-in-events",
    title: "Damage is a few whole-bay events, not noise",
    when: "A wall run, enclosure wall or assembly that should read as ruined by an event. Buildings with `condition` `ruined` do this themselves; use this by hand for the rest.",
    how: "Keep the bones, then pick a few events. In an event bay the wall breaches over about a quarter of its length (a ragged U, one cell open to the floor), the roof over it is holed, the floor above is joists, the opposite wall notched. Elsewhere tops stay long level runs with a few large steps; a free end tapers. Plan: wall runs `remove`, `roof.broken` up to 0.6, `floor_opening` `collapse`; in an assembly write the event bay as a separate broken `use`.",
    numbers:
      "most neighbouring tops equal, the rest steps; most of the wall length stays above half height; more events for heavier ruin, fewer for light.",
    overlap: "Rubble and growth lie against what stands.",
    pitfalls: "Not on the entrance or focal bay below heavy. Random holes or uniform jitter read as noise.",
    seenIn: "3 sets; numbers from 1 set. Examples: a roofless hall, a breached wall, a half-built palisade.",
    tags: "ruin collapse breach bay event roof joists wall top ragged condition ruined damage notch severity taper",
  },
  {
    id: "scene.graded-rubble",
    title: "Fallen material graded by distance from the breach",
    when: "At each breach, collapse or fallen member you place by hand (the base grades rubble at its own breaches). Not on an intact wall.",
    how: "Per event: 1–3 big blocks at the breach foot, 2–5 heaps farther out, stones and pebbles beyond; planks and small debris turned freely. Keep a path through the breach. From above, a broken top carries a heap of small rocks. A fallen member of a mirrored set: a stub beside its partners, debris strewn toward the open side. Plan: `rubble`, `debris`, `cave_in`, `rock` features or `dress` `collapse` round the breach.",
    numbers:
      "blocks within 1.5 of the foot, heaps 0.7–5.5 out (median about 3); total 1–3 % of pieces; planks about 70 % off the grid; broken-top heap 10–25 small rocks plus 2–5 cave-in pieces; stub 0.2–0.4 of the member's height, 6–8 heaps 2–4 away (2 sets).",
    overlap: "Blocks sit on the grid; small debris sinks 0.3–0.5 of its height and overlaps neighbours.",
    pitfalls: "Debris spread evenly. A path blocked by rubble. Rubble far from any breach.",
    seenIn: "2 sets. Examples: a cave-in, an avalanche foot, a toppled column.",
    tags: "rubble debris breach graded collapse fallen member stub heap stones blocks distance cave-in",
  },
  {
    id: "scene.wear-by-distance",
    title: "Wear grows away from where people work",
    when: "Setting condition across a whole place. People keep what they use; the rest decays. Not a uniformly derelict place.",
    how: "State `condition` and `wealth` by zone: used and front parts kept, stores, backs and edges more worn. Condition is a layer on a square frame: tiles stay on quarter turns, added work may sag one 0.25 step; show it in what is left lying about (floor items, open containers, makeshift pieces), never in crooked frames, loose-prop yaw or darkness. Climbers only on faces nobody uses; public faces get sunk weeds.",
    numbers:
      "wear props as a share of props: used 4–10 %, stores 20–38 %, back ground about 66 % (run-down; scale down for worn); floor items 10 to 20 % and open containers 7 to 18 % from kept to run-down (1 run-down set against 2 orderly); loose props 23–32 % off the grid at any condition (3 sets).",
    overlap: "none; wear props rest on the ground, sunk 0.3–0.5 of their height.",
    pitfalls: "A crooked frame is broken, not worn. All layers at once reads as chaos.",
    seenIn: "3 sets. Examples: an outer ward, a run-down terrace, a derelict deck.",
    tags: "wear condition weathered run-down zone back front climbers weeds debris leftovers quarter layers square frame",
  },
  {
    id: "scene.path-edge-kerb",
    title: "Gutter, grates and sunk weeds along a path edge",
    when: "The edge of a paved road or lane where it meets the ground beside it. Not a natural trail.",
    how: "The `path` road form (`sidewalk`, `kerb`, `crossings`) and `dress` `street` or `alley` already lay kerb, lamps and bins: keep them. By hand add a 1-wide gutter strip at road level with grates, weeds sunk along both kerb lines (`scatter` over a path-shaped `shape`), paving in 2–3 bands. Vary the gutter cell: identical repeats read stamped.",
    numbers:
      "grates about every 9 tiles; weeds sunk 58–97 % along both kerbs (2 sets); gutter 1 wide (1 set).",
    overlap: "Grates sink to their grille.",
    pitfalls: "Pieces on the carriageway. Weeds across a crossing.",
    seenIn: "5 sets. Examples: a paved lane, a canal path, a service alley.",
    tags: "kerb gutter road edge path sidewalk weeds grate pavement street drain crossing alley paving",
  },
  {
    id: "scene.occupied-pocket",
    title: "Life settles at the edges of an empty place",
    when: "A ruined or abandoned place that someone now uses (a hideout, a lived-in corner, a workroom). Not an untouched ruin.",
    how: "The main space stays empty (at most 1 prop per 10 tiles besides debris). Occupants take the highest defensible room, roofless side bays under a patch roof of cheaper material one storey lower, and the cellar. Plan: `dress` `campsite` there, or `campfire`, `tent`, `crate`, `barrel`; `light` `dark` on the level with a light only at the pocket.",
    numbers:
      "a fire, 1–3 bedrolls, 2–4 containers and 1 cooking item within 1.5, at least 2 clear round; patch roof over 1 bay in 3–4 of a roofless range; lights about 0.1 per 10 tiles overall, 2–3 in the pocket; debris about 2 % of pieces (2 sets).",
    overlap: "Items rest on the ground, sunk 0.3–0.5 of their height; the patch roof sits on the wall tops.",
    pitfalls: "Lit everywhere. Life in the grand space. A pocket with no way in.",
    seenIn: "2 sets. Examples: a ruined hall, a wreck, a derelict block.",
    tags: "camp occupied ruin pocket fire bedroll hideout patch roof reoccupied dark gradient edges",
  },
  {
    id: "scene.keep-view-open",
    title: "Keep big overhead things out of the play view",
    when: "Anything above the floor players move on (canopies, awnings, roofs, banners) seen from an overhead camera. Not decoration over ground nobody plays on.",
    how: "Open or thin it over the play floor: a clearing cut in a canopy, no roof over an open court, awnings rolled. The form still reads from its edges. Plan: `forest` or `woodland` `density` 0.5–0.8 with clearings in `exclude`; `roof.type` `none`, or `roof.broken` up to 0.6; `Level.lines` kept at their 2–3 `height`.",
    numbers:
      "furled or opened forms cost about 2 % of the build's pieces (1 set); nothing hung above 3 tiles over the play floor hides it from a 45° camera (general rule).",
    overlap: "none; furled forms are smaller, not layered.",
    pitfalls: "A canopy over the fight hides tokens. Removing the whole thing loses the silhouette.",
    seenIn:
      "general rule; numbers from 1 set. Examples: a rolled awning, a thinned crown, a roof with no cover.",
    tags: "occlusion canopy awning roof view camera furled clearing overhead play thin open hidden",
  },
  {
    id: "scene.stack-by-weight",
    title: "Stack uses by weight, publicness and rank",
    when: "several levels whose rooms differ in use, where you choose what goes on which level (levels you draw; a structure's upper storeys are shells). Not for one flat level.",
    how: "bulk, heavy and messy uses lowest; working rooms and the public room with its service rooms on the entry level; the many above; the few of rank farthest from the stair and highest. Service rooms adjoin the public room on the side away from the entrance; private rooms lie two or three doors in, through their group's shared room. A symmetric plan doubles services left and right and centres one-offs. Furnish every level (each is seen in a slice); neighbours differ in density.",
    numbers:
      "public room 55–80 % of its level, service 10–30 %, stair 1–11 % (6 sets); private level 75–85 % rooms, 6–25 % circulation (4 sets); bulk level 0.4–1 of the footprint (2 sets).",
    overlap: "none; plan elements.",
    pitfalls: "a level copying the one below reads flat; change its partition plan.",
    seenIn: "8 sets. Examples: a vehicle interior, a public building, a mine.",
    tags: "levels storey stack programme public private service depth rank basement",
  },
  {
    id: "scene.stacked-cores",
    title: "Fix stairs, fires and hatches in one cell per level",
    when: "two or more levels sharing a footprint, where you place the links. Not for levels that meet at one drop.",
    how: "fix the vertical cores before any room. Give the main link (stairs, spiral_stairs or ladder) the same cell on every level it serves, at a room edge opening onto circulation, never inside a private room, its approach clear. A public place runs stairs along the front wall, in from the main door. Heated rooms stand over heated rooms; a service room stands over the room it serves, joined by a trapdoor with a ladder below. Add a second link elsewhere.",
    numbers:
      "one link per 50–130 floor tiles, two or more on a level over about 100 tiles (3 sets); a stair takes 1–11 % of a level (6 sets); one link per 333–520 tiles fails (2 sets).",
    overlap: "none; plan links.",
    pitfalls:
      "one stair column gives one way through; alternate flights to opposite ends of a tall room so the route crosses each gallery. Let no room take the reserved cells.",
    seenIn: "9 sets. Examples: a multi-storey public building, a vehicle interior, a mine.",
    tags: "stairs ladder trapdoor link core fire hatch levels storey section",
  },
  {
    id: "scene.rank-in-space",
    title: "Rank shows in floor, light and a deeper door",
    when: "places of people of different rank (quarters, a household, a garrison) where you size and place rooms. Not where all rooms are equal.",
    how: "the many share small rooms or bays; those of middle rank get a room each; the head gets a suite of two to four rooms joined by one narrow door, each room keeping its own anchor. Reach the head's room through a wider shared room, two or three doors from the stair, its day room one door deeper. State the head's room richer and larger, and light it more than its neighbours.",
    numbers:
      "floor per person about 1–2 : 4–7 : many times that for the head (3 sets); pieces 1 : 5–7 : 15+; lights about 1 per 15–20 tiles : 1 per room : 3–5 per room (3 sets).",
    overlap: "none.",
    pitfalls: "the head's room beside the entrance; every rank furnished alike.",
    seenIn: "4 sets. Examples: quarters of a building, a vehicle interior, a camp.",
    tags: "rank suite head hierarchy depth private hall waiting floor-per-person status quarters",
  },
  {
    id: "scene.void-and-gallery",
    title: "Cut a void so one level looks down into another",
    when: "a tall room, or two levels to join by sight, with open floor under the cut. Not over rock or void, or a room that must stay hidden.",
    how: "on the upper level add a floor_opening (kind balcony, with a rim) over the middle of the room below, which has a tall wallHeight or lies 4–4.5 down. Ring it with a 1-wide corridor area, the gallery, with rooms off it, one door each. Hang a chandelier through the void; seats at the rim face out. A loft is the same cut over half the plan, away from the focal wall. A focal object may stand over its source, seen through the hole.",
    numbers:
      "void 35–55 % of the upper level over 100+ tiles (2 sets), 9–25 % over 40–100 tiles (2 sets); smallest 3 × 3 (3 sets); walkway 14–25 % of the level; levels about 4.5 apart (2 sets).",
    overlap: "none; an opening cuts the floor.",
    pitfalls: "a gallery nobody can reach; a void with no light; no rim on a walked edge.",
    seenIn: "5 sets. Examples: a storage loft, a reading stack, an atrium.",
    tags: "void gallery balcony floor_opening mezzanine loft chandelier overlook levels",
  },
  {
    id: "scene.hall-bay-rhythm",
    title: "A big room reads grand by bay, height and levels",
    when: "the largest room of a level, about 100 tiles or more, that should read grand, not empty. Not for rooms under about 60 tiles, or working rooms.",
    how: "repeat one bay: pillar features on a square grid at the bay pitch, or in a long narrow room two big columns on the long axis at the third points. Raise the room's wallHeight above its neighbours; where wide, make the middle volume taller than side aisles. Add a second level or a void (see void-and-gallery), the tallest part over the entrance. Wall faces may be dressed up to half their height; detail goes on the furniture, the perimeter stays calm.",
    numbers:
      "at least 9 bay repeats (2 sets); in a long narrow room, columns well off the walls; height under the width.",
    overlap: "none; columns stand on the floor.",
    pitfalls: "columns across the main lane; one level with no rhythm reads as empty floor.",
    seenIn: "4 sets. Examples: a worship space, a water store, a covered market.",
    tags: "hall pillar column bay rhythm grand thirds height aisle clerestory piers wallHeight volume",
  },
  {
    id: "scene.zone-big-room",
    title: "Zone a big room by furniture, not walls",
    when: "one open room of about 50 tiles or more that serves several uses. Not where the uses must be shut apart.",
    how: "split by floor finish, barriers and furniture. A very large room runs an arrival zone (a counter across the axis just inside the door), a focal zone at the centre, a quiet end, and a ring lane behind the columns. A mid-size room gives each zone its own display type: a row of stands, a low plinth, a two-sided tall island, a heap in a corner. A free-standing row across a room splits service from seating. Stock stands on both long walls in tiers with a clear aisle between.",
    numbers: "3–5 zones in 50–100 tiles, clear 75–81 % (3 sets); aisle 1.5–2 wide (3 sets).",
    overlap: "none.",
    pitfalls: "a tall island with under 0.8 clear on a side; one kind of goods all along.",
    seenIn: "5 sets. Examples: a public room, a sales floor, a storage floor.",
    tags: "zone hall axis arrival focal aisle display goods stock store split service room open-plan",
  },
  {
    id: "scene.raised-focal-floor",
    title: "Raise the focal floor by small axial steps",
    when: "a room with one focal point (a seat of command, an object of worship, a display), or an approach that should build to one. Not for rooms with no focus.",
    how: "a platform terrain op under the focal feature on the room's axis: 2–3 tiers, rise 0.5 each (or +0.5, +0.5, +0.25), stairs on the approach side, topMaterial changed. Put the focal piece on the axis at the back wall, flanked by a matching pair (braziers, banners) and brightest per tile. A round or square room can take one tall lit centre, rings stepping out and up. Gate, focal and far stair lie on one axis. Where a use changes, change the floor finish or step one rise.",
    numbers:
      "total rise 1.25–2.0, or about 20 % of the wall height (3 sets); flight 1/5–1/3 of the room width (3 sets); a flank pair close either side of the focal (3 sets).",
    overlap: "none; steps sit on solid ground.",
    pitfalls: "a rise over 0.5 needs stairs; platforms cut only into open floor; a flank pair off the axis.",
    seenIn: "5 sets. Examples: a ceremonial alcove, a stage, a raised control deck.",
    tags: "dais platform focal raised steps axis flank throne altar floor stairs",
  },
  {
    id: "scene.rooms-touch",
    title: "Rooms share walls; corridors only where needed",
    when: "drawing a complex of rooms. Not for open ground, caves, or chambers that are separated on purpose.",
    how: "let rooms touch and chain them door to door with openings between pairs; the clear middle of each room is the route. Use a corridor route only where a link must pass something. A level of four or more like rooms takes one straight spine with rooms on both sides, crossed once by an entrance hall, stairs at the ends. Over a hall, rooms hang off a 1-wide gallery instead (see void-and-gallery).",
    numbers:
      "corridor floor a small share of a level; small levels under about 120 tiles need no corridor (4 sets).",
    overlap: "none; shared walls are made on the boundary.",
    pitfalls:
      "a long corridor with a door every cell reads as a plan, not a place; opposite doors fit rows of identical rooms, offset them elsewhere.",
    seenIn: "6 sets. Examples: a cave of chambers, a deck plan, a block of like rooms.",
    tags: "layout rooms touch corridor spine circulation door chain complex adjacency route passage wall",
  },
  {
    id: "scene.size-mix",
    title: "Mix room sizes and narrow the way before the big one",
    when: "a complex of about eight or more rooms with one climax. Not for a single room or a row of units.",
    how: "one giant room, a few large, many medium, some small; make the climax at least twice the next. The narrowest links come right before it, so the opening of the big room is felt. Size by use (cells small, social rooms middle, a hall large).",
    numbers:
      "medium rooms the most, large the fewest; cell 7–12, social 15–21, hall 36–72 tiles (6 sets); no more than 3 same-size rooms in a row; the narrowest links just before the climax.",
    overlap: "none.",
    pitfalls: "every room near one size; a climax no bigger than its neighbours.",
    seenIn:
      "general rule (level design); numbers from 6 sets. Examples: a settlement, a cave system, a deck plan.",
    tags: "size mix climax rooms narrow link squeeze large small medium variety layout",
  },
  {
    id: "scene.ways-and-heights",
    title: "Several ways in, loops that climb, drops with a way back",
    when: "an option for a complex of many rooms or several levels, where play should offer choices of route. Not for a one-room map or a place meant as one guarded path.",
    how: "several entrances on different sides and heights (stairs link, ladder, door at the edge); one is the lit main one. A loop or two, one climbing. A level change can start big (a pit) and continue small (ledges, lofts, galleries, floorHeight steps). A drop is high ground for one side: give the low side its own exit. A hidden place sits on a ledge reached by ladder or trapdoor. Rails on walkways; hazard rims open.",
    numbers:
      "a drop of 3 or more reads as high ground (general rule); entrances and loops scale with the room count (one set: no fixed count).",
    overlap: "none; this is layout.",
    pitfalls:
      "one way in and out; a height nobody can reach is scenery; hiding the only route to a required room.",
    seenIn:
      "general rule (level design); 1 set measured. Examples: a mine, a canyon path, a vehicle interior.",
    tags: "entrance exit loop route secret ladder trapdoor climb height drop overlook rail ledge layout",
  },
  {
    id: "scene.openings-by-role",
    title: "The opening says what the link is",
    when: "choosing opening kinds between rooms and at entrances. Not where the plan names none and the app chooses.",
    how: "double doors on hub links; a single door inside a suite; an archway or open edge between two public rooms; bars where a lane must stay visible; locked or secret only where the story hides. The finest piece only on the climax door. The main door opens straight into the main room, its anchor in view; the 2–4 tiles inside stay clear. Inner doors sit 0.5–1 from a corner, not in it, so the long wall stays whole. Partitions are thinner than outer walls, as open as the edge is public.",
    numbers:
      "anchor 3–7 from the door, about half the length in a long room (7 sets); clear zone 2–4 inside an outer door (3 sets).",
    overlap: "none.",
    pitfalls: "a door in a corner; one kind of door everywhere.",
    seenIn: "8 sets. Examples: a fortified building, a public building, a vehicle interior.",
    tags: "door opening archway double partition entrance anchor corner bars role hub link wall",
  },
  {
    id: "scene.furniture-groups",
    title: "Furniture in groups: seats facing in, fire with seats",
    when: "you place furniture yourself or build an interior piece: a room with no purpose of its own, a story corner. Not in rooms named for a purpose, which dress themselves.",
    how: "fix a main piece with its companions at set offsets in a `group` (a seat behind it, a small top with a light) and repeat it. A table takes 3–4 seats on a ring facing in, tucked under the rim, an item per seat; groups staggered through the middle, tall pieces on the walls. A fire takes two seats turned toward it in 15° steps. A working wall: heat mid-wall, counters both sides, an aisle in front.",
    numbers:
      "seats 0.6–0.8 from the table centre (3 sets); table centres 2.0–3.0 apart, groups 25–35 % of a social room (4 sets); fire seats 1.7–2.2 apart (2 sets).",
    overlap:
      "items rest on tops (gap or sink at most 0.05); a seat tucks under its top until about 70 % lies beneath the rim.",
    pitfalls: "a strict grid of tables; seats facing away; groups blocking a lane.",
    seenIn: "8 sets. Examples: a mess room, a campfire ring, a work wall.",
    tags: "furniture group companions table seats ring fire work line counter",
  },
  {
    id: "scene.station-rows",
    title: "Identical stations at one pitch, facing a focus",
    when: "many like units (a seat with a work surface, a sleeping place, a stand, a console) in one space. Not for a social room, where groups are staggered.",
    how: "design one unit as an assembly (a main piece, 2–4 small tools, a light) and `run` it at its pitch along a long wall or edge, facing a focus wall or an aisle, mirrored on the opposite edge, locked to the openings. Units are near identical; vary the small things and the row's ends. Mirror a closed row about its middle. The door sits on a side wall near the focus.",
    numbers:
      "pitch = unit footprint + 0–0.5, at least 1.0 where played (4 sets); aisles 0.6–1.0, 2 between facing rows (4 sets); door in the third nearest the focus (2 sets); one odd unit in 10–20, only in a run of 5 or more.",
    overlap: "tools rest on the main piece (gap or sink at most 0.05); sink nothing nobody sees.",
    pitfalls: "no free tile in front of a unit; exact copies bay after bay.",
    seenIn: "7 sets. Examples: a classroom, animal pens, bunk bays.",
    tags: "row station bay kit pitch aisle focus repeat run identical units mirror edge",
  },
  {
    id: "scene.room-floor-profile",
    title: "Tall at the walls, low in the middle, a lane through",
    when: "you hand-furnish a space (see furniture-groups) or check one in a slice. Not for rooms the app dresses.",
    how: "tall pieces on walls or piers; pieces in the middle no taller than a table; hung things above 1.5. Leave a 2-wide lane from door to anchor to stair and a free tile before each seat; give each room a minimum set (anchor, one or two companions, a sign of use) so it reads. Odd spaces (tapers, curves, corners) take stores, not rooms; wall pieces follow a curve.",
    numbers:
      "tall over 1.1, middle 0.8–0.9 or lower (2 sets); lane 2 (1.5 if cramped), between groups 0.75–1.0 (4 sets); clear floor 50–70 % in public rooms, 30–50 % in sleeping rooms and stores (3 sets).",
    overlap: "none.",
    pitfalls: "a room filled wall to wall; a labelled room with no anchor.",
    seenIn: "6 sets. Examples: a guard post, a cabin, a round room.",
    tags: "tall walls middle low lane clear anchor slice cutaway corner curve companions floor playable width",
  },
];
