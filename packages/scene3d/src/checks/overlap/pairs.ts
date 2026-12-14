/**
 * Pieces whose volumes interpenetrate. Each piece is its mesh's own box turned to its placed turn (pieces turn only
 * about the vertical, so a box is a turned rectangle in plan times a height range). Candidate pairs come from the plan
 * hash (boxes that meet), never every pair; each is tested by separating axes, which gives the penetration depth (the
 * least push that parts them). A pair is also measured on the meshes (`meshDepth`: the deepest overlap of the two
 * pieces' vertical spans over the columns both footprints hold, as the clash check measures volume): boxes alone
 * overstate (a tile's bevelled lip, a sail's empty corner), so a pair counts as overlapping only when the meshes agree.
 *
 * Coplanar faces (flicker risk in the game): two pieces whose box tops, or whose box sides facing the same way
 * (parallel turns only), lie within COPLANAR.gap of each other over at least COPLANAR.area, confirmed on the meshes: a
 * ray toward the plane meets both pieces within the gap with nothing else in front, at COPLANAR.share of the samples.
 */
import { COPLANAR_RULE, overlapArea, turnBasis, turnedFootprint, type PlanPoint } from "@slabyrinth/core";
import { objectOf } from "@slabyrinth/core/objects";
import { PlanHash } from "../../geom/planHash";
import { meshBox } from "../../geom/mesh";
import type { Box3, Scene } from "../../types/index";
import type { PlanFacts } from "../plan";
import { hangs, organic, structural } from "../pieces";
import type { SceneSpace } from "../space";
import { counted, supportMass } from "./visibility";

export const OVERLAP = {
  /** Boxes overlapping by less than this (tiles) only touch: a wall standing on a floor, two tiles side by side. */
  minDepth: 0.04,
  /** Column spacing of the mesh measure (tiles); at most `meshSamples` columns a side. */
  meshStep: 0.125,
  meshSamples: 8,
  /** A box pair whose meshes overlap by less than this (tiles) is a box-only overlap. */
  meshMin: 0.02,
} as const;

const UP = { x: 0, y: 1, z: 0 } as const;

/** The coplanar rule, from its one home in core (util/sharedChecks.ts), which core's checks on measured shapes read too. */
export const COPLANAR = COPLANAR_RULE;

/** How the two pieces of a pair are related in the plan. */
export type PairRelation = "same-element" | "same-object" | "cross-element" | "unplanned";

export interface PieceBox {
  /** Plan centre, half sides along the piece's own x and z, its turn's basis. */
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  c: number;
  s: number;
  y0: number;
  y1: number;
  foot: PlanPoint[];
  rotDeg: number;
}

