/**
 * The signed gate of generator 8's `tilesOnGrid` (amendment 05, settled 2026-12-10): a generator-8 plan may open no more
 * seams than the same plan at generator 7 as the game draws it. Measured with core's own checks and the committed
 * tables only (CI has no game meshes): a generator-7 build is first laid where the game draws it (every tile's corner
 * snapped by util/tileGrid.ts, its turn at the quarter below), then verified; a generator-8 build stores tiles on the
 * grid already, so it is verified as built. The counts, code by code (GATE_CODES): the open seams core measures on both
 * generators alike, the wall edges left uncovered (`verify_wall_gap`, edges) and the cliff edges with no rock
 * (`verify_cliff_gap`, edges), and what those and tiles on the grid do to the pieces beside them (`verify_mount_no_wall`,
 * `verify_prop_in_wall`, `verify_cell_obstructed`). It compares counts and never excuses an error (seeds.ts gated).
 *
 * What it cannot see, honestly: it counts wall-edge coverage at the verifier's sample points (one point a cell edge, at
 * the foot and near the top), not seams. It would not have caught the slits between rock pieces the first cave margin
 * opened: slits between pieces of one wall run or course where both pieces still cover their cell edge's samples (a
 * narrow vertical slit between rough blocks, a course standing a quarter off the one under it), seams on pieces that are
 * not cell walls (a hull, a roof, a recipe's posts), and anything a mesh shows that a box does not. Those the 3D checks
 * on the game's meshes see, locally: `render 3d --compare generator:7 --check`. The joint checks of
 * generator 8 (`verify_surface_open`) read only declared parts, which generator 7 has none of, so they are not compared.
 */
import { realize } from "../../src/compile";
import { placementBox } from "../../src/compile/geometry";
import { verifyBuild } from "../../src/compile/verify/verify";
import type { CompileDiagnostic, Placement } from "../../src/contracts/compiler";
import type { GeneratorVersion, MapPlan } from "../../src/contracts/plan";
import { bundledPalettes } from "../../src/palette";
import { loadOrientation } from "../../src/palette/load";
import { resolvePlan } from "../../src/resolve/index";
import { snapTilePoint, tileTurn } from "../../src/util/tileGrid";

/**
 * The verify codes the gate compares, each counted on its own: the seams (wall and cliff edges left open) and what an
 * open wall edge or a tile on the grid does to what stands by it, which verify at generator 7 measured where 7 stored
 * the tile, not where the game draws it (a wall-mounted piece on an edge with no wall piece left; a piece a tile now
 * stands into; a cell the 2D map shows open that a tile now reaches into).
 */
export const GATE_CODES: ReadonlySet<string> = new Set([
  "verify_wall_gap",
  "verify_cliff_gap",
  "verify_mount_no_wall",
  "verify_prop_in_wall",
  "verify_cell_obstructed",
]);

/** A build's counts of the gate's codes (edges for the seams, pieces for the rest). */
export function gateCounts(diagnostics: readonly CompileDiagnostic[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const d of diagnostics)
    if (GATE_CODES.has(d.code)) out.set(d.code, (out.get(d.code) ?? 0) + (d.count ?? 1));
  return out;
}

/**
 * The counts the gate compares: the open edges (wall and cliff edges left open, and wall-mounted pieces on an edge left
 * open: one family, since the rock that closes one edge and not its neighbour moves which of them a mount lands on) and
 * what tiles stand into (props, and cells the 2D map shows open: one family, since a tile kept off a prop beside it
 * reaches the other way).
 */
export function gateFamilies(counts: ReadonlyMap<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  const add = (k: string, n: number): void => {
    if (n > 0) out.set(k, (out.get(k) ?? 0) + n);
  };
  for (const c of ["verify_wall_gap", "verify_cliff_gap", "verify_mount_no_wall"])
    add("open edges", counts.get(c) ?? 0);
  for (const c of ["verify_prop_in_wall", "verify_cell_obstructed"]) add("stood into", counts.get(c) ?? 0);
  return out;
}

/** The seams of a build's diagnostics: the open wall and cliff edges. */
export const seamsOf = (diagnostics: readonly CompileDiagnostic[]): number =>
  (gateCounts(diagnostics).get("verify_wall_gap") ?? 0) +
  (gateCounts(diagnostics).get("verify_cliff_gap") ?? 0);

/** The seams of `plan` built at `generator`, as the game draws it (see the header). */
export function gameSeams(plan: MapPlan, generator: GeneratorVersion): number {
  return seamsOf(gameDiagnostics(plan, generator));
}

/** The verify diagnostics of `plan` built at `generator`, its tiles where the game draws them. */
export function gameDiagnostics(plan: MapPlan, generator: GeneratorVersion): CompileDiagnostic[] {
  const pal = bundledPalettes();
  const p: MapPlan = { ...plan, generator };
  const resolved = resolvePlan(p, pal);
  const set = realize(resolved, pal);
  const sense = loadOrientation().orientation.rotSense;
  // where the game draws each tile (a no-op on a generator-8 build: its tiles are stored there)
  const snap = (q: Placement): void => {
    const info = set.placed.get(q);
    if (info?.geom.originAt !== "minCorner") return;
    const [x, y, z] = snapTilePoint(q.x, q.y, q.z);
    q.x = x;
    q.y = y;
    q.z = z;
    q.rot = tileTurn(q.rot);
    (set.turns as Map<Placement, number>).set(q, q.rot * sense);
    info.box = placementBox(info.geom, x, y, z, q.rot * sense);
  };
  for (const l of set.levels) for (const q of l.placements) snap(q);
  return verifyBuild(resolved, set, pal, { plan: p }).diagnostics;
}
