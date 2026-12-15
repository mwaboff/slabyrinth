/**
 * Object recipes (generator 5; techniques M1, M2, M12): a vessel, a stall or a machine is built as one object in its own
 * frame, then turned and placed whole (objects/place.ts).
 *
 * - Frame: origin at the footprint centre, the object's front along local +z, y = 0 its datum (a vessel's waterline, a
 *   stall's ground). Units are tiles. Every piece is placed by the arrangement engine (arrange/).
 * - Slots: every recipe fills the four core slots (mass, supports, face, top), always built; any other slot is optional.
 *   A slot is filled by parts; a part is one arrangement-engine composition over stand-ins (objects/lexicon.ts), which
 *   find their pieces through roles and trait pools and fall back (borrow, simplify, skip) on their own.
 * - Parts carry what the budget needs: the rung (25 / 50 / 100 / 200) that adds them, whether they are silhouette,
 *   interior mass or detail, and how they are held (resting on what is under them, or fastened to a neighbour: spars,
 *   rigging, rails, hung cloth).
 * - Budget (`buildObject`): the recipe builds at its finest level of detail; optional parts are cut, interior mass
 *   first, then detail, the highest rung first; core and silhouette parts are never cut. When even those exceed the
 *   budget, the recipe builds again at a coarser level of detail (a hull of fewer courses). The result reports whether it
 *   is still over. Last, flat pieces whose tops would flicker against an overlapping one are lifted (`unflicker`).
 * - Surfaces: the walkable tops the object declares (a deck, a raised deck, a counter) as polygons at a height, and the
 *   spaces under them (a hold), so a later integration can stand rooms, props and minis on them.
 * Deterministic: everything follows from the parameters, the seed and the palettes.
 */
import {
  placedBox,
  snapYaw,
  type ArrangePiece,
  type Arrangement,
  type LocalBox,
  type Placed,
  type XZ,
} from "../arrange/piece";
import {
  JOINT,
  closeJoints,
  noJointReport,
  type JointReport,
  type KeptClear,
  type PieceByAsset,
} from "../arrange/joints";
import { seatRests } from "../arrange/jointsSeat";
import { floorLayers, type HiddenAt } from "../arrange/jointsShape";
import { inPolygon } from "../arrange/scatter";
import type { GroupRole } from "../arrange/piece";
import { transform } from "../arrange/transform";
import type { Material, ThemeId } from "../contracts/plan";
import { generatorProfile } from "../plan/generator";
import { maxOf, minOf } from "../util/lists";
import { TILE_GRID_ASSUMED } from "../util/tileGrid";
import { overlapArea, rotateXZ, turnedFootprint } from "../util/turn";
import type { ObjectKit } from "./kit";

export const CORE_SLOTS = ["mass", "supports", "face", "top"] as const;
export type CoreSlot = (typeof CORE_SLOTS)[number];

/** The budget ladder (M12): the piece budget at which a part is added. */
export const RUNGS = [25, 50, 100, 200] as const;
export type Rung = (typeof RUNGS)[number];

/** What a part is to the object: its outline, mass inside it, or detail on it. */
export type PartKind = "silhouette" | "interior" | "detail";

/**
 * How a part's pieces are held: each resting on what is under it, fastened to a neighbouring piece (a spar, a rail), or
 * strung as a line held at its ends (ratlines and stays: pieces cannot tilt, so a sloping line is a stepped row of
 * level pieces, its anchors at the ends).
 */
export type Hold = "rest" | "fastened" | "line";

