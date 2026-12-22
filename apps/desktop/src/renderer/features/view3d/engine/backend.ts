/**
 * The thin layer between the engine and the GPU. The engine plans frames and manages residency without touching GL;
 * a backend uploads buffers and executes a DrawList. `gl/glBackend.ts` is the WebGL2 one; tests use a recording fake.
 */
import type { MeshGeometry } from "../sceneSource";
import type { FilterMasks } from "./filters";
import type { DrawList } from "./plan";

export interface FrameUniforms {
  /** Column-major view-projection. */
  viewProj: Float32Array;
  eye: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  /** Pixels one world unit covers at distance 1. */
  pxK: number;
  /** Pieces smaller than this on screen (pixels) are skipped. */
  minPx: number;
  masks: FilterMasks;
  fade: boolean;
  fadeRadius: number;
  /** The selected instance id, or NO_SELECTION. */
  selected: number;
  /** 0..1 rgb. */
  background: readonly [number, number, number];
  /** The ground grid: its height and extent (no grid when `show` is false). */
  grid: { show: boolean; y: number; minX: number; maxX: number; minZ: number; maxZ: number };
  /**
   * The scene drawn is in true colour: meshes draw their per-vertex colours (View3dMesh.colour) where known, the
   * class colour elsewhere; boxes draw the instance colour.
   */
  trueColour: boolean;
  /** 0..1 rgb of each header class, in order (16 × 3): what a surface whose true colour is not known shows. */
  classRgb: Float32Array;
  /** Automatic detail's step the frame was planned at (detail.ts): told back with the frame's time. */
  step: number;
  /** False: the frame is drawn, and timed, but not shown; the canvas keeps the last picture shown. */
  show: boolean;
}

export const NO_SELECTION = 0xffffffff;
/** Frames the graphics card may have unfinished: no more is drawn until it has caught up. */
export const FRAMES_AHEAD = 8;

/** What a readback of the last frame found (tests and the e2e harness). */
export interface FrameSample {
  width: number;
  height: number;
  /** Pixels showing a piece (non-zero id). */
  drawnPixels: number;
  /** Distinct piece ids seen (capped at 4,096). */
  distinctIds: number;
}

export interface RenderBackend {
  readonly label: string;
  isLost(): boolean;
  /** Drawing-buffer size in device pixels. */
  resize(width: number, height: number): void;
  /** A GPU buffer holding the first `byteLength` bytes of `bytes`; returns a handle. */
  createInstanceBuffer(bytes: Uint8Array, byteLength: number): number;
  deleteInstanceBuffer(handle: number): void;
  /** Uploads a shape under a handle (simplify.ts ShapeTable); returns the GPU bytes it took. */
  uploadMesh(handle: number, geom: MeshGeometry): number;
  deleteMesh(handle: number): void;
  draw(u: FrameUniforms, list: DrawList): void;
  /**
   * The graphics card's time of frames finished since the last call, ms (null: done, but how long it took is not
   * known), each with the `step` it was drawn at (a time comes a few frames late). Returns how many are not finished
   * yet, counted up to FRAMES_AHEAD.
   */
  frameTimes(each: (step: number, ms: number | null) => void): number;
  /** How those times are had: from the card's timer, or only from when each frame was seen to be done. */
  timedBy(): "timer" | "fence";
  /** Bytes of the offscreen targets (colour, id, depth). */
  framebufferBytes(): number;
  sample(): FrameSample;
  /**
   * The last frame's offscreen colour (rgba, before the outline pass) and piece ids (+1; 0 is nothing), bottom row
   * first: the e2e pixel probe. Optional: a backend without a readable target leaves it out.
   */
  read?(): { width: number; height: number; rgba: Uint8Array; ids: Uint32Array } | null;
  dispose(): void;
}

/** GPU bytes a mesh takes: positions (and colours) as given, indices 16-bit when every vertex index fits. */
export function meshGpuBytes(geom: MeshGeometry): number {
  const vertices = Math.floor(geom.positions.length / 3);
  return (
    geom.positions.byteLength +
    (geom.colour?.byteLength ?? 0) +
    geom.indices.length * (vertices <= 65_536 ? 2 : 4)
  );
}
