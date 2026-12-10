/**
 * Open seams, on real meshes (design §5.3): a see-through slit where a standing surface stops and the next piece of it
 * starts too far on, between courses stacked one on another, between the pieces of a run, round a curve or a corner,
 * at any height and any turn.
 *
 * A surface piece (a standing built face by the scene's classifier, unless the build says which pieces are surfaces) is
 * read at its top and at the sides along its longer way (turned with it; a square piece both ways): the end of a thick
 * piece faces along its run, not across the surface. Stations are points of its large standing faces (a face whose
 * way at least `seamFace` of its surface faces) within `seamBand` of that side, `seamStep` apart. From each station a
 * short ray crosses the surface along its normal (`seamRay` out to `seamRay` in), stepped on past the side every
 * `seamStep`: the first step whose ray meets any piece (crosses a face, or runs inside a solid) ends the stretch. Met
 * at once, the joint is closed there. Met after an open stretch no wider than `seamMax`, it is a slit when the piece
 * met is a surface piece (or a door or window in one) and one surface runs on either side: the station's own face back
 * by the slit's width, and the piece met on beyond it by half the width with a face that continues the station's
 * (turned from it by no more than `seamContinue`, off its plane by no more than the slit's width). Met by nothing, or by
 * anything else, the surface simply ends.
 *
 * A seam is a run of such stations between the same two pieces at least `seamLength` long, as wide as its stations'
 * median: a fault when it is seen through (nothing within `seamThrough` of its middle either way) between shells; a
 * warning when a piece stands right behind it (a backed recess) or when it lies between solid masses (a piece with no
 * back face within `seamShell`: a block a tile thick, a rock, a single face). The finding's detail says which, and
 * which opening rule applied. Where the build has a plan, only a passage the plan made there (on the slit's level, from
 * the steps below its floor to a storey above) or a door, window or steps crossing the surface's plane inside the gap
 * make a stretch an opening; only a scene with no plan (a bare slab) falls back to its shape (wide and tall enough to
 * walk through, on floor both sides). Pieces drawn as boxes are not measured.
 * Floors and roofs are the surface checks' (deck_hole, roof_open); gaps a person can walk or fall through along planned
 * walls stay shell_gap's.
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
import { declaredGroups, groups, r2, roleOf, tiles } from "./util";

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

/**
 * One open station: where (mid-gap, world), how wide, the piece met, the station's normal and way, and whether nothing
 * stands behind the slit within `seamThrough` either way (seen through) or how near the nearest piece behind it is.
 */
interface Open {
  at: Vec3;
  width: number;
  other: number;
  n: Vec3;
  d: Vec3;
  behind: number;
  /** Either piece is no shell there (a solid mass, a single face): reported as a warning between masses. */
  massive: boolean;
}

/** Is a joint's way up (courses stacked one on another) rather than along (pieces of a run)? */
const stacked = (d: Vec3 | undefined): boolean => d !== undefined && Math.abs(d.y) > Math.hypot(d.x, d.z);

const add = (a: Vec3, b: Vec3, k: number): Vec3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });

/** Is the piece a surface the seam check reads (stated, else standing structure)? */
function surfacePiece(input: CheckInput, idx: number): boolean {
  const inst = input.scene.instances[idx];
  // a piece drawn as a box is not measured (its box is not its surface)
  if (!inst || inst.role === "marker" || inst.stand !== "mesh") return false;
  // a piece the build says something of is read by its declared group (surfaceGroupSeams), never by shape
  if (roleOf(input, idx) !== null) return false;
  // standing built faces by the scene's one classifier (scene/classify.ts: role, palette role, catalog, shape): not
  // floors, roofs, stairs and ladders, lines and banners, or the doors and windows set in a wall (a post is read too:
  // a wall stopping short of it is a slit, a rail merely beside it does not continue its face)
  return inst.colourClass === "wall" && !roofPiece(inst) && inst.role !== "opening";
}

