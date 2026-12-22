/**
 * Zod schemas mirroring contracts/plan.ts and contracts/ops.ts EXACTLY.
 *
 * - Objects are strict (unknown keys are errors: a misspelt "floorheight" must not be silently dropped).
 * - Optional fields use `exactOptional` so inferred types match the contract under exactOptionalPropertyTypes.
 * - Inferred types are assignable both ways to the contract types (compile-time check in ./schemaTypes.ts).
 * - Size limits come from PLAN_LIMITS and the contract comments. Where the contract gives no bound, a generous
 *   one is chosen so a plan can never grow unbounded (see UNSPECIFIED_LIMITS).
 *
 * Schemas check structure, types, ranges and 0.25 height steps. Cross-element rules (ids, references, keys,
 * shape degeneracy, link arithmetic…) are in validate.ts so they can carry their own issue codes and hints.
 */
import { z } from "zod";
import {
  ASSEMBLY_CLAIMS,
  type AssemblyPart,
  ATTACHMENT_TYPES,
  DRESS_PRESETS,
  ROOF_TYPES,
  FEATURE_TYPES,
  GENERATOR_VERSIONS,
  LINK_KINDS,
  MATERIALS,
  OBJECT_BAYS,
  OBJECT_CONDITIONS,
  OBJECT_ENDS,
  OBJECT_FITTINGS,
  OBJECT_FORMS,
  OBJECT_HEADINGS,
  OBJECT_MAKES,
  OBJECT_RAISED,
  OBJECT_SAILS,
  OBJECT_STOREY_USES,
  OBJECT_DECKS,
  OBJECT_RIGS,
  OBJECT_SIDES,
  OBJECT_ROW_PLACES,
  OBJECT_FACINGS,
  OBJECT_HOUSE_WALLS,
  OBJECT_HOUSE_ROOFS,
  OBJECT_WHERES,
  OPENING_KINDS,
  PLAN_LIMITS,
  PLACE_CONDITIONS,
  PLACE_LIGHTS,
  PLACE_WEALTHS,
  PLAN_SCHEMA,
  ROOM_PURPOSES,
  STALL_KINDS,
  WALL_STYLES,
} from "../contracts/plan";
import { MAX_LEVEL_SIDE } from "./sizeTiers";

/**
 * Bounds plan.ts leaves open; chosen by WP1 and accepted by the lead. Exported so tool descriptions can quote them.
 */
export const UNSPECIFIED_LIMITS = {
  /** |x|, |y| of any coordinate in the global grid. */
  coord: 4096,
  /** |elevation| in tiles (8 levels × 2.5 storeys fits easily). */
  elevation: 64,
  levelName: 80,
  levelNotes: 4000,
  elementLabel: 60,
  elementNotes: 2000,
  variant: 32,
  customHint: 80,
  themeId: 64,
  planId: 64,
  featureSide: 16,
  circleRadius: 80,
  minSpacing: 32,
  pathWidth: 16,
  smooth: 16,
  variants: 8,
  stampConnections: 32,
  /** Pieces of the GM's install a plan remembers (MapPlan.relatives; about 250 bytes each). */
  relatives: 512,
  /**
   * The sides of such a piece and |x|, |y|, |z| of its centre (tiles; the game's reach 8 and 4). The build fills runs
   * and heights with pieces of the size the plan states, so one far too large or next to nothing never ends.
   */
  relativeSide: { min: 0.01, max: 16 },
  relativeCentre: 16,
} as const;

// ───────────────────────────── primitives ─────────────────────────────

export const ID_PATTERN = /^[a-z][a-z0-9_]{0,31}$/;
export const IdSchema = z.string().regex(ID_PATTERN, { message: "id must match /^[a-z][a-z0-9_]{0,31}$/" });

const coord = z.int().min(-UNSPECIFIED_LIMITS.coord).max(UNSPECIFIED_LIMITS.coord);
export const Vec2Schema = z.tuple([coord, coord]).readonly();
export const SideSchema = z.enum(["N", "E", "S", "W"]);
export const RotationSchema = z.literal([0, 90, 180, 270]);
export const SeedSchema = z.int().min(0).max(0xffffffff);
export const ThemeIdSchema = z.string().min(1).max(UNSPECIFIED_LIMITS.themeId);
export const MapKindSchema = z.enum(["dungeon", "cave", "building", "tower", "town", "outdoor", "mixed"]);
export const MaterialSchema = z.enum(MATERIALS);
export const WallStyleSchema = z.enum(WALL_STYLES);
export const OpeningKindSchema = z.enum(OPENING_KINDS);
export const LinkKindSchema = z.enum(LINK_KINDS);
export const FeatureTypeSchema = z.enum(FEATURE_TYPES);
export const DressPresetSchema = z.enum(DRESS_PRESETS);
export const AreaKindSchema = z.enum(["room", "corridor", "cave", "building", "courtyard", "zone", "bridge"]);
export const WallModeSchema = z.enum(["auto", "perimeter", "none"]);
export const TerrainLayerSchema = z.enum(["under", "over"]);

/** Height in tiles, multiple of 0.25, in [min, max]. */
export const heightSchema = (min: number, max: number) => z.number().multipleOf(0.25).min(min).max(max);
/** Center coordinate: multiple of 0.5. */
const half = z.number().multipleOf(0.5).min(-UNSPECIFIED_LIMITS.coord).max(UNSPECIFIED_LIMITS.coord);
const unit = z.number().min(0).max(1);
const text = (max: number) => z.string().max(max);
// the largest tier’s side; the active tier’s own limit is a structural check (plan/validate.ts checkLevels)
const side = z.int().min(1).max(MAX_LEVEL_SIDE);

// ───────────────────────────── shapes ─────────────────────────────

