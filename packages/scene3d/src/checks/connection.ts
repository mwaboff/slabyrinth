/**
 * The connection checks, on real meshes (design §5.4): what holds a build together is where its pieces' surfaces meet,
 * not where their boxes do.
 *
 * member_broken: a member is a piece much longer than it is thick (geom/principalAxes.ts, whichever way it lies: level,
 * upright or sloped). Two members chain when their axes run within 30° of each other and an end of one lies within
 * reach of an end of the other, in line (across the axis by no more than half the thicker one's thickness) and each
 * lying on beyond the other's end: they are meant to read as one body end to end. Each end chains with its nearest
 * such end only, when that one's nearest is it too (paired members side by side each keep their own chain; members
 * stacked side by side in courses are a whole thickness off line, a lattice). Built structure only, unless the build
 * says a piece is a member. The joint is broken when their real surfaces stay more than `joinGap` apart and no third
 * piece fills it (lies across the line between the ends and touches both: a sleeve, a post, a joint piece).
 *
 * detached: the support check carries a piece by its lowest points resting on a mesh below, or by reach (structure
 * whose box touches structure, a hung thing within reach of a wall, a line through its middle or over its top). Here
 * every carry by reach must also be a touch of the two real surfaces (within `joinGap`, or a long piece's end inside the
 * other's solid: a section seated in a collar or a body, jointsDeclared.ts endInside), or a touch of anything already
 * joined: what the support check carries but no chain of real touches joins to the ground is detached, one finding per
 * group of such pieces that touch each other. A thing that stands on the ground or on anything else by its own lowest
 * points is attached, as it is in the game; a thing that touches nothing at all is the floating check's. A chained
 * member joint counts as joined here, and a group made only of sections of a broken member is left to member_broken,
 * so one fault is one finding. Pieces drawn as boxes are not measured (and taken as touching what they reach).
 *
 * A build that says what its pieces are (PieceIntent) sharpens both: a `member` chains whatever its shape, any other
 * stated role does not; an `apart` piece is never detached.
 */
import type { SceneInstance, Vec3 } from "../types/index";
import { boxOfPieces, grownBox } from "../geom/box";
import { jointSpaceOf, sectionOf, type JointSpace, type Member } from "./jointsMeasure";
import { findingPiece, hangs, structural } from "./pieces";
import type { SceneSpace } from "./space";
import { cellsOf, declaredSupport, supportOf } from "./support";
import { CHECK_THRESHOLDS as T } from "./thresholds";
import type { CheckInput, Finding, SceneCheck } from "./types";
import { groups, r2, roleOf, tiles } from "./util";
import { declaredDetached, declaredMemberBreaks, endInside } from "./jointsDeclared";

/**
 * The piece as a member by its shape alone, or null: built structure (a beam, a post, a rail, a line, never loose
 * dressing a bottle's shape) at most `memberThick` across and at least `memberAspect` times as long. A declaration
 * never removes this reading: declared groups are read as well (jointsDeclared.ts).
 */
export function memberOf(input: CheckInput, idx: number): Member | null {
  const inst = input.scene.instances[idx];
  if (!inst || !structural(inst, input.plan)) return null;
  const m = sectionOf(jointSpaceOf(input.space), idx);
  return m && m.thick <= T.memberThick && m.length >= T.memberAspect * m.thick ? m : null;
}

const dist = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** A chained joint: two members meant to run on as one, the ends that meet, and their real gap. */
export interface MemberJoint {
  a: Member;
  b: Member;
  /** The ends that meet (of a, of b). */
  at: readonly [Vec3, Vec3];
  /** The real surfaces' distance (Infinity: farther than the reach looked). */
  gap: number;
  /** Closed: touching, or a third piece touches both at the joint. */
  closed: boolean;
}

/**
 * Do two members chain end to end (parallel, an end of each near the other's, each running on away from it)? The
 * ends that meet (which end of each, and where), or null.
 */
