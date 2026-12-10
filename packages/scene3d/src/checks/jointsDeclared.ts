/**
 * The joint checks driven by what a build declares its pieces to be (PieceRole: a role and a group). A declaration
 * adds readings, it never removes the shape-only ones (seams.ts, connection.ts run on every piece as well); findings
 * the two would both make (the same two pieces) are made once, by the declared reading.
 *
 * Joined on: a declared surface, member or part group is read as a whole. Its pieces that touch each other (real
 * surfaces within `joinGap`; a piece drawn as a box is taken as touching what it reaches) make its components; a
 * component is joined on when one of its pieces stands on the ground (the support check's ground) or really touches
 * (or rests on) something joined on OUTSIDE the group. Touches inside a group never carry it, and no box reach does:
 * a course or a row lifted off what it sat on is detached however its own pieces touch. Undeclared pieces are joined
 * on by any real touch of something joined on.
 *
 *   surface  neighbouring pieces of a group (real surfaces within `seamMax`, nothing between them, along each flat
 *            piece's face) leave no slit of `seamWidth` or more; a gap is closed by any piece standing in it, by a
 *            passage the plan made there, or by an opening the build declares (`opensTo`);
 *   member   each end of each long piece (a section) meets some piece (inside it or within `joinGap`), and the group
 *            is one connected whole (a section missing between two nodes breaks it);
 *   part     joined on as above, and touching the group it is meant to reach (`on`) when the build names one;
 *   rests    the support check's, but what carries it must really touch it;
 *   apart    never detached; when it is in fact held only by a box reach the declarations report says so.
 *
 * A piece that is absent cannot be found missing: nothing in the scene says it should be there.
 */
import type { Box3, Vec3 } from "../types/index";
import { boxGap, boxOfPieces, grownBox } from "../geom/box";
import { jointSpaceOf, sectionOf, type JointSpace } from "./jointsMeasure";
import { findingPiece, groundPiece } from "./pieces";
import { dirToWorld, type SceneSpace } from "./space";
import { cellsOf, supportOf } from "./support";
import { CHECK_THRESHOLDS as T } from "./thresholds";
import type { CheckInput, Finding, PieceIntent } from "./types";
import { groups, r2, roleOf, tiles } from "./util";

/** One declared group: its role, id and pieces (by scene index), and what the build says of it. */
export interface DeclaredGroup {
  role: PieceIntent;
  id: string;
  pieces: number[];
  on?: string;
}

const pairKey = (i: number, j: number): string => `${String(Math.min(i, j))},${String(Math.max(i, j))}`;

/** The declared groups, by role and id, in order of their first piece. */
export function declaredGroupsOf(input: CheckInput): DeclaredGroup[] {
  const out = new Map<string, DeclaredGroup>();
  if (!input.intent) return [];
  input.scene.instances.forEach((inst, i) => {
    const r = roleOf(input, i);
    if (!r || inst.role === "marker") return;
    const k = `${r.role}\n${r.group}`;
    let g = out.get(k);
    if (!g)
      out.set(
        k,
        (g = { role: r.role, id: r.group, pieces: [], ...(r.on !== undefined ? { on: r.on } : {}) }),
      );
    g.pieces.push(i);
  });
  return [...out.values()];
}

/** Do two pieces really touch (a piece drawn as a box is taken as touching what it reaches)? */
function touches(js: JointSpace, i: number, j: number): boolean {
  const a = js.space.scene.instances[i];
  const b = js.space.scene.instances[j];
  if (!a || !b || boxGap(a.aabb, b.aabb) > T.joinGap) return false;
  return !js.measured(i) || !js.measured(j) || js.distance(i, j, T.joinGap, T.joinGap) <= T.joinGap;
}

/** A group's components: its pieces split by their touches. */
function componentsOf(js: JointSpace, pieces: readonly number[]): number[][] {
  const pos = new Map(pieces.map((p, k) => [p, k]));
  return groups(pieces, (k) => {
    const i = pieces[k] ?? -1;
    const inst = js.space.scene.instances[i];
    if (!inst) return [];
    return js.space
      .overlapping(grownBox(inst.aabb, T.joinGap))
      .filter((j) => (pos.get(j) ?? -1) > k && touches(js, i, j))
      .map((j) => pos.get(j) ?? -1);
  });
}

