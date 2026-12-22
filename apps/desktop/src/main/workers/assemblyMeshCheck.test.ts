/**
 * Generator 8: an assembly's checks on meshes (assemblyMeshCheck, the scene worker's ToolContext.checkAssembly) agree
 * with its checks on probes in core (checkAssemblyOnProbes) where both can answer, in one wording and one frame:
 * floating, flicker and scale, on pieces whose drawn shape is their box (a mesh of the box where the game's mesh would
 * stand on one side, a measured shape of the box on the other), so the two read the same surfaces. Same finding,
 * same part, same count, the same words for floating, and the same point within AT_TOLERANCE in the design's frame.
 * What the builder lays by construction (an along's joints, a run's flush copy) is spared on both by the same rule.
 * Not compared: what only the meshes tell (pieces no view shows) and the joint checks, which each side measures on its
 * own surfaces. No test here reads the game's meshes (tests never touch the install): the real-mesh comparison is a
 * developer's run (the PR's notes give the numbers).
 */
import { describe, expect, it } from "vitest";
import {
  checkAssemblyOnMeshes,
  checkAssemblyOnProbes,
  designAlone,
  type AssemblyCheckReport,
} from "@slabyrinth/core/agent";
import type {
  Assembly,
  AssemblyPart,
  AssemblyPiece,
  GeneratorVersion,
  MapPlan,
} from "@slabyrinth/core/contracts/plan";
import { buildPaletteCatalog } from "@slabyrinth/core/palette";
import { envelopesKept } from "../../../../../packages/core/src/palette/silhouette";
import { boxMesh, boxMeshSource, type MeshSource } from "@slabyrinth/scene3d";
import { loadPlan } from "../../../../../packages/core/test/fixtures";
import { assemblyMeshCheck } from "../../shared/assemblyMeshCheck";
import { sceneOfPlan } from "../../shared/view3dScene";

/** How near (tiles) a finding's point on meshes is to the one on probes (both read in the design's frame). */
const AT_TOLERANCE = 0.05;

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

/**
 * Meshes that are the pieces' boxes, read as meshes (not stand-ins): the box in the piece's own frame, as the game's
 * mesh is (scene/place.ts boxMesh: the scene moves a game mesh by its stored place only), less `cold` (not read yet).
 */
const boxMeshes = (cold: ReadonlySet<string> = new Set()): MeshSource => ({
  label: "box-shaped meshes",
  load(uuids) {
    const byId = new Map(SNAPS.map((s) => [s.id, s]));
    return Promise.resolve(
      new Map(
        uuids.map((u) => {
          const s = byId.get(u);
          const geom = s && { size: s.size, originAt: s.originAt, boundsCenter: s.boundsCenter };
          return [
            u,
            geom && !cold.has(u)
              ? { kind: "mesh" as const, mesh: boxMesh(geom), geom }
              : {
                  kind: "box" as const,
                  reason: cold.has(u) ? ("not-read-yet" as const) : ("no-parts" as const),
                },
          ];
        }),
      ),
    );
  },
});

