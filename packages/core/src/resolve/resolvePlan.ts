/**
 * resolvePlan (architecture §2.4–§2.7): MapPlan → ResolvedPlan, the single geometric source of truth for the 2D
 * view and the slab compiler. Pure and deterministic: the same plan and palettes give byte-identical canonical JSON.
 */
import type { LevelId, MapPlan, PlanIssue, ThemeId } from "../contracts/plan";
import { asOneBuild } from "../util/build";
import { generatorProfile } from "../plan/generator";
import { builtLevelIn, inStoreyWords, storeyLevelOf, storeyNames } from "../objects/siteIds";
import { LEAST_LEVEL_GAP, LEVEL_GAP_WORDS } from "../plan/levels";
import { addStoreyLevels } from "./building/storeys";
import { storeyBuildingAt } from "./levelGrid";
import { linkGeometry, linkKindInfo } from "../plan/links";
import type { ResolvedLevel, ResolvedLink, ResolvedPlan } from "../contracts/resolved";
import { CELL, CELL_FLAG } from "../contracts/resolved";
import { canonicalJson } from "../util/canonical";
import { h64hex } from "../util/hash";
import { runDetail, runPhase1, runPhase2 } from "./level";
import { detailBudgets } from "./recipes/budget";
import { linkFloorOpenings } from "./level/floorOpenings";
import type { ResolveGrid } from "./level/grid";
import { toResolved } from "./level/output";
import { capWaterUnderOtherFloors } from "./level/waterSurface";
import { planObjectSpecs, resolvePlanObjects } from "./objects";
import { ResolveLevelState } from "./level/state";
import { type RoomShare, laidDetail, recordRoomDetail, roomCosts, roomShares } from "./roomDetail";
import { type ThemeDefaults, themeDefaults as themeDefaultsOf } from "./themes";
import type { ResolvePalettes } from "../palette/resolve";
import { resolveView } from "../palette/view";

export interface ResolveOptions {
  /** Restrict the output to these levels (all levels are still resolved, because links span levels). */
  levels?: LevelId[];
  /** Version number recorded in ResolvedPlan.planVersion (default 0). */
  planVersion?: number;
  /**
   * The board's water plane (absolute tiles) where the plan's own water does not set it: a moored vessel's waterline
   * (resolve/objectSite.ts). A level with no water of its own and floor under it records it as its water surface, so
   * the detail stage keeps land plants off that floor and the build advises the GM where to raise the water.
   */
  waterPlane?: number;
  /**
   * The water plane is the board's for every level, its own water's too (composed objects float on it: the plan's
   * water an object floats in takes its surface from the hull's waterline; resolve/objectSite.ts reports water whose
   * beds would stand over it).
   */
  waterPlaneEverywhere?: boolean;
  /**
   * The cells composed objects' hulls stand in, by level id, each cell ("x,y") with its object's id
   * (resolve/objectSite.ts `objectGround`): the level's own passes keep out of them (ResolveGrid.objectAt).
   */
  objectGround?: ReadonlyMap<LevelId, ReadonlyMap<string, string>>;
  /**
   * False: resolve the plan as it is, without the storey stage (generator 8, `storeyLevels`: the stage's own two
   * resolves, resolve/building/storeys.ts).
   */
  storeys?: boolean;
  /**
   * The storey stage's first pass: the levels as phase 1 leaves them (areas, terrain, structures, openings; no links,
   * features or detail), unsorted and unhashed. Internal.
   */
  phase1Only?: boolean;
  /**
   * Generator 8 (`roomDetailShare`): the plan is over its interior budget, and this is each generated room's share, from
   * the resolve that measured them (resolve/roomDetail.ts). Internal.
   */
  roomDetail?: ReadonlyMap<string, RoomShare>;
}

/**
 * Resolves `plan` against `palettes`: the palettes it is compiled with (bundled, user files, game availability), so
 * the 2D preview, the agent's views and checks, and the build all describe the same map. What the resolver asks of
 * them (piece sizes, room pieces, covered-stall forms, floor tile sizes) depends on the plan's generator
 * (palette/view.ts `resolveView`). A caller that means the bundled palettes alone passes `bundledPalettes()`. One build
 * (util/build.ts asOneBuild: what it keeps as scratch is released when it ends).
 */
export function resolvePlan(
  plan: MapPlan,
  palettes: ResolvePalettes,
  opts: ResolveOptions = {},
): ResolvedPlan {
  return asOneBuild(() => resolveAll(plan, palettes, opts));
}

