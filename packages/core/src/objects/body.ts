/**
 * The body of a composed object (objects/composed.ts): its frame, read once from the body the plan describes (or a
 * preset writes) and shared by every maker. Built along +x (front east), waterline at y = 0; the composed recipe turns
 * the whole draft to face +z (objects/recipe.ts).
 *
 * Rules (each a parameter or a measured rule, never a per-object tweak):
 * - The form sets the proportions: an open hull (low freeboard, no deck to walk), a flat one (a low decked hull, its
 *   waist open over the hold when it has rooms) or a deep one (a high-sided decked hull, railed along its sheer).
 * - The back end's form is a parameter: pointed (a second bow), round (facets to a half round) or square (a transom: a
 *   short knuckle of one facet). Raised decks over the ends carry the side up by one deck, railed like the waist.
 * - The ship kit's grid hull (SHIP_KIT_FRAME) is the shell when the palettes have its tiles and the body is one it
 *   builds: decked, a square back, no stated beam, no raised front, a length on the kit's grid. Otherwise the sides
 *   are planked bands on 15° facets (objects/makers/shell.ts).
 * - With rooms aboard (`interior`) the hull reaches one storey under the main deck to the hold's floor and raised decks
 *   stand one storey above it, so every deck lies at a level's floor (resolve/objectSite.ts).
 * Deterministic: everything follows from the body and the palettes.
 */
import { run } from "../arrange/along";
import { polyline } from "../arrange/path";
import {
  extent,
  type ArrangePiece,
  type Arrangement,
  type LocalBox,
  type Placed,
  type XZ,
  placedBox,
} from "../arrange/piece";
import { transform } from "../arrange/transform";
import type { ObjectEnd, ObjectForm, ObjectStoreyUse } from "../contracts/plan";
import { DECKED_BEAM_MIN } from "../plan/composedObjects";
import { generatorProfile } from "../plan/generator";
import { pieceFacts } from "../gen/pieceFacts";
import { hashUnitMixed } from "../util/hash";
import { maxOf } from "../util/lists";
import type { ObjectKit } from "./kit";
import { bodySide, clipPolygonX, closedOutline, halfWidthAt, insetConvex, type BodyPlan } from "./outline";
import { at, type Condition, type Space, type Surface } from "./recipe";

export type SternForm = "pointed" | "round" | "transom";

/** One storey: a level's floor (0.5) and its walls (2), the height between a body's decks when it has rooms. */
export const STOREY = 2.5;
/** How far a room's cells stand in from the hull's inside: the half cell its wall stands in (walls host outside). */
export const ROOM_WALL = 0.5;
/** How far the hull of a body with rooms is sunk into the hold's floor. */
const HOLD_SINK = 0.3;
/** A deck's floor thickness: the kit's deck tiles are half a tile thick, laid on the hull's top. */
export const DECK_FLOOR = 0.5;
/** The bulwark's thickness: the kit's rail tiles stand in the outer half cell of the deck's edge. */
export const KIT_RAIL = 0.5;
/** How far in from the gunwale the kit hull's shell is at the hold's floor (ASSUMED; the cutaway shows it). */
const HULL_SHELL = 1;
/** How much the side draws in per tile of height above the deck (a share of the half-beam). */
const TUMBLEHOME = 0.04;
const TAN15 = Math.tan((15 * Math.PI) / 180);

/**
 * How the ship kit's pieces are turned, in the body's frame (front +x, left +z; a front-north body's TaleSpire turn is
 * the frame yaw less 90°). Measured from the game's own meshes (objects/shipKitGeometry.ts; test/unit/objects/
 * shipKitFrame.test.ts holds this table to it), after three rounds of the owner's screenshots:
 *   - hull side: a 2-tile slice of the cross-section (2 along the ship, 4 across), gunwale and outer planking on its
 *     rot-0 south edge: port 6 steps for a bow-north ship (`sidePortYaw`), starboard half round;
 *   - bow and stern halves: "L" is the PORT half, "R" the starboard, both at 12 steps for a bow-north ship
 *     (`halfYaw`); the halves are nearly symmetric about their own diagonal, so a near miss (round 3) also looks closed;
 *   - curved bow fence: port 12 steps, starboard 18 (`bowFenceYaw`, `bowRailStarboardTurn`);
 *   - rig and props: the bowsprit rises and the shrouds climb toward +z, a set sail bellies toward +z, the boat's bow
 *     is +z (`bowYaw`); guns and controls turn by their mesh-read fronts (objects/facing.ts, not this table); the stern
 *     gallery faces -z with "L" its port corner;
 *   - NOT settled by the mesh: which face of a side fence or a ship wall is outboard (the shell keeps the fence's base
 *     lip and the walls' plain face outboard, their posts and mouldings inboard);
 *   - the bow filler and the rudder fin are centre strips of a 10-wide hull; the kit has no centre strip for the
 *     midship (the side tiles reach the centreline from a beam of 8), so the kit's hulls keep a beam of 8 without them.
 */
export const SHIP_KIT_FRAME = {
  /** Frame yaw that turns a kit piece's bow (+z at rot 0) to the body's front (+x): rails, walls, gallery, rig. */
  bowYaw: 90,
  /** Frame yaw of the bow and stern halves (12 steps for a bow-north ship). */
  halfYaw: 270,
  /** Which side a hull tile's "L" half goes on: +1 port (+z), -1 starboard. Measured: "L" is the port half. */
  leftSide: 1,
  /** Frame yaw of the hull side on the port (+z) side (6 steps bow-north); the starboard side is turned half round. */
  sidePortYaw: 180,
  /** Frame yaw of a straight wall or rail on the port side (its face outboard); starboard is turned half round. */
  facePortYaw: 180,
  /** Frame yaw of the curved bow fence on the port half (12 steps bow-north). */
  bowFenceYaw: 270,
  /** Extra turn from the port half of the curved bow fence to the starboard half (18 steps bow-north). */
  bowRailStarboardTurn: 90,
  /** Frame yaw of a piece that climbs or points toward its +z, to climb or point toward the frame's +z. */
  plusZYaw: 0,
  /** Frame yaw of the rudder fin, the centre strip of a widened square stern (0 steps bow-north). */
  rudderYaw: 90,
  /**
   * Frame yaw of the quarter-round wall on the port half of the bow (a wall storey round the bow): the wall's arc is
   * the bow half's rim turned a quarter on (measured from the meshes: the arc, radius 4 about its corner, and the rim,
   * the bow fence's line); the starboard half is a quarter further, as the fence's (the arc is symmetric about its
   * diagonal, so the turn mirrors it).
   */
  bowWallYaw: 0,
} as const;