export interface Part {
  readonly name: string;
  readonly slot: string;
  readonly rung: Rung;
  readonly kind: PartKind;
  readonly hold: Hold;
  readonly pieces: Arrangement;
  /**
   * The body's shell (a composed object's `shell` and `band` parts): only these define where the object stands in the
   * map (its ground, the water cut under it, whether it is afloat), never a rope, a boat slung outboard or a fitting.
   */
  readonly body?: true;
  /**
   * The part's pieces are one fused group (arrange/fused.ts): laid into one another on purpose, every piece still
   * showing and no two overlapping faces on one plane. Checks read overlap inside a fused part as its shape, never as
   * a collision; between parts it stays one.
   */
  readonly fused?: true;
  /**
   * Generator 8 (`jointsClosed`): what the part's pieces must do, as its maker declares it (arrange/piece.ts GroupRole:
   * a shell's courses a surface, a spar a member, a fitting a part); absent, read from how they are held (`roleOf`).
   */
  readonly role?: GroupRole;
  /** Its surface or member is meant to have gaps (a worn rail, a broken run): the seam check skips it. */
  readonly open?: true;
  /**
   * Generator 8 (`jointsClosed`): its height above what carries it is its own, tied to no deck, floor or storey pitch,
   * so the joint closer may set it down onto the part under it by less than one module (arrange/joints.ts
   * PartFreedom). Absent: fixed (every height tied to a deck or a storey is).
   */
  readonly footFree?: true;
}

/** A part's role: its maker's, else by how its pieces are held (a line is a member, a fastened piece a part). */
export function roleOf(p: Pick<Part, "role" | "hold">): GroupRole {
  if (p.role) return p.role;
  return p.hold === "line" ? "member" : p.hold === "fastened" ? "part" : "rests";
}

/** A walkable top: a polygon in the object's frame (x, z) at the height `y` a mini stands on. */
export interface Surface {
  readonly id: string;
  readonly y: number;
  readonly polygon: readonly XZ[];
}

/** An enclosed space under a surface (a hold): its floor and ceiling heights and its outline. */
export interface Space {
  readonly id: string;
  readonly floorY: number;
  readonly ceilingY: number;
  readonly polygon: readonly XZ[];
}

/** The parameters every object takes; a recipe adds its own. */
export interface ObjectParams {
  /** The object's main size (tiles): a vessel's length, a stall's width. */
  readonly size: number;
  /** Names every draw. */
  readonly seed: string | number;
  /** Piece budget (default: the recipe's own). */
  readonly budget?: number;
  readonly condition?: Condition;
  /**
   * What the level paves the object's declared floors with after it is built (its walkable tops, its spaces' floors),
   * as the stage that sets it on the map will ask it: the joint closer reads such a floor's layer from that piece's
   * measured thickness (arrange/jointsShape.ts floorLayers). Absent: the level paves nothing the object knows of.
   */
  readonly paving?: { readonly surface?: Paving; readonly space?: Paving };
}

/** A floor material and the theme its piece is asked in (default: the kit's). */
export interface Paving {
  readonly material: Material;
  readonly theme?: ThemeId;
}

export type Condition = "new" | "worn" | "derelict";

/** What one build of a recipe at one level of detail produces. */
export interface Draft {
  readonly parts: readonly Part[];
  /** The outline the object stands in (frame), and how far round it is kept clear. */
  readonly footprint: readonly XZ[];
  /** Where its hull meets the water (frame), when that differs from the footprint (a tucked end under an overhang). */
  readonly waterline?: readonly XZ[];
  readonly clearance: number;
  readonly surfaces: readonly Surface[];
  readonly spaces: readonly Space[];
  /**
   * Where the object keeps a way through it clear for walking (frame boxes: a body's gangway port, objects/body.ts
   * `bodyWays`): its makers leave it open, and the joint closer (generator 8) lays nothing there and reads no joint
   * across it. Absent: none.
   */
  readonly ways?: readonly LocalBox[];
  /** A composed object's parts its makers built nothing for, and why (objects/composed.ts). */
  readonly unbuilt?: readonly UnbuiltPart[];
  /** What a composed object's parts by free words became (part id -> the piece, its size and facing, in words). */
  readonly made?: ReadonlyMap<string, string>;
  /**
   * Where each line part's two ends were fixed (part id -> its ends, two a side, in the draft's frame), built or not:
   * the anchors the line maker resolved (objects/makers/line.ts), for the tests that hold a line to them.
   */
  readonly anchors?: ReadonlyMap<
    string,
    ReadonlyArray<{ readonly x: number; readonly y: number; readonly z: number }>
  >;
}

