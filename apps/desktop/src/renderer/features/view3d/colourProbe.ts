/**
 * A tiny real-colour scene made by hand, for the e2e pixel probe of the WebGL real-colour path (synthetic colours
 * only, nothing from the game): six 6 × 6 squares lying over a plate, each a two-triangle mesh with its own colours.
 *  0 plate: known green, under everything (what shows through a hole);
 *  1 known: every corner a known red;
 *  2 mixed: three corners a known blue, one (in one triangle only) a fallback (alpha 0: its class colour);
 *  3 see-through: every corner a known light blue at 40% opacity;
 *  4 water: a water cell's bed, every corner a known brown (drawn whole, tinted with the water class colour);
 *  5, 6 see-through at the opacities on either side of the 1/5 – 2/5 rounding boundary (alpha 76: 1.49 fifths, level
 *    1; alpha 77: 1.51 fifths, level 2): the closest any u8 alpha comes to a boundary, so every GPU must keep 1 and
 *    2 pixels in 5 for them.
 * The squares lie flat (normal straight up), in one 32-tile chunk, so a straight-down camera sees each as a rectangle.
 */
import {
  COLOUR_CLASSES,
  type ColourClass,
  type MeshData,
  type Rgb,
  type Scene,
  type SceneInstance,
} from "@slabyrinth/scene3d";

export const PROBE_COLOURS = {
  plate: [60, 150, 60],
  known: [200, 40, 40],
  mixed: [40, 60, 200],
  seeThrough: [100, 180, 220],
  water: [120, 90, 60],
  edgeLow: [100, 180, 220],
  edgeHigh: [100, 180, 220],
} as const satisfies Record<string, Rgb>;
/** The see-through square's opacity (alpha 102 of 255: 2.0 fifths, mid-band of level 2). */
export const PROBE_SEE_THROUGH_ALPHA = 102;
/** Either side of the level 1 / level 2 boundary (2.5 / 5 of 255 = alpha 76.5). */
export const PROBE_EDGE_ALPHAS = { low: 76, high: 77 } as const;
/** The class of each probe instance, in scene order. */
export const PROBE_CLASSES: readonly ColourClass[] = [
  "floor",
  "prop",
  "prop",
  "prop",
  "water",
  "prop",
  "prop",
];

/** A flat square from (0, 0) to (side, side) at height y, corners 0 (0,0) 1 (side,0) 2 (side,side) 3 (0,side). */
function square(
  side: number,
  y: number,
  corner: (i: number) => readonly [number, number, number, number],
): MeshData {
  const positions = Float32Array.from([0, y, 0, side, y, 0, side, y, side, 0, y, side]);
  const vertex = new Uint8Array(12);
  const alpha = new Uint8Array(4);
  const fallback = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    const [r, g, b, a] = corner(i);
    vertex.set([r, g, b], i * 3);
    alpha[i] = a === 0 ? 255 : a;
    fallback[i] = a === 0 ? 1 : 0;
  }
  return {
    positions,
    // the diagonal 0-2: corner 1 is in the first triangle only, corner 3 in the second only
    indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
    colours: {
      vertex,
      submesh: vertex,
      alpha,
      fallback,
      rgb: [128, 128, 128],
      area: side * side,
      fallbackArea: 0,
    },
  };
}

export function colourProbeScene(): Scene {
  const known =
    (c: Rgb, a = 255) =>
    (): readonly [number, number, number, number] => [c[0], c[1], c[2], a];
  const meshes = new Map<string, MeshData>([
    ["plate", square(30, 0, known(PROBE_COLOURS.plate))],
    ["known", square(6, 0.5, known(PROBE_COLOURS.known))],
    [
      "mixed",
      square(6, 0.5, (i) =>
        i === 1
          ? [0, 0, 0, 0]
          : [PROBE_COLOURS.mixed[0], PROBE_COLOURS.mixed[1], PROBE_COLOURS.mixed[2], 255],
      ),
    ],
    ["seeThrough", square(6, 0.5, known(PROBE_COLOURS.seeThrough, PROBE_SEE_THROUGH_ALPHA))],
    ["water", square(6, 0.5, known(PROBE_COLOURS.water))],
    ["edgeLow", square(6, 0.5, known(PROBE_COLOURS.edgeLow, PROBE_EDGE_ALPHAS.low))],
    ["edgeHigh", square(6, 0.5, known(PROBE_COLOURS.edgeHigh, PROBE_EDGE_ALPHAS.high))],
  ]);
  const placed: Array<[string, number, number]> = [
    ["plate", 0, 0],
    ["known", 1, 3],
    ["mixed", 8, 3],
    ["seeThrough", 15, 3],
    ["water", 22, 3],
    ["edgeLow", 8, 11],
    ["edgeHigh", 15, 11],
  ];
  const instances: SceneInstance[] = placed.map(([key, x, z], i) => {
    const side = key === "plate" ? 30 : 6;
    const y = key === "plate" ? 0 : 0.5;
    const cls = PROBE_CLASSES[i] ?? "prop";
    const kind = COLOUR_CLASSES[cls].rgb;
    return {
      uuid: `probe-${key}`,
      name: key,
      meshKey: key,
      rotDeg: 0,
      at: { x, y: 0, z },
      aabb: { min: { x, y, z }, max: { x: x + side, y: y + 0.01, z: z + side } },
      colourClass: cls,
      // the piece's mean colour (what a far box of it shows)
      colour: [...PROBE_COLOURS[key as keyof typeof PROBE_COLOURS]],
      kindColour: [...kind],
      fallbackShare: key === "mixed" ? 0.25 : 0,
      levelId: "l0",
      levelIndex: 0,
      layer: "site",
      role: null,
      elementId: null,
      cell: null,
      stand: "mesh",
    };
  });
  const bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 30, y: 0.51, z: 30 } };
  return {
    origin: "build",
    instances,
    meshes,
    levels: [{ id: "l0", name: "Probe", index: 0, bounds }],
    bounds,
    fallbacks: [],
    meshSource: "colour probe",
    colourMode: "true",
  };
}