/**
 * A member group's components: its pieces joined by their touches, or through one piece of another group that both
 * touch (a support the member passes over, a sleeve), never through the ground.
 */
function memberComponents(js: JointSpace, pieces: readonly number[]): number[][] {
  const pos = new Map(pieces.map((p, k) => [p, k]));
  const scene = js.space.scene;
  return groups(pieces, (k) => {
    const i = pieces[k] ?? -1;
    const inst = scene.instances[i];
    if (!inst) return [];
    const out = new Set<number>();
    for (const j of js.space.overlapping(grownBox(inst.aabb, T.joinGap))) {
      if (j === i || !touches(js, i, j)) continue;
      const m = pos.get(j);
      if (m !== undefined) {
        if (m > k) out.add(m);
        continue;
      }
      const via = scene.instances[j];
      if (!via || via.role === "marker" || groundPiece(via)) continue;
      for (const l of js.space.overlapping(grownBox(via.aabb, T.joinGap))) {
        const n = pos.get(l);
        if (n !== undefined && n > k && touches(js, l, j)) out.add(n);
      }
    }
    return [...out];
  });
}

/** Which pieces are joined on, read by the declared groups as wholes (see the head of this file). */
interface Joined {
  joined: boolean[];
  /** The declared surface, member and part groups' components, with their group. */
  components: Array<{ group: DeclaredGroup; pieces: number[] }>;
}

const JOINED = new WeakMap<SceneSpace, Joined>();

export function joinedOn(input: CheckInput): Joined {
  const memo = JOINED.get(input.space);
  if (memo) return memo;
  const { scene, space } = input;
  const js = jointSpaceOf(space);
  const s = supportOf(input);
  const components: Joined["components"] = [];
  const compOf = new Map<number, number>();
  for (const g of declaredGroupsOf(input)) {
    if (g.role !== "surface" && g.role !== "member" && g.role !== "part") continue;
    for (const c of componentsOf(js, g.pieces)) {
      for (const i of c) compOf.set(i, components.length);
      components.push({ group: g, pieces: c });
    }
  }
  const joined = new Array<boolean>(scene.instances.length).fill(false);
  const queue: number[] = [];
  const join = (i: number): void => {
    const c = compOf.get(i);
    for (const k of c === undefined ? [i] : (components[c]?.pieces ?? [])) {
      if (joined[k]) continue;
      joined[k] = true;
      queue.push(k);
    }
  };
  scene.instances.forEach((inst, i) => {
    if (s.roots[i] || inst.role === "marker") join(i);
  });
  for (let q = 0; q < queue.length; q++) {
    const j = queue[q] ?? 0;
    const inst = scene.instances[j];
    if (!inst) continue;
    const cj = compOf.get(j);
    for (const i of space.overlapping(grownBox(inst.aabb, T.joinGap))) {
      if (joined[i] || scene.instances[i]?.role === "marker") continue;
      const ci = compOf.get(i);
      // a group is carried by what is outside it: a touch inside one group carries nothing
      if (ci !== undefined && cj !== undefined && components[ci]?.group === components[cj]?.group) continue;
      if (s.restsOn[i]?.has(j) === true || touches(js, i, j)) join(i);
    }
  }
  const out = { joined, components };
  JOINED.set(input.space, out);
  return out;
}

const centre = (b: Box3): Vec3 => ({
  x: (b.min.x + b.max.x) / 2,
  y: (b.min.y + b.max.y) / 2,
  z: (b.min.z + b.max.z) / 2,
});

/** The distance from a point to the segment a–b. */
function toSegment(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const l2 = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z;
  const t =
    l2 > 0
      ? Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y + (p.z - a.z) * ab.z) / l2))
      : 0;
  return Math.hypot(p.x - (a.x + ab.x * t), p.y - (a.y + ab.y * t), p.z - (a.z + ab.z * t));
}