/** A part a maker built nothing for: its id and why, in the plan's words. */
export interface UnbuiltPart {
  readonly part: string;
  readonly why: string;
  /** What was built when it is less than the part asked ("2 a side of the 12 asked"); absent when nothing was. */
  readonly built?: string;
  /** What to do about it, when not the general hint. */
  readonly hint?: string;
}

export interface SlotDef {
  readonly doc: string;
}

export interface ObjectRecipe<P extends ObjectParams> {
  readonly id: string;
  readonly doc: string;
  /** The recipe's slots: the four core slots and its optional ones. */
  readonly slots: Readonly<Record<CoreSlot, SlotDef>> & Readonly<Record<string, SlotDef>>;
  /** The default piece budget. */
  readonly budget: number;
  /** Levels of detail the recipe can build at (0 coarsest .. lods - 1 finest). */
  readonly lods: number;
  build(params: P, kit: ObjectKit, lod: number): Draft;
}

/** A built object: the kept parts, what was cut, its outline, surfaces and spaces, and its budget outcome. */
export interface BuiltObject {
  readonly recipe: string;
  readonly lod: number;
  readonly parts: readonly Part[];
  /** Names of the parts the budget cut, in cut order. */
  readonly cut: readonly string[];
  readonly footprint: readonly XZ[];
  /** Where its hull meets the water (Draft.waterline). */
  readonly waterline?: readonly XZ[];
  readonly clearance: number;
  readonly surfaces: readonly Surface[];
  readonly spaces: readonly Space[];
  readonly budget: number;
  readonly count: number;
  /** Still over the budget with only core and silhouette parts left at the coarsest detail. */
  readonly over: boolean;
  /** Draft.unbuilt of the level of detail built (none for a recipe that does not record it). */
  readonly unbuilt: readonly UnbuiltPart[];
  /** Draft.made of the level of detail built (empty for a recipe that does not record it). */
  readonly made: ReadonlyMap<string, string>;
  /** Draft.anchors of the level of detail built: where each line's ends were fixed. */
  readonly anchors?: Draft["anchors"];
  /** What the joint closer did (generator 8, `jointsClosed`; all zero before). */
  readonly joints: JointReport;
}

const isCore = (slot: string): boolean => (CORE_SLOTS as readonly string[]).includes(slot);
/** A part the budget may never cut. */
export const isKept = (p: Part): boolean => isCore(p.slot) || p.kind === "silhouette";

const KIND_CUT: Readonly<Record<PartKind, number>> = { interior: 0, detail: 1, silhouette: 2 };
/** The piece tier (arrange/budget.ts `thin`) of a part's pieces: kept parts 0, detail 2, interior mass 3. */
const KIND_TIER: Readonly<Record<PartKind, number>> = { silhouette: 0, detail: 2, interior: 3 };

const countOf = (parts: readonly Part[]): number => parts.reduce((n, p) => n + p.pieces.length, 0);

/** The parts kept within the budget and those cut (see the file header), in cut order. */
function cutToBudget(parts: readonly Part[], budget: number): { kept: Part[]; cut: Part[] } {
  const order = parts
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => !isKept(p))
    .sort((a, b) => KIND_CUT[a.p.kind] - KIND_CUT[b.p.kind] || b.p.rung - a.p.rung || b.i - a.i);
  const cut = new Set<Part>();
  let n = countOf(parts);
  for (const { p } of order) {
    if (n <= budget) break;
    cut.add(p);
    n -= p.pieces.length;
  }
  return { kept: parts.filter((p) => !cut.has(p)), cut: order.map((o) => o.p).filter((p) => cut.has(p)) };
}

