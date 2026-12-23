/**
 * The scene checks on synthetic scenes of known shape (a gap of known width, a floating crate, a backwards gun): each
 * check has a scene it must flag and one it must pass. No game meshes, no install.
 */
import type { PlacementRole } from "@slabyrinth/core";
import { FACING, frontCosine } from "@slabyrinth/core/objects";
import { PlanHash } from "../src/geom/planHash";
import { visibleShare } from "../src/shots/planner";
import { describe, expect, it } from "vitest";
import {
  SceneSpace,
  clusterFindings,
  clusterShot,
  compareFindings,
  cuboid,
  frameBox,
  markedPicture,
  renderScene,
  runChecks,
  shown,
  type Box3,
  type CheckCode,
  type ColourClass,
  type MeshData,
  type PlanCell,
  type PlanFacts,
  type Scene,
  type SceneInstance,
} from "../src/index";

interface Spec {
  name?: string;
  min: [number, number, number];
  max: [number, number, number];
  role?: PlacementRole | null;
  cls?: ColourClass;
  element?: string | null;
  rot?: number;
  level?: number;
  layer?: string;
}

/** A scene of cuboid pieces (each its own mesh, placed at the origin unturned unless `rot` is given). */
function sceneOf(specs: readonly Spec[]): Scene {
  const meshes = new Map<string, MeshData>();
  const instances: SceneInstance[] = specs.map((s, i) => {
    const key = `m${String(i)}`;
    // a turned piece keeps its box centred on its own origin, so its world box is the turned local box
    const c = [(s.min[0] + s.max[0]) / 2, 0, (s.min[2] + s.max[2]) / 2] as const;
    const rot = s.rot ?? 0;
    meshes.set(
      key,
      cuboid(
        { x: s.min[0] - c[0], y: s.min[1], z: s.min[2] - c[2] },
        { x: s.max[0] - c[0], y: s.max[1], z: s.max[2] - c[2] },
      ),
    );
    const hx = (s.max[0] - s.min[0]) / 2;
    const hz = (s.max[2] - s.min[2]) / 2;
    const q = Math.round(rot / 90) % 2 === 1;
    const aabb: Box3 = {
      min: { x: c[0] - (q ? hz : hx), y: s.min[1], z: c[2] - (q ? hx : hz) },
      max: { x: c[0] + (q ? hz : hx), y: s.max[1], z: c[2] + (q ? hx : hz) },
    };
    return {
      uuid: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      name: s.name ?? "block",
      meshKey: key,
      rotDeg: rot,
      at: { x: c[0], y: 0, z: c[2] },
      aabb,
      colourClass: s.cls ?? "prop",
      colour: [128, 128, 128],
      levelId: `L${String(s.level ?? 0)}`,
      levelIndex: s.level ?? 0,
      layer: s.layer ?? "site",
      role: s.role === undefined ? "feature" : s.role,
      elementId: s.element === undefined ? `e${String(i)}` : s.element,
      cell: [Math.floor(c[0]), Math.floor(c[2])],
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
  return {
    origin: "build",
    instances,
    meshes,
    levels: [{ id: "L0", name: "Ground", index: 0, bounds }],
    bounds,
    fallbacks: [],
    meshSource: "test",
  };
}

/** A floor of 1 × 1 tiles (0.5 thick, top at 0.5) over x0..x1, z0..z1. */
const floor = (x0: number, x1: number, z0: number, z1: number): Spec[] => {
  const out: Spec[] = [];
  for (let x = x0; x < x1; x++)
    for (let z = z0; z < z1; z++)
      out.push({
        name: "floor",
        min: [x, 0, z],
        max: [x + 1, 0.5, z + 1],
        role: "floor",
        cls: "floor",
        element: "floor",
      });
  return out;
};

/** Plan facts with nothing planned but what a test gives. */
function planOf(p: Partial<PlanFacts>): PlanFacts {
  const cells = [...(p.cells ?? [])];
  return {
    cells,
    passages: [],
    boundaries: [],
    objects: [],
    mounted: new Set(),
    organic: new Set(),
    features: new Set(),
    sunkByPlan: new Set(),
    spans: new Set(),
    bodies: new Set(),
    heldAnyWay: new Set(),
    levelBase: [0],
    waterPlane: [-Infinity],
    cellAt: (li, x, z) =>
      cells.find((c) => c.levelIndex === li && c.x0 === Math.floor(x) && c.z0 === Math.floor(z)) ?? null,
    ...p,
  };
}

const cell = (x: number, z: number, o: Partial<PlanCell> = {}): PlanCell => ({
  levelIndex: 0,
  cell: [x, z],
  x0: x,
  z0: z,
  top: 0.5,
  floor: true,
  open: true,
  link: false,
  roofedBy: null,
  roofedFloor: 0.5,
  ...o,
});

const codes = (
  scene: Scene,
  plan: PlanFacts | null,
  only: CheckCode,
): ReturnType<typeof runChecks>["findings"] => runChecks(scene, plan, { only: [only] }).findings;

describe("plan hash", () => {
  it("visits each piece a rectangle meets once, and lists them in order", () => {
    const boxes: Box3[] = [
      { min: { x: 0, y: 0, z: 0 }, max: { x: 9, y: 1, z: 9 } },
      { min: { x: 5, y: 0, z: 5 }, max: { x: 6, y: 1, z: 6 } },
      { min: { x: 20, y: 0, z: 20 }, max: { x: 21, y: 1, z: 21 } },
    ];
    const h = new PlanHash(boxes);
    const seen: number[] = [];
    h.each(0, 10, 0, 10, (i) => seen.push(i));
    expect(seen.sort()).toEqual([0, 1]);
    expect(h.near(4, 22, 4, 22)).toEqual([0, 1, 2]);
    expect(h.near(4, 22, 4, 22)).toEqual([0, 1, 2]);
    expect(() => {
      h.each(0, 1, 0, 1, () => {
        h.each(0, 1, 0, 1, () => undefined);
      });
    }).toThrow();
  });
});

describe("scene space", () => {
  it("meets a piece's mesh on vertical and level rays, turned or not", () => {
    const scene = sceneOf([{ min: [0, 0, 0], max: [2, 1, 1], rot: 90 }]);
    const space = new SceneSpace(scene);
    // turned a quarter, the 2 × 1 block covers x 0.5..1.5, z -0.5..1.5
    expect(space.column(1, 1.2, -5, 5).map((h) => h.at)).toEqual([1, 0]);
    expect(space.column(1.8, 0.2, -5, 5)).toEqual([]);
    const hit = space.ray({ x: -1, y: 0.5, z: 1 }, { x: 1, y: 0, z: 0 }, 5);
    expect(hit?.at).toBeCloseTo(1.5, 6);
    expect(space.ray({ x: -1, y: 1.5, z: 1 }, { x: 1, y: 0, z: 0 }, 5)).toBeNull();
  });
});

describe("floating and sunk", () => {
  it("passes a crate on the floor and a torch on a wall; flags a crate in the air with the air under it", () => {
    const ok = sceneOf([
      ...floor(0, 3, 0, 3),
      { name: "crate", min: [1.2, 0.5, 1.2], max: [1.8, 1.1, 1.8] },
      { name: "wall", min: [0, 0.5, 2.9], max: [3, 2.5, 3], role: "wall", cls: "wall", element: "w" },
      { name: "Torch wall wood stone on", min: [1.4, 1.5, 2.7], max: [1.6, 1.9, 2.85] },
    ]);
    expect(codes(ok, null, "floating")).toEqual([]);
    const bad = sceneOf([
      ...floor(0, 3, 0, 3),
      { name: "crate", min: [1.2, 1.0, 1.2], max: [1.8, 1.6, 1.8] },
    ]);
    const f = codes(bad, null, "floating");
    expect(f).toHaveLength(1);
    expect(f[0]?.measure["gap"]).toBeCloseTo(0.5, 2);
    expect(f[0]?.pieces.map((p) => p.name)).toEqual(["crate"]);
  });

  it("a beam on posts narrower than it, set in from its ends, rests on them; with a gap above them it floats", () => {
    // two posts 0.3 across under a beam 0.6 wide and 4 long, each 0.5 in from an end: neither its feet (its corners)
    // nor its centre line meets them
    const posts = (top: number): Spec[] => [
      { name: "post", min: [0.65, 0.5, 0.35], max: [0.95, top, 0.65] },
      { name: "post", min: [3.05, 0.5, 0.35], max: [3.35, top, 0.65] },
    ];
    const beam: Spec = { name: "beam", min: [0, 2.5, 0.2], max: [4, 2.8, 0.8] };
    expect(codes(sceneOf([...floor(0, 4, 0, 1), ...posts(2.5), beam]), null, "floating")).toEqual([]);
    // the same posts 0.2 short of it: the beam has air under it and floats, as before
    const f = codes(sceneOf([...floor(0, 4, 0, 1), ...posts(2.3), beam]), null, "floating");
    expect(f.map((x) => x.pieces.map((p) => p.name))).toEqual([["beam"]]);
  });

  it("a ground tile laid at the box top of uneven ground stands on it; with a snap step of air and more it floats", () => {
    // (the rock's box reaches 0.5, its mesh `air` less)
    const laid = (air: number): Scene => {
      const s = sceneOf([
        {
          name: "rock",
          min: [0, 0, 0],
          max: [1, 0.5 - air, 1],
          role: "fill",
          cls: "terrain",
          element: "fill",
        },
        { name: "grass", min: [0, 0.5, 0], max: [1, 1, 1], role: "floor", cls: "floor", element: "floor" },
      ]);
      const rock = s.instances[0] as SceneInstance;
      const aabb = { min: rock.aabb.min, max: { ...rock.aabb.max, y: 0.5 } };
      return { ...s, instances: [{ ...rock, aabb }, ...s.instances.slice(1)] };
    };
    expect(codes(laid(0.13), null, "floating")).toEqual([]);
    expect(codes(laid(0.4), null, "floating").map((x) => x.pieces[0]?.name)).toEqual(["grass"]);
  });

  it("names the box top a prop stands on when it is above the piece's real surface", () => {
    // a bench whose box reaches 1.5 (a back board) with its work surface at 1.0, and a jug at the box top
    const bad = sceneOf([
      ...floor(0, 2, 0, 2),
      { name: "bench top", min: [0.2, 0.5, 0.2], max: [1.8, 1.0, 1.8], element: "bench" },
      { name: "bench back", min: [0.2, 0.5, 1.7], max: [1.8, 1.5, 1.8], element: "bench" },
      { name: "jug", min: [0.9, 1.5, 0.9], max: [1.1, 1.8, 1.1] },
    ]);
    const f = codes(bad, null, "floating");
    expect(f).toHaveLength(1);
    expect(f[0]?.measure["gap"]).toBeCloseTo(0.5, 2);
    expect(f[0]?.message).toContain("bench top");
  });

  it("passes a lamp hung by its top from a beam it touches; a lamp a little short of the beam floats", () => {
    const post: Spec = {
      name: "post",
      min: [0, 0.5, 0],
      max: [0.2, 2.5, 0.2],
      role: "wall_post",
      cls: "wall",
    };
    // a loose beam (no structure) lying on the post's top, out over the floor
    const beam: Spec = { name: "beam", min: [0, 2.5, 0], max: [2, 2.66, 0.2] };
    // (hung by a hook at its side: the beam is over its edge, not over its middle)
    const hung: Spec = { name: "lamp", min: [0.9, 2.0, 0.15], max: [1.1, 2.5, 0.45] };
    expect(codes(sceneOf([...floor(0, 2, 0, 2), post, beam, hung]), null, "floating")).toEqual([]);
    const short: Spec = { name: "lamp", min: [0.9, 1.8, 0.15], max: [1.1, 2.3, 0.45] };
    expect(codes(sceneOf([...floor(0, 2, 0, 2), post, beam, short]), null, "floating")).toHaveLength(1);
  });

  it("passes a lantern hung under a canopy; measures the air under a stack, not inside it", () => {
    const canopy: Spec = { name: "canopy", min: [0, 2.5, 0], max: [2, 2.7, 2], role: "wall", cls: "roof" };
    const post: Spec = {
      name: "post",
      min: [0, 0.5, 0],
      max: [0.2, 2.5, 0.2],
      role: "wall_post",
      cls: "wall",
    };
    const lantern: Spec = { name: "lantern", min: [0.9, 2.1, 0.9], max: [1.1, 2.5, 1.1] };
    expect(codes(sceneOf([...floor(0, 2, 0, 2), canopy, post, lantern]), null, "floating")).toEqual([]);
    // a plate on a crate, the crate 0.4 above the floor: the air is under the crate
    const f = codes(
      sceneOf([
        ...floor(0, 2, 0, 2),
        { name: "crate", min: [0.6, 0.9, 0.6], max: [1.4, 1.3, 1.4] },
        { name: "plate", min: [0.8, 1.3, 0.8], max: [1.2, 1.35, 1.2] },
      ]),
      null,
      "floating",
    );
    expect(f).toHaveLength(1);
    expect(f[0]?.measure["gap"]).toBeCloseTo(0.4, 2);
  });

  it("lets a planned feature's own trait say whether it is organic, not its pieces' class", () => {
    // a jug a palette lists among natural small details (class plant), placed as a clutter feature, 0.15 in the air
    const scene = sceneOf([
      ...floor(0, 2, 0, 2),
      { name: "Pitcher", cls: "plant", min: [0.9, 0.65, 0.9], max: [1.1, 0.95, 1.1], element: "jug" },
    ]);
    expect(codes(scene, planOf({ features: new Set(["jug"]) }), "floating")).toHaveLength(1);
    // planned organic (or not a planned feature at all): it clings to what it grows on
    expect(
      codes(scene, planOf({ features: new Set(["jug"]), organic: new Set(["jug"]) }), "floating"),
    ).toEqual([]);
    expect(codes(scene, planOf({}), "floating")).toEqual([]);
  });

  it("counts every instance of a split object's body as its body (ship#2 too)", () => {
    // a big ship placed as two instances: its hull section and a rail a little above the hull's top
    const scene = sceneOf([
      ...floor(0, 4, 0, 2),
      { name: "hull", min: [0, 0.5, 0], max: [4, 1.0, 2], element: "ship#1" },
      { name: "rail", min: [0, 1.1, 0], max: [4, 1.6, 0.2], element: "ship#2" },
    ]);
    // the build marks both as the ship's body (core isObjectBody); the rail hangs on its own hull
    const plan = planOf({ bodies: new Set(["ship#1", "ship#2"]) });
    expect(codes(scene, plan, "floating")).toEqual([]);
    expect(codes(scene, planOf({}), "floating")).toHaveLength(1);
  });

  it("flags a loose piece mostly under the floor, not organic dressing", () => {
    const sunk = sceneOf([
      ...floor(0, 2, 0, 2),
      { name: "chest", min: [0.6, 0.0, 0.6], max: [1.4, 0.6, 1.4] },
    ]);
    expect(codes(sunk, null, "sunk").map((x) => x.pieces[0]?.name)).toEqual(["chest"]);
    const plant = sceneOf([
      ...floor(0, 2, 0, 2),
      { name: "bush", cls: "plant", min: [0.6, 0.0, 0.6], max: [1.4, 0.6, 1.4] },
    ]);
    expect(codes(plant, null, "sunk")).toEqual([]);
  });

  it("a post that stands under a deck is not sunk in it; what hangs through the deck or stands in solid ground is", () => {
    const deck = floor(0, 4, 0, 4).map((s): Spec => ({ ...s, min: [s.min[0], 2, s.min[2]], max: [s.max[0], 2.25, s.max[2]] })); // prettier-ignore
    const post = (x: number, z: number, top: number): Spec => ({
      name: "post",
      min: [x - 0.1, 0.5, z - 0.1],
      max: [x + 0.1, top, z + 0.1],
    });
    const posts = [post(0.5, 0.5, 2), post(3.5, 0.5, 2.2), post(0.5, 3.5, 2.25), post(3.5, 3.5, 2.6)];
    expect(codes(sceneOf([...floor(0, 4, 0, 4), ...deck, ...posts]), null, "sunk")).toEqual([]);
    // (a chest pushed down through the deck stands on nothing below it)
    const chest: Spec = { name: "chest", min: [1.1, 1.6, 1.1], max: [1.9, 2.35, 1.9] };
    const through = sceneOf([...floor(0, 4, 0, 4), ...deck, chest]);
    expect(codes(through, null, "sunk").map((x) => x.pieces[0]?.name)).toEqual(["chest"]);
    // (and a deck laid right on more ground is solid: a statue standing on its lowest layer is sunk in it)
    const fill = deck.map((s): Spec => ({ ...s, min: [s.min[0], 0.5, s.min[2]], max: [s.max[0], 2, s.max[2]] })); // prettier-ignore
    const solid = sceneOf([
      ...floor(0, 4, 0, 4),
      ...fill,
      ...deck,
      { ...post(1.5, 1.5, 2.6), name: "statue" },
    ]);
    expect(codes(solid, null, "sunk").map((x) => x.pieces[0]?.name)).toEqual(["statue"]);
  });
});

describe("clash", () => {
  it("flags two loose pieces of different elements that run into each other, not neighbours or a chest on a rug", () => {
    const bad = sceneOf([
      ...floor(0, 3, 0, 3),
      { name: "barrel", min: [0.5, 0.5, 0.5], max: [1.5, 1.5, 1.5] },
      { name: "crate", min: [1.0, 0.5, 0.5], max: [2.0, 1.5, 1.5] },
    ]);
    expect(codes(bad, null, "clash")).toHaveLength(1);
    const ok = sceneOf([
      ...floor(0, 3, 0, 3),
      { name: "barrel", min: [0.5, 0.5, 0.5], max: [1.5, 1.5, 1.5] },
      { name: "crate", min: [1.5, 0.5, 0.5], max: [2.5, 1.5, 1.5] },
      { name: "rug", min: [0.2, 0.5, 0.2], max: [2.8, 0.55, 2.8] },
    ]);
    expect(codes(ok, null, "clash")).toEqual([]);
  });
});

describe("shell gaps", () => {
  const run = {
    owner: "house",
    levelIndex: 0,
    kind: "wall" as const,
    a: { x: 0, y: 0, z: 0 },
    b: { x: 3, y: 0, z: 0 },
  };
  const boundary = {
    ...run,
    outward: { x: 0, y: 0, z: -1 },
    heights: [0.8, 1.4],
    cells: [
      [0, 0],
      [1, 0],
      [2, 0],
    ] as Array<readonly [number, number]>,
  };
  it("measures a gap of known width in a wall where no opening is planned", () => {
    const scene = sceneOf([
      { name: "wall", min: [0, 0.5, -0.1], max: [1, 2.5, 0.1], role: "wall", cls: "wall" },
      { name: "wall", min: [1.6, 0.5, -0.1], max: [3, 2.5, 0.1], role: "wall", cls: "wall" },
    ]);
    const f = codes(scene, planOf({ boundaries: [boundary] }), "shell_gap");
    expect(f).toHaveLength(1);
    expect(f[0]?.measure["width"]).toBeCloseTo(0.6, 1);
    expect(f[0]?.severity).toBe("fault");
  });
  it("passes a whole wall, and a seam narrower than a hand", () => {
    const scene = sceneOf([
      { name: "wall", min: [0, 0.5, -0.1], max: [1.45, 2.5, 0.1], role: "wall", cls: "wall" },
      { name: "wall", min: [1.55, 0.5, -0.1], max: [3, 2.5, 0.1], role: "wall", cls: "wall" },
    ]);
    expect(codes(scene, planOf({ boundaries: [boundary] }), "shell_gap")).toEqual([]);
  });

  // the wall line of a roof end (x 0..4 at z 0, outside to -z) over a storey whose wall top is 2.5: a gable roof of
  // one-tile courses on a deck, its underside 4 over the outer cells and 5 over the middle ones, overhanging a cell
  const roofRun = {
    ...run,
    kind: "roof" as const,
    b: { x: 4, y: 0, z: 0 },
    outward: { x: 0, y: 0, z: -1 },
    heights: [2.8, 3.3, 3.8, 4.3, 4.8, 5.3],
    cells: [0, 1, 2, 3].map((x) => [x, 0] as const),
  };
  const roofOver = (x: number, under: number): Spec => ({
    name: "roof",
    min: [x, under, -1],
    max: [x + 1, under + 0.3, 5],
    role: null,
    cls: "roof",
    layer: "roof",
    element: "house",
  });
  const gable = [roofOver(0, 4), roofOver(1, 5), roofOver(2, 5), roofOver(3, 4)];
  const storeyWall: Spec = {
    name: "wall",
    min: [0, 0.5, -0.1],
    max: [4, 2.5, 0.1],
    role: "wall",
    cls: "wall",
  };
  const fill = (x: number, top: number): Spec => ({
    name: "fill",
    min: [x, 2.5, -0.1],
    max: [x + 1, top, 0.1],
    role: "wall",
    cls: "wall",
    layer: "roof",
  });

  it("finds a roof end left open between the wall top and the roof, named as the building's wall under its roof", () => {
    const f = codes(sceneOf([storeyWall, ...gable]), planOf({ boundaries: [roofRun] }), "shell_gap");
    expect(f).toHaveLength(1);
    expect(f[0]?.severity).toBe("fault");
    expect(f[0]?.where.elementId).toBe("house");
    expect(f[0]?.message).toContain("house's wall under its roof");
    expect(f[0]?.measure["width"]).toBeGreaterThan(3.5);
  });

  it("finds an end closed but for the cell beside one eave", () => {
    const scene = sceneOf([storeyWall, ...gable, fill(1, 5), fill(2, 5), fill(3, 4)]);
    const f = codes(scene, planOf({ boundaries: [roofRun] }), "shell_gap");
    expect(f).toHaveLength(1);
    expect(f[0]?.measure["width"]).toBeCloseTo(1, 1);
  });

  it("passes an end filled up to the roof, and the roof's own seam under a slope (a course or less)", () => {
    const closed = sceneOf([storeyWall, ...gable, fill(0, 4), fill(1, 5), fill(2, 5), fill(3, 4)]);
    expect(codes(closed, planOf({ boundaries: [roofRun] }), "shell_gap")).toEqual([]);
    // each fill a course short of the roof over it: the triangle under a slope, not a gap
    const seams = sceneOf([storeyWall, ...gable, fill(0, 3), fill(1, 4), fill(2, 4), fill(3, 3)]);
    expect(codes(seams, planOf({ boundaries: [roofRun] }), "shell_gap")).toEqual([]);
  });

  it("is quiet where nothing is over the wall line (no roof) and where the eye outside is itself under a roof", () => {
    expect(codes(sceneOf([storeyWall]), planOf({ boundaries: [roofRun] }), "shell_gap")).toEqual([]);
    // a lean-to's roof over the whole end, out to where the eye stands: the end is inside the lean-to, not seen
    const leanTo: Spec = {
      name: "lean",
      min: [-1, 6.5, -4],
      max: [5, 6.8, 0],
      role: null,
      cls: "roof",
      layer: "roof",
    };
    expect(
      codes(sceneOf([storeyWall, ...gable, leanTo]), planOf({ boundaries: [roofRun] }), "shell_gap"),
    ).toEqual([]);
  });
});

describe("surfaces", () => {
  it("flags a planned floor cell with its tile missing", () => {
    const tiles = floor(0, 3, 0, 1).filter((s) => s.min[0] !== 1);
    const plan = planOf({ cells: [cell(0, 0), cell(1, 0), cell(2, 0)] });
    const f = codes(sceneOf(tiles), plan, "deck_hole");
    expect(f.map((x) => x.where.cells)).toEqual([[[1, 0]]]);
    expect(codes(sceneOf(floor(0, 3, 0, 1)), plan, "deck_hole")).toEqual([]);
  });
  it("flags a planned hole that is floored over", () => {
    const plan = planOf({ cells: [cell(1, 0, { floor: false })] });
    expect(codes(sceneOf(floor(0, 3, 0, 1)), plan, "floor_over_open")).toHaveLength(1);
  });
  it("flags a roofed building's cells that see the sky", () => {
    const plan = planOf({ cells: [cell(0, 0, { roofedBy: "b" }), cell(1, 0, { roofedBy: "b" })] });
    const roof: Spec = {
      name: "roof",
      min: [0, 3, 0],
      max: [1, 3.3, 1],
      role: "wall",
      cls: "roof",
      layer: "roof",
    };
    const f = codes(sceneOf([...floor(0, 2, 0, 1), roof]), plan, "roof_open");
    expect(f.map((x) => x.where.cells)).toEqual([[[1, 0]]]);
  });
});

describe("facing", () => {
  // a ship 10 long (east) and 4 wide, a gun on its north side and a helm on its deck
  const hull: Spec[] = [
    { name: "hull", min: [0, 0, 0], max: [10, 1, 4], element: "ship", role: "feature", cls: "wall" },
  ];
  const plan = planOf({ objects: [{ id: "ship", heading: { x: 1, y: 0, z: 0 } }] });
  it("passes a gun pointing outboard and a helm facing the way the ship goes", () => {
    const scene = sceneOf([
      ...hull,
      // "ship cannon static": front +z at rot 0 (north, out of the north side)
      { name: "ship cannon static", min: [4.7, 1, 3.2], max: [5.3, 1.5, 3.8], element: "ship@deck" },
      // "Ship floor Steering wheel": front -z at rot 0; turned 90 clockwise -z points west... so 270 points east
      {
        name: "Ship floor Steering wheel",
        min: [1.5, 1, 1.5],
        max: [2.5, 2, 2.5],
        element: "ship@deck",
        rot: 270,
      },
    ]);
    expect(codes(scene, plan, "facing")).toEqual([]);
  });
  it("judges a gun at every turn as core's facing rule does", () => {
    // core frontCosine over the ship's centre line (x from 2 to 8 at z = 2), the gun at (5, 3.5) facing +z at rot 0
    const line = { centre: [5, 2] as const, travel: [1, 0] as const, reach: 3 };
    for (let rot = 0; rot < 360; rot += 15) {
      const scene = sceneOf([
        ...hull,
        { name: "ship cannon static", min: [4.7, 1, 3.2], max: [5.3, 1.5, 3.8], element: "ship@deck", rot },
      ]);
      const t = (rot * Math.PI) / 180;
      const cos = frontCosine("outboard", [Math.sin(t), Math.cos(t)], [5, 3.5], line);
      const flagged = codes(scene, plan, "facing").length > 0;
      expect(flagged, `rot ${String(rot)}`).toBe(cos !== null && cos <= FACING.cos + 1e-9);
    }
  });

  it("flags a gun pointing inboard and a helm facing aft", () => {
    const scene = sceneOf([
      ...hull,
      {
        name: "ship cannon static",
        min: [4.7, 1, 3.2],
        max: [5.3, 1.5, 3.8],
        element: "ship@deck",
        rot: 180,
      },
      {
        name: "Ship floor Steering wheel",
        min: [1.5, 1, 1.5],
        max: [2.5, 2, 2.5],
        element: "ship@deck",
        rot: 90,
      },
    ]);
    const f = codes(scene, plan, "facing");
    expect(f.map((x) => x.pieces[0]?.name).sort()).toEqual([
      "Ship floor Steering wheel",
      "ship cannon static",
    ]);
    expect(f.every((x) => x.severity === "fault")).toBe(true);
  });
});

describe("blocked ways", () => {
  const door = {
    id: "d1",
    kind: "door",
    levelIndex: 0,
    a: { x: 1, y: 0.5, z: 0 },
    b: { x: 2, y: 0.5, z: 0 },
    normal: { x: 0, y: 0, z: 1 },
    width: 1,
  };
  it("flags a door with a barrel in it, not the door's own leaf", () => {
    const leaf: Spec = {
      name: "door",
      min: [1, 0.5, -0.05],
      max: [2, 2.5, 0.05],
      role: "opening",
      cls: "opening",
      element: "d1",
    };
    expect(codes(sceneOf([leaf]), planOf({ passages: [door] }), "way_blocked")).toEqual([]);
    const barrel: Spec = { name: "barrel", min: [1.2, 0.5, -0.4], max: [1.8, 1.4, 0.4] };
    const f = codes(sceneOf([leaf, barrel]), planOf({ passages: [door] }), "way_blocked");
    expect(f).toHaveLength(1);
    expect(f[0]?.pieces.map((p) => p.name)).toEqual(["barrel"]);
  });
});

describe("findings out", () => {
  it("clusters, frames and marks findings, and tells new from fixed between builds", () => {
    const before = sceneOf([
      ...floor(0, 4, 0, 4),
      { name: "crate", min: [1.2, 1.0, 1.2], max: [1.8, 1.6, 1.8] },
    ]);
    const after = sceneOf([
      ...floor(0, 4, 0, 4),
      { name: "crate", min: [2.2, 1.0, 2.2], max: [2.8, 1.6, 2.8] },
    ]);
    const a = runChecks(before, null).findings;
    const b = runChecks(after, null).findings;
    const d = compareFindings(a, b);
    expect([d.added.length, d.fixed.length, d.unchanged]).toEqual([1, 1, 0]);
    expect(compareFindings(a, a)).toEqual({ added: [], fixed: [], unchanged: 1 });
    const clusters = clusterFindings(a);
    expect(clusters).toHaveLength(1);
    const c = clusters[0];
    if (!c) return;
    const spec = clusterShot(before, a, c, 1, { width: 96, height: 72 });
    expect(spec.id).toBe("finding-1");
    const img = markedPicture(before, a, c, spec);
    // the crate is tinted magenta where it shows
    let tinted = 0;
    for (let k = 0; k < img.idAt.length; k++)
      if (img.idAt[k] === 16 && (img.rgba[k * 4] ?? 0) > 150 && (img.rgba[k * 4 + 1] ?? 255) < 120) tinted++;
    expect(tinted).toBeGreaterThan(0);
  });

  it("measures a big scene without looking at every pair (time logged)", () => {
    // 200 × 150 tiles with a crate on every other tile: 45,000 pieces; SCENE3D_BIG=1: 400 × 500, 300,000 pieces
    const big = process.env["SCENE3D_BIG"] === "1";
    const specs: Spec[] = [];
    for (let x = 0; x < (big ? 400 : 200); x++)
      for (let z = 0; z < (big ? 500 : 150); z++) {
        specs.push({
          name: "floor",
          min: [x, 0, z],
          max: [x + 1, 0.5, z + 1],
          role: "floor",
          cls: "floor",
          element: "f",
        });
        if ((x + z) % 2 === 0)
          specs.push({ name: "crate", min: [x + 0.2, 0.5, z + 0.2], max: [x + 0.8, 1.0, z + 0.8] });
      }
    const scene = sceneOf(specs);
    // every tile planned as floor (the plan-reading checks walk every cell)
    const cells = specs.filter((s) => s.name === "floor").map((s) => cell(s.min[0], s.min[2]));
    const t = performance.now();
    const r = runChecks(scene, planOf({ cells }), { now: () => performance.now() });
    const ms = performance.now() - t;
    console.log(`checks over ${String(scene.instances.length)} pieces: ${String(Math.round(ms))} ms`, r.ms);
    expect(r.findings).toEqual([]);
    expect(ms).toBeLessThan(big ? 600_000 : 60_000);
    // the shot planner's probes of one thing draw only the pieces near it, not the whole map
    const within = { minX: 10, maxX: 14, minZ: 10, maxZ: 14 };
    const camera = frameBox(
      { min: { x: 10, y: 0, z: 10 }, max: { x: 14, y: 1, z: 14 } },
      { bearingDeg: 0, elevationDeg: 20, projection: "ortho", width: 128, height: 96 },
    );
    const of = scene.instances.flatMap((inst, i) => (shown(inst, { within }) ? [i] : []));
    const full = renderScene(scene, { camera, cutaway: { within }, width: 128, height: 96 });
    const seen = new Set([...full.idAt].filter((v) => v >= 0));
    const tp = performance.now();
    for (let k = 0; k < 50; k++)
      expect(visibleShare(scene, { camera, cutaway: { within } }, of)).toBe(seen.size / of.length);
    // 50 probes over a few dozen pieces, not 50 walks over every piece of the map
    expect(performance.now() - tp).toBeLessThan(big ? 5_000 : 1_500);
  }, 900_000);
});