export const RectShapeSchema = z.strictObject({
  type: z.literal("rect"),
  x: coord,
  y: coord,
  w: side,
  h: side,
});
export const PolygonShapeSchema = z.strictObject({
  type: z.literal("polygon"),
  points: z.array(Vec2Schema).min(3).max(PLAN_LIMITS.polygonPoints),
});
export const CircleShapeSchema = z.strictObject({
  type: z.literal("circle"),
  cx: half,
  cy: half,
  r: z.number().positive().max(UNSPECIFIED_LIMITS.circleRadius),
});
export const EllipseShapeSchema = z.strictObject({
  type: z.literal("ellipse"),
  cx: half,
  cy: half,
  rx: z.number().positive().max(UNSPECIFIED_LIMITS.circleRadius),
  ry: z.number().positive().max(UNSPECIFIED_LIMITS.circleRadius),
});
export const BlobShapeSchema = z.strictObject({
  type: z.literal("blob"),
  cx: half,
  cy: half,
  r: z.number().positive().max(UNSPECIFIED_LIMITS.circleRadius),
  roughness: unit.exactOptional(),
  seed: SeedSchema.exactOptional(),
});
export const CaveShapeSchema = z.strictObject({
  type: z.literal("cave"),
  x: coord,
  y: coord,
  w: side,
  h: side,
  fill: z.number().min(0.3).max(0.7).exactOptional(),
  steps: z.int().min(0).max(8).exactOptional(),
  seed: SeedSchema.exactOptional(),
});
export const CellsShapeSchema = z.strictObject({
  type: z.literal("cells"),
  x: coord,
  y: coord,
  rows: z
    .array(
      z
        .string()
        .min(1)
        .max(PLAN_LIMITS.maskSide)
        .regex(/^[#.]+$/, { message: "mask rows may only contain '#' and '.'" }),
    )
    .min(1)
    .max(PLAN_LIMITS.maskSide),
});
export const PathShapeSchema = z.strictObject({
  type: z.literal("path"),
  points: z.array(Vec2Schema).min(1).max(PLAN_LIMITS.polygonPoints),
  width: z.int().min(1).max(5).exactOptional(),
});
const routeEnd = z.union([IdSchema, Vec2Schema]);
export const RouteShapeSchema = z.strictObject({
  type: z.literal("route"),
  from: routeEnd,
  to: routeEnd,
  width: z.literal([1, 2, 3]).exactOptional(),
  bend: z.enum(["hv", "vh"]).exactOptional(),
  openings: OpeningKindSchema.exactOptional(),
});
export const ShapeSchema = z.discriminatedUnion("type", [
  RectShapeSchema,
  PolygonShapeSchema,
  CircleShapeSchema,
  EllipseShapeSchema,
  BlobShapeSchema,
  CaveShapeSchema,
  CellsShapeSchema,
  PathShapeSchema,
  RouteShapeSchema,
]);
export const SHAPE_TYPES = [
  "rect",
  "polygon",
  "circle",
  "ellipse",
  "blob",
  "cave",
  "cells",
  "path",
  "route",
] as const;

// ───────────────────────────── elements ─────────────────────────────

/**
 * A place's stated character (generator 5): the same three optional fields on a level, an area and a building. Released
 * generators accept and ignore them (no vocabulary refusal: the owner's sign-off, docs/decisions.md 2026-11-23).
 */
const placeCharacter = {
  light: z.enum(PLACE_LIGHTS).exactOptional(),
  condition: z.enum(PLACE_CONDITIONS).exactOptional(),
  wealth: z.enum(PLACE_WEALTHS).exactOptional(),
};

export const BRIDGE_SPANS = ["arch", "flat", "plank", "natural"] as const;
export const AreaSchema = z.strictObject({
  id: IdSchema,
  kind: AreaKindSchema,
  name: text(80).exactOptional(),
  key: z.string().min(1).max(8).exactOptional(),
  labelAt: Vec2Schema.exactOptional(),
  shape: ShapeSchema,
  floor: z.union([MaterialSchema, z.literal("none")]).exactOptional(),
  floorHeight: heightSchema(-4, 4).exactOptional(),
  walls: WallModeSchema.exactOptional(),
  wallStyle: WallStyleSchema.exactOptional(),
  wallHeight: heightSchema(0.25, PLAN_LIMITS.maxHeight).exactOptional(),
  theme: ThemeIdSchema.exactOptional(),
  notes: text(2000).exactOptional(),
  readAloud: text(1500).exactOptional(),
  encounter: text(1000).exactOptional(),
  tags: z.array(z.string().min(1).max(24)).max(8).exactOptional(),
  // generator 4 vocabulary (plan/generator.ts VOCABULARY.areaFields): validation refuses it below
  purpose: z.enum(ROOM_PURPOSES).exactOptional(),
  ...placeCharacter,
  railing: z.union([WallStyleSchema, z.literal("none")]).exactOptional(),
  broken: z.array(Vec2Schema).max(64).exactOptional(),
  crumble: z.number().min(0).max(0.6).exactOptional(),
  span: z.enum(BRIDGE_SPANS).exactOptional(),
  arch: z.number().multipleOf(0.25).min(0).max(2).exactOptional(),
});

const areaRef = z.string().min(1).max(32); // AreaId | "@outside" (checked in validate)
export const OpeningSchema = z.strictObject({
  id: IdSchema,
  kind: OpeningKindSchema,
  between: z.tuple([areaRef, areaRef]).exactOptional(),
  position: unit.exactOptional(),
  at: z.strictObject({ x: coord, y: coord, side: SideSchema }).exactOptional(),
  width: z.literal([1, 2, 3]).exactOptional(),
  label: text(UNSPECIFIED_LIMITS.elementLabel).exactOptional(),
  notes: text(UNSPECIFIED_LIMITS.elementNotes).exactOptional(),
  gmOnly: z.boolean().exactOptional(),
});

export const WallRunSchema = z.strictObject({
  id: IdSchema,
  op: z.enum(["add", "remove"]),
  points: z.array(Vec2Schema).min(2).max(PLAN_LIMITS.polygonPoints),
  style: WallStyleSchema.exactOptional(),
  height: heightSchema(0.25, PLAN_LIMITS.maxHeight).exactOptional(),
});

const featureSide = z.int().min(1).max(UNSPECIFIED_LIMITS.featureSide);
export const FeatureSchema = z.strictObject({
  id: IdSchema,
  type: FeatureTypeSchema,
  at: Vec2Schema,
  rot: RotationSchema.exactOptional(),
  size: z.tuple([featureSide, featureSide]).readonly().exactOptional(),
  wall: SideSchema.exactOptional(),
  lift: heightSchema(PLAN_LIMITS.minHeight, PLAN_LIMITS.maxHeight).exactOptional(),
  variant: z.string().min(1).max(UNSPECIFIED_LIMITS.variant).exactOptional(),
  hint: z.string().min(1).max(UNSPECIFIED_LIMITS.customHint).exactOptional(),
  label: text(UNSPECIFIED_LIMITS.elementLabel).exactOptional(),
  notes: text(UNSPECIFIED_LIMITS.elementNotes).exactOptional(),
  gmOnly: z.boolean().exactOptional(),
});

const terrainHeight = heightSchema(PLAN_LIMITS.minHeight, PLAN_LIMITS.maxHeight);
const layer = TerrainLayerSchema.exactOptional();
export const AVOID_VALUES = ["water", "paths", "areas", "walls", "features", "links"] as const;

export const PaintOpSchema = z.strictObject({
  id: IdSchema,
  op: z.literal("paint"),
  shape: ShapeSchema,
  material: MaterialSchema,
  layer,
});
export const HeightOpSchema = z.strictObject({
  id: IdSchema,
  op: z.literal("height"),
  shape: ShapeSchema,
  delta: terrainHeight.exactOptional(),
  set: terrainHeight.exactOptional(),
  smooth: z.int().min(0).max(UNSPECIFIED_LIMITS.smooth).exactOptional(),
  layer,
  edge: z.enum(["ragged", "clean"]).exactOptional(),
});
export const NoiseOpSchema = z.strictObject({
  id: IdSchema,
  op: z.literal("noise"),
  shape: ShapeSchema,
  material: MaterialSchema,
  coverage: unit,
  scale: z.number().min(2).max(32).exactOptional(),
  seed: SeedSchema.exactOptional(),
  layer,
});
export const PathOpSchema = z.strictObject({
  id: IdSchema,
  op: z.literal("path"),
  points: z.array(Vec2Schema).min(2).max(PLAN_LIMITS.polygonPoints).exactOptional(),
  connect: z
    .array(z.union([IdSchema, Vec2Schema]))
    .min(2)
    .max(16)
    .exactOptional(),
  kerb: z.boolean().exactOptional(),
  style: z.enum(["natural", "straight"]).exactOptional(),
  sidewalk: z
    .strictObject({
      width: z.int().min(1).max(6),
      material: MaterialSchema,
      raise: heightSchema(0, 1).exactOptional(),
    })
    .exactOptional(),
  crossings: z.array(unit).max(8).exactOptional(),
  width: z.int().min(1).max(UNSPECIFIED_LIMITS.pathWidth),
  material: MaterialSchema,
  jitter: unit.exactOptional(),
  seed: SeedSchema.exactOptional(),
  layer,
});
export const ScatterOpSchema = z.strictObject({
  id: IdSchema,
  op: z.literal("scatter"),
  feature: FeatureTypeSchema,
  shape: ShapeSchema.exactOptional(),
  exclude: z.array(ShapeSchema).max(8).exactOptional(),
  density: unit,
  minSpacing: z.number().min(0).max(UNSPECIFIED_LIMITS.minSpacing).exactOptional(),
  avoid: z.array(z.enum(AVOID_VALUES)).max(AVOID_VALUES.length).exactOptional(),
  variants: z
    .array(z.string().min(1).max(UNSPECIFIED_LIMITS.variant))
    .max(UNSPECIFIED_LIMITS.variants)
    .exactOptional(),
  randomRotation: z.boolean().exactOptional(),
  seed: SeedSchema.exactOptional(),
});
export const DressOpSchema = z.strictObject({
  id: IdSchema,
  op: z.literal("dress"),
  area: IdSchema.exactOptional(),
  preset: DressPresetSchema,
  density: unit.exactOptional(),
  seed: SeedSchema.exactOptional(),
});
export const ChasmBridgeSchema = z.strictObject({
  at: unit.exactOptional(),
  width: z.int().min(1).max(4).exactOptional(),
  floor: MaterialSchema.exactOptional(),
  railing: z.union([WallStyleSchema, z.literal("none")]).exactOptional(),
  crumble: z.number().min(0).max(0.6).exactOptional(),
  span: z.enum(BRIDGE_SPANS).exactOptional(),
  arch: z.number().multipleOf(0.25).min(0).max(2).exactOptional(),
});
export const ChasmOpSchema = z.strictObject({
  id: IdSchema,
  op: z.literal("chasm"),
  points: z.array(Vec2Schema).min(2).max(PLAN_LIMITS.polygonPoints),
  width: z.number().min(1).max(12),
  depth: heightSchema(0.5, -PLAN_LIMITS.minHeight).exactOptional(),
  meander: unit.exactOptional(),
  floor: z.union([MaterialSchema, z.literal("none")]).exactOptional(),
  bridges: z.array(ChasmBridgeSchema).max(4).exactOptional(),
  seed: SeedSchema.exactOptional(),
});
export const PlatformOpSchema = z.strictObject({
  id: IdSchema,
  op: z.literal("platform"),
  shape: ShapeSchema,
  tiers: z.int().min(1).max(5).exactOptional(),
  rise: heightSchema(-2, 2)
    .refine((v) => v !== 0, { message: "rise must not be 0" })
    .exactOptional(),
  inset: z.int().min(1).max(4).exactOptional(),
  material: MaterialSchema.exactOptional(),
  topMaterial: MaterialSchema.exactOptional(),
  stairs: z.array(SideSchema).max(4).exactOptional(),
  edge: z.enum(["ragged", "clean"]).exactOptional(),
});
export const StairsOpSchema = z.strictObject({
  id: IdSchema,
  op: z.literal("stairs"),
  from: Vec2Schema,
  to: Vec2Schema,
  width: z.int().min(1).max(6).exactOptional(),
  style: z.enum(["stairs", "ramp"]).exactOptional(),
});
export const UnevenOpSchema = z.strictObject({
  id: IdSchema,
  op: z.literal("uneven"),
  shape: ShapeSchema.exactOptional(),
  exclude: z.array(ShapeSchema).max(8).exactOptional(),
  amount: heightSchema(0.25, 1).exactOptional(),
  scale: z.number().min(3).max(12).exactOptional(),
  seed: SeedSchema.exactOptional(),
});
export const OutcropOpSchema = z.strictObject({
  id: IdSchema,
  op: z.literal("outcrop"),
  shape: ShapeSchema,
  height: heightSchema(0.5, 4).exactOptional(),
  material: MaterialSchema.exactOptional(),
});
export const FloorOpeningOpSchema = z.strictObject({
  id: IdSchema,
  op: z.literal("floor_opening"),
  shape: ShapeSchema,
  kind: z.enum(["collapse", "shaft", "balcony"]).exactOptional(),
  edge: z.enum(["ragged", "clean"]).exactOptional(),
  rim: z.union([WallStyleSchema, z.literal("none")]).exactOptional(),
  rubble: z.boolean().exactOptional(),
});
export const TerrainOpSchema = z.discriminatedUnion("op", [
  FloorOpeningOpSchema,
  PaintOpSchema,
  HeightOpSchema,
  NoiseOpSchema,
  PathOpSchema,
  ScatterOpSchema,
  DressOpSchema,
  ChasmOpSchema,
  PlatformOpSchema,
  StairsOpSchema,
  UnevenOpSchema,
  OutcropOpSchema,
]);
export const TERRAIN_OP_KINDS = [
  "paint",
  "height",
  "noise",
  "path",
  "scatter",
  "dress",
  "chasm",
  "platform",
  "stairs",
  "uneven",
  "outcrop",
  "floor_opening",
] as const;

export const LevelBaseSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("solid") }),
  z.strictObject({ type: z.literal("void") }),
  z.strictObject({ type: z.literal("ground"), material: MaterialSchema }),
]);

