/**
 * Gaps in a shell: along every closed side the build planned (a building storey's walls, an object's rail, bulwark or
 * hull round its decks; plan.ts `boundaries`, which leave out every planned opening, gangway and stair), short
 * horizontal rays cross the side at a few heights every `runStep`. A stretch where no structural piece stops the rays,
 * wider than `gapMin`, is a gap a person could see (or fall) through: one finding per stretch.
 *
 * The same wall line goes on above a top storey's wall top wherever a roof stands over it (a gable end, a shed's side):
 * there the rays look in from the open past the roof's overhang, at the heights the roof measured over each point leaves
 * room for, so an open roof end is a gap like any other, whatever the roof's kind or the building's shape.
 */
import { maxOf, minOf } from "@slabyrinth/core";
import { objectOf } from "@slabyrinth/core/objects";
import type { Box3, Vec3 } from "../types/index";
import { findingPiece, groundPiece, structural } from "./pieces";
import type { PlanBoundary } from "./plan";
import { CHECK_THRESHOLDS as T } from "./thresholds";
import type { CheckInput, Finding, SceneCheck } from "./types";
import { r2, tiles } from "./util";

interface Stretch {
  from: number;
  to: number;
  heights: Set<number>;
}

/**
 * The heights a roof run is probed at, at one point `at` of its line: where the roof measured over the point just inside
 * stands more than a seam above the height (the room under a roof, not the slope's own seam and not above the roof), and
 * the eye outside is in the open there (nothing over it: not under another roof, in another building or a lean-to).
 */
function roofHeights(
  input: CheckInput,
  run: PlanBoundary,
  at: { x: number; z: number },
  eye: { x: number; z: number },
  sky: number,
  skip: (j: number) => boolean,
): number[] {
  const { space } = input;
  const n = run.outward;
  const lo = minOf(run.heights);
  const inside = { x: at.x - n.x * T.rayInside, z: at.z - n.z * T.rayInside };
  const over = space.column(inside.x, inside.z, lo, sky, skip).map((hit) => hit.at);
  if (over.length === 0) return [];
  const overEye = space.column(eye.x, eye.z, lo, sky, skip).map((hit) => hit.at);
  return run.heights.filter((h) => {
    const above = over.filter((y) => y > h);
    if (above.length === 0 || minOf(above) - h <= T.roofSeam) return false;
    return !overEye.some((y) => y > h);
  });
}

/** The clear stretches of one boundary: sample positions (distance along it) open at one height or more. */
function clearStretches(
  input: CheckInput,
  run: PlanBoundary,
): { stretches: Stretch[]; length: number; u: Vec3 } {
  const { scene, space, plan } = input;
  const dx = run.b.x - run.a.x;
  const dz = run.b.z - run.a.z;
  const length = Math.hypot(dx, dz);
  const u = { x: dx / (length || 1), y: 0, z: dz / (length || 1) };
  const n = run.outward;
  const reach = T.rayInside + (run.kind === "rail" ? T.railOutside : T.rayOutside);
  // a wall is closed by any structure; an object's side by its own body or by structure built on its deck's own
  // level (a hold's bulkhead), never by a level it lies beside (the quay's posts and floors)
  const skip = (j: number): boolean => {
    const o = scene.instances[j];
    if (!o || !structural(o, plan)) return true;
    if (run.kind !== "rail" || objectOf(o.elementId ?? undefined) === run.owner) return false;
    return o.levelIndex !== run.levelIndex || groundPiece(o);
  };
  const stretches: Stretch[] = [];
  let cur: Stretch | null = null;
  const count = Math.max(1, Math.floor(length / T.runStep));
  const sky = scene.bounds.max.y + 1;
  for (let k = 0; k < count; k++) {
    const t = (k + 0.5) * (length / count);
    const open = new Set<number>();
    const at = { x: run.a.x + u.x * t, z: run.a.z + u.z * t };
    if (run.kind === "roof") {
      // from an eye in the open past the overhang, in through the wall line to just inside it
      const eye = { x: at.x + n.x * T.roofEyeOut, z: at.z + n.z * T.roofEyeOut };
      const back = { x: -n.x, y: 0, z: -n.z };
      for (const h of roofHeights(input, run, at, eye, sky, skip))
        if (space.ray({ x: eye.x, y: h, z: eye.z }, back, T.roofEyeOut + T.rayInside, skip) === null)
          open.add(h);
    } else
      for (const h of run.heights) {
        const o = { x: at.x - n.x * T.rayInside, y: h, z: at.z - n.z * T.rayInside };
        if (space.ray(o, n, reach, skip) === null) open.add(h);
      }
    if (open.size > 0) {
      const lo = t - length / count / 2;
      const hi = t + length / count / 2;
      if (cur) {
        cur.to = hi;
        for (const h of open) cur.heights.add(h);
      } else cur = { from: lo, to: hi, heights: open };
    } else if (cur) {
      stretches.push(cur);
      cur = null;
    }
  }
  if (cur) stretches.push(cur);
  return { stretches, length, u };
}

