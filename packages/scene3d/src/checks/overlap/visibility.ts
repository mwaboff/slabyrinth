/**
 * Does each piece earn its place? For every placed piece, the pixels at which it is the visible surface over a fixed
 * set of views chosen to match how a board is seen in TaleSpire (`visibilityViews`), against the pixels it would cover
 * alone in the same view (the rasteriser's `coverage`). A piece no view shows is spend nobody sees.
 *
 * The view set (VISIBILITY_VIEWS, documented in docs/internal/spikes/overlap-report.md with its stability numbers):
 *   - a ring of outside views: 16 compass bearings at 15°, 35°, 47.5° and 60° up (a GM's camera over a board, and
 *     one turned down low to look under canopies and eaves), and straight down;
 *   - the same idea with what covers walkable ground hidden, one cut at a time: players hide what is above a height to
 *     look into rooms, decks, holds and caves, so a piece under a ceiling is visible if any cut shows it. A cut is a
 *     height; a piece whose box starts at or above it is hidden (the game hides by height too). The cut heights are
 *     the bottoms of whatever covers walkable ground (`cutHeights`); each cut is seen from 8 bearings at 55° and from
 *     straight down.
 * Half as many bearings and two elevations called a fifth more pieces never seen than 16 at three; twice as many, a
 * tenth fewer (slivers at seams, seen from one bearing).
 * Every view is orthographic at a fixed density (PIXELS_PER_TILE), so a piece's pixel count means the same on a small
 * map and a large one; a view larger than MAX_SIDE pixels is drawn at a lower density (reported per view).
 *
 * See-through pieces (water, glass: `seeThrough`) hide nothing: they are left out of every view, and measured
 * themselves from above with everything drawn.
 */
import { PlanHash } from "../../geom/planHash";
import { renderScene } from "../../raster/raster";
import { frameBox, viewBasis } from "../../raster/camera";
import { emptyBox, growBox } from "../../geom/box";
import type { Box3, Camera, Scene, SceneInstance, Vec3 } from "../../types/index";

