/**
 * The 3D scene as it crosses IPC (shared/ipc.ts View3dHeader, View3dChunk, View3dMesh): a header without per-piece
 * data, instances in chunks of 32 × 32 tiles per level as typed arrays, and meshes by key on demand. Pure, so main's
 * scene worker and the renderer's fake bridge pack scenes the same way.
 */
import {
  COLOUR_CLASSES,
  trueColourReport,
  type Box3,
  type ColourClass,
  type MeshData,
  type Scene,
} from "@slabyrinth/scene3d";
import type { View3dBox, View3dChunk, View3dHeader, View3dMesh } from "./ipc";

/** Chunk side in tiles. */
export const CHUNK_TILES = 32;

/** A chunk's `cell` value (both x and y) for a piece that came from no plan cell. */
export const NO_CELL = -32768;

/** The header fields a packed scene knows (the service adds the ids, the version and the detail state). */
export type PackedHeader = Omit<
  View3dHeader,
  "sceneId" | "version" | "buildId" | "pendingDetail" | "limited"
>;

export interface PackedScene {
  header: PackedHeader;
  chunks: ReadonlyMap<string, View3dChunk>;
  meshes: ReadonlyMap<string, View3dMesh>;
}

/** Plain words for each reason a piece is a box (the header's `boxes.reasons`). */
export const BOX_REASON_WORDS: Readonly<Record<string, string>> = {
  "boxes-requested": "3D is turned off",
  "no-install": "TaleSpire not found",
  "not-read-yet": "not read yet",
  "not-in-index": "not in the game's files",
  "no-parts": "no shape in the game's files",
  "bundle-missing": "a game file is missing",
  "unsupported-format": "stored in a way Slabyrinth can't read yet",
  "decode-failed": "couldn't be read",
  "no-geometry": "size unknown",
  budget: "detail limited to keep Slabyrinth responsive",
};

/** The header's colour classes, in order (a chunk's colourClass indexes it; the viewer packs it in 4 bits). */
export const CLASS_ORDER = Object.keys(COLOUR_CLASSES) as ColourClass[];

export function wireBox(b: Box3): View3dBox {
  return { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] };
}
const finite = (b: Box3): boolean => Number.isFinite(b.min.x) && Number.isFinite(b.max.x);

function meshBounds(positions: Float32Array): View3dBox {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < positions.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k] ?? 0;
      if (v < (min[k] ?? 0)) min[k] = v;
      if (v > (max[k] ?? 0)) max[k] = v;
    }
  return Number.isFinite(min[0]) ? { min, max } : { min: [0, 0, 0], max: [0, 0, 0] };
}

/** Indices as 16-bit when every vertex number fits (half the bytes). */
function compactIndices(indices: Uint32Array, vertices: number): Uint16Array | Uint32Array {
  return vertices <= 0xffff ? Uint16Array.from(indices) : indices;
}

/**
 * A mesh's colours on the wire (scene opened with colour): r, g, b, a per vertex from the shown (lifted) per-vertex
 * colours; a = 0 where the surface's colour is a fallback (the viewer draws the instance's class colour), else its
 * opacity (255 opaque, 1..254 see-through). Null for a mesh without colours (a box, or none read).
 */
export function wireColour(m: MeshData): Uint8Array | null {
  const c = m.colours;
  const n = Math.floor(m.positions.length / 3);
  if (!c || c.alpha.length !== n || c.vertex.length !== n * 3) return null;
  const out = new Uint8Array(n * 4);
  for (let v = 0; v < n; v++) {
    out[v * 4] = c.vertex[v * 3] ?? 0;
    out[v * 4 + 1] = c.vertex[v * 3 + 1] ?? 0;
    out[v * 4 + 2] = c.vertex[v * 3 + 2] ?? 0;
    out[v * 4 + 3] = (c.fallback[v] ?? 0) === 1 ? 0 : Math.max(1, c.alpha[v] ?? 255);
  }
  return out;
}

/** Plain words about what a true-colour scene could not show in the game's colours (the header's `trueColour`). */
export function trueColourHeader(
  scene: Scene,
  /** Asset ids whose shapes or colours are still to be read: "not read yet", never "not known". */
  pending: ReadonlySet<string> = new Set(),
): NonNullable<View3dHeader["trueColour"]> | null {
  const r = trueColourReport(scene);
  if (!r) return null;
  let waiting = 0;
  for (const i of scene.instances) if ((i.fallbackShare ?? 0) >= 1 && pending.has(i.uuid)) waiting++;
  const unknown = r.fallbackPieces - waiting;
  const parts: string[] = [];
  if (waiting > 0)
    parts.push(
      waiting === r.pieces
        ? "The game's colours aren't read yet, so every piece keeps its colour by kind until they are"
        : `${String(waiting)} of ${String(r.pieces)} pieces are in their colour by kind until their game colours are read`,
    );
  if (r.pieces > 0 && unknown === r.pieces)
    parts.push("No piece's game colours are known here, so every piece keeps its colour by kind");
  else if (unknown > 0)
    parts.push(
      `${String(unknown)} of ${String(r.pieces)} pieces are partly or wholly in their colour by kind (their game colours aren't known)`,
    );
  if (r.waterSheets > 0)
    parts.push(
      `${String(r.waterSheets)} water ${r.waterSheets === 1 ? "cell is" : "cells are"} tinted blue (TaleSpire's water is set on the board, not in the slab)`,
    );
  return {
    fallbackPieces: r.fallbackPieces,
    waterSheets: r.waterSheets,
    note: parts.length === 0 ? "Every piece is shown in its game colours." : `${parts.join("; ")}.`,
  };
}