/** The object built within its budget (see the file header). */
export function buildObject<P extends ObjectParams>(
  recipe: ObjectRecipe<P>,
  params: P,
  kit: ObjectKit,
): BuiltObject {
  const budget = Math.max(1, params.budget ?? recipe.budget);
  let chosen: { draft: Draft; lod: number; kept: Part[]; cut: Part[] } | null = null;
  for (let lod = recipe.lods - 1; lod >= 0; lod--) {
    const draft = recipe.build(params, kit, lod);
    for (const p of draft.parts)
      if (!(p.slot in recipe.slots))
        throw new Error(`${recipe.id}: part ${p.name} fills unknown slot ${p.slot}`);
    const { kept, cut } = cutToBudget(draft.parts, budget);
    chosen = { draft, lod, kept, cut };
    if (countOf(kept) <= budget) break;
  }
  if (!chosen) throw new Error(`${recipe.id}: no level of detail`);
  // generator 8 (`jointsClosed`): each part's pieces carry its group and go through the shared joint closer
  const joints = noJointReport();
  const closing = generatorProfile(kit.generator).jointsClosed;
  const kept = closing ? closeParts(chosen.kept, kit, joints, chosen.draft, params.paving) : chosen.kept;
  // (flat tops lifted out of flicker can lift what a fitting rests on or hangs from: seated again after, generator 8)
  const lifted = unflicker(kept, generatorProfile(kit.generator).tilesOnGrid);
  const parts = (closing ? reseat(lifted, joints, chosen.draft) : lifted).map((p) => ({
    ...p,
    pieces: tagTier(p.pieces, KIND_TIER[p.kind]),
  }));
  const count = countOf(parts);
  const moved = jointNotes(joints);
  return {
    recipe: recipe.id,
    lod: chosen.lod,
    parts,
    cut: chosen.cut.map((p) => p.name),
    footprint: chosen.draft.footprint,
    ...(chosen.draft.waterline ? { waterline: chosen.draft.waterline } : {}),
    clearance: chosen.draft.clearance,
    surfaces: chosen.draft.surfaces,
    spaces: chosen.draft.spaces,
    budget,
    count,
    over: count > budget,
    unbuilt: [...(chosen.draft.unbuilt ?? []), ...moved],
    made: chosen.draft.made ?? new Map(),
    ...(chosen.draft.anchors ? { anchors: chosen.draft.anchors } : {}),
    joints,
  };
}

/**
 * What the closer did that the object's notes say: a part it set down to meet what carries it (a span its maker states
 * free), as a part built moved; a joint closed by overlap or by a band of props (no kit piece closes it), in the
 * design's words (§1.6: "joint closed by overlap", "joint closed by a band of props") with the hint that the model may
 * choose another kit.
 */
export function jointNotes(joints: Pick<JointReport, "spans" | "overlapped" | "bands">): UnbuiltPart[] {
  return [
    ...joints.spans.map((s) => ({
      part: s.part,
      why: `set ${Math.abs(s.by).toFixed(2)} lower to meet the part under it (its height above its footing is its own)`,
      built: "moved",
    })),
    ...joints.overlapped.map((b) => ({
      part: b.upper,
      why: `joint with "${b.lower}" under it closed by overlap (${String(b.pieces)} of its pieces repeated behind it)`,
      built: "with an overlap",
      hint: JOINT_HINT,
    })),
    ...joints.bands.map((b) => ({
      part: b.upper,
      why: `joint with "${b.lower}" under it closed by a band of props (${String(b.pieces)}): no piece of its kit and no hidden overlap closes it`,
      built: "with a band of props",
      hint: JOINT_HINT,
    })),
  ];
}

/**
 * What carries things in a draft: its walkable tops and its spaces' floors at their heights, and the ground it stands
 * on (its footprint at its frame's y = 0).
 */
function floorsOf(
  draft: Pick<Draft, "surfaces" | "spaces" | "footprint">,
): Array<{ y: number; polygon: readonly XZ[] }> {
  return [
    ...draft.surfaces.map((s) => ({ y: s.y, polygon: s.polygon })),
    ...draft.spaces.map((s) => ({ y: s.floorY, polygon: s.polygon })),
    { y: 0, polygon: draft.footprint },
  ];
}

/** What stands on a declared floor is carried by it (arrange/jointsSeat.ts never moves it). */
const carriedBy =
  (floors: ReadonlyArray<{ y: number; polygon: readonly XZ[] }>) =>
  (x: number, z: number, y: number): boolean =>
    floors.some((s) => Math.abs(y - s.y) <= JOINT.touch + JOINT.reading && inPolygon(s.polygon, x, z));

