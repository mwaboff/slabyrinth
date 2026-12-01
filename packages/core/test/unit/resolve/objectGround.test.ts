/**
 * A composed object's ground belongs to the object (generator 7): every pass of the level it stands on (each kind of
 * terrain op, scatter and dress ops, the default rock bands, the detail recipes) keeps out of its hull's footprint, its
 * decks, rooms and gangway, and the water cut and bed under it, on every level from its keel's up to its deck's; only the
 * object's makers and its rooms' furnisher put anything there (resolve/level/grid.ts `ResolveGrid.objectAt`).
 *
 * Each plan below is a setting a model writes (a forest river, a swamp lagoon, a sea beach, a cave harbour over a lower
 * level) with one op of every terrain kind laid across the object (the table is typed over the contract's op list, so a
 * new kind of op must join it), and is held to: the object's ground has the same cells as the plan without those ops,
 * no feature or detail piece of the level stands in or reaches over it, and the ASCII map draws the decks as decks.
 */
import { describe, expect, it } from "vitest";
import type { ComposedObject, Level, MapPlan, TerrainOp, Vec2 } from "../../../src/contracts/plan";
import { CELL_FLAG, type ResolvedLevel, type ResolvedPlan } from "../../../src/contracts/resolved";
import { featureInfo } from "../../../src/gen/catalog";
import { areaObject, isObjectBody, objectOf } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { expandObjectSites, objectGround } from "../../../src/resolve/objectSite";
import { planObjectSpecs, withoutObjects } from "../../../src/resolve/objects";

const cat = loadPalettes();

/** Where the passes are aimed: the object's centre, the water it floats in, the ground beside it. */
interface Aim {
  readonly at: Vec2;
  readonly water: { x: number; y: number; w: number; h: number };
  readonly land: { x: number; y: number; w: number; h: number };
}

type OpOf<K extends TerrainOp["op"]> = Extract<TerrainOp, { op: K }>;

/**
 * One or more ops of every terrain kind, laid across the object. Shapes that change a floor's material stay on water
 * materials where they cross the hull (the plan must still say water under it, or the object is refused as aground).
 */
const EVERY_PASS: {
  readonly [K in TerrainOp["op"]]: (a: Aim, preset: OpOf<"dress">["preset"]) => OpOf<K>[];
} = {
  paint: (a) => [
    { id: "p_wet", op: "paint", layer: "over", material: "water_deep", shape: { type: "rect", ...a.water } },
    { id: "p_under", op: "paint", material: "gravel", shape: { type: "rect", ...a.land } },
  ],
  height: (a) => [
    { id: "h_over", op: "height", layer: "over", delta: -0.5, shape: { type: "rect", ...a.water } },
    { id: "h_under", op: "height", delta: 0.5, shape: { type: "rect", ...a.land } },
  ],
  noise: (a) => [
    {
      id: "n_wet",
      op: "noise",
      layer: "over",
      material: "water_shallow",
      coverage: 0.6,
      shape: { type: "rect", ...a.water },
    },
  ],
  path: (a) => [
    // (still water across the hull: a river course would run on to the board's edges over the bank)
    {
      id: "marsh_path",
      op: "path",
      layer: "over",
      material: "water_deep",
      width: 3,
      points: [
        [a.at[0] - 12, a.at[1] - 1],
        [a.at[0] + 12, a.at[1] + 1],
      ],
    },
    {
      id: "trail",
      op: "path",
      layer: "over",
      material: "dirt",
      width: 2,
      // (along the bank to the water's edge by the gangway: a dry path under the hull would put it aground)
      points: [
        [a.at[0] - 10, a.land.y + 3],
        [a.at[0], a.land.y + a.land.h - 1],
        [a.at[0] + 10, a.land.y + 3],
      ],
    },
  ],
  scatter: () => [
    { id: "s_trees", op: "scatter", feature: "tree", density: 0.5, avoid: [] },
    { id: "s_reeds", op: "scatter", feature: "reeds", density: 0.8, avoid: [] },
    { id: "s_rocks", op: "scatter", feature: "boulder", density: 0.4, avoid: [] },
    { id: "s_moss", op: "scatter", feature: "ground_cover", density: 0.8, avoid: [] },
  ],
  dress: (_a, preset) => [
    { id: "d_level", op: "dress", preset, density: 0.9 },
    { id: "d_water", op: "dress", area: "water", preset: "overgrown", density: 0.9 },
  ],
  chasm: (a) => [
    {
      // (still water, cut through the hull's water: a river's reaches step down over the bank to its course's ends)
      id: "pool_channel",
      op: "chasm",
      width: 4,
      depth: 1,
      floor: "water_deep",
      points: [
        [a.at[0] - 10, a.at[1]],
        [a.at[0] + 10, a.at[1]],
      ],
    },
  ],
  platform: (a) => [
    // (a sunken basin across the water; a raised one would lift the water's bed into the hull, which the site reports)
    { id: "dais", op: "platform", tiers: 2, rise: -0.5, shape: { type: "rect", ...a.water } },
    {
      id: "terrace",
      op: "platform",
      tiers: 2,
      rise: 0.5,
      shape: { type: "rect", ...a.land, h: a.land.h - 4 },
    },
  ],
  stairs: (a) => [
    // (down the bank to the water's edge beside the hull)
    {
      id: "steps",
      op: "stairs",
      from: [a.at[0] - 6, a.land.y + 1],
      to: [a.at[0] - 6, a.water.y - 1],
      width: 2,
    },
  ],
  uneven: () => [{ id: "bumps", op: "uneven", amount: 1, scale: 4 }],
  outcrop: (a) => [
    {
      id: "crag",
      op: "outcrop",
      height: 2,
      shape: { type: "rect", x: a.at[0] - 3, y: a.land.y, w: 6, h: 3 },
    },
  ],
  // (on the ground beside it: a hole in the floor under the hull is open air the site floats the hull over)
  floor_opening: (a) => [
    {
      id: "hole",
      op: "floor_opening",
      kind: "collapse",
      shape: { type: "rect", x: a.at[0] - 2, y: a.land.y, w: 4, h: 3 },
    },
  ],
};

