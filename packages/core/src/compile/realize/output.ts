/**
 * Realize, output: the realized set's shape, and the last steps of a level and of the build.
 * Reads: a level's placements and box (finishLevel); the collected levels, diagnostics and substitutions
 * (finishRealize). Writes: the output accumulator; finishRealize adds the substitution diagnostics and returns the set.
 */
import type {
  Box3,
  CustomPieceReport,
  PlacedAsset,
  Placement,
  PlacementRole,
  PlacementSet,
} from "../../contracts/compiler";
import type { LevelId } from "../../contracts/plan";
import type { ResolvedPlan } from "../../contracts/resolved";
import { storeyLevelOf } from "../../objects/siteIds";
import { waterRangeOf } from "../../resolve/level/waterSurface";
import type { ResolvedVariant } from "../../palette/resolve";
import { MARKER_ROLE } from "../../palette/roles";
import type { BuildFacts } from "../buildFacts";
import { finiteBox, growBox } from "../geometry";
import type { BundleSubstitution, LaidAt, PieceGroup, RealizeCtx, Whole } from "./context";
import type { RealizeLevel } from "./level";
import type { GridMoves } from "./tileGrid";

export const ROLE_ORDER: readonly PlacementRole[] = [
  "floor",
  "fill",
  "wall",
  "wall_post",
  "opening",
  "link",
  "feature",
  "ledge",
  "marker",
];

/** PlacementSet plus what the chunk/bundle stage needs (structurally a PlacementSet). */
export interface RealizedSet extends PlacementSet {
  /** Always present on a realized set (the contract's field is optional for sets built elsewhere). */
  placed: Map<Placement, PlacedAsset>;
  /**
   * Each placement's world turn as realize placed it (game degrees, the build's rotSense applied: RealizeCtx.turns).
   * Inside core only: the contract's PlacedAsset has no field for it, so it travels beside `placed`.
   */
  turns: ReadonlyMap<Placement, number>;
  /** What each custom feature's hint became (RealizeCtx.customPieces); the estimate hands it to compile_preview. */
  customPieces: readonly CustomPieceReport[];
  /** Generator 8: the group each arrangement piece was laid in, by placement (RealizeCtx.groups). */
  groups: ReadonlyMap<Placement, PieceGroup>;
  /** Generator 8: the thing each grouped piece belongs to as a whole, by placement (RealizeCtx.wholes). */
  wholes?: ReadonlyMap<Placement, Whole>;
  /** Generator 8: where each assembly piece stands in its placement's own frame, as resolve laid it (RealizeCtx.laidAt). */
  laidAt?: ReadonlyMap<Placement, LaidAt>;
  /** Generator 8: what the grid net moved (realize/tileGrid.ts); all zero before. */
  gridMoves: Readonly<GridMoves>;
  /** Generator 8: the tiles the grid net moved, by the realize stage that emitted them (RealizeCtx.gridStages). */
  gridStages: ReadonlyMap<string, number>;
  /** What realize built from (role answers, per-level grids, faces, claims): verify judges by the same (buildFacts.ts). */
  facts: BuildFacts;
  substitutions: BundleSubstitution[];
  assetSource: "install" | "builtin";
  /** Alignment marker asset (marker.alignment), null when the palettes have none. */
  marker: { uuid: string; geom: ResolvedVariant["geom"] } | null;
  levelInfo: Array<{
    levelId: LevelId;
    elevation: number;
    bounds: Box3;
    cellBounds: { x: number; y: number; w: number; h: number };
    /** Intended water surface (absolute tiles), when the level has water (ResolvedLevel.waterLevel). */
    waterLevel?: number;
    /** Range the surface may be set in: a quarter above the highest bed to a quarter below the lowest bank (absolute tiles). */
    waterRange?: [number, number];
  }>;
  resolvedHash: string;
}

/** What the levels hand on to the finished set, in level order. */
export interface RealizeOutput {
  readonly levels: PlacementSet["levels"];
  readonly levelInfo: RealizedSet["levelInfo"];
  /** World box of every level. */
  readonly allBox: Box3;
}

/** Drops omitted layers, sorts the level's placements into their deterministic order and records the level. */
export function finishLevel(lv: RealizeLevel, out: RealizeOutput): void {
  const { L, levelBox, elev } = lv;
  const { opts } = lv.ctx;
  const { levels: outLevels, levelInfo, allBox } = out;
  const drop = new Set(opts.omitLayers ?? []);
  const kept = lv.placements.filter((p) => p.layer === undefined || !drop.has(p.layer));

  // deterministic order: role, then source cell (y, x), then emission order
  const order = new Map(ROLE_ORDER.map((r, i) => [r, i]));
  const indexed = kept.map((p, i) => ({ p, i }));
  indexed.sort(
    (a, b) =>
      (order.get(a.p.role) ?? 99) - (order.get(b.p.role) ?? 99) ||
      (a.p.source.cell?.[1] ?? 0) - (b.p.source.cell?.[1] ?? 0) ||
      (a.p.source.cell?.[0] ?? 0) - (b.p.source.cell?.[0] ?? 0) ||
      a.i - b.i,
  );
  outLevels.push({ levelId: L.id, placements: indexed.map((x) => x.p) });
  growBox(allBox, levelBox);
  levelInfo.push({
    levelId: L.id,
    elevation: elev,
    bounds: finiteBox(levelBox),
    cellBounds: { ...L.bounds },
    ...(L.waterLevel !== undefined
      ? { waterLevel: L.waterLevel, waterRange: L.waterRange ?? waterRangeOf(L) }
      : {}),
  });
}