/** The ship kit's grid hull: its tiles and the grid they lay on (measured from the pieces). */
export interface KitHull {
  readonly side: ArrangePiece;
  readonly bowL: ArrangePiece;
  readonly bowR: ArrangePiece;
  readonly bowFill: ArrangePiece | null;
  readonly sternL: ArrangePiece;
  readonly sternR: ArrangePiece;
  readonly rudder: ArrangePiece | null;
  /** A side section's length along the ship (2: the tile's x). */
  readonly section: number;
  /** The bow's and the stern's block length along the ship (4). */
  readonly end: number;
  /** A bow half's width (4). */
  readonly half: number;
  /** A filler's width (unused while the beam is two halves). */
  readonly fill: number;
  /** The hull side's width across, centreline to gunwale (4: the tile's z). */
  readonly sideWidth: number;
  /** The hull's depth, keel to deck (5). */
  readonly height: number;
  /** The stern gallery's depth along the ship (2), 0 without one. */
  readonly gallery: number;
  /** The flat strip laid along the keel between the halves of a widened hull (2 x 2, a tile thick), when the kit has it. */
  readonly strip: ArrangePiece | null;
}

/**
 * The beams the kit's grid hull builds for a body with this back: the two halves (8), and with the flat strips the
 * kit has for it (a filler at the bow, the strip along the keel, the rudder at a square stern or the bow's filler at a
 * bow-shaped one) the halves set apart by a strip (10).
 */
export function kitBeams(hull: KitHull, back: ObjectEnd): number[] {
  const beams = [2 * hull.half];
  const sternStrip = back === "square" ? hull.rudder : hull.bowFill;
  if (hull.bowFill && hull.strip && sternStrip) beams.push(2 * hull.half + hull.fill);
  return beams;
}

/** The kit beam nearest to `want` (the smaller on a tie). */
function nearestBeam(beams: readonly number[], want: number): number {
  return [...beams].sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b)[0] ?? want;
}

/** The kit's grid hull when the palettes have its side, bow and stern tiles (else null: the banded hull). */
export function kitHullOf(kit: ObjectKit): KitHull | null {
  const side = kit.piece("shipHullSide");
  const bow = kit.standIn("shipHullBow")?.pieces ?? [];
  const stern = kit.standIn("shipHullStern")?.pieces ?? [];
  const named = (ps: readonly ArrangePiece[], v: string): ArrangePiece | null =>
    ps.find((p) => p.variant.variant === v) ?? null;
  const [bowL, bowR, sternL, sternR] = [
    named(bow, "left"),
    named(bow, "right"),
    named(stern, "left"),
    named(stern, "right"),
  ];
  if (!side || !bowL || !bowR || !sternL || !sternR) return null;
  const bowFill = named(bow, "filler");
  return {
    side,
    bowL,
    bowR,
    bowFill,
    sternL,
    sternR,
    rudder: named(stern, "rudder"),
    // (seen in game: the side tile's x runs along the ship, its z across)
    section: side.variant.geom.size.x,
    end: bowL.variant.geom.size.x,
    half: bowL.variant.geom.size.z,
    fill: bowFill?.variant.geom.size.x ?? side.variant.geom.size.x,
    sideWidth: side.variant.geom.size.z,
    height: side.variant.geom.size.y,
    gallery: galleryOf(kit)?.reach ?? 0,
    strip: kit.piece("shipKeelStrip"),
  };
}

/** The length the kit's grid builds nearest to `length`: a bow block, whole side sections (at least one), a stern block. */
export function kitGridLength(hull: KitHull, length: number): number {
  const n = Math.max(1, Math.round((length - 2 * hull.end) / hull.section));
  return 2 * hull.end + n * hull.section;
}

/** The kit's stern gallery (corner, windows, corner: 2 x 2 tiles a storey tall), when it has its pieces. */
export function galleryOf(
  kit: ObjectKit,
): { depth: number; reach: number; place: (x0: number, y: number, hb: number) => Placed[] } | null {
  const ps = kit.standIn("shipGallery")?.pieces ?? [];
  const named = (v: string): ArrangePiece | undefined => ps.find((p) => p.variant.variant === v);
  const [l, r, w] = [named("corner-left"), named("corner-right"), named("window")];
  if (!l || !r || !w) return null;
  const depth = w.measures.width;
  return {
    depth,
    // a raised deck reaches its end wall: the gallery's solid face (gen/pieceFacts.ts `wallDepth`), not its box
    reach: pieceFacts(w.variant.name).wallDepth ?? depth,
    place: (x0, y, hb) => {
      const out: Placed[] = [];
      const x = x0 + depth / 2;
      out.push(at(l, x, y, hb - l.measures.length / 2, SHIP_KIT_FRAME.bowYaw));
      out.push(at(r, x, y, -hb + r.measures.length / 2, SHIP_KIT_FRAME.bowYaw));
      for (let z = -hb + r.measures.length; z < hb - l.measures.length - 0.01; z += w.measures.length)
        if (z + w.measures.length <= hb - l.measures.length + 0.01)
          out.push(at(w, x, y, z + w.measures.length / 2, SHIP_KIT_FRAME.bowYaw));
      return out;
    },
  };
}

/** What the frame is read from: the body, and how the object is set (a site's rooms, lanes and gangway port). */
export interface BodySpec {
  /** Tiles (at least 4). */
  readonly length: number;
  readonly form: ObjectForm;
  /** Full width; default by form. */
  readonly beam?: number;
  readonly back: ObjectEnd;
  /** The front end's shape in plan (default pointed). */
  readonly front?: ObjectEnd;
  /** How high the side stands over the waterline to the main deck (tiles); default by form. A planked hull only. */
  readonly freeboard?: number;
  /** How far the side's top rises from the waist to each end (tiles); default by form. A planked hull only. */
  readonly sheer?: number;
  readonly raised: { readonly back: boolean; readonly front: boolean };
  /**
   * The storeys inside a decked body with rooms, bottom up (default one hold): the bottom one in the hull's bottom,
   * each further one a wall storey over it (plan/composedObjects.ts `objectStoreys`).
   */
  readonly storeys?: readonly ObjectStoreyUse[];
  /**
   * How much higher than a storey a planked body's raised decks stand over its main deck (a site sinking the body's
   * decks under its level's floor lifts them back by as much, so the cabins' walls, a storey tall from the level's
   * floor, stay under them).
   */
  readonly raisedLift?: number;
  /** How far the hull reaches below the waterline (default 0.3: into the floor it stands on). */
  readonly draft?: number;
  /**
   * Rooms aboard (a decked body placed as a site, resolve/objectSite.ts): the hull reaches down one storey under the
   * main deck to the hold's floor (sunk 0.3 into it), raised decks stand one storey above it (cabins under them), and
   * the decks' whole cells, the breaks' bulkheads, the steps, the hatch and the keel are left to the level (areas,
   * walls, links, the hold's floor). An open body has none.
   */
  readonly interior?: boolean;
  /**
   * Stations along the length (x from the back -length/2 to the front +length/2, the frame) where deck props leave the
   * deck clear across: the hatches' ladders and the gangway (a site's lanes).
   */
  readonly clear?: readonly number[];
  /** A gangway port: the bulwark left open one cell wide at station `x` on the left (+1) or right (-1) side. */
  readonly gangway?: { readonly x: number; readonly side: 1 | -1 };
  readonly condition?: Condition;
  /** The place's wealth (0 poor, 1 modest, the default, 2 wealthy, 3 lavish): its trim and fittings. */
  readonly wealth?: Wealth;
  readonly seed: string | number;
}

