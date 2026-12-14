/**
 * Generator 8: an assembly's checks on meshes (assemblyMeshCheck, the scene worker's ToolContext.checkAssembly) agree
 * with its checks on probes in core (checkAssemblyOnProbes) where both can answer: floating, flicker and scale, on
 * pieces whose drawn shape is their box (a mesh of the box on one side, a measured shape of the box on the other), so
 * the two read the same surfaces. What the builder lays by construction (an along's joints, a run's flush copy, a
 * kit's module) is spared on both by the same rule (compile/verify/assemblies.ts builderFaces), from the facts the
 * operators state. What only one side can tell is not compared: pieces no view shows (meshes) and the joint checks,
 * which each side measures on its own surfaces (scene3d's on the meshes' triangles, core's on measured ends).
 */
import { describe, expect, it } from "vitest";
import { checkAssemblyOnProbes, type AssemblyCheckReport } from "@slabyrinth/core/agent";
import type { Assembly, AssemblyPart, AssemblyPiece, MapPlan } from "@slabyrinth/core/contracts/plan";
import { buildPaletteCatalog } from "@slabyrinth/core/palette";
import { cuboid, type MeshSource } from "@slabyrinth/scene3d";
import { loadPlan } from "../../../../../packages/core/test/fixtures";
import { assemblyMeshCheck } from "../../shared/assemblyMeshCheck";

/** A measured prop or tile whose drawn shape is its box (x × y × z). */
function snapshot(id: string, kind: "prop" | "tile", x: number, y: number, z: number): AssemblyPiece {
  const ns = { lo: 0, hi: y, across: [-x / 2, x / 2] as const };
  const ew = { lo: 0, hi: y, across: [-z / 2, z / 2] as const };
  return {
    id,
    name: `box ${kind} ${String(x)}x${String(y)}x${String(z)}`,
    kind,
    size: { x, y, z },
    originAt: kind === "tile" ? "minCorner" : "center",
    boundsCenter: kind === "tile" ? { x: x / 2, y: y / 2, z: z / 2 } : { x: 0, y: y / 2, z: 0 },
    visible: { min: { x: -x / 2, y: 0, z: -z / 2 }, max: { x: x / 2, y, z: z / 2 } },
    ends: { N: ns, E: ew, S: ns, W: ew },
    like: ["block", "grey"],
  };
}

const BLOCK = snapshot("abcdef01-0000-4000-8000-00000000d0b1", "prop", 1, 1, 1);
const BEAM = snapshot("abcdef01-0000-4000-8000-00000000d0b4", "prop", 2, 0.5, 0.5);
const SLAB = snapshot("abcdef01-0000-4000-8000-00000000d0c1", "tile", 1, 0.5, 1);
const SNAPS = [BLOCK, BEAM, SLAB];

/** Meshes that are the pieces' boxes, read as meshes (not stand-ins): what a box-shaped game piece would be. */
const boxMeshes: MeshSource = {
  label: "box-shaped meshes",
  load(uuids) {
    const byId = new Map(SNAPS.map((s) => [s.id, s]));
    return Promise.resolve(
      new Map(
        uuids.map((u) => {
          const s = byId.get(u);
          const geom = s && { size: s.size, originAt: s.originAt, boundsCenter: s.boundsCenter };
          // (a game mesh's own frame is about its bounds' centre: the scene places it by its collider's)
          const mesh =
            s &&
            cuboid(
              { x: -s.size.x / 2, y: -s.size.y / 2, z: -s.size.z / 2 },
              { x: s.size.x / 2, y: s.size.y / 2, z: s.size.z / 2 },
            );
          return [
            u,
            geom && mesh
              ? { kind: "mesh" as const, mesh, geom }
              : { kind: "box" as const, reason: "no-parts" as const },
          ];
        }),
      ),
    );
  },
};

/** The assembly fixture with its one design replaced by `parts` (of the box pieces), and its `meant`. */
function planOf(parts: AssemblyPart[], meant?: Assembly["meant"]): MapPlan {
  const p = loadPlan("assembly-ground");
  const design = p.assemblies?.[0];
  if (!design) throw new Error("the fixture has no design");
  design.pieces = { block: BLOCK.id, beam: BEAM.id, slab: SLAB.id };
  design.parts = parts;
  if (meant) design.meant = meant;
  else delete design.meant;
  p.pieces = Object.fromEntries(SNAPS.map((s) => [s.id, s]));
  return p;
}

