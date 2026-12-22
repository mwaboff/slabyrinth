/**
 * Generator 8: the seam and connection checks over the parts a build declares (ResolvedArrangementPiece.group, carried
 * on the realized set: RealizedSet.groups), measured on the pieces' measured shapes (palette/pieceShapes.ts ends,
 * palette/pieceSilhouettes.ts envelopes), never on collider boxes; a pair the tables cannot measure is not judged. The
 * readings are the joint closer's own (arrange/joints.ts), so what the closer closes the checks pass, and what it could
 * not close they report:
 *
 *   verify_surface_open   (`surfaceSeams`) a declared surface, not open, with a slit between courses or a hole in a run
 *                         of `SEAMS.open` or more: one warning per part, its count and widest (a hole where the plan
 *                         keeps a way through, resolve/recipes/keepClear.ts, is an opening, as the closer reads it);
 *   verify_member_broken  (`partsConnected`) a declared member whose consecutive pieces' measured ends do not meet: one
 *                         warning per part, at its widest break, naming the two pieces and the gap (a maker's member
 *                         too: what the closer could not close is reported, never hidden);
 *   verify_part_detached  (`partsConnected`) a declared part whose pieces touch none of the rest of their element (the
 *                         nearest gap between envelopes more than `SEAMS.touch`), when some pair is near enough to read
 *                         and every such pair was measured.
 *   verify_surface_open   also between parts: a surface's course over another part of its thing with a slit between
 *                         them (arrange/joints.ts partSlits, the closer's reading): one warning per pair of parts.
 * A part is a thing's pieces of one group path; the thing is realize's whole (RealizedSet.wholes: an object's body over
 * all its instances and levels, any other instance itself).
 *
 * The readings over one thing (`partFindings`, `betweenPartFindings`) are pure and frame-free, each finding with the
 * part it is on and a point at it, so the same checks judge a design alone in its own frame (agent/assemblyCheck.ts).
 */
import type { CompileDiagnosticCode, Placement } from "../../contracts/compiler";
import {
  memberBreaks,
  ownLineBreaks,
  partSlits,
  partView,
  surfaceGaps,
  type KeptClear,
  type Pose,
} from "../../arrange/joints";
import { drawnBox } from "../../arrange/jointsShape";
import { MEMBER } from "../../arrange/member";
import type { PieceGroup } from "../../arrange/piece";
import { measuredPairGap } from "../../palette/pieceShape";
import type { GeneratorProfile } from "../../plan/generator";
import { LevelAnchors } from "../../resolve/anchors";
import { KeepClear } from "../../resolve/recipes/keepClear";
import { maxOf, minOf } from "../../util/lists";
import { SILHOUETTE_GAP } from "../../palette/silhouette";
import type { VerifiedSet, VerifyCtx } from "./context";
import type { SolidIndex } from "./grid";

/** The codes this file emits (VERIFY_CODES is the union of every check's list). */
export const JOINT_CODES = [
  "verify_surface_open",
  "verify_member_broken",
  "verify_part_detached",
] as const satisfies readonly CompileDiagnosticCode[];

export const SEAMS = {
  /** A seam this wide or more is open (tiles: the contract's 0.1). */
  open: 0.1,
  /** Two envelopes this near touch (palette/silhouette.ts: the 0.02 touch plus the reading's error). */
  touch: SILHOUETTE_GAP.touch,
  /** Pairs whose drawn boxes come within this are read for a part's contact (tiles). */
  near: 0.3,
} as const;

/** A box in a frame whose y is up (a collider's, for candidate pairs only: never a reading). */
export interface FrameBox {
  readonly min: { readonly x: number; readonly y: number; readonly z: number };
  readonly max: { readonly x: number; readonly y: number; readonly z: number };
}

/** A piece as the checks read it, in any frame whose y is up: where it stands, its collider's box, its level. */
export interface CheckedPiece {
  readonly pose: Pose;
  readonly box: FrameBox;
  /** The level it stands on ("" outside a build: a design alone). */
  readonly levelId: string;
}

/** One thing's pieces: all of them, and its declared parts by group path (apart and rests parts not among them). */
export interface CheckedThing<P extends CheckedPiece = CheckedPiece> {
  readonly name: string;
  readonly levelId: string;
  readonly all: P[];
  readonly parts: Map<string, { g: PieceGroup; items: P[] }>;
}

