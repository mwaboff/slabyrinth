/**
 * @slabyrinth/scene3d public entry: the 3D scene of a build or a slab, the mesh-source port, and the software
 * renderer. Pure TypeScript (no node:*, no DOM), so the CLI, tests and the app's workers share it.
 *
 * The usual run:
 *   const lookup = pieceLookup(palettes.palettes, catalog);          // names, collider sizes, catalog facts
 *   const scene = await sceneFromBuild(resolved, placements, lookup, source);   // or sceneFromSlab(assets, …)
 *   for (const spec of [overviewShot(scene, size), ...levelShots(scene, size)])
 *     png = encodePng(renderScene(scene, spec));
 * `source` is a MeshSource: `boxMeshSource()` without an install; with one, `installMeshSource` over the install's
 * files (the host supplies the bytes and the mesh cache through `InstallFiles` and `MeshCache`).
 */
export type * from "./types/index";
export { cuboid, meshBox } from "./geom/mesh";
export {
  REST_GRID,
  REST_READING,
  TOP_COVER,
  meshIdentity,
  readHangGrid,
  readRestGrid,
  readRestSurface,
  readTopCover,
} from "./geom/restSurface";
export type { RestGrid, RestReading, TopCover } from "./geom/restSurface";
export { readLineAxis } from "./geom/lineAxis";
export type { LineAxis } from "./geom/lineAxis";
export {
  IDENTITY_POSE,
  SAMPLE_SPACING,
  TriangleGrid,
  placeMesh,
  placeSamples,
  pointTriangle,
  posePoint,
  surfaceDistance,
  surfaceSamples,
} from "./geom/samples";
export type { Pose, SurfaceSamples } from "./geom/samples";
export { GAME_GRID, tileAsDrawn } from "./geom/gameGrid";
export {
  COLOUR_FAMILIES,
  END_BAND,
  FRONT,
  OUTLINE_CLASSES,
  PROBE_CELLS,
  PROBE_VIEWS,
  SHAPE_CLASSES,
  SHAPE_SIDES,
  OUTLINE,
  SILHOUETTE,
  SLOPE,
  colourFamily,
  faceFacts,
  readPieceFacts,
  readPieceShape,
} from "./geom/pieceShape";
export type {
  BoxCorner,
  ColourFamily,
  OutlineClass,
  PieceShape,
  ShapeClass,
  ShapeEnd,
  ShapeProbe,
  ShapeSilhouette,
  ShapeSide,
} from "./geom/pieceShape";
export {
  KIT_FACTS_SCHEMA,
  PIECE_FACTS_SCHEMA,
  PIECE_FACTS_RECIPE,
  PIECE_FACTS_VERSION,
  factsKey,
  decodeFactsFile,
  decodeKitsFile,
  decodeProbes,
  encodeFactsFile,
  encodeKitsFile,
  encodeProbes,
  measurePiece,
  membersKey,
} from "./source/factsFile";
export type { KitFactsEntry, MeasuredPiece, PieceFactsEntry, PieceFactsFile } from "./source/factsFile";
export { RELATIVE, nameStem, relativesOf } from "./geom/relatives";
export type { RelativesInput } from "./geom/relatives";
export { JOINT_SHAPES, KIT, common, endAfterTurn, kitFacts } from "./geom/kitJoints";
export type { JointFit, JointShape, KitFacts, KitPiece } from "./geom/kitJoints";
export { COLOUR_CLASSES, colourClass, pieceColour, trueColourReport } from "./scene/colour";
export type { TrueColourReport } from "./scene/colour";
export { pieceClass, roleClass } from "./scene/classify";
export type { ClassInput, PieceFacts } from "./scene/classify";
export { pieceLookup } from "./scene/pieces";
export type { PieceInfo, PieceLookup } from "./scene/pieces";
export { assembleScene, fallbackShareOf, sceneFromBuild, sceneFromSlab } from "./scene/build";
export { LEGIBLE_FLOOR, deltaE, legible, linearToRgb, rgbToLab, toLinear, toSrgb } from "./geom/colourSpace";
export { COLOUR_FILE_VERSION, colourKey, decodeColourFile, encodeColourFile } from "./source/colourFile";
export {
  COLOUR_MIP,
  COLOUR_RECIPE,
  classifyMaterial,
  prefabColour,
  surfaceColour,
  triangleMean,
} from "./unity/surface";
export type {
  MaterialClass,
  PrefabColour,
  SubmeshColour,
  SurfaceFamily,
  SurfaceInput,
  SurfaceLook,
} from "./unity/surface";
export {
  TEXTURE_FORMAT_NAMES,
  decodeBC1Block,
  decodeBC4Block,
  decodeMip,
  decodableFormat,
} from "./unity/texture";
export type { Pixels, TextureInfo } from "./unity/texture";
export type { SceneOptions, ScenePiece } from "./scene/build";
export { boxMesh, placementOffset } from "./scene/place";
export { directionFrom, frameBox, frameableBox, viewBasis } from "./raster/camera";
export { boxOfPieces, boxesNear, copyBox, storeyOf } from "./geom/box";
export type { FrameOptions, ViewBasis } from "./raster/camera";
export { BACKGROUND, LOD_BOX_PX, renderScene, shown, shownBounds } from "./raster/raster";
export { encodePng } from "./raster/png";
export { boxMeshSource } from "./source/box";
export { budgetedSource } from "./source/budget";
export type { BudgetedSource } from "./source/budget";
export { EXTRACTOR_VERSION, installMeshSource, unityExtractor } from "./source/install";
export type {
  BundleExtractor,
  InstallMeshSource,
  InstallSourceOptions,
  InstallStats,
  MeshCache,
} from "./source/install";
export {
  MESH_FILE_VERSION,
  decodeCacheFile,
  decodeMeshFile,
  encodeFailureFile,
  encodeMeshFile,
  quantised,
} from "./source/meshFile";
export type { CacheEntry, MeshFailure } from "./source/meshFile";
export { indexJsonAssets, readPackIndex } from "./source/packIndex";
export type { PackAsset, PackIndex } from "./source/packIndex";
export { DecodeError, UnsupportedFormat } from "./unity/errors";
export { contactSheet, downscale, drawText, numberedSheet, sheetGrid, textWidth } from "./raster/sheet";
export type { Picture, SheetOptions } from "./raster/sheet";
export { levelShots, overviewShot, slug, topShot } from "./shots/presets";
export type { ShotSize } from "./shots/presets";
export {
  MIN_THING_PIECES,
  SHOT_RULES,
  frontOf,
  interiorShots,
  overviewBearing,
  planShots,
  thingsOf,
} from "./shots/planner";
export type { Front, PlanOptions, ShotRule, Thing } from "./shots/planner";
export {
  MAX_FLAGGED,
  boxShot,
  changedShot,
  chooseShots,
  flaggedShots,
  shotsByName,
  thingById,
} from "./shots/request";
export type { ChosenShots, FocusNote, NamedShot, ShotContext, ShotName } from "./shots/request";
export { CLOSE_UP, closeUpOf, sideWords } from "./shots/closeUp";
export type { CloseUp } from "./shots/closeUp";
export {
  CHECK_CODES,
  PIECE_INTENTS,
  CHECK_THRESHOLDS,
  JOINT_CHECKS,
  JointSpace,
  SCENE_CHECKS,
  SceneSpace,
  clusterFindings,
  clusterShot,
  compareFindings,
  findingKey,
  jointSpaceOf,
  markedPicture,
  planFacts,
  runChecks,
} from "./checks/index";
export {
  VISIBILITY_CLASSES,
  VISIBILITY_VIEWS,
  cutHeights,
  measureVisibility,
  seeThrough,
  supportMass,
  visibilityViews,
} from "./checks/overlap/visibility";
export type {
  PieceVisibility,
  VisibilityClass,
  VisibilityOptions,
  VisibilityReport,
  VisibilityView,
} from "./checks/overlap/visibility";
export {
  COPLANAR,
  OVERLAP,
  boxOnly,
  findOverlaps,
  interpenetrates,
  penetration,
  pieceBoxes,
  relationOf,
  setInto,
} from "./checks/overlap/pairs";
export type { OverlapPair, OverlapResult, PairRelation, PieceBox, SetInto } from "./checks/overlap/pairs";
export {
  HOTSPOT,
  SUMMARY,
  collisionSeverity,
  frameHotspots,
  hotspotLine,
  overlapReport,
  overlapSummary,
  pieceKind,
} from "./checks/overlap/report";
export type { Hotspot, KindTotal, OverlapOptions, OverlapReport } from "./checks/overlap/report";
export { hotspotPicture } from "./checks/overlap/picture";
export type {
  CheckCode,
  CheckInput,
  CheckReport,
  Finding,
  FindingCluster,
  FindingPiece,
  FindingsDiff,
  Hit,
  ObjectPlan,
  PlanBoundary,
  PlanCell,
  PlanFacts,
  PlanObject,
  PlanPassage,
  PieceIntent,
  PieceRole,
  DeclarationReport,
  SceneCheck,
  Severity,
} from "./checks/index";