/** The fixed view set (see the header). `density` 2 doubles every ring (the stability measure). */
export const VISIBILITY_VIEWS = {
  ringBearings: 16,
  /** 15°: a camera low enough to look under a canopy, an eave or an overhang, as a player turning it down does. */
  ringElevations: [15, 35, 47.5, 60] as readonly number[],
  cutBearings: 8,
  cutElevation: 55,
  /** Pixels per tile of every view (8: a one-tile wall face is 64 pixels). */
  pixelsPerTile: 8,
  /** Longest side of a view's picture; a larger board is drawn at a lower density. */
  maxSide: 2048,
  /** Cut heights closer than this (tiles) are one cut. */
  cutMerge: 0.5,
  /** At most this many cuts (those over the most walkable ground when there are more). */
  maxCuts: 8,
  /** A piece is a ceiling when its bottom is at least this far (tiles) over a walkable top under it. */
  ceilingClearance: 0.5,
  /** ...and covers at least this much of that walkable piece in plan (tiles²)... */
  ceilingArea: 0.25,
  /** ...and at least this share of it (a lamp, a shelf or a lintel over a floor tile is no ceiling). */
  ceilingShare: 0.5,
  /** A piece whose mesh is see-through (opacity under 255) over more than this share of its vertices hides nothing. */
  seeThroughShare: 0.5,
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
 * Is the piece mass others stand on or are set into: ground, floor, terrain, fill, a ledge, a water bed (by its class
 * or its placement role, the scene's one classifier)? Walls, roofs, props and an object's body are not. Its top is
 * walkable; pairs.ts reads it as the support a piece may be set into.
 */
export function supportMass(inst: SceneInstance): boolean {
  if (MASS_CLASSES.has(inst.colourClass)) return true;
  return inst.role !== null && MASS_ROLES.has(inst.role);
}
const MASS_CLASSES: ReadonlySet<string> = new Set(["floor", "terrain", "water"]);
const MASS_ROLES: ReadonlySet<string> = new Set(["floor", "fill", "ledge"]);

/**
 * Where the board is cut to look below: under whatever covers walkable ground. A piece is a ceiling when its bottom is
 * at least `ceilingClearance` over the top of a walkable piece (supportMass) its plan box covers by `ceilingArea` or
 * more: an upper storey's floor, a roof, a cave's lid of fill, a stall's canopy, a bridge.
 *
 * A walkable piece is opened by any cut above its top and no higher than the lowest ceiling over it (what stands on it
 * stays, its ceiling goes). The cuts are chosen greedily among the ceilings' bottoms: each next cut opens the most
 * walkable area not yet opened, up to `maxCuts`. So a board of
 * buildings standing at many heights gets one cut per group of them, not eight cuts over the biggest one. Read from the
 * build's own pieces, never from what kind of thing it is.
 */
export function cutHeights(scene: Scene, maxCuts: number = VISIBILITY_VIEWS.maxCuts): number[] {
  const T = VISIBILITY_VIEWS;
  const boxes = scene.instances.map((i) => i.aabb);
  const walk = new PlanHash(boxes, (i) => {
    const inst = scene.instances[i];
    return inst !== undefined && counted(inst) && supportMass(inst) && !seeThroughClass(inst);
  });
  // the lowest ceiling over each walkable piece
  const lowest = new Map<number, number>();
  const near: number[] = [];
  scene.instances.forEach((inst, i) => {
    if (!counted(inst)) return;
    const c = inst.aabb;
    near.length = 0;
    walk.each(c.min.x, c.max.x, c.min.z, c.max.z, (j) => {
      if (j !== i) near.push(j);
    });
    for (const j of near) {
      const w = boxes[j];
      if (!w || c.min.y - w.max.y < T.ceilingClearance) continue;
      const a =
        (Math.min(c.max.x, w.max.x) - Math.max(c.min.x, w.min.x)) *
        (Math.min(c.max.z, w.max.z) - Math.max(c.min.z, w.min.z));
      // a ceiling covers much of the ground under it: a lamp, a shelf or a lintel over a floor tile is not one
      if (a < Math.max(T.ceilingArea, T.ceilingShare * (w.max.x - w.min.x) * (w.max.z - w.min.z))) continue;
      const v = lowest.get(j);
      if (v === undefined || c.min.y < v) lowest.set(j, c.min.y);
    }
  });
  // what each walkable piece needs: a cut in (its top, its lowest ceiling], worth its plan area
  const need = [...lowest].map(([j, ceiling]) => {
    const w = boxes[j];
    const top = w?.max.y ?? 0;
    const area = w ? (w.max.x - w.min.x) * (w.max.z - w.min.z) : 0;
    return { top, ceiling, area };
  });
  // candidate cuts: the ceilings' bottoms (to hundredths; rounded down, so a cut never lands above its ceiling)
  const candidates = [...new Set(need.map((n) => Math.floor(n.ceiling * 100) / 100))].sort((a, b) => a - b);
  const open = new Uint8Array(need.length);
  const cuts: number[] = [];
  while (cuts.length < maxCuts) {
    // (heights can be below zero: a hold, a cove: no sentinel height)
    let best: number | null = null;
    let bestArea = 0;
    for (const h of candidates) {
      let a = 0;
      need.forEach((n, k) => {
        if (open[k] !== 1 && n.top < h - 1e-3 && h <= n.ceiling + 1e-3) a += n.area;
      });
      if (a > bestArea) {
        bestArea = a;
        best = h;
      }
    }
    if (best === null) break;
    const cut = best;
    cuts.push(cut);
    need.forEach((n, k) => {
      if (n.top < cut - 1e-3 && cut <= n.ceiling + 1e-3) open[k] = 1;
    });
  }
  // cuts left over go to the ceilings over the most ground (a cut that opens a floor may still hide what stands on
  // the things on it: more heights under big ceilings help)
  const weight = new Map<number, number>();
  for (const n of need) {
    const h = Math.floor(n.ceiling * 100) / 100;
    weight.set(h, (weight.get(h) ?? 0) + n.area);
  }
  for (const [h] of [...weight].sort((p, q) => q[1] - p[1] || p[0] - q[0])) {
    if (cuts.length >= maxCuts) break;
    if (cuts.every((c) => Math.abs(c - h) >= T.cutMerge)) cuts.push(h);
  }
  return cuts.sort((a, b) => a - b);
}

/**
 * See-through pieces are measured on their own from the uncut views at least this high (degrees: the 60° ring and
 * straight down, 17 views, only on a map that has any): water is seen from above.
 */
const SEE_THROUGH_FROM = 60;

/** See-through by its class when its mesh says nothing of its opacity: water's own tiles. */
const seeThroughClass = (inst: SceneInstance): boolean => inst.colourClass === "water";

/**
 * Does the piece hide nothing behind it? Its mesh's opacity says so when it was read (true colour: water and glass are
 * see-through over most of their vertices); otherwise its class (a water tile). In the game the GM's water plane and
 * water tiles show what is under them.
 */
export function seeThrough(scene: Scene, inst: SceneInstance): boolean {
  const alpha = scene.meshes.get(inst.meshKey)?.colours?.alpha;
  if (!alpha || alpha.length === 0) return seeThroughClass(inst);
  let clear = 0;
  for (const a of alpha) if (a < 255) clear++;
  return clear / alpha.length > VISIBILITY_VIEWS.seeThroughShare;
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
  // by-kind drawing (every surface drawn and in the id buffer); see-through pieces are left out of the views below
  const opaque: Scene = { ...scene };
  delete opaque.colourMode;
  delete opaque.surfaceDetail;
  const n = scene.instances.length;
  const visible = new Float64Array(n);
  const best = new Float64Array(n);
  const uncut = new Uint8Array(n);
  const views = visibilityViews(scene, o);
  const meta: VisibilityReport["views"] = [];
  // see-through pieces (water, glass) hide nothing: they are left out of every view and measured on their own below
  const clear = scene.instances.map((inst) => counted(inst) && seeThrough(scene, inst));
  const kept = new Map<string, number[]>();
  const keptFor = (cut: number | null, withClear: boolean): number[] => {
    const key = `${String(cut)}|${String(withClear)}`;
    let l = kept.get(key);
    if (!l) {
      l = [];
      scene.instances.forEach((inst, i) => {
        if (counted(inst) && keptBy(inst, cut) && (withClear || clear[i] !== true)) l?.push(i);
      });
      kept.set(key, l);
    }
    return l;
  };
  const shown = new Uint32Array(n);
  const own = new Uint32Array(n);
  /** Draws a view and adds what it shows of the pieces `count` accepts. */
  const pass = (v: VisibilityView, withClear: boolean, count: (i: number) => boolean, id: string): void => {
    const t = now();
    shown.fill(0);
    own.fill(0);
    const img = renderScene(
      opaque,
      { camera: v.camera, cutaway: {}, width: v.width, height: v.height },
      { only: keptFor(v.cutBelow, withClear), coverage: own },
    );
    for (let k = 0; k < img.idAt.length; k++) {
      const p = img.idAt[k] ?? -1;
      if (p >= 0) shown[p] = (shown[p] ?? 0) + 1;
    }
    for (let i = 0; i < n; i++) {
      const s = shown[i] ?? 0;
      if (s === 0 || !count(i)) continue;
      visible[i] = (visible[i] ?? 0) + s;
      const share = s / Math.max(s, own[i] ?? 0);
      if (share > (best[i] ?? 0)) best[i] = share;
      if (v.cutBelow === null) uncut[i] = 1;
    }
    meta.push({
      id,
      width: v.width,
      height: v.height,
      pixelsPerTile: Math.round(v.pixelsPerTile * 100) / 100,
      ms: Math.round(now() - t),
    });
  };
  for (const v of views) pass(v, false, () => true, v.id);
  // the see-through pieces themselves: surfaces seen from above, with everything drawn
  if (clear.includes(true))
    for (const v of views)
      if (v.cutBelow === null && v.elevationDeg >= SEE_THROUGH_FROM)
        pass(v, true, (i) => clear[i] === true, `${v.id}-clear`);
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