/**
 * Does the way from flat piece `i`'s middle `from` to `to` run along its face (not within 45° of its face's normal)?
 * A piece that is not flat (its thinnest extent more than half its middle one) has no face to judge by.
 */
function alongFace(js: JointSpace, i: number, from: Vec3, to: Vec3): boolean {
  const ax = js.axes(i);
  const inst = js.space.scene.instances[i];
  if (!ax || !inst || !js.measured(i)) return true;
  if ((ax.to[2] - ax.from[2]) * 2 > ax.to[1] - ax.from[1]) return true;
  const n = dirToWorld(inst, { x: ax.axes[2][0], y: ax.axes[2][1], z: ax.axes[2][2] });
  const v = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return Math.abs((v.x * n.x + v.y * n.y + v.z * n.z) / l) < Math.SQRT1_2;
}

/** Is a planned passage there (on the level of `levelIndex`, from the steps below its floor to a storey above)? */
function plannedPassage(input: CheckInput, mid: Vec3, levelIndex: number): boolean {
  for (const p of input.plan?.passages ?? []) {
    if (p.levelIndex !== levelIndex || mid.y < p.a.y - T.walkerHeight || mid.y > p.a.y + T.passageHeight)
      continue;
    const ab = { x: p.b.x - p.a.x, z: p.b.z - p.a.z };
    const l2 = ab.x * ab.x + ab.z * ab.z;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((mid.x - p.a.x) * ab.x + (mid.z - p.a.z) * ab.z) / l2)) : 0;
    if (Math.hypot(mid.x - (p.a.x + ab.x * t), mid.z - (p.a.z + ab.z * t)) <= T.openingWidth) return true;
  }
  return false;
}

/**
 * Slits in declared surfaces. Two pieces of a group are neighbours when their real surfaces come within `seamMax`,
 * each lies along the other's face (a flat piece), and no third piece of the group lies between them: one touching
 * both whose middle lies within `seamBetween` (as a slope) of the line between theirs, as the piece between two others
 * on a curve does. Neighbours at least `seamWidth` apart leave a slit unless something closes it: any piece the line
 * between their middles meets or whose solid holds its middle (of any group; a piece drawn as a box counts), a
 * passage the plan made there, or an opening the build declares between them. A pair with a piece drawn as a box is
 * not measured. One fault per pair; the pairs, for the shape-only reading not to say the same again.
 */
export function declaredSurfaceSeams(input: CheckInput): { findings: Finding[]; pairs: Set<string> } {
  const { scene, space } = input;
  const js = jointSpaceOf(space);
  const findings: Finding[] = [];
  const pairs = new Set<string>();
  for (const g of declaredGroupsOf(input)) {
    if (g.role !== "surface") continue;
    const inGroup = new Set(g.pieces);
    for (const a of g.pieces) {
      const A = scene.instances[a];
      if (!A || !js.measured(a)) continue;
      const opens = new Set(roleOf(input, a)?.opensTo ?? []);
      for (const b of space.overlapping(grownBox(A.aabb, T.seamMax))) {
        if (b <= a || !inGroup.has(b) || !js.measured(b)) continue;
        const B = scene.instances[b];
        if (!B) continue;
        const key = pairKey(a, b);
        if (opens.has(b) || (roleOf(input, b)?.opensTo ?? []).includes(a)) {
          pairs.add(key);
          continue;
        }
        const gap = js.distance(a, b, T.seamMax);
        if (!Number.isFinite(gap) || gap < T.seamWidth) continue;
        const ca = centre(A.aabb);
        const cb = centre(B.aabb);
        if (!alongFace(js, a, ca, cb) || !alongFace(js, b, cb, ca)) continue;
        const span = Math.hypot(cb.x - ca.x, cb.y - ca.y, cb.z - ca.z);
        const between = g.pieces.some((c) => {
          const C = scene.instances[c];
          if (c === a || c === b || !C) return false;
          return (
            toSegment(centre(C.aabb), ca, cb) <= (T.seamBetween * span) / 2 &&
            touches(js, a, c) &&
            touches(js, b, c)
          );
        });
        if (between) continue;
        const mid = { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2, z: (ca.z + cb.z) / 2 };
        const others = (k: number): boolean => k === a || k === b || scene.instances[k]?.role === "marker";
        if (js.segment(ca, cb, others) !== null || js.inside(mid, others) !== null) continue;
        if (plannedPassage(input, mid, A.levelIndex)) continue;
        pairs.add(key);
        findings.push({
          code: "open_seam",
          severity: "fault",
          detail: `declared surface "${g.id}": neighbouring pieces do not meet`,
          where: {
            levelId: A.levelId,
            levelIndex: A.levelIndex,
            box: boxOfPieces(scene, [a, b]),
            cells: cellsOf(scene.instances, [a, b]),
            elementId: A.elementId,
          },
          pieces: [findingPiece(A, a), findingPiece(B, b)],
          measure: { width: r2(gap) },
          message: `a ${tiles(gap)} slit in the surface "${g.id}" between ${A.name} and ${B.name}: neighbouring pieces of it do not meet`,
        });
      }
    }
  }
  return { findings, pairs };
}