/** Each piece's turned box (its mesh's own box at its placed turn). */
export function pieceBoxes(scene: Scene): PieceBox[] {
  const local = new Map<string, Box3>();
  return scene.instances.map((inst) => {
    let lb = local.get(inst.meshKey);
    if (!lb) {
      const m = scene.meshes.get(inst.meshKey);
      lb = m ? meshBox(m) : { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
      local.set(inst.meshKey, lb);
    }
    const { c, s } = turnBasis(inst.rotDeg);
    const lx = (lb.min.x + lb.max.x) / 2;
    const lz = (lb.min.z + lb.max.z) / 2;
    const cx = lx * c + lz * s + inst.at.x;
    const cz = -lx * s + lz * c + inst.at.z;
    const sx = lb.max.x - lb.min.x;
    const sz = lb.max.z - lb.min.z;
    return {
      cx,
      cz,
      hx: sx / 2,
      hz: sz / 2,
      c,
      s,
      y0: lb.min.y + inst.at.y,
      y1: lb.max.y + inst.at.y,
      foot: turnedFootprint(cx, cz, sx, sz, inst.rotDeg),
      rotDeg: inst.rotDeg,
    };
  });
}

/** A box's own axes in plan: its x axis and its z axis. */
const axesOf = (b: PieceBox): Array<[number, number]> => [
  [b.c, -b.s],
  [b.s, b.c],
];

/** Half the box's extent along a plan direction. */
const reach = (b: PieceBox, ux: number, uz: number): number =>
  b.hx * Math.abs(b.c * ux - b.s * uz) + b.hz * Math.abs(b.s * ux + b.c * uz);

/** The penetration depth of two turned boxes (separating axes; negative: the gap between them). */
export function penetration(a: PieceBox, b: PieceBox): number {
  let depth = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  const dx = b.cx - a.cx;
  const dz = b.cz - a.cz;
  for (const [ux, uz] of [...axesOf(a), ...axesOf(b)]) {
    const d = reach(a, ux, uz) + reach(b, ux, uz) - Math.abs(dx * ux + dz * uz);
    if (d < depth) depth = d;
  }
  return depth;
}

export interface OverlapPair {
  a: number;
  b: number;
  /** Penetration depth of the boxes (tiles; below `minDepth`: touching only, kept when coplanar). */
  depth: number;
  /** Shared volume of the boxes (tiles³) and its share of the smaller box. */
  volume: number;
  share: number;
  relation: PairRelation;
  /** Where the two share a face in one plane (flicker risk), or null. */
  coplanar: "top" | "side" | null;
  /** The shared face's outward normal (up for tops), when coplanar: which faces a builder's move keeps in plane. */
  normal?: { readonly x: number; readonly y: number; readonly z: number };
  /** The meshes' overlap (tiles, see the header); absent when not measured. */
  meshDepth?: number;
  /**
   * The piece (a or b) the other is set into (`setInto`), or null: a pair with a support is sinking or mounting by
   * design (a rock half in the ground, a plant in a grass tile, a hull in the mud, a torch in a wall), never a
   * collision.
   */
  support: number | null;
}

/** How a piece is set into another, when it is (`setInto`). */
export type SetInto = "ground" | "grown" | "mounted" | "joined";

/**
 * Is piece `oi` (box `o`) set into piece `mi` (box `m`) by design? One rule over what the two pieces are and how they
 * meet, in four cases:
 *   - ground: `m` is mass (supportMass: ground, floor, terrain, fill, a ledge, a water bed) and `o` rises out of its
 *     top (a sunk rock, a footing, a root ball), lies within its height (buried), or is structure meeting it from
 *     any side (a wall carrying the floor above, a railing's posts). A loose piece entering a floor slab from under it
 *     without coming out of its top (a wardrobe through the ceiling below) is not set into it;
 *   - grown: `o` is organic dressing (the plan's organic trait, else a plant: plants, rocks, cliff faces, roots,
 *     vines), which grows into whatever it meets;
 *   - mounted: `o` hangs (a torch, a door or a gate in its wall, a fitting the plan mounts) and `m` is structure;
 *   - joined: two walls (a built wall meeting a cave's rock wall, two rooms' walls at a corner).
 * Anything else that shares space with a piece of another element is a collision: furniture through a wall, two
 * buildings' roofs crossing, a hull through a quay wall.
 */
export function setInto(
  scene: Scene,
  plan: PlanFacts | null,
  oi: number,
  mi: number,
  o: PieceBox,
  m: PieceBox,
): SetInto | null {
  const io = scene.instances[oi];
  const im = scene.instances[mi];
  if (!io || !im) return null;
  const g = COPLANAR.gap;
  if (supportMass(im) && (o.y1 > m.y1 - g || o.y0 >= m.y0 - g || structural(io, plan))) return "ground";
  if (organic(io, plan)) return "grown";
  if (hangs(io, plan) && structural(im, plan)) return "mounted";
  if (io.colourClass === "wall" && im.colourClass === "wall") return "joined";
  return null;
}

export function relationOf(a: string | null, b: string | null): PairRelation {
  if (a === null || b === null) return "unplanned";
  if (a === b) return "same-element";
  return objectOf(a) !== null && objectOf(a) === objectOf(b) ? "same-object" : "cross-element";
}

/** Column sample points over the plan overlap of two boxes (inside both footprints), at most meshSamples a side. */
function samples(a: PieceBox, b: PieceBox, ab: Box3, bb: Box3): Array<[number, number]> {
  const x0 = Math.max(ab.min.x, bb.min.x);
  const x1 = Math.min(ab.max.x, bb.max.x);
  const z0 = Math.max(ab.min.z, bb.min.z);
  const z1 = Math.min(ab.max.z, bb.max.z);
  if (x1 <= x0 || z1 <= z0) return [];
  const sx = Math.max(OVERLAP.meshStep, (x1 - x0) / OVERLAP.meshSamples);
  const sz = Math.max(OVERLAP.meshStep, (z1 - z0) / OVERLAP.meshSamples);
  const out: Array<[number, number]> = [];
  const inside = (p: PieceBox, x: number, z: number): boolean => {
    const dx = x - p.cx;
    const dz = z - p.cz;
    // into the piece's own axes (its x axis (c, -s), its z axis (s, c))
    return Math.abs(dx * p.c - dz * p.s) <= p.hx + 1e-9 && Math.abs(dx * p.s + dz * p.c) <= p.hz + 1e-9;
  };
  for (let x = x0 + sx / 2; x < x1; x += sx)
    for (let z = z0 + sz / 2; z < z1; z += sz) if (inside(a, x, z) && inside(b, x, z)) out.push([x, z]);
  return out;
}

/**
 * The meshes' overlap of a pair: over the sampled columns, the deepest shared vertical span (a piece's span in a column
 * is from its lowest to its highest surface there; a piece met once there, an open sheet, is that one height, and a
 * sheet inside the other's span overlaps it by its distance to the nearer end).
 */
function meshDepthOf(space: SceneSpace, i: number, j: number, pts: ReadonlyArray<[number, number]>): number {
  let best = 0;
  for (const [x, z] of pts) {
    const p = span(space.heightsOf(i, x, z));
    if (!p) continue;
    const q = span(space.heightsOf(j, x, z));
    if (!q) continue;
    const pSheet = p[1] - p[0] < 1e-6;
    const qSheet = q[1] - q[0] < 1e-6;
    let d: number;
    if (pSheet && qSheet) d = 0;
    else if (pSheet) d = Math.min(p[0] - q[0], q[1] - p[0]);
    else if (qSheet) d = Math.min(q[0] - p[0], p[1] - q[0]);
    else d = Math.min(p[1], q[1]) - Math.max(p[0], q[0]);
    if (d > best) best = d;
  }
  return best;
}

function span(hs: readonly number[]): [number, number] | null {
  if (hs.length === 0) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const h of hs) {
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  return [lo, hi];
}

/** How far off a face plane a probe ray starts (tiles). */
const PROBE = 0.5;

/**
 * Do both pieces' meshes have an exposed surface in one plane at enough of the sample points? Each point is on the
 * candidate plane; a ray from PROBE outside it (along `n`) back toward it must meet both pieces within COPLANAR.gap of
 * each other, with nothing else nearer (so faces buried in the ground or inside a third piece do not count).
 */
function sharedFace(
  space: SceneSpace,
  i: number,
  j: number,
  pts: ReadonlyArray<{ x: number; y: number; z: number }>,
  n: { x: number; y: number; z: number },
): boolean {
  if (pts.length === 0) return false;
  const d = { x: -n.x, y: -n.y, z: -n.z };
  let same = 0;
  for (const p of pts) {
    const o = { x: p.x + n.x * PROBE, y: p.y + n.y * PROBE, z: p.z + n.z * PROBE };
    const max = PROBE + 2 * COPLANAR.gap;
    const ta = space.rayPiece(i, o, d, max);
    if (ta === null) continue;
    const tb = space.rayPiece(j, o, d, max);
    if (tb === null || Math.abs(ta - tb) >= COPLANAR.gap) continue;
    const first = space.ray(o, d, max, (k) => k === i || k === j);
    if (first && first.at < Math.min(ta, tb) - 1e-6) continue;
    same++;
  }
  return same / pts.length >= COPLANAR.share;
}

/** Do the two pieces' tops lie in one exposed plane over enough of their shared plan (on the meshes)? */
function coplanarTops(
  space: SceneSpace,
  i: number,
  j: number,
  a: PieceBox,
  b: PieceBox,
  pts: ReadonlyArray<[number, number]>,
): boolean {
  if (Math.abs(a.y1 - b.y1) >= COPLANAR.gap) return false;
  if (overlapArea(a.foot, b.foot) < COPLANAR.area) return false;
  const y = Math.max(a.y1, b.y1);
  return sharedFace(
    space,
    i,
    j,
    pts.map(([x, z]) => ({ x, y, z })),
    { x: 0, y: 1, z: 0 },
  );
}

/**
 * Do the two pieces have sides facing the same way in one exposed plane over at least COPLANAR.area? Candidates are the
 * boxes' sides (parallel turns only); the meshes confirm them (sharedFace) at 3 × 3 points over the shared face.
 */
function coplanarSides(
  space: SceneSpace,
  i: number,
  j: number,
  a: PieceBox,
  b: PieceBox,
): { x: number; y: number; z: number } | null {
  const rel = (((a.rotDeg - b.rotDeg) % 90) + 90) % 90;
  if (rel > 1e-6 && rel < 90 - 1e-6) return null;
  const y0 = Math.max(a.y0, b.y0);
  const y1 = Math.min(a.y1, b.y1);
  if (y1 <= y0) return null;
  for (const [ux, uz] of axesOf(a)) {
    // the faces of a and b along this normal (both ways): offsets of their planes and their extents along the tangent
    const ra = reach(a, ux, uz);
    const rb = reach(b, ux, uz);
    const ca = a.cx * ux + a.cz * uz;
    const cb = b.cx * ux + b.cz * uz;
    const tx = -uz;
    const tz = ux;
    const ta = a.cx * tx + a.cz * tz;
    const tb = b.cx * tx + b.cz * tz;
    const lo = Math.max(ta - reach(a, tx, tz), tb - reach(b, tx, tz));
    const hi = Math.min(ta + reach(a, tx, tz), tb + reach(b, tx, tz));
    if ((hi - lo) * (y1 - y0) < COPLANAR.area) continue;
    for (const sgn of [1, -1]) {
      const pa = ca + sgn * ra;
      if (Math.abs(pa - (cb + sgn * rb)) >= COPLANAR.gap) continue;
      const pts: Array<{ x: number; y: number; z: number }> = [];
      for (const ft of [0.25, 0.5, 0.75])
        for (const fy of [0.25, 0.5, 0.75]) {
          const t = lo + (hi - lo) * ft;
          pts.push({ x: ux * pa + tx * t, y: y0 + (y1 - y0) * fy, z: uz * pa + tz * t });
        }
      const normal = { x: ux * sgn, y: 0, z: uz * sgn };
      if (sharedFace(space, i, j, pts, normal)) return normal;
    }
  }
  return null;
}

export interface OverlapOptions {
  /** Measure each overlapping pair on the meshes too (default true). */
  meshes?: boolean;
  /** What the build planned (organic dressing, mounted fittings, object bodies), when known: `setInto` reads it. */
  plan?: PlanFacts | null;
  now?: () => number;
}

export interface OverlapResult {
  pairs: OverlapPair[];
  /** Candidate pairs the hash offered (boxes that meet). */
  candidates: number;
  ms: number;
}

/** Every pair of counted pieces that interpenetrate (depth at least `minDepth`) or share a face plane. */
export function findOverlaps(scene: Scene, space: SceneSpace, o: OverlapOptions = {}): OverlapResult {
  const now = o.now ?? (() => 0);
  const t0 = now();
  const plan = o.plan ?? null;
  const boxes = pieceBoxes(scene);
  const aabbs = scene.instances.map((i) => i.aabb);
  const keep = (i: number): boolean => {
    const inst = scene.instances[i];
    return inst !== undefined && counted(inst);
  };
  const hash = new PlanHash(aabbs, keep);
  const pairs: OverlapPair[] = [];
  let candidates = 0;
  const near: number[] = [];
  const g = COPLANAR.gap;
  for (let i = 0; i < aabbs.length; i++) {
    const ab = aabbs[i];
    const a = boxes[i];
    const ia = scene.instances[i];
    if (!ab || !a || !ia || !keep(i)) continue;
    near.length = 0;
    hash.each(ab.min.x - g, ab.max.x + g, ab.min.z - g, ab.max.z + g, (j) => {
      if (j > i) near.push(j);
    });
    near.sort((p, q) => p - q);
    for (const j of near) {
      const bb = aabbs[j];
      const b = boxes[j];
      const ib = scene.instances[j];
      if (!bb || !b || !ib) continue;
      if (bb.max.y < ab.min.y - g || bb.min.y > ab.max.y + g) continue;
      candidates++;
      const depth = penetration(a, b);
      if (depth < -g) continue;
      const pts = samples(a, b, ab, bb);
      const top = coplanarTops(space, i, j, a, b, pts);
      const normal = top ? UP : coplanarSides(space, i, j, a, b);
      const coplanar = top ? "top" : normal !== null ? "side" : null;
      if (depth < OVERLAP.minDepth && coplanar === null) continue;
      const area = depth > 0 ? overlapArea(a.foot, b.foot) : 0;
      const volume = Math.max(0, area * (Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)));
      const vol = (p: PieceBox): number => 4 * p.hx * p.hz * (p.y1 - p.y0);
      const smaller = Math.min(vol(a), vol(b));
      const pair: OverlapPair = {
        a: i,
        b: j,
        depth,
        volume,
        share: smaller > 0 ? Math.min(1, volume / smaller) : 0,
        relation: relationOf(ia.elementId, ib.elementId),
        coplanar,
        ...(normal !== null ? { normal } : {}),
        support:
          setInto(scene, plan, i, j, a, b) !== null
            ? j
            : setInto(scene, plan, j, i, b, a) !== null
              ? i
              : null,
      };
      if (o.meshes !== false && depth >= OVERLAP.minDepth) pair.meshDepth = meshDepthOf(space, i, j, pts);
      pairs.push(pair);
    }
  }
  return { pairs, candidates, ms: Math.round(now() - t0) };
}

/** Do the pair's boxes overlap deeper than touching, and (when measured) do their meshes bear it out? */
export const interpenetrates = (p: OverlapPair): boolean =>
  p.depth >= OVERLAP.minDepth && (p.meshDepth === undefined || p.meshDepth >= OVERLAP.meshMin);

/** Do the boxes overlap while the meshes, measured, do not? */
export const boxOnly = (p: OverlapPair): boolean =>
  p.depth >= OVERLAP.minDepth && p.meshDepth !== undefined && p.meshDepth < OVERLAP.meshMin;