/** The assembly fixture with its one design replaced by `parts` (of the box pieces), and its `meant`. */
function planOf(parts: AssemblyPart[], meant?: Assembly["meant"], generator?: GeneratorVersion): MapPlan {
  const p = loadPlan("assembly-ground", generator === undefined ? {} : { generator });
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
const COMPARED: ReadonlySet<string> = new Set(["floating", "flicker", "scale"]);
type Report = AssemblyCheckReport | null;
const compared = (r: Report): AssemblyCheckReport["findings"] =>
  (r?.findings ?? []).filter((f) => COMPARED.has(f.code));

async function both(plan: MapPlan): Promise<{ meshes: Report; probes: Report }> {
  const id = plan.assemblies?.[0]?.id ?? "";
  return {
    meshes: await assemblyMeshCheck(plan, id, palettes, null, boxMeshes()),
    probes: checkAssemblyOnProbes(plan, id),
  };
}

const cases: Array<[string, AssemblyPart[], Assembly["meant"]?]> = [
  [
    "a sound stack",
    [
      { id: "base", piece: "block", at: [0, 0, 0] },
      { id: "top", piece: "block", at: [0, 1, 0] },
    ],
  ],
  [
    "a part lifted off what holds it",
    [
      { id: "base", piece: "block", at: [0, 0, 0] },
      { id: "top", piece: "block", at: [0, 1.5, 0] },
    ],
  ],
  [
    "a part lifted 0.1",
    [
      { id: "base", piece: "block", at: [0, 0, 0] },
      { id: "top", piece: "block", at: [0, 1.1, 0] },
    ],
  ],
  [
    "a beam half on a block (not a cube)",
    [
      { id: "post", piece: "block", at: [0, 0, 0] },
      { id: "arm", piece: "beam", at: [0.5, 1, 0] },
    ],
  ],
  [
    "a beam turned a quarter, lifted",
    [
      { id: "post", piece: "block", at: [0, 0, 0] },
      { id: "arm", piece: "beam", at: [0, 1.4, 0], turn: 90 },
    ],
  ],
  [
    "a tile under a block, the block 0.1 off it",
    [
      { id: "floor", piece: "slab", at: [-0.5, 0, -0.5] },
      { id: "box", piece: "block", at: [0, 0.6, 0] },
    ],
  ],
  [
    "two blocks the author overlapped",
    [
      { id: "base", piece: "block", at: [0, 0, 0] },
      { id: "cap", piece: "block", at: [0.5, 0, 0] },
    ],
  ],
  [
    "an along's joints and a run's flush copy",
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
  ["off its meant size", [{ id: "base", piece: "block", at: [0, 0, 0] }], { we: 3, tall: 1 }],
];

describe("an assembly's checks on meshes agree with its checks on probes", () => {
  it("is measured on meshes, with the same pieces and size as on probes", async () => {
    const { meshes, probes } = await both(planOf([{ id: "base", piece: "block", at: [0, 0, 0] }]));
    expect(meshes?.measuredOn).toBe("meshes");
    expect(meshes?.pieces).toBe(probes?.pieces);
    expect(meshes?.size).toEqual(probes?.size);
  });

  for (const [name, parts, meant] of cases)
    it(`${name}: the same findings, parts, counts, words and points`, async () => {
      const { meshes, probes } = await both(planOf(parts, meant));
      const m = compared(meshes);
      const p = compared(probes);
      expect(m.map((f) => [f.code, f.part, f.text])).toEqual(p.map((f) => [f.code, f.part, f.text]));
      m.forEach((f, k) => {
        const q = p[k]?.at ?? [NaN, NaN, NaN];
        f.at.forEach((v, axis) => {
          expect(Math.abs(v - (q[axis] ?? NaN)), `${f.code} at, axis ${String(axis)}`).toBeLessThanOrEqual(
            AT_TOLERANCE,
          );
        });
      });
    });

  it("finds what the probes find on those cases (not nothing everywhere)", async () => {
    const out = await Promise.all(cases.map(([, parts, meant]) => both(planOf(parts, meant))));
    expect(out.map(({ probes }) => compared(probes).map((f) => `${f.code} ${f.part}`))).toEqual([
      [],
      ["floating top"],
      ["floating top"],
      [],
      ["floating arm"],
      ["floating box"],
      ["flicker base"],
      [],
      ["scale "],
    ]);
  });

  it("says a part that floats once, as floating, never also as touching nothing", async () => {
    for (const [, parts] of cases.slice(1, 3)) {
      const { meshes, probes } = await both(planOf(parts));
      for (const r of [meshes, probes]) expect(r?.findings.map((f) => f.code)).not.toContain("detached");
    }
  });
});

describe("a piece held from the side (generator 9): real contact in any direction carries, on meshes as on probes", () => {
  const post: AssemblyPart = { id: "post", piece: "block", at: [0, 0, 0] };
  const top: AssemblyPart = { id: "top", piece: "block", at: [0, 1, 0] };
  /** A beam 2 long beside the upper block, its near end `gap` off the block's side, a block on its far end. */
  const arm = (gap: number, turn = 0): AssemblyPart[] => {
    const c = Math.cos((turn * Math.PI) / 180);
    const s = Math.sin((turn * Math.PI) / 180);
    return [
      post,
      top,
      { id: "arm", role: "rests", piece: "beam", at: [(1.5 + gap) * c, 1.25, -(1.5 + gap) * s], turn },
      { id: "load", role: "rests", piece: "block", at: [(2 + gap) * c, 1.75, -(2 + gap) * s] },
    ];
  };
  const floats = (r: Report): string[] =>
    (r?.findings ?? []).filter((f) => f.code === "floating").map((f) => f.part);

  for (const turn of [0, 90, 180])
    it(`an arm on a post's side at ${String(turn)} degrees is held with what stands on it; 0.2 off it, both float`, async () => {
      const held = await both(planOf(arm(0, turn), undefined, 9));
      expect([floats(held.meshes), floats(held.probes)]).toEqual([[], []]);
      const off = await both(planOf(arm(0.2, turn), undefined, 9));
      expect(floats(off.probes)).toEqual(["arm"]);
      expect(floats(off.meshes)).toEqual(["arm"]);
      // (generator 8's 3D check says it floats where its own build check does not)
      expect(floats((await both(planOf(arm(0, turn), undefined, 8))).meshes)).toHaveLength(1);
    });
});

describe("open seams and hidden pieces on meshes: one line per part, as probes count a part's seams", () => {
  it("each part its own count, words and point, wherever the measured findings fall", async () => {
    // a block (part "lone") and a run of two blocks (part "row"), east of it
    const plan = planOf([
      { id: "lone", piece: "block", at: [0, 0, 0] },
      { op: "run", id: "row", step: [1, 0, 0], count: 2, parts: [{ piece: "block", at: [2, 0, 0] }] },
    ]);
    const alone = designAlone(plan, "shelter");
    if (!alone) throw new Error("no design alone");
    const { scene, set } = await sceneOfPlan(alone.plan, palettes, null, boxMeshes());
    const mine = scene.instances.flatMap((inst, i) =>
      inst.elementId === alone.placement ? [{ i, x: (inst.aabb.min.x + inst.aabb.max.x) / 2 }] : [],
    );
    const west = Math.min(...mine.map((m) => m.x));
    const lone = mine.filter((m) => m.x === west).map((m) => m.i);
    const row = mine.filter((m) => m.x !== west).map((m) => m.i);
    expect([lone.length, row.length]).toEqual([1, 2]);
    const r = checkAssemblyOnMeshes(alone, set, {
      findings: [
        // (the meter says every hidden piece in one finding; the joint checks one seam each)
        { code: "hidden", pieces: [lone[0] ?? -1, ...row], at: [0, 0, 0] },
        { code: "open_seam", pieces: row, at: [0, 0, 0], measure: { width: 0.1 } },
        { code: "open_seam", pieces: row, at: [0, 0, 0], measure: { width: 0.3 } },
      ],
      coplanar: [],
    });
    const lines = (r?.findings ?? []).map((f) => [f.code, f.part, f.text]);
    expect(lines).toEqual([
      [
        "open_seam",
        "row",
        expect.stringMatching(/^2 open seam\(s\) on shelter \(.+\), the widest 0\.30 tiles$/),
      ],
      [
        "hidden",
        "row",
        "2 pieces of shelter cannot be seen from any side or from above, so they add nothing to the look",
      ],
      [
        "hidden",
        "lone",
        "1 piece of shelter cannot be seen from any side or from above, so it adds nothing to the look",
      ],
    ]);
    // each hidden line at its own part's pieces (the design's frame: the lone block at x 0, the row's from x 2 on)
    const hidden = (r?.findings ?? []).filter((f) => f.code === "hidden");
    expect(hidden[1]?.at[0]).toBe(0);
    expect(hidden[0]?.at[0]).toBeGreaterThan(1.5);
    expect(hidden[0]?.at[0]).toBeLessThan(3.5);
  });
});

describe("an assembly is checked on meshes only when every piece of it was read from the game", () => {
  const plan = planOf([
    { id: "base", piece: "block", at: [0, 0, 0] },
    { id: "top", piece: "block", at: [0, 1.5, 0] },
  ]);
  it("no install (every piece a box): no report on meshes, so core checks on measured ends", async () => {
    expect(await assemblyMeshCheck(plan, "shelter", palettes, null, boxMeshSource("no-install"))).toBeNull();
  });

  it("one piece not read yet: no report (never a mixed one)", async () => {
    // a block read from the game and a beam not read yet: a mixed design
    const mixed = planOf([
      { id: "base", piece: "block", at: [0, 0, 0] },
      { id: "arm", piece: "beam", at: [0, 1, 0] },
    ]);
    expect(
      await assemblyMeshCheck(mixed, "shelter", palettes, null, boxMeshes(new Set([BEAM.id]))),
    ).toBeNull();
    // (and every piece read: a report on meshes)
    const read = await assemblyMeshCheck(mixed, "shelter", palettes, null, boxMeshes());
    expect(read?.measuredOn).toBe("meshes");
  });

  it("keeps no build scratch after it (the worker holds nothing between requests)", async () => {
    await assemblyMeshCheck(plan, "shelter", palettes, null, boxMeshes());
    expect(envelopesKept()).toEqual({ held: 0, count: 0 });
  });
});
