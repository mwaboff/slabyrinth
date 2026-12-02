/**
 * Does each piece earn its place? For every placed piece, the pixels at which it is the visible surface over a fixed
 * set of views chosen to match how a board is seen in TaleSpire (`visibilityViews`), against the pixels it would cover
 * alone in the same view (the rasteriser's `coverage`). A piece no view shows is spend nobody sees.
 *
 * The view set (VISIBILITY_VIEWS, documented in docs/internal/spikes/overlap-report.md with its stability numbers):
 *   - a ring of outside views: 16 compass bearings at 35°, 47.5° and 60° up (a GM's camera over a board), and
 *     straight down;
 *   - the same idea with the upper floors hidden, one cut at a time: players hide what is above a height to look into
 *     rooms, decks and holds, so a piece inside a hull or a house is visible if any cut shows it. A cut is a height;
 *     a piece whose box starts at or above it is hidden (the game hides by height too). The cut heights are where a
 *     level, a building's upper storey or a roof starts; each cut is seen from 8 bearings at 55° and from straight
 *     down.
 * Half as many bearings and two elevations called a fifth more pieces never seen than this set; twice as many, a tenth
 * fewer (slivers at seams, seen from one bearing): this is the cheapest set within a tenth of where the count settles.
 * Every view is orthographic at a fixed density (PIXELS_PER_TILE), so a piece's pixel count means the same on a small
 * map and a large one; a view larger than MAX_SIDE pixels is drawn at a lower density (reported per view).
 *
 * See-through surfaces (water, glass) are drawn opaque here (the by-kind view): what is under water counts as hidden.
 */
import { objectOf } from "@slabyrinth/core/objects";
import { renderScene } from "../../raster/raster";
import { frameBox, viewBasis } from "../../raster/camera";
import { emptyBox, growBox } from "../../geom/box";
import type { Box3, Camera, Scene, SceneInstance, Vec3 } from "../../types/index";

/** The fixed view set (see the header). `density` 2 doubles every ring (the stability measure). */
export const VISIBILITY_VIEWS = {
  ringBearings: 16,
  ringElevations: [35, 47.5, 60] as readonly number[],
  cutBearings: 8,
  cutElevation: 55,
  /** Pixels per tile of every view (8: a one-tile wall face is 64 pixels). */
  pixelsPerTile: 8,
  /** Longest side of a view's picture; a larger board is drawn at a lower density. */
  maxSide: 2048,
  /** Cut heights closer than this (tiles) are one cut. */
  cutMerge: 0.5,
  /** At most this many cuts (evenly chosen from the lowest to the highest when there are more). */
  maxCuts: 8,
} as const;

/** How a piece is classed by what the views show of it. */
export const VISIBILITY_CLASSES = {
  /**
   * "barely visible": the best view shows less than this share of what the piece would show alone there. Below 5% a
   * piece is a sliver at a seam (a plug's rim, a fill's edge between tiles): it adds nothing a viewer could name.
   */
  barelyShare: 0.05,
} as const;

export type VisibilityClass = "never" | "barely" | "visible";

export interface VisibilityView {
  id: string;
  bearingDeg: number;
  elevationDeg: number;
  /** Pieces whose box starts at or above this height are hidden (null: nothing hidden). */
  cutBelow: number | null;
  camera: Camera;
  width: number;
  height: number;
  /** Pixels per tile this view was drawn at. */
  pixelsPerTile: number;
}

export interface VisibilityOptions {
  /** 1 (default) or 2: every ring of bearings doubled and the ring's elevations sampled twice as finely. */
  density?: number;
  /** More ring elevations (degrees) than the set's: a sensitivity measure (a low camera, 25°, sees under eaves). */
  extraElevations?: readonly number[];
  pixelsPerTile?: number;
  maxSide?: number;
  now?: () => number;
}

/** Pieces left out of the measure (and drawn in no view): markers, which the game does not show. */
export const counted = (inst: SceneInstance): boolean => inst.role !== "marker";

/**
 * Where the board is cut to look below: the bottom of each level above the lowest, of each building's upper storeys
 * and of each roof, read from the pieces' own levels and paste layers; merged within `cutMerge`, at most `maxCuts`.
 */
export function cutHeights(scene: Scene, maxCuts: number = VISIBILITY_VIEWS.maxCuts): number[] {
  const lowest = new Map<string, number>();
  const low = (key: string, y: number): void => {
    const v = lowest.get(key);
    if (v === undefined || y < v) lowest.set(key, y);
  };
  for (const inst of scene.instances) {
    if (!counted(inst)) continue;
    const y = inst.aabb.min.y;
    if (inst.levelIndex > 0 && (inst.role === "floor" || inst.colourClass === "floor"))
      low(`level:${String(inst.levelIndex)}`, y);
    const owner = objectOf(inst.elementId ?? undefined) ?? "";
    if (inst.layer === "roof") low(`roof:${owner}`, y);
    else if (inst.layer.startsWith("storey:") && inst.layer !== "storey:0") low(`${inst.layer}:${owner}`, y);
  }
  const bottom = scene.bounds.min.y;
  const hs = [...lowest.values()].filter((h) => h > bottom + VISIBILITY_VIEWS.cutMerge).sort((a, b) => a - b);
  const merged: number[] = [];
  for (const h of hs) {
    const last = merged[merged.length - 1];
    if (last === undefined || h - last >= VISIBILITY_VIEWS.cutMerge) merged.push(h);
  }
  if (merged.length <= maxCuts) return merged;
  return Array.from(
    { length: maxCuts },
    (_, i) => merged[Math.round((i * (merged.length - 1)) / (maxCuts - 1))] ?? 0,
  );
}

