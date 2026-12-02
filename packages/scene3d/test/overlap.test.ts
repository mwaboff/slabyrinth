/**
 * The overlap report on synthetic scenes of known shape: a box inside another is never seen, crossed boxes of one
 * element are a working overlap, a shared top is a flicker risk, a crate under a ceiling is seen once the floor above
 * is cut away, and the summary stays short however many places are wasted. No game meshes, no install.
 */
import type { PlacementRole } from "@slabyrinth/core";
import { describe, expect, it } from "vitest";
import {
  SUMMARY,
  SceneSpace,
  cuboid,
  cutHeights,
  findOverlaps,
  frameBox,
  frameHotspots,
  hotspotPicture,
  interpenetrates,
  measureVisibility,
  overlapReport,
  overlapSummary,
  penetration,
  pieceBoxes,
  renderScene,
  type Box3,
  type ColourClass,
  type MeshData,
  type Scene,
  type SceneInstance,
} from "../src/index";

interface Spec {
  min: [number, number, number];
  max: [number, number, number];
  role?: PlacementRole;
  cls?: ColourClass;
  element?: string;
  rot?: number;
  level?: number;
  layer?: string;
}

/** A scene of cuboid pieces, each its own mesh centred on its own origin in plan. */
function sceneOf(specs: readonly Spec[]): Scene {
  const meshes = new Map<string, MeshData>();
  const instances: SceneInstance[] = specs.map((s, i) => {
    const key = `m${String(i)}`;
    const c = [(s.min[0] + s.max[0]) / 2, (s.min[2] + s.max[2]) / 2] as const;
    const hx = (s.max[0] - s.min[0]) / 2;
    const hz = (s.max[2] - s.min[2]) / 2;
    meshes.set(key, cuboid({ x: -hx, y: s.min[1], z: -hz }, { x: hx, y: s.max[1], z: hz }));
    const rot = s.rot ?? 0;
    const t = (rot * Math.PI) / 180;
    const ex = Math.abs(Math.cos(t)) * hx + Math.abs(Math.sin(t)) * hz;
    const ez = Math.abs(Math.sin(t)) * hx + Math.abs(Math.cos(t)) * hz;
    const aabb: Box3 = {
      min: { x: c[0] - ex, y: s.min[1], z: c[1] - ez },
      max: { x: c[0] + ex, y: s.max[1], z: c[1] + ez },
    };
    return {
      uuid: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      name: `block ${String(i)}`,
      meshKey: key,
      rotDeg: rot,
      at: { x: c[0], y: 0, z: c[1] },
      aabb,
      colourClass: s.cls ?? "prop",
      colour: [128, 128, 128],
      levelId: `L${String(s.level ?? 0)}`,
      levelIndex: s.level ?? 0,
      layer: s.layer ?? "site",
      role: s.role ?? "feature",
      elementId: s.element ?? `e${String(i)}`,
      cell: [Math.floor(c[0]), Math.floor(c[1])],
      stand: "mesh",
    };
  });
  const bounds: Box3 = {
    min: { x: Infinity, y: Infinity, z: Infinity },
    max: { x: -Infinity, y: -Infinity, z: -Infinity },
  };
  for (const i of instances) {
    bounds.min.x = Math.min(bounds.min.x, i.aabb.min.x);
    bounds.min.y = Math.min(bounds.min.y, i.aabb.min.y);
    bounds.min.z = Math.min(bounds.min.z, i.aabb.min.z);
    bounds.max.x = Math.max(bounds.max.x, i.aabb.max.x);
    bounds.max.y = Math.max(bounds.max.y, i.aabb.max.y);
    bounds.max.z = Math.max(bounds.max.z, i.aabb.max.z);
  }
  const levels = [...new Set(instances.map((i) => i.levelIndex))]
    .sort((a, b) => a - b)
    .map((index) => ({ id: `L${String(index)}`, name: `Level ${String(index)}`, index, bounds }));
  return { origin: "build", instances, meshes, levels, bounds, fallbacks: [], meshSource: "test" };
}

