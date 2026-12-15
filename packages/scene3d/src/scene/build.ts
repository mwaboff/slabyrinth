/**
 * The scene of a build (a resolved plan and its realized placements) or of a slab (decoded assets only). One builder:
 * both list their pieces as `ScenePiece`s and `assembleScene` asks the mesh source once for every distinct asset,
 * places each mesh by the game's rule, and stands a box of the collider in for every piece without a mesh.
 */
import {
  LevelGrid,
  emptyBox,
  growBox,
  loadOrientation,
  rotToDegrees,
  worldTurn,
  type Material,
  type OrientationCalibration,
  type PlacementRole,
  type PlacementSet,
  type ResolvedPlan,
  type SlabAsset,
} from "@slabyrinth/core";
import type {
  Box3,
  ColourMode,
  Fallback,
  MeshData,
  MeshLookup,
  MeshSource,
  PieceGeom,
  Rgb,
  Scene,
  SceneInstance,
  SceneLevel,
  SurfaceDetail,
  Vec3,
} from "../types/index";
import { legible } from "../geom/colourSpace";
import { pieceClass } from "./classify";
import { pieceColour } from "./colour";
import { cuboid, meshBox } from "../geom/mesh";
import { tileAsDrawn } from "../geom/gameGrid";
import { boxMesh, placedBox, placementOffset } from "./place";
import type { PieceLookup } from "./pieces";

/** One piece to place: where the build or slab stores it and what it came from. */
export interface ScenePiece {
  uuid: string;
  /** Stored position (tiles), as the slab holds it. */
  stored: Vec3;
  /** The turn in the world, degrees clockwise seen from above (a stored rotation through core `worldTurn`). */
  rotDeg: number;
  /** The stored rotation `rotDeg` was turned from (absent: the same as rotDeg). */
  storedRot?: number;
  levelId: string;
  layer: string;
  role: PlacementRole | null;
  elementId: string | null;
  cell: readonly [number, number] | null;
  material: Material | null;
  /** The geometry the compiler placed it with (else the piece lookup's). */
  geom: PieceGeom | null;
  /** The compiler's name for it (else the piece lookup's). */
  name: string | null;
}

/** A small cube for a piece nobody knows the size of (reported as "no-geometry"). */
const UNKNOWN_GEOM: PieceGeom = {
  size: { x: 0.5, y: 0.5, z: 0.5 },
  originAt: "center",
  boundsCenter: { x: 0, y: 0.25, z: 0 },
};

/**
 * A piece's share of surface drawn in its by-kind colour in the true-colour view: all of it when its colours were not
 * read (a box, a source or piece without them), else its fallback area over its whole area.
 */
export function fallbackShareOf(m: MeshData | undefined, stand: "mesh" | "box"): number {
  const c = m?.colours;
  if (stand === "box" || !c) return 1;
  const all = c.area + c.fallbackArea;
  return all > 0 ? c.fallbackArea / all : 1;
}

/** A mesh's colours as the true-colour view shows them (scene/../geom `legible`: dark ones lifted), memoised per colour. */
function shownColours(m: MeshData, memo: Map<number, Rgb>): MeshData {
  const c = m.colours;
  if (!c) return m;
  const lift = (src: Uint8Array): Uint8Array => {
    const out = new Uint8Array(src.length);
    for (let i = 0; i + 2 < src.length; i += 3) {
      const key = ((src[i] ?? 0) << 16) | ((src[i + 1] ?? 0) << 8) | (src[i + 2] ?? 0);
      let v = memo.get(key);
      if (!v) memo.set(key, (v = legible([src[i] ?? 0, src[i + 1] ?? 0, src[i + 2] ?? 0])));
      out[i] = v[0];
      out[i + 1] = v[1];
      out[i + 2] = v[2];
    }
    return out;
  };
  return {
    positions: m.positions,
    indices: m.indices,
    colours: { ...c, vertex: lift(c.vertex), submesh: lift(c.submesh), rgb: legible(c.rgb) },
  };
}

