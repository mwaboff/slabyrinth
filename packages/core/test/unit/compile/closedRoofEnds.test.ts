/**
 * Generator 7 (`closedRoofEnds`): a roof end always closes. Every free end of a building's intact pitched roof (a gable
 * end, a hip's or shed's rising side) has fill pieces covering its whole rise, from the top storey's wall top up to the
 * roof's underside over each cell, measured from the boxes of the pieces built. Generator 6 left two causes open: a
 * top storey in a style the theme has no piece of (plaster in a timber town) got no fill at all, while its walls fell
 * back to the theme's wall; and a cell whose rise is less than one piece (the cell beside each eave, a tile and a half
 * under a deck, where the theme's walls are two tiles tall) got nothing. A remainder under half a piece may stay open
 * (the piece closing it would double more of the wall below than it closes), as may a seam of a fifth of a tile.
 */
import { afterEach, describe, expect, it } from "vitest";
import { realize } from "../../../src/compile";
import { WorldFrame } from "../../../src/compile/geometry";
import type { MapPlan, Side } from "../../../src/contracts/plan";
import type { ResolvedVolume } from "../../../src/contracts/resolved";
import { SIDE_STEP } from "../../../src/gen/gridGeometry";
import { bundledPalettes, loadOrientation } from "../../../src/palette";
import { GENERATOR_PROFILES, type GeneratorProfile } from "../../../src/plan/generator";
import { resolvePlan } from "../../../src/resolve";
import { gableRoof, hipRoof, shedRoof } from "../../../src/resolve/roof";
import {
  chimneyWalls,
  faceCells,
  faceKey,
  key,
  mainVolumeId,
  volumeTag,
  volumesOf,
} from "../../../src/resolve/structureFaces";
import { GENERATOR_TEST_PLANS, STORED_PLANS, loadPlan } from "../../fixtures";

const pal = bundledPalettes();
const P7 = GENERATOR_PROFILES[7] as { -readonly [K in keyof GeneratorProfile]: GeneratorProfile[K] };
const saved = { ...P7 };
afterEach(() => Object.assign(P7, saved));

/** A stackEdge remainder this small is left open by design (a seam, not a hole). */
const SEAM = 0.21;

interface End {
  x: number;
  y: number;
  face: Side;
  /** Absolute height of the roof's underside over the end's cell: what the fill must reach. */
  top: number;
}

/** The free ends of a volume's first roof layer, each with the height its fill must reach (resolve/roof.ts). */
function freeEnds(v: ResolvedVolume, cells: ReadonlySet<string>, wallTop: number): End[] {
  const layer = v.roof.layers[0];
  const top = v.storeys[v.storeys.length - 1];
  if (!layer || !top) return [];
  const base = wallTop + (v.roof.deck ? 0.5 : 0);
  const free = (x: number, y: number, face: Side): boolean =>
    cells.has(key(x, y)) && !cells.has(key(x + SIDE_STEP[face][0], y + SIDE_STEP[face][1]));
  const out: End[] = [];
  if (layer.type === "gable")
    for (const w of v.rects) {
      const g = gableRoof(w);
      const span = w.ridge === "ew" ? w.h + 2 : w.w + 2;
      const ends: Array<[Side, number]> =
        w.ridge === "ew"
          ? [
              ["W", w.x],
              ["E", w.x + w.w - 1],
            ]
          : [
              ["N", w.y],
              ["S", w.y + w.h - 1],
            ];
      for (const [face, line] of ends)
        for (let a = 1; a <= span - 2; a++) {
          const x = w.ridge === "ew" ? line : w.x + a - 1;
          const y = w.ridge === "ew" ? w.y + a - 1 : line;
          if (free(x, y, face)) out.push({ x, y, face, top: base + (g.rowCourse[a] ?? 0) });
        }
    }
  else if (layer.type === "hip" || layer.type === "shed") {
    const g = layer.type === "hip" ? hipRoof(top.rect) : shedRoof(top.rect, layer.low);
    for (const f of faceCells(cells)) {
      const s = g.surface(f.x + SIDE_STEP[f.face][0], f.y + SIDE_STEP[f.face][1]);
      if (s > 0) out.push({ x: f.x, y: f.y, face: f.face, top: base + s });
    }
  }
  return out;
}

