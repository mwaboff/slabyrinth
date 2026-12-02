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

  /** A walkable floor under a room (0.25 thick, top at 0). */
  const ground = (x0: number, z0: number, x1: number, z1: number, element: string): Spec => ({
    min: [x0, -0.25, z0],
    max: [x1, 0, z1],
    role: "floor",
    cls: "floor",
    element,
  });

  it("counts a crate under a ceiling as seen once the floor above is cut away", () => {
    const scene = sceneOf([
      ...room(0, 0, 4, 4, "house"),
      ground(0, 0, 4, 4, "house"),
      { min: [1.5, 0, 1.5], max: [2.5, 1, 2.5], element: "crate" },
    ]);
    expect(cutHeights(scene)).toEqual([2]);
    const crate = measureVisibility(scene).pieces[6];
    expect(crate?.cls).toBe("visible");
    expect(crate?.cutOnly).toBe(true);
    // with nothing walkable under it the lid is no ceiling: no cut, the crate is waste
    const shut = sceneOf([
      ...room(0, 0, 4, 4, "house").map((s) => ({ ...s, level: 0, layer: "site" })),
      { min: [1.5, 0, 1.5], max: [2.5, 1, 2.5], element: "crate" },
    ]);
    expect(cutHeights(shut)).toEqual([]);
    expect(measureVisibility(shut).pieces[5]?.cls).toBe("never");
  });

  it("spends its cuts on ground not yet opened, not on one roof's courses", () => {
    // a big hall whose roof is laid in four courses (each over all its floor), and three huts on rising ground
    const specs: Spec[] = [ground(0, 0, 10, 10, "hall")];
    for (const [k, y] of [2, 2.6, 3.2, 3.8].entries())
      specs.push({ min: [k, y, 0], max: [10 - k, y + 0.3, 10], cls: "roof", role: "wall", element: "hall" });
    for (const [k, base] of [3, 6, 9].entries()) {
      const x = 20 + k * 6;
      specs.push(
        {
          min: [x, base - 0.25, 0],
          max: [x + 3, base, 3],
          role: "floor",
          cls: "floor",
          element: `hut${String(k)}`,
        },
        {
          min: [x, base + 2, 0],
          max: [x + 3, base + 2.3, 3],
          cls: "roof",
          role: "wall",
          element: `hut${String(k)}`,
        },
      );
    }
    expect(cutHeights(sceneOf(specs), 4)).toEqual([2, 5, 8, 11]);
    // the same below sea level (a hold, a cove): heights under zero are cuts like any other
    const sunk = specs.map((s): Spec => ({
      ...s,
      min: [s.min[0], s.min[1] - 20, s.min[2]],
      max: [s.max[0], s.max[1] - 20, s.max[2]],
    }));
    expect(cutHeights(sceneOf(sunk), 4)).toEqual([-18, -15, -12, -9]);
  });

  it("cuts under a cave's lid of fill, though it is no roof, level or storey", () => {
    // a closed cave room: rock walls and a lid of site-layer fill over a walkable floor, a table inside
    const scene = sceneOf([
      ...room(0, 0, 4, 4, "cave").map((s): Spec => ({
        ...s,
        level: 0,
        layer: "site",
        cls: "terrain",
        role: s.role === "floor" ? "fill" : "wall",
      })),
      ground(0, 0, 4, 4, "cave"),
      { min: [1.5, 0, 1.5], max: [2.5, 0.8, 2.5], element: "table" },
    ]);
    expect(cutHeights(scene)).toEqual([2]);
    expect(measureVisibility(scene).pieces[6]?.cls).toBe("visible");
  });

  it("sees under a deep overhang from a low camera", () => {
    // a canopy at height 2 reaching 4 tiles out from a wall, crates 1, 2 and 3 tiles in under it
    const scene = sceneOf([
      { min: [0, 0, 0], max: [8, 3, 0.5], cls: "wall", role: "wall", element: "house" },
      { min: [0, 2, 0.5], max: [8, 2.2, 4.5], cls: "roof", role: "feature", element: "canopy" },
      { min: [3, 0, 3], max: [4, 1, 4], element: "c1" },
      { min: [3, 0, 2], max: [4, 1, 3], element: "c2" },
      { min: [5, 0, 1], max: [6, 1, 2], element: "c3" },
    ]);
    const v = measureVisibility(scene);
    for (const i of [2, 3, 4]) expect(v.pieces[i]?.cls).not.toBe("never");
  });

  it("sees a rock under water: water hides nothing", () => {
    // a rock on a pond's bed under a water tile
    const scene = sceneOf([
      { min: [0, -1, 0], max: [4, -0.75, 4], role: "floor", cls: "floor", element: "bed" },
      { min: [1.5, -0.75, 1.5], max: [2.5, -0.35, 2.5], cls: "terrain", element: "rock" },
      { min: [0, -0.2, 0], max: [4, 0, 4], role: "floor", cls: "water", element: "pond" },
    ]);
    const v = measureVisibility(scene);
    expect(v.pieces[1]?.cls).toBe("visible");
    // the water itself is seen too
    expect(v.pieces[2]?.cls).toBe("visible");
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
    expect(r.verdicts).toMatchObject({
      deliberate: 1,
      deliberateSeen: 1,
      working: 1,
      collision: 0,
      waste: 0,
    });
  });

  /** The verdict of the one interpenetrating pair of a two-piece scene. */
  const verdictOf = (specs: Spec[]): "collision" | "sunk" | "deliberate" | "none" => {
    const v = overlapReport(sceneOf(specs)).verdicts;
    return v.collision ? "collision" : v.sunk ? "sunk" : v.deliberate ? "deliberate" : "none";
  };

  it("calls a piece set into the ground, floor or mass of another element sunk (working), not a collision", () => {
    const grass: Spec = { min: [0, -0.5, 0], max: [4, 0, 4], role: "floor", cls: "floor", element: "grass" };
    const terrain: Spec = { min: [0, -2, 0], max: [4, 0, 4], role: "fill", cls: "terrain", element: "hill" };
    // a prop half sunk into ground of another element
    expect(verdictOf([grass, { min: [1, -0.3, 1], max: [2, 0.6, 2], element: "rock" }])).toBe("sunk");
    // a plant in a grass tile
    expect(
      verdictOf([grass, { min: [2, -0.2, 2], max: [2.6, 0.8, 2.6], cls: "plant", element: "fern" }]),
    ).toBe("sunk");
    // a footing into terrain
    expect(
      verdictOf([
        terrain,
        { min: [1, -1, 1], max: [1.5, 1.5, 1.5], cls: "wall", role: "wall_post", element: "post" },
      ]),
    ).toBe("sunk");
    // a door set in another element's wall (it hangs in it), and a creeper grown into a wall from the side
    const wall: Spec = { min: [0, 0, 1], max: [4, 2.5, 1.25], cls: "wall", role: "wall", element: "house" };
    expect(verdictOf([wall, { min: [1, 0, 0.9], max: [2, 2, 1.35], role: "opening", element: "door" }])).toBe(
      "sunk",
    );
    expect(verdictOf([wall, { min: [3, 1, 0.8], max: [3.6, 2, 1.15], cls: "plant", element: "ivy" }])).toBe(
      "sunk",
    );
    // two walls of different elements meeting (a built wall into a cave's rock wall), and a wall carrying the floor
    // slab of another element above it
    expect(
      verdictOf([
        wall,
        { min: [3.8, 0, 0], max: [4.05, 2.5, 3], cls: "wall", role: "wall", element: "cave" },
      ]),
    ).toBe("sunk");
    expect(
      verdictOf([
        { min: [0, 2.3, 0], max: [4, 2.55, 4], role: "floor", cls: "floor", element: "upstairs" },
        { min: [0, 0, 1], max: [4, 2.4, 1.25], cls: "wall", role: "wall", element: "cellar" },
      ]),
    ).toBe("sunk");
    // and it is counted working when both show
    const r = overlapReport(sceneOf([grass, { min: [1, -0.3, 1], max: [2, 0.6, 2], element: "rock" }]));
    expect(r.verdicts).toMatchObject({ sunk: 1, sunkSeen: 1, working: 1, collision: 0 });
  });

  it("calls two solid things of different elements in one space a collision", () => {
    // furniture through a wall of another element
    expect(
      verdictOf([
        { min: [0, 0, 1], max: [4, 2.5, 1.25], cls: "wall", role: "wall", element: "house" },
        { min: [1, 0, 0.7], max: [2, 1.8, 1.5], element: "wardrobe" },
      ]),
    ).toBe("collision");
    // two roofs of different buildings crossing
    expect(
      verdictOf([
        { min: [0, 3, 0], max: [4, 4, 4], cls: "roof", role: "wall", layer: "roof", element: "inn" },
        { min: [3, 3.2, 1], max: [7, 4.4, 3], cls: "roof", role: "wall", layer: "roof", element: "smithy" },
      ]),
    ).toBe("collision");
    // a wardrobe below running up into the floor slab above without coming out of its top
    expect(
      verdictOf([
        { min: [0, 2, 0], max: [4, 2.25, 4], role: "floor", cls: "floor", element: "upstairs" },
        { min: [1, 0, 1], max: [2, 2.15, 1.6], element: "wardrobe" },
      ]),
    ).toBe("collision");
  });

  it("ranks one seen, deep crossing above a field of sunk pairs", () => {
    const specs: Spec[] = [];
    // a field of 40 rocks sunk into a meadow of another element
    for (let k = 0; k < 40; k++)
      specs.push(
        { min: [k * 2, -0.5, 0], max: [k * 2 + 2, 0, 2], role: "floor", cls: "floor", element: "meadow" },
        { min: [k * 2 + 0.5, -0.3, 0.5], max: [k * 2 + 1.5, 0.5, 1.5], element: `rock${String(k)}` },
      );
    // far off, a crate pushed halfway through another element's wall
    specs.push(
      { min: [0, 0, 20], max: [4, 2.5, 20.25], cls: "wall", role: "wall", element: "shed" },
      { min: [1, 0, 19.6], max: [2, 1, 20.6], element: "crate" },
    );
    const r = overlapReport(sceneOf(specs));
    expect(r.verdicts.sunk).toBe(40);
    expect(r.verdicts.collision).toBe(1);
    expect(r.hotspots[0]?.counts.collision).toBe(1);
    expect(
      r.hotspots.every((h) => h.counts.collision > 0 || h.counts.waste > 0 || h.counts.flicker > 0),
    ).toBe(true);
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

  it("qualifies a number in brackets only by a part of it", () => {
    // a scene with every kind of pair: deliberate (seen and hidden), sunk, collisions (seen and hidden)
    const r = overlapReport(
      sceneOf([
        { min: [0, 0, 1], max: [4, 1, 2], element: "bow" },
        { min: [1.5, 0, -1], max: [2.5, 1.5, 4], element: "bow" },
        { min: [10, 0, 0], max: [13, 3, 3], element: "house" },
        { min: [11, 1, 1], max: [12, 2, 2], element: "barrel" },
        { min: [11.2, 1.2, 1.2], max: [11.8, 1.8, 1.8], element: "barrel" },
        { min: [20, -0.5, 0], max: [24, 0, 4], role: "floor", cls: "floor", element: "grass" },
        { min: [21, -0.3, 1], max: [22, 0.6, 2], element: "rock" },
        { min: [30, 0, 1], max: [34, 2.5, 1.25], cls: "wall", role: "wall", element: "shed" },
        { min: [31, 0, 0.7], max: [32, 1.8, 1.5], element: "wardrobe" },
      ]),
    );
    const line = overlapSummary(r).split("\n")[0] ?? "";
    const qualified = [...line.matchAll(/(\d+)[a-z -]*\((\d+) /g)];
    expect(qualified.length).toBe(3);
    for (const m of qualified) expect(Number(m[2])).toBeLessThanOrEqual(Number(m[1]));
    const v = r.verdicts;
    expect(v.deliberateSeen).toBeLessThanOrEqual(v.deliberate);
    expect(v.sunkSeen).toBeLessThanOrEqual(v.sunk);
    expect(v.collisionSeen).toBeLessThanOrEqual(v.collision);
    expect(v.working).toBe(v.deliberateSeen + v.sunkSeen);
    expect(line).toContain(`${String(v.collision)} collisions (${String(v.collisionSeen)} seen)`);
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
