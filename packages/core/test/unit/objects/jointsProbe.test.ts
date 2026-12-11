/**
 * The hidden-depth regression probe (review of PR 39 at 009f510): every stored plan's composed objects closed by the
 * current hidden-zone rule against the earlier guessed one (a slab a tile deep under each declared floor, half a tile
 * past its outline, the 56891ed rule). A joint the earlier rule closed may stay open now only where a measured fact
 * refuses its piece; the probe holds the result: no stretch of a joint between parts that the earlier rule closed is
 * open now, and no run with a piece laid on it is left with an open remainder beside that piece.
 */
import { describe, expect, it } from "vitest";
import {
  JOINT,
  noJointReport,
  partSlits,
  partView,
  surfaceGaps,
  type HiddenAt,
  type PartSlit,
} from "../../../src/arrange";
import { poseOf } from "../../../src/arrange/jointsShape";
import { inPolygon } from "../../../src/arrange/scatter";
import { closeParts, composed, composedParamsOf, createKit, type Part } from "../../../src/objects";
import { buildObject } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { GENERATOR_TEST_PLANS, STORED_PLANS, loadPlan } from "../../fixtures";

const cat = loadPalettes();
const roles = createPlanRoles(cat, 8);
const plank = { material: "wood_plank" as const };
/** The earlier rule: a slab a tile deep under each declared floor, reaching half a tile past its outline. */
const REACH: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0.5, 0],
  [-0.5, 0],
  [0, 0.5],
  [0, -0.5],
];
const guessed =
  (floors: ReadonlyArray<{ y: number; polygon: ReadonlyArray<readonly [number, number]> }>): HiddenAt =>
  (x, z, y0, y1) =>
    floors.some(
      (s) =>
        y1 <= s.y + JOINT.touch + JOINT.reading &&
        y0 >= s.y - JOINT.slit &&
        REACH.some(([dx, dz]) => inPolygon(s.polygon, x + dx, z + dz)),
    );

/** The joints between parts left open, each as the two parts and its region. */
function openBetween(parts: readonly Part[]): Array<{ pair: string; s: PartSlit }> {
  const joinable = parts.filter((p) =>
    ["surface", "part", "member"].includes(p.pieces[0]?.group?.role ?? ""),
  );
  const rest = parts.filter((p) => !joinable.includes(p)).flatMap((p) => p.pieces.map(poseOf));
  return partSlits(
    joinable.map((p) => partView(p.pieces.map(poseOf), p.pieces[0]?.group)),
    rest,
  ).map((s) => ({ pair: `${joinable[s.lower[0]]?.name ?? ""}>${joinable[s.upper[0]]?.name ?? ""}`, s }));
}

/** The holes and slits left open within each surface part: the part, the two pieces (by index) and where. */
function openWithin(
  parts: readonly Part[],
): Array<{ part: string; i: number; j: number; x: number; z: number }> {
  return parts.flatMap((p) => {
    const g = p.pieces[0]?.group;
    if (g?.role !== "surface" || g.open) return [];
    const others = parts.filter((q) => q !== p).flatMap((q) => q.pieces.map(poseOf));
    return surfaceGaps(p.pieces.map(poseOf), others).map((s) => {
      const a = p.pieces[s.i];
      return { part: p.name, i: s.i, j: s.j, x: s.end?.x ?? a?.x ?? 0, z: s.end?.z ?? a?.z ?? 0 };
    });
  });
}

const overlaps = (a: PartSlit["region"], b: PartSlit["region"]): boolean =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > JOINT.touch &&
  Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > JOINT.touch;

describe("the hidden-depth regression probe", () => {
  it("leaves open no joint the earlier rule closed, and no run's remainder beside a piece laid on it", () => {
    const reopened: string[] = [];
    const remainders: string[] = [];
    for (const name of [...STORED_PLANS, ...GENERATOR_TEST_PLANS]) {
      const plan = loadPlan(name, { generator: 8 });
      for (const lv of plan.levels)
        for (const o of lv.objects ?? []) {
          const kit = createKit(roles, lv.theme ?? plan.theme);
          const params = {
            ...composedParamsOf(o, `${String(plan.seed)}:${o.id}`),
            paving: { surface: plank, space: plank },
          };
          const built = buildObject(composed, params, kit);
          const draft = composed.build(params, kit, built.lod);
          const kept = draft.parts.filter((p) => !built.cut.includes(p.name));
          const floors = [
            ...draft.surfaces.map((s) => ({ y: s.y, polygon: s.polygon })),
            ...draft.spaces.map((s) => ({ y: s.floorY, polygon: s.polygon })),
          ];
          const beforeParts = closeParts(kept, kit, noJointReport(), draft, params.paving, guessed(floors));
          const before = openBetween(beforeParts);
          const was = openWithin(beforeParts);
          const ownCount = (k: number) => kept[k]?.pieces.length ?? 0;
          // (both answers to whether two same tiles overlapped in one plane flicker: util/tileGrid.ts TILE_GRID_ASSUMED)
          for (const flickers of [true, false]) {
            const tag = `${name} ${o.id} (overlap flickers: ${String(flickers)})`;
            const nowParts = closeParts(
              kept,
              kit,
              noJointReport(),
              draft,
              params.paving,
              undefined,
              flickers,
            );
            const now = openBetween(nowParts);
            // (within a part: a hole or slit now with none of the earlier ones near it; and a hole between two pieces
            // the closer laid, a remainder mid-run)
            for (const w of openWithin(nowParts)) {
              if (!was.some((b) => b.part === w.part && Math.hypot(b.x - w.x, b.z - w.z) < 0.5))
                reopened.push(`${tag} within ${w.part} at ${w.x.toFixed(2)},${w.z.toFixed(2)}`);
              const k = nowParts.findIndex((p) => p.name === w.part);
              if (w.i >= ownCount(k) && w.j >= ownCount(k))
                remainders.push(`${tag} mid-run in ${w.part} at ${w.x.toFixed(2)},${w.z.toFixed(2)}`);
            }
            for (const n of now)
              if (!before.some((b) => b.pair === n.pair && overlaps(b.s.region, n.s.region)))
                reopened.push(`${tag} ${n.pair} ${JSON.stringify(n.s.region)}`);
            if (flickers) continue;
            // (a stepped piece may close a run's remainder: an open joint beside a joint piece laid on its line is one
            // no piece could cover, or a fault)
            const laid = nowParts.flatMap((p, k) => p.pieces.slice(ownCount(k)));
            for (const n of now) {
              const r = n.s.region;
              const beside = laid.some(
                (q) =>
                  Math.abs(q.x - (r.x0 + r.x1) / 2) + Math.abs(q.z - (r.z0 + r.z1) / 2) < 2 &&
                  n.s.gap > JOINT.touch &&
                  overlapsLine(q, r),
              );
              if (beside) remainders.push(`${tag} ${n.pair} ${JSON.stringify(r)}`);
            }
          }
        }
    }
    expect(reopened).toEqual([]);
    expect(remainders).toEqual([]);
  });
});

/** Does a laid piece lie on the line of a joint's region (across it, within the region's width)? */
function overlapsLine(q: { x: number; z: number }, r: PartSlit["region"]): boolean {
  const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
  return alongX ? q.z >= r.z0 - 0.5 && q.z <= r.z1 + 0.5 : q.x >= r.x0 - 0.5 && q.x <= r.x1 + 0.5;
}