/** A closed room (4 walls and a ceiling on level 1) round x0..x1, z0..z1, walls 0.25 thick, 2 tall. */
const room = (x0: number, z0: number, x1: number, z1: number, element: string): Spec[] => [
  { min: [x0 - 0.25, 0, z0 - 0.25], max: [x1 + 0.25, 2, z0], role: "wall", cls: "wall", element },
  { min: [x0 - 0.25, 0, z1], max: [x1 + 0.25, 2, z1 + 0.25], role: "wall", cls: "wall", element },
  { min: [x0 - 0.25, 0, z0], max: [x0, 2, z1], role: "wall", cls: "wall", element },
  { min: [x1, 0, z0], max: [x1 + 0.25, 2, z1], role: "wall", cls: "wall", element },
  {
    min: [x0 - 0.25, 2, z0 - 0.25],
    max: [x1 + 0.25, 2.25, z1 + 0.25],
    role: "floor",
    cls: "floor",
    element,
    level: 1,
    layer: "storey:1",
  },
];

describe("visibility", () => {
  it("never sees a box wholly inside another", () => {
    const scene = sceneOf([
      { min: [0, 0, 0], max: [3, 3, 3] },
      { min: [1, 1, 1], max: [2, 2, 2] },
    ]);
    const v = measureVisibility(scene);
    expect(v.pieces[0]?.cls).toBe("visible");
    expect(v.pieces[1]?.cls).toBe("never");
    expect(v.pieces[1]?.visiblePx).toBe(0);
    expect(v.counts).toEqual({ never: 1, barely: 0, visible: 1 });
  });

  it("counts a crate under a ceiling as seen once the floor above is cut away", () => {
    const scene = sceneOf([
      ...room(0, 0, 4, 4, "house"),
      { min: [1.5, 0, 1.5], max: [2.5, 1, 2.5], element: "crate" },
    ]);
    expect(cutHeights(scene)).toEqual([2]);
    const v = measureVisibility(scene);
    const crate = v.pieces[5];
    expect(crate?.cls).toBe("visible");
    expect(crate?.cutOnly).toBe(true);
    // without the cut it would be waste: the same scene with the ceiling on the ground level has no cut
    const shut = sceneOf([
      ...room(0, 0, 4, 4, "house").map((s) => ({ ...s, level: 0, layer: "site" })),
      { min: [1.5, 0, 1.5], max: [2.5, 1, 2.5], element: "crate" },
    ]);
    expect(cutHeights(shut)).toEqual([]);
    expect(measureVisibility(shut).pieces[5]?.cls).toBe("never");
  });

  it("calls a piece barely seen when its best view shows a sliver of it", () => {
    // a block in a walled pit under a lid with a slit 0.1 wide: seen only through the slit
    const scene = sceneOf([
      { min: [0.25, 0, 0.25], max: [3.75, 1, 3.75], element: "block" },
      { min: [-0.2, 0, -0.2], max: [0, 1.2, 4.2] },
      { min: [4, 0, -0.2], max: [4.2, 1.2, 4.2] },
      { min: [0, 0, -0.2], max: [4, 1.2, 0] },
      { min: [0, 0, 4], max: [4, 1.2, 4.2] },
      { min: [-0.2, 1.2, -0.2], max: [1.95, 1.4, 4.2] },
      { min: [2.05, 1.2, -0.2], max: [4.2, 1.4, 4.2] },
    ]);
    const v = measureVisibility(scene);
    expect(v.pieces[0]?.visiblePx).toBeGreaterThan(0);
    expect(v.pieces[0]?.bestShare).toBeLessThan(0.05);
    expect(v.pieces[0]?.cls).toBe("barely");
  });

  it("finds the same hidden pieces with twice the views", () => {
    const specs: Spec[] = [];
    for (let k = 0; k < 4; k++) {
      specs.push(
        ...room(k * 6, 0, k * 6 + 4, 4, `house${String(k)}`).map((s) => ({ ...s, level: 0, layer: "site" })),
      );
      specs.push({ min: [k * 6 + 1, 0, 1], max: [k * 6 + 2, 1, 2], element: `crate${String(k)}` });
      specs.push({ min: [k * 6 + 3, 0, 1], max: [k * 6 + 5, 1, 2], element: `beam${String(k)}` });
    }
    const scene = sceneOf(specs);
    const one = measureVisibility(scene).pieces.map((p) => p.cls === "never");
    const two = measureVisibility(scene, { density: 2 }).pieces.map((p) => p.cls === "never");
    expect(two).toEqual(one);
    expect(one.filter(Boolean).length).toBe(4);
  });

  it("leaves the picture as it was when coverage is counted", () => {
    const scene = sceneOf([
      { min: [0, 0, 0], max: [3, 3, 3] },
      { min: [2, 0, 2], max: [4, 1, 4] },
    ]);
    const camera = frameBox(scene.bounds, {
      bearingDeg: 225,
      elevationDeg: 35,
      projection: "ortho",
      width: 64,
      height: 48,
    });
    const shot = { camera, cutaway: {}, width: 64, height: 48 };
    const coverage = new Uint32Array(2);
    const a = renderScene(scene, shot);
    const b = renderScene(scene, shot, { coverage });
    expect(b.rgba).toEqual(a.rgba);
    expect(b.idAt).toEqual(a.idAt);
    // each piece covers at least the pixels it is seen at
    for (let i = 0; i < 2; i++)
      expect(coverage[i]).toBeGreaterThanOrEqual(a.idAt.filter((x) => x === i).length);
  });
});

