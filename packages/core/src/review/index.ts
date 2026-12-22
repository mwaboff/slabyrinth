/** Design review (advice for the model, never errors): see review.ts. */
export {
  type DesignNote,
  type DesignNoteCode,
  type ReviewOptions,
  type CliffCoverage,
  designReviewDelta,
  designReviewText,
  noteKey,
  reviewDesign,
  substitutionNotes,
} from "./review";
// the quality meter's slab tier: callable on any decoded slab's placements (the calibration hook)
export {
  SLAB_METER,
  boxesOverlap,
  mirrorShare,
  slabMeter,
  stampedGroups,
  type MeterPiece,
  type SlabMeterValues,
} from "./qualitySlab";
export {
  MAP_METER,
  meterPieces,
  qualityLines,
  qualityMeter,
  qualityOfBuild,
  qualityTable,
  qualityValue,
  type QualityOptions,
  type QualityReport,
  type RoomQuality,
} from "./qualityMap";
export {
  QUALITY_METRICS,
  qualityMetric,
  targetText,
  withinTarget,
  type QualityMetric,
  type QualityMetricId,
} from "./qualityMetrics";
export { BRIEF_WORDS, briefCheckLine, briefNotes, briefWords } from "./brief";
export { NATURAL_FEATURES, NATURAL_MATERIALS, REVIEW } from "./thresholds";
export {
  boxFill,
  builtThings,
  components,
  longestInnerStraight,
  longestStraight,
  outline,
  shareOfSpace,
  squareCorners,
} from "./metrics";