export const LabelSchema = z.strictObject({
  id: IdSchema,
  text: z.string().min(1).max(60),
  at: Vec2Schema,
  size: z.enum(["s", "m", "l"]).exactOptional(),
});

// ───────────────────────────── assemblies (generator 8) ─────────────────────────────

/** A full piece id as the plan stores it: a lower-case uuid. */
export const PIECE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const pieceUuid = z.string().regex(PIECE_UUID, { message: "a full lower-case uuid" });
/** A key of an assembly's piece table (contracts/plan.ts Assembly.pieces). */
export const PIECE_KEY = /^[a-z][a-z0-9_]{0,23}$/;
const pieceKey = z.string().regex(PIECE_KEY, { message: "a piece key must match /^[a-z][a-z0-9_]{0,23}$/" });
/** Bounds the contract leaves open for assemblies (tiles, degrees, counts): generous, so nothing grows unbounded. */
export const ASSEMBLY_BOUNDS = {
  /** |x|, |y|, |z| of a point in an assembly's frame. */
  coord: 256,
  /** |x|, |y|, |z| of a step. */
  step: 64,
  /** |turn| written on a piece, a group or a use. */
  turn: 720,
  /** Copies one run, stack or ring makes; copies along one axis of a grid. */
  copies: 1024,
  /** Points of an along path; the pieces it may choose from (the contract's 4). */
  pathPoints: 64,
  pieceList: 4,
  /** A sweep's cuts and floors (the contract's 8 and 4). */
  cuts: 8,
  floors: 4,
  /** A revolve's radius and top radius (the signed tool schema's 40); its profile's points (its 24). */
  revolveRadius: 40,
  profilePoints: 24,
  /** A loft's outline sides and corner radius, and its insets (the signed tool schema's 60); its polygon's points (the
   * contract's 32); its courses (the tool schema's 12). */
  loftSide: 60,
  outlinePoints: 32,
  courses: 12,
  /** Words of a piece's fallback descriptor. */
  likeWords: 8,
  /** Kits a plan holds; fits and surface pieces of one joint shape. */
  kits: 256,
  fits: 64,
} as const;
const frame = z.number().min(-ASSEMBLY_BOUNDS.coord).max(ASSEMBLY_BOUNDS.coord);
const stepPart = z.number().min(-ASSEMBLY_BOUNDS.step).max(ASSEMBLY_BOUNDS.step);
const turn = z.number().min(-ASSEMBLY_BOUNDS.turn).max(ASSEMBLY_BOUNDS.turn);
const copies = z.int().min(1).max(ASSEMBLY_BOUNDS.copies);
const span = z
  .number()
  .gt(0)
  .max(ASSEMBLY_BOUNDS.coord * 2);
