/**
 * Generator 8: the cheap checks of one assembly on the real meshes, no picture (ToolContext.checkAssembly, design
 * §5.2): the design alone (core designAlone: one placement on open ground) laid out as the build lays it, then read by
 * the scene checks (support, clash, and the joint checks open_seam, member_broken, detached, with what the build says
 * its pieces are) and by the overlap meter (its coplanar pairs where one piece shows, and the pieces no view shows).
 * core's checkAssemblyOnMeshes words the report as the checks on probes do, sparing what the builder lays by
 * construction by the same rule. Pure: main's scene worker runs it with the piece cache; tests with any mesh source.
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
  // what the build says each piece is (its declared groups), by its index in the scene
  const roles = new Map<number, PieceRole>();
  for (const g of declaredPieceGroups(set))
    for (const i of g.pieces) roles.set(i, { role: g.role, group: g.id });
  const facts = planFacts(resolved, scene, orientation ? { orientation } : {});
  // floating and clash by the support rule on the meshes alone (as on probes, a group nothing holds floats whatever its
  // role); the joint checks with what the build says its pieces are. A part that floats is said once, as floating:
  // the joint checks' "touches nothing joined on" for the same pieces is that fault again.
  const support = runChecks(scene, facts, { only: ["floating", "clash"] });
  const joints = runChecks(scene, facts, {
    joints: true,
    only: ["open_seam", "member_broken", "detached"],
    intent: (i) => roles.get(i) ?? null,
  });
  const floats = new Set(
    support.findings.filter((f) => f.code === "floating").flatMap((f) => f.pieces.map((p) => p.index)),
  );
  const checked = [
    ...support.findings,
    ...joints.findings.filter((f) => f.code !== "detached" || !f.pieces.every((p) => floats.has(p.index))),
  ];
  const mine = (i: number): boolean => scene.instances[i]?.elementId === alone.placement;
  const findings: Array<MeshMeasures["findings"][number]> = [];
  for (const f of checked) {
    const code = CODES.get(f.code);
    const own = f.pieces.filter((p) => mine(p.index));
    if (code === undefined || (own.length === 0 && f.where.elementId !== alone.placement)) continue;
    findings.push({
      code,
      piece: own[0]?.index ?? null,
      at: centre(f.where.box),
      text: f.message,
      count: Math.max(1, own.length),
      measure: f.measure,
    });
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
    coplanar.push({
      a: p.a,
      b: p.b,
      normal: p.normal,
      at: centre({
        min: { x: Math.max(a.min.x, b.min.x), y: Math.max(a.min.y, b.min.y), z: Math.max(a.min.z, b.min.z) },
        max: { x: Math.min(a.max.x, b.max.x), y: Math.min(a.max.y, b.max.y), z: Math.min(a.max.z, b.max.z) },
      }),
    });
  }
  const hidden = scene.instances.flatMap((inst, i) => (mine(i) && vis.pieces[i]?.cls === "never" ? [i] : []));
  const first = hidden[0];
  if (first !== undefined) {
    const n = hidden.length;
    const box = scene.instances[first]?.aabb;
    findings.push({
      code: "hidden",
      piece: first,
      at: box ? centre(box) : [0, 0, 0],
      text:
        n === 1
          ? `1 piece of ${id} cannot be seen from any side`
          : `${String(n)} pieces of ${id} cannot be seen from any side`,
      count: n,
    });
  }
  return checkAssemblyOnMeshes(alone, set, { findings, coplanar });
}
