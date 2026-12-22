/**
 * Palettes (WP3): load + merge (bundled defaults and user overrides), role resolution with the curated fallback
 * chain, and the orientation calibration data. Pure TypeScript: no electron, DOM or node:* imports here.
 */
export {
  applyOverride,
  buildPaletteCatalog,
  bundledPalettes,
  loadOrientation,
  loadPalettes,
  mergePalettes,
} from "./load";
export type { PaletteLoadIssue } from "./load";
export { GENERIC_THEME, createRoleResolver, footprintFromGeom, resolveRole, themeChain } from "./resolve";
export type {
  ResolveOutcome,
  ResolvePalettes,
  ResolvedVariant,
  RoleResolution,
  Substitution,
  VariantFilter,
} from "./resolve";
export { JOINING_PIECES } from "./auto";
export { palettesOf, takesRelatives } from "./relatives";
export { resolvePalettesData, resolvePalettesFromData } from "./transfer";
export type { ResolvePalettesData } from "./transfer";
export {
  facingSchema,
  geomSchema,
  orientationSchema,
  paletteOverrideSchema,
  paletteSchema,
  parseOrientation,
  parsePalette,
  parsePaletteOverride,
  roleSchema,
  variantSchema,
} from "./schema";
export type { ParseResult } from "./schema";
export { BUNDLED_ORIENTATION, BUNDLED_PALETTES } from "./bundled";
export { createPaletteView, paletteView } from "./view";
/** The alignment pillar's role (the app asks whether a split build's slabs carry it: shared/pasteRegister.ts). */
export { MARKER_ROLE, roleFamily } from "./roles";
export type { PaletteView, PieceSizeFn, RoomPieceFn, StallFormsFn } from "./view";
export { TRAITS, TRAIT_IDS, borrowRisk, fitsShape, hasTrait, measurePiece, traitsOf } from "./traits";
export type { BorrowRisk, MeasureId, MeasureRange, PieceMeasures, TraitId, TraitShape } from "./traits";
export { pickFromPool, traitPool, traitQueryKey } from "./traitPools";
export type { TraitPiece, TraitPool, TraitQuery } from "./traitPools";
export { REST_ROLE_PREFIXES, measuredRest, restHeight, restPieces, restTop } from "./restSurface";
export type { RestPiece } from "./restSurface";
export {
  HANG_ROLE_PREFIXES,
  gridCellAt,
  hangGridOf,
  hangPieces,
  parseRestGrid,
  restGridOf,
  restSpot,
} from "./restGrid";
export type { RestGrid, RestSpot } from "./restGrid";
export { COVER_ROLE_PREFIXES, FLOOR_HOLE, coverPieces, floorHoleOf, leavesFloorHole } from "./topCover";
export { LINE_ROLE_PREFIXES, axisPitch, linePieces, pieceAxis } from "./lineAxis";
export { measuredPairGap, measuredShape, measuredSilhouette, solidAcross } from "./pieceShape";
export type { PlacedPiece } from "./pieceShape";
export { capJoint, courseFits, jointBetween, kitName, kitOf, measuredKit } from "./kits";
export type { CourseShape, RunEnd } from "./kits";
export type { PieceAxis } from "./lineAxis";
export {
  CURVE_COURSE_PROUD,
  JOINT_FIT_PROUD,
  JOINT_SHAPES,
  fitAllowed,
  MEASURED_FRONT_SURE,
  MEASURED_SIZE_TOLERANCE,
  TABLE_HASH_PREFIX,
  checkTableHash,
  fitsMeasured,
  measuredEntry,
  palettePieces,
  staleMeasured,
  tableBodyHash,
} from "./measured";
export type {
  JointShapeName,
  Measured,
  MeasuredAxis,
  MeasuredCollider,
  MeasuredEnd,
  MeasuredGrid,
  MeasuredHole,
  MeasuredJointFit,
  MeasuredKit,
  MeasuredOutline,
  MeasuredRest,
  MeasuredShape,
  MeasuredSide,
  MeasuredSilhouette,
  PalettePiece,
} from "./measured";
export { SILHOUETTE_GAP, parseSilhouette, silhouetteGap, silhouetteText } from "./silhouette";
export type { PairGap, PlacedSilhouette, Silhouette, SilhouettePose } from "./silhouette";
export { coveredStallForms, stallParts } from "./stallParts";
export type { RoleProbe, StallParts } from "./stallParts";