describe("overlap pairs", () => {
  it("measures penetration by separating axes, turned boxes too", () => {
    const scene = sceneOf([
      { min: [0, 0, 0], max: [2, 1, 2] },
      { min: [1.5, 0, 0], max: [3.5, 1, 2] },
      { min: [5, 0, 0], max: [7, 1, 2], rot: 45 },
      { min: [7.2, 0, 1.6], max: [8, 1, 2.4] },
    ]);
    const [b0, b1, b2, b3] = pieceBoxes(scene);
    if (!b0 || !b1 || !b2 || !b3) throw new Error("four boxes");
    expect(penetration(b0, b1)).toBeCloseTo(0.5, 6);
    // the turned square's world box holds the small box's corner, but the square itself is a diamond clear of it
    expect(penetration(b2, b3)).toBeLessThan(0);
  });

  it("calls two crossed boxes of one element deliberate and working", () => {
    const scene = sceneOf([
      { min: [0, 0, 1], max: [4, 1, 2], element: "bow" },
      { min: [1.5, 0, -1], max: [2.5, 1.5, 4], element: "bow" },
    ]);
    const r = overlapReport(scene);
    expect(r.pairs.byRelation["same-element"]).toBe(1);
    expect(r.verdicts).toEqual({ working: 1, waste: 0, flicker: 0, collision: 0 });
  });

  it("calls a box inside another of a different element waste and a collision", () => {
    const scene = sceneOf([
      { min: [0, 0, 0], max: [3, 3, 3], element: "house" },
      { min: [1, 1, 1], max: [2, 2, 2], element: "barrel" },
    ]);
    const r = overlapReport(scene);
    expect(r.never).toBe(1);
    expect(r.overlappedWaste).toBe(1);
    expect(r.verdicts.collision).toBe(1);
    expect(r.verdicts.working).toBe(0);
    expect(r.hotspots[0]?.counts).toMatchObject({ waste: 1, collision: 1 });
  });

  it("flags two pieces whose tops lie in one plane as a flicker risk, and not when one is lifted", () => {
    const flat = (lift: number): Scene =>
      sceneOf([
        { min: [0, 0, 0], max: [2, 0.2, 2], element: "rug" },
        { min: [1, 0, 0.1], max: [3, 0.2 + lift, 1.9], element: "mat" },
      ]);
    const same = findOverlaps(flat(0), new SceneSpace(flat(0)));
    expect(same.pairs.map((p) => p.coplanar)).toEqual(["top"]);
    expect(overlapReport(flat(0)).verdicts.flicker).toBe(1);
    const lifted = flat(0.05);
    expect(findOverlaps(lifted, new SceneSpace(lifted)).pairs.map((p) => p.coplanar)).toEqual([null]);
  });

  it("flags side faces in one exposed plane, not ones a third piece covers", () => {
    // two walls (of different heights) overlapping end to end with their fronts and backs flush
    const walls = (cover: boolean): Scene =>
      sceneOf([
        { min: [0, 0, 0], max: [2, 2, 0.2], element: "a" },
        { min: [1.5, 0, 0], max: [3.5, 2.5, 0.2], element: "b" },
        // a panel just in front of and just behind both, over their shared run
        ...(cover
          ? [
              { min: [1, 0, -0.3], max: [2.5, 3, -0.05] } as Spec,
              { min: [1, 0, 0.25], max: [2.5, 3, 0.5] } as Spec,
            ]
          : []),
      ]);
    const open = walls(false);
    expect(findOverlaps(open, new SceneSpace(open)).pairs[0]?.coplanar).toBe("side");
    const covered = walls(true);
    const p = findOverlaps(covered, new SceneSpace(covered)).pairs.find((q) => q.a === 0 && q.b === 1);
    expect(p?.coplanar).toBeNull();
  });

  it("does not count touching pieces as overlapping", () => {
    const scene = sceneOf([
      { min: [0, 0, 0], max: [1, 0.5, 1], role: "floor", cls: "floor", element: "f" },
      { min: [0, 0.5, 0], max: [1, 2.5, 0.2], role: "wall", cls: "wall", element: "w" },
      { min: [1, 0, 0], max: [2, 0.5, 1], role: "floor", cls: "floor", element: "f" },
    ]);
    const r = findOverlaps(scene, new SceneSpace(scene));
    expect(r.pairs.filter(interpenetrates)).toEqual([]);
  });
});