/** Where the game draws a piece: a tile on the game's grid and quarter turns (geom/gameGrid.ts), a prop as stored. */
function drawnAt(p: ScenePiece, geom: PieceGeom): { stored: Vec3; rotDeg: number } {
  if (geom.originAt !== "minCorner") return p;
  const storedRot = p.storedRot ?? p.rotDeg;
  const d = tileAsDrawn(p.stored, storedRot);
  // the world turn keeps the stored turn's sense (core worldTurn: stored × rotSense)
  const sense = storedRot !== 0 ? p.rotDeg / storedRot : 1;
  return { stored: d.stored, rotDeg: d.rot * sense };
}

/** Builds the scene of `pieces` (in their order) on `levels` (lowest first). */
export async function assembleScene(
  origin: Scene["origin"],
  pieces: readonly ScenePiece[],
  levels: ReadonlyArray<{ id: string; name: string }>,
  lookup: PieceLookup,
  source: MeshSource,
  colour: Pick<SceneOptions, "colour" | "surfaceDetail" | "asStored"> = {},
): Promise<Scene> {
  const trueColour = colour.colour === "true";
  const liftMemo = new Map<number, Rgb>();
  const uuids = [...new Set(pieces.map((p) => p.uuid.toLowerCase()))].sort();
  const found: ReadonlyMap<string, MeshLookup> = await source.load(uuids);
  const meshes = new Map<string, MeshData>();
  const boxes = new Map<string, Box3>();
  const localBox = (key: string, m: MeshData): Box3 => {
    let b = boxes.get(key);
    if (!b) boxes.set(key, (b = meshBox(m)));
    return b;
  };
  const fallbacks = new Map<string, Fallback>();
  const levelIndex = new Map(levels.map((l, i) => [l.id, i]));
  const levelBoxes = levels.map(() => emptyBox());
  const bounds = emptyBox();
  const instances: SceneInstance[] = [];
  for (const p of pieces) {
    const uuid = p.uuid.toLowerCase();
    const info = lookup.info(uuid);
    const name = p.name ?? info.name;
    const hit = found.get(uuid) ?? { kind: "box", reason: "not-in-index" };
    let meshKey: string;
    let geom: PieceGeom;
    if (hit.kind === "mesh") {
      meshKey = uuid;
      if (!meshes.has(uuid)) meshes.set(uuid, trueColour ? shownColours(hit.mesh, liftMemo) : hit.mesh);
      geom = hit.geom ?? p.geom ?? info.geom ?? UNKNOWN_GEOM;
    } else {
      const g = p.geom ?? info.geom;
      geom = g ?? UNKNOWN_GEOM;
      meshKey = g ? `box:${uuid}` : "box:?";
      if (!meshes.has(meshKey))
        meshes.set(
          meshKey,
          g ? boxMesh(g) : cuboid({ x: -0.25, y: 0, z: -0.25 }, { x: 0.25, y: 0.5, z: 0.25 }),
        );
      const f = fallbacks.get(uuid);
      if (f) f.count++;
      else {
        const entry: Fallback = { uuid, name, reason: g ? hit.reason : "no-geometry", count: 1 };
        if (hit.detail !== undefined) entry.detail = hit.detail;
        fallbacks.set(uuid, entry);
      }
    }
    const mesh = meshes.get(meshKey);
    if (!mesh) continue;
    const { stored, rotDeg } = colour.asStored === true ? p : drawnAt(p, geom);
    const at = placementOffset(geom, stored, rotDeg);
    const aabb = placedBox(localBox(meshKey, mesh), rotDeg, at);
    const li = levelIndex.get(p.levelId) ?? 0;
    const cls = pieceClass({ role: p.role, layer: p.layer, material: p.material, facts: info.facts, geom });
    const kindColour = pieceColour(cls, uuid);
    const stand = hit.kind === "mesh" ? ("mesh" as const) : ("box" as const);
    const share = trueColour ? fallbackShareOf(mesh, stand) : 0;
    instances.push({
      uuid,
      name,
      meshKey,
      rotDeg,
      at,
      aabb,
      colourClass: cls,
      colour: trueColour && share < 1 ? (mesh.colours?.rgb ?? kindColour) : kindColour,
      ...(trueColour ? { kindColour, fallbackShare: share } : {}),
      levelId: p.levelId,
      levelIndex: li,
      layer: p.layer,
      role: p.role,
      elementId: p.elementId,
      cell: p.cell,
      stand,
    });
    const lb = levelBoxes[li];
    if (lb) growBox(lb, aabb);
    growBox(bounds, aabb);
  }
  const sceneLevels: SceneLevel[] = levels.map((l, i) => ({
    id: l.id,
    name: l.name,
    index: i,
    bounds: levelBoxes[i] ?? emptyBox(),
  }));
  return {
    origin,
    instances,
    meshes,
    levels: sceneLevels,
    bounds,
    fallbacks: [...fallbacks.values()].sort((a, b) => b.count - a.count || a.uuid.localeCompare(b.uuid)),
    meshSource: source.label,
    ...(trueColour
      ? {
          colourMode: "true" as const,
          ...(colour.surfaceDetail ? { surfaceDetail: colour.surfaceDetail } : {}),
        }
      : {}),
  };
}

