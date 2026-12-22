/** Compile entry points: resolved plan → bundle, plan → bundle (with injected validate/resolve), and the estimate. */
import type {
  ChunkOptions,
  CompileDiagnostic,
  CompileEstimate,
  CompilePlan,
  ExportBundle,
  OrientationCalibration,
  PaletteCatalog,
  SlabCodec,
} from "../contracts/compiler";
import type { LevelId, MapPlan, ValidationResult } from "../contracts/plan";
import type { ResolvedPlan } from "../contracts/resolved";
import { asOneBuild } from "../util/build";
import { palettesOf } from "../palette/relatives";
import { generatorProfile } from "../plan/generator";
import { slabCodec } from "../slab/codec";
import {
  DEFAULT_FILL,
  byPlanLevel,
  chunkAndEncode,
  extentDiagnostic,
  type ChunkEncodeOptions,
} from "./chunk";
import { realize } from "./realize";
import type { RealizedSet } from "./realize/output";
import { verifyBuild, type VerifyOptions } from "./verify/verify";
import { assemblyEstimate } from "./realize/assemblies";
import { pushAll } from "../util/lists";
import { diagnosticsInPlanWords, estimateInPlanWords, objectLevels, planWords } from "../resolve/objects";

/** Compressed bytes per instance used by the estimate (format research §1: real slabs compress to ~3.4 B/asset). */
export const ESTIMATE_BYTES_PER_ASSET = 3.4;

export interface CompileOptions extends ChunkEncodeOptions {
  orientation?: OrientationCalibration;
  seed?: number;
  /** Entry level for the verify stage's reachability check (MapPlan.entryLevel). */
  entryLevelId?: LevelId;
  /** Skip the verify stage (default false). */
  skipVerify?: boolean;
  /** The plan: lets verify reuse the resolver's WalkGraph and skip problems the plan-level pass already reports. */
  plan?: MapPlan;
  /** Paste layers to leave out of the build (Placement.layer), e.g. ["roof"] for a see-inside build. */
  omitLayers?: string[];
  /** Hears the realized set once it is verified (a caller that measures the build reads it here, not by a second build). */
  onRealized?: (set: RealizedSet) => void;
}

interface RealizeVerifyOptions {
  levels?: LevelId[];
  seed?: number;
  orientation?: OrientationCalibration;
  entryLevelId?: LevelId;
  skipVerify?: boolean;
  plan?: MapPlan;
  omitLayers?: string[];
}

/**
 * realize → verify, shared by compile and estimate, as one build (util/build.ts asOneBuild), with the pieces the plan
 * remembers in the palettes (palette/relatives.ts). Verify diagnostics are appended to the set's diagnostics.
 */
function realizeAndVerify(
  resolved: ResolvedPlan,
  palettes: PaletteCatalog,
  opts: RealizeVerifyOptions,
): RealizedSet {
  const pieces = opts.plan ? palettesOf(opts.plan, palettes) : palettes;
  return asOneBuild(() => realizeThenVerify(resolved, pieces, opts));
}

function realizeThenVerify(
  resolved: ResolvedPlan,
  palettes: PaletteCatalog,
  opts: RealizeVerifyOptions,
): RealizedSet {
  const ropts: {
    levels?: LevelId[];
    seed?: number;
    orientation?: OrientationCalibration;
    omitLayers?: string[];
  } = {};
  if (opts.omitLayers) ropts.omitLayers = opts.omitLayers;
  if (opts.levels) ropts.levels = opts.levels;
  if (opts.seed !== undefined) ropts.seed = opts.seed;
  if (opts.orientation) ropts.orientation = opts.orientation;
  const set = realize(resolved, palettes, ropts);
  if (!opts.skipVerify) {
    const vopts: VerifyOptions = {};
    if (opts.entryLevelId) vopts.entryLevelId = opts.entryLevelId;
    if (opts.plan) vopts.plan = opts.plan;
    if (opts.orientation) vopts.flipZ = opts.orientation.flipZ;
    pushAll(set.diagnostics, verifyBuild(resolved, set, palettes, vopts).diagnostics);
  }
  return set;
}

/** realize → verify → chunk → encode → bundle for an already-resolved plan. */
export function compileResolved(
  resolved: ResolvedPlan,
  palettes: PaletteCatalog,
  codec: SlabCodec = slabCodec,
  opts: CompileOptions = {},
): ExportBundle {
  const set = realizeAndVerify(resolved, palettes, opts);
  opts.onRealized?.(set);
  // (an object's pieces travel with the plan level it is written on: resolve/objects.ts objectLevels)
  const bundle = chunkAndEncode(
    set,
    codec,
    opts.plan ? { ...opts, objectLevels: objectLevels(opts.plan) } : opts,
  );
  return opts.plan ? bundleInPlanWords(opts.plan, bundle, resolved) : bundle;
}