function resolveAll(plan: MapPlan, palettes: ResolvePalettes, opts: ResolveOptions): ResolvedPlan {
  const profile = generatorProfile(plan);
  // step 0, generator 7: the level's composed objects are placed as sites (resolve/objects.ts); the site stage resolves
  // the plan without them, with their decks and rooms added, and places their pieces
  if (profile.composedObjects) {
    const specs = planObjectSpecs(plan);
    if (specs.length > 0) return resolvePlanObjects(plan, specs, palettes, opts);
  }
  // step 0b, generator 8 (`storeyLevels`): the buildings' upper storeys as levels of their own (resolve/building/
  // storeys.ts), read from a resolve of the plan without them; the copy with them is what is resolved
  if (profile.storeyLevels && opts.storeys !== false) {
    const plain: ResolveOptions = { ...opts, storeys: false, phase1Only: true };
    delete plain.levels;
    const staged = addStoreyLevels(plan, resolveAll(plan, palettes, plain));
    if (staged !== null)
      return withStoreyIssues(
        plan,
        resolveAll(staged.plan, palettes, { ...opts, storeys: false }),
        staged.issues,
      );
  }
  const issues: PlanIssue[] = [];
  const palette = resolveView(plan, palettes);
  // what each theme defaults to, asked of the palette that supplies it (resolve/themes.ts), once per theme
  const defaults = new Map<ThemeId, ThemeDefaults>();
  const themeDefaults = (theme: ThemeId): ThemeDefaults => {
    let td = defaults.get(theme);
    if (!td) {
      td = themeDefaultsOf(theme, palette, profile);
      defaults.set(theme, td);
    }
    return td;
  };
  // what the levels decide about the map's complex of rooms, in plan order (resolve/level/deadEnds.ts)
  const complex = { plainDeadEnds: 0 };
  const works: ResolveLevelState[] = plan.levels.map((lv, levelIndex) => {
    const objectGround = opts.objectGround?.get(lv.id);
    return new ResolveLevelState({
      plan,
      levelIndex,
      themeDefaults,
      issues,
      palette,
      complex,
      ...(objectGround !== undefined ? { objectGround } : {}),
      ...(opts.roomDetail !== undefined ? { roomDetail: opts.roomDetail } : {}),
    });
  });
  const byId = new Map<string, ResolveGrid>();
  for (const { grid } of works) if (!byId.has(grid.level.id)) byId.set(grid.level.id, grid);

  for (const w of works) runPhase1(w);
  // (the storey stage reads the buildings as phase 1 lays them: their pads, ground rooms, openings and storeys)
  if (opts.phase1Only === true)
    return {
      planId: plan.id,
      planVersion: 0,
      generator: plan.generator,
      levels: works.map(toResolved),
      links: [],
      issues,
      hash: "",
    };
  // each level's ceiling: the next level up, whose floor cells are laid now (dressing asks it in phase 2); generator 8
  // (`ceilingPerCell`): the level over each cell, of every level (ResolveGrid.headroomAt)
  const byElev = [...works].sort((a, b) => a.grid.level.elevation - b.grid.level.elevation);
  const grids = works.map((w) => w.grid);
  for (const w of works) {
    w.grid.above = byElev.find((o) => o.grid.level.elevation > w.grid.level.elevation)?.grid ?? null;
    w.grid.levels = grids;
  }
  const links = resolveLinks(plan, byId, issues);
  // floor openings look into the next level down (rubble heaps and checks happen on both sides)
  linkFloorOpenings(works);
  for (const w of works) runPhase2(w);
  // generator 8 (`roomDetailShare`): the rooms the resolver made of buildings, as furnished in full, against the map's
  // interior budget; over it the plan is resolved again with each room's share (resolve/roomDetail.ts)
  if (profile.roomDetailShare && opts.roomDetail === undefined) {
    const shares = roomShares(roomCosts(plan, works), profile.interiorBudget ?? Infinity);
    if (shares !== null) return resolveAll(plan, palettes, { ...opts, roomDetail: shares });
  }

  const finished = works.map((w, i) => ({ r: toResolved(w), i }));
  if (profile.roomDetailShare)
    for (const { r, i } of finished)
      recordRoomDetail(r, laidDetail(works[i]?.features.roomPieces ?? new Map(), opts.roomDetail));
  const plane = opts.waterPlane;
  if (plane !== undefined)
    for (const { r } of finished)
      if (r.waterLevel === undefined ? floorUnder(r, plane) : opts.waterPlaneEverywhere === true) {
        r.waterLevel = plane;
        r.waterRange = [plane, plane];
      }
  // step 11: detail recipes, each level within its share of the map's detail budget; a building's storey level takes
  // none (generator 8: its walls' trims are its plan level's, laid with the shell and pasted with their storey)
  const detailed = finished.filter((x) => storeyLevelOf(x.r.id) === null);
  const budgets = detailBudgets(
    detailed.map((x) => x.r),
    profile.detailBudget,
  );
  for (const { r, i } of detailed) {
    const w = works[i];
    if (w) runDetail(w, r, budgets.get(r.id) ?? 0);
  }
  const levels = finished.sort((a, b) => a.r.elevation - b.r.elevation || a.i - b.i).map((x) => x.r);
  // generator 5: the board's one water plane stays under the dry floors of other levels inside the water
  if (profile.waterUnderFloors) capWaterUnderOtherFloors(levels, issues);

  // what a building's storey level says is said on its plan level, the storey named (objects/siteIds.ts inStoreyWords)
  const names = storeyNames({ levels, links });
  const said = issues.map((is) => inStoreyWords(is, names, storeyBuildingAt({ levels })));
  // (a level asked for keeps the levels built for it: objects/siteIds.ts builtLevelIn)
  const keep = opts.levels ? new Set(opts.levels) : null;
  const out: ResolvedPlan = {
    planId: plan.id,
    planVersion: opts.planVersion ?? 0,
    generator: plan.generator,
    levels: keep ? levels.filter((l) => builtLevelIn(l.id, keep)) : levels,
    links: keep
      ? links.filter((l) => builtLevelIn(l.fromLevel, keep) || builtLevelIn(l.toLevel, keep))
      : links,
    issues: keep ? said.filter((is) => is.levelId === undefined || keep.has(is.levelId)) : said,
    hash: "",
  };
  out.hash = resolvedHash(out);
  return out;
}

