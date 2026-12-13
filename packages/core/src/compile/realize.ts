/**
 * Realize: ResolvedPlan + palettes + orientation → PlacementSet (architecture §4.3). World space: x east, y up,
 * z north, tiles. Never throws for bad content; problems become aggregated diagnostics.
 *
 * This file is the order and the wiring of the passes, which live in compile/realize/. Every pass gets the level
 * (`RealizeLevel`, realize/level.ts: the resolved level read through its view, the facts derived from it once, and
 * `emit`, the one way to place an asset) with the plan-wide context on it (`RealizeCtx`, realize/context.ts), plus
 * exactly the records it uses. A record is written by one owner and handed to the passes after it read-only (its type
 * is a readonly view); a record used by one later pass is returned and passed on, never parked on the level:
 *
 *   record              owner (writes)                         read by
 *   RockBand            cliffBand.ts planRockBand              layFloors (low ground laid as rock), layRaisedFill
 *   CliffTones          cliffBand.ts (memo of tone lookups)    planRockBand, layFeatures
 *   WaterCells          floors.ts layFloors                    layWaterBeds
 *   GroundUnderDecks    floors.ts layGroundUnderDecks          layRaisedFill
 *   SolidShellPlan      solidShell.ts planSolidShell           layWalls (skirt edges), layShellCap, layRockWalls
 *   CornerStrips        edges.ts (layWalls, layOpenings add)   layCornerPosts
 *   FullCellColumns     walls.ts layWalls                      layRockWalls
 *
 * The level's wall faces (`RealizeLevel.faces`, resolve/wallFaces.ts: every wall and opening edge with its host, the
 * cell its mass stands in, style, theme and span) are found once per level and read by planSolidShell and layWalls
 * (whose rock columns stand in the mass cells). They, the level grids and the role answers (`lookup`) are the build's
 * facts (compile/buildFacts.ts), which the realized set carries (`RealizedSet.facts`): verify judges by the same ones.
 *
 * A pass that only runs for some generators checks its own switch on its first line and names it in its doc comment,
 * so this file stays a plain list.
 */
import type { PaletteCatalog } from "../contracts/compiler";
import type { ResolvedPlan } from "../contracts/resolved";
import { asOneBuild } from "../palette/silhouette";
import { emptyBox } from "./geometry";
import { layArrangements } from "./realize/arrangements";
import { keptAssemblyPieces } from "./realize/assemblies";
import { CliffTones, planRockBand } from "./realize/cliffBand";
import { createRealizeCtx, type RealizeOptions } from "./realize/context";
import { CornerStrips } from "./realize/edges";
import { dressOutcrops, layFeatures } from "./realize/features";
import { layPiers, layRaisedFill } from "./realize/fill";
import {
  layFloors,
  layGroundUnderDecks,
  layLiquidGlow,
  layRoadMarkings,
  layWaterBeds,
} from "./realize/floors";
import { layKerbs } from "./realize/kerbs";
import { RealizeLevel } from "./realize/level";
import { layLinks, layStairEdges } from "./realize/links";
import { layOpenings } from "./realize/openings";
import { finishLevel, finishRealize, type RealizedSet, type RealizeOutput } from "./realize/output";
import { closeOpenedFaces, layRockWalls } from "./realize/rockWalls";
import { settleOnSupports } from "./realize/settle";
import { builtLevelIn } from "../objects/siteIds";
import { layShellCap, planSolidShell } from "./realize/solidShell";
import { layStructures } from "./realize/structures";
import { snapTilesToGrid } from "./realize/tileGrid";
import { layCornerPosts, layWalls } from "./realize/walls";

/**
 * The plan's placements, with what realize knows about each of them on the set (`placed`: name, geometry, box). One
 * build (palette/silhouette.ts asOneBuild).
 */
export function realize(
  resolved: ResolvedPlan,
  palettes: PaletteCatalog,
  opts: RealizeOptions = {},
): RealizedSet {
  return asOneBuild(() => realizeAll(resolved, palettes, opts));
}

function realizeAll(resolved: ResolvedPlan, palettes: PaletteCatalog, opts: RealizeOptions): RealizedSet {
  const ctx = createRealizeCtx(resolved, palettes, opts);
  const levelsWanted = opts.levels ? new Set(opts.levels) : null;
  const out: RealizeOutput = { levels: [], levelInfo: [], allBox: emptyBox() };
  // generator 8: the map's assembly pieces, decided once for the whole map (its budget, the user's catalog)
  const assemblies = ctx.profile.assemblies
    ? keptAssemblyPieces(resolved, palettes, ctx.addDiag)
    : new Map<string, ReadonlySet<number>>();

  for (const L of resolved.levels) {
    // (a level a composed object's site built belongs to its plan level: objects/siteIds.ts builtLevelIn)
    if (!builtLevelIn(L.id, levelsWanted)) continue;
    const lv = new RealizeLevel(ctx, L);
    const tones = new CliffTones(lv);
    // (each pass runs as a named stage: what it emits is counted under that name by the grid net)
    const at = <A extends unknown[], T>(stage: string, pass: (...args: A) => T, ...args: A): T => {
      lv.stage = stage;
      return pass(...args);
    };

    // ground: what the rock band changes, then floors, beds and what stands under raised floors
    const band = at("rock band", planRockBand, lv, tones);
    const waterCells = at("floors", layFloors, lv, band);
    at("road markings", layRoadMarkings, lv);
    at("water beds", layWaterBeds, lv, waterCells);
    const groundUnder = at("ground under decks", layGroundUnderDecks, lv);
    at("raised fill", layRaisedFill, lv, band, groundUnder);
    at("piers", layPiers, lv);
    at("liquid glow", layLiquidGlow, lv);

    // walls: the shell plan joins its skirt to the wall runs; columns and rock mass after the runs gathered them
    const shell = at("solid shell", planSolidShell, lv);
    const strips = new CornerStrips();
    const fullCells = at("walls", layWalls, lv, shell, strips);
    at("shell cap", layShellCap, lv, shell);
    const leftColumns = at("rock walls", layRockWalls, lv, fullCells, shell);
    at("kerbs", layKerbs, lv);
    at("stair edges", layStairEdges, lv);
    at("openings", layOpenings, lv, strips);
    // after the walls and openings, whose strips meet at the posts
    at("corner posts", layCornerPosts, lv, strips);

    // links between levels, features, outcrop dressing, buildings, arrangement instances
    at("links", layLinks, lv);
    at("features", layFeatures, lv, tones);
    at("outcrop dressing", dressOutcrops, lv);
    at("structures", layStructures, lv);
    at("arrangements", layArrangements, lv, assemblies);
    // things set on furniture, once every support stands with its final variant and turn
    at("settle", settleOnSupports, lv);
    // the safety net behind every stage: every tile on the game's grid, a part's tiles by one vector
    snapTilesToGrid(lv);
    // the rock faces the net opened get the column the mass had made unneeded (then on the grid like the rest)
    const opened = at("rock walls", closeOpenedFaces, lv, leftColumns);
    if (opened > 0) {
      lv.ctx.gridMoves.columns += opened;
      snapTilesToGrid(lv);
    }

    finishLevel(lv, out);
  }

  return finishRealize(ctx, out);
}