/** The box of the pieces a cut leaves (all counted pieces when `cut` is null). */
function shownBox(scene: Scene, cut: number | null): Box3 {
  const b = emptyBox();
  for (const inst of scene.instances) if (counted(inst) && keptBy(inst, cut)) growBox(b, inst.aabb);
  return b;
}

const keptBy = (inst: SceneInstance, cut: number | null): boolean =>
  cut === null || inst.aabb.min.y < cut - 1e-3;

/** An orthographic camera over `box` from a bearing and elevation, and the picture size at `ppt` pixels per tile. */
function viewOf(
  box: Box3,
  bearingDeg: number,
  elevationDeg: number,
  ppt: number,
  maxSide: number,
): Pick<VisibilityView, "camera" | "width" | "height" | "pixelsPerTile"> {
  const cam = frameBox(box, {
    bearingDeg,
    elevationDeg,
    projection: "ortho",
    width: 1000,
    height: 1000,
    margin: 0,
  });
  const v = viewBasis(cam);
  let r = 0;
  let u = 0;
  for (let c = 0; c < 8; c++) {
    const p = {
      x: (c & 1 ? box.max.x : box.min.x) - cam.target.x,
      y: (c & 2 ? box.max.y : box.min.y) - cam.target.y,
      z: (c & 4 ? box.max.z : box.min.z) - cam.target.z,
    };
    r = Math.max(r, Math.abs(p.x * v.right.x + p.y * v.right.y + p.z * v.right.z));
    u = Math.max(u, Math.abs(p.x * v.up.x + p.y * v.up.y + p.z * v.up.z));
  }
  r = Math.max(r, 0.5) * 1.02;
  u = Math.max(u, 0.5) * 1.02;
  const density = Math.min(ppt, maxSide / (2 * r), maxSide / (2 * u));
  const height = Math.max(16, Math.ceil(2 * u * density));
  const width = Math.max(16, Math.ceil(2 * r * density));
  // the projector's scale is height / (2 halfHeight) on both axes
  const halfHeight = height / (2 * density);
  // shifted by a fraction of a pixel that no grid of whole and half tiles meets (JITTER), so pixel centres do not
  // fall exactly on the shared edge of two triangles, where the raster's coverage test leaves a one-pixel crack
  // (a box inside another shows through the crack along its lid's diagonal)
  const sx = JITTER[0] / density;
  const sy = JITTER[1] / density;
  const shift = (p: Vec3): Vec3 => ({
    x: p.x + v.right.x * sx + v.up.x * sy,
    y: p.y + v.right.y * sx + v.up.y * sy,
    z: p.z + v.right.z * sx + v.up.z * sy,
  });
  return {
    camera: { ...cam, eye: shift(cam.eye), target: shift(cam.target), halfHeight },
    width,
    height,
    pixelsPerTile: density,
  };
}

/** The views' shift in pixels (right, up): irrational fractions, so no edge of a tile-grid piece meets a pixel centre. */
const JITTER: readonly [number, number] = [1 / Math.PI, Math.SQRT2 / 7];

/** The values midway between each two neighbours of a sorted list. */
const midpoints = (xs: readonly number[]): number[] => xs.slice(1).map((x, i) => ((xs[i] ?? x) + x) / 2);