/**
 * Breaks in declared members. A section is a piece of the group at least `memberAspect` times as long as it is thick
 * (the others are nodes). Each end of a section must meet some piece, of any group (its end point inside it or within
 * `joinGap` of its surface). An end that meets nothing is broken when a piece of the group stands within reach of it
 * (the section's length, at least `memberReach`) that does not touch the section and is not reached from it through
 * `memberDetour` touching pieces of the group. And the group must be one connected whole: each further component is
 * broken off at its nearest piece. One fault per broken joint; the pairs, for the shape-only reading.
 */
export function declaredMemberBreaks(input: CheckInput): { findings: Finding[]; pairs: Set<string> } {
  const { scene, space } = input;
  const js = jointSpaceOf(space);
  const findings: Finding[] = [];
  const pairs = new Set<string>();
  const report = (g: DeclaredGroup, s: number, o: number, gap: number, why: string): void => {
    const key = pairKey(s, o);
    const A = scene.instances[s];
    const B = scene.instances[o];
    if (pairs.has(key) || !A || !B) return;
    pairs.add(key);
    const far = Number.isFinite(gap) ? tiles(gap) : `more than ${tiles(T.detachReach)}`;
    findings.push({
      code: "member_broken",
      severity: "fault",
      detail: `declared member "${g.id}": ${why}`,
      where: {
        levelId: A.levelId,
        levelIndex: A.levelIndex,
        box: boxOfPieces(scene, [s, o]),
        cells: cellsOf(scene.instances, [s, o]),
        elementId: A.elementId,
      },
      pieces: [findingPiece(A, s), findingPiece(B, o)],
      measure: Number.isFinite(gap) ? { gap: r2(gap) } : {},
      message: `the member "${g.id}" breaks between ${A.name} and ${B.name}: their real surfaces are ${far} apart and nothing fills the joint`,
    });
  };
  for (const g of declaredGroupsOf(input)) {
    if (g.role !== "member") continue;
    const inGroup = new Set(g.pieces);
    const near = new Map<number, number[]>();
    for (const i of g.pieces) {
      const inst = scene.instances[i];
      if (!inst) continue;
      near.set(
        i,
        space
          .overlapping(grownBox(inst.aabb, T.joinGap))
          .filter((j) => j !== i && inGroup.has(j) && touches(js, i, j)),
      );
    }
    const reached = (from: number): Set<number> => {
      const seen = new Set([from]);
      let ring = [from];
      for (let step = 0; step < T.memberDetour; step++) {
        const next: number[] = [];
        for (const i of ring)
          for (const j of near.get(i) ?? [])
            if (!seen.has(j)) {
              seen.add(j);
              next.push(j);
            }
        ring = next;
      }
      return seen;
    };
    for (const s of g.pieces) {
      const m = sectionOf(js, s);
      if (!m || m.length < T.memberAspect * m.thick) continue;
      const reach = Math.max(T.memberReach, m.length);
      for (const e of m.ends) {
        // met by any piece standing at the end, of whatever group (a support, a node, a sleeve)
        const meets = space
          .overlapping(grownBox({ min: e, max: e }, T.joinGap))
          .some(
            (j) =>
              j !== s &&
              scene.instances[j]?.role !== "marker" &&
              (!js.measured(j) ||
                js.inside(e, (k) => k !== j) === j ||
                js.pointDistance(j, e, T.joinGap) <= T.joinGap),
          );
        if (meets) continue;
        const close = reached(s);
        let best = -1;
        let bestGap = Infinity;
        for (const j of space.overlapping(grownBox({ min: e, max: e }, reach))) {
          if (!inGroup.has(j) || close.has(j)) continue;
          if (!Number.isFinite(js.pointDistance(j, e, reach))) continue;
          const gap = js.distance(s, j, reach);
          if (gap < bestGap) {
            bestGap = gap;
            best = j;
          }
        }
        if (best >= 0) report(g, s, best, bestGap, "a section's end meets nothing");
      }
    }
    // one connected whole (through its own touches, or a piece of another group both touch: a support it passes
    // over, a sleeve; not the ground): each further component broken off at its nearest piece to the first
    const comps = memberComponents(js, g.pieces);
    const main = comps[0] ?? [];
    for (const c of comps.slice(1)) {
      let best: [number, number] = [-1, -1];
      let bestGap = Infinity;
      for (const i of c)
        for (const j of main) {
          const d = js.distance(i, j, Math.min(bestGap, T.detachReach));
          if (d < bestGap || best[0] < 0) {
            bestGap = Math.min(bestGap, d);
            best = [i, j];
          }
        }
      if (best[0] >= 0) report(g, best[0], best[1], bestGap, "its pieces are not one connected whole");
    }
  }
  return { findings, pairs };
}

