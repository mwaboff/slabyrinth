/**
 * Close-ups (generator 8, design §5.1): one thing (a placed assembly's pieces, or a design laid out alone) in three
 * views, as the experiment kit looked at what it built: front three-quarter (from its front, turned an eighth), side
 * (a quarter from its front), and a high back three-quarter. Each is framed on the thing with its surroundings
 * (CLOSE_UP.around tiles each side), what stands wholly above its top cut away. Beside it, on its lowest point, stand
 * a figure bar CLOSE_UP.figure tall and a door outline CLOSE_UP.door wide and tall (markers: never counted by a
 * check), so its scale reads at a glance. Its front is the planner's (the side its doors and windows face, else the
 * side most of it shows from). General over parts: nothing here knows what the thing is.
 */
import { boxOfPieces } from "../geom/box";
import { cuboid } from "../geom/mesh";
import { frameBox } from "../raster/camera";
import type { Box3, MeshData, Rgb, Scene, SceneInstance, ShotSpec } from "../types/index";
import { frontOf, grown, padded, type Thing } from "./planner";
import type { ShotSize } from "./presets";

export const CLOSE_UP = {
  /** Surroundings drawn round the thing, tiles each side. */
  around: 2,
  /** View elevations (degrees): front three-quarter, side, high back three-quarter. */
  frontElevation: 25,
  sideElevation: 15,
  backElevation: 55,
  /** The figure bar: a person's height in tiles (1 tile = 5 ft), and its width. */
  figure: { height: 1.2, width: 0.3 },
  /** The door outline: a doorway 1 tile wide and 2 tall, drawn as bars this thick. */
  door: { width: 1, height: 2, bar: 0.08 },
  /** How far beside the thing (tiles) the markers stand. */
  gap: 0.5,
} as const;

const FIGURE_COLOUR: Rgb = [255, 204, 0];
const DOOR_COLOUR: Rgb = [245, 245, 245];

/** Words for a bearing (the side the camera looks from), to the nearest eighth. */
const SIDE_WORDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"] as const;
export const sideWords = (bearing: number): string =>
  SIDE_WORDS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8] ?? "south";

/** A close-up: the thing's pieces, its box, its three views, and the scene they are drawn from (markers added). */
export interface CloseUp {
  /** Indexes into the original scene's instances (the markers come after them). */
  instances: number[];
  box: Box3;
  views: ShotSpec[];
  scene: Scene;
}

function marker(id: string, mesh: MeshData, colour: Rgb, levelId: string, levelIndex: number): SceneInstance {
  const b = boxOfMesh(mesh);
  return {
    uuid: id,
    name: id,
    meshKey: id,
    rotDeg: 0,
    at: { x: 0, y: 0, z: 0 },
    aabb: b,
    colourClass: "marker",
    colour,
    levelId,
    levelIndex,
    layer: "site",
    role: "marker",
    elementId: null,
    cell: null,
    stand: "mesh",
  };
}

function boxOfMesh(m: MeshData): Box3 {
  const p = m.positions;
  const b: Box3 = {
    min: { x: Infinity, y: Infinity, z: Infinity },
    max: { x: -Infinity, y: -Infinity, z: -Infinity },
  };
  for (let i = 0; i + 2 < p.length; i += 3) {
    const x = p[i] ?? 0;
    const y = p[i + 1] ?? 0;
    const z = p[i + 2] ?? 0;
    b.min = { x: Math.min(b.min.x, x), y: Math.min(b.min.y, y), z: Math.min(b.min.z, z) };
    b.max = { x: Math.max(b.max.x, x), y: Math.max(b.max.y, y), z: Math.max(b.max.z, z) };
  }
  return b;
}

/** The scene with the figure bar and the door outline standing beside `box` (east of it, on its lowest point). */
function withScale(scene: Scene, box: Box3, levelId: string, levelIndex: number): Scene {
  const x0 = box.max.x + CLOSE_UP.gap;
  const y0 = box.min.y;
  const cz = (box.min.z + box.max.z) / 2;
  const f = CLOSE_UP.figure;
  const d = CLOSE_UP.door;
  const meshes: Array<[string, MeshData, Rgb]> = [
    [
      "marker:figure",
      cuboid({ x: x0, y: y0, z: cz - d.width / 2 - f.width - 0.2 }, { x: x0 + f.width, y: y0 + f.height, z: cz - d.width / 2 - 0.2 }),
      FIGURE_COLOUR,
    ],
    // the door outline: two posts and a lintel, in the plane facing east-west beside the figure
    [
      "marker:door-a",
      cuboid({ x: x0, y: y0, z: cz - d.width / 2 }, { x: x0 + d.bar, y: y0 + d.height, z: cz - d.width / 2 + d.bar }),
      DOOR_COLOUR,
    ],
    [
      "marker:door-b",
      cuboid({ x: x0, y: y0, z: cz + d.width / 2 - d.bar }, { x: x0 + d.bar, y: y0 + d.height, z: cz + d.width / 2 }),
      DOOR_COLOUR,
    ],
    [
      "marker:door-top",
      cuboid({ x: x0, y: y0 + d.height - d.bar, z: cz - d.width / 2 }, { x: x0 + d.bar, y: y0 + d.height, z: cz + d.width / 2 }),
      DOOR_COLOUR,
    ],
  ];
  const all = new Map(scene.meshes);
  const added: SceneInstance[] = [];
  for (const [id, mesh, colour] of meshes) {
    all.set(id, mesh);
    added.push(marker(id, mesh, colour, levelId, levelIndex));
  }
  return { ...scene, instances: [...scene.instances, ...added], meshes: all };
}

/**
 * The close-up of the pieces `belongs` picks (a placement's own, or a design alone's), named `name` in the captions;
 * null when it picks none.
 */
export function closeUpOf(
  scene: Scene,
  name: string,
  belongs: (inst: SceneInstance) => boolean,
  size: ShotSize,
): CloseUp | null {
  const idx: number[] = [];
  scene.instances.forEach((inst, i) => {
    if (belongs(inst)) idx.push(i);
  });
  const first = scene.instances[idx[0] ?? -1];
  if (!first) return null;
  const box = boxOfPieces(scene, idx);
  const thing: Thing = { id: name, instances: idx, box };
  const front = frontOf(scene, thing);
  const drawn = withScale(scene, box, first.levelId, first.levelIndex);
  // the markers stand east of it: frame them too
  const framed: Box3 = {
    min: box.min,
    max: {
      x: box.max.x + CLOSE_UP.gap + CLOSE_UP.figure.width,
      y: Math.max(box.max.y, box.min.y + CLOSE_UP.door.height),
      z: box.max.z,
    },
  };
  const cutaway = { within: grown(box, CLOSE_UP.around), maxY: box.max.y + 0.01 };
  const view = (k: number, bearing: number, elevation: number, words: string): ShotSpec => ({
    id: `close-${String(k)}`,
    rule: "close",
    caption: `${name} ${words} from the ${sideWords(bearing)}`,
    camera: frameBox(padded(framed, 0.5), {
      bearingDeg: bearing,
      elevationDeg: elevation,
      projection: size.projection ?? "ortho",
      width: size.width,
      height: size.height,
    }),
    cutaway,
    width: size.width,
    height: size.height,
    targets: [name],
  });
  return {
    instances: idx,
    box,
    scene: drawn,
    views: [
      view(1, front.bearing + 45, CLOSE_UP.frontElevation, "front three-quarter"),
      view(2, front.bearing + 90, CLOSE_UP.sideElevation, "side"),
      view(3, front.bearing + 225, CLOSE_UP.backElevation, "high back three-quarter"),
    ],
  };
}