/** The parts with their rests seated again (after the flat tops are lifted), counted in the report. */
function reseat(
  parts: readonly Part[],
  report: JointReport,
  draft: Pick<Draft, "surfaces" | "spaces" | "footprint">,
): Part[] {
  const pieces = parts.map((p) => [...p.pieces]);
  const seated = seatRests(pieces, carriedBy(floorsOf(draft)));
  report.rested += seated.moved;
  return parts.map((p, i) => ({ ...p, pieces: pieces[i] ?? p.pieces }));
}

/** What a joint closed by an overlap or a band tells the model (the design's §1.6: it may choose another kit). */
const JOINT_HINT =
  "choose another kit whose own joint piece closes it, if this does not read as the body's own";

/**
 * The parts with their pieces in their groups (the part's name and role, `open` where meant to have gaps), each through
 * the joint closer (arrange/joints.ts); what it adds joins the part. A joint piece's extra depth may stand only inside
 * the thing's own pieces' measured solid, which the closer reads itself, or inside a declared floor's layer: as thick
 * as the floor pieces the object lays there, else as the piece the level will pave it with (`paving`, asked of the
 * build's palette as realize asks it), else no layer. `replay`: a hidden zone stated instead of the floors' layers (a
 * probe replaying an earlier rule against this one; never a build). The ways it keeps clear (Draft.ways): the closer
 * lays nothing there and reads no joint across them.
 */
export function closeParts(
  parts: readonly Part[],
  kit: Pick<ObjectKit, "byAsset" | "pieces" | "floorThickness">,
  report: JointReport,
  draft: Pick<Draft, "surfaces" | "spaces" | "footprint" | "ways">,
  paving: ObjectParams["paving"],
  replay?: HiddenAt,
  overlapFlickers: boolean = TILE_GRID_ASSUMED.sameOverlapFlickers,
  sharedPlaneFlickers: boolean = TILE_GRID_ASSUMED.sharedPlaneFlickers,
): Part[] {
  const ways = draft.ways ?? [];
  // (a box takes a way when it stands into it by more than a touch every way)
  // (a hole is read whole: one that only partly overlaps a way is an opening too; backlog: clip it to the way)
  const clear: KeptClear = (b) =>
    ways.some(
      (w) =>
        Math.min(b.max[0], w.max.x) - Math.max(b.min[0], w.min.x) > JOINT.touch &&
        Math.min(b.max[1], w.max.y) - Math.max(b.min[1], w.min.y) > JOINT.touch &&
        Math.min(b.max[2], w.max.z) - Math.max(b.min[2], w.min.z) > JOINT.touch,
    );
  const thick = (p: Paving | undefined): number | undefined =>
    p === undefined ? undefined : kit.floorThickness(p.material, p.theme);
  const [surfacePaved, spacePaved] = [thick(paving?.surface), thick(paving?.space)];
  const layers = [
    ...draft.surfaces.map((s) => ({ y: s.y, polygon: s.polygon, paved: surfacePaved })),
    ...draft.spaces.map((s) => ({ y: s.floorY, polygon: s.polygon, paved: spacePaved })),
  ];
  const pieceFor: PieceByAsset = (asset) => kit.byAsset(asset);
  const floors = floorsOf(draft);
  const grouped = parts.map((p) =>
    p.pieces.map((q): Placed => ({
      ...q,
      group: { path: p.name, role: roleOf(p), ...(p.open ? { open: true } : {}) },
    })),
  );
  const closed = closeJoints(
    grouped,
    pieceFor,
    report,
    // (what stands on a declared walkable top, a space's floor or the ground the thing stands on is carried by it)
    carriedBy(floors),
    parts.map((p) => (p.footFree ? { footFree: true } : undefined)),
    // (a joint piece's depth is hidden inside a declared floor's layer, as thick as the floor pieces laid there, or
    // inside a piece's measured solid, which the closer reads itself)
    replay ?? floorLayers(layers, grouped),
    kit.pieces(),
    overlapFlickers,
    ways.length > 0 ? clear : undefined,
    sharedPlaneFlickers,
    // (the floors the level paves after the thing is built, at their heights)
    layers.filter((f) => f.paved !== undefined),
  );
  return parts.map((p, i) => ({ ...p, pieces: closed[i] ?? p.pieces }));
}