/** The bytes a chunk or mesh adds to a reply (typed arrays, plus its strings at two bytes a character). */
export function wireBytes(x: View3dChunk | View3dMesh): number {
  if ("positions" in x)
    return x.positions.byteLength + x.indices.byteLength + (x.colour?.byteLength ?? 0) + x.key.length * 2;
  const strings = [...x.layers, ...x.names, ...x.elements, ...x.roles].reduce((n, s) => n + s.length * 2, 0);
  return (
    x.mesh.byteLength +
    x.transform.byteLength +
    x.colour.byteLength +
    x.colourClass.byteLength +
    x.level.byteLength +
    x.layer.byteLength +
    x.name.byteLength +
    x.element.byteLength +
    x.role.byteLength +
    x.cell.byteLength +
    strings
  );
}

/** Packs a scene for the wire. Deterministic: the same scene gives the same header, chunks and meshes. */
export function packScene(
  scene: Scene,
  /** Asset ids still being read (a colour scene's header says "not read yet" for them). */
  pending: ReadonlySet<string> = new Set(),
): PackedScene {
  const trueColour = scene.colourMode === "true";
  const meshKeys = [...scene.meshes.keys()].sort();
  const meshIndex = new Map(meshKeys.map((k, i) => [k, i]));
  const meshes = new Map<string, View3dMesh>();
  const meshRows: PackedHeader["meshes"] = meshKeys.map((key) => {
    const m = scene.meshes.get(key);
    const positions = m ? m.positions : new Float32Array(0);
    const indices = compactIndices(m ? m.indices : new Uint32Array(0), positions.length / 3);
    const colour = trueColour && m ? wireColour(m) : null;
    const mesh: View3dMesh = colour ? { key, positions, indices, colour } : { key, positions, indices };
    meshes.set(key, mesh);
    return {
      key,
      triangles: indices.length / 3,
      bytes: wireBytes(mesh),
      box: key.startsWith("box:"),
      bounds: meshBounds(positions),
    };
  });

  // instances by chunk (level, then 32-tile square), in scene order inside each chunk
  const byChunk = new Map<string, { levelIndex: number; idx: number[] }>();
  scene.instances.forEach((inst, i) => {
    const cx = Math.floor(inst.at.x / CHUNK_TILES);
    const cz = Math.floor(inst.at.z / CHUNK_TILES);
    const id = `L${String(inst.levelIndex)}:${String(cx)}:${String(cz)}`;
    let c = byChunk.get(id);
    if (!c) byChunk.set(id, (c = { levelIndex: inst.levelIndex, idx: [] }));
    c.idx.push(i);
  });
  const chunkIds = [...byChunk.keys()].sort((a, b) => {
    const ca = byChunk.get(a);
    const cb = byChunk.get(b);
    return (ca?.levelIndex ?? 0) - (cb?.levelIndex ?? 0) || (a < b ? -1 : a > b ? 1 : 0);
  });
  const chunks = new Map<string, View3dChunk>();
  const chunkRows: PackedHeader["chunks"] = [];
  let triangles = 0;
  for (const id of chunkIds) {
    const c = byChunk.get(id);
    if (!c) continue;
    const n = c.idx.length;
    const chunk: View3dChunk = {
      id,
      count: n,
      mesh: new Uint32Array(n),
      transform: new Float32Array(n * 4),
      colour: new Uint8Array(n * 3),
      colourClass: new Uint8Array(n),
      level: new Uint8Array(n),
      layer: new Uint8Array(n),
      layers: [],
      name: new Uint32Array(n),
      names: [],
      element: new Int32Array(n),
      elements: [],
      role: new Int8Array(n),
      roles: [],
      cell: new Int16Array(n * 2),
    };
    const tables = {
      layers: new Map<string, number>(),
      names: new Map<string, number>(),
      elements: new Map<string, number>(),
      roles: new Map<string, number>(),
    };
    const lookup = (t: Map<string, number>, list: string[], s: string): number => {
      let k = t.get(s);
      if (k === undefined) {
        k = list.length;
        t.set(s, k);
        list.push(s);
      }
      return k;
    };
    const box = {
      min: { x: Infinity, y: Infinity, z: Infinity },
      max: { x: -Infinity, y: -Infinity, z: -Infinity },
    };
    c.idx.forEach((si, j) => {
      const inst = scene.instances[si];
      if (!inst) return;
      const mi = meshIndex.get(inst.meshKey) ?? 0;
      chunk.mesh[j] = mi;
      triangles += meshRows[mi]?.triangles ?? 0;
      chunk.transform.set([inst.at.x, inst.at.y, inst.at.z, inst.rotDeg], j * 4);
      chunk.colour.set(inst.colour, j * 3);
      chunk.colourClass[j] = Math.max(0, CLASS_ORDER.indexOf(inst.colourClass));
      chunk.level[j] = Math.min(255, inst.levelIndex);
      chunk.layer[j] = lookup(tables.layers, chunk.layers, inst.layer);
      chunk.name[j] = lookup(tables.names, chunk.names, inst.name);
      chunk.element[j] =
        inst.elementId === null ? -1 : lookup(tables.elements, chunk.elements, inst.elementId);
      // the placement's own role (realize set it); a slab's piece has none
      chunk.role[j] = inst.role === null ? -1 : lookup(tables.roles, chunk.roles, inst.role);
      const cell = inst.cell;
      chunk.cell[j * 2] = cell ? cell[0] : NO_CELL;
      chunk.cell[j * 2 + 1] = cell ? cell[1] : NO_CELL;
      const a = inst.aabb;
      box.min.x = Math.min(box.min.x, a.min.x);
      box.min.y = Math.min(box.min.y, a.min.y);
      box.min.z = Math.min(box.min.z, a.min.z);
      box.max.x = Math.max(box.max.x, a.max.x);
      box.max.y = Math.max(box.max.y, a.max.y);
      box.max.z = Math.max(box.max.z, a.max.z);
    });
    chunks.set(id, chunk);
    chunkRows.push({
      id,
      levelIndex: c.levelIndex,
      bounds: wireBox(box),
      instances: n,
      bytes: wireBytes(chunk),
    });
  }

  const boxes = scene.instances.filter((i) => i.stand === "box").length;
  const reasons = new Map<string, number>();
  for (const f of scene.fallbacks) reasons.set(f.reason, (reasons.get(f.reason) ?? 0) + f.count);
  const reasonRows = [...reasons.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([reason, pieces]) => ({ reason, pieces }));
  return {
    header: {
      levels: scene.levels.map((l) => ({
        id: l.id,
        name: l.name,
        index: l.index,
        bounds: finite(l.bounds) ? wireBox(l.bounds) : null,
      })),
      bounds: finite(scene.bounds) ? wireBox(scene.bounds) : null,
      classes: CLASS_ORDER.map((id) => {
        const c = COLOUR_CLASSES[id];
        return { id, label: c.label, rgb: [c.rgb[0], c.rgb[1], c.rgb[2]] };
      }),
      meshes: meshRows,
      chunks: chunkRows,
      counts: { instances: scene.instances.length, boxes, triangles },
      boxes: {
        pieces: boxes,
        kinds: scene.fallbacks.length,
        reasons: reasonRows,
        note: boxNote(boxes, scene.instances.length, reasonRows),
      },
      ...(trueColour ? { trueColour: trueColourHeader(scene, pending) } : {}),
    },
    chunks,
    meshes,
  };
}

