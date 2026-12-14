/**
 * What every verify check reads: the plan-wide inputs (`VerifyCtx`, built once by `createVerifyCtx`) and the one
 * writer of diagnostics (`VerifyReport`). A check never writes the context; what it finds for a later check is returned
 * and passed on by verify.ts (see the table there).
 */
import type {
  CompileDiagnostic,
  OrientationCalibration,
  PaletteCatalog,
  Placement,
  PlacementSet,
} from "../../contracts/compiler";
import type { PieceGroup } from "../../arrange/piece";
import { loadOrientation } from "../../palette/load";
import { worldTurn } from "../geometry";
import type { LevelId } from "../../contracts/plan";
import type {
  ResolvedArrangement,
  ResolvedFeature,
  ResolvedLevel,
  ResolvedPlan,
} from "../../contracts/resolved";
import { createPlanRoles, type PlanRoles } from "../../palette/planRoles";
import { FLOOR_FAMILY, roleFamily } from "../../palette/roles";
import { generatorProfile, type GeneratorProfile } from "../../plan/generator";
import type { LevelGrid } from "../../resolve/levelGrid";
import type { WallFaces } from "../../resolve/wallFaces";
import { BuildFacts, type LevelFacts } from "../buildFacts";
import type { VerifyOptions } from "./options";

/** A diagnostic as a check writes it (the stage is added by the report). */
export type Diag = Omit<CompileDiagnostic, "stage">;

/** The diagnostics in the order the checks emit them, and the number of repairs made. */
export class VerifyReport {
  readonly diagnostics: CompileDiagnostic[] = [];
  repairs = 0;

  add(d: Diag): void {
    this.diagnostics.push({ ...d, stage: "verify" });
  }
}

/** The walls of one level as realize builds them. */
export interface LevelWalls {
  /** Edges a building builds itself (resolve/structureFaces.ts `structureClaims`). */
  readonly claims: LevelFacts["claims"];
  /** Every wall and opening edge with its host, mass cell, style, theme and span (resolve/wallFaces.ts). */
  readonly faces: WallFaces;
}

export interface VerifyCtx {
  readonly resolved: ResolvedPlan;
  /** The build being checked. Repairs (dropped placements, nudged props) write it; nothing else does. */
  readonly set: PlacementSet;
  readonly opts: VerifyOptions;
  readonly profile: GeneratorProfile;
  /** What realize built from (compile/buildFacts.ts): `grids`, `walls` and `resolveRole` read it. */
  readonly facts: BuildFacts;
  /** Apply safe repairs (VerifyOptions.repair). */
  readonly repair: boolean;
  /** The resolved levels the build places (in resolved order). */
  readonly levels: readonly ResolvedLevel[];
  readonly levelOf: ReadonlyMap<LevelId, ResolvedLevel>;
  readonly grids: ReadonlyMap<LevelId, LevelGrid>;
  /** The wall check and the wall-style note read the same faces. */
  readonly walls: ReadonlyMap<LevelId, LevelWalls>;
  /** What realize built a role from (palette/planRoles.ts: the plan's generator, theme fallback, default theme). */
  readonly resolveRole: PlanRoles["resolve"];
  /** `role_missing` diagnostics realize already wrote, as "level|element|role". */
  readonly reportedMissing: ReadonlySet<string>;
  /** Levels realize reported a missing floor.* role on: their missing floors are warnings, not errors. */
  readonly floorRoleMissing: ReadonlySet<string>;
  readonly report: VerifyReport;
  /**
   * A placement's world turn (game degrees, rotSense applied): the one realize placed it with (RealizedSet.turns), else,
   * for a set realize did not make or a placement added after it, its rotation read with the bundled calibration.
   */
  turnOf(p: Placement): number;
  /** The resolved feature a placement belongs to (by level and element id). */
  featureOf(levelId: LevelId, elementId: string | undefined): ResolvedFeature | undefined;
  /** Generator 5: the arrangement instance a placement belongs to (by level and element id). */
  arrangementOf(levelId: LevelId, elementId: string | undefined): ResolvedArrangement | undefined;
}