/**
 * A plan resolved with its storey levels, in the plan's own terms: the stage's issues joined to the resolve's, and a
 * path into a storey level (an index past the plan's levels) pointed at the plan level the storey folds into.
 */
function withStoreyIssues(plan: MapPlan, r: ResolvedPlan, stage: readonly PlanIssue[]): ResolvedPlan {
  const issues = [...r.issues, ...stage].map((is): PlanIssue => {
    // a path past the plan's own levels or links (a storey level, a generated ladder): the building's own path in the
    // plan (the issue is already said on its plan level, about its building), else its plan level's
    const m = is.path === undefined ? null : /^\/(levels|links)\/(\d+)/.exec(is.path);
    if (m === null) return is;
    const k = Number(m[2]);
    if (k < (m[1] === "levels" ? plan.levels : plan.links).length) return is;
    const pi = plan.levels.findIndex((l) => l.id === is.levelId);
    const si = plan.levels[pi]?.structures?.findIndex((s) => s.id === is.elementId) ?? -1;
    const out: PlanIssue = { ...is };
    if (pi >= 0)
      out.path = si >= 0 ? `/levels/${String(pi)}/structures/${String(si)}` : `/levels/${String(pi)}`;
    else delete out.path;
    return out;
  });
  const out: ResolvedPlan = { ...r, issues, hash: "" };
  out.hash = resolvedHash(out);
  return out;
}

/** Whether any floor of the level lies under the absolute height `plane`. */
function floorUnder(L: ResolvedLevel, plane: number): boolean {
  for (let i = 0; i < L.cells.state.length; i++)
    if (
      L.cells.state[i] === CELL.OPEN &&
      ((L.cells.flags[i] ?? 0) & CELL_FLAG.NO_FLOOR) === 0 &&
      L.elevation + (L.cells.height[i] ?? 0) / 4 + 0.5 < plane - 1e-6
    )
      return true;
  return false;
}

/** FNV-1a 64 of the canonical JSON of the resolved plan without its hash field. */
export function resolvedHash(r: ResolvedPlan): string {
  return h64hex(canonicalJson({ ...r, hash: undefined }));
}

/** Canonical bytes of a resolved plan (what determinism tests compare). */
export function canonicalResolved(r: ResolvedPlan): string {
  return canonicalJson(r);
}

