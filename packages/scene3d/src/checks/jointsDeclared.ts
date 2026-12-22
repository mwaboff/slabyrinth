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
 *            door, window or steps standing in it at any height, by a passage the plan made there, or by an opening
 *            the build declares (`opensTo`) at least `openingWidth` wide (narrower, it is read as any gap); and a
 *            group held by its ends or sides still rests on what is under it along its run (not lifted off it);
 *   member   each end of each long piece (a section) meets some piece (lies in it, or touches it where the section
 *            further in does not), and the group is one connected whole (a section missing between two nodes);
 *   part     joined on as above, and touching the group it is meant to reach (`on`) when the build names one;
 *   rests    the support check's, but what carries it must really touch it;
 *   apart    never detached; when it is in fact held only by a box reach the declarations report says so.
 *
 * A piece that is absent cannot be found missing: nothing in the scene says it should be there.
 */
import { minOf } from "@slabyrinth/core";
import type { Box3, Vec3 } from "../types/index";
import { boxGap, boxOfPieces, grownBox } from "../geom/box";
import { jointSpaceOf, sectionOf, type JointSpace } from "./jointsMeasure";
import { findingPiece, groundPiece } from "./pieces";
import { passageExcuses } from "./plan";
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

/**
 * Does an end of either piece, read as a section (a long piece), lie seated in the other: truly inside its solid (an
 * odd number of the other's faces above the end on the vertical through it, and some below: a section set into a body
 * or a socket), or enclosed by it (its mesh above and below) within `joinGap` plus the section's own thickness of its
 * surface (a section in a sleeve or a collar that holds it closely)? Its surface may then stand off every surface of the
 * other, and it is joined all
 * the same. An end that merely has the other's mesh above and below it (between two plates, far from both) is not.
 */
export function endInside(js: JointSpace, i: number, j: number): boolean {
  for (const [s, o] of [
    [i, j],
    [j, i],
  ] as const) {
    const m = sectionOf(js, s);
    if (!m || m.length < T.memberAspect * m.thick) continue;
    for (const e of m.ends) {
      if (solidAround(js, o, e)) return true;
      // (enclosed: the other's mesh above and below it, and close)
      const reach = T.joinGap + m.thick;
      if (js.inside(e, (x) => x !== o) === o && js.pointDistance(o, e, reach) <= reach) return true;
    }
  }
  return false;
}

/** Is point `e` inside piece `o`'s solid: an odd number of its faces above it on the vertical, and some below? */
function solidAround(js: JointSpace, o: number, e: Vec3): boolean {
  const b = js.space.boxes[o];
  if (
    !b ||
    e.y < b.min.y ||
    e.y > b.max.y ||
    e.x < b.min.x ||
    e.x > b.max.x ||
    e.z < b.min.z ||
    e.z > b.max.z
  )
    return false;
  // (faces met twice where two triangles share an edge counted once)
  const hs = [...new Set(js.space.heightsOf(o, e.x, e.z).map((h) => Math.round(h * 1e4)))].map(
    (h) => h / 1e4,
  );
  const above = hs.filter((h) => h > e.y).length;
  return above % 2 === 1 && hs.some((h) => h < e.y);
}

/**
 * Do two pieces really touch (a piece drawn as a box is taken as touching what it reaches; a section's end inside the
 * other counts, `endInside`)?
 */