function tagTier(a: Arrangement, tier: number): Placed[] {
  return a.map((q) => (tier > 0 ? { ...q, tier } : q));
}

/**
 * A draft turned about its origin (degrees clockwise): every part, the footprint, surfaces and spaces. A recipe built
 * along +x turns −90 to face its front along +z.
 */
export function turnDraft(d: Draft, turn: number): Draft {
  const poly = (p: readonly XZ[]): XZ[] =>
    p.map(([x, z]) => {
      const r = rotateXZ(x, z, turn);
      return [r.x, r.z];
    });
  return {
    ...d,
    parts: d.parts.map((p) => ({ ...p, pieces: transform(p.pieces, { turn }) })),
    footprint: poly(d.footprint),
    ...(d.waterline ? { waterline: poly(d.waterline) } : {}),
    surfaces: d.surfaces.map((s) => ({ ...s, polygon: poly(s.polygon) })),
    spaces: d.spaces.map((s) => ({ ...s, polygon: poly(s.polygon) })),
    ...(d.ways
      ? {
          // (each box's four corners turned, and the box round them)
          ways: d.ways.map((w) => {
            const c = poly([
              [w.min.x, w.min.z],
              [w.max.x, w.min.z],
              [w.max.x, w.max.z],
              [w.min.x, w.max.z],
            ]);
            const xs = c.map((p) => p[0]);
            const zs = c.map((p) => p[1]);
            return {
              min: { x: minOf(xs), y: w.min.y, z: minOf(zs) },
              max: { x: maxOf(xs), y: w.max.y, z: maxOf(zs) },
            };
          }),
        }
      : {}),
    ...(d.anchors
      ? {
          anchors: new Map(
            [...d.anchors].map(([k, ps]) => [
              k,
              ps.map((p) => {
                const r = rotateXZ(p.x, p.z, turn);
                return { x: r.x, y: p.y, z: r.z };
              }),
            ]),
          ),
        }
      : {}),
  };
}

/** Every piece of a built object, part after part. */
export function piecesOf(obj: BuiltObject): Arrangement {
  return obj.parts.flatMap((p) => p.pieces);
}

/** Flat pieces (box height at most this) are the ones whose tops can flicker (review/qualitySlab.ts `flatHeight`). */
const FLAT = 0.5;
/** Two flat tops closer than this over each other flicker; 0.02 in the meter, more here so the slab's 0.01 rounding of
 * either piece cannot bring them within it. */
const TOP_GAP = 0.035;
/** Overlap (tiles², of the boxes in plan) from which two tops count as over each other (the meter's 0.05, less). */
const TOP_AREA = 0.04;
/**
 * The lifts tried, in order, for a flat piece whose top would flicker; a resting prop (which must stay on what is under
 * it) only up to 0.08, tiles and fastened pieces any.
 */
const LIFTS = [0, 0.04, 0.08, -0.04, -0.08, 0.12, 0.16, -0.12] as const;
const PROP_LIFT = 0.08;

/**
 * Every flat piece, in part order, lifted by the first of `LIFTS` that keeps its top clear of the tops of the flat
 * pieces before it that it truly lies over, by their turned footprints (coplanar tops flicker in TaleSpire): neighbours
 * end to end in a course of planks, a spar's two runs. A lift of at most 0.08 keeps a course on the one under it when
 * courses overlap by more than 0.03. Deterministic; a piece that no lift clears keeps its height.
 *
 * `onGrid` (generator 8, `tilesOnGrid`): a tile (a corner-origin piece) is never lifted. The game draws a tile on the
 * quarter-tile grid up (util/tileGrid.ts), so a lift under an eighth is undone in the game and a larger one draws it a
 * whole step off the floor it belongs to; stored off the grid, the realize net would close it a step up or down. Its
 * top stays its floor's (the pieces of one floor level with each other); the props over it still lift clear of it.
 */