function chainEnds(a: Member, b: Member): { ka: 0 | 1; kb: 0 | 1; at: readonly [Vec3, Vec3] } | null {
  if (Math.abs(a.u.x * b.u.x + a.u.y * b.u.y + a.u.z * b.u.z) < T.memberBend) return null;
  let best: { ka: 0 | 1; kb: 0 | 1 } | null = null;
  let bd = Infinity;
  for (const k of [0, 1] as const)
    for (const m of [0, 1] as const) {
      const d = dist(a.ends[k], b.ends[m]);
      if (d < bd) {
        bd = d;
        best = { ka: k, kb: m };
      }
    }
  if (!best || bd > T.memberReach) return null;
  const ea = a.ends[best.ka];
  const eb = b.ends[best.kb];
  const fa = a.ends[best.ka === 0 ? 1 : 0];
  const fb = b.ends[best.kb === 0 ? 1 : 0];
  // each lies beyond the other's end, along the other's own axis, by at least a quarter of its length (end to end,
  // not side by side)
  const beyond = (far: Vec3, end: Vec3, other: Member): number => {
    const out = { x: end.x - far.x, y: end.y - far.y, z: end.z - far.z };
    const l = Math.hypot(out.x, out.y, out.z) || 1;
    const c = {
      x: (other.ends[0].x + other.ends[1].x) / 2,
      y: (other.ends[0].y + other.ends[1].y) / 2,
      z: (other.ends[0].z + other.ends[1].z) / 2,
    };
    return ((c.x - end.x) * out.x + (c.y - end.y) * out.y + (c.z - end.z) * out.z) / l;
  };
  if (beyond(fa, ea, b) < b.length / 4 || beyond(fb, eb, a) < a.length / 4) return null;
  // in line: the other's end lies across the axis by no more than half the thicker one's thickness (their sections
  // overlap); members side by side in courses lie a whole thickness apart
  const across = (far: Vec3, end: Vec3, p: Vec3): number => {
    const u = { x: end.x - far.x, y: end.y - far.y, z: end.z - far.z };
    const l = Math.hypot(u.x, u.y, u.z) || 1;
    const v = { x: p.x - end.x, y: p.y - end.y, z: p.z - end.z };
    const s = (v.x * u.x + v.y * u.y + v.z * u.z) / l;
    return Math.sqrt(Math.max(0, v.x * v.x + v.y * v.y + v.z * v.z - s * s));
  };
  const half = Math.max(a.thick, b.thick) / 2;
  if (across(fa, ea, eb) > half || across(fb, eb, ea) > half) return null;
  return { ...best, at: [ea, eb] };
}

const JOINTS = new WeakMap<SceneSpace, MemberJoint[]>();

/** Every chained member joint of the scene, measured (once per run). */
export function memberJoints(input: CheckInput): MemberJoint[] {
  const memo = JOINTS.get(input.space);
  if (memo) return memo;
  const { scene, space } = input;
  const js = jointSpaceOf(space);
  const members = new Map<number, Member>();
  scene.instances.forEach((_, i) => {
    const m = memberOf(input, i);
    if (m) members.set(i, m);
  });
  // every chain candidate; a chain is one section after another, so each end chains with its nearest candidate only,
  // and only when that candidate's end has it as its nearest too (paired members side by side each keep their own)
  const pairs: Array<{ a: Member; b: Member; c: NonNullable<ReturnType<typeof chainEnds>>; d: number }> = [];
  const nearest = new Map<string, { d: number; other: number }>();
  const endKey = (i: number, k: number): string => `${String(i)}:${String(k)}`;
  const offer = (key: string, d: number, other: number): void => {
    const cur = nearest.get(key);
    if (!cur || d < cur.d || (d === cur.d && other < cur.other)) nearest.set(key, { d, other });
  };
  for (const a of members.values()) {
    const inst = scene.instances[a.index];
    if (!inst) continue;
    for (const j of space.overlapping(grownBox(inst.aabb, T.memberReach))) {
      if (j <= a.index) continue;
      const b = members.get(j);
      if (!b) continue;
      const c = chainEnds(a, b);
      if (!c) continue;
      const d = dist(c.at[0], c.at[1]);
      pairs.push({ a, b, c, d });
      offer(endKey(a.index, c.ka), d, b.index);
      offer(endKey(b.index, c.kb), d, a.index);
    }
  }
  const out: MemberJoint[] = [];
  for (const { a, b, c } of pairs) {
    if (
      nearest.get(endKey(a.index, c.ka))?.other !== b.index ||
      nearest.get(endKey(b.index, c.kb))?.other !== a.index
    )
      continue;
    const gap = js.distance(a.index, b.index, T.memberReach + T.joinGap, T.joinGap);
    const closed = gap <= T.joinGap || bridged(input, js, a, b, c.at);
    out.push({ a, b, at: c.at, gap, closed });
  }
  JOINTS.set(input.space, out);
  return out;
}

/**
 * Does a third piece fill the joint: lie across the members' line between their ends (a post between two rails, a
 * sleeve, a joint piece) and touch both? A piece that only passes beside the gap leaves it open.
 */