/** The view set of a scene (see the header and VISIBILITY_VIEWS). */
export function visibilityViews(scene: Scene, o: VisibilityOptions = {}): VisibilityView[] {
  const d = Math.max(1, Math.round(o.density ?? 1));
  const ppt = o.pixelsPerTile ?? VISIBILITY_VIEWS.pixelsPerTile;
  const maxSide = o.maxSide ?? VISIBILITY_VIEWS.maxSide;
  const out: VisibilityView[] = [];
  const add = (id: string, cut: number | null, box: Box3, bearingDeg: number, elevationDeg: number): void => {
    out.push({
      id,
      bearingDeg,
      elevationDeg,
      cutBelow: cut,
      ...viewOf(box, bearingDeg, elevationDeg, ppt, maxSide),
    });
  };
  const whole = shownBox(scene, null);
  if (!Number.isFinite(whole.min.x)) return out;
  const ring = VISIBILITY_VIEWS.ringBearings * d;
  const elevations: number[] =
    d === 1
      ? [...VISIBILITY_VIEWS.ringElevations]
      : // doubled: twice the bearings, and an elevation midway between each two of the set (the same span of
        // camera heights, sampled twice as finely)
        [...VISIBILITY_VIEWS.ringElevations, ...midpoints(VISIBILITY_VIEWS.ringElevations)].sort(
          (a, b) => a - b,
        );
  for (const e of o.extraElevations ?? []) if (!elevations.includes(e)) elevations.push(e);
  for (const e of elevations)
    for (let k = 0; k < ring; k++) {
      const b = (360 * k) / ring;
      add(`ring-${String(b)}-${String(e)}`, null, whole, b, e);
    }
  add("top", null, whole, 0, 90);
  const cutRing = VISIBILITY_VIEWS.cutBearings * d;
  for (const h of cutHeights(scene)) {
    const box = shownBox(scene, h);
    if (!Number.isFinite(box.min.x)) continue;
    const tag = `cut-${h.toFixed(2)}`;
    for (let k = 0; k < cutRing; k++) {
      const b = 45 + (360 * k) / cutRing;
      add(`${tag}-${String(b)}`, h, box, b, VISIBILITY_VIEWS.cutElevation);
    }
    add(`${tag}-top`, h, box, 0, 90);
  }
  return out;
}

export interface PieceVisibility {
  /** Pixels at which the piece is the visible surface, summed over the views. */
  visiblePx: number;
  /** Its best view's share: visible pixels over the pixels it covers there alone (0 when no view covers it). */
  bestShare: number;
  /** Seen only in views with the upper floors hidden. */
  cutOnly: boolean;
  cls: VisibilityClass;
}

export interface VisibilityReport {
  views: Array<{ id: string; width: number; height: number; pixelsPerTile: number; ms: number }>;
  /** Per scene instance (markers: class "visible", never counted). */
  pieces: PieceVisibility[];
  counts: Record<VisibilityClass, number>;
  /** Pieces counted (all but markers). */
  counted: number;
  ms: number;
}

/** The pixels each piece shows over the view set, and its class. */
export function measureVisibility(scene: Scene, o: VisibilityOptions = {}): VisibilityReport {
  const now = o.now ?? (() => 0);
  const t0 = now();
  // opaque by-kind drawing: water and glass hide what is under them, like any surface
  const opaque: Scene = { ...scene };
  delete opaque.colourMode;
  delete opaque.surfaceDetail;
  const n = scene.instances.length;
  const visible = new Float64Array(n);
  const best = new Float64Array(n);
  const uncut = new Uint8Array(n);
  const views = visibilityViews(scene, o);
  const meta: VisibilityReport["views"] = [];
  const kept = new Map<number | null, number[]>();
  const keptFor = (cut: number | null): number[] => {
    let l = kept.get(cut);
    if (!l) {
      l = [];
      scene.instances.forEach((inst, i) => {
        if (counted(inst) && keptBy(inst, cut)) l?.push(i);
      });
      kept.set(cut, l);
    }
    return l;
  };
  const shown = new Uint32Array(n);
  const own = new Uint32Array(n);
  for (const v of views) {
    const t = now();
    shown.fill(0);
    own.fill(0);
    const img = renderScene(
      opaque,
      { camera: v.camera, cutaway: {}, width: v.width, height: v.height },
      { only: keptFor(v.cutBelow), coverage: own },
    );
    for (let k = 0; k < img.idAt.length; k++) {
      const id = img.idAt[k] ?? -1;
      if (id >= 0) shown[id] = (shown[id] ?? 0) + 1;
    }
    for (let i = 0; i < n; i++) {
      const s = shown[i] ?? 0;
      if (s === 0) continue;
      visible[i] = (visible[i] ?? 0) + s;
      const share = s / Math.max(s, own[i] ?? 0);
      if (share > (best[i] ?? 0)) best[i] = share;
      if (v.cutBelow === null) uncut[i] = 1;
    }
    meta.push({
      id: v.id,
      width: v.width,
      height: v.height,
      pixelsPerTile: Math.round(v.pixelsPerTile * 100) / 100,
      ms: Math.round(now() - t),
    });
  }
  const counts: Record<VisibilityClass, number> = { never: 0, barely: 0, visible: 0 };
  let total = 0;
  const pieces = scene.instances.map((inst, i): PieceVisibility => {
    const px = visible[i] ?? 0;
    const share = best[i] ?? 0;
    const cls: VisibilityClass =
      px === 0 ? "never" : share < VISIBILITY_CLASSES.barelyShare ? "barely" : "visible";
    if (counted(inst)) {
      counts[cls]++;
      total++;
    }
    return {
      visiblePx: px,
      bestShare: share,
      cutOnly: px > 0 && uncut[i] !== 1,
      cls: counted(inst) ? cls : "visible",
    };
  });
  return { views: meta, pieces, counts, counted: total, ms: Math.round(now() - t0) };
}