export function unflicker(parts: readonly Part[], onGrid = false): Part[] {
  const kept: { box: ReturnType<typeof placedBox>; foot: XZ[] }[] = [];
  const cell = new Map<string, number[]>();
  const keys = (b: ReturnType<typeof placedBox>): string[] => {
    const out: string[] = [];
    for (let x = Math.floor(b.min.x); x <= Math.floor(b.max.x); x++)
      for (let z = Math.floor(b.min.z); z <= Math.floor(b.max.z); z++) out.push(`${x},${z}`);
    return out;
  };
  const clashes = (b: ReturnType<typeof placedBox>, foot: XZ[]): boolean => {
    const seen = new Set<number>();
    for (const k of keys(b))
      for (const i of cell.get(k) ?? []) {
        if (seen.has(i)) continue;
        seen.add(i);
        const o = kept[i];
        if (!o || Math.abs(o.box.max.y - b.max.y) >= TOP_GAP) continue;
        if (overlapArea(o.foot, foot) >= TOP_AREA) return true;
      }
    return false;
  };
  return parts.map((p) => ({
    ...p,
    pieces: p.pieces.map((q) => {
      // (a line's pieces overlap each other to read as one: lifting one would break the line into dashes)
      if (q.piece.variant.geom.size.y > FLAT || p.hold === "line") return q;
      const base = placedBox(q);
      const { size } = q.piece.variant.geom;
      const foot = turnedFootprint(q.x, q.z, size.x, size.z, q.yaw);
      const free = q.piece.measures.kind === "tile" || p.hold === "fastened";
      const fixed = onGrid && q.piece.variant.geom.originAt === "minCorner";
      const lift = fixed
        ? 0
        : LIFTS.find(
            (d) =>
              (free || Math.abs(d) <= PROP_LIFT) &&
              !clashes(
                { min: { ...base.min, y: base.min.y + d }, max: { ...base.max, y: base.max.y + d } },
                foot,
              ),
          );
      // (a piece stepped back over its own run's neighbour to close the run's remainder stays in the run's plane: one
      // band; the plane it shares is the checks' to count, not hidden by a lift)
      const moved = lift === undefined || lift === 0 || q.stepped === true ? q : { ...q, y: q.y + lift };
      const box = placedBox(moved);
      const i = kept.push({ box, foot }) - 1;
      for (const k of keys(box)) {
        const l = cell.get(k);
        if (l) l.push(i);
        else cell.set(k, [i]);
      }
      return moved;
    }),
  }));
}

/** One piece at a point of the frame (collider centre x, z; bottom y), turned `yaw`. */
export function at(piece: ArrangePiece, x: number, y: number, z: number, yaw = 0): Placed {
  return { piece, x, y, z, yaw: snapYaw(yaw) };
}

/**
 * A column of upright pieces from the ground (y 0, the floor the object stands on) up to `height` (a deck's underside):
 * whole pieces stacked from the ground, the tallest that still fits each step chosen from `candidates`, so a column
 * never reaches below the ground nor above its height; the last gap a candidate cannot fill (shorter than every
 * piece) is left. Empty when no candidate fits at all. Pieces are given as bottoms (y) for `at`.
 */
export function columnTo(
  candidates: readonly ArrangePiece[],
  height: number,
): { piece: ArrangePiece; y: number }[] {
  const byHeight = [...candidates].sort((a, b) => b.variant.geom.size.y - a.variant.geom.size.y);
  const out: { piece: ArrangePiece; y: number }[] = [];
  for (let y = 0; ;) {
    const p = byHeight.find((q) => y + q.variant.geom.size.y <= height + 0.02);
    if (!p) break;
    out.push({ piece: p, y });
    y += p.variant.geom.size.y;
    if (y >= height - 0.05) break;
  }
  return out;
}

/** A part (the helper recipes use): pieces of one composition, in a slot, with its rung, kind and hold. */
export function part(
  name: string,
  slot: string,
  pieces: Arrangement,
  o: { rung?: Rung; kind?: PartKind; hold?: Hold; role?: GroupRole; open?: boolean } = {},
): Part {
  return {
    name,
    slot,
    rung: o.rung ?? 25,
    kind: o.kind ?? "silhouette",
    hold: o.hold ?? "rest",
    pieces,
    ...(o.role ? { role: o.role } : {}),
    ...(o.open ? { open: true as const } : {}),
  };
}
