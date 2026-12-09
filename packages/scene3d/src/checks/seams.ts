/**
 * Open seams, on real meshes (design §5.3): a see-through slit where a standing surface stops and the next piece of it
 * starts too far on, between courses stacked one on another, between the pieces of a run, round a curve or a corner,
 * at any height and any turn.
 *
 * A surface piece (a standing built face by the scene's classifier, unless the build says which pieces are surfaces) is
 * read at each of its sides (its own four, turned with it, and its top). Stations are points of its large standing
 * faces (a face whose way at least `seamFace` of its surface faces: a wall's sides, a curved course's face; not an end
 * cap) within `seamBand` of that side, `seamStep` apart. From each station a short ray crosses the surface along its
 * normal (`seamRay` out to `seamRay` in), stepped on past the side every `seamStep`: the first step whose ray meets any
 * piece (crosses a face, or runs inside a solid) ends the stretch. Met at once, the joint is closed there. Met after an
 * open stretch no wider than `seamMax`, it is a slit when the piece met is a surface too (or a door or window in one),
 * the surface runs on either side of it (the station's own face back by the slit's width, the piece met on beyond it by
 * half), and nothing stands within `seamThrough` behind it either way (it is seen through, not a recess). Met by
 * nothing, the surface simply ends.
 *
 * A seam is a run of such stations between the same two pieces at least `seamLength` long, as wide as its stations'
 * median. A stretch wide enough to walk through, standing on floor on both sides and a walker's height tall (or a
 * passage the plan made there), is an opening, not a seam. Floors and roofs are the surface checks' (deck_hole,
 * roof_open); gaps a person can walk or fall through along planned walls stay shell_gap's.
 */
import { maxOf, minOf } from "@slabyrinth/core";
import type { MeshData, SceneInstance, Vec3 } from "../types/index";
import { boxOfPieces, emptyBox, growBox, grownBox } from "../geom/box";
import { surfaceSamples } from "../geom/samples";
import { jointSpaceOf, type JointSpace } from "./jointsMeasure";
import { findingPiece } from "./pieces";
import { dirToWorld, toWorld, type SceneSpace } from "./space";
import { cellsOf } from "./support";
import { CHECK_THRESHOLDS as T } from "./thresholds";
import type { CheckInput, Finding, SceneCheck } from "./types";
import { groups, r2, tiles } from "./util";

/** A piece's side in its own frame: the axis and which way. */
interface Side {
  axis: 0 | 1 | 2;
  sign: 1 | -1;
}
const SIDES: readonly Side[] = [
  { axis: 0, sign: 1 },
  { axis: 0, sign: -1 },
  { axis: 2, sign: 1 },
  { axis: 2, sign: -1 },
  { axis: 1, sign: 1 },
];

/** A station in a mesh's own frame: a point of a large standing face at a side, and that face's normal. */
interface Station {
  p: Vec3;
  n: Vec3;
}

/** Each mesh's triangles as (normal, area), for the large-face share. */
const FACES = new WeakMap<MeshData, { n: Float64Array; area: Float64Array; total: number }>();

function facesOf(mesh: MeshData): { n: Float64Array; area: Float64Array; total: number } {
  let f = FACES.get(mesh);
  if (f) return f;
  const p = mesh.positions;
  const ix = mesh.indices;
  const count = Math.floor(ix.length / 3);
  const n = new Float64Array(count * 3);
  const area = new Float64Array(count);
  let total = 0;
  for (let t = 0; t < count; t++) {
    const v = (k: number): [number, number, number] => {
      const i = (ix[t * 3 + k] ?? 0) * 3;
      return [p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0];
    };
    const [a, b, c] = [v(0), v(1), v(2)];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const x = u[1] * w[2] - u[2] * w[1];
    const y = u[2] * w[0] - u[0] * w[2];
    const z = u[0] * w[1] - u[1] * w[0];
    const l = Math.hypot(x, y, z);
    if (!(l > 1e-12)) continue;
    n[t * 3] = x / l;
    n[t * 3 + 1] = y / l;
    n[t * 3 + 2] = z / l;
    area[t] = l / 2;
    total += l / 2;
  }
  FACES.set(mesh, (f = { n, area, total }));
  return f;
}