/** How high a volume's first roof layer's underside stands over one of its top storey's cells (its eave edge's). */
function roofOver(v: ResolvedVolume, x: number, y: number): number {
  const layer = v.roof.layers[0];
  const top = v.storeys[v.storeys.length - 1];
  if (!layer || !top) return 0;
  const base = top.wallTop + (v.roof.deck ? 0.5 : 0);
  if (layer.type === "gable")
    return v.rects.reduce((m, w) => {
      const g = gableRoof(w);
      const o = g.outline;
      if (x < o.x || y < o.y || x >= o.x + o.w || y >= o.y + o.h) return m;
      return Math.max(m, base + (g.rowCourse[w.ridge === "ew" ? y - o.y : x - o.x] ?? 0));
    }, top.wallTop);
  if (layer.type === "hip" || layer.type === "shed") {
    const g = layer.type === "hip" ? hipRoof(top.rect) : shedRoof(top.rect, layer.low);
    return base + Math.max(0, g.surface(x, y));
  }
  return top.wallTop;
}

/** The part of [lo, hi] the intervals leave uncovered by more than a seam, or null when they cover it. */
function uncovered(intervals: Array<[number, number]>, lo: number, hi: number): [number, number] | null {
  let at = lo;
  for (const [a, b] of [...intervals].sort((p, q) => p[0] - q[0])) {
    if (a > at + SEAM) break;
    at = Math.max(at, b);
  }
  return hi - at > SEAM ? [at, hi] : null;
}

/** Every free end of an intact pitched roof whose rise the fill pieces built leave open, in words. */
function openEnds(plan: MapPlan): string[] {
  const r = resolvePlan(plan, pal);
  const set = realize(r, pal);
  const frame = new WorldFrame(
    loadOrientation().orientation,
    r.levels.reduce((m, l) => Math.max(m, l.bounds.y + l.bounds.h), 0),
  );
  const out: string[] = [];
  for (const L of r.levels) {
    const placements = set.levels.find((l) => l.levelId === L.id)?.placements ?? [];
    // how high each cell is enclosed by a building's volume (any building): its storeys' walls, and over its top
    // storey its roof. An end against another volume as high is inside it (two volumes' joined roof space, a party
    // wall), and only the part above a lower one shows
    const walled = new Map<string, Array<{ volume: string; top: number }>>();
    for (const st of L.structures ?? [])
      if (st.kind === "building")
        for (const v of volumesOf(st))
          v.storeys.forEach((sp, i) => {
            for (const [x, y] of sp.cells) {
              const k = key(x, y);
              const top = i === v.storeys.length - 1 ? roofOver(v, x, y) : sp.wallTop;
              walled.set(k, [...(walled.get(k) ?? []), { volume: `${st.id}/${v.id}`, top }]);
            }
          });
    for (const st of L.structures ?? []) {
      // a ruin's roof and gables are broken by design
      if (st.kind !== "building" || st.condition === "ruined") continue;
      const vols = volumesOf(st);
      const main = mainVolumeId(vols);
      const chimneys = chimneyWalls(st);
      for (const v of vols) {
        const top = v.storeys[v.storeys.length - 1];
        if (!top || top.walls === null || v.roof.broken > 0 || v.roof.gableOnly !== undefined) continue;
        const cells = new Set(top.cells.map(([x, y]) => key(x, y)));
        const tag = volumeTag(st, main, v.id);
        for (const e of freeEnds(v, cells, top.wallTop)) {
          if (chimneys.has(faceKey(e.x, e.y, e.face)) || e.top - top.wallTop <= SEAM) continue;
          // the wall and fill pieces stand in the end's outside cell (the edge's host), along the end: the volume's own
          // wall and opening pieces (its wall course may stand past its top) and its fill
          const hx = e.x + SIDE_STEP[e.face][0];
          const hy = e.y + SIDE_STEP[e.face][1];
          const sq = frame.rectMin(hx, hy, 1, 1);
          const alongX = e.face === "N" || e.face === "S";
          const boxes = placements
            .filter(
              (p) =>
                (p.role === "wall" || p.role === "opening") &&
                (p.source.elementId === tag || p.source.elementId?.startsWith(`${tag}~`) === true),
            )
            .flatMap((p) => {
              const b = set.placed.get(p)?.box;
              if (!b) return [];
              const ox = Math.min(b.max.x, sq.x + 1) - Math.max(b.min.x, sq.x);
              const oz = Math.min(b.max.z, sq.z + 1) - Math.max(b.min.z, sq.z);
              const along = alongX ? ox : oz;
              const across = alongX ? oz : ox;
              return along >= 0.9 && across > 0.1 ? [[b.min.y, b.max.y] as [number, number]] : [];
            });
          const against = (walled.get(key(hx, hy)) ?? [])
            .filter((w) => w.volume !== `${st.id}/${v.id}`)
            .reduce((m, w) => Math.max(m, w.top), -Infinity);
          if (against >= e.top - SEAM) continue;
          const gap = uncovered(
            [...boxes, ...(against > top.wallTop ? [[top.wallTop, against] as [number, number]] : [])],
            top.wallTop,
            e.top,
          );
          // (a remainder under half the face's tallest piece may stay: its piece would double more wall than it closes)
          const piece = boxes.reduce((m, [a, b]) => Math.max(m, b - a), 0);
          if (gap && gap[1] - gap[0] >= piece / 2)
            out.push(
              `${L.id} ${st.id}/${v.id} ${String(e.x)},${String(e.y)} ${e.face}: open ${gap[0].toFixed(2)}..${gap[1].toFixed(2)}`,
            );
        }
      }
    }
  }
  return out;
}

