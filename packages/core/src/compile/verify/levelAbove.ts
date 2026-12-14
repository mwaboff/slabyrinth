/**
 * Anything rising through the floor of the level above: a piece (not a link) of a level whose top passes the elevation
 * of the next level up, under a floor cell of that level. Generator 8 (`ceilingPerCell`): every level stacked higher
 * whose floor over the piece's cell it crosses there, read cell by cell (`checkPerCell`), so a level stacked over part
 * of another, or one whose floors stand at different heights, is measured where it is.
 *
 * Emits `verify_pokes_into_level_above` (warning), one per level, lowest level first (generator 8: one per level and
 * level poked into).
 */
import type { CompileDiagnosticCode } from "../../contracts/compiler";
import { BUILD_CONSTANTS } from "../../contracts/plan";
import type { ResolvedLevel } from "../../contracts/resolved";
import { shell } from "../../gen/pieceFacts";
import type { GeneratorProfile } from "../../plan/generator";
import { areaObject, isObjectBody, objectOf, storeyLevelOf } from "../../objects/siteIds";
import { LEVEL_GAP_WORDS } from "../../plan/levels";
import { floorTopOf, floorUndersideOf, type LevelGrid } from "../../resolve/levelGrid";
import type { VerifyCtx } from "./context";
import type { Solid, SolidIndex } from "./grid";
import { POKE_TOLERANCE } from "./limits";
import { elementRef, round2, solidLabel, uniq } from "./words";
import { maxOf } from "../../util/lists";

/** The codes this file emits (VERIFY_CODES is the union of every check's list). */
export const LEVEL_ABOVE_CODES = [
  "verify_pokes_into_level_above",
] as const satisfies readonly CompileDiagnosticCode[];

/** A storey needs walls, a floor and a tile of air above the walls. */
const STOREY_NEEDS = BUILD_CONSTANTS.wallHeight + BUILD_CONSTANTS.floorThickness + 1;

/** A piece that pokes into a level above, and the underside of that level's floor over its cell. */
interface Poke {
  s: Solid;
  under: number;
}