const tiles3 = z.tuple([frame, frame, frame]).readonly();
const tilesXZ = z.tuple([frame, frame]).readonly();
const xyz = z.strictObject({ x: z.number(), y: z.number(), z: z.number() });
const size3 = z.strictObject({ x: z.number().gt(0), y: z.number().gt(0), z: z.number().gt(0) });

export const PieceEndSchema = z.strictObject({
  lo: z.number(),
  hi: z.number(),
  across: z.tuple([z.number(), z.number()]).readonly(),
});

export const AssemblyPieceSchema = z.strictObject({
  id: pieceUuid,
  name: z.string().max(200),
  kind: z.enum(["tile", "prop"]),
  size: size3,
  originAt: z.enum(["minCorner", "center", "other"]),
  boundsCenter: xyz,
  visible: z.strictObject({ min: xyz, max: xyz }).exactOptional(),
  ends: z
    .strictObject({
      N: PieceEndSchema.exactOptional(),
      E: PieceEndSchema.exactOptional(),
      S: PieceEndSchema.exactOptional(),
      W: PieceEndSchema.exactOptional(),
      slope: z.number().exactOptional(),
    })
    .exactOptional(),
  kit: z.string().min(1).max(128).exactOptional(),
  like: z.array(z.string().min(1).max(40)).max(ASSEMBLY_BOUNDS.likeWords).exactOptional(),
});

const relativeSide = z
  .number()
  .min(UNSPECIFIED_LIMITS.relativeSide.min)
  .max(UNSPECIFIED_LIMITS.relativeSide.max);
const relativeCentre = z
  .number()
  .min(-UNSPECIFIED_LIMITS.relativeCentre)
  .max(UNSPECIFIED_LIMITS.relativeCentre);

/** One piece of MapPlan.relatives (generator 9; the app writes it, palette/relatives.ts). */
export const RelativePieceSchema = z.strictObject({
  of: pieceUuid,
  name: z.string().max(200),
  size: z.strictObject({ x: relativeSide, y: relativeSide, z: relativeSide }),
  originAt: z.enum(["minCorner", "center", "other"]),
  boundsCenter: z.strictObject({ x: relativeCentre, y: relativeCentre, z: relativeCentre }),
});

const SIDES4 = ["N", "E", "S", "W"] as const;
export const KitJointShapeSchema = z.enum(["straight", "inner", "outer", "curve", "end"]);
export const KitJointFitSchema = z.strictObject({
  piece: pieceUuid,
  on: pieceUuid,
  turn: z.literal([0, 90, 180, 270]),
  offset: z.tuple([z.number(), z.number(), z.number()]).readonly(),
  gap: z.number(),
  sunk: z.number(),
  end: z.enum(SIDES4).exactOptional(),
  meets: z
    .partialRecord(z.enum(SIDES4), z.array(z.string().max(64)).max(ASSEMBLY_BOUNDS.fits))
    .exactOptional(),
});
export const KitSnapshotSchema = z.strictObject({
  module: z.strictObject({
    heights: z.array(z.number()).max(ASSEMBLY_BOUNDS.fits),
    widths: z.array(z.number()).max(ASSEMBLY_BOUNDS.fits),
    rises: z.array(z.number()).max(ASSEMBLY_BOUNDS.fits).exactOptional(),
  }),
  low: z.boolean().exactOptional(),
  leaf: z.boolean().exactOptional(),
  surfaces: z.partialRecord(KitJointShapeSchema, z.array(pieceUuid).max(ASSEMBLY_BOUNDS.fits)),
  joints: z.partialRecord(KitJointShapeSchema, z.array(KitJointFitSchema).max(ASSEMBLY_BOUNDS.fits)),
});

export const AssemblyVarySchema = z.strictObject({
  shift: z.number().min(0).max(0.25).exactOptional(),
  turn: z.number().min(0).max(45).multipleOf(15).exactOptional(),
  skip: z.number().min(0).max(0.3).exactOptional(),
});

const partCommon = {
  id: IdSchema.exactOptional(),
  detail: z.boolean().exactOptional(),
  open: z.boolean().exactOptional(),
  role: z.enum(["surface", "member", "part", "rests", "apart"]).exactOptional(),
  note: text(200).exactOptional(),
};
/**
 * A part's own parts. Typed by the contract's AssemblyPart (the getters break the schemas' recursion for the compiler);
 * schemaTypes.ts proves the union itself equals the contract's.
 */
type PartsSchema = z.ZodArray<z.ZodType<AssemblyPart, AssemblyPart>>;
const childParts = (): PartsSchema => z.array(AssemblyPartSchema).min(1).max(PLAN_LIMITS.partsPerAssembly);