function touches(js: JointSpace, i: number, j: number): boolean {
  const a = js.space.scene.instances[i];
  const b = js.space.scene.instances[j];
  if (!a || !b || boxGap(a.aabb, b.aabb) > T.joinGap) return false;
  return (
    !js.measured(i) ||
    !js.measured(j) ||
    js.distance(i, j, T.joinGap, T.joinGap) <= T.joinGap ||
    endInside(js, i, j)
  );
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

/**
 * Is a surface component lifted off what is under it? A piece rests when it stands on the ground or really touches a
 * piece under it outside the group (that piece's middle below its bottom, the two overlapping in plan: a joist under a
 * slat, not a post beside a row). Otherwise its underside is probed on a grid over its plan (its own lowest surface at
 * each point): a point rests when what is under it outside the group (a piece, or the level's base) is within
 * `floatGap`, stands lifted when that is within `liftReach`, and says nothing over air, over the group's own pieces or
 * inside another piece. A piece is lifted when no point rests and one is lifted; the component is lifted when more of
 * its pieces are lifted than rest: a row in contact along its run is seated, one touching a post at its end, a cap over
 * it or a block at one point is not.
 */
function liftedOff(
  input: CheckInput,
  js: JointSpace,
  pieces: readonly number[],
  inGroup: ReadonlySet<number>,
): { lifted: number; seated: number; gap: number; under: number } | null {
  const { scene, space, plan } = input;
  const s = supportOf(input);
  let lifted = 0;
  let seated = 0;
  let gap = Infinity;
  let under = -1;
  for (const i of pieces) {
    const inst = scene.instances[i];
    if (!inst) continue;
    const b = inst.aabb;
    // on the ground, or touching a piece under it (its middle below this one's bottom, the two overlapping in plan: a
    // joist under a slat, not a post beside a row)
    const onSomething = space.overlapping(grownBox(b, T.joinGap)).some((j) => {
      const o = scene.instances[j];
      if (j === i || !o || inGroup.has(j) || o.role === "marker") return false;
      const across = Math.min(b.max.x, o.aabb.max.x) - Math.max(b.min.x, o.aabb.min.x);
      const along = Math.min(b.max.z, o.aabb.max.z) - Math.max(b.min.z, o.aabb.min.z);
      return (
        (o.aabb.min.y + o.aabb.max.y) / 2 < b.min.y &&
        across > T.joinGap &&
        along > T.joinGap &&
        touches(js, i, j)
      );
    });
    if (s.roots[i] || onSomething) {
      seated++;
      continue;
    }
    const base = plan?.levelBase[inst.levelIndex] ?? -Infinity;
    const nx = Math.max(1, Math.min(16, Math.ceil((b.max.x - b.min.x) / 0.25)));
    const nz = Math.max(1, Math.min(16, Math.ceil((b.max.z - b.min.z) / 0.25)));
    let rests = false;
    let lift = Infinity;
    let over = -1;
    for (let u = 0; u < nx && !rests; u++)
      for (let v = 0; v < nz && !rests; v++) {
        const x = b.min.x + ((u + 0.5) * (b.max.x - b.min.x)) / nx;
        const z = b.min.z + ((v + 0.5) * (b.max.z - b.min.z)) / nz;
        const own = space.column(x, z, -Infinity, Infinity, (j) => j !== i);
        const low = own[own.length - 1]?.at;
        if (low === undefined) continue;
        const p = { x, y: low, z };
        if (js.inside(p, (j) => j === i || inGroup.has(j) || scene.instances[j]?.role === "marker") !== null)
          continue;
        const hit = space.column(
          x,
          z,
          -Infinity,
          low + T.floatGap,
          (j) => j === i || scene.instances[j]?.role === "marker",
        )[0];
        if (hit && inGroup.has(hit.index)) continue;
        const top = hit?.at ?? base;
        const d = low - top;
        if (d <= T.floatGap) rests = true;
        else if (d <= T.liftReach && d < lift) {
          lift = d;
          over = hit?.index ?? -1;
        }
      }
    if (rests) seated++;
    else if (Number.isFinite(lift)) {
      lifted++;
      if (lift < gap) {
        gap = lift;
        under = over;
      }
    }
  }
  return lifted > seated ? { lifted, seated, gap, under } : null;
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
  // a door or arch, or a gap the plan left between walls (PlanFacts.wallGaps)
  for (const p of [...(input.plan?.passages ?? []), ...(input.plan?.wallGaps ?? [])]) {
    if (p.levelIndex !== levelIndex || mid.y < p.a.y - T.walkerHeight || mid.y > p.a.y + T.passageHeight)
      continue;
    if (passageExcuses(p, mid)) return true;
  }
  return false;
}

/**
 * Does a door, a window or a flight of steps stand in the gap between two pieces, at any height of it (a vertical line
 * through the gap's middle, from the scene's bottom to the higher piece's top, meets it)? The gap is a way through then,
 * its whole height: steps at different levels in it excuse the courses above them too.
 */
function wayInGap(js: JointSpace, a: Box3, b: Box3, mid: Vec3): boolean {
  const scene = js.space.scene;
  const p = { x: mid.x, y: scene.bounds.min.y, z: mid.z };
  const q = { x: mid.x, y: Math.max(a.max.y, b.max.y), z: mid.z };
  return js.space.overlapping({ min: p, max: q }).some((k) => {
    const o = scene.instances[k];
    return (
      o !== undefined &&
      (o.role === "opening" ||
        o.role === "link" ||
        o.colourClass === "opening" ||
        o.colourClass === "stairs") &&
      js.segmentPiece(k, p, q) !== null
    );
  });
}

/**
 * Slits in declared surfaces. Two pieces of a group are neighbours when their real surfaces come within `seamMax`,
 * each lies along the other's face (a flat piece), and no third piece of the group lies between them: one touching
 * both whose middle lies within `seamBetween` (as a slope) of the line between theirs, as the piece between two others
 * on a curve does. Neighbours at least `seamWidth` apart leave a slit unless something closes it: any piece the line
 * between their middles meets or whose solid holds its middle (of any group; a piece drawn as a box counts), a door,
 * window or steps in the gap (`wayInGap`), a passage the plan made there, or an opening the build declares between
 * them that is a way through (`openingWidth` wide; a narrower one is no excuse, and its slit says it was declared). A
 * pair with a piece drawn as a box is not measured. One fault per pair; the pairs (a slit, or a declared way through),
 * for the shape-only reading not to say the same again.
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
        const gap = js.distance(a, b, T.seamMax);
        // a declared opening is a way through only as wide as one: narrower, it is read as any gap (and said so)
        const declaredOpen = opens.has(b) || (roleOf(input, b)?.opensTo ?? []).includes(a);
        if (declaredOpen && gap >= T.openingWidth) {
          pairs.add(key);
          continue;
        }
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
        if (plannedPassage(input, mid, A.levelIndex) || wayInGap(js, A.aabb, B.aabb, mid)) continue;
        pairs.add(key);
        findings.push({
          code: "open_seam",
          severity: "fault",
          detail: declaredOpen
            ? `declared surface "${g.id}": declared an opening, but ${tiles(gap)} wide is narrower than a way through (${tiles(T.openingWidth)})`
            : `declared surface "${g.id}": neighbouring pieces do not meet`,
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

const BREAKS = new WeakMap<SceneSpace, ReturnType<typeof declaredMemberBreaks>>();

/** How near two readings of a spaced run must agree (tiles): its steps' lengths, and how far off its line they lie. */
const SPACED_TOLERANCE = 0.05;

/** A run whose step lies within 30° of its sections' own axis is laid end to end (cos 30°). */
const SPACED_INLINE = Math.cos(Math.PI / 6);

/**
 * A member's pieces as an evenly spaced run, or null: at least three sections of one piece (one name, one measured
 * length and thickness), parallel, stepped across or aside from their own axis (not end to end), their middles on
 * one line, each from the next by a whole number of one step (the shortest), at least two steps of one. Each pair of
 * neighbours in the run, with how many steps apart they are.
 */
function spacedRun(js: JointSpace, pieces: readonly number[]): Array<[number, number, number]> | null {
  const scene = js.space.scene;
  const secs = pieces.map((i) => ({ i, m: sectionOf(js, i) }));
  if (secs.length < 3) return null;
  const first = secs[0];
  const name = scene.instances[first?.i ?? -1]?.name;
  const mid = (m: NonNullable<(typeof secs)[number]["m"]>): Vec3 => ({
    x: (m.ends[0].x + m.ends[1].x) / 2,
    y: (m.ends[0].y + m.ends[1].y) / 2,
    z: (m.ends[0].z + m.ends[1].z) / 2,
  });
  const run: Array<{ i: number; c: Vec3 }> = [];
  for (const { i, m } of secs) {
    // (one piece repeated: its name, and its measured length and thickness)
    const m0 = first?.m;
    if (
      !m ||
      !m0 ||
      m.length < T.memberAspect * m.thick ||
      scene.instances[i]?.name !== name ||
      Math.abs(m.length - m0.length) > SPACED_TOLERANCE ||
      Math.abs(m.thick - m0.thick) > SPACED_TOLERANCE
    )
      return null;
    const u0 = m0.u;
    if (Math.abs(u0.x * m.u.x + u0.y * m.u.y + u0.z * m.u.z) < T.memberBend) return null;
    run.push({ i, c: mid(m) });
  }
  // (the line through the two middles farthest apart)
  let [a, b] = [run[0], run[1]];
  let far = -1;
  for (const p of run)
    for (const q of run) {
      const d = Math.hypot(p.c.x - q.c.x, p.c.y - q.c.y, p.c.z - q.c.z);
      if (d > far) [far, a, b] = [d, p, q];
    }
  if (!a || !b || far <= 0) return null;
  const o = a.c;
  const dir = { x: (b.c.x - o.x) / far, y: (b.c.y - o.y) / far, z: (b.c.z - o.z) / far };
  // (sections laid end to end along their own axis are meant to meet: their spaces are breaks, not a design)
  const u = first?.m?.u;
  if (!u || Math.abs(u.x * dir.x + u.y * dir.y + u.z * dir.z) >= SPACED_INLINE) return null;
  const at = (p: Vec3) => (p.x - o.x) * dir.x + (p.y - o.y) * dir.y + (p.z - o.z) * dir.z;
  for (const p of run) {
    const s = at(p.c);
    const off = Math.hypot(p.c.x - o.x - dir.x * s, p.c.y - o.y - dir.y * s, p.c.z - o.z - dir.z * s);
    if (off > SPACED_TOLERANCE) return null;
  }
  run.sort((p, q) => at(p.c) - at(q.c));
  const gaps = run.slice(1).map((p, k) => at(p.c) - at(run[k]?.c ?? p.c));
  const step = minOf(gaps);
  if (!(step > SPACED_TOLERANCE)) return null;
  const counts = gaps.map((d) => Math.round(d / step));
  if (gaps.some((d, k) => Math.abs(d - (counts[k] ?? 0) * step) > SPACED_TOLERANCE)) return null;
  if (counts.filter((n) => n === 1).length < 2) return null;
  return run.slice(1).map((p, k): [number, number, number] => [run[k]?.i ?? -1, p.i, counts[k] ?? 1]);
}

/**
 * Is section `o` laid on after section `m`'s end `e`, as the next section of one line (straight or bending round a
 * curve) would be: its axis turned from `m`'s by at most `LAID_ON` and its nearest end ahead of `e` along `m`'s way out
 * of that end (within `LAID_ON`)? A rung beside a rung, or one a rail's end stands past, is not. Not a section: no.
 */
function inLine(
  m: NonNullable<ReturnType<typeof sectionOf>>,
  o: ReturnType<typeof sectionOf>,
  e: Vec3,
): boolean {
  if (!o || o.length < T.memberAspect * o.thick) return false;
  if (Math.abs(m.u.x * o.u.x + m.u.y * o.u.y + m.u.z * o.u.z) < LAID_ON) return false;
  // (m's way out of this end: from its other end to it)
  const other =
    Math.hypot(m.ends[0].x - e.x, m.ends[0].y - e.y, m.ends[0].z - e.z) < 1e-9 ? m.ends[1] : m.ends[0];
  const out = { x: e.x - other.x, y: e.y - other.y, z: e.z - other.z };
  const lo = Math.hypot(out.x, out.y, out.z) || 1;
  const d = (p: Vec3) => Math.hypot(p.x - e.x, p.y - e.y, p.z - e.z);
  const n = d(o.ends[0]) <= d(o.ends[1]) ? o.ends[0] : o.ends[1];
  const c = { x: n.x - e.x, y: n.y - e.y, z: n.z - e.z };
  const l = Math.hypot(c.x, c.y, c.z);
  // (its near end at this end: in line)
  if (l < T.joinGap) return true;
  return (c.x * out.x + c.y * out.y + c.z * out.z) / (l * lo) >= LAID_ON;
}

/**
 * Two sections of one line turn from each other, and lie ahead of each other's end, within about 66° (cos 0.4): two
 * chords of a ring 30° apart with one missing between them are still one line; a rung across a rail is not.
 */
const LAID_ON = 0.4;

/**
 * Breaks in declared members. A section is a piece of the group at least `memberAspect` times as long as it is thick
 * (the others are nodes). Each end of a section must meet some piece, of any group (its end point inside it or within
 * `joinGap` of its surface). An end that meets nothing is broken when a piece of the group stands within reach of it
 * (the section's length, at least `memberReach`) that does not touch the section and is not reached from it through
 * `memberDetour` touching pieces of the group. And the group must be one connected whole: each further component is
 * broken off at its nearest piece. One fault per broken joint; the pairs, for the shape-only reading.
 *
 * A member of an assembly held by contact in any direction (PlanFacts.heldAnyWay, generator 9) is read on the line it
 * was laid along, as core reads it (arrange/joints.ts ownLineBreaks): an end that meets nothing stops short only of the
 * section laid next to its own, never of one its line comes past again; `lines` has the member of each such piece.
 */
export function declaredMemberBreaks(input: CheckInput): {
  findings: Finding[];
  pairs: Set<string>;
  lines: Map<number, DeclaredGroup>;
} {
  const memo = BREAKS.get(input.space);
  if (memo) return memo;
  const { scene, space } = input;
  const js = jointSpaceOf(space);
  const findings: Finding[] = [];
  const pairs = new Set<string>();
  const lines = new Map<number, DeclaredGroup>();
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
  /**
   * Is end `k` of section `s` met by any piece standing at it, of whatever group (a support, a node, a sleeve): the end
   * lies in it, or touches it where the section further in does not (a piece the section lies against all along, a
   * backing or the uprights it is fixed to, does not close its end)?
   */
  const endMeets = (s: number, m: NonNullable<ReturnType<typeof sectionOf>>, k: number): boolean => {
    const e = m.ends[k === 0 ? 0 : 1];
    const far = m.ends[k === 0 ? 1 : 0];
    const back = Math.min(m.length / 2, Math.max(T.memberReach, 2 * m.thick));
    const inward = {
      x: e.x + ((far.x - e.x) / m.length) * back,
      y: e.y + ((far.y - e.y) / m.length) * back,
      z: e.z + ((far.z - e.z) / m.length) * back,
    };
    return space
      .overlapping(grownBox({ min: e, max: e }, T.joinGap))
      .some(
        (j) =>
          j !== s &&
          scene.instances[j]?.role !== "marker" &&
          (!js.measured(j) ||
            js.inside(e, (x) => x !== j) === j ||
            (js.pointDistance(j, e, T.joinGap) <= T.joinGap &&
              js.pointDistance(j, inward, T.joinGap) > T.joinGap)),
      );
  };
  for (const g of declaredGroupsOf(input)) {
    if (g.role !== "member") continue;
    // a run of repeated sections set apart by one step on purpose (a dashed line, a row of rungs): its spaces are its
    // design, read once for the shape-only reading; a space of two steps or more is a section missing, said once. Each
    // section's ends must still meet what they are fixed to: an end that meets nothing, with a piece outside the run
    // standing within reach of it (the rail a rung stops short of), is broken there
    const ownLine = input.plan?.heldAnyWay.has(scene.instances[g.pieces[0] ?? -1]?.elementId ?? "") === true;
    const spaced = ownLine ? null : spacedRun(js, g.pieces);
    if (spaced) {
      for (const [i, j, steps] of spaced) {
        if (steps === 1) pairs.add(pairKey(i, j));
        else
          report(
            g,
            i,
            j,
            js.distance(i, j, T.detachReach),
            "a section is missing from its evenly spaced run",
          );
      }
      const inRun = new Set(g.pieces);
      for (const s of g.pieces) {
        const m = sectionOf(js, s);
        if (!m) continue;
        for (const [k, e] of m.ends.entries()) {
          if (endMeets(s, m, k)) continue;
          let best = -1;
          let bestGap = Infinity;
          for (const j of space.overlapping(grownBox({ min: e, max: e }, T.memberReach))) {
            // (a piece the section already meets, at its other end or along it, is not what this end stops short of)
            if (inRun.has(j) || scene.instances[j]?.role === "marker" || touches(js, s, j)) continue;
            const gap = js.pointDistance(j, e, T.memberReach);
            if (gap < bestGap) [bestGap, best] = [gap, j];
          }
          if (best >= 0)
            report(g, s, best, js.distance(s, best, T.memberReach), "a section's end meets nothing");
        }
      }
      continue;
    }
    const inGroup = new Set(g.pieces);
    if (ownLine) for (const i of g.pieces) lines.set(i, g);
    /** Where a piece is in the order its line was laid. */
    const order = new Map(g.pieces.map((i, k) => [i, k]));
    const nextLaid = (i: number, j: number): boolean => {
      const apart = Math.abs((order.get(i) ?? 0) - (order.get(j) ?? 0));
      return apart === 1 || apart === g.pieces.length - 1;
    };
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
      for (const [k, e] of m.ends.entries()) {
        // met by any piece standing at the end, of whatever group (a support, a node, a sleeve): the end lies in it, or
        // touches it where the section further in does not (a piece the section lies against all along, a backing or
        // the uprights it is fixed to, does not close its end)
        if (endMeets(s, m, k)) continue;
        const close = reached(s);
        let best = -1;
        let bestGap = Infinity;
        for (const j of space.overlapping(grownBox({ min: e, max: e }, reach))) {
          if (!inGroup.has(j) || close.has(j) || (ownLine && !nextLaid(s, j))) continue;
          // like with like (core arrange/joints.ts memberBreaks): only a section laid on in line with this one is what
          // its end should meet; a rung beside a rung, or a rail across a rung's end, is joined by contact (the
          // connected-whole reading below)
          if (!inLine(m, sectionOf(js, j), e)) continue;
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
    // over, a sleeve; not the ground): each further component broken off at its nearest piece to the components before
    // it, unless a break already reported joins it to them (one break, one finding)
    const comps = memberComponents(js, g.pieces);
    const linked = new Set(comps[0] ?? []);
    for (const c of comps.slice(1)) {
      const said = c.some((i) => [...linked].some((j) => pairs.has(pairKey(i, j))));
      if (!said) {
        let best: [number, number] = [-1, -1];
        let bestGap = Infinity;
        for (const i of c)
          for (const j of linked) {
            const d = js.distance(i, j, Math.min(bestGap, T.detachReach));
            if (d < bestGap || best[0] < 0) {
              bestGap = Math.min(bestGap, d);
              best = [i, j];
            }
          }
        if (best[0] >= 0) report(g, best[0], best[1], bestGap, "its pieces are not one connected whole");
      }
      for (const i of c) linked.add(i);
    }
  }
  const out = { findings, pairs, lines };
  BREAKS.set(input.space, out);
  return out;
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
  // (a member's piece already reported broken is said once, as broken: its component is not said detached again)
  const broken = new Set(
    [...declaredMemberBreaks(input).pairs].flatMap((k) => k.split(",").map((v) => Number(v))),
  );
  for (const c of components) {
    const inGroup = new Set(c.group.pieces);
    if (c.group.role === "member" && c.pieces.some((i) => broken.has(i))) continue;
    if (c.pieces.every((i) => joined[i])) {
      // held by its ends or sides, a surface still sits on what is under it along its run
      const lift = c.group.role === "surface" ? liftedOff(input, js, c.pieces, inGroup) : null;
      if (lift)
        push(
          c.group,
          c.pieces,
          lift.under,
          lift.gap,
          `is lifted off what is under it (${String(lift.lifted)} of its pieces stand ${tiles(lift.gap)} or more above it, ${String(lift.seated)} rest on anything)`,
        );
      continue;
    }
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
  /**
   * Every declared opening: its surface, its two pieces, their real surfaces' distance (null: more than
   * `openingWidth` × 4), and whether that is a way through (at least `openingWidth`; narrower, it was read as a gap).
   */
  openings: Array<{ group: string; pieces: [number, number]; width: number | null; wayThrough: boolean }>;
}

export function declarationReport(input: CheckInput): DeclarationReport {
  const { scene, space } = input;
  const js = jointSpaceOf(space);
  const s = supportOf(input);
  const roles: DeclarationReport["roles"] = {};
  const notes: DeclarationReport["notes"] = [];
  const openings: DeclarationReport["openings"] = [];
  const note = (g: DeclaredGroup, pieces: number[], text: string): void => {
    notes.push({ role: g.role, group: g.id, pieces, note: text });
  };
  for (const g of declaredGroupsOf(input)) {
    roles[g.role] = (roles[g.role] ?? 0) + g.pieces.length;
    if (g.role === "surface") {
      const seen = new Set<string>();
      for (const a of g.pieces)
        for (const b of roleOf(input, a)?.opensTo ?? []) {
          const key = pairKey(a, b);
          if (seen.has(key)) continue;
          seen.add(key);
          const w = js.distance(a, b, T.openingWidth * 4);
          openings.push({
            group: g.id,
            pieces: [Math.min(a, b), Math.max(a, b)],
            width: Number.isFinite(w) ? r2(w) : null,
            wayThrough: w >= T.openingWidth,
          });
        }
    }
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
  return { roles, notes, openings };
}
