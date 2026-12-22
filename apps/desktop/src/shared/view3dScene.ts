/**
 * The 3D scene of a plan: resolve, realize (the build's own placements) and the scene builder, over palettes and a mesh
 * source the caller gives. Pure: main's scene worker runs it with the build's palettes and the piece cache; the
 * renderer's fake bridge with the bundled palettes and boxes.
 */
import type {
  AssetCatalog,
  MapPlan,
  OrientationCalibration,
  PaletteCatalog,
  ResolvedPlan,
} from "@slabyrinth/core";
import { realize } from "@slabyrinth/core/compile";
import { palettesOf } from "@slabyrinth/core/palette";
import { resolvePlan } from "@slabyrinth/core/resolve";
import { pieceLookup, sceneFromBuild, type MeshSource, type Scene } from "@slabyrinth/scene3d";

export interface PlanScene {
  scene: Scene;
  resolved: ResolvedPlan;
  /** The realized build the scene was laid out from (its placements in the scene's order). */
  set: ReturnType<typeof realize>;
}

export async function sceneOfPlan(
  plan: MapPlan,
  base: PaletteCatalog,
  catalog: AssetCatalog | null,
  source: MeshSource,
  orientation?: OrientationCalibration,
  /** Between the stages (the worker reports layout progress and checks for a cancel here). */
  step?: (done: number, total: number) => void,
  /** true: the pieces' own colours (the source must have been opened to read them); default by kind. */
  colour?: boolean,
): Promise<PlanScene> {
  step?.(0, 3);
  // (the pieces the plan remembers are in the build's palettes, and named in the scene)
  const palettes = palettesOf(plan, base);
  const resolved = resolvePlan(plan, palettes);
  step?.(1, 3);
  const set = realize(resolved, palettes, orientation ? { orientation } : {});
  step?.(2, 3);
  const scene = await sceneFromBuild(
    resolved,
    set,
    pieceLookup(palettes.palettes, catalog),
    source,
    colour === true ? { colour: "true" } : {},
  );
  step?.(3, 3);
  return { scene, resolved, set };
}