/** A body's wealth, from its place's character (resolve/character.ts `wealthIndex`). */
export type Wealth = 0 | 1 | 2 | 3;

export interface Raised {
  readonly x: number;
  readonly y: number;
}

/** One storey inside a body: what it is for and its floor's top (the bottom storey's in the hull's bottom). */
export interface FrameStorey {
  readonly use: ObjectStoreyUse;
  readonly floorY: number;
}

/** The storeys over a rim deck: the bottom one a storey under it, each further one a storey up from the rim. */
function storeysOver(rim: number, uses: readonly ObjectStoreyUse[]): FrameStorey[] {
  return uses.map((use, k) => ({ use, floorY: k === 0 ? rim - STOREY : rim + (k - 1) * STOREY }));
}

/**
 * Where a body is set. Only "water" is built today (it floats, its waterline on the board's one water plane, moored
 * beside dry ground with a gangway); a body on the ground or in the air is a later value of this, read where it differs
 * (resolve/objectSite.ts), never a word of the plan yet.
 */
export type BodySetting = "water";

/** Whether a body of a setting floats (its waterline on the board's water plane, moored with a gangway). */
export const AFLOAT: Readonly<Record<BodySetting, boolean>> = { water: true };

/**
 * The palette role family of the things a body of a setting carries (a vessel's deck: the ship kit's `ship.*`): a part
 * by hint ranks that family's pieces first (palette/hintRank.ts), so "wheel" aboard is the ship's wheel, not a cart's.
 */
export const SETTING_FAMILY: Readonly<Record<BodySetting, string>> = { water: "ship" };

/** The frame every maker reads (see the file header). */
export interface BodyFrame {
  readonly setting: BodySetting;
  readonly form: ObjectForm;
  readonly plan: BodyPlan;
  readonly stern: SternForm;
  /** The front end's form (a square front is a transom at the bow: a punt's, a pram's). */
  readonly front: SternForm;
  readonly draft: number;
  /** The main (weather) deck's top: the top of the hull's highest storey. */
  readonly deck: number;
  /**
   * The top of the deck on the hull bottom's rim: the main deck of a one-storey hull, else the second storey's floor.
   * A site stands it at its level's floor (resolve/objectSite.ts); equal to `deck` without wall storeys.
   */
  readonly rim: number;
  /** The storeys inside (rooms aboard only), bottom up: their use and their floor's top. */
  readonly storeys: readonly FrameStorey[];
  /** Solid side above the deck (a coaming or gunwale) before the sheer's rise. */
  readonly above: number;
  /** A level railing along the sheer on the side's top (deep bodies). */
  readonly railed: boolean;
  readonly sheerRise: number;
  readonly rake: number;
  readonly fore: Raised | null;
  readonly aft: Raised | null;
  readonly condition: Condition;
  readonly wealth: Wealth;
  readonly seed: string;
  /** Rooms aboard (BodySpec.interior). */
  readonly interior: boolean;
  /** With rooms: the stretch (x from, to) where the hold lies open to the sky, no main deck over it (a flat body). */
  readonly openHold: readonly [number, number] | null;
  /** The raised ends asked for that the body has no room for (`fitEnds`), front first: built without them. */
  readonly dropped: readonly ("front" | "back")[];
  /** Stations deck props keep clear (BodySpec.clear). */
  readonly clear: readonly number[];
  readonly gangway: BodySpec["gangway"] | null;
  /** The kit's grid hull, when the shell is built from it (else the banded hull of stand-ins). */
  readonly hull: KitHull | null;
  /** How much the sides draw in per tile above the deck (a share of the half-beam; none for a grid hull). */
  readonly tumble: number;
  /** How the ends draw in toward the keel under the deck on the rim (`endTuck`); none before generator 7. */
  readonly tuck: EndTuck;
}

/**
 * How a body's ends draw in toward the keel (the tuck, or run), so the upper ends overhang the lower and nothing low
 * ever projects past what stands over it: `along`, how far (tiles) each end stands in at the keel from where it stands
 * at the deck on the rim; `across`, the share a square end's half-width loses there. Both from the body: about a tenth
 * of the beam along, plus 0.3 a storey over the bottom one (a taller stern overhangs more), never over a tenth of the
 * length; a fifth of the end's width across (a little more each storey). A raft's floats have none.
 */
export interface EndTuck {
  readonly along: number;
  readonly across: number;
}

const NO_TUCK: EndTuck = { along: 0, across: 0 };

function tuckOf(d: BodyFrame): EndTuck {
  if (d.form === "raft") return NO_TUCK;
  const beam = 2 * d.plan.halfBeam;
  const over = Math.max(0, d.storeys.length - 1);
  const along = Math.min(0.1 * d.plan.length, 0.1 * beam + 0.3 * over, d.hull ? d.hull.end / 2 : Infinity);
  // (the kit's hull tiles are its shape: its square end slides in whole, its width stays the tiles')
  return { along, across: d.hull ? 0 : Math.min(0.4, 0.2 + 0.05 * over) };
}

/** The body's end tuck (see `EndTuck`). */
export const endTuck = (d: BodyFrame): EndTuck => d.tuck;

/**
 * How far an end of the kit's grid hull slides in along the body (its square end's block: the curved bow block's mesh
 * already rounds in under the rim), toward the middle; 0 for a planked hull (its courses follow `sideAt`).
 */
export function kitEndShift(d: BodyFrame, aft: boolean): number {
  if (!d.hull || (aft ? d.stern : d.front) !== "transom") return 0;
  // (only under something to overhang it: a wall storey, or a raised deck over that end; a bare deck's edge is not one)
  const over = d.storeys.length > 1 || (aft ? d.aft : d.fore) !== null;
  return over ? d.tuck.along : 0;
}