/**
 * Declared surface, member and part groups not joined on (each component of a group that touches nothing joined on
 * outside it), and parts that do not touch the group they are meant to reach (`on`). One fault each; the pieces
 * reported, for the shape-only reading not to say the same again.
 */
export function declaredDetached(input: CheckInput): { findings: Finding[]; pieces: Set<number> } {
  const { scene, space } = input;
  const js = jointSpaceOf(space);
  const { joined, components } = joinedOn(input);
  const findings: Finding[] = [];
  const pieces = new Set<number>();
  const push = (g: DeclaredGroup, idx: number[], near: number, gap: number, why: string): void => {
    const first = scene.instances[idx[0] ?? -1];
    if (!first) return;
    for (const i of idx) pieces.add(i);
    const other = scene.instances[near];
    const where = Number.isFinite(gap)
      ? `${tiles(gap)} from the ${other?.name ?? "piece"} nearest it`
      : `nothing within ${tiles(T.detachReach)}`;
    findings.push({
      code: "detached",
      severity: "fault",
      detail: `declared ${g.role} "${g.id}": ${why}`,
      where: {
        levelId: first.levelId,
        levelIndex: first.levelIndex,
        box: boxOfPieces(scene, idx),
        cells: cellsOf(scene.instances, idx),
        elementId: first.elementId,
      },
      pieces: [
        ...idx.map((i) => findingPiece(scene.instances[i] ?? first, i)),
        ...(other ? [findingPiece(other, near)] : []),
      ],
      measure: { pieces: idx.length, ...(Number.isFinite(gap) ? { gap: r2(gap) } : {}) },
      message: `the ${g.role} "${g.id}" (${String(idx.length)} piece(s)) ${why}: ${where}`,
    });
  };
  /** The nearest piece to `idx` among `among` (real surfaces), and the gap. */
  const nearest = (idx: readonly number[], among: (j: number) => boolean): [number, number] => {
    let gap = Infinity;
    let near = -1;
    for (const i of idx) {
      const inst = scene.instances[i];
      if (!inst) continue;
      for (const j of space.overlapping(grownBox(inst.aabb, T.detachReach))) {
        if (!among(j) || idx.includes(j)) continue;
        const d = js.distance(i, j, Math.min(gap, T.detachReach));
        if (d < gap) {
          gap = d;
          near = j;
        }
      }
    }
    return [near, gap];
  };
  for (const c of components) {
    if (c.pieces.every((i) => joined[i])) continue;
    const inGroup = new Set(c.group.pieces);
    const [near, gap] = nearest(c.pieces, (j) => joined[j] === true && !inGroup.has(j));
    push(c.group, c.pieces, near, gap, "touches nothing joined on outside it");
  }
  for (const g of declaredGroupsOf(input)) {
    if (g.role !== "part" || g.on === undefined) continue;
    const target = new Set(
      declaredGroupsOf(input)
        .filter((h) => h.id === g.on)
        .flatMap((h) => h.pieces),
    );
    if (g.pieces.some((i) => pieces.has(i))) continue;
    const reaches = g.pieces.some((i) => {
      const inst = scene.instances[i];
      return (
        inst !== undefined &&
        space.overlapping(grownBox(inst.aabb, T.joinGap)).some((j) => target.has(j) && touches(js, i, j))
      );
    });
    if (reaches) continue;
    const [near, gap] = nearest(g.pieces, (j) => target.has(j));
    push(g, g.pieces, near, gap, `does not reach "${g.on}", what it is meant to be on`);
  }
  return { findings, pieces };
}