/**
 * Is the piece a shell where a ray meets it: its back face within `seamShell` behind the face met (`n` points out of
 * that face)? A surface is built of shells (panels, courses, planks); a slit beside a solid mass (a rock column, a
 * block a tile thick, a single-faced piece) is still reported, as a warning that it lies between masses.
 */
function shell(js: JointSpace, idx: number, at: Vec3, n: Vec3): boolean {
  return js.segmentPiece(idx, add(at, n, -T.seamStep / 2), add(at, n, -T.seamShell)) !== null;
}

/** A roof's pieces: their courses and gable seams are the roof checks' (roof_open, shell_gap's roof runs). */
const roofPiece = (inst: SceneInstance): boolean => inst.layer === "roof" || inst.colourClass === "roof";

/** Can the piece met across a slit be the surface's other side (a surface piece, or a door or window set in it)? */
function partner(input: CheckInput, idx: number): boolean {
  if (surfacePiece(input, idx)) return true;
  const inst = input.scene.instances[idx];
  return input.intent?.(idx) == null && inst?.role === "opening" && inst.stand === "mesh" && !roofPiece(inst);
}

/**
 * Does one surface run on either side of a slit `width` wide? The station's own piece runs back along its face by the
 * width; the piece met runs on past the slit by half of it with a face that continues the station's (`continues`,
 * measured half a slit on, so the first edge met, an end or a corner, does not decide it). A gap wider than what
 * stands beside it, or between pieces that meet at an angle or stand off one another, is a space between things, not
 * a slit in a surface. Null when it does not; else whether the piece met is a shell there.
 */
function runsOn(
  js: JointSpace,
  own: number,
  met: number,
  s: Vec3,
  n: Vec3,
  d: Vec3,
  width: number,
): { shell: boolean } | null {
  const back = add(s, d, -width);
  const ownThere =
    js.segmentPiece(own, add(back, n, T.seamRay), add(back, n, -T.seamRay)) !== null ||
    js.inside(back, (j) => j !== own) === own;
  if (!ownThere) return null;
  const on = add(s, d, width * 1.5);
  const face = js.segmentFace(met, add(on, n, T.seamRay), add(on, n, -T.seamRay));
  if (face === null || !continues(n, face, width)) return null;
  return { shell: shell(js, met, add(on, n, T.seamRay - 2 * T.seamRay * face.at), n) };
}

/**
 * How near the nearest piece behind a slit stands, either way across the surface from its middle (0 when the middle
 * is inside a solid), or Infinity when nothing stands within `seamThrough`: then the slit is seen through. A slit with
 * a piece right behind it (a back-to-back wall, a floor's edge) is a backed recess.
 */
function behind(js: JointSpace, mid: Vec3, n: Vec3, skip: (idx: number) => boolean): number {
  if (js.inside(mid, skip) !== null) return 0;
  let best = Infinity;
  for (const sgn of [1, -1]) {
    const h = js.segment(mid, add(mid, n, sgn * T.seamThrough), skip);
    if (h) best = Math.min(best, h.at * T.seamThrough);
  }
  return best;
}

/**
 * Does the face met across a slit continue the station's face: turned from it by no more than `seamContinue`, and
 * standing off its plane by no more than the slit is wide? Two pieces that meet at an angle or stand off one another
 * (a rail beside a post, a reveal's own return, rock columns, a nook in a solid) are not one surface.
 */
function continues(n: Vec3, hit: { at: number; normal: Vec3 }, width: number): boolean {
  const turn = Math.abs(n.x * hit.normal.x + n.y * hit.normal.y + n.z * hit.normal.z);
  // the ray runs from seamRay out to seamRay in: the share along it says how far off the station's plane the face is
  const off = Math.abs(T.seamRay - 2 * T.seamRay * hit.at);
  return turn >= T.seamContinue && off <= Math.max(width, T.seamStep);
}