function allPasses(a: Aim, preset: OpOf<"dress">["preset"]): TerrainOp[] {
  return (Object.keys(EVERY_PASS) as Array<TerrainOp["op"]>).flatMap((k) =>
    (EVERY_PASS[k] as (a: Aim, p: OpOf<"dress">["preset"]) => TerrainOp[])(a, preset),
  );
}

const FLAT: ComposedObject["parts"] = [
  { id: "hull", make: "shell" },
  { id: "lamps", make: "fitting", opts: { fitting: "lantern" } },
];
const DEEP: ComposedObject["parts"] = [
  { id: "hull", make: "shell" },
  { id: "mast", make: "mast", at: { along: 0.5 }, size: { height: 16 } },
  { id: "stores", make: "bay_row", opts: { bay: "stores" } },
];
const OPEN: ComposedObject["parts"] = [
  { id: "hull", make: "shell" },
  { id: "seats", make: "fitting", opts: { fitting: "thwarts" } },
];

/** A ground level: land along the north, water south of it a tile and a half down, the objects in the water. */
function shore(
  title: string,
  theme: string,
  ground: Level["base"],
  landFloor: "grass" | "mud" | "sand" | "rock",
  objects: ComposedObject[],
  preset: OpOf<"dress">["preset"],
  seed: number,
): MapPlan {
  const at = objects[0]?.at ?? [20, 16];
  const aim: Aim = {
    at,
    water: { x: at[0] - 10, y: 12, w: 20, h: 12 },
    land: { x: at[0] - 10, y: 2, w: 20, h: 9 },
  };
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "00000000-0000-4000-8000-0000000000a1",
    title,
    kind: "outdoor",
    seed,
    theme,
    levels: [
      {
        id: "shore",
        name: "Shore",
        elevation: 0,
        outline: "rect",
        bounds: { x: 0, y: 0, w: 44, h: 30 },
        base: ground,
        areas: [
          {
            id: "bank",
            kind: "courtyard",
            name: "Bank",
            shape: { type: "rect", x: 0, y: 0, w: 44, h: 11 },
            floor: landFloor,
            walls: "none",
          },
          {
            id: "water",
            kind: "courtyard",
            name: "Water",
            shape: { type: "rect", x: 0, y: 11, w: 44, h: 19 },
            floor: "water_deep",
            walls: "none",
            floorHeight: -1.5,
          },
        ],
        openings: [],
        walls: [],
        features: [],
        terrain: allPasses(aim, preset),
        labels: [],
        objects,
      },
    ],
    links: [],
  };
}