function bridged(
  input: CheckInput,
  js: JointSpace,
  a: Member,
  b: Member,
  at: readonly [Vec3, Vec3],
): boolean {
  const [p, q] = at;
  const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2 };
  const box = {
    min: { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), z: Math.min(p.z, q.z) },
    max: { x: Math.max(p.x, q.x), y: Math.max(p.y, q.y), z: Math.max(p.z, q.z) },
  };
  const skip = (k: number): boolean => k === a.index || k === b.index;
  return input.space
    .overlapping(box)
    .some(
      (k) =>
        !skip(k) &&
        input.scene.instances[k]?.role !== "marker" &&
        (js.segmentPiece(k, p, q) !== null || js.inside(mid, (j) => j !== k) === k) &&
        js.distance(a.index, k, T.joinGap, T.joinGap) <= T.joinGap &&
        js.distance(b.index, k, T.joinGap, T.joinGap) <= T.joinGap,
    );
}

export const memberBrokenCheck: SceneCheck = {
  code: "member_broken",
  needsPlan: false,
  run(input) {
    const { scene } = input;
    const out: Finding[] = [];
    // what the build declares is read too; a pair it reads is not said again here
    const declared = declaredMemberBreaks(input);
    for (const j of memberJoints(input)) {
      const key = `${String(Math.min(j.a.index, j.b.index))},${String(Math.max(j.a.index, j.b.index))}`;
      if (j.closed || declared.pairs.has(key)) continue;
      // (two sections of one laid line: read there in the order they were laid)
      const line = declared.lines.get(j.a.index);
      if (line !== undefined && declared.lines.get(j.b.index) === line) continue;
      const a = scene.instances[j.a.index];
      const b = scene.instances[j.b.index];
      if (!a || !b) continue;
      const gap = Number.isFinite(j.gap) ? j.gap : T.memberReach + T.joinGap;
      const far = Number.isFinite(j.gap) ? "" : "more than ";
      out.push({
        code: "member_broken",
        severity: "fault",
        where: {
          levelId: a.levelId,
          levelIndex: a.levelIndex,
          box: boxOfPieces(scene, [j.a.index, j.b.index]),
          cells: cellsOf(scene.instances, [j.a.index, j.b.index]),
          elementId: a.elementId,
        },
        pieces: [findingPiece(a, j.a.index), findingPiece(b, j.b.index)],
        measure: { gap: r2(gap), ends: r2(dist(j.at[0], j.at[1])) },
        message: `${a.name} and ${b.name} run on as one member (in line, ends ${tiles(dist(j.at[0], j.at[1]))} apart) but their real surfaces are ${far}${tiles(gap)} apart: the joint is open`,
      });
    }
    for (const f of declared.findings) out.push(f);
    return out;
  },
};

