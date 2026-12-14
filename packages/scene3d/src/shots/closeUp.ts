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
const SIDE_WORDS = [
  "north",
  "north-east",
  "east",
  "south-east",
  "south",
  "south-west",
  "west",
  "north-west",
] as const;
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

/**
 * The scene with the figure bar and the door outline standing beside `box`, on its lowest point: a quarter turn
 * anticlockwise from its front (`bearing`, the side its front faces: east of a thing facing south), just behind its
 * front face, so the front three-quarter and the high back three-quarter views both show them; the doorway faces the
 * front.
 */
function withScale(scene: Scene, box: Box3, bearing: number, levelId: string, levelIndex: number): Scene {
  const rad = (b: number): { x: number; z: number } => ({
    x: Math.round(Math.sin((b * Math.PI) / 180)),
    z: Math.round(Math.cos((b * Math.PI) / 180)),
  });
  // the front's direction and the markers' side (the bearings are quarter turns: each along an axis)
  const f = rad(bearing);
  const l = rad(bearing - 90);
  const c = { x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2 };
  const half = (u: { x: number; z: number }): number =>
    Math.abs(u.x) * (box.max.x - box.min.x) * 0.5 + Math.abs(u.z) * (box.max.z - box.min.z) * 0.5;
  const fig = CLOSE_UP.figure;
  const door = CLOSE_UP.door;
  const y0 = box.min.y;
  // the door's middle: beside the thing on that side, just behind its front face
  const along = half(l) + CLOSE_UP.gap + fig.width + 0.3 + door.width / 2;
  const ahead = Math.max(0, half(f) - 0.4);
  /** A box at `a` towards the markers' side and `b` towards the front from the thing's middle, `ha` × `hb` half sides. */
  const block = (a: number, b: number, ha: number, hb: number, y1: number, y2: number): MeshData => {
    const x0 = c.x + l.x * (a - ha) + f.x * (b - hb);
    const x1 = c.x + l.x * (a + ha) + f.x * (b + hb);
    const z0 = c.z + l.z * (a - ha) + f.z * (b - hb);
    const z1 = c.z + l.z * (a + ha) + f.z * (b + hb);
    return cuboid(
      { x: Math.min(x0, x1), y: y1, z: Math.min(z0, z1) },
      { x: Math.max(x0, x1), y: y2, z: Math.max(z0, z1) },
    );
  };
  const bar = door.bar / 2;
  const meshes: Array<[string, MeshData, Rgb]> = [
    // the figure between the thing and the door
    [
      "marker:figure",
      block(half(l) + CLOSE_UP.gap + fig.width / 2, ahead, fig.width / 2, fig.width / 2, y0, y0 + fig.height),
      FIGURE_COLOUR,
    ],
    // the door outline: two posts and a lintel, beyond the figure, facing the front
    [
      "marker:door-a",
      block(along - door.width / 2 + bar, ahead, bar, bar, y0, y0 + door.height),
      DOOR_COLOUR,
    ],
    [
      "marker:door-b",
      block(along + door.width / 2 - bar, ahead, bar, bar, y0, y0 + door.height),
      DOOR_COLOUR,
    ],
    [
      "marker:door-top",
      block(along, ahead, door.width / 2, bar, y0 + door.height - door.bar, y0 + door.height),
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
  const drawn = withScale(scene, box, front.bearing, first.levelId, first.levelIndex);
  // the markers stand beside it: frame them too, and draw what stands round them
  const framed = boxOfPieces(drawn, [
    ...idx,
    ...drawn.instances.map((_, i) => i).slice(scene.instances.length),
  ]);
  const cutaway = { within: grown(framed, CLOSE_UP.around), maxY: Math.max(box.max.y, framed.max.y) + 0.01 };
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