export const shellGapCheck: SceneCheck = {
  code: "shell_gap",
  needsPlan: true,
  run(input) {
    const { scene, space, plan } = input;
    if (!plan) return [];
    const out: Finding[] = [];
    for (const run of plan.boundaries) {
      const { stretches, u } = clearStretches(input, run);
      for (const s of stretches) {
        const width = s.to - s.from;
        if (width < T.gapMin) continue;
        const hs = [...s.heights].sort((a, b) => a - b);
        const lo = minOf(hs);
        const hi = maxOf(hs);
        const p0 = { x: run.a.x + u.x * s.from, z: run.a.z + u.z * s.from };
        const p1 = { x: run.a.x + u.x * s.to, z: run.a.z + u.z * s.to };
        const box: Box3 = {
          min: {
            x: Math.min(p0.x, p1.x) - Math.abs(run.outward.x) * T.gapBoxDepth,
            y: lo - T.gapBoxRise,
            z: Math.min(p0.z, p1.z) - Math.abs(run.outward.z) * T.gapBoxDepth,
          },
          max: {
            x: Math.max(p0.x, p1.x) + Math.abs(run.outward.x) * T.gapBoxDepth,
            y: hi + T.gapBoxRise,
            z: Math.max(p0.z, p1.z) + Math.abs(run.outward.z) * T.gapBoxDepth,
          },
        };
        // the pieces either side of the gap: those of the enclosure's side near it
        const r = T.gapSideReach;
        const side = space
          .overlapping({
            min: { x: box.min.x - r, y: box.min.y, z: box.min.z - r },
            max: { x: box.max.x + r, y: box.max.y, z: box.max.z + r },
          })
          .filter((j) => {
            const o = scene.instances[j];
            return o !== undefined && structural(o, plan) && o.role !== "floor" && o.role !== "fill";
          })
          .slice(0, 6);
        // the plan cells beside the stretch
        const cells = run.cells.filter((_, i) => {
          const c0 = i;
          const c1 = i + 1;
          return c1 > s.from && c0 < s.to;
        });
        const what =
          run.kind === "wall" ? "wall" : run.kind === "roof" ? "wall under its roof" : "rail or hull";
        out.push({
          code: "shell_gap",
          severity: width >= T.gapFault ? "fault" : "warn",
          where: {
            levelId: scene.levels[run.levelIndex]?.id ?? "",
            levelIndex: run.levelIndex,
            box,
            cells,
            elementId: run.owner,
          },
          pieces: side.flatMap((j) => {
            const o = scene.instances[j];
            return o ? [findingPiece(o, j)] : [];
          }),
          measure: { width: r2(width), from: r2(lo), to: r2(hi) },
          message: `a ${tiles(width)} gap in ${run.owner}'s ${what} where no opening is planned (open at ${hs.map((h) => r2(h)).join(", ")} high)`,
        });
      }
    }
    return out;
  },
};