/**
 * Generator 8 (`storeyLevels`): every piece a plan level's building lays for its storey n ≥ 1 (its paste layer
 * "storey:<n>", counted across the building's volumes: resolve/structureFaces.ts storeyLayer) moves to that plan level's
 * storey level `<level>~s<n>` when that level holds the building's storey, after the level's own pieces, in their order:
 * a storey's walls, windows, seams and details are its level's, with the floor it lays. A piece is a building's by its
 * id ("<building>~...") or, a detail recipe's, by the building it dresses. Places are absolute: nothing moves.
 */
function rehomeStoreys(levels: PlacementSet["levels"], resolved: ResolvedPlan): void {
  const byId = new Map(levels.map((l) => [l.levelId, l]));
  // the storey level holding each building's storey n of each plan level ("<level>|<n>|<building>")
  const holding = new Map<string, string>();
  for (const L of resolved.levels) {
    const at = storeyLevelOf(L.id);
    if (at === null) continue;
    for (const a of L.areas)
      if (a.building !== undefined) holding.set(`${at.planLevel}|${String(at.storey)}|${a.building}`, L.id);
  }
  for (const l of levels) {
    if (storeyLevelOf(l.levelId) !== null) continue;
    const L = resolved.levels.find((q) => q.id === l.levelId);
    const hostOf = new Map((L?.arrangements ?? []).map((a) => [a.id, a.host]));
    const stay: typeof l.placements = [];
    for (const p of l.placements) {
      const n = /^storey:(\d+)$/.exec(p.layer ?? "")?.[1];
      const el = p.source.elementId ?? "";
      const building = hostOf.get(el) ?? el.split("~")[0] ?? "";
      const id = n !== undefined && n !== "0" ? holding.get(`${l.levelId}|${n}|${building}`) : undefined;
      const to = id !== undefined ? byId.get(id) : undefined;
      if (to !== undefined) to.placements.push(p);
      else stay.push(p);
    }
    l.placements.splice(0, l.placements.length, ...stay);
  }
  // what a storey level lays itself (its floor, rooms, furniture, ladder up) is pasted with its storey too, so a
  // picture's slice of storey n holds the storey's own floor and things and none of a storey over it (after the grid
  // net, which reads layers: nothing moves)
  for (const l of levels) {
    const at = storeyLevelOf(l.levelId);
    if (at === null) continue;
    for (const p of l.placements) p.layer ??= `storey:${String(at.storey)}`;
  }
}

/** The alignment marker, the statistics and the substitution diagnostics: the finished set. */
export function finishRealize(ctx: RealizeCtx, out: RealizeOutput): RealizedSet {
  const {
    resolved,
    palettes,
    defaultTheme,
    lookup,
    addDiag,
    diag,
    subs,
    placed,
    turns,
    facts,
    customPieces,
    groups,
    wholes,
    laidAt,
    gridMoves,
    gridStages,
  } = ctx;
  const { levels: outLevels, levelInfo, allBox } = out;
  // generator 8 (`storeyLevels`): a building's pieces of storey n are pasted with its storey level's
  if (ctx.profile.storeyLevels) rehomeStoreys(outLevels, resolved);
  // alignment marker asset
  const mres = lookup(resolved.levels[0]?.id ?? "", defaultTheme, [MARKER_ROLE], undefined, true);
  const mv = mres?.variants[0];

  const byRole = Object.fromEntries(ROLE_ORDER.map((r) => [r, 0])) as Record<PlacementRole, number>;
  const assets = new Set<string>();
  let total = 0;
  for (const l of outLevels) {
    for (const p of l.placements) {
      byRole[p.role]++;
      assets.add(p.asset);
      total++;
    }
  }
  for (const s of subs.values()) {
    addDiag(
      {
        severity: s.used ? "info" : "warning",
        code: s.used ? "asset_substituted" : "asset_unknown",
        message: s.used
          ? `"${s.wanted.name ?? s.wanted.uuid}" is not available in your TaleSpire; "${s.used.name ?? s.used.uuid}" used instead`
          : `"${s.wanted.name ?? s.wanted.uuid}" is not available in your TaleSpire and has no substitute`,
        role: s.role,
      },
      s.count,
    );
  }
  const diagnostics = [...diag.values()];
  return {
    planId: resolved.planId,
    planVersion: resolved.planVersion,
    levels: outLevels,
    bounds: finiteBox(allBox),
    diagnostics,
    stats: { byRole, total, distinctAssets: assets.size },
    placed,
    turns,
    customPieces,
    groups,
    wholes,
    laidAt,
    gridMoves,
    gridStages,
    facts,
    substitutions: [...subs.values()],
    assetSource:
      palettes.availability.status("00000000-0000-0000-0000-000000000000") === null ? "builtin" : "install",
    marker: mv ? { uuid: mv.uuid, geom: mv.geom } : null,
    levelInfo,
    resolvedHash: resolved.hash,
  };
}