describe("a roof end always closes (generator 7, closedRoofEnds)", () => {
  it("the gable street's ends are closed: plaster top storeys and the cells beside the eaves", () => {
    expect(openEnds(loadPlan("gable-ends-street-v1"))).toEqual([]);
  });

  it("without the switch a plaster top storey's ends stand open whole, and the cells beside the eaves too", () => {
    P7.closedRoofEnds = false;
    const open = openEnds(loadPlan("gable-ends-street-v1"));
    // c5's top storey is plaster: no fill piece at all on either end, every cell rising a tile or more over its knee
    // wall's pieces open (nine of them)
    expect(open.filter((l) => l.includes(" c5/main ")).length).toBeGreaterThanOrEqual(9);
    // c2 is stone, which the theme has: only the cells beside its eaves (rise 1.5 under a deck) stood open
    expect(open.filter((l) => l.includes(" c2/main ")).length).toBeGreaterThan(0);
  });

  it("a wing's eave under the main roof's overhang is filled up to that roof, not the wing's own dropped eave", () => {
    // c3: a one-storey wing (wall top 2.5) north of a two-storey front; the merge gives the front's eave (underside 4.5)
    // the wing's west eave cell at row 6, and the wall line under it stood open from 2.5 (the scene check measured it)
    const fill = (): number => {
      const r = resolvePlan(loadPlan("gable-ends-street-v1"), pal);
      const set = realize(r, pal);
      return (set.levels[0]?.placements ?? [])
        .filter((p) => p.source.elementId === "c3~wing~gable" && p.source.cell?.join(",") === "20,6")
        .reduce((m, p) => Math.max(m, set.placed.get(p)?.box.max.y ?? 0), 0);
    };
    expect(fill()).toBeGreaterThan(4.5 - SEAM);
    P7.closedRoofEnds = false;
    expect(fill()).toBe(0);
  });

  // one test per plan, so a failure names its plan and no single test builds them all
  it.each([...STORED_PLANS, ...GENERATOR_TEST_PLANS].map((name) => [name]))(
    "%s at generator 7: every free end of an intact pitched roof is filled up to the roof",
    (name) => {
      expect(openEnds(loadPlan(name, { generator: 7 }))).toEqual([]);
    },
    60_000,
  );
});