export const detachedCheck: SceneCheck = {
  code: "detached",
  needsPlan: false,
  run(input) {
    const { scene, space } = input;
    const js = jointSpaceOf(space);
    const s = supportOf(input);
    const n = scene.instances.length;
    // a chained member joint joins its two members here (member_broken reports it when it is open)
    const chainedTo: number[][] = Array.from({ length: n }, () => []);
    for (const j of memberJoints(input)) {
      chainedTo[j.a.index]?.push(j.b.index);
      chainedTo[j.b.index]?.push(j.a.index);
    }
    const carried: number[][] = Array.from({ length: n }, () => []);
    s.carriers.forEach((cs, i) => {
      for (const j of cs) carried[j]?.push(i);
    });
    // a piece drawn as a box is not measured: what it may touch is taken as touching (a box would only guess)
    // a hung piece (a wall light, a lantern) may stand off what it hangs on by the support check's own mount reach
    const reachOf = (i: number, j: number): number => {
      const a = scene.instances[i];
      const b = scene.instances[j];
      return (a && hangs(a, input.plan)) || (b && hangs(b, input.plan)) ? T.mountReach : T.joinGap;
    };
    const touch = (i: number, j: number): boolean => {
      if (!js.measured(i) || !js.measured(j)) return true;
      const r = reachOf(i, j);
      return js.distance(i, j, r, r) <= r || endInside(js, i, j);
    };
    // joined to the ground by real touches: spread from the ground along the support's carries, each carry by reach
    // checked on the two meshes
    const joined = s.roots.slice();
    scene.instances.forEach((inst, i) => {
      if (inst.role === "marker") joined[i] = true;
    });
    const queue: number[] = [];
    joined.forEach((r, i) => {
      if (r) queue.push(i);
    });
    const spread = (): void => {
      for (let q = 0; q < queue.length; q++) {
        const j = queue[q] ?? 0;
        for (const i of carried[j] ?? []) {
          if (joined[i] || !(s.restsOn[i]?.has(j) === true || touch(i, j))) continue;
          joined[i] = true;
          queue.push(i);
        }
        for (const i of chainedTo[j] ?? []) {
          if (joined[i]) continue;
          joined[i] = true;
          queue.push(i);
        }
      }
    };
    spread();
    // what the support carries by reach but the ground's spread missed may still touch something joined that does not
    // carry it (a vine on roots, a bracket on a beam beside the wall it was hung on)
    const unjoined = (): number[] =>
      scene.instances.map((_, i) => i).filter((i) => s.supported[i] && !joined[i] && js.measured(i));
    for (let changed = true; changed;) {
      changed = false;
      for (const i of unjoined()) {
        const inst = scene.instances[i];
        if (!inst) continue;
        const by = space
          .overlapping(grownBox(inst.aabb, T.joinGap))
          .find((j) => joined[j] && j !== i && touch(i, j));
        if (by === undefined) continue;
        joined[i] = true;
        queue.push(i);
        changed = true;
      }
      if (changed) spread();
    }
    // what the build declares is read too (its groups as wholes); pieces it reports are not said again here, nor a
    // piece declared to rest that is held only by a box reach (the floating check reports it)
    const declared = declaredDetached(input);
    const restsLoose = declaredSupport(input).restsLoose;
    const loose = unjoined().filter((i) => !declared.pieces.has(i) && !restsLoose.has(i));
    if (loose.length === 0) return declared.findings;
    const pos = new Map(loose.map((i, k) => [i, k]));
    const clusters = groups(loose, (k) => {
      const i = loose[k] ?? -1;
      const inst = scene.instances[i];
      if (!inst) return [];
      return space
        .overlapping(grownBox(inst.aabb, T.joinGap))
        .filter((j) => {
          const m = pos.get(j);
          return m !== undefined && m > k && touch(i, j);
        })
        .concat((chainedTo[i] ?? []).filter((j) => (pos.get(j) ?? -1) > k))
        .map((j) => pos.get(j) ?? -1);
    });
    // a member already reported broken is reported once, as broken: a group made only of its sections is not again
    // detached
    const broken = new Set<number>();
    for (const j of memberJoints(input))
      if (!j.closed) {
        broken.add(j.a.index);
        broken.add(j.b.index);
      }
    const out: Finding[] = [];
    for (const idx of clusters) {
      const first = scene.instances[idx[0] ?? -1];
      if (!first || idx.every((i) => broken.has(i))) continue;
      // the nearest piece the ground does reach, by real surfaces
      let gap = Infinity;
      let near = -1;
      for (const i of idx) {
        const inst = scene.instances[i];
        if (!inst) continue;
        for (const j of space.overlapping(grownBox(inst.aabb, T.detachReach))) {
          if (!joined[j] || scene.instances[j]?.role === "marker") continue;
          const d = js.distance(i, j, Math.min(gap, T.detachReach));
          if (d < gap) {
            gap = d;
            near = j;
          }
        }
      }
      const names = [...new Set(idx.map((i) => scene.instances[i]?.name ?? "?"))];
      const other = scene.instances[near];
      const at = Number.isFinite(gap)
        ? `${tiles(gap)} from the ${other?.name ?? "piece"} nearest it`
        : `more than ${tiles(T.detachReach)} from anything joined to the ground`;
      // pieces the build declares apart are reported, not trusted, but as a warning: it says they stand alone
      const apart = idx.every((i) => roleOf(input, i)?.role === "apart");
      out.push({
        code: "detached",
        severity: apart ? "warn" : "fault",
        ...(apart ? { detail: "declared apart, but held only by a box reach" } : {}),
        where: {
          levelId: first.levelId,
          levelIndex: first.levelIndex,
          box: boxOfPieces(scene, idx),
          cells: cellsOf(scene.instances, idx),
          elementId: first.elementId,
        },
        pieces: [
          ...idx.map((i) => findingPiece(scene.instances[i] as SceneInstance, i)),
          ...(other ? [findingPiece(other, near)] : []),
        ],
        measure: { pieces: idx.length, ...(Number.isFinite(gap) ? { gap: r2(gap) } : {}) },
        message: `${String(idx.length)} piece(s) (${names.slice(0, 3).join(", ")}${names.length > 3 ? ", …" : ""}) are held up only by their box: their real surface touches nothing joined to the ground, ${at}`,
      });
    }
    for (const f of declared.findings) out.push(f);
    return out;
  },
};