/** A cave harbour: a deck level of rock ledges over a lower level of mud, the ship over open air between them. */
function caveHarbour(): MapPlan {
  const at: Vec2 = [22, 15];
  const aim: Aim = { at, water: { x: 12, y: 10, w: 20, h: 12 }, land: { x: 12, y: 1, w: 20, h: 6 } };
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "00000000-0000-4000-8000-0000000000a2",
    title: "cave harbour",
    kind: "cave",
    seed: 812,
    theme: "cave",
    levels: [
      {
        id: "pool",
        name: "Pool floor",
        elevation: -5.5,
        bounds: { x: 0, y: 0, w: 44, h: 28 },
        base: { type: "ground", material: "mud" },
        areas: [],
        openings: [],
        walls: [],
        features: [],
        // the lower level's own passes, all under the hull
        terrain: allPasses(aim, "cavern").filter((op) => op.op !== "dress" || op.area === undefined),
        labels: [],
      },
      {
        id: "ledge",
        name: "Ledge",
        elevation: 0,
        bounds: { x: 0, y: 0, w: 44, h: 28 },
        base: { type: "void" },
        areas: [
          {
            id: "rock_ledge",
            kind: "courtyard",
            name: "Rock ledge",
            shape: { type: "rect", x: 0, y: 0, w: 44, h: 8 },
            floor: "rock",
            walls: "none",
          },
        ],
        openings: [],
        walls: [],
        features: [],
        terrain: [
          { id: "l_scatter", op: "scatter", feature: "stalagmite", density: 0.6, avoid: [] },
          { id: "l_dress", op: "dress", preset: "cavern", density: 0.9 },
          { id: "l_uneven", op: "uneven", amount: 0.5 },
        ],
        labels: [],
        objects: [
          {
            id: "smuggler",
            at,
            heading: 90,
            boardFrom: "left",
            body: { length: 20, form: "deep" },
            parts: DEEP,
          },
        ],
      },
    ],
    links: [],
  };
}

const PLANS: Array<[string, () => MapPlan]> = [
  [
    "a barge on a forest river",
    () =>
      shore(
        "forest river",
        "forest",
        { type: "ground", material: "grass" },
        "grass",
        [
          {
            id: "heron",
            at: [20, 16],
            heading: 90,
            boardFrom: "left",
            body: { length: 14, form: "flat" },
            parts: FLAT,
          },
        ],
        "woodland",
        4417,
      ),
  ],
  [
    "a ship and a boat in a swamp lagoon",
    () =>
      shore(
        "swamp lagoon",
        "outdoor",
        { type: "ground", material: "swamp" },
        "mud",
        [
          {
            id: "brig",
            at: [18, 18],
            heading: 90,
            boardFrom: "left",
            body: { length: 22, form: "deep" },
            parts: DEEP,
          },
          { id: "punt", at: [36, 15], heading: 0, body: { length: 6, form: "open" }, parts: OPEN },
        ],
        "overgrown",
        77,
      ),
  ],
  [
    "a ship off a sea beach",
    () =>
      shore(
        "sea beach",
        "outdoor",
        { type: "ground", material: "sand" },
        "sand",
        [
          {
            id: "cog",
            at: [22, 17],
            heading: 270,
            boardFrom: "right",
            body: { length: 20, form: "deep", raised: ["back"] },
            parts: DEEP,
          },
        ],
        "natural_clusters",
        9031,
      ),
  ],
  ["a ship in a cave harbour over a lower level", caveHarbour],
];

const key = (c: readonly [number, number]): string => `${c[0]},${c[1]}`;

/** Every cell of an object's ground, by level: its areas' cells and its hull's footprint (resolve/objectSite.ts). */
function groundCells(plan: MapPlan, r: ResolvedPlan): Map<string, Map<string, string>> {
  const ex = expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat);
  const out = objectGround(ex.plan, ex.sites);
  for (const L of r.levels) {
    const m = out.get(L.id) ?? new Map<string, string>();
    for (let i = 0; i < L.cells.area.length; i++) {
      const o = areaObject(L.areaIds[(L.cells.area[i] ?? 0) - 1]);
      if (o !== null) m.set(key([L.bounds.x + (i % L.bounds.w), L.bounds.y + Math.floor(i / L.bounds.w)]), o);
    }
    out.set(L.id, m);
  }
  return out;
}