/**
 * The hull's outline where it meets the water (y = 0): a planked hull's side there; the kit's tiles are its deck's
 * outline, a square end block slid in by its shift.
 */
export function waterlineOf(d: BodyFrame): XZ[] {
  if (!d.hull) return closedOutline(sideAt(d, 0));
  const half = d.plan.length / 2;
  return clipPolygonX(
    closedOutline(sideAt(d, d.deck)),
    -half + kitEndShift(d, true),
    half - kitEndShift(d, false),
  );
}

/** The share (0..1) of the tuck a height takes: none at the deck on the rim and above, all of it at the keel. */
function tuckShare(d: BodyFrame, y: number): number {
  const span = d.rim + d.draft;
  return span <= 1e-9 ? 0 : Math.max(0, Math.min(1, (d.rim - y) / span));
}

/**
 * A body's default beam as a share of its length, by form (the training's L/B: an open boat 2.8, a ship 3.7); a raft's
 * platform is near square.
 */
export const BEAM_SHARE: Readonly<Record<ObjectForm, number>> = {
  open: 0.36,
  flat: 0.34,
  deep: 0.27,
  raft: 0.6,
};

const STERN_OF: Readonly<Record<ObjectEnd, SternForm>> = {
  square: "transom",
  round: "round",
  pointed: "pointed",
};

/** The stern's plan by its form (half-beam `hb`, the transom's half-width share `share`, a pointed end's taper). */
function sternPlan(
  form: SternForm,
  hb: number,
  share: number,
  taper: number,
): Pick<BodyPlan, "sternHalf" | "sternTaper" | "sternFacets"> {
  if (form === "pointed") return { sternHalf: 0, sternTaper: taper, sternFacets: 2 };
  if (form === "round") return { sternHalf: 0, sternTaper: hb, sternFacets: 5 };
  const sh = share * hb;
  // one 15° knuckle (asked a little long, so the taper keeps to one facet and no short facet is overhung)
  return { sternHalf: sh, sternTaper: Math.max(0.05, (1.2 * (hb - sh)) / TAN15), sternFacets: 1 };
}

/**
 * Whether the kit's grid hull builds this body: decked, no raised front, a length on the kit's grid (a bow block, whole
 * side sections, a stern block) and a beam it builds (`kitBeams`), or none stated.
 */
export function kitBuilds(hull: KitHull, b: BodySpec, generator: number): boolean {
  // generator 7 (`hullProportions`): unstated, the body's own beam must be near the kit's narrowest (a short body is
  // never widened into a tub)
  const own = BEAM_SHARE[b.form] * b.length;
  const proportioned = !generatorProfile(generator).hullProportions || own >= 2 * hull.half - 1;
  return (
    b.form !== "open" &&
    b.form !== "raft" &&
    b.freeboard === undefined &&
    b.sheer === undefined &&
    (b.beam === undefined
      ? proportioned
      : kitBeams(hull, b.back).some((w) => Math.abs(w - (b.beam ?? 0)) < 1e-9)) &&
    Math.abs(kitGridLength(hull, b.length) - b.length) < 1e-9
  );
}

/** The frame of a body (see the file header); the kit's grid hull when the palettes have it and it builds the body. */
export function bodyFrame(b: BodySpec, kit?: ObjectKit): BodyFrame {
  const plain = plainFrame(b);
  const hull = kit && b.form !== "open" && b.form !== "raft" ? kitHullOf(kit) : null;
  const d = fitEnds(hull && kit && kitBuilds(hull, b, kit.generator) ? onKitGrid(plain, b, hull) : plain);
  // generator 7 (`hullEndsTuck`): the ends draw in toward the keel (a preset outside a plan builds as the oldest)
  return kit && generatorProfile(kit.generator).hullEndsTuck ? { ...d, tuck: tuckOf(d) } : d;
}

/** The shortest main deck (tiles) left between raised decks: room to board, a hatch and a way past it. */
export const WAIST_MIN = 4;
/** The shortest raised deck (tiles) over an end: room for its cabin under it and a ladder up. */
export const RAISED_MIN = 3;
/** How wide (tiles) a hull must be a tile in from a raised deck's break: its cabin's walls and two cells between. */
export const RAISED_WIDTH = 4;
/** The least plan area (tiles²) of a raised deck over an end: its cabin's walls round room for two ladders. */
export const RAISED_AREA = 16;

/** The area of a simple polygon (shoelace). */
function polygonArea(pts: readonly XZ[]): number {
  let s = 0;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length] as XZ;
    s += p[0] * q[1] - q[0] * p[1];
  });
  return Math.abs(s) / 2;
}
/** How much of the main deck (tiles) must lie over the hold: a hatch's ladder and a cell beside it. */
const HATCH_ROOM = 2;

/**
 * The raised ends a body has room for (any body, any length): each raised deck at least `RAISED_MIN` long, and a
 * main deck of at least `WAIST_MIN` between them; what does not fit is left out, the front first, and said
 * (`dropped`, the shell's note). A flat body's open waist goes with its raised back.
 */
function fitEnds(d: BodyFrame): BodyFrame {
  // (a body with no rooms aboard has no cabins to fit: its raised ends are bare decks)
  if (!d.interior) return d;
  const half = d.plan.length / 2;
  // a raised deck over a tapering end must also be wide enough a tile in from its break for the cabin under it and
  // its ladder
  const outline = closedOutline(sideAt(d, d.deck));
  const wide = (x: number): boolean => 2 * halfWidthAt(outline, x) >= RAISED_WIDTH;
  // ...and hold, with the deck below it, a cabin of two ladders' room (one up through the raised deck, one from below)
  const big = (a: number, b: number): boolean => polygonArea(clipPolygonX(outline, a, b)) >= RAISED_AREA;
  let fore =
    d.fore && half - d.fore.x >= RAISED_MIN && wide(d.fore.x + 1) && big(d.fore.x, half) ? d.fore : null;
  let aft = d.aft && d.aft.x + half >= RAISED_MIN && wide(d.aft.x - 1) && big(-half, d.aft.x) ? d.aft : null;
  // (with rooms aboard the main deck must also lie over the hold by a hatch's room: the kit's hold is between its
  // bow and stern blocks)
  const hold = d.hull ? [-half + d.hull.end, half - d.hull.end] : [-half, half];
  const room = (): boolean =>
    (fore?.x ?? half) - (aft?.x ?? -half) >= WAIST_MIN &&
    (!d.interior ||
      Math.min(fore?.x ?? half, hold[1] ?? half) - Math.max(aft?.x ?? -half, hold[0] ?? -half) >= HATCH_ROOM);
  if (!room()) fore = null;
  if (!room()) aft = null;
  const dropped = [
    ...(d.fore && !fore ? ["front" as const] : []),
    ...(d.aft && !aft ? ["back" as const] : []),
  ];
  if (dropped.length === 0) return d;
  return { ...d, fore, aft, openHold: aft ? d.openHold : null, dropped };
}