describe("hotspots and the summary", () => {
  /** n × n rooms 6 tiles apart, each closed on the ground with a crate inside: n² wasted places. */
  const town = (n: number): Scene => {
    const specs: Spec[] = [];
    for (let i = 0; i < n; i++)
      for (let k = 0; k < n; k++) {
        const x = i * 6;
        const z = k * 6;
        const id = `house${String(i)}-${String(k)}`;
        specs.push(...room(x, z, x + 4, z + 4, id).map((s) => ({ ...s, level: 0, layer: "site" })));
        for (let c = 0; c < 1 + ((i + k) % 3); c++)
          specs.push({ min: [x + 0.5 + c, 0, z + 1], max: [x + 1.3 + c, 0.8, z + 1.8], element: id });
      }
    return sceneOf(specs);
  };

  it("ranks places by waste and names them in the plan's words", () => {
    const scene = town(3);
    const r = overlapReport(scene);
    expect(r.never).toBe(18);
    const scores = r.hotspots.map((h) => h.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    const top = r.hotspots[0];
    expect(top?.counts.waste).toBe(3);
    expect(top?.element).toMatch(/^house/);
    expect(top?.tiles).not.toBeNull();
    // grouped by owner: one hotspot per house
    expect(r.hotspots.length).toBe(9);
  });

  it("keeps the summary within its bound however large the map", () => {
    const small = overlapReport(town(2), { pixelsPerTile: 4 });
    const large = overlapReport(town(9), { pixelsPerTile: 4 });
    frameHotspots(town(9), large, SUMMARY.hotspots, { width: 64, height: 48 });
    for (const r of [small, large]) {
      const s = overlapSummary(r);
      const lines = s.split("\n");
      expect(lines.length).toBeLessThanOrEqual(2 + SUMMARY.hotspots);
      for (const l of lines) expect(l.length).toBeLessThanOrEqual(SUMMARY.lineChars);
    }
    const s = overlapSummary(large);
    // about 300 tokens at most (a token is about 4 characters)
    expect(s.length).toBeLessThanOrEqual(1400);
    expect(s).toContain("eye ");
    expect(large.hotspots.length).toBe(81);
  });

  it("draws a framed picture of a hotspot with its unseen pieces beside it", () => {
    const scene = town(1);
    const r = overlapReport(scene);
    frameHotspots(scene, r, 1, { width: 96, height: 72 });
    const h = r.hotspots[0];
    if (!h) throw new Error("a hotspot");
    // two panels: as seen, and the unseen pieces alone
    expect(hotspotPicture(scene, h)?.width ?? 0).toBeGreaterThan(2 * 96);
  });
});