export const AssemblyPieceAtSchema = z.strictObject({
  ...partCommon,
  piece: pieceKey,
  at: tiles3,
  turn: turn.exactOptional(),
});
export const AssemblyRunSchema = z.strictObject({
  ...partCommon,
  op: z.literal("run"),
  step: z.tuple([stepPart, stepPart, stepPart]).readonly(),
  count: copies.exactOptional(),
  length: span.exactOptional(),
  vary: AssemblyVarySchema.exactOptional(),
  get parts(): PartsSchema {
    return childParts();
  },
});
export const AssemblyStackSchema = z.strictObject({
  ...partCommon,
  op: z.literal("stack"),
  rise: z.number().gt(0).max(ASSEMBLY_BOUNDS.step),
  count: copies.exactOptional(),
  height: span.exactOptional(),
  get parts(): PartsSchema {
    return childParts();
  },
});
export const AssemblyGridSchema = z.strictObject({
  ...partCommon,
  op: z.literal("grid"),
  step: z.tuple([stepPart, stepPart]).readonly(),
  counts: z.tuple([copies, copies]).readonly(),
  vary: AssemblyVarySchema.exactOptional(),
  get parts(): PartsSchema {
    return childParts();
  },
});
export const AssemblyRingSchema = z.strictObject({
  ...partCommon,
  op: z.literal("ring"),
  centre: z.union([tilesXZ, tiles3]),
  axis: z.enum(["x", "z"]).exactOptional(),
  count: copies.exactOptional(),
  every: z.number().gt(0).max(360).exactOptional(),
  face: z.enum(["out", "in", "along", "keep"]).exactOptional(),
  closed: z.boolean().exactOptional(),
  get parts(): PartsSchema {
    return childParts();
  },
});
export const AssemblyMirrorSchema = z.strictObject({
  ...partCommon,
  op: z.literal("mirror"),
  axis: z.enum(["x", "z"]),
  line: frame,
  pieceAxis: z.enum(["x", "z"]).exactOptional(),
  get parts(): PartsSchema {
    return childParts();
  },
});
export const AssemblyGroupSchema = z.strictObject({
  ...partCommon,
  op: z.literal("group"),
  at: tiles3.exactOptional(),
  turn: turn.exactOptional(),
  get parts(): PartsSchema {
    return childParts();
  },
});
export const AssemblyUseSchema = z.strictObject({
  ...partCommon,
  op: z.literal("use"),
  assembly: IdSchema,
  at: tiles3.exactOptional(),
  turn: turn.exactOptional(),
});
/** One piece, or the pieces to choose from at each place (generator 9). */
const pieceOrList = z.union([pieceKey, z.array(pieceKey).min(1).max(ASSEMBLY_BOUNDS.pieceList)]);
export const AssemblyArcSchema = z.strictObject({
  centre: tiles3,
  radius: z.number().gt(0).max(ASSEMBLY_BOUNDS.coord),
  axis: z.enum(["x", "y", "z"]),
  from: turn.exactOptional(),
  to: turn.exactOptional(),
});
export const AssemblyAlongSchema = z.strictObject({
  ...partCommon,
  op: z.literal("along"),
  piece: pieceOrList,
  slope: pieceKey.exactOptional(),
  path: z.union([
    z
      .array(z.union([tilesXZ, tiles3]))
      .min(2)
      .max(ASSEMBLY_BOUNDS.pathPoints),
    AssemblyArcSchema,
  ]),
  y: frame.exactOptional(),
  closed: z.boolean().exactOptional(),
  smooth: z.boolean().exactOptional(),
  face: z.enum(["out", "in", "along"]).exactOptional(),
  sink: z.number().min(0).max(2).exactOptional(),
  vary: AssemblyVarySchema.exactOptional(),
});
const sweepRadius = z.number().min(0.1).max(ASSEMBLY_BOUNDS.revolveRadius);
const sweepStretch = z.number().min(0.2).max(5);
export const AssemblySweepSchema = z.strictObject({
  ...partCommon,
  op: z.literal("sweep"),
  piece: pieceOrList,
  path: z.union([z.array(tiles3).min(1).max(ASSEMBLY_BOUNDS.pathPoints), AssemblyArcSchema]),
  closed: z.boolean().exactOptional(),
  smooth: z.boolean().exactOptional(),
  radius: z.union([sweepRadius, z.array(sweepRadius).min(1).max(ASSEMBLY_BOUNDS.pathPoints)]),
  stretch: z.tuple([sweepStretch, sweepStretch, sweepStretch]).readonly().exactOptional(),
  openEnds: z.enum(["start", "end", "both"]).exactOptional(),
  cuts: z
    .array(z.strictObject({ from: tiles3, to: tiles3 }))
    .max(ASSEMBLY_BOUNDS.cuts)
    .exactOptional(),
  floors: z
    .array(z.strictObject({ y: frame, piece: pieceKey }))
    .max(ASSEMBLY_BOUNDS.floors)
    .exactOptional(),
});
/** A revolve's radius (tiles, above 0; the signed tool schema's 40). */
const revolveRadius = z.number().min(0).max(ASSEMBLY_BOUNDS.revolveRadius);
export const AssemblyRevolveSchema = z.strictObject({
  ...partCommon,
  op: z.literal("revolve"),
  piece: pieceKey,
  centre: tilesXZ,
  base: frame.exactOptional(),
  shape: z.enum(["dome", "bowl", "cone", "cylinder"]).exactOptional(),
  radius: revolveRadius.gt(0).exactOptional(),
  height: span.exactOptional(),
  topRadius: revolveRadius.exactOptional(),
  profile: z
    .array(z.tuple([revolveRadius, frame]).readonly())
    .min(2)
    .max(ASSEMBLY_BOUNDS.profilePoints)
    .readonly()
    .exactOptional(),
  face: z.enum(["out", "in"]).exactOptional(),
  cap: pieceKey.exactOptional(),
  band: pieceKey.exactOptional(),
});
const loftSide = z.number().gt(0).max(ASSEMBLY_BOUNDS.loftSide);
const loftCorner = z.number().min(0).max(ASSEMBLY_BOUNDS.loftSide);
export const AssemblyLoftSchema = z.strictObject({
  ...partCommon,
  op: z.literal("loft"),
  piece: pieceKey,
  corner: pieceKey.exactOptional(),
  top: pieceKey.exactOptional(),
  band: pieceKey.exactOptional(),
  at: tilesXZ.exactOptional(),
  base: frame.exactOptional(),
  outline: z.union([
    z.strictObject({ ns: loftSide, we: loftSide, corner: loftCorner.exactOptional() }),
    z.strictObject({
      points: z.array(tilesXZ).min(3).max(ASSEMBLY_BOUNDS.outlinePoints),
      corner: loftCorner.exactOptional(),
    }),
  ]),
  courses: z.array(z.number().min(0).max(ASSEMBLY_BOUNDS.loftSide)).min(1).max(ASSEMBLY_BOUNDS.courses),
});
export const AssemblyPartSchema = z.union([
  AssemblyPieceAtSchema,
  AssemblyRunSchema,
  AssemblyStackSchema,
  AssemblyGridSchema,
  AssemblyRingSchema,
  AssemblyMirrorSchema,
  AssemblyGroupSchema,
  AssemblyUseSchema,
  AssemblyAlongSchema,
  AssemblySweepSchema,
  AssemblyRevolveSchema,
  AssemblyLoftSchema,
]);

export const AssemblySchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1).max(60),
  meant: z
    .strictObject({
      we: z.number().gt(0).exactOptional(),
      ns: z.number().gt(0).exactOptional(),
      tall: z.number().gt(0).exactOptional(),
    })
    .exactOptional(),
  pieces: z.record(pieceKey, pieceUuid),
  parts: childParts(),
  decks: z
    .array(z.strictObject({ x0: frame, z0: frame, x1: frame, z1: frame, y: frame }))
    .max(8)
    .exactOptional(),
  ways: z
    .array(z.strictObject({ from: tiles3, to: tiles3 }))
    .max(8)
    .exactOptional(),
  notes: text(UNSPECIFIED_LIMITS.elementNotes).exactOptional(),
});

/** One change to an assembly (contracts/ops.ts AssemblyEdit); a set's fields are checked on the part they make. */
export const AssemblyEditSchema = z.union([
  z.strictObject({ part: z.string(), set: z.record(z.string(), z.unknown()) }),
  z.strictObject({ part: z.string(), remove: z.literal(true) }),
  z.strictObject({
    add: AssemblyPartSchema,
    after: z.string().nullable().exactOptional(),
    into: z.string().exactOptional(),
  }),
  z.strictObject({ pieces: z.record(pieceKey, pieceUuid.nullable()) }),
]);

