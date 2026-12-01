/**
 * The two ways a plan may lay the water an object floats in (the model text allows both), behind one scene, so a test of
 * an object site runs over both: a rule that held on one and failed on the other has happened twice (a hull sank on the
 * second; a line's end dropped to the bed under it).
 *   - "painted": water painted on the object's own level (an area of water_deep a few tiles down beside the quay);
 *   - "over_bed": open air on the object's own level (its base void, only the quay and the land have floors) over a
 *     basin's bed on a level under it; the water is the board's one plane, which the GM raises.
 * The board is 60 x 40 on level "port" (elevation 0): a quay along the north (rows 0-7) at `quayHeight` over the level's
 * floor, dry ground along the west (columns 0-9 of rows 8-39) at the floor, water everywhere else.
 */
import type { ComposedObject, Level, MapPlan } from "../../src/contracts/plan";

export const WATER_LAYOUTS = ["painted", "over_bed"] as const;
export type WaterLayout = (typeof WATER_LAYOUTS)[number];

/** The quay's last row, and the dry ground's last column. */
export const SCENE_QUAY_EDGE = 7;
export const SCENE_LAND_EDGE = 9;

const empty = (): Pick<Level, "openings" | "walls" | "features" | "terrain" | "labels"> => ({
  openings: [],
  walls: [],
  features: [],
  terrain: [],
  labels: [],
});

export function waterScene(
  layout: WaterLayout,
  objects: ComposedObject[],
  opts: { quayHeight?: number } = {},
): MapPlan {
  const bounds = { x: 0, y: 0, w: 60, h: 40 };
  const dry: Level["areas"] = [
    {
      id: "quay",
      kind: "courtyard",
      name: "Quay",
      shape: { type: "rect", x: 0, y: 0, w: 60, h: SCENE_QUAY_EDGE + 1 },
      floor: "flagstone",
      walls: "none",
      ...(opts.quayHeight !== undefined && opts.quayHeight !== 0 ? { floorHeight: opts.quayHeight } : {}),
    },
    {
      id: "land",
      kind: "courtyard",
      name: "Shore",
      shape: {
        type: "rect",
        x: 0,
        y: SCENE_QUAY_EDGE + 1,
        w: SCENE_LAND_EDGE + 1,
        h: 40 - SCENE_QUAY_EDGE - 1,
      },
      floor: "dirt",
      walls: "none",
    },
  ];
  const sea = {
    type: "rect" as const,
    x: SCENE_LAND_EDGE + 1,
    y: SCENE_QUAY_EDGE + 1,
    w: 60 - SCENE_LAND_EDGE - 1,
    h: 40 - SCENE_QUAY_EDGE - 1,
  };
  const port: Level = {
    id: "port",
    name: "Port",
    elevation: 0,
    outline: "rect",
    bounds,
    base: layout === "painted" ? { type: "ground", material: "dirt" } : { type: "void" },
    areas:
      layout === "painted"
        ? [
            ...dry,
            {
              id: "sea",
              kind: "courtyard",
              name: "Harbour water",
              shape: sea,
              floor: "water_deep",
              walls: "none",
              floorHeight: -3,
            },
          ]
        : dry,
    ...empty(),
    objects,
  };
  const bed: Level = {
    id: "bed",
    name: "Harbour bed",
    elevation: -5.5,
    bounds,
    base: { type: "void" },
    areas: [{ id: "basin", kind: "courtyard", name: "Basin bed", shape: sea, floor: "mud", walls: "none" }],
    ...empty(),
  };
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: `water-${layout}`,
    title: `water ${layout}`,
    kind: "town",
    seed: 5,
    theme: "wood_town",
    entryLevel: "port",
    links: [],
    levels: layout === "painted" ? [port] : [bed, port],
  };
}
