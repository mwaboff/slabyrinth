/**
 * Generator 8: the cheap checks of one assembly on the real meshes, no picture (ToolContext.checkAssembly, design
 * §5.2): the design alone (core designAlone: one placement on open ground) laid out as the build lays it, then read by
 * the scene checks (support, clash, and the joint checks open_seam, member_broken, detached, with what the build says
 * its pieces are) and by the overlap meter (its coplanar pairs where one piece shows, and the pieces no view shows).
 * core's checkAssemblyOnMeshes words the report as the checks on probes do (no scene check's words reach the model;
 * what probes cannot say, a clash, is left out), in the design's frame, sparing what the builder lays by construction
 * by the same rule. Null when any piece of the design is not drawn from the game (no install, 3D off, a piece not read
 * yet: core then checks on measured ends). Pure: main's scene worker runs it with the piece cache; tests with any
 * mesh source.
 */
import type { AssetCatalog, OrientationCalibration, PaletteCatalog } from "@slabyrinth/core";
import {
  checkAssemblyOnMeshes,
  designAlone,
  type AssemblyCheckReport,
  type MeshMeasures,
} from "@slabyrinth/core/agent";
import type { ElementId, MapPlan } from "@slabyrinth/core/contracts/plan";
import { declaredPieceGroups } from "@slabyrinth/core/compile";
import {
  findOverlaps,
  measureVisibility,
  planFacts,
  runChecks,
  SceneSpace,
  type Box3,
  type CheckCode,
  type MeshSource,
  type PieceRole,
} from "@slabyrinth/scene3d";
import { sceneOfPlan } from "./view3dScene";

/** The scene checks the report reads, and its word for each. */
const CODES: ReadonlyMap<CheckCode, AssemblyCheckReport["findings"][number]["code"]> = new Map([
  ["open_seam", "open_seam"],
  ["member_broken", "member_broken"],
  ["detached", "detached"],
  ["floating", "floating"],
  ["clash", "clash"],
] as const);

const centre = (b: Box3): [number, number, number] => [
  (b.min.x + b.max.x) / 2,
  (b.min.y + b.max.y) / 2,
  (b.min.z + b.max.z) / 2,
];

/** The checks of assembly `id` of `plan` on meshes from `source`; null when the plan has no such design to build. */
export async function assemblyMeshCheck(
  plan: MapPlan,
  id: ElementId,
  palettes: PaletteCatalog,
  catalog: AssetCatalog | null,
  source: MeshSource,
  orientation?: OrientationCalibration,
): Promise<AssemblyCheckReport | null> {
  const alone = designAlone(plan, id);
  if (!alone) return null;
  const { scene, resolved, set } = await sceneOfPlan(alone.plan, palettes, catalog, source, orientation);
  const mine = (i: number): boolean => scene.instances[i]?.elementId === alone.placement;
  // measured on the game's meshes or not at all: one piece drawn as a box (not read from the game, or no install) and
  // the checks fall back to core's on measured ends, never a report on collider boxes nor a mixed one
  if (scene.instances.some((inst, i) => mine(i) && inst.stand === "box")) return null;
  // what the build says each piece is (its declared groups), by its index in the scene
  const roles = new Map<number, PieceRole>();
  for (const g of declaredPieceGroups(set))
    for (const i of g.pieces) roles.set(i, { role: g.role, group: g.id });
  const facts = planFacts(resolved, scene, orientation ? { orientation } : {});
  // floating and clash by the support rule on the meshes alone (as on probes, a group nothing holds floats whatever its
  // role); the joint checks with what the build says its pieces are (core says a floating part once, as floating)
  const support = runChecks(scene, facts, { only: ["floating", "clash"] });
  const joints = runChecks(scene, facts, {
    joints: true,
    only: ["open_seam", "member_broken", "detached"],
    intent: (i) => roles.get(i) ?? null,
  });
  const checked = [...support.findings, ...joints.findings];
  const findings: Array<MeshMeasures["findings"][number]> = [];
  for (const f of checked) {
    const code = CODES.get(f.code);
    const own = f.pieces.filter((p) => mine(p.index)).map((p) => p.index);
    if (code === undefined || own.length === 0) continue;
    const b = f.where.box;
    // (a floating group at its bottom, as on probes; another at the middle of its box)
    const at: [number, number, number] =
      code === "floating" ? [(b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2] : centre(b);
    findings.push({ code, pieces: own, at, measure: f.measure });
  }
  // the overlap meter: coplanar pairs of the design's own pieces where one shows, and pieces no view shows
  const vis = measureVisibility(scene);
  const shows = (i: number): boolean => vis.pieces[i]?.cls === "visible";
  const coplanar: Array<MeshMeasures["coplanar"][number]> = [];
  for (const p of findOverlaps(scene, new SceneSpace(scene), { plan: facts }).pairs) {
    if (p.coplanar === null || !p.normal || !mine(p.a) || !mine(p.b) || !(shows(p.a) || shows(p.b))) continue;
    const a = scene.instances[p.a]?.aabb;
    const b = scene.instances[p.b]?.aabb;
    if (!a || !b) continue;
    // a point on the shared face, as on probes: the middle of the two boxes' common part, on its face along the normal
    const lo = {
      x: Math.max(a.min.x, b.min.x),
      y: Math.max(a.min.y, b.min.y),
      z: Math.max(a.min.z, b.min.z),
    };
    const hi = {
      x: Math.min(a.max.x, b.max.x),
      y: Math.min(a.max.y, b.max.y),
      z: Math.min(a.max.z, b.max.z),
    };
    const on = (n: number, l: number, h: number): number => (n > 0.5 ? h : n < -0.5 ? l : (l + h) / 2);
    coplanar.push({
      a: p.a,
      b: p.b,
      normal: p.normal,
      at: [on(p.normal.x, lo.x, hi.x), on(p.normal.y, lo.y, hi.y), on(p.normal.z, lo.z, hi.z)],
    });
  }
  const hidden = scene.instances.flatMap((_, i) => (mine(i) && vis.pieces[i]?.cls === "never" ? [i] : []));
  const first = scene.instances[hidden[0] ?? -1]?.aabb;
  if (first) findings.push({ code: "hidden", pieces: hidden, at: centre(first) });
  return checkAssemblyOnMeshes(alone, set, { findings, coplanar });
}