/**
 * A decked body on the kit's grid: its length a bow block, whole side sections (2 long) and a stern block (the kit's
 * transom for a square back, its bow turned aft for a round or pointed one); its beam the two halves, set apart by a
 * flat strip along the keel when the beam is the wider kit beam (`kitBeams`: as stated, else the kit beam nearest the
 * form's own); straight sides, no rake or tumblehome (the tiles are the hull); the deck on the hull's top, or over the
 * hull's wall storeys. A raised deck at the back only: the kit's bow is a curved bulwark at the main deck, and a raised
 * deck's side is the kit's walls, a storey tall (2 of wall and the raised deck's floor). With rooms aboard the deck on
 * the bottom's rim stays where the body's would (its waterline is the water plane) and the hull reaches below the
 * hold; without, the hull stands on the ground, its keel `draft` into it.
 */
function onKitGrid(d: BodyFrame, b: BodySpec, hull: KitHull): BodyFrame {
  const L = kitGridLength(hull, d.plan.length);
  const hb = (b.beam ?? nearestBeam(kitBeams(hull, b.back), 2 * d.plan.halfBeam)) / 2;
  const deck = d.interior ? d.deck : hull.height + DECK_FLOOR - (b.draft ?? 0.3);
  const rim = d.interior ? d.rim : deck;
  const bowStern = b.back !== "square";
  // a square front is the kit's transom turned forward
  const sternBow = b.front === "square";
  // the raised deck's break stands at least 2 over the hold (between the side tiles, forward of the stern block), so
  // the cabin under it has the hold below to be reached from
  const aft = d.aft
    ? {
        x: Math.max(Math.round((d.form === "flat" ? -0.25 : -0.3) * L), -L / 2 + hull.end + 2),
        y: deck + STOREY,
      }
    : null;
  // a raised deck forward (a forecastle) likewise: its break at least 2 aft of the bow block, the kit's walls its sides
  const fore = d.fore ? { x: Math.min(Math.round(0.3 * L), L / 2 - hull.end - 2), y: deck + STOREY } : null;
  const openHold: readonly [number, number] | null = d.openHold && aft ? [aft.x, Math.round(0.06 * L)] : null;
  return {
    ...d,
    plan: {
      length: L,
      halfBeam: hb,
      ...(sternBow
        ? { bowHalf: hb, bowTaper: 0.05, bowFacets: 1 }
        : { bowHalf: 0, bowTaper: hull.end, bowFacets: 2 }),
      // (measured: the kit's stern quarters are square in plan, the rounding below the rim: the decks reach the corners;
      // a bow turned aft tapers as the bow does)
      ...(bowStern
        ? { sternHalf: 0, sternTaper: hull.end, sternFacets: 2 }
        : { sternHalf: hb, sternTaper: 0.05, sternFacets: 1 }),
    },
    stern: bowStern ? STERN_OF[b.back] : "transom",
    front: sternBow ? "transom" : STERN_OF[b.front ?? "pointed"],
    draft: hull.height + DECK_FLOOR - rim,
    deck,
    rim,
    above: 0,
    railed: false,
    sheerRise: 0,
    rake: 0,
    tumble: 0,
    fore,
    aft,
    openHold,
    hull,
  };
}

