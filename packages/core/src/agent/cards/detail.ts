/** The technique cards of the family "Detail" (generator 8, card set 1; agent/cards/card.ts says the format). */
import type { TechniqueCard } from "./card";

export const DETAIL_CARDS: readonly TechniqueCard[] = [
  {
    id: "detail.borrow-by-outline",
    title: "Choose a piece by its outline, not its name",
    when: "a part the palette has no piece for, or a plain role (post, beam, panel, slab, block, round, small) with many candidates. Not for walls, floors and roofs a kit already provides.",
    how: "split the wanted part into primitives and search by shape and size, ignoring names and kits. Then hide what betrays the piece: bury the telling end, turn its plain face outward, repeat it until it reads as texture, or use it small. One odd piece reads as itself; five in a row read as surface.",
    numbers:
      "take a piece within about 25 % of the needed size (general rule); beyond that stack, ring or sink it. Borrowed kits carry 2–32 % of pieces; the largest kit carries only 13–31 % of a build (5 sets).",
    overlap: "bury the identifying part so it cannot be read; no extra pieces over a part already hidden.",
    pitfalls:
      "a readable mark facing out gives the piece away. A piece far from the needed size costs more to disguise than a better search.",
    seenIn: "12 sets. Examples: a building front, a vehicle body, a piece of furniture.",
    tags: "borrow outline silhouette stand-in substitute primitive post panel round hide bury find-pieces",
  },
  {
    id: "detail.fixture-from-parts",
    title: "Build a fixture no kit has from primitive parts",
    when: "a focal object the palette lacks, made of box-like parts (a base, sides, a top, a source of light or glow), at most one or two per room or scene. Not for objects a kit already offers.",
    how: "list base, sides, corners, top, source and a few small verticals. A box: four panels on the sides of a square, turned in quarter steps (`ring`, count 4, facing out), a post at each corner doubled at two turns 90° apart, a top slab. A frame: four bars turned in quarter steps about one centre, holding a small `grid` of items. Build it as one `group`, square in its own frame.",
    numbers: "13–70 pieces (5 sets).",
    overlap:
      "sink posts into what holds them; panels meet the corner posts so no slit shows; fill hidden inside is waste.",
    pitfalls:
      "a fixture without its source or its working face reads as a plain box. Do not build what a stock piece already is.",
    seenIn: "5 sets. Examples: a fireplace, a machine casing, a pedestal.",
    tags: "kitbash fixture focal box panel corner post frame source group primitive object",
  },
  {
    id: "detail.spend-by-budget",
    title: "Spend pieces on cues, outline, then surface",
    when: "deciding where an object's pieces go, or cutting it to fit a budget. Not for a part nobody sees.",
    how: "spend first on the two or three kinds of piece that say what the thing is for, in pairs or one at each end or working point. Then the outline: parts that stick up or out. Then enclosure and bulk. Last, small repeated motifs and surface depth. When cutting, drop interior mass and secondary detail first and keep every outline part.",
    numbers:
      "protrusions are about a fifth of the height beyond where most tops end (median 0.22, T5, n=40 (34) sets); detail is two to eight times denser at working points than on calm stretches (5 sets).",
    overlap: "at small budgets overlap only what must join; second layers and bands come last.",
    pitfalls:
      "detail spread evenly reads as clutter, not purpose. A cue hidden on the back or inside is wasted: check the front view.",
    seenIn: "7 sets. Examples: a machine, a market structure, a small vehicle.",
    tags: "budget piece-count priority cues silhouette cut detail order tier outline working-point",
  },
  {
    id: "detail.style-by-parameters",
    title: "A fixed core, slots and a few parameters make a family",
    when: "several objects or builds that should read as siblings but differ in character or size, or the same role needed again and again. Not for a single hero object.",
    how: "put the identity parts in a fixed core (a `group`) at ratios of the chosen pieces' measures. Make each variable part a slot of 2–5 options placed with `use`, three to six slots in all. Put style differences in a short parameter list and derive dependent values. Decide each recurring role (a round part in an upright plane, a thin angled plate, a packed grille) once as a shape query and reuse the piece.",
    numbers:
      "one kit carries 70–80 % of the pieces; variants differing in one slot share about 87–89 % of pieces (2 sets); at most 6–8 parameters.",
    overlap: "none beyond the operators'.",
    pitfalls:
      "exact copies side by side read stamped: neighbours change heading and one slot. Never vary the core.",
    seenIn: "7 sets. Examples: a row of market structures, a fleet of vehicles, a set of civic buildings.",
    tags: "parametric style family core slot parameter variant sibling stamp use group lexicon role dictionary reuse",
  },
  {
    id: "detail.mix-the-run",
    title: "A row of like things draws on all its variants",
    when: "three or more same-function objects in a row (lockers, machines, doors, seats) where variants exist. Not for a deliberately uniform rank, or a theme with one model.",
    how: "draw from every variant the palette gives and never put the same variant three times running; place each variant as its own part or alternate `run` parts. Use damaged or empty variants where the story allows. In a run of five or more small items, swap one for a different item of similar size, in the same slot.",
    numbers:
      "damaged or empty variants about a third (2 sets); one odd item in about 10–20 repeats; at least 3 models per area for a rank of seats or parked things (2 sets).",
    overlap: "none; the `run` operator sets the step.",
    pitfalls:
      "one model across many units reads stamped. An odd item of a different size reads as an error. No odd item in a run under five.",
    seenIn: "4 sets. Examples: a bank of machines, a row of storage cabinets, a shelf of small items.",
    tags: "variant mix row run odd-one-out never-three damaged repeat stamped variety shelf bank",
  },
  {
    id: "detail.regular-slots-loose-occupants",
    title: "Keep the frame regular, loosen what fills it",
    when: "rows of slots (bays, seats, shelves, hung items, finials, planks, stacked courses) that look stamped. Not for strict institutional order, where only the small items loosen.",
    how: "build the regular frame with `run` or `grid`, then use `vary` on the occupants (skip, shift, turn some by one 15° step); write the items flipped 180° or offset across the slot as parts of their own. A longer gap is a separate part. For a run of one piece that reads the same from both sides, alternate headings; on a stack of one textured block turn each course a quarter.",
    numbers:
      "15–35 % of slots empty; across offset up to half the slot, along 0.05–0.1; about 30 % flipped or turned (3 sets); heading alternation on at least 40 % of steps (3 sets).",
    overlap: "none; the operators set the step.",
    pitfalls:
      "never jitter the structure, only the occupants. One-sided pieces cannot alternate: they show their back. Do not empty slots someone must use.",
    seenIn: "6 sets. Examples: parked things in rows, a fence, a row of bunks.",
    tags: "imperfect rhythm slot jitter vary empty flip alternate heading course quarter-turn stamped regular occupant",
  },
  {
    id: "detail.dress-a-top",
    title: "A few things on every top, loaded at the ends",
    when: "a top in use (a table, counter, bench, shelf, display) that should read as used without clutter. Not for a top nobody sees.",
    how: "rest about three items per tile², often grouped in two end clusters (a light and a tool at one end, stacked items at the other) and one centre item square to the top; turn one or two a few 15° steps, rest one item on another, keep the edge nearest the seat clear. For goods laid out for show, put a raised soft layer under small items laid flat, some turned.",
    numbers: "3 per tile² for displays and dining, 4–6 for piled work tops (2 sets).",
    overlap:
      "items are seated on the top (gap or sink at most 0.05); the soft layer sits on its base, never hovering.",
    pitfalls:
      "nothing overhangs the edge. Items lined in one heading look stamped. A full centre blocks play and view.",
    seenIn: "5 sets. Examples: a work bench, a bar counter, an offering table.",
    tags: "dressed surface top table counter clutter ends centre cloth plinth display items rest density",
  },
  {
    id: "detail.pack-stored-goods",
    title: "Stored goods packed by hand",
    when: "containers, round items or flats that should read as stored and orderly. Use the heap card for dumped goods.",
    how: "bottom layer a tight `grid` at pitch equal to the piece width; round items staggered with alternate rows shifted half a pitch; each layer above smaller and inset half a piece; flat items cross-bonded, layers alternating 90°; turn the top piece a few 15° steps. Nest long round items: next row one fewer, shifted half a step, raised 0.8 × diameter. Stow at one heading.",
    numbers:
      "each layer holds fewer, down to one or two on top; vertical step about 0.9 × height for nested layers (T5, n=26 (20) sets).",
    overlap:
      "layers rest on each other (gap or sink at most 0.05); the base rests on the ground, sunk only where the ground is rough.",
    pitfalls:
      "identical stacks in a row read stamped: vary the layer count. Use as dressing at walls and corners, not the open floor.",
    seenIn: "5 sets. Examples: a store of containers, a pile of long round members, a cargo bay.",
    tags: "stowed stack packed storage crate nest pyramid cross-bond layer grid stagger tiers store",
  },
  {
    id: "detail.dumped-heap",
    title: "A dumped heap from copies of one small piece",
    when: "loot, rubble, scrap, bones or fuel that should read as dumped without a heap piece. A focal pile only: it costs many pieces.",
    how: "8–22 copies of one small piece in at most one tile², overlapping, in two or three layers with the upper narrower, headings spread over the full circle. For loose flat or long pieces: 3–6 stacked with a small drift and a turn per layer. Rock-like groups: 2–4 close together, sunk partly.",
    numbers:
      "overlap about 17 %, centres about a tenth of a tile apart; 60–86 % off-axis (4 sets). Ground dressing sinks 0.3–0.5 of its height (T5, n=32 (26)).",
    overlap:
      "copies overlap each other and sink into the floor; each flat layer steps up at least 0.02 or abuts, since flat faces overlapping at one height flicker. Never fill a hidden core.",
    pitfalls:
      "a heap at one heading reads as stowed, not dumped. Do not heap in the open middle of a play space.",
    seenIn: "5 sets. Examples: a hoard, a rubble pile, a stack of fuel.",
    tags: "heap pile dumped rubble hoard scrap one-prop layers drift casual yaw scatter loose pile",
  },
  {
    id: "detail.stood-group",
    title: "Long thin items stood in a small group",
    when: "working equipment or long verticals along a wall that should read as stored in use. Not in an empty room.",
    how: "stand 2–3 long thin items close together, one turned well away from the others, with a container at their feet; repeat one group per bay. Nothing tilts: a real lean needs a piece modelled leaning.",
    numbers: "gaps under one item width (general rule); one group per bay (2 sets).",
    overlap: "items sink into the ground and the container by a small seat; where two cross they overlap.",
    pitfalls:
      "all items at one heading stand like a fence. A group in every bay of a long wall reads stamped: skip or vary some.",
    seenIn: "2 sets. Examples: tools by a wall, poles in a stand, rods at an edge.",
    tags: "stood group cluster tool pole wall container verticals bay stored upright lean",
  },
  {
    id: "detail.shelved-goods",
    title: "Tiers and racks of small goods",
    when: "storage or display walls that should read as stocked without furniture pieces.",
    how: "two or three tiers of thin horizontal pieces (`stack`), each carrying a `run` of 4–6 identical small items facing out, one product per tier. Or a frame of four bars filled with many small items jittered in height and depth; or a backing board with two rows of pegs and items hung from them; thin flat items on edge as packed spines.",
    numbers:
      "tier step about 0.55 × item height for hung or slung items; item pitch 1.1–1.3 × width; spines packed closer than their own thickness (5 sets).",
    overlap: "items are seated on the tier (gap or sink at most 0.05); spines overlap heavily on purpose.",
    pitfalls:
      "every tier the same product reads as stamped. Empty racks read as unused. Spend this only where seen.",
    seenIn: "5 sets. Examples: a display wall, a store of small items, a pantry.",
    tags: "rack shelf tier display stocked peg frame spines goods stack small items wall storage",
  },
  {
    id: "detail.lines-end-on-hardware",
    title: "Lines end on fittings and meet at a point",
    when: "cables, chains, mesh or ties that should read as tied and under load. Not for loose slack lines.",
    how: "never end a line in the air: end it on a cluster of 3–7 small fittings, stacked in steps and crossing at other angles, or on a comb of short parallel lines. Where several lines meet, run them from one apex: `along` paths with rising points that end on one point, spread evenly, the middle one on the main axis. For a mesh, fan columns and step each sideways as it rises so it still aims at the apex.",
    numbers: "3–7 fittings per end; a comb of 5–7 lines (3 sets).",
    overlap: "`along` sinks line ends into what they meet; fittings overlap the line end.",
    pitfalls:
      "a fan with a loose end shows. Slope comes from the pieces' own slope: choose the apex to match.",
    seenIn: "3 sets. Examples: guy lines at a pole, chains at a wall, a mesh at a tent crown.",
    tags: "line cable chain end anchor fitting comb fan apex mesh tied along slope converge hardware",
  },
  {
    id: "detail.hang-along-a-rail",
    title: "Things hung along a rail at uneven spacing",
    when: "lanterns, cables, banners, cloth or tools along a rail, beam or ceiling line. Not where the hung item would block play.",
    how: "hang each item from the rail's underside; draw the spacings from a small set instead of a constant, and let the line drift sideways a little. Small items on a short pitch alternate 0°/180°. Bunched cloth hangs under a long member on a regular pitch.",
    numbers:
      "spacing varies about 10–20 % around its mean (CV 0.1–0.2) (3 sets); chain links step 0.91–0.97 of the link's length.",
    overlap: "the top item is seated on the rail (at most 0.05); chain links overlap slightly by that step.",
    pitfalls:
      "spacing CV 0 reads stamped. Hung cloth over a play space is thinned or tied back. Always hang from a real rail.",
    seenIn: "4 sets. Examples: lanterns over a street, cables on a beam, tools on a wall.",
    tags: "hang hanging rail beam spacing irregular lantern cable cloth chain pitch drift underside repeat",
  },
  {
    id: "detail.service-run",
    title: "Pipes and cables along a wall under the top",
    when: "a place that should read as used and maintained, with services (industrial, underground, machine rooms; roots or vines elsewhere). Not for a clean ceremonial space.",
    how: "`along` long thin pieces just off the wall, high in the storey; add parallel runs; every few tiles a vertical drop with fittings; end every run into a fixture or the shell. Repeat the same run at the same height on each storey.",
    numbers:
      "height 0.8–0.85 of the storey (2 sets). Keep runs level: a slight fall is below what pieces show.",
    overlap: "`along` overlaps pieces end to end and sinks its ends into the fixtures they meet.",
    pitfalls: "a run that ends in air reads as loose. Do not run services along a wall no one sees.",
    seenIn: "4 sets. Examples: a service corridor, a machine bay, a cave ceiling edge with roots.",
    tags: "services pipe cable conduit wall ceiling run parallel drop industrial roots vines fixture",
  },
  {
    id: "detail.hung-light-fixture",
    title: "A light that hangs from a fixture, not from nowhere",
    when: "an overhead light over a room centre, table or open void; a hero light source. Not for lights on a wall (see the Scenes cards).",
    how: "a hanging line of stacked links from the solid above, a disc, ring or two crossed bars at its foot, and 4–8 small lights on a circle (`ring`) turned with it. In a tall space hang one fixture per bay at each level, from the floor above the level it lights, never all from the top ceiling. For a hero glow, a stem carrying a ball of small lights.",
    numbers:
      "link step 0.91–0.97 of link length; 4–8 lights; a ball of 10–20 small lights reads as a lit cluster, and more is waste.",
    overlap: "links overlap by that step; lights sink slightly into the bar ends.",
    pitfalls:
      "a light floating without a chain reads wrong. A ball of 100 or more costs too much for anything but one hero object.",
    seenIn: "4 sets. Examples: a hall light, a lantern in a shaft, a glowing core.",
    tags: "light fixture chandelier chain hang ring cross cloud ball lantern source per-level hero stem",
  },
  {
    id: "detail.glow-behind-grille",
    title: "Light that comes from inside, through something",
    when: "a focal glow where an opening has fire, heat or power behind it. Not for lights placed for use.",
    how: "put a grille or vent panel in front; behind it a short line of a few small lights and one glowing centre piece, with a frame round. Simpler: one flame light exactly at each opening. On the object itself, lights belong only at openings and sources.",
    numbers: "lights are 2–3 % of pieces in builds with several such sources (3 sets).",
    overlap: "the grille overlaps the frame; lights hide behind it and need not touch it.",
    pitfalls:
      "a source without an opening is a floating light; a source without a grille is a bare bulb. Do not light every face of an object.",
    seenIn: "3 sets. Examples: a furnace mouth, a thruster, a fireplace.",
    tags: "glow grille light source opening hearth furnace emissive core vent fire behind frame exhaust",
  },
  {
    id: "detail.mirror-structure-not-clutter",
    title: "Mirror the structure, never the clutter",
    when: "a build meant to read ordered from a distance and lived-in up close. Not for caves or natural ground, which never mirror.",
    how: "build structure once and use `mirror` for it (frames, skins, partitions, supports); dress each side by hand. Repeated sub-assemblies are identical, but their clutter differs. Never mirror top fittings, small tools or loose items.",
    numbers:
      "structure mirrored 40–95 %, skins and partitions 63–89 %, fittings 30–55 %, dressing at most 10–30 % (5 sets).",
    overlap: "nothing doubled on the axis.",
    pitfalls: "a fully mirrored build reads sterile. Do not mirror an off-centre focal.",
    seenIn:
      "6 sets. Examples: a building front with uneven dressing, a vehicle with asymmetric fittings, a garden.",
    tags: "mirror symmetry structure clutter dressing axis asymmetric shell sub-assembly lived-in balance",
  },
];