/**
 * The boundary where the GM reads a build, for every caller that knows the plan (the app, the CLI, the tools): its
 * diagnostics, paste steps and chunk notes in the plan's own words (a composed object's site-made elements and levels
 * read as the object and named places: resolve/objects.ts planWords).
 */
function bundleInPlanWords(plan: MapPlan, bundle: ExportBundle, resolved: ResolvedPlan): ExportBundle {
  // (what a building's storey level says is said on its plan level, objects or not: objects/siteIds.ts inStoreyWords)
  const diagnostics = diagnosticsInPlanWords(plan, bundle.diagnostics, resolved);
  const words = planWords(plan, resolved);
  if (words === null) return { ...bundle, diagnostics };
  return {
    ...bundle,
    diagnostics,
    instructions: words(bundle.instructions),
    chunks: bundle.chunks.map((c) => ({ ...c, pasteNote: words(c.pasteNote), label: words(c.label) })),
  };
}

export interface CompileDeps {
  /** Given the palettes the plan is compiled with, so both stages decide from the same ones. */
  resolvePlan: (plan: MapPlan, palettes: PaletteCatalog, opts?: { levels?: LevelId[] }) => ResolvedPlan;
  /** Optional: plans with error issues are refused with `plan_invalid`. Given the palettes it is compiled with. */
  validatePlan?: (plan: MapPlan, palettes: PaletteCatalog) => ValidationResult;
  orientation?: OrientationCalibration;
}

/**
 * Builds the contract's `CompilePlan` (validate → resolve → realize → chunk → encode) from WP1/WP2 functions,
 * which are injected so this module does not depend on their implementation status.
 */
export function createCompilePlan(deps: CompileDeps): CompilePlan {
  // (resolve and the rest of the build as one build: util/build.ts asOneBuild)
  return (plan: MapPlan, palettes: PaletteCatalog, codec: SlabCodec, opts?: ChunkOptions): ExportBundle =>
    asOneBuild(() => compilePlanWith(deps, plan, palettes, codec, opts));
}

function compilePlanWith(
  deps: CompileDeps,
  plan: MapPlan,
  palettes: PaletteCatalog,
  codec: SlabCodec,
  opts?: ChunkOptions,
): ExportBundle {
  if (deps.validatePlan) {
    const v = deps.validatePlan(plan, palettes);
    const errors = v.issues.filter((i) => i.severity === "error");
    if (!v.ok || errors.length) {
      const diagnostics: CompileDiagnostic[] = errors.map((i) => {
        const d: CompileDiagnostic = {
          severity: "error",
          code: "plan_invalid",
          stage: "validate",
          message: `${i.code}: ${i.message}${i.hint ? ` (${i.hint})` : ""}`,
        };
        if (i.levelId) d.levelId = i.levelId;
        if (i.elementId) d.elementId = i.elementId;
        return d;
      });
      return {
        planId: plan.id,
        planVersion: 0,
        resolvedHash: "",
        createdAt: new Date().toISOString(),
        chunks: [],
        diagnostics,
        stats: { totalAssets: 0, totalChunks: 0, perLevel: [], droppedPlacements: 0 },
        instructions: "Build refused: the plan has validation errors.",
        assetSource:
          palettes.availability.status("00000000-0000-0000-0000-000000000000") === null
            ? "builtin"
            : "install",
        substitutions: [],
        levelPlacement: [],
      };
    }
  }
  const resolved = deps.resolvePlan(plan, palettes, opts?.levels ? { levels: opts.levels } : {});
  const copts: CompileOptions = { ...(opts ?? {}) };
  if (deps.orientation) copts.orientation = deps.orientation;
  if (plan.entryLevel) copts.entryLevelId = plan.entryLevel;
  copts.plan = plan;
  const bundle = compileResolved(resolved, palettes, codec, copts);
  // (the build's own diagnostics are in the plan's words already: compileResolved was given the plan)
  return {
    ...bundle,
    diagnostics: [
      ...diagnosticsInPlanWords(plan, resolveDiagnostics(resolved), resolved),
      ...bundle.diagnostics,
    ],
  };
}

/**
 * The resolve stage's warnings and errors as build diagnostics (a part of an object built short of what it asked, a
 * feature left out): what a build reports beside its own checks, and since generator 7 (`previewSaysResolve`) what its
 * estimate reports too, so compile_preview is never cleaner than the build; there with each issue's hint (`hints`), so
 * the model reads what to change.
 */