function plainFrame(b: BodySpec, roomsAboard = b.interior === true): BodyFrame {
  const L = Math.max(3, b.length);
  const form = b.form;
  const seed = String(b.seed);
  const condition = b.condition ?? "new";
  const draft = b.draft ?? 0.3;
  const interior = b.interior === true && form !== "open" && form !== "raft";
  const stern = STERN_OF[b.back];
  const front = STERN_OF[b.front ?? "pointed"];
  // the front's plan by its form: the form's own point, a half round, or a square end (the stern's rule, forward)
  const bowPlan = (hb: number, share: number, taper: number, facets: number): Partial<BodyPlan> => {
    if (front === "pointed") return { bowTaper: taper, bowFacets: facets };
    const s = sternPlan(front, hb, share, taper);
    return { bowHalf: s.sternHalf, bowTaper: s.sternTaper, bowFacets: s.sternFacets ?? 1 };
  };
  // (a body with rooms aboard is never narrower than its decks and hold need: plan/composedObjects.ts)
  const decked = (w: number): number => (roomsAboard ? Math.max(DECKED_BEAM_MIN, w) : w);
  const common = {
    setting: "water" as const,
    form,
    draft,
    condition,
    wealth: b.wealth ?? 1,
    seed,
    rake: form === "open" ? 0.2 : 0.12,
    interior: false,
    openHold: null,
    clear: b.clear ?? [],
    gangway: b.gangway ?? null,
    hull: null,
    tumble: TUMBLEHOME,
    tuck: NO_TUCK,
    stern,
    front,
    storeys: [],
    dropped: [],
  };
  if (interior) {
    // rooms aboard: the hull down to the bottom of the hold's floor, one storey under the deck on its rim; a wall storey
    // over the rim for each storey over the bottom one, the main deck on the highest; raised decks one storey over the
    // main deck (their cabins under them)
    const base = plainFrame({ ...b, interior: false }, true);
    const rim = base.deck;
    const uses = b.storeys && b.storeys.length > 0 ? b.storeys : (["hold"] as const);
    const deck = rim + (uses.length - 1) * STOREY;
    const raisedY = deck + STOREY + (b.raisedLift ?? 0);
    const up = (r: Raised | null): Raised | null => (r ? { x: r.x, y: raisedY } : null);
    // a flat body: a cabin aft under a raised deck, the hold open to the sky from it to a short foredeck
    const aft =
      form === "flat" ? (b.raised.back ? { x: Math.round(-0.25 * L), y: raisedY } : null) : up(base.aft);
    const openHold: readonly [number, number] | null =
      form === "flat" && aft ? [aft.x, Math.round(0.06 * L)] : null;
    return {
      ...base,
      interior: true,
      deck,
      rim,
      storeys: storeysOver(rim, uses),
      draft: STOREY + HOLD_SINK - rim,
      fore: up(base.fore),
      aft,
      openHold,
    };
  }
  if (form === "open") {
    const hb = (b.beam ?? 0.36 * L) / 2;
    return {
      ...common,
      plan: {
        length: L,
        halfBeam: hb,
        bowTaper: 0.36 * L,
        ...bowPlan(hb, 0.45, 0.36 * L, 3),
        ...sternPlan(stern, hb, 0.45, 0.3 * L),
      },
      // a light open boat: a shallow keel course into the water, a low gunwale (few courses)
      draft: b.draft ?? 0.15,
      deck: b.freeboard ?? 0.3,
      rim: b.freeboard ?? 0.3,
      above: 0.35,
      railed: false,
      sheerRise: b.sheer ?? 0.3,
      fore: null,
      aft: null,
    };
  }
  if (form === "raft") {
    // a platform on floats: square at both ends, its deck a little over the water on logs laid lengthwise under it, no
    // sides (nothing stands over the deck but what is put on it)
    const hb = (b.beam ?? BEAM_SHARE.raft * L) / 2;
    return {
      ...common,
      plan: {
        length: L,
        halfBeam: hb,
        bowHalf: hb,
        bowTaper: 0.05,
        bowFacets: 1,
        sternHalf: hb,
        sternTaper: 0.05,
      },
      stern: "transom",
      front: "transom",
      draft: b.draft ?? 0.3,
      deck: b.freeboard ?? 0.35,
      rim: b.freeboard ?? 0.35,
      above: 0,
      railed: false,
      sheerRise: 0,
      rake: 0,
      tumble: 0,
      fore: null,
      aft: null,
    };
  }
  if (form === "flat") {
    const hb = (b.beam ?? decked(0.34 * L)) / 2;
    return {
      ...common,
      plan: {
        length: L,
        halfBeam: hb,
        bowTaper: 0.14 * L,
        ...bowPlan(hb, 0.85, 0.14 * L, 4),
        ...sternPlan(stern, hb, 0.85, 0.2 * L),
      },
      deck: b.freeboard ?? 0.65,
      rim: b.freeboard ?? 0.65,
      above: 0.3,
      railed: false,
      sheerRise: b.sheer ?? 0.15,
      fore: null,
      aft: null,
    };
  }
  const hb = (b.beam ?? decked(0.27 * L)) / 2;
  const deck = b.freeboard ?? 1.25;
  return {
    ...common,
    plan: {
      length: L,
      halfBeam: hb,
      bowTaper: 0.3 * L,
      ...bowPlan(hb, 0.62, 0.3 * L, 2),
      ...sternPlan(stern, hb, 0.62, 0.3 * L),
    },
    deck,
    rim: deck,
    above: 0.15,
    railed: true,
    sheerRise: b.sheer ?? 0.2,
    fore: b.raised.front ? { x: Math.round(0.3 * L), y: deck + 1 } : null,
    aft: b.raised.back ? { x: Math.round(-0.3 * L), y: deck + 1 } : null,
  };
}

/** The deck top at x (raised decks over their breaks). */
export function deckAt(d: BodyFrame, x: number): number {
  if (d.fore && x >= d.fore.x) return d.fore.y;
  if (d.aft && x <= d.aft.x) return d.aft.y;
  return d.deck;
}

/** The top of the solid side at x: the deck there, the coaming or gunwale above it, the sheer's rise to the ends. */
export function shellTop(d: BodyFrame, x: number): number {
  const end = Math.min(1, Math.abs(x) / (d.plan.length / 2));
  return deckAt(d, x) + d.above + d.sheerRise * end ** 3;
}

/** The left side of the hull at height y: the stem leans forward with height (the stern stays put). */
export function sideAt(d: BodyFrame, y: number): XZ[] {
  const lean = d.rake * (y - d.deck);
  // above the deck the sides draw in (tumblehome), so raised ends rise up and in instead of standing as boxes
  const tumble = 1 - d.tumble * Math.max(0, y - d.deck);
  // under the deck on the rim both ends draw in toward the keel (the tuck: each end stands in by `along`, a square
  // end narrower by `across`), so the storeys over them overhang; the kit's hull slides its square end block instead
  const share = d.hull ? 0 : tuckShare(d, y);
  const along = d.tuck.along * share;
  const narrow = 1 - d.tuck.across * share;
  const plan: BodyPlan = {
    ...d.plan,
    halfBeam: d.plan.halfBeam * tumble,
    sternHalf: d.plan.sternHalf * tumble * narrow,
    ...(d.plan.bowHalf !== undefined ? { bowHalf: d.plan.bowHalf * tumble * narrow } : {}),
    length: d.plan.length + lean - 2 * along,
    bowTaper: Math.max(0.3 * d.plan.bowTaper, d.plan.bowTaper + lean),
  };
  return bodySide(plan).map(([x, z]) => [x + lean / 2, z]);
}

export const stemAt = (d: BodyFrame, y: number): number =>
  d.plan.length / 2 + d.rake * (y - d.deck) - (d.hull ? 0 : d.tuck.along * tuckShare(d, y));

/** Where the stern line stands at height y (the back end of `sideAt`: in by the tuck under the deck on the rim). */
export const sternAt = (d: BodyFrame, y: number): number =>
  -d.plan.length / 2 + (d.hull ? 0 : d.tuck.along * tuckShare(d, y));

/** The wall piece for a body's lower band: the timber when the wall should be thick (about 6 % of the beam). */
function bandPiece(d: BodyFrame, kit: ObjectKit): ArrangePiece | null {
  const plank = kit.piece("plank");
  const timber = kit.piece("timber");
  const want = 0.06 * 2 * d.plan.halfBeam;
  if (!timber || !plank) return plank ?? timber;
  return Math.abs(timber.measures.width - want) < Math.abs(plank.measures.width - want) ? timber : plank;
}

export interface Course {
  readonly y: number;
  readonly piece: ArrangePiece;
}

/**
 * The side's courses, bottom up: the lower band's piece up to 0.35 under the deck line, planks above. Courses overlap
 * by a little more than `unflicker` may lift a plank.
 */
export function coursesOf(d: BodyFrame, kit: ObjectKit): Course[] {
  const plank = kit.piece("plank");
  if (!plank) return [];
  const band = bandPiece(d, kit) ?? plank;
  const highest = maxOf(
    Array.from({ length: 81 }, (_, i) => shellTop(d, -d.plan.length / 2 + (i * d.plan.length) / 80)),
  );
  const out: Course[] = [];
  for (let y = -d.draft; ;) {
    const bh = band.variant.geom.size.y;
    const piece = band !== plank && y + bh <= d.deck - 0.35 ? band : plank;
    const h = piece.variant.geom.size.y;
    if (y + h > highest + 0.02) break;
    out.push({ y, piece });
    y += h - 0.037;
  }
  return out;
}