const mountHeight = heightSchema(0, UNSPECIFIED_LIMITS.elevation);
export const AssemblyMountSchema = z.discriminatedUnion("to", [
  z.strictObject({ to: z.literal("ground") }),
  z.strictObject({ to: z.literal("roof"), building: IdSchema }),
  z.strictObject({ to: z.literal("face"), side: SideSchema, height: mountHeight.exactOptional() }),
]);

export const StampRefSchema = z.strictObject({
  id: IdSchema,
  stampId: z.string().min(1).max(128).exactOptional(),
  assembly: IdSchema.exactOptional(),
  at: Vec2Schema,
  rot: RotationSchema,
  shift: z
    .tuple([z.number().min(-0.99).max(0.99), z.number().min(-0.99).max(0.99)])
    .readonly()
    .exactOptional(),
  lift: terrainHeight.exactOptional(),
  on: AssemblyMountSchema.exactOptional(),
  claim: z.enum(ASSEMBLY_CLAIMS).exactOptional(),
  name: z.string().max(80).exactOptional(),
  description: text(1000).exactOptional(),
  connections: z
    .array(z.strictObject({ at: Vec2Schema, side: SideSchema, label: text(60).exactOptional() }))
    .max(UNSPECIFIED_LIMITS.stampConnections)
    .exactOptional(),
  notes: text(UNSPECIFIED_LIMITS.elementNotes).exactOptional(),
});

// ───────────────────────────── structures (generator 2) ─────────────────────────────

const windowDensity = z.enum(["none", "sparse", "regular", "dense"]);
const wallOrNone = z.union([WallStyleSchema, z.literal("none")]);
export const StoreySchema = z.strictObject({
  walls: wallOrNone.exactOptional(),
  footing: wallOrNone.exactOptional(),
  floor: MaterialSchema.exactOptional(),
  windows: windowDensity.exactOptional(),
  inset: z.int().min(0).max(2).exactOptional(),
  height: z.number().multipleOf(0.25).min(1).max(8).exactOptional(),
  seam: z.enum(["skirt", "plain", "crenellated"]).exactOptional(),
});
const roofStyle = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,31}$/)
  .exactOptional();
export const RoofLayerSchema = z.strictObject({
  type: z.enum(ROOF_TYPES),
  style: roofStyle,
  ridge: z.enum(["ew", "ns"]).exactOptional(),
  courses: z.int().min(1).max(6).exactOptional(),
  low: SideSchema.exactOptional(),
  parapet: wallOrNone.exactOptional(),
});
export const RoofSchema = z.strictObject({
  type: z.enum(ROOF_TYPES),
  layers: z.array(RoofLayerSchema).max(4).exactOptional(),
  courses: z.int().min(1).max(6).exactOptional(),
  low: SideSchema.exactOptional(),
  ridge: z.enum(["ew", "ns"]).exactOptional(),
  style: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,31}$/)
    .exactOptional(),
  deck: z.boolean().exactOptional(),
  broken: z.number().min(0).max(0.6).exactOptional(),
  parapet: wallOrNone.exactOptional(),
});
export const StructureOpeningSchema = z.strictObject({
  kind: OpeningKindSchema,
  side: SideSchema,
  position: unit.exactOptional(),
  storey: z.int().min(0).max(11).exactOptional(),
  width: z.literal([1, 2, 3]).exactOptional(),
});
export const AttachmentSchema = z.strictObject({
  type: z.enum(ATTACHMENT_TYPES),
  side: SideSchema,
  position: unit.exactOptional(),
  width: z.int().min(1).max(8).exactOptional(),
  depth: z.int().min(1).max(3).exactOptional(),
  floor: MaterialSchema.exactOptional(),
  roof: z.enum(["flat", "none"]).exactOptional(),
});
const storeysSchema = z.union([z.int().min(1).max(12), z.array(StoreySchema).min(1).max(12)]);
export const VolumeSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9_]{0,15}$/),
  x: coord,
  y: coord,
  w: side,
  h: side,
  on: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,15}$/)
    .exactOptional(),
  storeys: storeysSchema.exactOptional(),
  storeyHeight: z.number().multipleOf(0.25).min(1).max(8).exactOptional(),
  corners: z.enum(["square", "chamfer"]).exactOptional(),
  roof: z.union([RoofSchema, z.literal("none")]).exactOptional(),
  ridge: z.enum(["ew", "ns"]).exactOptional(),
});
export const PlinthSchema = z.strictObject({
  height: z.number().multipleOf(0.25).min(0.5).max(6),
  margin: z.int().min(1).max(4).exactOptional(),
  sides: z.array(SideSchema).min(1).max(4).exactOptional(),
  face: MaterialSchema.exactOptional(),
  rim: wallOrNone.exactOptional(),
  approach: z.enum(["steps", "none"]).exactOptional(),
});
const structureText = {
  name: text(80).exactOptional(),
  key: z.string().min(1).max(8).exactOptional(),
  theme: ThemeIdSchema.exactOptional(),
  notes: text(UNSPECIFIED_LIMITS.elementNotes).exactOptional(),
};
export const BuildingSchema = z.strictObject({
  id: IdSchema,
  kind: z.literal("building").exactOptional(),
  ...structureText,
  style: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,31}$/)
    .exactOptional(),
  seed: SeedSchema.exactOptional(),
  ...placeCharacter,
  growth: z.enum(["none", "light", "medium", "heavy"]).exactOptional(),
  character: z
    .array(z.enum(["twisted", "leaning", "crooked", "top_heavy", "squat", "slender"]))
    .max(4)
    .exactOptional(),
  // shorthand for one wing
  x: coord.exactOptional(),
  y: coord.exactOptional(),
  w: side.exactOptional(),
  h: side.exactOptional(),
  wings: z
    .array(
      z.strictObject({ x: coord, y: coord, w: side, h: side, ridge: z.enum(["ew", "ns"]).exactOptional() }),
    )
    .min(1)
    .max(8)
    .exactOptional(),
  footprint: ShapeSchema.exactOptional(),
  storeys: storeysSchema.exactOptional(),
  storeyHeight: z.number().multipleOf(0.25).min(1).max(8).exactOptional(),
  volumes: z.array(VolumeSchema).min(1).max(8).exactOptional(),
  plinth: PlinthSchema.exactOptional(),
  corners: z.enum(["square", "chamfer"]).exactOptional(),
  roof: z.union([RoofSchema, z.literal("none")]).exactOptional(),
  openings: z.array(StructureOpeningSchema).max(32).exactOptional(),
  windows: windowDensity.exactOptional(),
  chimneys: z
    .array(z.strictObject({ side: SideSchema, position: unit.exactOptional() }))
    .max(4)
    .exactOptional(),
  attachments: z.array(AttachmentSchema).max(8).exactOptional(),
  roofFurniture: z
    .strictObject({
      dormers: z.boolean().exactOptional(),
      clutter: z.number().min(0).max(0.5).exactOptional(),
      mast: z.boolean().exactOptional(),
      finial: z.boolean().exactOptional(),
      hut: z.boolean().exactOptional(),
    })
    .exactOptional(),
  front: SideSchema.exactOptional(),
  use: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,23}$/)
    .exactOptional(),
  shopfront: z.boolean().exactOptional(),
  lighting: z
    .strictObject({
      windows: z.enum(["none", "warm", "glow"]).exactOptional(),
      colour: z
        .string()
        .regex(/^[a-z][a-z0-9_]{0,23}$/)
        .exactOptional(),
      doors: z.boolean().exactOptional(),
      strips: z.boolean().exactOptional(),
    })
    .exactOptional(),
  readAloud: text(1500).exactOptional(),
  encounter: text(1000).exactOptional(),
  tags: z.array(z.string().min(1).max(24)).max(8).exactOptional(),
});
export const EnclosureSchema = z.strictObject({
  id: IdSchema,
  kind: z.literal("enclosure"),
  ...structureText,
  shape: ShapeSchema,
  wall: wallOrNone.exactOptional(),
  gates: z
    .array(
      z.strictObject({
        side: SideSchema,
        position: unit.exactOptional(),
        width: z.literal([1, 2, 3]).exactOptional(),
      }),
    )
    .max(8)
    .exactOptional(),
  floor: MaterialSchema.exactOptional(),
});
/** A building (kind omitted or "building") or an enclosure (kind "enclosure"). */
export const StructureSchema = z.union([EnclosureSchema, BuildingSchema]);

