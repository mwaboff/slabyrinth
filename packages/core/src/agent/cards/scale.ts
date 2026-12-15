/** The technique cards of the family "Scale and base" (generator 8, card set 1; agent/cards/card.ts says the format). */
import type { TechniqueCard } from "./card";

export const SCALE_CARDS: readonly TechniqueCard[] = [
  {
    id: "scale.size-against-figure",
    title: "Size every part against a figure, a door and a step",
    when: "before the first look and after every measured size. Any part a person passes, uses or reaches: an opening, a stair, a raised top, a rail. Pieces have fixed sizes, so a piece chosen for shape may be far too big or small.",
    how: "give the intended size when writing and read the measured size against it; compare a candidate piece's size with the part it stands for before placing it.",
    numbers:
      "1 tile = 5 ft; a figure about 1.2 tall on one tile; a door 1 wide by 2 high; a storey 2.5 or more; a step about 0.25; a working top 0.5–0.75 high.",
    overlap: "none; this is about size.",
    pitfalls:
      "a detail made big by choosing a bigger piece often brings the wrong shape; scale each part to its use, not to the whole.",
    seenIn: "general rule. Examples: a building front, a vehicle body, a piece of furniture.",
    tags: "scale size figure door step human height measure intended feet tile proportion",
  },
  {
    id: "scale.storey-and-floor-heights",
    title: "Set storey and clear heights by use",
    when: "any structure of more than one level, or a low space that must stay walkable. Not for a single flat roof.",
    how: "pick one storey pitch for the structure and keep it, at least 2.5 between floors that are walked on (below it minis jump between levels). Ordinary 2.5 (wall 2.0 plus a floor band 0.5); the lowest storey up to 1.75 times the one above; grand rooms 4.0–4.5. To make one room tall, void the floor above rather than raise the storey.",
    numbers:
      "measured ordinary 2.25–2.5 (2 sets), tight 2.0–2.5 (4 sets), loft 1.75–2.0 (2 sets): use 2.5 or more for all three; lowest storey up to 1.75 times the next (2 sets); grand 4.0–4.5 (2 sets).",
    overlap: "walls of 2.0 overlap the floor band 0.25–0.5; otherwise none.",
    pitfalls:
      "under about 1.5 clear a figure of 1.2 cannot stand; do not copy a small pitch to a hall; a space left to walk under needs 2 clear.",
    seenIn: "6 sets. Examples: a building, a vehicle interior, a cellar.",
    tags: "storey floor height pitch headroom cramped loft hall clear tight levels void",
  },
  {
    id: "scale.ground-pad-and-footing",
    title: "Ground an object with a footing and a pad",
    when: "anything standing on the ground that would read pasted on, from a built object to a dressed patch. Not a thing meant to float.",
    how: "widen the base into a footing wider than the body; sink the lowest pieces a little; lay a thin flat ground layer under the footprint plus a margin, at two headings so the pattern breaks, level with the ground round it. Add a few loose pieces around the foot, turned freely. Wear variants go at gaps and corners.",
    numbers:
      "footing 0.25–0.5 high and 0.25–0.5 wider each side (general rule); pad margin 0.5–1 (3 sets); wear variants 6–15 % (2 sets); dressing sunk 0.3–0.5 of its height (T5, n=32 (26)).",
    overlap:
      "the pad overlaps the footing 0.1–0.2 so no ground slit shows; step each flat layer at least 0.02 from the next (props; tiles 0.25).",
    pitfalls: "a pad at another height leaves a step; loose items in a row at one heading look stamped.",
    seenIn: "5 sets. Examples: a standing object, a platform, a fire.",
    tags: "footing pad ground base margin datum step stand grounded loose dressing patch",
  },
  {
    id: "scale.rest-on-support",
    title: "Rest every loose part on what holds it",
    when: "dressing, contents and fittings that sit on, hang from or lean on something. Not a part meant to float.",
    how: "set the part's role to rests so it counts as attached. Seat its base on the supporting top, taking the height from that top, not a level. Items on a flat top take its heading within 0–15°.",
    numbers:
      "seated gap or sink 0.05 or less (general rule); base on its support 0.83–0.94 (T5, n=24 (18)); 0.80 of heights lie off the 0.25 grid (T5, n=24 (18)).",
    overlap:
      "an item resting on a top sinks no more than 0.05; deliberate sinking to hide a part is another card.",
    pitfalls: "never float; measure the support's top from the mesh; contents all turned off look dumped.",
    seenIn:
      "general rule; numbers from 18 sets. Examples: candles on a slab, crates on a flat top, items on a shelf.",
    tags: "rest support top gap sit hang contents loose attached height heading dressing role",
  },
  {
    id: "scale.quarter-turn-structure",
    title: "Structure on quarter turns, loose things turned",
    when: "placing every part of a design that has a frame and things resting in it. Not where a design is meant to look crooked.",
    how: "build the frame (walls, floors, posts) on quarter turns; turn loose props off the grid by a share set by how tidy the place is. Turn a set of props as one group, then trim one 15°. A placement itself turns in quarter turns.",
    numbers:
      "structure 0 % off quarter turns; furniture 15–45 %, mostly ±15°; tidy places 0–5 %; debris and heaps 50–100 % over the full circle; plants 65–97 % (5 sets). Condition alone does not turn things (2 sets).",
    overlap: "none.",
    pitfalls: "turning a tile off the quarter breaks its fit; loose items all at one heading look stamped.",
    seenIn: "34 sets. Examples: chairs, bones, a parked vehicle.",
    tags: "turn yaw quarter off axis loose tidy messy heading structure 15 degrees looseness class",
  },
  {
    id: "scale.turn-the-frame-whole",
    title: "Square inside an object's frame, turn the frame",
    when: "a built object with a frame of its own that must sit at an angle to its context.",
    how: "put all its parts on quarter turns inside one group. Props only: turn the group in 15° steps; a frame with tiles turns only by quarter turns. A placement turns by quarter turns, so the finer angle lives inside the design. Loose things around keep their own policy.",
    numbers:
      "0 % of parts off the frame (2 sets); every offset a ratio of the chosen pieces' measures (general rule).",
    overlap: "none.",
    pitfalls: "turning single parts leaves seams; a group of tiles turned 15° breaks their fit.",
    seenIn: "2 sets. Examples: a cart at an angle to a road, a tent, a stall.",
    tags: "frame turn whole group angle rigid object quarter square orient context placement",
  },
];
