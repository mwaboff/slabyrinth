/**
 * Plans a model writes around a composed object, in settings other than a stone harbour (a barge on a forest river, a
 * ship and a punt in a swamp lagoon, a ship off a sea beach, a ship in a cave harbour over a lower level), each with
 * one op of every terrain kind laid across the object (`EVERY_PASS`, typed over the contract's op list: a new kind of op
 * must join it). Used by the tests that hold the rest of the map to the object being there
 * (test/unit/resolve/objectGround.test.ts) and every model-facing text to the plan's own words
 * (test/unit/resolve/objectsInPlay.test.ts).
 */
import type { ComposedObject, Level, MapPlan, TerrainOp, Vec2 } from "../../src/contracts/plan";

/** Where the passes are aimed: the object's centre, the water it floats in, the ground beside it. */
export interface Aim {
  readonly at: Vec2;
  readonly water: { x: number; y: number; w: number; h: number };
  readonly land: { x: number; y: number; w: number; h: number };
}

type OpOf<K extends TerrainOp["op"]> = Extract<TerrainOp, { op: K }>;
type Preset = OpOf<"dress">["preset"];

/**
 * One or more ops of every terrain kind, laid across the object. Shapes that change a floor's material stay on water
 * materials where they cross the hull (the plan must still say water under it, or the object is refused as aground).
 */
export const EVERY_PASS: { readonly [K in TerrainOp["op"]]: (a: Aim, preset: Preset) => OpOf<K>[] } = {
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

/** Every op of `EVERY_PASS`, in the contract's order. */
export function everyPass(a: Aim, preset: Preset): TerrainOp[] {
  return (Object.keys(EVERY_PASS) as Array<TerrainOp["op"]>).flatMap((k) =>
    (EVERY_PASS[k] as (a: Aim, p: Preset) => TerrainOp[])(a, preset),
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
  preset: Preset,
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
        terrain: everyPass(aim, preset),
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
        terrain: everyPass(aim, "cavern").filter((op) => op.op !== "dress" || op.area === undefined),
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

/** The settings, by what they are. */
export const OBJECT_SETTINGS: ReadonlyArray<readonly [string, () => MapPlan]> = [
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