export const BoundsSchema = z.strictObject({ x: coord, y: coord, w: side, h: side });

/** Generator 3: a row or cluster of market stalls. */
export const StallRowSchema = z.strictObject({
  id: IdSchema,
  area: BoundsSchema,
  goods: z.array(z.enum(STALL_KINDS)).min(1).max(11).exactOptional(),
  facing: SideSchema.exactOptional(),
  count: z.int().min(1).max(60).exactOptional(),
  aisle: z.int().min(1).max(4).exactOptional(),
  seed: SeedSchema.exactOptional(),
});
/** Generator 3: a line strung overhead between two walls or posts. */
export const OverheadLineSchema = z.strictObject({
  id: IdSchema,
  from: Vec2Schema,
  to: Vec2Schema,
  kind: z.enum(["lanterns", "lights", "flags"]).exactOptional(),
  height: z.number().min(2).max(3).exactOptional(),
  spacing: z.int().min(2).max(6).exactOptional(),
});

/** One end of a line: on another part, or a point in the object's frame (which may lie off the object). */
const ObjectLineEndSchema = z.union([
  z.strictObject({ on: IdSchema, where: z.enum(OBJECT_WHERES) }),
  z.strictObject({
    along: z.number().min(-1).max(2),
    across: z.number().min(-30).max(30).exactOptional(),
    height: z.number().min(-5).max(60).exactOptional(),
  }),
]);

/** Generator 7: a composed object (a body and its parts). Which fields each maker takes is checked in validate.ts. */
export const ObjectPartSchema = z.strictObject({
  id: IdSchema,
  make: z.enum(OBJECT_MAKES),
  at: z
    .union([
      z.strictObject({
        along: unit,
        across: z.number().min(-8).max(8).exactOptional(),
        deck: z.enum(OBJECT_DECKS).exactOptional(),
      }),
      z.strictObject({ on: IdSchema, where: z.literal("foot") }),
    ])
    .exactOptional(),
  size: z
    .strictObject({
      height: z.number().min(1.5).max(60).exactOptional(),
      length: z.number().min(1).max(12).exactOptional(),
      width: z.number().min(1).max(12).exactOptional(),
    })
    .exactOptional(),
  repeat: z
    .strictObject({
      count: z.int().min(1).max(12).exactOptional(),
      pitch: z.number().min(1).max(8).exactOptional(),
    })
    .exactOptional(),
  opts: z
    .strictObject({
      sails: z.enum(OBJECT_SAILS).exactOptional(),
      bay: z.enum(OBJECT_BAYS).exactOptional(),
      fitting: z.enum(OBJECT_FITTINGS).exactOptional(),
      hint: z.string().min(2).max(40).exactOptional(),
      rig: z.enum(OBJECT_RIGS).exactOptional(),
      broken: z.number().min(0.2).max(0.9).exactOptional(),
      side: z.enum(OBJECT_SIDES).exactOptional(),
      place: z.enum(OBJECT_ROW_PLACES).exactOptional(),
      facing: z.enum(OBJECT_FACINGS).exactOptional(),
      walls: z.enum(OBJECT_HOUSE_WALLS).exactOptional(),
      roof: z.enum(OBJECT_HOUSE_ROOFS).exactOptional(),
      sag: z.number().min(0).max(0.3).exactOptional(),
    })
    .exactOptional(),
  from: ObjectLineEndSchema.exactOptional(),
  to: ObjectLineEndSchema.exactOptional(),
});
export const ObjectBodySchema = z.strictObject({
  length: z.number().min(3).max(60),
  form: z.enum(OBJECT_FORMS),
  beam: z.number().min(1.5).max(16).exactOptional(),
  back: z.enum(OBJECT_ENDS).exactOptional(),
  front: z.enum(OBJECT_ENDS).exactOptional(),
  freeboard: z.number().min(0.25).max(3).exactOptional(),
  sheer: z.number().min(0).max(3).exactOptional(),
  raised: z.array(z.enum(OBJECT_RAISED)).max(2).exactOptional(),
  storeys: z
    .array(z.strictObject({ use: z.enum(OBJECT_STOREY_USES) }))
    .min(1)
    .max(4)
    .exactOptional(),
});
export const ComposedObjectSchema = z.strictObject({
  id: IdSchema,
  at: Vec2Schema,
  heading: z.literal(OBJECT_HEADINGS),
  condition: z.enum(OBJECT_CONDITIONS).exactOptional(),
  boardFrom: z.enum(["left", "right"]).exactOptional(),
  body: ObjectBodySchema,
  parts: z.array(ObjectPartSchema).min(1).max(PLAN_LIMITS.partsPerObject),
});

const levelFields = {
  id: IdSchema,
  name: z.string().min(1).max(UNSPECIFIED_LIMITS.levelName),
  elevation: heightSchema(-UNSPECIFIED_LIMITS.elevation, UNSPECIFIED_LIMITS.elevation),
  wallHeight: heightSchema(0.25, PLAN_LIMITS.maxHeight).exactOptional(),
  foundation: heightSchema(0, 4).exactOptional(),
  outline: z.enum(["natural", "rect"]).exactOptional(),
  cliffBands: z.literal(false).exactOptional(),
  roomDress: z.literal(false).exactOptional(),
  bounds: BoundsSchema,
  base: LevelBaseSchema,
  theme: ThemeIdSchema.exactOptional(),
  stamps: z.array(StampRefSchema).max(PLAN_LIMITS.stampsPerLevel).exactOptional(),
  structures: z.array(StructureSchema).max(PLAN_LIMITS.structuresPerLevel).exactOptional(),
  stalls: z.array(StallRowSchema).max(8).exactOptional(),
  lines: z.array(OverheadLineSchema).max(12).exactOptional(),
  objects: z.array(ComposedObjectSchema).max(PLAN_LIMITS.objectsPerLevel).exactOptional(),
  notes: text(UNSPECIFIED_LIMITS.levelNotes).exactOptional(),
  ...placeCharacter,
};
const levelLists = {
  areas: z.array(AreaSchema).max(PLAN_LIMITS.areasPerLevel),
  openings: z.array(OpeningSchema).max(PLAN_LIMITS.openingsPerLevel),
  walls: z.array(WallRunSchema).max(PLAN_LIMITS.wallRunsPerLevel),
  features: z.array(FeatureSchema).max(PLAN_LIMITS.featuresPerLevel),
  terrain: z.array(TerrainOpSchema).max(PLAN_LIMITS.terrainOpsPerLevel),
  labels: z.array(LabelSchema).max(PLAN_LIMITS.labelsPerLevel),
};
export const LevelSchema = z.strictObject({ ...levelFields, ...levelLists });

