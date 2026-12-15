/** The technique cards of the family "Shape" (generator 8, card set 1; agent/cards/card.ts says the format). */
import type { TechniqueCard } from "./card";

export const SHAPE_CARDS: readonly TechniqueCard[] = [
  {
    id: "shape.round-shell",
    title: "A round surface from rings of one piece",
    when: "a surface round seen from above and wider than about 1.5 tiles, convex or concave, upright, leaning in or flaring out. Needs a flat or gently curved piece 0.5-1.5 wide. Not for a round part under 1.5 across (ring it: shape.yaw-sweep-solid) or one standing upright.",
    how: "revolve with a shape preset (dome, bowl, cone, cylinder) or a profile of (radius, height) points and one piece; face out for convex, in for concave. A different last course or a cap finishes the top; band hides course joints that show. The operator counts facets and sets the course step: you choose piece and profile.",
    numbers:
      "a dome reads round with 4-6 courses (general rule); a thick built-up solid of courses steps 0.5-0.75 of piece height (T5, n=16 (14)), a thin shell takes the joint overlap only.",
    overlap: "the operator overlaps facets and courses: a slit shows dark. Nothing inside.",
    pitfalls:
      "revolve lays props: tiles turn only in quarter turns. A bowl seen from above shows its inside: pick a piece with both faces right.",
    seenIn: "general rule (geometry). Examples: a round room's roof, a basin, a lamp shade.",
    tags: "round curved convex concave cylinder cone dome bowl ring revolve shell facets",
  },
  {
    id: "shape.soft-outline",
    title: "A closed outline with soft corners, built up in courses",
    when: "a mass whose closed plan outline should read soft or leaning, not boxed, of any outline; also a smaller mass on it. Not for a plain box that should stay a box, nor a thin band (use along).",
    how: "loft it: a rounded rectangle (ns, we, corner) or points with a corner radius; 2-4 courses whose inset grows upward to lean in (shrinks to lean out); a side piece, a corner piece if facets show seams, a top over the last course. A top mass is another loft or revolve.",
    numbers:
      "corner radius 0.3-0.5 of the shorter side reads soft; a long body's ends rounded by about half its width; insets above 0.5 per course read as steps; a top mass 0.4-0.7 of the lower one's length, off centre (general rule).",
    overlap: "courses and arcs overlap by construction; a top mass sinks 0.1-0.2 into the one below.",
    pitfalls:
      "square corners read as a crate. One course reads flat: use 2 or more. A centred top mass as wide as the base is a second box.",
    seenIn:
      "general rule (geometry); rounded ends from 4 sets. Examples: a vehicle body, a planter, a round-cornered room.",
    tags: "outline soft rounded corner course lean mass shell loft ellipse plan",
  },
  {
    id: "shape.cut-corners-and-points",
    title: "A plan that is not a rectangle, from straight pieces",
    when: "a corner cut diagonally or a pointed end made of straight kit pieces; a corner that holds something turned with it. Not for a round outline (use soft-outline or round-shell).",
    how: "inside an assembly, replace 1-2 corners by a run of props turned off the quarter turn, filled behind. A point: two mirrored runs meeting on the axis, the angle chosen by how sharp. A long body: build one end as a group and reuse it at the other end turned 180°.",
    numbers: "cut 1-2 corners, not all four (4 sets).",
    overlap: "the operator closes the joints; a diagonal leaves a triangle behind it to fill or bury.",
    pitfalls:
      "all four corners cut read as an octagon. Tiles cannot turn off a quarter turn and a placement turns only in quarter turns, so diagonals need props. A turned piece's box is bigger than it looks.",
    seenIn: "5 sets. Examples: a hall corner, a pointed front of a body, a canted flower bed.",
    tags: "diagonal chamfer cut corner point wedge outline plan mirror chevron end",
  },
  {
    id: "shape.yaw-sweep-solid",
    title: "A round solid from copies turned about one centre",
    when: "a round solid about a vertical line, seen close, under about 2 across: a round post from a square one, a drum, disc or gear from a flat piece. Wider: revolve. Not for a round part standing upright, nor for what is seen only from afar (6-24 pieces each).",
    how: "ring of one piece written at the ring's centre, every 15°, count by its symmetry. Pick the piece whose outline is the half-section: a tall slab gives a shaft, a long low piece a drum, a flat disc a sphere. Another ringed piece on top makes a rim; stack rings for length.",
    numbers:
      "copies 6 for a square or round piece, 12 for a two-faced flat one, 24 for a one-sided or off-centre one (T5, 341 rings, 10 independent sets).",
    overlap: "copies share one centre, so they overlap by nature; add nothing at the joints.",
    pitfalls: "over 24 copies adds nothing. Two copies 75-90° apart stop a flat piece vanishing edge-on.",
    seenIn: "6 sets. Examples: a column from a square post, a globe from a disc, a round rug.",
    tags: "sweep round post drum ball sphere disc rosette gear flute column ring turn 15 revolve",
  },
  {
    id: "shape.faceted-ring-arc",
    title: "A curve or ring from straight pieces turned to the tangent",
    when: "a curve, oval, ring or polygon in plan, from flat or long straight pieces. Not when the kit has a curved piece of that radius; a surface that must close from above is revolve.",
    how: "along through points on the arc (or ring closed); choose the piece and its width: narrower for a tighter curve. The facets are props; a kit's curved tiles make a curve only four to a circle. The operator turns each piece to the tangent and closes the bends. A tall band takes 2-3 rows of the piece, each row offset in height by under half the piece.",
    numbers:
      "a full circle holds about 6.6 x radius / piece width pieces, rounded up to 6, 8, 12 or 24, the counts the 15° step turns evenly: 8 at radius = width, 24 at 3 x (T5, n=97 arcs, 17 independent sets); use it to cost the arc.",
    overlap: "the operator overlaps neighbours; a slit shows dark.",
    pitfalls:
      "small radii are limited by the 15° step; under 6 pieces use a post or a disc. Two facets read as a bend, not a curve.",
    seenIn: "8 sets. Examples: a rubble ring, an oval pen, a rounded end of a body.",
    tags: "curve arc ring oval polygon facet tangent circle round wall enclosure bend radius",
  },
  {
    id: "shape.round-in-upright-plane",
    title: "A round part seen side-on",
    when: "a round part standing upright and seen from the side: a disc, a rim, a round opening. Turns are about the vertical only, so a ring cannot make it.",
    how: "by size. Under about 1.5 across: one borrowed round piece facing out, or a piece whose own shape is a cylinder lying on its side so only its round end shows. About 1.75 and up: a raster of upright and lying sticks with a disc hub, 5 each way at least; 3 x 3 reads as a cross.",
    numbers:
      "a raster costs one piece per stick plus the hub, often 20 or more: use a borrowed piece whenever one fits.",
    overlap:
      "raster sticks cross each other and the hub. Sink a part into the ground only where the ground must hide its lower part; sunk half it reads as a half-disc.",
    pitfalls:
      "check both faces of a borrowed piece. A raster seen from far reads as a plain disc: not worth it.",
    seenIn: "4 sets. Examples: the running parts of a vehicle, a round window frame, a mill disc.",
    tags: "round upright vertical disc rim opening raster sticks borrowed cylinder lying support",
  },
  {
    id: "shape.four-corner-dome",
    title: "Four curved-corner pieces about one centre",
    when: "a small round or pillowed cap or bay from pieces curved on one corner: a dome on a square plan, a row of pillow vaults. Not for a large dome (revolve).",
    how: "four corner pieces at quarter turns about one centre, overlapping by about half a piece at the centre, on slim posts or a square drum; a vault bay takes two mirrored corners, turns alternating. Only corner pieces whose own shape is upright make a soft-cornered opening (four round one rectangle).",
    numbers: "4 corners for an opening about two pieces across (2 sets); one ring is enough for a cap.",
    overlap: "neighbouring corners overlap at the centre; a lower curved piece forms the eave.",
    pitfalls:
      "check each curved corner faces the right way after its turn. A cap on posts shows its underside: pick a piece that reads from below.",
    seenIn: "4 sets. Examples: a roof cupola, a round floor disc, a rounded opening in a body.",
    tags: "dome vault cupola corner curved quarter pillow round opening cap bay four",
  },
  {
    id: "shape.bundle-of-thin-rounds",
    title: "A fat round form from thin round pieces",
    when: "a round form wider than any single round piece that should read heavy and engineered, with a tapering end. Not under 0.6 across (stack discs).",
    how: "a block of one long round piece (2 x 2 or larger, as the width needs); add rounds at other heights, ends stepped back along the axis so the end tapers. Two diameters end to end with a ring between make a stepped form. Staves: a ring of 24 copies of a straight-sided piece about a centre off the piece.",
    numbers: "spacing about 1.1-1.2 x piece width (2 sets).",
    overlap:
      "stepped ends overlap neighbours; to thicken a thin tube see join.thicken-by-duplicate. Rounds in the middle of a big bundle are never seen: leave them out.",
    pitfalls:
      "gaps between rounds show from the end: check there. Identical ends read as a stamp: step unevenly.",
    seenIn: "5 sets. Examples: an engine body, a stone pier, a bundle of reeds.",
    tags: "bundle cylinder pipe pod column pier barrel fat round taper stave drum cluster",
  },
  {
    id: "shape.thin-profile-stack",
    title: "A solid from a thin piece repeated closer than its thickness",
    when: "a solid whose cross-section is a thin or flat piece's outline: a rod, coil, fluted shaft, knobbed bar, heap. The piece is at most 0.25 deep. Not for thick pieces (stack by rise).",
    how: "stack (up) or run (sideways) copies of one piece at a step under its depth, same heading; for a heap vary the heading of the top copies. Length = (N-1) x step + depth.",
    numbers: "step 0.3-0.6 x depth (3 sets; props); piled props step 0.5-0.8 of height (T5, n=26 (20)).",
    overlap:
      "the overlap is the technique. Large flat faces closer than 0.02 flicker: steps of 0.02 or more, or overlap deeply.",
    pitfalls:
      "over 8 copies for a part seen only from afar is waste. Same heading and exact step read as a machine part: add jitter for a heap.",
    seenIn: "6 sets. Examples: a rope coil, a fluted column, a stack of plates.",
    tags: "stack extrude rod coil flute heap pile thin disc plate repeat step depth knob roller",
  },
  {
    id: "shape.tall-member-taper",
    title: "A tall thin upright, round and thinner toward the top",
    when: "a tall thin upright that should read round, built in stages and thinner toward its end. Not where one piece spans it, nor at constant width over a great height (reads as a pipe).",
    how: "by thickness: under 0.2 one thin piece; 0.2-0.4 a square stick ringed about its centre (6 copies); 0.5-1.0 a round kit segment; over 1 a 2 x 2 cluster of thin posts. Stack sections; change to a thinner piece of the same material part way up and again near the end; a collar at each change. Give each stack a rise just under its section's height so the joints overlap.",
    numbers: "switch part way up (about 55-65% of height, 3 sets); thickness about 1/12 of height (2 sets).",
    overlap: "sections overlap by that rise; sink the foot yourself as a post, deeper only to hide a foot.",
    pitfalls:
      "identical square sections show seams: vary them. A cap or collar at each change of piece reads as intended.",
    seenIn: "6 sets. Examples: a flagpole, a tree trunk, a lamp post.",
    tags: "pole taper trunk shaft thin thinner stage tall round post stack member laminated upright",
  },
  {
    id: "shape.stepped-tiers",
    title: "Tiers each smaller than the one below",
    when: "a mass, roof or top that should end in tiers: rings of slope pieces, a pyramid, stepped levels. For a plan structure's roof, roof.type stepped, skirt or spire already do it; use this card for designed objects. Not on a top that should stay flat.",
    how: "a loft or ring of slope pieces per tier, set in by one module and raised; the next ring of the same family at half size one module in; finish with four corner pieces or a flat cap. Shrink each tier.",
    numbers: "inset 1 per tier (3 sets); 2-3 tiers; deck steps 0.5-1 (2 sets).",
    overlap: "tiers take the joint overlap; the cap sinks into the top ring.",
    pitfalls: "equal tiers read as a wedding cake: shrink them. A mass too small for 3 rings: use 2.",
    seenIn: "6 sets. Examples: a tiered roof, a stepped top of a masonry mass, a stepped deck.",
    tags: "tier step ring roof hip crown pyramid taper inset cap stepped top level stack smaller",
  },
  {
    id: "shape.slope-from-sloped-pieces",
    title: "A diagonal, slope or line where nothing tilts",
    when: "a slope, brace, line, rake or diagonal face. Nothing tilts, so the slope must already be in a piece's shape: a stair, roof face, diagonal-cut piece or a line piece with a built-in rise. Pick the slope first, then move the end points to fit it.",
    how: "chain the sloped piece along its own slope (along with slope), using the piece's measured slope (find_pieces reports it). With none, copies of a straight piece at a constant (out, up) step, the piece at least 1.4 x the step. A triangle: columns of panels one lower each, capped by a diagonal-cut piece.",
    numbers:
      "runs of 4-10 chained pieces (3 sets); stepped copies rise / run 0.5-2 (2 sets); tiles step 0.25 up and 0.5 across (game, measured).",
    overlap: "ends sink into what they meet; stepped copies overlap since they are longer than their step.",
    pitfalls: "coarse steps read as stairs. A line ending in air reads loose: end each on structure.",
    seenIn: "7 sets. Examples: a stay line, a raked fin, a triangular face.",
    tags: "slope diagonal rake brace line cable stair slanted triangle step pre-sloped chain angle fin",
  },
  {
    id: "shape.sloped-rim-and-trough",
    title: "A slope at the edge of a level change",
    when: "a level change that should be a slope, not a wall or step: a raised bed ringed by a bevel, a channel with sloped sides, a stepped deck's edge. Ground is the plan's terrain; use this on a designed object. Not where people must cross (use stairs).",
    how: "flat pieces raised 0.5-1.0 over the area, ringed by one row of sloped pieces (stair or roof pieces, slope out) down to the ground. A channel: two rows of sloped pieces facing each other, tops flush with the floor, a lower floor between. Standing items sunk so only their tips show, most near the rim to hide the bevel.",
    numbers: "raise 0.5-1.0 (2 sets); rim one piece wide.",
    overlap:
      "sunk items overlap deeply (only the tip shows) and hide the seam; the bevel overlaps the slab edge.",
    pitfalls: "a bare bevel reads as a roof: break it with sunk items. Do not fill under the bevel.",
    seenIn: "4 sets. Examples: a crop bed, a drain, the angled front of a body.",
    tags: "bevel rim slope trough channel raised bed edge ramp stair sunk drain level ring emergent",
  },
  {
    id: "shape.block-and-cap-stair",
    title: "A solid flight or stepped mass from blocks and a stair piece",
    when: "a solid stepped mass or a flight with a solid underside: masonry steps, dock steps, a stepped platform. Not for a flight with an open underside (stair pieces alone are enough).",
    how: "face blocks and the stair caps only: course k of n has its leading block as the stair piece, each course set back one and sitting on the one below. Fill inside only where the underside or a side shows. Mirror a pair of flights for a wide approach; leave blocks out for a ruin.",
    numbers: "set back 1 per course; rise per course is the block height (2 sets).",
    overlap: "courses touch or overlap a little where the face is seen; hidden inner blocks are waste.",
    pitfalls:
      "a stair piece's landing must end level with the next course's top. Without stair caps the mass reads as crates.",
    seenIn: "2 sets. Examples: an approach, a stepped platform, dock steps.",
    tags: "stair block flight solid steps stepped platform ziggurat course cap approach mirror underside",
  },
  {
    id: "shape.stack-base-mid-cap",
    title: "A tall opening or shaft from base, repeated middle and top",
    when: "a tall form of any height from a kit with distinct ends: a tall opening or a shaft of courses; the kit has a base, a repeating middle and a top. Not when one piece is tall enough.",
    how: "base piece, then stack with height the middle piece, then the top piece last; on a two-sided wall twin each (see surface.twin-one-sided). A shaft: four outward corner pieces stacked in courses; give it a head from the flared-head card.",
    numbers: "middle repeated at its own height (3 sets).",
    overlap:
      "start the middle just inside the base's top, give it a rise just under its height, and sink the top into the last course.",
    pitfalls:
      "a wrong middle height shows steps at the joints: measure it. No twin where only one side shows.",
    seenIn: "3 sets. Examples: a tall window, a pillar, a ladder shaft.",
    tags: "stack base mid cap tall opening window gate shaft column courses height",
  },
  {
    id: "shape.flared-head-ledge",
    title: "A wide part resting on a narrow one",
    when: "something wide rests on something narrow: a flared head on a shaft, an overhang over a wall, an upper mass or bay stepping out over a lower one, a ledge round a shaft. Not on a shaft that should read plain.",
    how: "a ring of frame or sloped pieces on the shaft's faces; a chamfered or flat cap one ring wider on top. Under an unsupported edge: a run of sloped pieces as corbels, tops buried in the overhang. A bay: part of an upper level stepped out. A ledge: the same ring part-way up, capped with floor.",
    numbers: "overhang 0.5 x shaft width; bay or jetty 0.5 out (2 sets); corbel pitch 1.0 (2 sets).",
    overlap:
      "ring pieces sink into the shaft by the joint overlap; the cap seats on the ring. The viewer gains depth and a broken edge line; not worth it where bands and posts already carry the face.",
    pitfalls:
      "an overhang with nothing under it reads as floating. A head with no ring reads as a box on a stick.",
    seenIn: "4 sets. Examples: a column head, a building front with a jetty, a lookout ledge.",
    tags: "corbel capital flared head overhang ledge ring column shaft cap bracket jetty bay step out",
  },
  {
    id: "shape.pole-through-parts",
    title: "One thin upright through flat parts",
    when: "one thin upright through flat parts: a pole through a flat cap, a post through several floors. Not for a pole that carries nothing.",
    how: "stack one thin piece from below the lowest part to the top; centre each flat part on it; the tip pokes just through a cap as a finial; a collar a little proud where it passes a floor. Two stacked posts for height.",
    numbers:
      "centre error at most 0.02 (2 sets); the pole is thin against the cap (cap several times its width).",
    overlap: "sink the pole into its base as a post; the cap is pierced by the pole: that is the join.",
    pitfalls: "a cap off-centre by over 0.05 reads as a mistake. Dress every floor alike or none.",
    seenIn: "4 sets. Examples: a shade over a table, a central post in a room, a lamp post.",
    tags: "pole post cap through finial collar floor centre shade pierce stack storey tip",
  },
  {
    id: "shape.crown-from-one-piece",
    title: "A big soft mass from one piece lifted many times",
    when: "a large soft or irregular mass from one small piece, where no single big piece exists or none looks right.",
    how: "one copy on the ground as the core; copies of the same piece lifted over about the crown's height and spread about a piece width so their stems hide in the mass; most turned off-axis; count by the mass wanted. Ring variant: copies on a ring turned outward, the mass above. Inverse: copies buried to the crown make a clump.",
    numbers: "lift up to about the crown's height, spread about a piece width (2 sets).",
    overlap: "copies overlap heavily so no layer shows; stems and cores sink in the mass.",
    pitfalls: "every copy at one heading reads as a pattern. A bare core under a thin mass reads as a pole.",
    seenIn: "2 sets. Examples: a tree crown, a shrub clump, a rock outcrop from boulders.",
    tags: "crown canopy tree shrub foliage cloud outcrop lift ring branch copies clump boulder soft mass",
  },
  {
    id: "shape.break-the-silhouette",
    title: "Parts that stick up or out",
    when: "an outline too much like a box: a few parts that stick up or out give a recognisable outline from little mass. Not on small objects where it would be bulky; gather it where the eye goes, never spread evenly.",
    how: "spend a few pieces on thin uprights, thin projections or a raised block above the top; two heights or directions; options: one vertical accent above the rest, a few items in a row set back from a flat top's edge, or graded uprights with the middle tallest. Point protrusions up, out or back.",
    numbers:
      "parts above the main tops add 22% of bounding height (0.11-0.30) and beyond the central body 17% of the long axis (0.12-0.23) (T5, n=40 (34)).",
    overlap: "sink each protrusion's root into what holds it; no floating parts.",
    pitfalls: "a lone accent looks stuck on: give it a base mass. Too many reads as clutter.",
    seenIn:
      "more than 10 sets. Examples: a roof stack, the raised fins of a vehicle, a cave mouth with a fringe.",
    tags: "silhouette protrusion accent upright projection ridge vertical skyline outline break tall stack",
  },
  {
    id: "shape.low-link-masses",
    title: "Two masses joined by a lower link",
    when: "two tall masses that should read as one composition, or a main mass with a lower addition. For a plan structure use volumes (a low volume between tall ones); for a designed object, group two assemblies.",
    how: "a link lower and narrower than both masses, on the main axis between them; step heights down toward additions; sink the link 0.1-0.2 into both masses.",
    numbers: "link height about half to 0.6 of the lower mass (general rule, 1 set).",
    overlap: "the link overlaps both masses; a link touching only along a line reads as two separate things.",
    pitfalls: "equal heights lose the hierarchy. A link as tall as one mass hides the other.",
    seenIn:
      "3 sets (numbers 1 set). Examples: a hall and an outbuilding, a tall mass and its entry, a body and its pods.",
    tags: "link joint masses low tall axis annex wing hierarchy step height join composition",
  },
];
