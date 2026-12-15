/** The technique cards of the family "Joins and overlap" (generator 8, card set 1; agent/cards/card.ts says the format). */
import type { TechniqueCard } from "./card";

export const JOIN_CARDS: readonly TechniqueCard[] = [
  {
    id: "join.grid-and-free",
    title: "Tiles on the grid, props between",
    when: "choosing pieces for any part, and whenever a joint, curve, slope, skin or small overlap is needed.",
    how: "let tiles carry what lies on the grid: straight runs east-west or north-south, floors, courses, stairs, a kit's own curved and sloped tiles at quarter turns, each run and course on its kit's module so neighbours touch. Use props for what lies between: facets of a curve, diagonals, skins, small sinks and overlaps, anything turned 15°. find_pieces like:<tile id> kind:prop finds a prop of a tile's shape.",
    numbers:
      "tiles move 0.5 across and 0.25 up and turn 90° (game, measured). Tile runs and members step exactly their own width or length (99-100 %), courses their height; tile overlaps are whole steps, 0.5, 0.25 or 1.0; 0.88-0.93 of props overlap something (T5b, 40 sets).",
    overlap:
      "tiles touch on their module; overlap a tile by a grid step only where the extra is hidden. Builders do not cover tile joints with props.",
    pitfalls:
      "a tile run off its module leaves a slit; a tile turned 15° is refused; a tile placed at a fraction moves up to a quarter tile; a ring of tiles is a staircase, not a curve.",
    seenIn: "general rule (game measurement; 44 sets: tiles 100 % on the grid, props off it); numbers T5b.",
    tags: "tile prop grid quarter turn fraction curve diagonal skin band overlap sink kind",
  },
  {
    // shortened from card set 1 (244 words) by cutting repetition only (decisions.md, PR 8)
    id: "join.close-every-seam",
    title: "Close every seam of a surface",
    when: "a surface meant to read as one face, from pieces in rows, tiers or rings: a wall, a shell, a skin, a roof face. Not a railing, lattice or ruin (mark those open), nor where one kit piece spans the face.",
    how: "the operators close their own joints; you decide what is a surface, open or apart. Lay tiles on their kit's module so they touch: they need nothing more. Where two parts or kits meet, choose the joint: the kit's own joint piece, else overlap, else a band of short props along the same outline. Hide a curve-to-straight line under an upright post.",
    numbers:
      "a prop over a tile joint is at chance level (T5b); a tile overlaps only by a grid step; between props the overlap is the greater of 0.05 and 15 % of the smaller piece's extent across the joint (the app's); a band of props stands 0.02–0.05 proud, only where tiles meet props or another kit. A slit of 0.05 or more shows dark; faces under 0.02 apart flicker.",
    overlap: "only at joints seen from outside: one overlap or one band, never a duplicate piece.",
    pitfalls:
      "a joint covered on straight parts only stays open round corners and curves; parts of different operators meet with no joint unless you write one.",
    seenIn: "general rule.",
    tags: "seam gap slit joint tier course band corner curve close surface kit",
  },
  {
    id: "join.packed-members",
    title: "A closed or see-through face from members side by side",
    when: "a face, screen or top that no single piece spans, or a texture the kit lacks (boards, bars, slats, mesh), from thin long members. Not where a kit wall of the right size exists.",
    how: "run one member across its own width, or stack it up. Uprights run floor to floor and are buried at both ends; horizontal members at one height make a top. A door is a gap between two runs. A mesh or grille piece rows at its own width. Mark an open screen open. Add vary for a hand-built look.",
    numbers:
      "closed pitch exactly the width for tiles, 0.99 (0.91–1.01) of it for props; open screens 2–5 widths for tiles, 6–14 for props (T5b); uprights buried 0.25 (T5, n=33 (27)); a lattice stands 0.05–0.10 proud of a face (quoted).",
    overlap:
      "a pitch below 1.0 overlaps neighbours up to 20 % and hides a flat texture's seam. Below 0.8 the hidden part is waste.",
    pitfalls: "a thin member costs four or more pieces per tile of face; mark hidden sides detail.",
    seenIn: "25 sets. Examples: a partition, a deck of boards, a barred front.",
    tags: "members board slat bars screen grille mesh lattice pitch face top upright buried see-through ladder",
  },
  {
    id: "join.coursed-stack",
    title: "Build a height or a ribbed face in courses",
    when: "a face needs a ribbed or planked texture, or a height the kit's pieces do not make. Only on faces seen. Not where one tall piece has the height.",
    how: "stack one low, long strip with a height and a rise just under the strip's height, so the courses overlap. A lining stands 0.02–0.2 off the face behind. Make openings by omission: leave out the lower courses at a regular pitch and keep the top course as a lintel. Two-high kit walls overlapped vertically reach an odd height. For a deliberately thick built-up mass, step courses at 0.5–0.75 of their height.",
    numbers:
      "chain step exactly the height for tiles, 0.98 (0.30–1.09) of it for props; overlapping courses sit at 0.6–0.7 of height for props and at half the height for tiles (T5b); course count is height divided by step.",
    overlap:
      "a thick mass buries each joint (0.25–0.5 of a course); a chain takes the operator's joint overlap; a lining needs none.",
    pitfalls:
      "a long face lined with a thin strip costs hundreds of pieces, so line only seen faces. Large flat faces under 0.02 apart flicker.",
    seenIn: "24 sets. Examples: a plank wall, a low parapet, a fence of rails.",
    tags: "course stack height lining plank rail strip wall height omission lintel overlap step",
  },
  {
    id: "join.seamless-run",
    title: "Long members end to end with caps",
    when: "any member or edge longer than one piece: a beam, rail, pipe, ridge, trim, track. Not where one piece spans it.",
    how: "choose the piece and run with a length, or along for a path with bends or a rise. End a run in a different cap piece where its ends show. Split the run where something passes through. A topper over a barrier repeats at the barrier's own panel step so joints line up. An open run (rail, grille) steps wider and is marked open.",
    numbers:
      "closed runs: the operator sets the step and ends them flush or with a filler; open runs step 2–4.5 of the length (T5, n=11 (6)).",
    overlap: "the operator overlaps closed runs enough to bury the butt. Deeper shows nothing and is waste.",
    pitfalls:
      "a run ending in air looks unfinished: cap it or bury it in an upright. Runs of mixed pieces read broken unless the pieces share a profile.",
    seenIn: "11 sets. Examples: a roof ridge, a pipe along a corridor, a handrail.",
    tags: "run along member beam rail pipe ridge cap end overlap length step split",
  },
  {
    id: "join.sink-to-hide",
    title: "Sink a piece to hide or to make a height",
    when: "a part is too tall, shows an unwanted end or feature, or a borrowed piece's identity side must go; or the stock lacks a top at the height you need. Not where a piece of the right size exists.",
    how: "place the piece lower by a share of its own height so only the wanted part shows above something solid that hides the rest (ground, floor, mass). One flat-topped piece lowered to several depths gives several heights; two side by side widen a top. Ends laid by along get the joint overlap from the app; you choose any deeper, and sink the rest yourself.",
    numbers:
      "a prop into a tile 0.43–0.62 of its height (0.11–0.93), a prop into a prop 0.61–0.67; a tile into a tile by whole quarter steps, 0.25 most often (T5b, box-based, overstates); posts 0.25 (T5, n=33 (27)); never past 0.75 unless a floor hides the rest.",
    overlap:
      "sinking is the overlap here. Worth it when the visible shape changes; waste when the buried part was hidden anyway.",
    pitfalls: "a box is bigger than the mesh, so measure the mesh. A sunk face level with another flickers.",
    seenIn: "26 sets. Examples: a stemmed glass read as a cup, a half-sunk rock, a lowered slab.",
    tags: "sink bury hide depth ground base foot post seat embed height flat top block step inlay",
  },
  {
    id: "join.co-located-overlay",
    title: "Two pieces at one spot combine detail",
    when: "a flat or low piece needs a texture none of the stock pieces has: a grating over boards, a cracked variant over a plain one, a trim variant over a panel; or a rough floor shows repetition. Only on pieces with an irregular surface.",
    how: "set two different pieces at the same centre, one turned 0 and one 90 or 180. On irregular paving set the same piece twice, the second turned 180 and a little higher. A single layer can spread all four quarter turns.",
    numbers:
      "turns 0, 90, 180 (general rule); a raised second layer steps at least 0.02 for a prop, 0.25 for a tile (general rule).",
    overlap:
      "the pair is the overlap and pays only if the second shows through or over the first. If the lower piece ends fully covered, drop it.",
    pitfalls:
      "flat textured faces at one height flicker in the overlap: step each by at least 0.02 or let them abut. Four layers at one spot is waste.",
    seenIn: "4 sets. Examples: a grate over water, a rough floor, a woven rug over boards.",
    tags: "overlay twin two layers same spot grate variant paving floor turn 180 repetition flicker detail",
  },
  {
    id: "join.thicken-by-duplicate",
    title: "Thicken a thin piece with a near-copy",
    when: "the only piece of the right shape is thinner than the part needs and no thicker kin exists. Try a thicker piece first.",
    how: "set a second copy of the same piece and heading, shifted along its thin axis.",
    numbers:
      "shift 0.05–0.28 for props (median 0.16–0.20), one grid step for tiles (0.5 across, 0.25 up) (T5b); keep the faces at least 0.02 apart.",
    overlap:
      "the copies overlap almost entirely; the gain is thickness only. A third copy adds nothing visible.",
    pitfalls:
      "faces under 0.02 apart flicker; a real shift of 0.1 or a thicker piece is safer. Many small near-copies burn the piece budget for little gain.",
    seenIn: "16 sets. Examples: a thin plate made sturdy, a bar made thick, an edge made heavy.",
    tags: "thicken duplicate near copy thin plate offset flicker double layer shift",
  },
  {
    id: "join.stretch-by-overlap",
    title: "Stretch a piece with overlapped copies",
    when: "a part wants a length or width the stock pieces lack: a flat top for many, a wide rest, a long slab. Check find_pieces for a piece of the size first.",
    how: "run copies of one piece along its long axis, or side by side across it, each overlapping the last. Cover the seam with one item (a rail, a cloth, a dish, a cap). Where ends are clean, go end to end at 1.0.",
    numbers:
      "step 0.25–0.75 of the piece's length (a tile's in half-tile steps); side by side 0.5–0.75 of its width for a double width (3 sets).",
    overlap:
      "the middle copies are hidden, so overlap this deep only when ends or edges would show a gap; with clean ends step to 1.0.",
    pitfalls:
      "overlapped copies at one height flicker: raise each by at least 0.02 or hide the seam under the covering item.",
    seenIn: "4 sets. Examples: a long flat slab, a double rest, a long raised top.",
    tags: "stretch longer wider copies overlap furniture slab top seam cover step double",
  },
  {
    id: "join.buried-line",
    title: "A floor line from a barrier sunk to its top edge",
    when: "a marking on a floor or ground: a lane, a ring, a border, a diagram, an inlay. The line must be thin and flat. Not where a flat piece of the right form exists.",
    how: "take a low barrier with a thin top member and set it lowered so only its top shows. Chain straight pieces end to end, corner pieces for bends, 45° pieces for diagonals. Space parallel lines at the pitch of what they mark. Props only: a tile shows in quarter-tile steps.",
    numbers: "96–99 % buried, 0.02–0.07 showing (2 sets); the operator steps the chain.",
    overlap:
      "bury all but 0.02–0.07; the buried body is waste but the only way to a thin line, so use it only where no flat piece exists.",
    pitfalls: "a top level with the floor flickers; a line that stops short shows its end.",
    seenIn: "2 sets. Examples: a lane marking, a ritual circle, a border.",
    tags: "line buried floor marking lane border inlay barrier sunk thin top edge path",
  },
  {
    id: "join.overlap-only-if-seen",
    title: "Overlap what shows, skip what does not",
    when: "deciding per part whether to overlap, sink, band or leave open. Overlap is the norm for props; tiles touch on their module.",
    how: "ask what the viewer sees at each joint. A slit that would show: close it (seam card). A part meant to be open: mark it open. The app only defaults a part's role from its operator and never marks a part open; it does not decide how deep a part sinks, or whether a hidden overlap is worth its pieces.",
    numbers:
      "0.88–0.93 of props overlap another; tiles mostly touch and overlap only in whole steps, 0.5, 0.25 or 1.0 (T5b, 40 sets).",
    overlap:
      "worth it when it closes a slit, thickens a shape or hides an end. Waste when it lies wholly inside another piece or doubles an unseen face.",
    pitfalls: "faces under 0.02 apart flicker; many hidden copies burn the piece budget.",
    seenIn: "33 sets. Examples: a building front, a vehicle body, a piece of furniture.",
    tags: "overlap sink band open waste hidden flicker budget decide seam joint pieces",
  },
];
