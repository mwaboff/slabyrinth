/**
 * Floating and sunk pieces, from the meshes. A piece is carried when it rests on another (a line down from its mesh's
 * lowest points meets one within `floatGap` below, or `restDepth` into it), when it is structure touching structure
 * (a floor beside a floor at the same top, a floor on a wall, a roof on a roof: structure carries structure), or when
 * it hangs (facts, the plan or its role say so) within reach of structure, or when it is a piece of an assembly whose
 * surface touches another's in any direction (PlanFacts.heldAnyWay). Carrying spreads from the ground: a piece
 * whose bottom is its level's base with nothing at all under it. Whatever the ground never reaches floats: one finding
 * per group of touching floating pieces.
 *
 * Sunk: a loose piece (not organic dressing, which grows out of the ground) more than `sunkShare` of whose height is
 * below the ground it stands in. One that stands in the open under that ground (a post under a deck) is not in it.
 */
import { minOf } from "@slabyrinth/core";
import { objectOf } from "@slabyrinth/core/objects";
import type { SceneInstance, Vec3 } from "../types/index";
import { bodyPiece, findingPiece, groundPiece, hangs, organic, structural } from "./pieces";
import type { Hit, SceneSpace } from "./space";
import { CHECK_THRESHOLDS as T } from "./thresholds";
import type { CheckInput, Finding, SceneCheck } from "./types";
import { boxOfPieces, boxesNear as near, grownBox } from "../geom/box";
import { jointSpaceOf } from "./jointsMeasure";
import { groups, r2, roleOf, tiles } from "./util";

const MAX_SAMPLES = T.footSamples;