/** One plain sentence about the boxes. */
export function boxNote(
  boxes: number,
  total: number,
  reasons: ReadonlyArray<{ reason: string; pieces: number }>,
): string {
  if (boxes === 0) return "Every piece is shown with its game shape.";
  const why = reasons
    .slice(0, 3)
    .map((r) => `${String(r.pieces)} ${BOX_REASON_WORDS[r.reason] ?? r.reason}`)
    .join(", ");
  if (boxes === total) return `Every piece is shown as a box of its real size (${why}).`;
  return `${String(boxes)} of ${String(total)} pieces are shown as boxes of their real size (${why}).`;
}

/**
 * The items asked for, in the order asked, while they fit in `capBytes` (the first always goes, so a reply is never
 * empty); the rest in `more`, unknown ids dropped.
 */
export function takeWithin<T extends View3dChunk | View3dMesh>(
  ids: readonly string[],
  get: (id: string) => T | undefined,
  capBytes: number,
): { items: T[]; more: string[] } {
  const items: T[] = [];
  const more: string[] = [];
  let used = 0;
  for (const id of ids) {
    const x = get(id);
    if (!x) continue;
    const b = wireBytes(x);
    if (more.length > 0 || (items.length > 0 && used + b > capBytes)) {
      more.push(id);
      continue;
    }
    items.push(x);
    used += b;
  }
  return { items, more };
}
