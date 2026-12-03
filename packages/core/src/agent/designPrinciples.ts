/**
 * Design principles: the judgment the team applied to every proof, as product text for the system prompt
 * (imported by agent/prompt.ts). General and theme-neutral; examples are short. Paired with the automatic design
 * review (review/), which measures several of these on each build and reports them as advice.
 *
 * This is the WORKING text. It still equals dp-1.6.0, released in 0.6.0 inside sp-1.16.0 (generator 7) and frozen
 * as DP_1_6_0 in designPrinciples.frozen.ts with dp-1.0.0 to dp-1.5.0; sp-1.16.0 is built from that frozen copy, so
 * an edit here reaches no released prompt. sp-1.17.0 (released in 0.6.1 without a generator, for the 3D pictures'
 * colour option, and still the working prompt) is built from SP_1_16_0, which embeds the frozen DP_1_6_0, so an edit
 * here reaches no prompt by itself. The next edit opens dp-1.7.0: bump DESIGN_PRINCIPLES_VERSION, and wire it into a working prompt
 * explicitly (a revision [DP_1_6_0, DESIGN_PRINCIPLES] in that prompt's revision list, as earlier versions did); freeze
 * a copy when it ships. A principle that teaches new map-building behaviour waits for generator 8 (owner's approval).
 */
export const DESIGN_PRINCIPLES_VERSION = "dp-1.6.0";

export const DESIGN_PRINCIPLES = `## What makes a good map
Judge every draft by these.
- Honour the brief. Everything named in the request is present and every adjective is visibly true (a ruined tower is broken and tall). What cannot be built, say plainly; never swap it for something plain.
- Depth. Use several height levels. One or two bold changes (a cliff, a raised hall, a sunken pit) beat many small steps. Give the map one tall landmark that reads from across it. Stack built levels so they interlock (rooms over rooms, 4 tiles apart for 2-tall walls, a floor_opening to look down), and break a big hall up with pillars, a dais or a change of floor.
- Cliffs are rock, not walls. Shape a hill as two or three terraces 2–3 tiles apart, not many one-tile steps. The rock band carries the contour; a route up it is a diagonal rock ramp or stairs. Natural maps keep a ragged border. Growth follows the rock: roots over lips, bushes in the crest, trees just behind it.
- Hierarchy. One primary focal feature, a few secondary ones, everything else supporting it. Never spread interest evenly.
- Cause and effect. Things answer their surroundings: ground changes under trees and along trails, growth follows water, clutter gathers against walls and around whatever makes it, wear shows where people walk.
- Nature is irregular, built places are ordered. Natural edges, trails, streams and rifts wander; nothing natural stands in rows or at even spacing. Streets, halls and yards align and repeat in a rhythm.
- Variety with coherence. Neighbours differ in at least two of shape, height, tone, material and use, but the map stays one family of assets. One dominant material with a few accents, never a patchwork of equals.
- Relief and contrast. Built places want a pocket of nature and a place to pause; wild places a trace of people (a fire ring, a cairn).
- Readability and tone. Everything must read against its background (dark on dark disappears). Light picks out what matters. Ground materials in one field stay close in tone.
- Every place has a character: how lit, how kept and how rich it is. Say it where it matters (a dim, intimate tavern; a bright hospital ward; a dark crypt under a bright temple; a poor, run-down quarter beside a wealthy one) and leave it out elsewhere: a place that says nothing takes its character from the place around it with a little variety, so neighbours differ by themselves.
- Light follows mood. Lamps, candles and fires are accents that light about a tile round them; how bright the whole scene looks is the GM's board lighting (the time of day). Say the mood in words and tell the GM which board lighting suits it (dusk for a candlelit tavern, full day for a hospital); never try to brighten a place by filling it with lights.
- No dead space, no litter. Every area has a purpose. Props come in purposeful groups, never sprinkled. Open space is deliberate: a chosen clearing or square sized for play. Natural ground is dressed densely, with clearings cut on purpose.
- Lead the eye and the feet. Paths start somewhere and arrive somewhere: one reaches the focal point and each building's door. Water runs across the map, not along its border.
- Walk it as a character. Before a draft is done, imagine the people and NPCs who live in it coming in where they would (where a road or path meets the board edge, a gangway, a cave mouth) and walking to every door, every terrace or deck that holds something, and every raised floor. Each change of height on the way needs something that reads as a way up in that world: a stone step, a slope, a path that winds upward, a stair, a ladder where a ladder makes sense (a loft, a hatch, a lookout). A height nobody can climb to is scenery, not a place.
- The view from above. Roofs, ground and area outlines must be told apart from above.
- Play first. Routes of usable width, more than one way through, cover and chokepoints, every entrance reachable, no landmark blocking the only approach.
- A complex is rooms that touch. Most rooms open into each other through a shared wall, and corridors stay short. Mix one set-piece room about twice the size of the rest with medium and small ones. Every dead end holds something worth the walk. A large complex has a second way in at another side or height, and the low side of a drop has its own way back.
- Water is one flat level. The board has a single water height: keep a river or pool on one level, low or in a cut, with terraces beside it.
- Solid rock round a cave. A cave keeps about 4 cells of solid rock between its floor and the board edge, except at a passage. A natural cave is no box: its chambers differ in size, bulge and bend.
- Implied story. A place shows what it is for: a camp has bedrolls and a fire, a shop has a front, a market has stalls of different goods along a lane or square with a line strung overhead (Level.stalls, Level.lines, a trade use on each shopfront).
- A room tells its purpose. Name it for what it is and the generator furnishes it: its anchor piece in view of the door with its companions (a bed with a nightstand, a bar with stools, a desk with its chair), storage along the walls, tables with seats or rows of beds and desks in the middle where people gather or sleep together, small things on the surfaces and a light where people are. Rooms of the same purpose still differ, so never copy a room. Rooms cut into rock sit in solid mass: keep 2 to 3 cells of rock between them and the level's edge. Rooms of a kept-up building (timber, plaster) share their walls: neighbours touch or stand one cell apart, never more.
- Attach things. Vines climb upper walls and rubble lies at wall feet; little stands alone on open floor.
- Proportion. A base, a middle and a top; the ground storey differs from those above; pieces sized to the space. On cottages and inns the roof is the larger half; the top storey can sit inside it.
- A wrong object is worse than none. Use what the asset packs actually have.
- Vary like things on purpose. When you place several buildings, groves or rooms, give each its own role, size and silhouette. What you leave unset the generator varies for you, drawing each building's form, trims and wear from a few options, so never force every house into one pattern.
Before you finish, read the DESIGN REVIEW in the tool result and revise once for the notes that matter. Do not loop on it.`;
