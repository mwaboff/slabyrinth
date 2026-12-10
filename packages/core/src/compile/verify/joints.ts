/**
 * Generator 8: the seam and connection checks over the parts a build declares (ResolvedArrangementPiece.group, carried
 * on the realized set: RealizedSet.groups), measured on the pieces' measured shapes (palette/pieceShapes.ts ends,
 * palette/pieceSilhouettes.ts envelopes), never on collider boxes; a pair the tables cannot measure is not judged. The
 * readings are the joint closer's own (arrange/joints.ts), so what the closer closes the checks pass, and what it could
 * not close they report:
 *
 *   verify_surface_open   (`surfaceSeams`) a declared surface, not open, with a slit between courses or a hole in a run
 *                         of `SEAMS.open` or more: one warning per part, its count and widest;
 *   verify_member_broken  (`partsConnected`) a declared member whose consecutive pieces' measured ends do not meet: one
 *                         warning per part, at its widest break, naming the two pieces and the gap;
 *   verify_part_detached  (`partsConnected`) a declared part whose pieces touch none of the rest of their element (the
 *                         nearest gap between envelopes more than `SEAMS.touch`), when some pair is near enough to read
 *                         and every such pair was measured.
 * A part is the element's pieces of one group path (an instance split into `<id>#<n>` is one element), in its level.
 */
import type { CompileDiagnosticCode, Placement } from "../../contracts/compiler";
import { memberBreaks, surfaceGaps, type Pose } from "../../arrange/joints";
import { MEMBER } from "../../arrange/member";
import type { PieceGroup } from "../../arrange/piece";
import { measuredPairGap } from "../../palette/pieceShape";
import { maxOf, minOf } from "../../util/lists";
import { SILHOUETTE_GAP } from "../../palette/silhouette";
import type { VerifyCtx } from "./context";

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

interface Item {
  readonly p: Placement;
  readonly pose: Pose;
  readonly box: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
}

const elementOf = (id: string): string => {
  const hash = id.lastIndexOf("#");
  return hash > 0 && /^\d+$/.test(id.slice(hash + 1)) ? id.slice(0, hash) : id;
};

export function checkJoints(ctx: VerifyCtx, groups: ReadonlyMap<Placement, PieceGroup> | undefined): void {
  const { profile, set, report } = ctx;
  if ((!profile.surfaceSeams && !profile.partsConnected) || !groups || groups.size === 0) return;
  const placed = set.placed;
  for (const lv of set.levels) {
    // each element's pieces, and its parts by path, in the level's order
    const elements = new Map<string, { all: Item[]; parts: Map<string, { g: PieceGroup; items: Item[] }> }>();
    for (const p of lv.placements) {
      const info = placed?.get(p);
      if (!info || p.source.elementId === undefined) continue;
      const g = groups.get(p);
      const id = elementOf(p.source.elementId);
      let el = elements.get(id);
      if (!el) elements.set(id, (el = { all: [], parts: new Map() }));
      const b = info.box;
      const item: Item = {
        p,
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
    for (const [element, el] of elements)
      for (const [path, { g, items }] of el.parts) {
        const where = { levelId: lv.levelId, elementId: element };
        if (g.role === "surface" && profile.surfaceSeams && !g.open) {
          const open = surfaceGaps(items.map((it) => it.pose)).filter((s) => s.gap >= SEAMS.open);
          if (open.length === 0) continue;
          const widest = maxOf(open.map((s) => s.gap));
          report.add({
            severity: "warning",
            code: "verify_surface_open",
            ...where,
            count: open.length,
            message: `${String(open.length)} open seam(s) on ${element} (${path}), the widest ${widest.toFixed(2)} tiles`,
            hint: "Close it: the kit's joint piece, an overlap, or a band of props over the joint, round corners and curves too.",
          });
        }
        if (g.role === "member" && profile.partsConnected && !g.open) {
          const chain = chainOrder(items);
          const breaks = memberBreaks(chain.map((it) => it.pose));
          const worst = breaks.reduce<(typeof breaks)[number] | null>(
            (w, b) => (!w || b.gap > w.gap ? b : w),
            null,
          );
          // its foot on what holds it: some other piece of its element within reach of the first section's box
          const foot = chain[0];
          const others = el.all.filter((it) => !items.includes(it));
          const held =
            !foot ||
            others.length === 0 ||
            others.some((it) => boxDistance(it.box, foot.box) <= MEMBER.footReach);
          if (!worst && held) continue;
          const what = !worst
            ? `stands off what holds it at its foot`
            : worst.fault === "apart"
              ? `breaks between pieces ${String(worst.i + 1)} and ${String(worst.j + 1)}, ${worst.gap.toFixed(2)} apart`
              : worst.fault === "off axis"
                ? `is not one straight line: piece ${String(worst.j + 1)} leaves the line of piece ${String(worst.i + 1)} by ${worst.gap.toFixed(2)}`
                : `steps from thinner to thicker between pieces ${String(worst.i + 1)} and ${String(worst.j + 1)}, by ${worst.gap.toFixed(2)}`;
          report.add({
            severity: "warning",
            code: "verify_member_broken",
            ...where,
            count: breaks.length + (held ? 0 : 1),
            message: `${path} of ${element} ${what}`,
            hint: "Set each piece on the line and the real end of the one before, overlapping; fewer, longer pieces where they will not line up.",
          });
        }
        if (g.role === "part" && profile.partsConnected) {
          const gap = partGap(items, el.all);
          if (gap === null || gap <= SEAMS.touch) continue;
          report.add({
            severity: "warning",
            code: "verify_part_detached",
            ...where,
            count: items.length,
            message: `${String(items.length)} pieces of ${element} (${path}) touch nothing else, ${gap.toFixed(2)} from the rest`,
            hint: "Move them into what they belong to, sink the joint, or mark the part apart.",
          });
        }
      }
  }
}

/** The gap between two boxes (0 when they touch or overlap). */
function boxDistance(a: Item["box"], b: Item["box"]): number {
  return Math.hypot(
    Math.max(a.min.x - b.max.x, b.min.x - a.max.x, 0),
    Math.max(a.min.y - b.max.y, b.min.y - a.max.y, 0),
    Math.max(a.min.z - b.max.z, b.min.z - a.max.z, 0),
  );
}

/** A member's pieces in chain order: along the axis its pieces spread most on, then up. */
function chainOrder(items: readonly Item[]): Item[] {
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
function partGap(items: readonly Item[], all: readonly Item[]): number | null {
  const own = new Set(items.map((it) => it.p));
  const rest = all.filter((it) => !own.has(it.p));
  if (rest.length === 0) return null;
  // the pairs near enough to read, nearest boxes first (a touch is found early)
  const pairs: Array<{ a: Item; b: Item; d: number }> = [];
  for (const a of items)
    for (const b of rest) {
      const dx = Math.max(a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x, 0);
      const dy = Math.max(a.box.min.y - b.box.max.y, b.box.min.y - a.box.max.y, 0);
      const dz = Math.max(a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z, 0);
      const d = Math.hypot(dx, dy, dz);
      if (d <= SEAMS.near) pairs.push({ a, b, d });
    }
  pairs.sort((p, q) => p.d - q.d);
  let best = Infinity;
  const placed = (it: Item) => ({
    asset: it.p.asset,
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