/** Points just inside a piece's lowest vertices (its feet, its base's corners), at most `footSamples`. */
export function bottomSamples(space: SceneSpace, idx: number): Vec3[] {
  const inst = space.scene.instances[idx];
  if (!inst) return [];
  const v = space.worldVertices(idx);
  const minY = inst.aabb.min.y;
  const cx = (inst.aabb.min.x + inst.aabb.max.x) / 2;
  const cz = (inst.aabb.min.z + inst.aabb.max.z) / 2;
  const seen = new Set<string>();
  const pts: Vec3[] = [];
  for (let i = 0; i + 2 < v.length; i += 3) {
    if ((v[i + 1] ?? Infinity) > minY + T.footBand) continue;
    let x = v[i] ?? 0;
    let z = v[i + 2] ?? 0;
    const dx = cx - x;
    const dz = cz - z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-6) {
      const k = Math.min(T.footInset, d) / d;
      x += dx * k;
      z += dz * k;
    }
    const key = `${Math.round(x * 20)},${Math.round(z * 20)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pts.push({ x, y: minY, z });
  }
  pts.sort((a, b) => a.x - b.x || a.z - b.z);
  if (pts.length <= MAX_SAMPLES) return pts.length > 0 ? pts : [{ x: cx, y: minY, z: cz }];
  const out: Vec3[] = [];
  for (let k = 0; k < MAX_SAMPLES; k++) {
    const p = pts[Math.floor((k * (pts.length - 1)) / (MAX_SAMPLES - 1))];
    if (p) out.push(p);
  }
  return out;
}

/** Do two structural pieces carry each other where they touch? Two grounds only when their tops are a step apart at most. */
function carries(a: SceneInstance, b: SceneInstance): boolean {
  if (!near(a.aabb, b.aabb, T.touch)) return false;
  if (groundPiece(a) && groundPiece(b)) return Math.abs(a.aabb.max.y - b.aabb.max.y) <= T.flushStep;
  return true;
}

export interface Support {
  /** Each piece's carriers. */
  carriers: number[][];
  /**
   * Of each piece's carriers, those it rests on by its own lowest points meeting their mesh (a reading of both
   * meshes); the others carry it by a box reach or a line through its middle or over its top, which says nothing of
   * whether the two meshes meet (the connection check measures those: connection.ts).
   */
  restsOn: Array<ReadonlySet<number>>;
  /** The pieces the ground carries by itself (its level's base with nothing under it, or the scene's bottom). */
  roots: boolean[];
  supported: boolean[];
  /** The highest surface under each piece's bottom points (−Infinity: nothing at all). */
  below: number[];
  /** The piece that surface belongs to (−1: none). */
  under: number[];
}

const SUPPORTS = new WeakMap<SceneSpace, Support>();

/** The support of a run's scene, worked out once for the checks that read it (one space per run, one plan). */
export function supportOf(input: CheckInput): Support {
  let s = SUPPORTS.get(input.space);
  if (!s) SUPPORTS.set(input.space, (s = support(input)));
  return s;
}

/** Who carries whom, and what the ground reaches. */
export function support(input: CheckInput): Support {
  const { scene, space, plan } = input;
  const n = scene.instances.length;
  const carriers: number[][] = Array.from({ length: n }, () => []);
  const roots: boolean[] = new Array<boolean>(n).fill(false);
  const below: number[] = new Array<number>(n).fill(-Infinity);
  const under: number[] = new Array<number>(n).fill(-1);
  const restsOn: Array<Set<number>> = Array.from({ length: n }, () => new Set<number>());
  const sceneBase = scene.bounds.min.y;
  // the board's one water plane (TaleSpire has one: the highest any level asks for)
  const boardPlane = (plan?.waterPlane ?? []).reduce((m, w) => Math.max(m, w), -Infinity);
  for (let i = 0; i < n; i++) {
    const inst = scene.instances[i];
    if (!inst || inst.role === "marker") continue;
    const bottom = inst.aabb.min.y;
    const rests = new Set<number>();
    let anyBelow = false;
    for (const s of bottomSamples(space, i))
      for (const h of space.column(s.x, s.z, -Infinity, bottom + T.restDepth, (j) => j === i)) {
        anyBelow = true;
        if (h.at > (below[i] ?? -Infinity)) {
          below[i] = h.at;
          under[i] = h.index;
        }
        if (h.at >= bottom - T.floatGap) {
          rests.add(h.index);
          restsOn[i]?.add(h.index);
        }
      }
    // a ground tile is laid on the box of the ground under it, whose real top may be uneven (rock): it stands there
    // unless a snap step of air or more shows between them
    const bed = scene.instances[under[i] ?? -1];
    if (
      bed &&
      groundPiece(inst) &&
      groundPiece(bed) &&
      Math.abs(bottom - bed.aabb.max.y) <= T.touch &&
      bottom - (below[i] ?? -Infinity) <= T.flushStep
    )
      rests.add(under[i] ?? -1);
    // what runs up through its middle carries it too (a crown on its trunk, a shade on its post): a piece whose
    // lowest points are its rim sits on what its centre line meets within its height
    const cx = (inst.aabb.min.x + inst.aabb.max.x) / 2;
    const cz = (inst.aabb.min.z + inst.aabb.max.z) / 2;
    for (const h of space.column(cx, cz, bottom - T.floatGap, inst.aabb.max.y, (j) => j === i))
      rests.add(h.index);
    // what stands under part of it, set in from its feet (a beam on posts narrower than it, under its ends' middles):
    // where their plans meet by more than a touch, a line down through the middle of that overlap, read on both
    // meshes: the piece's own underside there must sit on the other's surface (within the float gap above it or the
    // rest depth into it), so a table over a crate it does not reach, or an arch over a block in its opening, still
    // floats, and a plan overlap of a rounding hair carries nothing
    for (const j of space.overlapping({
      min: { x: inst.aabb.min.x, y: bottom - T.floatGap, z: inst.aabb.min.z },
      max: { x: inst.aabb.max.x, y: bottom + T.restDepth, z: inst.aabb.max.z },
    })) {
      const o = scene.instances[j];
      if (j === i || !o || o.role === "marker" || rests.has(j)) continue;
      const x0 = Math.max(inst.aabb.min.x, o.aabb.min.x);
      const x1 = Math.min(inst.aabb.max.x, o.aabb.max.x);
      const z0 = Math.max(inst.aabb.min.z, o.aabb.min.z);
      const z1 = Math.min(inst.aabb.max.z, o.aabb.max.z);
      if (x1 - x0 < T.touch || z1 - z0 < T.touch) continue;
      const mx = (x0 + x1) / 2;
      const mz = (z0 + z1) / 2;
      const own = space.heightsOf(i, mx, mz);
      if (own.length === 0) continue;
      const underside = minOf(own);
      for (const h of space.column(mx, mz, bottom - T.floatGap, bottom + T.restDepth, (k) => k !== j))
        if (underside - h.at <= T.floatGap && h.at - underside <= T.restDepth) rests.add(h.index);
    }
    // and structure its top meets right above it holds it up (a lantern under a canopy, a lamp from a beam)
    const top = inst.aabb.max.y;
    for (const h of space.column(cx, cz, top - T.touch, top + T.mountReach, (j) => {
      const o = scene.instances[j];
      return j === i || !o || !structural(o, plan);
    }))
      rests.add(h.index);
    // any piece it hangs from by its top: what stands just over its top whose real surface it touches (a lamp hung by
    // its hook from a beam, a sign from a bar), the same reading as the joint checks' touch
    for (const j of space.overlapping({
      min: { x: inst.aabb.min.x, y: top - T.touch, z: inst.aabb.min.z },
      max: { x: inst.aabb.max.x, y: top + T.touch, z: inst.aabb.max.z },
    })) {
      const o = scene.instances[j];
      if (j === i || !o || o.role === "marker" || rests.has(j) || o.aabb.min.y < top - T.mountReach) continue;
      const js = jointSpaceOf(space);
      if (js.measured(i) && js.measured(j) && js.distance(i, j, T.joinGap, T.joinGap) <= T.joinGap)
        rests.add(j);
    }
    const base = plan?.levelBase[inst.levelIndex] ?? sceneBase;
    // (an object's body reaching into the board's water floats: the water carries it, whatever lies under it)
    roots[i] =
      (!anyBelow && bottom <= base + T.groundSlack) ||
      bottom <= sceneBase + T.groundSlack ||
      (bodyPiece(inst, plan) && bottom < boardPlane);
    // a piece of an assembly is held by whatever its real surface touches, from any side, as the build reads it (core
    // compile/verify/assemblies.ts floatingGroups, by the same slack)
    if (inst.elementId !== null && plan?.heldAnyWay.has(inst.elementId) === true) {
      const js = jointSpaceOf(space);
      for (const j of space.overlapping(grownBox(inst.aabb, T.floatGap))) {
        if (j === i || rests.has(j) || scene.instances[j]?.role === "marker") continue;
        // (a piece with no mesh is not judged: it holds what comes near its box)
        if (!js.measured(i) || !js.measured(j) || js.distance(i, j, T.floatGap, T.floatGap) <= T.floatGap)
          rests.add(j);
      }
    }
    const list = carriers[i] ?? [];
    for (const j of rests) list.push(j);
    const isStructure = structural(inst, plan);
    // organic dressing clings to what it touches (a cliff face on a terrace's side, roots on a wall)
    const hanging = hangs(inst, plan) || organic(inst, plan);
    // an object's body is one assembled thing: its parts (rigging, a lantern on its post) hang on each other
    const body = bodyPiece(inst, plan);
    if (isStructure || hanging) {
      const reach = hanging || body ? T.mountReach : T.touch;
      const g = inst.aabb;
      for (const j of space.overlapping({
        min: { x: g.min.x - reach, y: g.min.y - reach, z: g.min.z - reach },
        max: { x: g.max.x + reach, y: g.max.y + reach, z: g.max.z + reach },
      })) {
        const o = scene.instances[j];
        if (j === i || !o || !structural(o, plan)) continue;
        const sameBody = body && objectOf(o.elementId ?? undefined) === objectOf(inst.elementId ?? undefined);
        if (hanging || sameBody ? near(inst.aabb, o.aabb, T.mountReach) : carries(inst, o)) list.push(j);
      }
    }
  }
  // spread from the ground: j carries i when j is in carriers[i]
  const carried: number[][] = Array.from({ length: n }, () => []);
  carriers.forEach((cs, i) => {
    for (const j of cs) carried[j]?.push(i);
  });
  const supported: boolean[] = roots.slice();
  const queue: number[] = [];
  roots.forEach((r, i) => {
    if (r) queue.push(i);
  });
  for (let q = 0; q < queue.length; q++) {
    const j = queue[q] ?? 0;
    for (const i of carried[j] ?? []) {
      if (supported[i]) continue;
      supported[i] = true;
      queue.push(i);
    }
  }
  scene.instances.forEach((inst, i) => {
    if (inst.role === "marker") supported[i] = true;
  });
  return { carriers, restsOn, roots, supported, below, under };
}

/**
 * What the support check reads of the build's declarations (none without them): a declared surface, member or part
 * piece is left to its group's reading (jointsDeclared.ts: joined on as a whole by real contact with what is outside
 * it, never by a box reach; a lifted group is detached there); a `rests` piece is carried only when it stands on the
 * ground or really touches (or rests on) what carries it.
 */
export function declaredSupport(input: CheckInput): { readAsGroup: Set<number>; restsLoose: Set<number> } {
  const readAsGroup = new Set<number>();
  const restsLoose = new Set<number>();
  if (!input.intent) return { readAsGroup, restsLoose };
  const js = jointSpaceOf(input.space);
  const s = supportOf(input);
  const touches = (i: number, j: number): boolean =>
    !js.measured(i) || !js.measured(j) || js.distance(i, j, T.joinGap, T.joinGap) <= T.joinGap;
  input.scene.instances.forEach((_, i) => {
    const r = roleOf(input, i)?.role;
    if (r === "surface" || r === "member" || r === "part") readAsGroup.add(i);
    if (r === "rests" && s.supported[i] && !s.roots[i] && (s.restsOn[i]?.size ?? 0) === 0)
      if (!(s.carriers[i] ?? []).some((j) => touches(i, j))) restsLoose.add(i);
  });
  return { readAsGroup, restsLoose };
}

export const floatingCheck: SceneCheck = {
  code: "floating",
  needsPlan: false,
  run(input) {
    const { scene } = input;
    const s = supportOf(input);
    const declared = declaredSupport(input);
    const loose = scene.instances
      .map((_, i) => i)
      .filter((i) => (!s.supported[i] || declared.restsLoose.has(i)) && !declared.readAsGroup.has(i));
    const out: Finding[] = [];
    const clusters = groupTouching(input.space, loose);
    for (const idx of clusters) {
      const first = scene.instances[idx[0] ?? -1];
      if (!first) continue;
      const box = boxOfPieces(scene, idx);
      // the air under the group: from a piece's bottom to the highest surface under it that is not the group's own
      // (a candle on a plate on a bench: the air is under the plate)
      const own = new Set(idx);
      let gap = Infinity;
      let over = -1;
      let low = first;
      for (const i of idx) {
        const inst = scene.instances[i];
        if (!inst) continue;
        const bottom = inst.aabb.min.y;
        for (const p of idx.length === 1 ? [] : bottomSamples(input.space, i)) {
          const h = input.space.column(p.x, p.z, -Infinity, bottom + T.restDepth, (j) => own.has(j))[0];
          if (h && bottom - h.at < gap) {
            gap = bottom - h.at;
            over = h.index;
            low = inst;
          }
        }
        const b = s.below[i] ?? -Infinity;
        if (idx.length === 1 && Number.isFinite(b) && bottom - b < gap) {
          gap = bottom - b;
          over = s.under[i] ?? -1;
          low = inst;
        }
      }
      const names = [...new Set(idx.map((i) => scene.instances[i]?.name ?? "?"))];
      const base = scene.instances[over];
      // what it stands over, and whether it was set on that piece's box top rather than its real surface
      const onBoxTop = base !== undefined && Math.abs(base.aabb.max.y - low.aabb.min.y) <= T.floatGap;
      // (sunk a little into what is under it, there is no air: that thing is what nothing carries)
      const air = !Number.isFinite(gap)
        ? "nothing at all under it"
        : gap <= 0
          ? `it stands in the ${base?.name ?? "surface"} under it`
          : `${tiles(gap)} of air between it and the ${base?.name ?? "surface"} under it${onBoxTop ? " (it stands at that piece's box top, above its real surface)" : ""}`;
      out.push({
        code: "floating",
        severity: "fault",
        where: {
          levelId: first.levelId,
          levelIndex: first.levelIndex,
          box,
          cells: cellsOf(scene.instances, idx),
          elementId: first.elementId,
        },
        pieces: idx.map((i) => findingPiece(scene.instances[i] as SceneInstance, i)),
        measure: {
          pieces: idx.length,
          ...(Number.isFinite(gap) ? { gap: r2(gap) } : {}),
          ...(base ? { underBoxTop: r2(base.aabb.max.y - low.aabb.min.y) } : {}),
        },
        message: `${String(idx.length)} piece(s) float (${names.slice(0, 3).join(", ")}${names.length > 3 ? ", …" : ""}): ${air}, and nothing that reaches the ground carries them`,
      });
    }
    return out;
  },
};

/** How far down the ground goes that a surface is the top of: each piece of it reaches the next, with no air between. */
function solidTo(space: SceneSpace, x: number, z: number, hits: readonly Hit[]): number {
  let bottom = hits[0]?.at ?? -Infinity;
  for (const h of hits) {
    if (h.at < bottom - T.floatGap) break;
    // (a tile's mesh may have no underside: then its box says how thick it is)
    const own = minOf(space.heightsOf(h.index, x, z));
    const box = space.scene.instances[h.index]?.aabb.min.y ?? own;
    bottom = Math.min(bottom, own < h.at - T.touch ? own : box);
  }
  return bottom;
}

export const sunkCheck: SceneCheck = {
  code: "sunk",
  needsPlan: false,
  run(input) {
    const { scene, space, plan } = input;
    const { below } = supportOf(input);
    const out: Finding[] = [];
    scene.instances.forEach((inst, i) => {
      if (inst.role === "marker" || structural(inst, plan) || hangs(inst, plan) || organic(inst, plan))
        return;
      if (inst.elementId !== null && plan?.sunkByPlan.has(inst.elementId)) return;
      const h = inst.aabb.max.y - inst.aabb.min.y;
      if (h < T.sunkMinHeight) return;
      const cx = (inst.aabb.min.x + inst.aabb.max.x) / 2;
      const cz = (inst.aabb.min.z + inst.aabb.max.z) / 2;
      const hits = space.column(cx, cz, inst.aabb.min.y, inst.aabb.max.y, (j) => {
        const o = scene.instances[j];
        return j === i || !o || !groundPiece(o);
      });
      const surface = hits[0]?.at;
      if (surface === undefined) return;
      const share = (surface - inst.aabb.min.y) / h;
      if (share <= T.sunkShare) return;
      // a post under a deck stands in the open under it, on what is below: it is not in the deck's ground. (One that
      // only hangs down through a floor, or whose footing cannot be told, is.)
      const foot = below[i] ?? -Infinity;
      if (foot >= inst.aabb.min.y - T.floatGap && foot < solidTo(space, cx, cz, hits) - T.floatGap) return;
      const ground = scene.instances[hits[0]?.index ?? -1];
      out.push({
        code: "sunk",
        severity: share > T.sunkFault ? "fault" : "warn",
        where: {
          levelId: inst.levelId,
          levelIndex: inst.levelIndex,
          box: inst.aabb,
          cells: inst.cell ? [inst.cell] : [],
          elementId: inst.elementId,
        },
        pieces: [findingPiece(inst, i), ...(ground ? [findingPiece(ground, hits[0]?.index ?? -1)] : [])],
        measure: { buried: r2(share), depth: r2(surface - inst.aabb.min.y) },
        message: `${inst.name} is ${String(Math.round(share * 100))}% under the ${ground?.name ?? "ground"} it stands in (${tiles(surface - inst.aabb.min.y)} deep)`,
      });
    });
    return out;
  },
};

/** Groups pieces (indexes) whose boxes touch, on the same level (through the space's hash, never every pair). */
export function groupTouching(space: SceneSpace, idx: readonly number[], d: number = T.touch): number[][] {
  const pos = new Map(idx.map((i, k) => [i, k]));
  return groups(idx, (k) => {
    const a = space.scene.instances[idx[k] ?? -1];
    if (!a) return [];
    const g = a.aabb;
    return space
      .overlapping({
        min: { x: g.min.x - d, y: g.min.y - d, z: g.min.z - d },
        max: { x: g.max.x + d, y: g.max.y + d, z: g.max.z + d },
      })
      .map((j) => pos.get(j))
      .filter((m): m is number => m !== undefined && m > k)
      .filter((m) => space.scene.instances[idx[m] ?? -1]?.levelIndex === a.levelIndex);
  });
}

/** The plan cells of some pieces (distinct, in order). */
export function cellsOf(
  instances: readonly SceneInstance[],
  idx: readonly number[],
): Array<readonly [number, number]> {
  const seen = new Set<string>();
  const out: Array<readonly [number, number]> = [];
  for (const i of idx) {
    const c = instances[i]?.cell;
    if (!c) continue;
    const k = `${String(c[0])},${String(c[1])}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}