/** The share of a mesh's surface whose normal lies within `seamCone` of `n` (one way: a face, not its back). */
function faceShare(mesh: MeshData, n: Vec3, memo: Map<string, number>): number {
  const k = `${String(Math.round(n.x * 10))},${String(Math.round(n.y * 10))},${String(Math.round(n.z * 10))}`;
  const m = memo.get(k);
  if (m !== undefined) return m;
  const f = facesOf(mesh);
  let s = 0;
  for (let t = 0; t < f.area.length; t++)
    if ((f.n[t * 3] ?? 0) * n.x + (f.n[t * 3 + 1] ?? 0) * n.y + (f.n[t * 3 + 2] ?? 0) * n.z >= T.seamCone)
      s += f.area[t] ?? 0;
  const share = f.total > 0 ? s / f.total : 0;
  memo.set(k, share);
  return share;
}

/** Stations of a mesh at each side (its own frame), worked out once per mesh. */
const STATIONS = new WeakMap<MeshData, Map<string, Station[]>>();

/** sin 15°: a station's face runs along the side's way within this (its normal is across it). */
const ACROSS = 0.26;

function stationsOf(js: JointSpace, idx: number, mesh: MeshData, side: Side): Station[] {
  let bySide = STATIONS.get(mesh);
  if (!bySide) STATIONS.set(mesh, (bySide = new Map<string, Station[]>()));
  const key = `${String(side.axis)}${String(side.sign)}`;
  const memo = bySide.get(key);
  if (memo) return memo;
  const out: Station[] = [];
  const grid = js.grid(idx);
  if (grid) {
    const [x0, y0, z0, x1, y1, z1] = grid.box;
    const lo = [x0, y0, z0];
    const hi = [x1, y1, z1];
    const ext = side.sign > 0 ? (hi[side.axis] ?? 0) : (lo[side.axis] ?? 0);
    const bandLo = lo.slice();
    const bandHi = hi.slice();
    if (side.sign > 0) bandLo[side.axis] = ext - T.seamBand;
    else bandHi[side.axis] = ext + T.seamBand;
    const tris = grid.inBox(
      bandLo[0] ?? 0,
      bandLo[1] ?? 0,
      bandLo[2] ?? 0,
      bandHi[0] ?? 0,
      bandHi[1] ?? 0,
      bandHi[2] ?? 0,
    );
    const indices = new Uint32Array(tris.length * 3);
    tris.forEach((t, k) => {
      for (let j = 0; j < 3; j++) indices[k * 3 + j] = mesh.indices[t + j] ?? 0;
    });
    const s = surfaceSamples({ positions: mesh.positions, indices }, T.seamStep);
    const shares = new Map<string, number>();
    const seen = new Set<string>();
    for (let i = 0; i * 3 + 2 < s.points.length; i++) {
      const p = [s.points[i * 3] ?? 0, s.points[i * 3 + 1] ?? 0, s.points[i * 3 + 2] ?? 0];
      const n = { x: s.normals[i * 3] ?? 0, y: s.normals[i * 3 + 1] ?? 0, z: s.normals[i * 3 + 2] ?? 0 };
      if (Math.abs((p[side.axis] ?? 0) - ext) > T.seamBand) continue;
      if (Math.abs([n.x, n.y, n.z][side.axis] ?? 0) > ACROSS || Math.abs(n.y) > T.seamUpright) continue;
      if (faceShare(mesh, n, shares) < T.seamFace) continue;
      p[side.axis] = ext;
      const q = (v: number): string => String(Math.round(v / T.seamStep));
      const k = `${q(p[0] ?? 0)},${q(p[1] ?? 0)},${q(p[2] ?? 0)},${String(Math.round(n.x * 4))},${String(Math.round(n.z * 4))}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ p: { x: p[0] ?? 0, y: p[1] ?? 0, z: p[2] ?? 0 }, n });
    }
  }
  bySide.set(key, out);
  return out;
}

/** One open station: where (mid-gap, world), how wide, the piece met, and the station's normal and way. */
interface Open {
  at: Vec3;
  width: number;
  other: number;
  n: Vec3;
  d: Vec3;
}

/** Is a joint's way up (courses stacked one on another) rather than along (pieces of a run)? */
const stacked = (d: Vec3 | undefined): boolean => d !== undefined && Math.abs(d.y) > Math.hypot(d.x, d.z);

const add = (a: Vec3, b: Vec3, k: number): Vec3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });

/** Is the piece a surface the seam check reads (stated, else standing structure)? */
function surfacePiece(input: CheckInput, idx: number): boolean {
  const inst = input.scene.instances[idx];
  if (!inst || inst.role === "marker") return false;
  const said = input.intent?.(idx) ?? null;
  if (said !== null) return said === "surface";
  // standing built faces by the scene's one classifier (scene/classify.ts: role, palette role, catalog, shape): not
  // floors, roofs, stairs and ladders, lines and banners, or the doors and windows set in a wall
  return inst.colourClass === "wall" && !roofPiece(inst) && inst.role !== "opening";
}

/** A roof's pieces: their courses and gable seams are the roof checks' (roof_open, shell_gap's roof runs). */
const roofPiece = (inst: SceneInstance): boolean => inst.layer === "roof" || inst.colourClass === "roof";

/** Can the piece met across a slit be the surface's other side (a surface piece, or a door or window set in it)? */
function partner(input: CheckInput, idx: number): boolean {
  if (surfacePiece(input, idx)) return true;
  const inst = input.scene.instances[idx];
  return input.intent?.(idx) == null && inst?.role === "opening" && !roofPiece(inst);
}

/**
 * Does the surface run on either side of a slit `width` wide: the station's own piece back along its face by the
 * width, the piece met on past the slit by half of it (it may turn away from a straight line round a curve)? A gap
 * wider than what stands beside it is a space between things (a post beside a wall's end), not a slit in a surface.
 */
function runsOn(
  input: CheckInput,
  js: JointSpace,
  own: number,
  met: number,
  s: Vec3,
  n: Vec3,
  d: Vec3,
  width: number,
): boolean {
  const meets = (idx: number, q: Vec3): boolean =>
    js.segmentPiece(idx, add(q, n, T.seamRay), add(q, n, -T.seamRay)) !== null ||
    js.inside(q, (j) => j !== idx) === idx;
  return meets(own, add(s, d, -width)) && meets(met, add(s, d, width * 1.5));
}

/**
 * Is a slit seen through: from its middle, nothing for `seamThrough` either way across the surface? A slit with a piece
 * right behind it (a back-to-back wall, a recess between runs) shows that piece, not the far side.
 */
function through(js: JointSpace, mid: Vec3, n: Vec3, skip: (idx: number) => boolean): boolean {
  return (
    js.segment(add(mid, n, T.seamRay), add(mid, n, T.seamThrough), skip) === null &&
    js.segment(add(mid, n, -T.seamRay), add(mid, n, -T.seamThrough), skip) === null
  );
}

/** The open stations of one piece's sides. */
function openStations(input: CheckInput, js: JointSpace, idx: number): Open[] {
  const { scene } = input;
  const inst = scene.instances[idx];
  const mesh = inst ? scene.meshes.get(inst.meshKey) : undefined;
  if (!inst || !mesh) return [];
  const skip = (j: number): boolean => j === idx || scene.instances[j]?.role === "marker";
  const steps = Math.ceil(T.seamMax / T.seamStep);
  const out: Open[] = [];
  for (const side of SIDES) {
    const dl = {
      x: side.axis === 0 ? side.sign : 0,
      y: side.axis === 1 ? side.sign : 0,
      z: side.axis === 2 ? side.sign : 0,
    };
    const d = dirToWorld(inst, dl);
    for (const st of stationsOf(js, idx, mesh, side)) {
      const s = toWorld(inst, st.p);
      const n = dirToWorld(inst, st.n);
      // the piece's own face is there just inside its side
      const q0 = add(s, d, -T.seamInset);
      if (js.segmentPiece(idx, add(q0, n, T.seamRay), add(q0, n, -T.seamRay)) === null) continue;
      for (let k = 1; k <= steps; k++) {
        const q = add(s, d, k * T.seamStep);
        // met: a face the ray crosses, or the inside of a piece the ray runs in (a solid wider than the ray)
        const hit =
          js.segment(add(q, n, T.seamRay), add(q, n, -T.seamRay), skip)?.index ?? js.inside(q, skip);
        if (hit === null) continue;
        // a slit is between two pieces of the surface: met first by anything else, the surface just ends there
        const width = ((2 * k - 1) * T.seamStep) / 2;
        const mid = add(s, d, width / 2);
        if (
          k > 1 &&
          partner(input, hit) &&
          runsOn(input, js, idx, hit, s, n, d, width) &&
          through(js, mid, n, skip)
        )
          out.push({ at: mid, width, other: hit, n, d });
        break;
      }
    }
  }
  return out;
}

/** The length of a run of stations along its joint (its spread with the way across and through the surface taken out). */
function runLength(st: readonly Open[]): number {
  const step = Math.max(1, Math.ceil(st.length / 300));
  let best = 0;
  for (let i = 0; i < st.length; i += step) {
    const a = st[i];
    if (!a) continue;
    for (let j = i + step; j < st.length; j += step) {
      const b = st[j];
      if (!b) continue;
      const v = { x: b.at.x - a.at.x, y: b.at.y - a.at.y, z: b.at.z - a.at.z };
      const vn = v.x * a.n.x + v.y * a.n.y + v.z * a.n.z;
      const w = add(v, a.n, -vn);
      const vd = w.x * a.d.x + w.y * a.d.y + w.z * a.d.z;
      best = Math.max(best, Math.hypot(w.x - a.d.x * vd, w.y - a.d.y * vd, w.z - a.d.z * vd));
    }
  }
  return best;
}

const median = (xs: number[]): number => {
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

/** Is a stretch a way through: wide, a walker's height, floor at its foot on both sides (or a planned passage)? */
function wayThrough(input: CheckInput, space: SceneSpace, run: readonly Open[], width: number): boolean {
  const first = run[0];
  if (!first || width < T.openingWidth || stacked(first.d)) return false;
  const lo = minOf(run.map((o) => o.at.y));
  const hi = maxOf(run.map((o) => o.at.y));
  const mid = run.reduce((m, o) => add(m, o.at, 1 / run.length), { x: 0, y: 0, z: 0 });
  // a door or window set in the stretch (an arch, a glazed frame the rays pass through) makes it an opening
  const r = width / 2;
  const set = space.overlapping({
    min: { x: mid.x - r, y: lo, z: mid.z - r },
    max: { x: mid.x + r, y: hi, z: mid.z + r },
  });
  if (
    set.some(
      (j) =>
        space.scene.instances[j]?.role === "opening" || space.scene.instances[j]?.colourClass === "opening",
    )
  )
    return true;
  const plan = input.plan;
  if (plan) {
    for (const p of plan.passages) {
      const ab = { x: p.b.x - p.a.x, z: p.b.z - p.a.z };
      const l2 = ab.x * ab.x + ab.z * ab.z;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((mid.x - p.a.x) * ab.x + (mid.z - p.a.z) * ab.z) / l2)) : 0;
      if (Math.hypot(mid.x - (p.a.x + ab.x * t), mid.z - (p.a.z + ab.z * t)) <= T.openingWidth) return true;
    }
  }
  if (hi - lo < T.walkerHeight - T.seamRay) return false;
  return [1, -1].every((sgn) => {
    const at = add(mid, first.n, sgn * T.walkerWidth);
    return space.column(at.x, at.z, lo - T.flushStep - T.seamRay, lo + T.seamRay).length > 0;
  });
}

export const openSeamCheck: SceneCheck = {
  code: "open_seam",
  needsPlan: false,
  run(input) {
    const { scene, space } = input;
    const js = jointSpaceOf(space);
    const byPair = new Map<string, Open[]>();
    scene.instances.forEach((_, i) => {
      if (!surfacePiece(input, i)) return;
      for (const o of openStations(input, js, i)) {
        const key = `${String(Math.min(i, o.other))},${String(Math.max(i, o.other))}`;
        let l = byPair.get(key);
        if (!l) byPair.set(key, (l = []));
        l.push(o);
      }
    });
    const out: Finding[] = [];
    for (const [key, stations] of [...byPair].sort((a, b) => a[0].localeCompare(b[0], "en"))) {
      const [i, j] = key.split(",").map(Number) as [number, number];
      const runs = groups(stations, (k) => {
        const a = stations[k];
        const near: number[] = [];
        if (!a) return near;
        for (let m = k + 1; m < stations.length; m++) {
          const b = stations[m];
          if (b && Math.hypot(b.at.x - a.at.x, b.at.y - a.at.y, b.at.z - a.at.z) <= T.seamJoin) near.push(m);
        }
        return near;
      });
      for (const run of runs) {
        const length = runLength(run);
        if (length < T.seamLength) continue;
        const width = median(run.map((o) => o.width));
        if (width < T.seamWidth || wayThrough(input, space, run, width)) continue;
        const a = scene.instances[i];
        const b = scene.instances[j];
        if (!a || !b) continue;
        const box = emptyBox();
        for (const o of run) growBox(box, grownBox({ min: o.at, max: o.at }, width / 2));
        const across = stacked(run[0]?.d) ? "between courses" : "in the run";
        out.push({
          code: "open_seam",
          severity: "fault",
          where: {
            levelId: a.levelId,
            levelIndex: a.levelIndex,
            box: box.min.x <= box.max.x ? box : boxOfPieces(scene, [i, j]),
            cells: cellsOf(scene.instances, [i, j]),
            elementId: a.elementId,
          },
          pieces: [findingPiece(a, i), findingPiece(b, j)],
          measure: { width: r2(width), length: r2(length) },
          message: `a ${tiles(width)} slit ${tiles(length)} long ${across} between ${a.name} and ${b.name}: the surface is open there (seen through from either side)`,
        });
      }
    }
    return out;
  },
};