/** Modules along one polyline, facet by facet, ending at the joints (overlap varied so butt joints never line up). */
export function courseRun(
  module: Arrangement,
  pts: readonly XZ[],
  y: number,
  seed: string,
  k: number,
): Arrangement {
  if (pts.length < 2) return [];
  const overlap = 0.03 + 0.14 * hashUnitMixed(seed, "course", k);
  const pieces = run(module, { path: polyline(pts), overlap, extendJoints: false });
  return transform(trimEnds(pieces, pts, extent(module, "x")), { dy: y });
}

/**
 * Modules pulled back inside the ends of a path: a module centred on an end stretch shorter than itself would stand
 * past the end (the stem, the stern line); it is moved along its stretch until its end is flush with the path's.
 */
function trimEnds(a: Arrangement, pts: readonly XZ[], len: number): Arrangement {
  const ends = [
    { at: pts[0], to: pts[1] },
    { at: pts[pts.length - 1], to: pts[pts.length - 2] },
  ];
  return a.map((q) => {
    let { x, z } = q;
    for (const { at: e, to } of ends) {
      if (!e || !to) continue;
      const l = Math.hypot(to[0] - e[0], to[1] - e[1]);
      if (l < 1e-9) continue;
      const ux = (to[0] - e[0]) / l;
      const uz = (to[1] - e[1]) / l;
      // how far along the end stretch (inward) the module's centre is, and how close to its line
      const t = (x - e[0]) * ux + (z - e[1]) * uz;
      const off = Math.abs((x - e[0]) * uz - (z - e[1]) * ux);
      if (off < 0.05 && t > -1e-6 && t < len / 2 - 1e-6) {
        x += (len / 2 - t) * ux;
        z += (len / 2 - t) * uz;
      }
    }
    return x === q.x && z === q.z ? q : { ...q, x, z };
  });
}

/** Straight tiles of `len` (and 1) laid end to end along x from `a` to `b` at (y, z), turned `yaw`. */
export function tileRun(
  pieces: readonly ArrangePiece[],
  a: number,
  b: number,
  y: number,
  z: number,
  yaw: number,
): Placed[] {
  const sorted = [...pieces].sort((p, q) => q.measures.length - p.measures.length);
  const out: Placed[] = [];
  for (let x = a; x < b - 0.01;) {
    const p = sorted.find((q) => x + q.measures.length <= b + 0.01);
    if (!p) break;
    out.push(at(p, x + p.measures.length / 2, y, z, yaw));
    x += p.measures.length;
  }
  return out;
}

/**
 * The gangway port, the one definition of the way a body's side is left open for (the frame, before the recipe's
 * turn), or null: the port's cell along the length; on its side, from half the rim's half width at its station out past
 * the hull; from the bottom of the floor of the deck on the bottom's rim (the gangway's floor runs through there) up to
 * the next storey's floor when the hull has wall storeys (the entry port is in the rim storey's side, the decks over it
 * closed), else open above.
 */
function gangwayPort(d: BodyFrame): { readonly box: LocalBox; readonly side: 1 | -1 } | null {
  const g = d.gangway;
  if (!g) return null;
  const inner = halfWidthAt(closedOutline(sideAt(d, d.rim)), g.x) / 2;
  const out = d.plan.halfBeam + 1;
  const [z0, z1] = g.side === 1 ? [inner, out] : [-out, -inner];
  const top = d.storeys.length > 1 ? d.rim + STOREY - DECK_FLOOR : Infinity;
  return {
    box: { min: { x: g.x - 0.5, y: d.rim - 0.5, z: z0 }, max: { x: g.x + 0.5, y: top, z: z1 } },
    side: g.side,
  };
}

/**
 * Whether a piece of the side stands in the gangway port (`gangwayPort`): over its cell along the length, centred past
 * its inner face, and reaching into its height.
 */
export function inGangway(d: BodyFrame, q: Placed): boolean {
  const port = gangwayPort(d);
  if (!port) return false;
  const { box: w, side } = port;
  const b = placedBox(q);
  // (the inner face, doubled: a piece's centre compared without halving its ends)
  const inner = 2 * (side === 1 ? w.min.z : -w.max.z);
  return (
    b.max.x > w.min.x &&
    b.min.x < w.max.x &&
    side * (b.min.z + b.max.z) > inner &&
    b.max.y > w.min.y - 0.01 &&
    b.min.y < w.max.y - 0.01
  );
}

/**
 * The ways a body keeps clear for walking through its side: its gangway port (`gangwayPort`, the box `inGangway`
 * reads). The joint closer lays nothing there and reads no joint across it (objects/recipe.ts Draft.ways); a maker
 * that cuts another opening declares it here once.
 */
export function bodyWays(d: BodyFrame): LocalBox[] {
  const port = gangwayPort(d);
  return port ? [port.box] : [];
}

/**
 * Where the raised deck aft begins. A raised deck reaches its end wall: its cells run up to the whole cell the wall's
 * solid face stands in (the gallery's face is 0.7 deep, so the deck runs to the stern's last cell, the wall's cap
 * rising over its edge); with a wall a cell or more deep, the deck stops at the wall.
 */
export const aftFrom = (d: BodyFrame): number =>
  d.hull && d.stern === "transom" ? -d.plan.length / 2 + Math.floor(d.hull.gallery) : -d.plan.length / 2 - 2;

/**
 * The raised deck aft: inside the planking, from the break to its end wall; on the kit's grid it spans the full beam
 * inside its rails (the hull below is square there) and reaches the end wall's cell (`aftFrom`), not inset from it.
 */
function raisedAft(d: BodyFrame, t: number): XZ[] {
  const aft = d.aft;
  if (!aft) return [];
  if (!d.hull || d.stern !== "transom") return deckOutline(d, aft.y, t, aftFrom(d), aft.x);
  const w = d.plan.halfBeam - t / 2;
  const a = aftFrom(d);
  return [
    [a, -w],
    [aft.x, -w],
    [aft.x, w],
    [a, w],
  ];
}

/** The inner outline at deck height (inside the planking), cut to an x range. */
export function deckOutline(d: BodyFrame, y: number, t: number, a: number, b: number): XZ[] {
  return clipPolygonX(insetConvex(closedOutline(sideAt(d, y)), t / 2 + 0.005), a, b);
}