export function resolveDiagnostics(resolved: ResolvedPlan, hints = false): CompileDiagnostic[] {
  return resolved.issues
    .filter((i) => i.severity !== "info")
    .map((i) => {
      const d: CompileDiagnostic = {
        severity: i.severity === "error" ? "error" : "warning",
        code: "plan_invalid",
        stage: "resolve",
        message: `${i.code}: ${i.message}`,
      };
      if (hints && i.hint !== undefined) d.hint = i.hint;
      if (i.levelId) d.levelId = i.levelId;
      if (i.elementId) d.elementId = i.elementId;
      return d;
    });
}

/** Cheap estimate (realize only, no gzip) for the agent's compile_preview tool and the UI badge. */
export function estimate(
  resolved: ResolvedPlan,
  palettes: PaletteCatalog,
  opts: {
    levels?: LevelId[];
    fill?: number;
    orientation?: OrientationCalibration;
    maxCompressedBytes?: number;
    grouping?: ChunkOptions["grouping"];
    levelLayout?: ChunkOptions["levelLayout"];
    sideBySideGap?: number;
    entryLevelId?: LevelId;
    plan?: MapPlan;
  } = {},
): CompileEstimate {
  // the estimate runs the verify stage too, so compile_preview reports build problems to the agent
  const set = realizeAndVerify(resolved, palettes, opts);
  // the same coordinate-range check compile runs (shared code): never more optimistic than compile
  const eopts: Pick<ChunkEncodeOptions, "levels" | "levelLayout" | "sideBySideGap" | "objectLevels"> = {};
  if (opts.levels) eopts.levels = opts.levels;
  if (opts.levelLayout) eopts.levelLayout = opts.levelLayout;
  if (opts.sideBySideGap !== undefined) eopts.sideBySideGap = opts.sideBySideGap;
  if (opts.plan) eopts.objectLevels = objectLevels(opts.plan);
  const overflow = extentDiagnostic(set, slabCodec, eopts);
  if (overflow) set.diagnostics.push(overflow);
  // generator 7 (`previewSaysResolve`): what the resolve stage said of the build, as the build itself reports it
  if (opts.plan && generatorProfile(opts.plan).previewSaysResolve)
    pushAll(set.diagnostics, resolveDiagnostics(resolved, true));
  const budget =
    (opts.fill ?? DEFAULT_FILL) * (opts.maxCompressedBytes ?? slabCodec.limits.maxCompressedBytes);
  // (counted by plan level as the build lays them out: an object's pieces with the level it is written on)
  const perLevel = (opts.plan ? byPlanLevel(set.levels, eopts.objectLevels) : set.levels).map((l) => ({
    levelId: l.levelId,
    assets: l.placements.length,
    estimatedChunks:
      l.placements.length === 0
        ? 0
        : Math.max(1, Math.ceil((l.placements.length * ESTIMATE_BYTES_PER_ASSET) / budget)),
  }));
  // "fewest" (default): every level shares slabs, so the build needs ceil(total / budget) chunks, not one per level.
  const perLevelSum = perLevel.reduce((s, l) => s + l.estimatedChunks, 0);
  const total = set.stats.total;
  const whole = total === 0 ? 0 : Math.max(1, Math.ceil((total * ESTIMATE_BYTES_PER_ASSET) / budget));
  const est: CompileEstimate = {
    perLevel,
    totalAssets: total,
    // compile refuses an overflowing build (0 chunks); so does the estimate
    estimatedChunks: overflow ? 0 : opts.grouping === "per-level" ? perLevelSum : whole,
    // errors first, so a truncated list (compile_preview shows 20) keeps them
    diagnostics: set.diagnostics
      .filter((d) => d.severity !== "info")
      .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1)),
    // what each custom hint became: its own field, so the model sees it without every info note joining the list
    ...(set.customPieces.length > 0 ? { customPieces: [...set.customPieces] } : {}),
  };
  // generator 8: each assembly as built (the pieces the build placed, by placement)
  const placedBy = new Map<string, number>();
  for (const l of set.levels)
    for (const p of l.placements) {
      const el = p.source.elementId;
      if (el !== undefined) placedBy.set(el, (placedBy.get(el) ?? 0) + 1);
    }
  const names = new Map((opts.plan?.assemblies ?? []).map((a) => [a.id, a.name] as const));
  const assemblies = assemblyEstimate(resolved, placedBy, palettes, names);
  if (assemblies) est.assemblies = assemblies;
  // (in the plan's own words for every caller that knows the plan: the tools and the app's badge alike)
  return opts.plan ? estimateInPlanWords(opts.plan, est, resolved) : est;
}