/** How a scene reads the build or slab it draws. */
export interface SceneOptions {
  /**
   * The orientation calibration the build was compiled with (default: the bundled one, as realize's default): its
   * rotSense turns a stored rotation into the world turn (core `worldTurn`), as realize places the piece.
   */
  orientation?: OrientationCalibration;
  /**
   * How pieces are coloured (default "kind": by class). "true": the colours the source read from the game's textures
   * (the source must have been opened to read them), dark ones lifted to stay legible; a piece without them is grey.
   */
  colour?: ColourMode;
  /** In "true": per vertex (default), per sub-mesh, or one colour per piece. */
  surfaceDetail?: SurfaceDetail;
  /**
   * true: draw every piece where it is stored, tiles at their stored fractions and in-between turns (for debugging, and
   * to compare with the game's view). Default: tiles where the game draws them (geom/gameGrid.ts: x and z on the half
   * tile, height on the quarter, turns at the quarter turn below), props as stored; the checks measure that scene.
   */
  asStored?: boolean;
}

/** The scene of a build: every realized placement, in the set's order, coloured by role, layer and material. */
export function sceneFromBuild(
  resolved: ResolvedPlan,
  set: PlacementSet,
  lookup: PieceLookup,
  source: MeshSource,
  opts: SceneOptions = {},
): Promise<Scene> {
  const orientation = opts.orientation ?? loadOrientation().orientation;
  const levels = resolved.levels
    .map((l, i) => ({ l, i }))
    .sort((a, b) => a.l.elevation - b.l.elevation || a.i - b.i)
    .map(({ l }) => l);
  const grids = new Map(levels.map((l) => [l.id, new LevelGrid(l)]));
  const pieces: ScenePiece[] = [];
  for (const lv of set.levels) {
    const grid = grids.get(lv.levelId);
    for (const p of lv.placements) {
      const cell = p.source.cell ?? null;
      const placed = set.placed?.get(p);
      pieces.push({
        uuid: p.asset,
        stored: { x: p.x, y: p.y, z: p.z },
        rotDeg: worldTurn(p.rot, orientation),
        storedRot: p.rot,
        levelId: p.levelId,
        layer: p.layer ?? "site",
        role: p.role,
        elementId: p.source.elementId ?? null,
        cell,
        material: cell && grid ? grid.cell(cell[0], cell[1]).material : null,
        geom: placed?.geom ?? null,
        name: placed?.name ?? null,
      });
    }
  }
  return assembleScene(
    "build",
    pieces,
    levels.map((l) => ({ id: l.id, name: l.name })),
    lookup,
    source,
    opts,
  );
}

/** The scene of decoded slab assets (one paste origin), classed by catalog facts alone. */
export function sceneFromSlab(
  assets: readonly SlabAsset[],
  lookup: PieceLookup,
  source: MeshSource,
  opts: SceneOptions = {},
): Promise<Scene> {
  const orientation = opts.orientation ?? loadOrientation().orientation;
  const pieces: ScenePiece[] = assets.map((a) => ({
    uuid: a.uuid,
    stored: { x: a.sx / 100, y: a.sy / 100, z: a.sz / 100 },
    rotDeg: worldTurn(rotToDegrees(a.rot), orientation),
    storedRot: rotToDegrees(a.rot),
    levelId: "slab",
    layer: "site",
    role: null,
    elementId: null,
    cell: null,
    material: null,
    geom: null,
    name: null,
  }));
  return assembleScene("slab", pieces, [{ id: "slab", name: "Slab" }], lookup, source, opts);
}