/**
 * A placement set, with what realize built it from when realize made it (compile/buildFacts.ts) and the world turn it
 * placed each piece with (RealizedSet.turns).
 */
export type VerifiedSet = PlacementSet & {
  readonly facts?: BuildFacts;
  readonly turns?: ReadonlyMap<Placement, number>;
  /** Generator 8: the group each arrangement piece was laid in (RealizedSet.groups; the joint checks read it). */
  readonly groups?: ReadonlyMap<Placement, PieceGroup>;
  /** Generator 8: the thing each grouped piece belongs to as a whole (RealizedSet.wholes; the joint checks read it). */
  readonly wholes?: ReadonlyMap<Placement, { readonly id: string }>;
  /** Generator 8: where each assembly piece stands in its placement's own frame (RealizedSet.laidAt). */
  readonly laidAt?: ReadonlyMap<Placement, { readonly x: number; readonly y: number; readonly z: number }>;
};

/**
 * The facts verify judges by: the ones realize built the set from (same role answers, grids and faces), or, for a set
 * realize did not make for this resolved plan, the same facts made from `palettes`.
 */
export function factsFor(
  resolved: ResolvedPlan,
  set: VerifiedSet,
  palettes: PaletteCatalog,
  profile: GeneratorProfile,
): BuildFacts {
  if (set.facts && set.facts.resolved === resolved) return set.facts;
  return new BuildFacts(resolved, createPlanRoles(palettes, resolved.generator), profile);
}

export function createVerifyCtx(
  resolved: ResolvedPlan,
  set: VerifiedSet,
  palettes: PaletteCatalog,
  opts: VerifyOptions,
): VerifyCtx {
  const profile = generatorProfile(resolved);
  const facts = factsFor(resolved, set, palettes, profile);
  const levels = resolved.levels.filter((l) => set.levels.some((s) => s.levelId === l.id));
  const grids = new Map(levels.map((l) => [l.id, facts.of(l).grid]));
  const walls = new Map(
    levels.map((l) => {
      const { claims, faces } = facts.of(l);
      return [l.id, { claims, faces }] as const;
    }),
  );
  const featureById = new Map<string, ResolvedFeature>();
  for (const l of levels) for (const f of l.features) featureById.set(`${l.id}|${f.id}`, f);
  const arrangementById = new Map<string, ResolvedArrangement>();
  if (profile.arrangements)
    for (const l of levels) for (const a of l.arrangements ?? []) arrangementById.set(`${l.id}|${a.id}`, a);
  const missing = set.diagnostics.filter((d) => d.code === "role_missing");
  // read once per build, only for placements realize did not turn (a schema parse is not free)
  let fallback: OrientationCalibration | undefined;
  const turnOf = (p: Placement): number =>
    set.turns?.get(p) ?? worldTurn(p.rot, (fallback ??= loadOrientation().orientation));
  return {
    resolved,
    set,
    opts,
    profile,
    facts,
    repair: opts.repair ?? true,
    levels,
    levelOf: new Map(levels.map((l) => [l.id, l])),
    grids,
    walls,
    resolveRole: (theme, role, filter) => facts.roles.resolve(theme, role, filter),
    reportedMissing: new Set(missing.map((d) => `${d.levelId ?? ""}|${d.elementId ?? ""}|${d.role ?? ""}`)),
    floorRoleMissing: new Set(
      missing.filter((d) => roleFamily(d.role ?? "") === FLOOR_FAMILY).map((d) => d.levelId ?? ""),
    ),
    report: new VerifyReport(),
    turnOf,
    featureOf: (levelId, elementId) => featureById.get(`${levelId}|${elementId ?? ""}`),
    arrangementOf: (levelId, elementId) => arrangementById.get(`${levelId}|${elementId ?? ""}`),
  };
}