export const LevelLinkSchema = z.strictObject({
  id: IdSchema,
  kind: LinkKindSchema,
  from: z.strictObject({ level: IdSchema, at: Vec2Schema }),
  to: z.strictObject({ level: IdSchema, at: Vec2Schema.exactOptional() }),
  dir: SideSchema.exactOptional(),
  width: z.literal([1, 2]).exactOptional(),
  label: text(UNSPECIFIED_LIMITS.elementLabel).exactOptional(),
  notes: text(UNSPECIFIED_LIMITS.elementNotes).exactOptional(),
});

export const MapPlanSchema = z.strictObject({
  schema: z.literal(PLAN_SCHEMA),
  generator: z.literal(GENERATOR_VERSIONS),
  id: z.string().min(1).max(UNSPECIFIED_LIMITS.planId),
  title: z.string().min(1).max(80),
  summary: text(1000).exactOptional(),
  kind: MapKindSchema,
  seed: SeedSchema,
  theme: ThemeIdSchema,
  levels: z.array(LevelSchema).min(1).max(PLAN_LIMITS.levels),
  entryLevel: IdSchema.exactOptional(),
  links: z.array(LevelLinkSchema).max(PLAN_LIMITS.links),
  assemblies: z.array(AssemblySchema).max(PLAN_LIMITS.assemblies).exactOptional(),
  pieces: z.record(pieceUuid, AssemblyPieceSchema).exactOptional(),
  kits: z.record(z.string().min(1).max(128), KitSnapshotSchema).exactOptional(),
  relatives: z
    .record(pieceUuid, RelativePieceSchema)
    .refine((r) => Object.keys(r).length <= UNSPECIFIED_LIMITS.relatives, {
      message: `at most ${UNSPECIFIED_LIMITS.relatives} relatives`,
    })
    .exactOptional(),
  notes: text(4000).exactOptional(),
});

// ───────────────────────────── ops (contracts/ops.ts) ─────────────────────────────

export const NewLevelSchema = z.strictObject({
  ...levelFields,
  areas: levelLists.areas.exactOptional(),
  openings: levelLists.openings.exactOptional(),
  walls: levelLists.walls.exactOptional(),
  features: levelLists.features.exactOptional(),
  terrain: levelLists.terrain.exactOptional(),
  labels: levelLists.labels.exactOptional(),
});

const index = z.int().min(0).max(10000);
export const NewElementSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("area"),
    level: IdSchema,
    value: AreaSchema,
    index: index.exactOptional(),
  }),
  z.strictObject({ kind: z.literal("opening"), level: IdSchema, value: OpeningSchema }),
  z.strictObject({ kind: z.literal("wall_run"), level: IdSchema, value: WallRunSchema }),
  z.strictObject({ kind: z.literal("feature"), level: IdSchema, value: FeatureSchema }),
  z.strictObject({
    kind: z.literal("terrain"),
    level: IdSchema,
    value: TerrainOpSchema,
    index: index.exactOptional(),
  }),
  z.strictObject({ kind: z.literal("label"), level: IdSchema, value: LabelSchema }),
  z.strictObject({ kind: z.literal("structure"), level: IdSchema, value: StructureSchema }),
  z.strictObject({ kind: z.literal("object"), level: IdSchema, value: ComposedObjectSchema }),
  z.strictObject({ kind: z.literal("stamp"), level: IdSchema, value: StampRefSchema }),
  z.strictObject({ kind: z.literal("link"), value: LevelLinkSchema }),
  z.strictObject({ kind: z.literal("level"), value: NewLevelSchema }),
]);

const delta = z.int().min(-UNSPECIFIED_LIMITS.coord).max(UNSPECIFIED_LIMITS.coord);
const idList = z.array(z.string()).min(1).max(PLAN_LIMITS.featuresPerLevel);
export const PlanOpSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("add"), element: NewElementSchema }),
  z.strictObject({
    op: z.literal("add_features"),
    level: IdSchema,
    features: z.array(FeatureSchema).min(1).max(PLAN_LIMITS.featuresPerLevel),
  }),
  z.strictObject({ op: z.literal("update"), id: z.string(), set: z.record(z.string(), z.unknown()) }),
  z
    .strictObject({
      op: z.literal("remove"),
      ids: z.array(z.string()).max(PLAN_LIMITS.featuresPerLevel),
      where: z
        .strictObject({
          generatedBy: IdSchema.exactOptional(),
          type: FeatureTypeSchema.exactOptional(),
          rect: z
            .strictObject({ x: coord, y: coord, w: z.int().min(1).max(512), h: z.int().min(1).max(512) })
            .exactOptional(),
          level: IdSchema.exactOptional(),
        })
        .exactOptional(),
      keepDependents: z.boolean().exactOptional(),
    })
    .refine((o) => o.ids.length > 0 || o.where !== undefined, { message: "give ids, or a where filter" }),
  z.strictObject({
    op: z.literal("move"),
    ids: idList,
    dx: delta,
    dy: delta,
    withContents: z.boolean().exactOptional(),
    toLevel: IdSchema.exactOptional(),
  }),
  z.strictObject({
    op: z.literal("duplicate"),
    ids: idList,
    dx: delta,
    dy: delta,
    idSuffix: z.string().regex(/^[a-z0-9_]{1,16}$/),
    toLevel: IdSchema.exactOptional(),
  }),
  z.strictObject({ op: z.literal("reorder"), id: z.string(), index }),
  z.strictObject({ op: z.literal("materialize"), id: z.string(), keepOp: z.boolean().exactOptional() }),
  z.strictObject({
    op: z.literal("set_meta"),
    title: z.string().min(1).max(80).exactOptional(),
    summary: text(1000).nullable().exactOptional(),
    kind: MapKindSchema.exactOptional(),
    seed: SeedSchema.exactOptional(),
    theme: ThemeIdSchema.exactOptional(),
    notes: text(4000).nullable().exactOptional(),
  }),
  z.strictObject({ op: z.literal("reshape"), id: z.string(), shape: ShapeSchema }),
  z.strictObject({ op: z.literal("renumber") }),
  z.strictObject({ op: z.literal("set_assembly"), value: AssemblySchema }),
  z.strictObject({
    op: z.literal("edit_assembly"),
    id: IdSchema,
    edits: z.array(AssemblyEditSchema).min(1).max(40),
  }),
]);
export const PLAN_OP_KINDS = [
  "add",
  "add_features",
  "update",
  "remove",
  "move",
  "duplicate",
  "reorder",
  "materialize",
  "set_meta",
  "reshape",
  "renumber",
  "set_assembly",
  "edit_assembly",
] as const;
