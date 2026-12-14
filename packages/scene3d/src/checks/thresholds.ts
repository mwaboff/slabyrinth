/**
 * Every number the scene checks decide by, in one table, each with its reason. Units are tiles (1 tile = 5 ft in game)
 * unless the name says otherwise. Change a number here, never in a check (those core's checks share live in core's
 * util/sharedChecks.ts, read here).
 */
import { SUPPORT_SLACK } from "@slabyrinth/core";

export const CHECK_THRESHOLDS = {
  // ── support (floating, sunk) ──
  /**
   * A piece resting this far above the surface under it still rests on it (the game's 0.25 snap leaves no less): core's
   * support slack, from its one home (util/sharedChecks.ts), which core's checks on measured shapes read too.
   */
  floatGap: SUPPORT_SLACK,
  /** A piece may sit this deep into what it stands on and still count as standing on it (feet sunk in a rug). */
  restDepth: 0.35,
  /** Pieces whose boxes come this close touch (structural pieces carry each other through such a touch). */
  touch: 0.06,
  /** Two floor pieces side by side carry each other when their tops differ by less than one 0.25 snap step. */
  flushStep: 0.26,
  /** A piece that hangs on a wall touches one within this reach (a torch's bracket stands off the wall's face). */
  mountReach: 0.25,
  /** A loose piece more than this share of whose height is below the floor it stands on is sunk. */
  sunkShare: 0.5,
  /** Pieces lower than this are cover (rugs, decals) and are never sunk. */
  sunkMinHeight: 0.2,
  /** A piece whose bottom is within this of its level's base with nothing at all under it is the ground itself. */
  groundSlack: 0.3,
  /** A sunk piece more than this share under the ground is a fault (less: a warning). */
  sunkFault: 0.85,
  /** A piece's feet: its vertices within this of its lowest point ... */
  footBand: 0.03,
  /** ... each moved this far in toward its middle (so a line down meets what it stands on, not its own rim) ... */
  footInset: 0.04,
  /** ... at most this many of them. */
  footSamples: 9,

  // ── surfaces (deck_hole, floor_over_open, roof_open) ──
  /** Samples per side of a planned cell (3: a 3 × 3 grid, inset so wall strips at the edges are not read). */
  cellSamples: 3,
  /** Inset of the samples from the cell's sides. */
  cellInset: 0.2,
  /** A floor's surface is looked for this far above and below the planned walkable top. */
  floorBand: 0.3,
  /** A cell is holed when at least this many of its samples meet no floor (a missing tile, not a crack). */
  holeSamples: 3,
  /** A floor's own thickness under its top (a tile is half a tile thick): where the floor band reaches down to. */
  floorDepth: 0.5,
  /** A holed or open-to-the-sky cell is a fault when at least this share of it is (or when several cells are). */
  surfaceFault: 0.66,
  /** How tall the box of a roof_open finding is above the storey's floor (a storey's room). */
  roofFindingHeight: 2.5,
  /** A roofed cell is open to the sky when at least this many of its samples see the sky. */
  skySamples: 3,
  /** Anything this far above a storey's floor covers it (a roof, the floor of the storey above). */
  coverAbove: 1.2,

  // ── shells (shell_gap) ──
  /** Samples along a run, apart. */
  runStep: 0.1,
  /** A clear stretch narrower than this is a crack between pieces (the game's own seams), not a gap. */
  gapMin: 0.25,
  /** A gap at least this wide is a fault (a person sees through it); narrower ones are warnings. */
  gapFault: 0.5,
  /** Heights above a building storey's floor its walls are probed at (all below the lowest wall's top). */
  wallHeights: [0.3, 0.9, 1.5],
  /** A wall height is probed only this far below the storey's wall top at least (its top course is not the wall). */
  wallTopMargin: 0.1,
  /** An arrangement piece set more than this below its base is set into the ground by the plan. */
  plannedSink: 0.01,
  /** Heights above a deck its rail or bulwark is probed at (a ship's bulwark is about a tile high). */
  railHeights: [0.25, 0.55],
  /** A boundary ray starts this far inside the planned edge and ends this far outside it (a wall's band). */
  rayInside: 0.55,
  rayOutside: 0.75,
  /** An object's rail or hull may stand this far out from its deck's square cells (a bow's curve round them). */
  railOutside: 4,
  /** A gap's finding box: this far either side of the wall's line, and this far above and below the probed heights. */
  gapBoxDepth: 0.5,
  gapBoxRise: 0.25,
  /** The pieces either side of a gap: those of the enclosure within this of it. */
  gapSideReach: 0.5,
  /** A roof space is probed from this far above its storey's wall top (under the lowest eave and deck) ... */
  roofProbeFrom: 0.3,
  /** ... every this far up ... */
  roofProbeStep: 0.5,
  /**
   * ... to its rect's longer side plus this (a deck, the overhang each side: a shed rises across its whole span, a gable
   * or hip half of it), wherever the roof is measured over the point.
   */
  roofReach: 2.5,
  /** A roof-space ray looks in from this far outside the wall line: past a roof's one-cell overhang, in the open. */
  roofEyeOut: 1.5,
  /**
   * A height is in the roof space only where the roof over it is more than this above it: the triangle between a course
   * of gable and the slope over the next cell (a tile of rise per cell, every pitched kit) is the roof's own seam, open
   * in every generator's gables and hidden by the overhang, not a gap.
   */
  roofSeam: 1.1,

  // ── clashes ──
  /** Sample spacing over two pieces' shared plan area. */
  clashStep: 0.1,
  /** Two pieces clash when their columns overlap by this share of the smaller piece's own columns. */
  clashShare: 0.3,
  /** And by at least this volume (cubic tiles): two candles touching are not a clash. */
  clashVolume: 0.02,
  /** A clash of at least this share is a fault (less: a warning). */
  clashFault: 0.6,
  /** A piece lower than this is flat cover (a rug, a decal): things stand on it by design. */
  flatCover: 0.15,

  // ── joints (open_seam, detached, member_broken): measured on the real meshes, never on boxes ──
  /**
   * Two pieces whose real surfaces come within this are joined; farther, a member's joint is broken and a part held
   * only by reach is detached (the design's fault width, 0.1). Measured on the six stored scenes: pieces made to fit
   * read 0 to 0.03, a wall light's bracket stands up to 0.07 off its wall; pieces set by their boxes read 0.12 to 0.5.
   */
  joinGap: 0.1,
  /** Stations along a joint, apart (the design's 0.05). */
  seamStep: 0.05,
  /** A station's ray runs this far either side of the surface, along its normal (0.3 out to 0.3 in). */
  seamRay: 0.3,
  /**
   * A slit is seen through (a fault) when nothing stands within this of its middle either way across the surface;
   * with a piece nearer behind it (a back-to-back wall, a floor's edge) it is a backed recess (a warning).
   */
  seamThrough: 1,
  /** A station is read on a piece's face within this of the piece's side toward the joint ... */
  seamBand: 0.06,
  /** ... and checked closed just this far inside that side. */
  seamInset: 0.03,
  /** A face is one of the piece's large faces when this share of its surface faces within `seamCone` of it. */
  seamFace: 0.12,
  /** Cosine of the cone a large face's normals keep (30°). */
  seamCone: 0.866,
  /** Stations read on faces at most this steep from the vertical (|normal y|): standing surfaces only. */
  seamUpright: 0.5,
  /**
   * An open stretch at least this wide across a joint is a seam, and a fault (the design's fault width). The design's
   * 0.05 warning band is left out: on the stored scenes every stretch from 0.05 to 0.1 was a door frame's own notch,
   * closed to the eye.
   */
  seamWidth: 0.1,
  /** A seam runs at least this far along its joint (shorter: a notch, not a slit). */
  seamLength: 0.25,
  /**
   * The face met across a slit continues the station's face when their normals keep within this cosine (45°: a closed
   * ring of eight or more facets turns no more at a joint) and it stands off the station's plane by no more than the
   * slit is wide.
   */
  seamContinue: 0.7,
  /**
   * A piece's side is walked when the piece is at least as long that way as across, within this factor (the facts
   * pass's square, 10 %): the end of a thick piece faces along its run, not across the surface.
   */
  seamSquare: 1.1,
  /**
   * A surface piece is a shell where a slit is read when its back face lies within this behind the face (panels,
   * courses and planks are at most half a tile thick). A slit beside a solid mass (a rock column, a block a tile thick,
   * a single face) is reported as a warning between masses: on the stored scenes most such were crevices between rock
   * columns, but a course of thick blocks can have a real slit.
   */
  seamShell: 0.6,
  /** A planned passage is open from its floor up this far (one storey, decisions: 2.5 tiles). */
  passageHeight: 2.5,
  /**
   * In a declared surface, a third piece touching two others lies between them when its middle is within this slope
   * (tan 30°) of the line between theirs, seen from that line's middle: on a curve or a ring the piece between two
   * others sits about tan 15° off their chord; a slab beside a hole in a grid sits a whole slab (tan 45°) off it.
   */
  seamBetween: 0.577,
  /** Wider than this, an open stretch is no joint of two pieces: the surface ends there or a planned opening is. */
  seamMax: 1.1,
  /** Stations of one seam lie within this of each other (both faces of a piece up to this thick are one seam). */
  seamJoin: 0.35,
  /**
   * In a scene with no plan (a bare slab) only: an open stretch at least this wide, on walkable floor on both sides and
   * a walker's height tall, is a way through (the smallest door is a tile; TaleSpire's 0.25 snap leaves 0.9 of it). With
   * a plan, only a planned passage or an opening piece makes a stretch an opening. Also how near a planned passage's run
   * the stretch's middle must lie.
   */
  openingWidth: 0.9,
  /** A member is at most this thick across (the facts pass's post: 0.6) ... */
  memberThick: 0.6,
  /** ... and at least this many times as long as it is thick (its "post" and "long" rule: twice). */
  memberAspect: 2,
  /** Two members chain when their axes keep within this cosine (30°) ... */
  memberBend: 0.866,
  /**
   * ... and an end of one lies within this of an end of the other, and of no other member's end (one section after
   * another, not courses side by side): the joint a builder meant.
   */
  memberReach: 0.5,
  /**
   * In a declared member, a piece reached from a section through this many touching pieces of the group is its own
   * neighbourhood (the next section through a node, and the one after): near a free end it is no broken joint.
   */
  memberDetour: 3,
  /**
   * A declared surface whose underside stands this far at most (and more than `floatGap`) above what is under it, along
   * more of its run than it rests, is lifted off it (a course or a row raised a quarter or half a tile); farther is air
   * (an opening, a span), not a lift.
   */
  liftReach: 0.6,
  /** How far round a detached group its nearest attached piece is looked for. */
  detachReach: 1.5,

  // ── facing: the build's own rule and numbers (core objects/facing.ts FACING, frontCosine) ──

  // ── ways ──
  /** Inset from a passage's ends (its jambs). */
  wayInset: 0.15,
  /** A walker needs this clear width ... */
  walkerWidth: 0.5,
  /** ... and this clear height above the floor (a medium creature is a tile tall; 1.4 with its head). */
  walkerHeight: 1.4,
  /** Heights above the floor a passage is probed at, apart. */
  wayStep: 0.2,
  /** A passage ray reaches this far either side of its edge (through the wall's band). */
  wayReach: 0.6,
  /** A passage clear for less than this width is a fault (wider but short of a walker: a warning). */
  wayFault: 0.25,
} as const;

export type CheckThresholds = typeof CHECK_THRESHOLDS;