/** Does a piece's side run along its longer way (or is it square within the facts pass's 10 %)? Its end is not walked. */
function alongSide(grid: { box: readonly number[] }, axis: 0 | 1 | 2): boolean {
  if (axis === 1) return true;
  const ext = (a: number): number => (grid.box[a + 3] ?? 0) - (grid.box[a] ?? 0);
  return ext(axis) * T.seamSquare >= ext(axis === 0 ? 2 : 0);
}

/** The open stations of one piece's sides. */
function openStations(input: CheckInput, js: JointSpace, idx: number): Open[] {
  const { scene } = input;
  const inst = scene.instances[idx];
  const mesh = inst ? scene.meshes.get(inst.meshKey) : undefined;
  const grid = js.grid(idx);
  if (!inst || !mesh || !grid) return [];
  const skip = (j: number): boolean => j === idx || scene.instances[j]?.role === "marker";
  const steps = Math.ceil(T.seamMax / T.seamStep);
  const out: Open[] = [];
  for (const side of SIDES) {
    if (!alongSide(grid, side.axis)) continue;
    const dl = {
      x: side.axis === 0 ? side.sign : 0,
      y: side.axis === 1 ? side.sign : 0,
      z: side.axis === 2 ? side.sign : 0,
    };
    const d = dirToWorld(inst, dl);
    for (const st of stationsOf(js, idx, mesh, side)) {
      const s = toWorld(inst, st.p);
      const n = dirToWorld(inst, st.n);
      // the piece's own face is there just inside its side (and whether the piece is a shell there)
      const q0 = add(s, d, -T.seamInset);
      const own = js.segmentFace(idx, add(q0, n, T.seamRay), add(q0, n, -T.seamRay));
      if (own === null) continue;
      const ownShell = shell(js, idx, add(q0, n, T.seamRay - 2 * T.seamRay * own.at), n);
      for (let k = 1; k <= steps; k++) {
        const q = add(s, d, k * T.seamStep);
        // met: a face the ray crosses, or the inside of a piece the ray runs in (a solid wider than the ray)
        const face = js.segment(add(q, n, T.seamRay), add(q, n, -T.seamRay), skip);
        const hit = face?.index ?? js.inside(q, skip);
        if (hit === null) continue;
        // a slit is between two pieces of one surface: met first by anything else (a solid's inside, a face that
        // does not continue this one), the surface just ends there
        const width = ((2 * k - 1) * T.seamStep) / 2;
        const mid = add(s, d, width / 2);
        const on =
          k > 1 && face !== null && partner(input, hit) ? runsOn(js, idx, hit, s, n, d, width) : null;
        if (on)
          out.push({
            at: mid,
            width,
            other: hit,
            n,
            d,
            behind: behind(js, mid, n, skip),
            massive: !ownShell || !on.shell,
          });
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

/**
 * Is a stretch an opening, and by which rule? A door or window piece set in it (an arch, a glazed frame the rays pass
 * through) or, where the build has a plan, a passage the plan made there (on the stretch's level, within a storey above
 * its floor). Only a scene with no plan (a bare slab) falls back to its shape: at least `openingWidth` wide, a walker's
 * height tall, floor at its foot on both sides. Null: not an opening.
 */
function openingRule(
  input: CheckInput,
  js: JointSpace,
  space: SceneSpace,
  run: readonly Open[],
  width: number,
  levelIndex: number,
): string | null {
  const first = run[0];
  if (!first || stacked(first.d)) return null;
  const lo = minOf(run.map((o) => o.at.y));
  const hi = maxOf(run.map((o) => o.at.y));
  const mid = run.reduce((m, o) => add(m, o.at, 1 / run.length), { x: 0, y: 0, z: 0 });
  const r = width / 2;
  const set = space.overlapping({
    min: { x: mid.x - r, y: lo, z: mid.z - r },
    max: { x: mid.x + r, y: hi, z: mid.z + r },
  });
  // a door, a window or steps set in the stretch (an arch, a glazed frame, a stair up to a door) make it a way through,
  // when the piece crosses the surface's plane inside the gap: a line in that plane across the gap (at a few of its
  // stations' heights) or up through its middle meets it; a flight merely standing against the wall does not
  const across = [run[0], run[Math.floor(run.length / 2)], run[run.length - 1]].flatMap((o) =>
    o ? [[add(o.at, o.d, -o.width / 2), add(o.at, o.d, o.width / 2)] as const] : [],
  );
  const lines = [
    ...across,
    [
      { ...mid, y: lo },
      { ...mid, y: hi },
    ] as const,
  ];
  const way = (j: number): boolean => {
    const o = space.scene.instances[j];
    if (
      o === undefined ||
      !(
        o.role === "opening" ||
        o.role === "link" ||
        o.colourClass === "opening" ||
        o.colourClass === "stairs"
      )
    )
      return false;
    return lines.some(([p, q]) => js.segmentPiece(j, p, q) !== null || js.inside(p, (k) => k !== j) === j);
  };
  if (set.some(way)) return "an opening piece or steps are set in it";
  const plan = input.plan;
  if (plan) {
    for (const p of plan.passages) {
      // from the steps up to it (through a plinth under its floor) to a storey above its floor
      if (p.levelIndex !== levelIndex || hi < p.a.y - T.walkerHeight || lo > p.a.y + T.passageHeight)
        continue;
      const ab = { x: p.b.x - p.a.x, z: p.b.z - p.a.z };
      const l2 = ab.x * ab.x + ab.z * ab.z;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((mid.x - p.a.x) * ab.x + (mid.z - p.a.z) * ab.z) / l2)) : 0;
      if (Math.hypot(mid.x - (p.a.x + ab.x * t), mid.z - (p.a.z + ab.z * t)) <= T.openingWidth)
        return "the plan made a passage there";
    }
    return null;
  }
  if (width < T.openingWidth || hi - lo < T.walkerHeight - T.seamRay) return null;
  const floored = [1, -1].every((sgn) => {
    const at = add(mid, first.n, sgn * T.walkerWidth);
    return space.column(at.x, at.z, lo - T.flushStep - T.seamRay, lo + T.seamRay).length > 0;
  });
  return floored ? "no plan: wide and tall enough to walk through, on floor both sides" : null;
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
        const a = scene.instances[i];
        const b = scene.instances[j];
        if (!a || !b) continue;
        if (width < T.seamWidth || openingRule(input, js, space, run, width, a.levelIndex) !== null) continue;
        const box = emptyBox();
        for (const o of run) growBox(box, grownBox({ min: o.at, max: o.at }, width / 2));
        const across = stacked(run[0]?.d) ? "between courses" : "in the run";
        // seen through when most of its stations see nothing behind; else a recess backed by what stands behind it
        const seen = run.filter((o) => !Number.isFinite(o.behind)).length * 2 >= run.length;
        const back = median(run.map((o) => o.behind).filter((v) => Number.isFinite(v)));
        // between solid masses when most of its stations have a piece that is no shell beside them
        const massive = run.filter((o) => o.massive).length * 2 > run.length;
        const opening = input.plan
          ? "no planned passage or opening piece there"
          : "no plan: not wide and tall enough on floor to be a way through";
        out.push({
          code: "open_seam",
          severity: seen && !massive ? "fault" : "warn",
          detail: `${seen ? "seen through" : `backed (a piece ${r2(back).toFixed(2)} behind it)`}${massive ? "; between solid masses" : ""}; ${opening}`,
          where: {
            levelId: a.levelId,
            levelIndex: a.levelIndex,
            box: box.min.x <= box.max.x ? box : boxOfPieces(scene, [i, j]),
            cells: cellsOf(scene.instances, [i, j]),
            elementId: a.elementId,
          },
          pieces: [findingPiece(a, i), findingPiece(b, j)],
          measure: { width: r2(width), length: r2(length), seenThrough: seen ? 1 : 0 },
          message: `a ${tiles(width)} slit ${tiles(length)} long ${across} between ${a.name} and ${b.name}: ${seen ? "the surface is open there, seen through from either side" : "the surface is open there onto what stands just behind it"}`,
        });
      }
    }
    for (const f of surfaceGroupSeams(input, js)) out.push(f);
    return out;
  },
};