/** A report on the declarations themselves: pieces per role, and groups or pieces whose declaration said little. */
export interface DeclarationReport {
  roles: Partial<Record<PieceIntent, number>>;
  notes: Array<{ role: PieceIntent; group: string; pieces: number[]; note: string }>;
}

export function declarationReport(input: CheckInput): DeclarationReport {
  const { scene, space } = input;
  const js = jointSpaceOf(space);
  const s = supportOf(input);
  const roles: DeclarationReport["roles"] = {};
  const notes: DeclarationReport["notes"] = [];
  const note = (g: DeclaredGroup, pieces: number[], text: string): void => {
    notes.push({ role: g.role, group: g.id, pieces, note: text });
  };
  for (const g of declaredGroupsOf(input)) {
    roles[g.role] = (roles[g.role] ?? 0) + g.pieces.length;
    if (g.role === "rests" || g.role === "apart") {
      for (const i of g.pieces) {
        if (!s.supported[i] || s.roots[i] || (s.restsOn[i]?.size ?? 0) > 0) continue;
        if (!(s.carriers[i] ?? []).some((j) => touches(js, i, j)))
          note(
            g,
            [i],
            `declared ${g.role}: held only by a box reach (its real surface touches nothing that carries it)`,
          );
      }
      continue;
    }
    if (g.pieces.length === 1) note(g, g.pieces, "a group of one piece: nothing of it to compare");
    else if ((g.role === "member" ? memberComponents : componentsOf)(js, g.pieces).length > 1)
      note(g, g.pieces, "its pieces are not all connected to each other");
    if (g.role === "member") {
      const sections = g.pieces.filter((i) => {
        const m = sectionOf(js, i);
        return m !== null && m.length >= T.memberAspect * m.thick;
      }).length;
      if (sections === 0) note(g, g.pieces, "no long piece in it (only node-like pieces): no end to check");
      else if (sections === 1) note(g, g.pieces, "one section: no joint between sections to check");
    }
    if (g.role === "surface" && g.pieces.length > 1) {
      const close = g.pieces.some((a) => {
        const A = scene.instances[a];
        return (
          A !== undefined &&
          g.pieces.some((b) => b !== a && boxGap(A.aabb, scene.instances[b]?.aabb ?? A.aabb) <= T.seamMax)
        );
      });
      if (!close) note(g, g.pieces, "its pieces are all far apart: no neighbours to compare");
    }
  }
  return { roles, notes };
}
