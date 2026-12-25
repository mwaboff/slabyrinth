/**
 * The plan's own designs in plan (generator 8's assemblies, placed by `Level.stamps`): each placement drawn from its
 * pieces as built, seen from above on a quarter-tile raster, the way a floor plan draws a thing. What people meet on
 * foot (a piece that starts below their headroom) is solid, an "object-hull" like a composed object's body; where at
 * least a square more hangs over their heads, the outline of the whole is dashed ("object-overhead"). A design with
 * nothing on foot that sits on a building or a composed object (snow on a roof, sails) belongs to that and is not
 * drawn. Decided from the pieces' measured boxes alone, never from what the design is called. The ref is the
 * placement's id.
 */
import type { DisplayItem, ResolvedArrangement, ResolvedArrangementPiece } from "../../contracts/resolved";
import { planPointOf } from "../../arrange";
import { WALK } from "../../arrange/walkSpace";
import { LevelGrid, partOfBuilding } from "../../resolve/levelGrid";
import { rotateXZ, turnedHalfExtents } from "../../util/turn";
import type { DisplayCtx } from "./context";
import { rasterRings } from "./rings";

/** Raster samples per tile side: the quarter tile. */
const RASTER = 4;
/** What hangs overhead is drawn from this many samples on: one square. */
const OVERHANG = RASTER * RASTER;

export function designItems(c: DisplayCtx): DisplayItem[] {
  const grid = new LevelGrid(c.level);
  return (c.level.arrangements ?? []).flatMap((a) => (a.assembly === undefined ? [] : placement(c, grid, a)));
}

function placement(c: DisplayCtx, grid: LevelGrid, a: ResolvedArrangement): DisplayItem[] {
  const W = c.w * RASTER;
  const onFoot = new Set<number>();
  const whole = new Set<number>();
  for (const p of a.pieces) {
    const { bottom, top, samples } = seenFromAbove(c, a, p);
    for (const [gx, gy] of samples) {
      const [x, y] = cellOf(c, gx, gy);
      // (sunk in the ground; what lies under water is drawn)
      if (top <= grid.top(x, y)) continue;
      whole.add(gy * W + gx);
      if (bottom < standingHeight(grid, x, y) + WALK.headroom) onFoot.add(gy * W + gx);
    }
  }
  const carried = (): boolean => {
    let n = 0;
    for (const k of whole) if (carriesThings(c, grid, ...cellOf(c, k % W, Math.floor(k / W)))) n++;
    return 2 * n > whole.size;
  };
  const outline = (style: string, samples: ReadonlySet<number>): DisplayItem => ({
    layer: "area_outline",
    style,
    geom: { rings: rasterRings(c.level, samples, RASTER), closed: true },
    ref: a.id,
  });
  const items: DisplayItem[] = [];
  if (whole.size - onFoot.size >= OVERHANG && (onFoot.size > 0 || !carried()))
    items.push(outline("object-overhead", whole));
  if (onFoot.size > 0) items.push(outline("object-hull", onFoot));
  return items;
}

/** The plan cell a raster sample lies in. */
const cellOf = (c: DisplayCtx, gx: number, gy: number): [x: number, y: number] => [
  c.bx + Math.floor(gx / RASTER),
  c.by + Math.floor(gy / RASTER),
];

/** A piece as it stands: its bottom and top (absolute) and the raster samples of the level its drawn box covers. */
function seenFromAbove(
  c: DisplayCtx,
  a: ResolvedArrangement,
  p: ResolvedArrangementPiece,
): { bottom: number; top: number; samples: Array<[gx: number, gy: number]> } {
  const samples: Array<[number, number]> = [];
  const s = p.snapshot;
  if (!s) return { bottom: 0, top: 0, samples };
  const { min, max } = s.visible ?? {
    min: { x: -s.size.x / 2, y: 0, z: -s.size.z / 2 },
    max: { x: s.size.x / 2, y: s.size.y, z: s.size.z / 2 },
  };
  // the drawn box's middle in the plan and its half sides, none less than a sample's diagonal: so a thin post covers a
  // sample and a rope is one line however they are turned
  const middle = rotateXZ((min.x + max.x) / 2, (min.z + max.z) / 2, p.yaw);
  const [px, py] = planPointOf(a.at, a.turn, p.x + middle.x, p.z + middle.z);
  const turn = p.yaw + a.turn;
  const hx = Math.max(max.x - min.x, Math.SQRT2 / RASTER) / 2;
  const hz = Math.max(max.z - min.z, Math.SQRT2 / RASTER) / 2;
  const reach = turnedHalfExtents(2 * hx, 2 * hz, turn);
  const first = (at: number, size: number): number => Math.max(0, Math.floor((at - size) * RASTER));
  const last = (at: number, size: number, n: number): number =>
    Math.min(n * RASTER, Math.ceil((at + size) * RASTER));
  for (let gy = first(py - c.by, reach.z); gy < last(py - c.by, reach.z, c.h); gy++)
    for (let gx = first(px - c.bx, reach.x); gx < last(px - c.bx, reach.x, c.w); gx++) {
      // the sample's middle in the piece's own axes (plan y runs south, z north)
      const r = rotateXZ(c.bx + (gx + 0.5) / RASTER - px, py - c.by - (gy + 0.5) / RASTER, -turn);
      if (Math.abs(r.x) <= hx + 1e-6 && Math.abs(r.z) <= hz + 1e-6) samples.push([gx, gy]);
    }
  return { bottom: a.base + p.y + min.y, top: a.base + p.y + max.y, samples };
}

/** The absolute height people are at on a cell: its floor's top, or the water's surface over it. */
const standingHeight = (grid: LevelGrid, x: number, y: number): number =>
  Math.max(grid.top(x, y), grid.level.waterLevel ?? -Infinity);

/** Whether a cell is a building's or a composed object's, which things are set on. */
function carriesThings(c: DisplayCtx, grid: LevelGrid, x: number, y: number): boolean {
  const area = c.level.areas[(c.level.cells.area[grid.index(x, y)] ?? 0) - 1];
  return (area !== undefined && partOfBuilding(area)) || grid.objectAt(x, y) !== null;
}