export function checkLevelAbove(ctx: VerifyCtx, solids: SolidIndex): void {
  if (ctx.profile.ceilingPerCell) {
    checkPerCell(ctx, solids);
    return;
  }
  const byElev = [...ctx.levels].sort((a, b) => a.elevation - b.elevation);
  byElev.forEach((L, i) => {
    const U = byElev[i + 1];
    const gu = U ? ctx.grids.get(U.id) : undefined;
    if (!U || !gu) return;
    const hits: Poke[] = [];
    for (const s of solids.all) {
      if (s.levelId !== L.id || s.role === "link" || s.box.max.y <= U.elevation + POKE_TOLERANCE) continue;
      const pc = solids.toPlan((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2);
      const c = gu.cell(Math.floor(pc.px), Math.floor(pc.py));
      if (!c.floor || ownStorey(ctx, L, U, s, c.area)) continue;
      hits.push({ s, under: U.elevation });
    }
    report(ctx, L, U, hits);
  });
}

/**
 * Generator 8 (`ceilingPerCell`): each piece against every level stacked higher with floor over its own cell whose
 * floor it crosses there, from the underside of what that level builds under its floor (resolve/levelGrid.ts
 * floorUndersideOf: the fill under a raised floor's edge too) to its floor top. A piece wholly above a floor's top
 * stands over it (a vessel's rail over the water beside it), not through it, and a piece is checked against every
 * level, not only the nearest: a storey level's floor never hides the walls and roof rising through the plan level
 * above it.
 */
function checkPerCell(ctx: VerifyCtx, solids: SolidIndex): void {
  const byElev = [...ctx.levels].sort((a, b) => a.elevation - b.elevation);
  const grids = byElev.flatMap((l) => {
    const g = ctx.grids.get(l.id);
    return g ? [g] : [];
  });
  byElev.forEach((L) => {
    const higher = grids.filter((g) => g.level.elevation > L.elevation);
    if (higher.length === 0) return;
    const gl = ctx.grids.get(L.id);
    const into = new Map<LevelGrid, Poke[]>();
    for (const s of solids.all) {
      if (s.levelId !== L.id || s.role === "link") continue;
      const pc = solids.toPlan((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2);
      const x = Math.floor(pc.px);
      const y = Math.floor(pc.py);
      for (const gu of higher) {
        if (!gu.hasFloorAt(x, y)) continue;
        const under = floorUndersideOf(gu, x, y);
        if (s.box.max.y <= under + POKE_TOLERANCE || s.box.min.y >= floorTopOf(gu, x, y) - POKE_TOLERANCE)
          continue;
        if (ownStorey(ctx, L, gu.level, s, gu.cell(x, y).area, gl?.cell(x, y).area ?? 0)) continue;
        const hits = into.get(gu) ?? [];
        hits.push({ s, under });
        into.set(gu, hits);
      }
    }
    // lowest level poked into first
    for (const gu of grids) {
      const hits = into.get(gu);
      if (hits) report(ctx, L, gu.level, hits);
    }
  });
}

/**
 * A hollow shell (a hull's planking, gen/pieceFacts.ts) rises round its OWN object's floors (its decks and rooms,
 * objects/siteIds.ts), not through them; any other floor above it (a bridge, a quay, a building's) it pierces. Every
 * piece of a composed object's body (generator 7: its deck stores, its masts) stands in its own object's storeys the
 * same way (the site stage puts each piece with the level whose floor carries it).
 */
function ownStorey(
  ctx: VerifyCtx,
  L: ResolvedLevel,
  U: ResolvedLevel,
  s: Solid,
  area: number,
  lowerArea = 0,
): boolean {
  // generator 8 (`storeyLevels`): a building's storey level is the building's own floor; its shell's pieces stand round
  // and through it as the shell lays them (their ids start with the building's: "<building>~..."), and so do the walls
  // between its ground rooms (a wall piece of the plan level in one of the building's rooms)
  const building = U.areas[area - 1]?.building;
  if (building !== undefined && storeyLevelOf(U.id) !== null) {
    if (s.p.source.elementId?.split("~")[0] === building) return true;
    const below = L.areas[lowerArea - 1];
    const ofBuilding = below !== undefined && (below.building === building || below.id === building);
    if (ofBuilding && (s.role === "wall" || s.role === "wall_post")) return true;
  }
  const inst = ctx.arrangementOf(L.id, s.p.source.elementId);
  const body = inst !== undefined && isObjectBody(inst);
  const owner = shell(s.name) || body ? objectOf(s.p.source.elementId) : null;
  return owner !== null && areaObject(U.areas[area - 1]?.id) === owner;
}

function report(ctx: VerifyCtx, L: ResolvedLevel, U: ResolvedLevel, hits: readonly Poke[]): void {
  if (!hits.length) return;
  const solid = hits.map((h) => h.s);
  ctx.report.add({
    severity: "warning",
    code: "verify_pokes_into_level_above",
    levelId: L.id,
    count: hits.length,
    assets: uniq(solid.map((s) => s.name)).slice(0, 5),
    ...elementRef(solid[0]?.p.source.elementId),
    message: `${hits.length} piece${hits.length > 1 ? "s" : ""} on level ${L.id} rise through the floor of level ${U.id} (e.g. ${solidLabel(solid[0] as Solid)}).`,
    hint: pokeHint(ctx.profile, L, U, hits),
  });
}

/** How far the tallest pieces poke through, by element (the three worst), and the two ways out. */
function pokeHint(
  profile: GeneratorProfile,
  L: ResolvedLevel,
  U: ResolvedLevel,
  hits: readonly Poke[],
): string {
  const gap = U.elevation - L.elevation;
  const top = maxOf(hits.map((h) => h.s.box.max.y));
  const poke = round2(maxOf(hits.map((h) => h.s.box.max.y - h.under)));
  const by = new Map<string, { n: number; h: number }>();
  for (const { s, under } of hits) {
    const k = s.p.source.elementId?.split(".")[0]?.split("#")[0] || s.name;
    const e = by.get(k) ?? { n: 0, h: 0 };
    e.n++;
    e.h = Math.max(e.h, s.box.max.y - under);
    by.set(k, e);
  }
  const worst = [...by.entries()]
    .sort((a, b) => b[1].h - a[1].h)
    .slice(0, 3)
    .map(([k, e]) => `${k} (${e.n} piece${e.n > 1 ? "s" : ""}, up to ${round2(e.h)} through)`)
    .join(", ");
  // generator 8 (`softStoreyHints`): the true minimum between levels (plan/levels.ts)
  const needs = profile.softStoreyHints
    ? LEVEL_GAP_WORDS.apart
    : `a storey of walls needs ${round2(STOREY_NEEDS)} or more: 2-tall walls, 0.5 floor, 1 of air`;
  // generator 8 (`storeyLevels`): a building's storey level is not the plan's to raise; its floor is the building's
  const storey = storeyLevelOf(U.id);
  if (storey !== null)
    return `The tallest piece reaches ${round2(top - L.elevation)} above level ${L.id}'s base, ${poke} past the underside of the floor of storey ${String(storey.storey)} of the building over it: ${worst}. Choices: lower that element or move it out from under the building's upper floor.`;
  return `The tallest piece reaches ${round2(top - L.elevation)} above level ${L.id}'s base, ${poke} past the underside of ${U.id}'s floor (${U.id} is only ${round2(gap)} above ${L.id}): ${worst}. Choices: raise ${U.id} by at least ${round2(poke)} (${needs}), or, if it is a platform or feature (not the walls), lower that element or move it out from under ${U.id}'s floor.`;
}