function resolveLinks(plan: MapPlan, byId: Map<string, ResolveGrid>, issues: PlanIssue[]): ResolvedLink[] {
  const out: ResolvedLink[] = [];
  plan.links.forEach((link, k) => {
    const path = `/links/${k}`;
    const push = (is: Omit<PlanIssue, "path" | "elementId">): void => {
      issues.push({ ...is, path, elementId: link.id });
    };
    const lo = byId.get(link.from.level);
    const up = byId.get(link.to.level);
    if (!lo || !up) {
      push({
        severity: "error",
        code: "ref_unknown",
        message: `link "${link.id}" names unknown level ${!lo ? link.from.level : link.to.level}`,
        hint: `levels: ${plan.levels.map((l) => l.id).join(", ")}`,
      });
      return;
    }
    // the elevation difference, or a generated link's own floor-to-floor rise (plan/links.ts registerLinkShape): every
    // word said about the link reads this one
    const geo = linkGeometry(link, lo.level.elevation, up.level.elevation);
    const rise = geo.rise;
    if (rise <= 0) {
      push({
        severity: "error",
        code: "link_mismatch",
        message: `link "${link.id}" (${link.kind}) goes from ${lo.level.id} (elev ${lo.level.elevation}) to ${up.level.id} (elev ${up.level.elevation}); rise must be > 0`,
        hint: "from is the LOWER end: swap from and to",
      });
      return;
    }
    const dir = link.dir ?? "N";
    const kind = linkKindInfo(link.kind);
    if (link.to.at && (link.to.at[0] !== geo.arrival[0] || link.to.at[1] !== geo.arrival[1])) {
      push({
        severity: "error",
        code: "link_mismatch",
        message: `${link.kind} from ${lo.level.id} ${link.from.at[0]},${link.from.at[1]} dir ${dir} rise ${rise} arrive at ${geo.arrival[0]},${geo.arrival[1]}`,
        hint: `omit to.at or set it to [${geo.arrival[0]},${geo.arrival[1]}]`,
      });
    }
    // lower cells: OPEN, floor, not already a link
    for (const c of geo.lowerCells) {
      const i = lo.idx(c[0], c[1]);
      let why: string | null = null;
      if (i < 0) why = "is outside the level bounds";
      else if (lo.state[i] !== CELL.OPEN) why = lo.state[i] === CELL.SOLID ? "is solid rock" : "is void";
      else if ((lo.flags[i] as number) & CELL_FLAG.NO_FLOOR) why = "has no floor";
      else if ((lo.flags[i] as number) & CELL_FLAG.LINK) why = "is already used by another link";
      if (why) {
        push({
          severity: "error",
          code: "link_blocked",
          message: `${link.kind} "${link.id}" needs ${lo.level.id} cell ${c[0]},${c[1]}, which ${why}`,
          levelId: lo.level.id,
          cell: c,
          hint: !generatorProfile(plan).explainedLinkRuns
            ? `the run covers ${geo.lowerCells.map((p) => `${p[0]},${p[1]}`).join(" ")}; move from.at or change dir`
            : kind.footprint === "run"
              ? `a rise of ${rise} needs a straight run of ${geo.length} cells (1 per tile of rise) from from.at ${link.from.at[0]},${link.from.at[1]} in direction ${dir}: ${geo.lowerCells.map((p) => `${p[0]},${p[1]}`).join(" ")}; it does not fit, so move from.at to where ${geo.length} free floor cells lie in a line, change dir, or ${
                  // generator 8 (`softStoreyHints`): the true minimum between levels (plan/levels.ts), offered only
                  // while the levels stand further apart than it
                  !generatorProfile(plan).softStoreyHints
                    ? "space the levels closer (not under 3.5) or "
                    : rise > LEAST_LEVEL_GAP + 1e-9
                      ? `${LEVEL_GAP_WORDS.closer} or `
                      : ""
                }use a ladder for a short link`
              : `the cells it needs: ${geo.lowerCells.map((p) => `${p[0]},${p[1]}`).join(" ")}; move from.at`,
        });
        break;
      }
    }
    const needFloor = kind.arrival === "floor";
    const badArrival = geo.arrivalCells.find((c) => {
      const ai = up.idx(c[0], c[1]);
      return ai < 0 || up.state[ai] !== CELL.OPEN || (needFloor && !up.isFloor(ai));
    });
    if (kind.arrival !== "none" && badArrival) {
      push({
        severity: "error",
        code: "link_blocked",
        message: `${link.kind} "${link.id}" arrives at ${up.level.id} ${badArrival[0]},${badArrival[1]}, which is not open floor`,
        levelId: up.level.id,
        cell: badArrival,
        hint: `make ${badArrival[0]},${badArrival[1]} on ${up.level.id} part of a room, or move the link`,
      });
    }
    for (const c of geo.lowerCells) {
      const i = lo.idx(c[0], c[1]);
      if (i >= 0) lo.flags[i] = (lo.flags[i] as number) | CELL_FLAG.LINK;
    }
    if (kind.cuts !== null) {
      for (const c of geo.upperCells) {
        const i = up.idx(c[0], c[1]);
        if (i < 0 || up.state[i] !== CELL.OPEN) continue;
        const bits = kind.cuts === "hole" ? CELL_FLAG.NO_FLOOR : CELL_FLAG.NO_FLOOR | CELL_FLAG.STAIRWELL;
        up.flags[i] = (up.flags[i] as number) | bits;
      }
    }
    const fromIdx = lo.idx(link.from.at[0], link.from.at[1]);
    const rl: ResolvedLink = {
      id: link.id,
      kind: link.kind,
      fromLevel: lo.level.id,
      toLevel: up.level.id,
      lowerCells: geo.lowerCells,
      upperCells: geo.upperCells,
      arrival: geo.arrival,
      dir,
      // (the elevation difference, or a generated link's own floor-to-floor rise: plan/links.ts registerLinkShape)
      rise: geo.rise,
      theme: lo.themeAt(fromIdx),
    };
    if (link.label !== undefined) rl.label = link.label;
    out.push(rl);
  });
  return out;
}
