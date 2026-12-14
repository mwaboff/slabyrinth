/** The technique cards of the family "Surface and trim" (generator 8, card set 1; agent/cards/card.ts says the format). */
import type { TechniqueCard } from "./card";

export const SURFACE_CARDS: readonly TechniqueCard[] = [
  {
    id: "surface.skin-on-face",
    title: "Lay thin skins on a face to change its look",
    when: "A face has the right shape and openings but reads as one plain slab or the wrong material, and viewers see it. Not on faces nobody sees, or where the kit's own look is wanted.",
    how: "Lay thin flat props (plain or patterned face) across the face, front just proud of it: narrow ones in pairs at 1.0 pitch, wide ones end to end. Leave openings clear or frame them. To change a build's character (period, condition), swap only this layer and the lights, keeping frame and interior.",
    numbers:
      "proud 0.02-0.05 over tile and prop faces, never under 0.02 (T5b; skins are props); skins usually a small share of pieces.",
    overlap:
      "Set the back 0.02-0.03 into the face so no gap shows. The viewer gains a new material for about one piece per tile; not worth it where the skin looks the same as the face under it.",
    pitfalls:
      "Faces closer than 0.02 flicker, so never lay a skin flush. A skin over an opening seals it. Skinning every face wastes pieces.",
    seenIn:
      "3 sets; numbers from 24 independent sets. Examples: a building front, a vehicle flank, boarded openings.",
    tags: "skin cladding panel face proud overlay material swap facade boards wainscot",
  },
  {
    id: "surface.second-layer-staggered",
    title: "Add a second layer, shifted half a module",
    when: "A long face shows its seams or reads thin. Not where the kit's wall is already thick and closed.",
    how: "Copy the run or panel field as a second layer behind the first, shifted half a module along so seams never line up, often in another piece or kit. A one-sided plane open on both sides is backed by a twin (see surface.twin-one-sided). Frame plus infill is the same idea in two kits.",
    numbers: "layer 0.1-0.8 behind (4 sets); shift 0.45-0.55 of the module (4 sets).",
    overlap:
      "Layers clearly overlap or stay 0.02 or more apart. The viewer gains thickness and vanishing seams; not worth it where a thick kit piece already closes the face.",
    pitfalls: "Layers closer than 0.02 flicker. Doubling every face spends pieces nobody notices.",
    seenIn: "4 sets. Examples: a building wall, a vehicle body plate, a garden hedge.",
    tags: "second layer stagger seams thickness shift infill frame doubled backing offset",
  },
  {
    id: "surface.floor-line-bands",
    title: "Bands at floor lines, the base and the top",
    when: "A tall or long face whose levels, base or top should read from outside. Not on short faces, or where the kit already carries bands.",
    how: "Run a long low piece round the whole perimeter at the base and at floor lines you want read, walls starting on it. A long face can stack three or more distinct pieces (base, wall with openings, band, one continuous cap), each continuous, following curves and wrapping corners. Use a different piece from the wall above; twin a one-sided band.",
    numbers:
      "band at most 0.5 high; level pitch = wall height + band 0.25-0.5 (5 sets); band covers 80% or more of the perimeter (5 sets); three or more kinds each over 80% of the length (3 sets).",
    overlap:
      "The operator overlaps the joint; walls bury their feet in the band. It hides the floor-wall joint and adds a shadow line; not worth it on faces under about 4 long.",
    pitfalls:
      "A band of the wall's own kind disappears into it. A band on part of the perimeter reads as a patch.",
    seenIn: "5 sets. Examples: a building front, a vehicle flank, a counter.",
    tags: "band course floor line plinth cap stack levels string course perimeter continuous elevation base",
  },
  {
    id: "surface.edge-trim",
    title: "Dress every edge the viewer sees",
    when: "An exposed edge, top or change of material shows a raw end, stair-step or joint. Not on edges nobody sees or that a piece already rounds or caps.",
    how: "Run a thin long piece along the edge, partly sunk into it. Set a proud plate at a face top. Let frame members overrun a corner instead of mitring. Along a top set short uprights at a steady, slightly uneven pitch.",
    numbers:
      "measured (T5, 4 sets, provisional): trim covers a median 0.73 of a wall's length, sits at the top (tiles +0.25, 0 or +0.5 above it; props a median 0.14 under it, T5b), embedded share median 0.02. Quoted, not confirmed by measurement: 90% coverage, 0.02-0.05 below a top, plate 0.3-0.4 proud, overrun 0.2-0.3, uprights every 0.8-1.5.",
    overlap:
      "Trim sits level with or just under the top; only sink it as far as hides the joint. It gives a finished line; not worth it under a larger trim.",
    pitfalls:
      "One-sided trim shows its back from the far side: twin it. Uprights in a perfect row look stamped.",
    seenIn: "5 sets; numbers from 4 sets. Examples: a building top, a bar counter, a path edge.",
    tags: "trim edge cap coping plate finial rim top line overrun parapet ledge kerb",
  },
  {
    id: "surface.posts-at-openings-corners",
    title: "Verticals at openings, corners and long runs",
    when: "A face has openings, corners or a blank stretch that needs structure and rhythm. Not where the kit's own jambs and corners already frame.",
    how: "Choose where verticals go: a thin full-height post each side of an opening, at external corners, and on blank runs at a steady pitch as pilasters proud of the face. Wide spans can take 2 by 2 clusters. A full-height bay pushed out of the plane gives the same relief.",
    numbers:
      "post centre at half the opening width plus half the post's width (2 sets); corner posts at external corners (4 sets); blank-run pitch 1.5-3, proud 0.25-0.5; longest blank stretch about 4 (4 sets, seen); bay 0.5 out (2 sets).",
    overlap:
      "The app sinks each post end as a post (0.25) into what it stands on and holds. It frames openings and sets a rhythm; not worth it on a face with no openings and no length.",
    pitfalls: "Posts in the wall's own kit vanish. An opening with a post on one side only looks accidental.",
    seenIn: "4 sets. Examples: a building front, a vehicle body, a pen of stalls.",
    tags: "jamb post corner pilaster mullion rhythm opening door window pier column blank run frame bay",
  },
  {
    id: "surface.twin-one-sided",
    title: "Twin a one-sided piece back to back",
    when: "A one-sided piece (band, rail, sign, lamp, low wall, shelf strip) sits on an edge seen from both sides. Not on a two-faced piece or an edge with a blank far side.",
    how: "Place the same piece twice at the same origin, turned 180 degrees about the vertical. For a visible pair offset 0.1-0.3 across. Two-armed fixtures and L-shaped lamps pair at 90 and 270.",
    numbers: "origins within 0.05 (6 sets); pair offset 0.1-0.3 (props; tiles 0.5).",
    overlap:
      "The twins share one volume, so the second costs one piece. It gives a face on the far side; not worth it where only one side is seen.",
    pitfalls: "Doubling a two-faced piece is pure waste. Parallel faces closer than 0.02 flicker.",
    seenIn: "6 sets. Examples: a street lamp, a partition, a ledge band.",
    tags: "twin back to back double 180 one-sided both sides partition lamp rail sign mirror",
  },
  {
    id: "surface.soft-between-hard",
    title: "Soft material between hard members",
    when: "A hard frame is rigid and bare, or needs age and contrast. Not over a play floor where large pieces would hide it.",
    how: "Hang or span cloth or hide pieces between parallel members, under a ridge, along an eave. Furl or tie back large pieces so play stays visible.",
    numbers: "cloth about 2% of pieces (2 sets).",
    overlap:
      "Edges rest against or sink slightly into the members so no gap shows. It adds a soft contrast; not worth it where cloth would be a single flat piece hiding the interior.",
    pitfalls:
      "Cloth touching only one member floats. A big furled piece high above the play area hides the floor from a 45-degree camera.",
    seenIn: "3 sets. Examples: a market awning, a siege-machine pad, banners between posts.",
    tags: "cloth soft hide awning curtain banner drape furled between members frame canopy",
  },
  {
    id: "surface.floor-variation",
    title: "Let the floor carry its own pattern",
    when: "A large uniform floor needs scale, direction or wear. Not on small rooms or floors covered by dressing.",
    how: "Lay stripe or border variants as lines at the use rhythm, alternating 0 and 180, closed by end variants. Add one accent piece now and then. A board turned 90 degrees per tile makes a weave; break it in a few tiles for a used floor.",
    numbers:
      "60-75% of the floor left plain (3 sets); one accent per 4-6 tile squares (2 sets); weave breaks none where kept, a few where makeshift.",
    overlap:
      "Plates abut; an accent prop that overlaps a plate stands at least 0.02 above it (a tile 0.25), because overlapping faces at one height flicker. It gives direction and craft; not worth it under large dressing.",
    pitfalls: "Stripes at the structural rhythm look mechanical. Pattern on every floor reads as noise.",
    seenIn: "4 sets. Examples: a carpet runner, a deck, a ritual inlay.",
    tags: "floor pattern stripe border inlay weave accent plate tiles runner wear breaks",
  },
  {
    id: "surface.patch-and-damage",
    title: "Patches and debris laid on a sound cover",
    when: "A big flat or sloped cover reads new or uniform and should read mended or leaking. Not on a cover meant to be pristine.",
    how: "Lay a base run of the largest cover piece at one height. Add 1-tile patches of a few other cover kinds, each stepped at least 0.02 above the base if a prop, 0.25 if a tile, in runs of 1-3, never a whole span, on quarter turns. For damage, lay flat debris and boards along the slope and one hole with short beams as rafters.",
    numbers:
      "patched share 30-45% from 3-4 kinds at 2-3 heights (1 set, so an option, not a norm); debris a few per roof tile at most.",
    overlap:
      "Patches stand above the base and never fully hide it. It gives a mended look; not worth it past about 0.35 per tile.",
    pitfalls: "Coplanar patch faces flicker. A patch spanning a whole length reads as a new roof.",
    seenIn: "2 sets; numbers from 1 set. Examples: a roof, a tarp, a plate cover.",
    tags: "patches patchwork cover roof tarp damage hole rafters debris mended worn canopy overlay",
  },
  {
    id: "surface.later-addition",
    title: "Later work: a lighter mass, sags, odd supports",
    when: "A build should look grown over time or improvised. Not for a planned or ceremonial build.",
    how: "Along part of 1-2 faces, public ones first, add a lower, lighter mass in a kit lighter than the core, with its own lower cover. Keep the level above on the core line. Optionally sag a few of its openings and edge pieces by one step; give its open edge a different post in each regular bay.",
    numbers:
      "mass 60-100% of the face, 20-30% of the footprint (2 sets); the sag and mixed-post options each come from 1 set, so use them lightly: a minority of openings sag, the core never.",
    overlap:
      "The mass butts the core and its cover tucks under the core's edge. It gives a grown-over plan; not worth it on a small object.",
    pitfalls: "A mass in the core's own kit reads as part of it. Two-step sags read as errors.",
    seenIn: "2 sets; sags and supports from 1 set. Examples: a market hall, a mine shed, a hab module.",
    tags: "lean-to addition annex later work lighter kit sag edge mismatched posts supports improvised extension",
  },
];