/**
 * How far out from the centre line (frame z, tiles) the body's shell reaches over the stations `x0`..`x1` and the
 * heights `y0`..`y1`: its outline at each height (the stem's rake, the tumblehome) and the skin laid on it (a planked
 * side's courses straddle the outline and its rubbing strake lies outside them; the kit's hull tiles are the outline).
 * A part carried outboard (a ship's boat on davits, a thing hung outside the rail) stands clear of this.
 */
export function shellReach(
  d: BodyFrame,
  kit: ObjectKit,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
): number {
  const plank = kit.piece("plank")?.measures.width ?? 0.13;
  const skin = d.hull ? 0 : 2 * plank;
  let reach = 0;
  for (let i = 0; i <= 8; i++) {
    const outline = closedOutline(sideAt(d, y0 + ((y1 - y0) * i) / 8));
    for (let k = 0; k <= 8; k++) reach = Math.max(reach, halfWidthAt(outline, x0 + ((x1 - x0) * k) / 8));
  }
  return reach + skin;
}

/** The deck's inset from the hull's outside: the kit's rail tiles, else the planking. */
export const deckInset = (d: BodyFrame, kit: ObjectKit): number =>
  d.hull ? 2 * KIT_RAIL : (kit.piece("plank")?.measures.width ?? 0.13);

/** The id of the deck and the space of storey `k` over the bottom one (the bottom one is the "hold"). */
export const storeyId = (k: number): string => `storey ${String(k)}`;

/** The walkable decks and the spaces under them. */
export function decksOf(d: BodyFrame, t: number): { surfaces: Surface[]; spaces: Space[] } {
  const half = d.plan.length / 2;
  const fx = d.fore?.x ?? half + 2;
  const ax = d.aft?.x ?? -half - 2;
  if (d.interior) return interiorDecks(d, t);
  const surfaces: Surface[] = [{ id: "deck", y: d.deck, polygon: deckOutline(d, d.deck, t, ax, fx) }];
  if (d.fore)
    surfaces.push({
      id: "forecastle",
      y: d.fore.y,
      polygon: deckOutline(d, d.fore.y, t, d.fore.x, half + 2),
    });
  if (d.aft) surfaces.push({ id: "quarterdeck", y: d.aft.y, polygon: raisedAft(d, t) });
  // a shell is capped across its whole width at every deck level: under the raised deck the main deck's level runs on
  // to the hull's end (the kit's hull; the banded hull's break is walled)
  if (d.aft && d.hull)
    surfaces.push({
      id: "under the raised deck",
      y: d.deck,
      polygon: deckOutline(d, d.deck, t, -half - 2, d.aft.x),
    });
  const spaces: Space[] =
    d.form === "deep"
      ? [{ id: "hold", floorY: d.deck - 2.5, ceilingY: d.deck - 0.5, polygon: deckOutline(d, 0, t, ax, fx) }]
      : [];
  return { surfaces: surfaces.filter((s) => s.polygon.length >= 3), spaces };
}

/**
 * The decks and spaces of a body with rooms (`interior`), each at the height its level stands at: the main deck
 * between the breaks (not over an open hold), the raised decks one storey up, the hold one storey down over the whole
 * hull, and a cabin under each raised deck. A space's outline is the hull's inside at its narrowest height (the hold's
 * floor, where the raked stem draws the ends in; a cabin's ceiling, where the tumblehome draws the sides in).
 */
function interiorDecks(d: BodyFrame, t: number): { surfaces: Surface[]; spaces: Space[] } {
  const half = d.plan.length / 2;
  const fx = d.fore?.x ?? half + 2;
  const ax = d.aft?.x ?? -half - 2;
  const from = d.openHold ? d.openHold[1] : ax;
  const surfaces: Surface[] = [{ id: "deck", y: d.deck, polygon: deckOutline(d, d.deck, t, from, fx) }];
  // the kit's hull: the hold between its side tiles, bow and stern blocks (a room never stands in a hull tile)
  const h = d.hull;
  // (the side tiles are a curved shell from the keel to the gunwale: at the hold's floor, half the hull's depth up,
  // ASSUMED a tile in from the gunwale)
  const inner = h ? d.plan.halfBeam - HULL_SHELL : 0;
  // (a square end's block slid in by the tuck: the hold stops at its inner end)
  const [ha, hf] = [
    -half + (h?.end ?? 0) + kitEndShift(d, true),
    half - (h?.end ?? 0) - kitEndShift(d, false),
  ];
  const holdPolygon: XZ[] = h
    ? [
        [ha, -inner],
        [hf, -inner],
        [hf, inner],
        [ha, inner],
      ]
    : deckOutline(d, d.rim - STOREY, t + 2 * ROOM_WALL, -half - 2, half + 2);
  const spaces: Space[] = [
    { id: "hold", floorY: d.rim - STOREY, ceilingY: d.rim - 0.5, polygon: holdPolygon },
  ];
  // each wall storey over the bottom one: a deck to walk (its floor's margins are the shell's) under the next
  d.storeys.slice(1).forEach((s, i) => {
    const id = storeyId(i + 1);
    surfaces.push({ id, y: s.floorY, polygon: deckOutline(d, s.floorY, t, -half - 2, half + 2) });
    spaces.push({
      id,
      floorY: s.floorY,
      ceilingY: s.floorY + STOREY - 0.5,
      polygon: deckOutline(d, s.floorY, t + 2 * ROOM_WALL, -half - 2, half + 2),
    });
  });
  if (d.fore) {
    surfaces.push({
      id: "forecastle",
      y: d.fore.y,
      polygon: deckOutline(d, d.fore.y, t, d.fore.x, half + 2),
    });
    spaces.push({
      id: "forecastle cabin",
      floorY: d.deck,
      ceilingY: d.fore.y - 0.5,
      polygon: deckOutline(d, d.fore.y - 0.5, t + 2 * ROOM_WALL, d.fore.x, half + 2),
    });
  }
  if (d.aft) {
    surfaces.push({ id: "quarterdeck", y: d.aft.y, polygon: raisedAft(d, t) });
    spaces.push({
      id: "stern cabin",
      floorY: d.deck,
      ceilingY: d.aft.y - 0.5,
      // (forward of the kit's stern gallery by a wall's half cell: the gallery is the cabin's stern)
      polygon: deckOutline(
        d,
        d.aft.y - 0.5,
        t + 2 * ROOM_WALL,
        d.hull ? aftFrom(d) + ROOM_WALL : -half - 2,
        d.aft.x,
      ),
    });
  }
  return {
    surfaces: surfaces.filter((s) => s.polygon.length >= 3),
    spaces: spaces.filter((s) => s.polygon.length >= 3),
  };
}