/** What a check found on one thing: its diagnostic's text, the part it is on and a point at it (the pieces' frame). */
export interface PieceFinding {
  readonly severity: "warning" | "info";
  readonly code: CompileDiagnosticCode;
  readonly count: number;
  readonly message: string;
  readonly hint: string;
  /** The group path of the part ("" for the thing as a whole). */
  readonly path: string;
  readonly at: readonly [x: number, y: number, z: number];
}

interface Item extends CheckedPiece {
  readonly p: Placement;
}

/**
 * What the plan keeps clear for walking, as the joint readings ask it (arrange/jointsShape.ts KeptClear): a world box
 * the shared keep-clear rule (resolve/recipes/keepClear.ts: a way beside a passage, stairs, links and ramps, a room's
 * lanes and door aprons) refuses on any of `levels`. An object's own ground is not refused as such: its ways are.
 */
function walkClear(
  ctx: VerifyCtx,
  plan: Pick<SolidIndex, "toPlan">,
): (levels: ReadonlySet<string>) => KeptClear {
  const rules = new Map<string, KeepClear | null>();
  const ruleOf = (id: string): KeepClear | null => {
    let r = rules.get(id);
    if (r === undefined) {
      const L = ctx.levelOf.get(id);
      const g = ctx.grids.get(id);
      r =
        L && g
          ? new KeepClear(
              L,
              g,
              new LevelAnchors(L, { defaultTheme: ctx.facts.roles.defaultTheme }).of("zone"),
              () => null,
            )
          : null;
      rules.set(id, r);
    }
    return r;
  };
  return (levels) => (b) => {
    const a = plan.toPlan(b.min[0], b.min[2]);
    const c = plan.toPlan(b.max[0], b.max[2]);
    const box = {
      x0: Math.min(a.px, c.px),
      x1: Math.max(a.px, c.px),
      y0: Math.min(a.py, c.py),
      y1: Math.max(a.py, c.py),
      z0: b.min[1],
      z1: b.max[1],
    };
    return [...levels].some((id) => {
      const why = ruleOf(id)?.refuse(box);
      return why === "way" || why === "lane";
    });
  };
}

/**
 * Each thing's pieces (a whole: realize's RealizeCtx.wholes, an object over all its levels; else an element in its
 * level), and its parts by path, in the build's order. Every placement realize recorded counts; a placement without an
 * element is no thing's.
 */
export function thingsOf(
  ctx: VerifyCtx,
  groups: ReadonlyMap<Placement, PieceGroup> | undefined,
  wholes?: VerifiedSet["wholes"],
): Map<string, CheckedThing<Item>> {
  const placed = ctx.set.placed;
  const elements = new Map<string, CheckedThing<Item>>();
  for (const lv of ctx.set.levels) {
    for (const p of lv.placements) {
      const info = placed?.get(p);
      if (!info || p.source.elementId === undefined) continue;
      const g = groups?.get(p);
      const whole = wholes?.get(p);
      const name = whole?.id ?? p.source.elementId;
      const id = whole !== undefined ? `\n${whole.id}` : `${lv.levelId}\n${name}`;
      let el = elements.get(id);
      if (!el) elements.set(id, (el = { name, levelId: lv.levelId, all: [], parts: new Map() }));
      const b = info.box;
      const item: Item = {
        p,
        levelId: lv.levelId,
        box: b,
        pose: {
          asset: p.asset,
          geom: info.geom,
          x: (b.min.x + b.max.x) / 2,
          y: b.min.y,
          z: (b.min.z + b.max.z) / 2,
          yaw: ctx.turnOf(p),
        },
      };
      el.all.push(item);
      if (!g || g.role === "apart" || g.role === "rests") continue;
      let part = el.parts.get(g.path);
      if (!part) el.parts.set(g.path, (part = { g, items: [] }));
      part.items.push(item);
    }
  }
  return elements;
}

export function checkJoints(
  ctx: VerifyCtx,
  groups: ReadonlyMap<Placement, PieceGroup> | undefined,
  wholes?: VerifiedSet["wholes"],
  plan?: Pick<SolidIndex, "toPlan">,
): void {
  const { profile, report } = ctx;
  if ((!profile.surfaceSeams && !profile.partsConnected) || !groups || groups.size === 0) return;
  // (a hole in a run where the plan keeps a way through is the thing's opening, as the closer reads it)
  const clearOn = plan ? walkClear(ctx, plan) : null;
  const elements = thingsOf(ctx, groups, wholes);
  const add = (el: CheckedThing, f: PieceFinding): void => {
    report.add({
      severity: f.severity,
      code: f.code,
      levelId: el.levelId,
      elementId: el.name,
      count: f.count,
      message: f.message,
      hint: f.hint,
    });
  };
  if (profile.surfaceSeams)
    for (const el of elements.values()) for (const f of betweenPartFindings(el)) add(el, f);
  for (const el of elements.values())
    for (const f of partFindings(el, {
      surfaceSeams: profile.surfaceSeams,
      partsConnected: profile.partsConnected,
      line:
        ctx.arrangementOf(el.levelId, el.name)?.assembly !== undefined ? assemblyLine(profile) : "contact",
      ...(clearOn ? { clearOn } : {}),
    }))
      add(el, f);
}