function cellAt(L: ResolvedLevel, c: Vec2): string {
  const i = (c[1] - L.bounds.y) * L.bounds.w + (c[0] - L.bounds.x);
  const mat = L.cells.material[i] ?? 0;
  return [
    L.cells.state[i],
    L.cells.height[i],
    mat > 0 ? L.materials[mat - 1] : "-",
    (L.cells.flags[i] ?? 0) & ~CELL_FLAG.FEATURE,
  ].join("/");
}

describe("an object's ground belongs to the object: no pass of the level lands on or through it", () => {
  for (const [name, make] of PLANS)
    it(name, () => {
      const plan = make();
      const bare: MapPlan = { ...plan, levels: plan.levels.map((l) => ({ ...l, terrain: [] })) };
      const r = resolvePlan(plan, cat);
      const r0 = resolvePlan(bare, cat);
      const ground = groundCells(plan, r);
      // (the plan stands: every object afloat where it is)
      expect(r.issues.filter((i) => i.code === "object_invalid").map((i) => i.message)).toEqual([]);
      const bad: string[] = [];
      for (const L of r.levels) {
        const cells = ground.get(L.id);
        if (!cells || cells.size === 0) continue;
        const L0 = r0.levels.find((l) => l.id === L.id);
        // the ground keeps what the plan without the passes has there
        for (const k of cells.keys()) {
          const c = k.split(",").map(Number) as unknown as Vec2;
          if (L0 && cellAt(L, c) !== cellAt(L0, c))
            bad.push(`${L.id} ${k} reshaped ${cellAt(L0, c)} -> ${cellAt(L, c)}`);
        }
        // no feature of the level stands in it (an object's own rooms are furnished: their furnisher is the object's)
        for (const f of L.features) {
          const own = areaObject(f.generatedBy);
          for (let y = f.at[1]; y < f.at[1] + f.size[1]; y++)
            for (let x = f.at[0]; x < f.at[0] + f.size[0]; x++) {
              const o = cells.get(key([x, y]));
              if (o !== undefined && o !== own)
                bad.push(`${L.id} feature ${f.id} (${f.type}) at ${x},${y} in ${o}`);
            }
          // nor reaches over it with its crown
          if (f.blocking && !featureInfo(f.type).wallMounted && own === null) {
            const cx = f.at[0] + f.size[0] / 2 + (f.offset?.[0] ?? 0);
            const cy = f.at[1] + f.size[1] / 2 + (f.offset?.[1] ?? 0);
            if (cells.has(key([Math.floor(cx), Math.floor(cy)])))
              bad.push(`${L.id} feature ${f.id} (${f.type}) centred in object ground`);
          }
        }
        // no detail piece of the level does (the object's own instances are its pieces)
        for (const a of L.arrangements ?? []) {
          if (
            isObjectBody(a) ||
            cells.get(key([Math.floor(a.at[0]), Math.floor(a.at[1])])) === objectOf(a.id)
          )
            continue;
          const hit = a.cells.find((c) => cells.has(key(c)));
          if (hit) bad.push(`${L.id} detail ${a.id} (${a.recipe}) at ${key(hit)}`);
        }
      }
      expect(bad.slice(0, 12)).toEqual([]);
      // the passes did run (on the level beside the object)
      expect(
        r.levels
          .flatMap((l) => l.features)
          .some(
            (f) =>
              f.generatedBy === "s_trees" || f.generatedBy === "l_scatter" || f.generatedBy === "s_reeds",
          ),
      ).toBe(true);
      // and no deck is water (the ASCII map and the 2D view draw a cell's water flag as water)
      const ex = expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat);
      for (const s of ex.sites)
        for (const d of s.decks) {
          const L = r.levels.find((l) => l.id === d.level) as ResolvedLevel;
          const water = d.cells.filter((c) => {
            const i = (c[1] - L.bounds.y) * L.bounds.w + (c[0] - L.bounds.x);
            return ((L.cells.flags[i] ?? 0) & CELL_FLAG.WATER) !== 0;
          });
          expect(water.map(key), `${d.id} water cells`).toEqual([]);
        }
    });
});