const palettes = buildPaletteCatalog([], null);

/** What the two must share: each finding's code, part and leading count, sorted. */
const said = (r: AssemblyCheckReport | null): string[] =>
  (r?.findings ?? [])
    .filter((f) => f.code === "floating" || f.code === "flicker" || f.code === "scale")
    .map((f) => `${f.code} ${f.part} ${/^\d+/.exec(f.text)?.[0] ?? ""}`)
    .sort();

async function both(
  plan: MapPlan,
): Promise<{ meshes: string[]; probes: string[]; report: AssemblyCheckReport | null }> {
  const id = plan.assemblies?.[0]?.id ?? "";
  const report = await assemblyMeshCheck(plan, id, palettes, null, boxMeshes);
  return { meshes: said(report), probes: said(checkAssemblyOnProbes(plan, id)), report };
}

describe("an assembly's checks on meshes agree with its checks on probes", () => {
  it("is measured on meshes, with the same pieces and size as on probes", async () => {
    const plan = planOf([{ id: "base", piece: "block", at: [0, 0, 0] }]);
    const r = await assemblyMeshCheck(plan, "shelter", palettes, null, boxMeshes);
    const p = checkAssemblyOnProbes(plan, "shelter");
    expect(r?.measuredOn).toBe("meshes");
    expect(r?.pieces).toBe(p?.pieces);
    expect(r?.size).toEqual(p?.size);
  });

  const cases: Array<[string, AssemblyPart[], Assembly["meant"]?]> = [
    [
      "a sound stack: nothing",
      [
        { id: "base", piece: "block", at: [0, 0, 0] },
        { id: "top", piece: "block", at: [0, 1, 0] },
      ],
    ],
    [
      "a part lifted off what holds it: floating at that part",
      [
        { id: "base", piece: "block", at: [0, 0, 0] },
        { id: "top", piece: "block", at: [0, 1.5, 0] },
      ],
    ],
    [
      "two blocks the author overlapped: flicker at their parts",
      [
        { id: "base", piece: "block", at: [0, 0, 0] },
        { id: "cap", piece: "block", at: [0.5, 0, 0] },
      ],
    ],
    [
      "an along's joints and a run's flush copy: spared on both",
      [
        {
          op: "run",
          id: "rail",
          role: "member",
          step: [4.2, 0, 0],
          length: 9,
          parts: [
            {
              op: "along",
              id: "beam",
              piece: "beam",
              y: 0,
              path: [
                [-2, 0],
                [2, 0],
              ],
            },
          ],
        },
      ],
    ],
    ["off its meant size: scale", [{ id: "base", piece: "block", at: [0, 0, 0] }], { we: 3, tall: 1 }],
  ];
  for (const [name, parts, meant] of cases)
    it(name, async () => {
      const { meshes, probes } = await both(planOf(parts, meant));
      expect(meshes).toEqual(probes);
    });

  it("words a floating part as the probes do (the signed sentence, its part and how high)", async () => {
    const plan = planOf([
      { id: "base", piece: "block", at: [0, 0, 0] },
      { id: "top", piece: "block", at: [0, 1.5, 0] },
    ]);
    const r = await assemblyMeshCheck(plan, "shelter", palettes, null, boxMeshes);
    const floats = (x: AssemblyCheckReport | null): string[] =>
      (x?.findings ?? []).filter((f) => f.code === "floating").map((f) => f.text);
    expect(floats(r)).toEqual([
      '1 piece of shelter hangs with nothing holding it at part "top", 0.50 tiles above what is under it',
    ]);
    expect(floats(r)).toEqual(floats(checkAssemblyOnProbes(plan, "shelter")));
  });

  it("says what the probes say on the cases above (not nothing everywhere)", async () => {
    const out = await Promise.all(cases.map(([, parts, meant]) => both(planOf(parts, meant))));
    expect(out.map((o) => o.probes)).toEqual([[], ["floating top 1"], ["flicker base 1"], [], ["scale  "]]);
  });
});