const centre = (b: { min: Vec3; max: Vec3 }): Vec3 => ({
  x: (b.min.x + b.max.x) / 2,
  y: (b.min.y + b.max.y) / 2,
  z: (b.min.z + b.max.z) / 2,
});

/**
 * Slits in declared surfaces: the build says which pieces make one surface (a group), whatever they are (tiles,
 * props, turned props, curved rows). Two pieces of a group are neighbours when their real surfaces come within
 * `seamMax`, no other piece of the group stands between them (the line between their middles meets none), and, for a
 * flat piece, the other lies along its face rather than across it (the far side of a small ring faces it, it does not
 * continue it). Neighbours whose real surfaces stay at least `seamWidth` apart leave a slit: a fault, one per pair.
 */
function surfaceGroupSeams(input: CheckInput, js: JointSpace): Finding[] {
  const { scene, space } = input;
  const out: Finding[] = [];
  for (const [group, members] of declaredGroups(input, "surface")) {
    const inGroup = new Set(members.filter((i) => js.measured(i)));
    for (const a of inGroup) {
      const A = scene.instances[a];
      if (!A) continue;
      for (const b of space.overlapping(grownBox(A.aabb, T.seamMax))) {
        if (b <= a || !inGroup.has(b)) continue;
        const B = scene.instances[b];
        if (!B) continue;
        const gap = js.distance(a, b, T.seamMax);
        if (!Number.isFinite(gap) || gap < T.seamWidth) continue;
        const ca = centre(A.aabb);
        const cb = centre(B.aabb);
        if (!alongFace(js, a, ca, cb) || !alongFace(js, b, cb, ca)) continue;
        const between = (k: number): boolean => k === a || k === b || !inGroup.has(k);
        const mid = { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2, z: (ca.z + cb.z) / 2 };
        if (js.segment(ca, cb, between) !== null || js.inside(mid, between) !== null) continue;
        out.push({
          code: "open_seam",
          severity: "fault",
          detail: `declared surface "${group}": neighbouring pieces do not meet`,
          where: {
            levelId: A.levelId,
            levelIndex: A.levelIndex,
            box: boxOfPieces(scene, [a, b]),
            cells: cellsOf(scene.instances, [a, b]),
            elementId: A.elementId,
          },
          pieces: [findingPiece(A, a), findingPiece(B, b)],
          measure: { width: r2(gap) },
          message: `a ${tiles(gap)} slit in the surface "${group}" between ${A.name} and ${B.name}: neighbouring pieces of it do not meet`,
        });
      }
    }
  }
  return out;
}

/**
 * Does the way from piece `i`'s middle `from` to `to` run along its face? Only a flat piece (its thinnest extent at
 * most half its middle one) has a face to judge by: the way may not lie within 45° of its face's normal.
 */
function alongFace(js: JointSpace, i: number, from: Vec3, to: Vec3): boolean {
  const ax = js.axes(i);
  const inst = js.space.scene.instances[i];
  if (!ax || !inst) return true;
  const mid = ax.to[1] - ax.from[1];
  const thin = ax.to[2] - ax.from[2];
  if (thin * 2 > mid) return true;
  const n = dirToWorld(inst, { x: ax.axes[2][0], y: ax.axes[2][1], z: ax.axes[2][2] });
  const v = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return Math.abs((v.x * n.x + v.y * n.y + v.z * n.z) / l) < Math.SQRT1_2;
}