/**
 * The line a member's pieces are read on (arrange/joints.ts): `contact`, none, sections joined by contact are whole (a
 * maker's rungs and rails); `straight`, one straight line (an assembly's member at generator 8); `own`, the line its
 * pieces were laid along, bent, turned or rising (`memberOwnLine`).
 */
type MemberLine = "contact" | "straight" | "own";

/** Which of the readings run, and how a thing's members and holes are read. */
export interface PartReadings {
  readonly surfaceSeams: boolean;
  readonly partsConnected: boolean;
  /** The line its members are read on (an assembly's: assemblyLine). */
  readonly line: MemberLine;
  /** Where the plan keeps a way through, on the pieces' levels (absent: nowhere). */
  readonly clearOn?: (levels: ReadonlySet<string>) => KeptClear;
}

/** The middle of a piece's drawn box. */
function middleOf(p: Pose): [number, number, number] {
  const b = drawnBox(p);
  return [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
}

/** Half way between two points. */
const between = (a: readonly number[], b: readonly number[]): [number, number, number] => [
  ((a[0] ?? 0) + (b[0] ?? 0)) / 2,
  ((a[1] ?? 0) + (b[1] ?? 0)) / 2,
  ((a[2] ?? 0) + (b[2] ?? 0)) / 2,
];

/** Each declared part's own seams and connection, in the thing's part order (see the header). */
export function partFindings(el: CheckedThing, o: PartReadings): PieceFinding[] {
  const out: PieceFinding[] = [];
  const { name: element, all, parts } = el;
  for (const [path, { g, items }] of parts) {
    if (g.role === "surface" && o.surfaceSeams && !g.open) {
      // (the thing's other pieces may close a slit: trim another part lays over the joint)
      const mine = new Set(items);
      const poses = items.map((it) => it.pose);
      const open = surfaceGaps(
        poses,
        all.filter((it) => !mine.has(it)).map((it) => it.pose),
        o.clearOn?.(new Set(items.map((it) => it.levelId))),
      ).filter((s) => s.gap >= SEAMS.open);
      if (open.length > 0) {
        const widest = open.reduce((w, s) => (s.gap > w.gap ? s : w));
        const widestGap = maxOf(open.map((s) => s.gap));
        const a = poses[widest.i];
        const b = poses[widest.j];
        // a slit: on the lower piece's drawn top, between the two; a hole: where the run ends, toward the next piece
        const mid = a && b ? between(middleOf(a), middleOf(b)) : ([0, 0, 0] as [number, number, number]);
        const at: [number, number, number] =
          a && widest.kind === "slit"
            ? [mid[0], drawnBox(a).max[1], mid[2]]
            : a && widest.end
              ? [widest.end.x, middleOf(a)[1], widest.end.z]
              : mid;
        out.push({
          severity: "warning",
          code: "verify_surface_open",
          count: open.length,
          message: seamWords(open.length, element, path, widestGap),
          hint: "Close it: the kit's joint piece, an overlap, or a band of props over the joint, round corners and curves too.",
          path,
          at,
        });
      }
    }
    // (a member a maker laid is reported as any other: what the closer could not close is said, never hidden)
    if (g.role === "member" && o.partsConnected && !g.open) {
      const chain = memberChain(items, o.line);
      const poses = chain.map((it) => it.pose);
      const breaks = o.line === "own" ? ownLineBreaks(poses) : memberBreaks(poses, o.line === "straight");
      const worst = breaks.reduce<(typeof breaks)[number] | null>(
        (w, b) => (!w || b.gap > w.gap ? b : w),
        null,
      );
      // its foot on what holds it: some other piece of its element within reach of the first section's box (a line of
      // its own is held anywhere along it, by the ground too: a group nothing holds is the floating check's)
      const foot = chain[0];
      const others = all.filter((it) => !items.includes(it));
      const held =
        !foot ||
        o.line === "own" ||
        others.length === 0 ||
        others.some((it) => boxDistance(it.box, foot.box) <= MEMBER.footReach);
      if (worst || !held) {
        const what = !worst
          ? `stands off what holds it at its foot`
          : worst.fault === "apart"
            ? memberBreakWhat(worst.i, worst.j, worst.gap)
            : worst.fault === "off axis"
              ? `is not one straight line: piece ${String(worst.j + 1)} leaves the line of piece ${String(worst.i + 1)} by ${worst.gap.toFixed(2)}`
              : `steps from thinner to thicker between pieces ${String(worst.i + 1)} and ${String(worst.j + 1)}, by ${worst.gap.toFixed(2)}`;
        const pi = worst ? chain[worst.i] : undefined;
        const pj = worst ? chain[worst.j] : undefined;
        const at: [number, number, number] =
          pi && pj
            ? between(middleOf(pi.pose), middleOf(pj.pose))
            : foot
              ? [foot.pose.x, foot.pose.y, foot.pose.z]
              : [0, 0, 0];
        out.push({
          severity: "warning",
          code: "verify_member_broken",
          count: breaks.length + (held ? 0 : 1),
          message: memberWords(path, element, what),
          hint: "Set each piece on the line and the real end of the one before, overlapping; fewer, longer pieces where they will not line up.",
          path,
          at,
        });
      }
    }
    if (g.role === "part" && o.partsConnected) {
      const gap = partGap(items, all);
      if (gap === null || gap <= SEAMS.touch) continue;
      const boxes = items.map((it) => drawnBox(it.pose));
      out.push({
        severity: "warning",
        code: "verify_part_detached",
        count: items.length,
        message: detachedWords(items.length, element, path, gap),
        hint: "Move them into what they belong to, sink the joint, or mark the part apart.",
        path,
        at: [
          (minOf(boxes.map((b) => b.min[0])) + maxOf(boxes.map((b) => b.max[0]))) / 2,
          minOf(boxes.map((b) => b.min[1])),
          (minOf(boxes.map((b) => b.min[2])) + maxOf(boxes.map((b) => b.max[2]))) / 2,
        ],
      });
    }
  }
  return out;
}

/**
 * The joints between a thing's parts the closer reads (arrange/joints.ts partSlits: a surface's course over another
 * part's with a slit between them, open surfaces included), on the same poses: one `verify_surface_open` per pair of
 * parts with a joint `SEAMS.open` or wider, its count and widest.
 */
export function betweenPartFindings(el: CheckedThing): PieceFinding[] {
  const { name: element, parts, all } = el;
  const joinable = [...parts].filter(
    ([, { g }]) => g.role === "surface" || g.role === "part" || g.role === "member",
  );
  if (joinable.length < 2 || !joinable.some(([, { g }]) => g.role === "surface")) return [];
  const read = new Set(joinable.flatMap(([, { items }]) => items));
  const slits = partSlits(
    joinable.map(([, { g, items }]) =>
      partView(
        items.map((it) => it.pose),
        g,
      ),
    ),
    all.filter((it) => !read.has(it)).map((it) => it.pose),
  ).filter((s) => s.gap >= SEAMS.open);
  const byPair = new Map<
    string,
    { lower: string; upper: string; gaps: number[]; widest: (typeof slits)[number] }
  >();
  for (const s of slits) {
    const lower = joinable[s.lower[0]]?.[0] ?? "";
    const upper = joinable[s.upper[0]]?.[0] ?? "";
    const key = `${lower}\n${upper}`;
    const e = byPair.get(key) ?? { lower, upper, gaps: [], widest: s };
    e.gaps.push(s.gap);
    if (s.gap > e.widest.gap) e.widest = s;
    byPair.set(key, e);
  }
  return [...byPair.values()].map(({ lower, upper, gaps, widest: w }) => ({
    severity: "warning",
    code: "verify_surface_open",
    count: gaps.length,
    message: `${String(gaps.length)} open seam(s) on ${element} between ${upper} and ${lower} under it, the widest ${maxOf(gaps).toFixed(2)} tiles`,
    hint: "Close it: the kit's joint piece, an overlap, or a band of props over the joint, round corners and curves too.",
    path: upper,
    at: [(w.region.x0 + w.region.x1) / 2, (w.top + w.foot) / 2, (w.region.z0 + w.region.z1) / 2],
  }));
}

/** The gap between two boxes (0 when they touch or overlap). */
function boxDistance(a: FrameBox, b: FrameBox): number {
  return Math.hypot(
    Math.max(a.min.x - b.max.x, b.min.x - a.max.x, 0),
    Math.max(a.min.y - b.max.y, b.min.y - a.max.y, 0),
    Math.max(a.min.z - b.max.z, b.min.z - a.max.z, 0),
  );
}

/**
 * The joint checks' sentences, in one place: the build's checks here and the checks of a design on meshes
 * (agent/assemblyCheck.ts) word a finding alike from what was measured.
 */
export const seamWords = (n: number, element: string, path: string, widest: number): string =>
  `${String(n)} open seam(s) on ${element} (${path}), the widest ${widest.toFixed(2)} tiles`;
/** A member's break between its pieces `i` and `j` (0-based, along the member), `gap` apart. */
export const memberBreakWhat = (i: number, j: number, gap: number): string =>
  `breaks between pieces ${String(i + 1)} and ${String(j + 1)}, ${gap.toFixed(2)} apart`;
export const memberWords = (path: string, element: string, what: string): string =>
  `${path} of ${element} ${what}`;
export const detachedWords = (n: number, element: string, path: string, gap: number): string =>
  `${String(n)} pieces of ${element} (${path}) touch nothing else, ${gap.toFixed(2)} from the rest`;

/** The line an assembly's members are read on: the line they were laid along (`memberOwnLine`), else one straight one. */
export const assemblyLine = (profile: Pick<GeneratorProfile, "memberOwnLine">): MemberLine =>
  profile.memberOwnLine ? "own" : "straight";

/** A member's pieces in the order they are read and numbered: as laid on a line of their own, else `chainOrder`. */
export const memberChain = <P extends CheckedPiece>(items: readonly P[], line: MemberLine): P[] =>
  line === "own" ? [...items] : chainOrder(items);

/** A member's pieces in chain order: along the axis its pieces spread most on, then up. */
function chainOrder<P extends CheckedPiece>(items: readonly P[]): P[] {
  const xs = items.map((it) => it.pose.x);
  const zs = items.map((it) => it.pose.z);
  const span = (v: number[]): number => maxOf(v) - minOf(v);
  const byX = span(xs) >= span(zs);
  return [...items].sort((a, b) => (byX ? a.pose.x - b.pose.x : a.pose.z - b.pose.z) || a.pose.y - b.pose.y);
}

/**
 * The nearest gap between a part's pieces and the rest of its element, read on the pieces' envelopes; null when it
 * cannot be told (no other piece of the element, or a near pair not measured).
 */
function partGap(items: readonly CheckedPiece[], all: readonly CheckedPiece[]): number | null {
  const own = new Set(items);
  const rest = all.filter((it) => !own.has(it));
  if (rest.length === 0) return null;
  // the pairs near enough to read, nearest boxes first (a touch is found early)
  const pairs: Array<{ a: CheckedPiece; b: CheckedPiece; d: number }> = [];
  for (const a of items)
    for (const b of rest) {
      const d = boxDistance(a.box, b.box);
      if (d <= SEAMS.near) pairs.push({ a, b, d });
    }
  pairs.sort((p, q) => p.d - q.d);
  let best = Infinity;
  const placed = (it: CheckedPiece) => ({
    asset: it.pose.asset,
    geom: it.pose.geom,
    pose: { turn: it.pose.yaw, at: { x: it.pose.x, y: it.pose.y, z: it.pose.z } },
  });
  // first only "touching or not" (a reading out to just past the touch tells it, and tells "not measured" the same,
  // for a fraction of the cost); a part held on is decided here, in the same pair as the full reading would
  for (const { a, b } of pairs) {
    const g = measuredPairGap(placed(a), placed(b), 2 * SEAMS.touch, SEAMS.touch);
    if (!g.measured) return null;
    if (g.gap <= SEAMS.touch) return g.gap;
  }
  // then, for a part touching nothing, how far it is (and whether any piece is near enough to say)
  for (const { a, b } of pairs) {
    const g = measuredPairGap(placed(a), placed(b), SEAMS.near);
    if (!g.measured) return null;
    best = Math.min(best, g.gap);
    // (one touch holds the part on: no need to read the rest)
    if (best <= SEAMS.touch) return best;
  }
  // (no piece near enough to read: not judged here; the 3D connection check measures every pair on the meshes)
  return best === Infinity ? null : best;
}
