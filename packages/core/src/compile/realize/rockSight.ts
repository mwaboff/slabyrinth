/**
 * Lines of sight through a level's rock (generator 8, `tilesOnGrid`): from the open floor beside a face cell (a solid
 * cell beside an open one), level lines are cast into the rock, across the face at a few places and at a few heights
 * above that floor, through the drawn shapes of the pieces that stand there (palette/pieceShape.ts `measuredInside`,
 * the shared silhouettes the seam and gap readings use; a piece never measured by its box). A line counts where it
 * enters under rock, or between rock on both sides of it along the face (a notch between two pieces, not the band's
 * skyline); it is seen through when it crosses the band to open floor or past the board's edge without entering any
 * piece. Realize closes such a face with its column (rockWalls.ts closeOpenedFaces); a test holds every stored cave to it.
 * Reads: the resolved level, the world frame and the pieces as drawn. Writes nothing.
 */
import type { Box3, PaletteVariant } from "../../contracts/compiler";
import { CELL, type ResolvedLevel } from "../../contracts/resolved";
import { measuredInside } from "../../palette/pieceShape";
import type { WorldFrame } from "../geometry";

/** A piece as drawn: its asset and collider, its world box and its world turn (game degrees clockwise). */
export interface SightPiece {
  readonly asset: string;
  readonly geom: PaletteVariant["geom"];
  readonly box: Box3;
  readonly turn: number;
}

export const ROCK_SIGHT = {
  /** Where across a face cell the lines run, and their heights above the floor beside it (tiles). */
  // (on the grid neighbouring pieces meet on cell edges, so the lines near the edges find the slits between them)
  across: [0.05, 0.15, 0.5, 0.85, 0.95],
  heights: [0.4, 0.9, 1.4, 1.9],
  /** The step a line advances, and how far into the band it is followed (tiles). */
  step: 0.05,
  depth: 6,
  /** A slit's least length up (tiles: the 3D seam check's 0.25). */
  slit: 0.25,
  /** Along the face either side of a line, how far rock is looked for to call the line a notch (tiles). */
  beside: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8],
} as const;

const SIDES = [
  [0, -1, "N"],
  [1, 0, "E"],
  [0, 1, "S"],
  [-1, 0, "W"],
] as const;

/** A line of sight that crosses the rock: the face's side, its height, and a label "<side> +<lift> t<across>". */
export interface SightLine {
  readonly side: "N" | "E" | "S" | "W";
  /** The floor beside the face it enters (absolute tiles). */
  readonly floor: number;
  readonly height: number;
  /** Where across the face cell it runs (0..1, along plan +x for a north or south face, +y for an east or west one). */
  readonly across: number;
  readonly label: string;
}

/**
 * The face cells ("x,y", plan) of level `L` that a line of sight crosses, each with its lines. `only`: read these face
 * cells alone (others are not looked at).
 */
export function seeThroughFaces(
  L: ResolvedLevel,
  frame: WorldFrame,
  pieces: Iterable<SightPiece>,
  only?: ReadonlySet<string>,
): Map<string, SightLine[]> {
  const { x: bx, y: by, w, h } = L.bounds;
  const state = (x: number, y: number): number =>
    x < bx || y < by || x >= bx + w || y >= by + h ? -1 : (L.cells.state[(y - by) * w + (x - bx)] ?? 0);
  const top = (x: number, y: number): number =>
    L.elevation + 0.5 + (L.cells.height[(y - by) * w + (x - bx)] ?? 0) / 4;
  // the pieces by world cell, each the test of its drawn shape
  const solids = new Map<string, Array<(x: number, y: number, z: number) => boolean>>();
  for (const p of pieces) {
    const b = p.box;
    const inside =
      measuredInside({
        asset: p.asset,
        geom: p.geom,
        pose: { turn: p.turn, at: { x: (b.min.x + b.max.x) / 2, y: b.min.y, z: (b.min.z + b.max.z) / 2 } },
      }) ??
      ((x: number, y: number, z: number): boolean =>
        x > b.min.x && x < b.max.x && y > b.min.y && y < b.max.y && z > b.min.z && z < b.max.z);
    for (let x = Math.floor(b.min.x); x <= Math.floor(b.max.x); x++)
      for (let z = Math.floor(b.min.z); z <= Math.floor(b.max.z); z++) {
        const k = `${String(x)},${String(z)}`;
        const l = solids.get(k);
        if (l) l.push(inside);
        else solids.set(k, [inside]);
      }
  }
  const held = (x: number, y: number, z: number): boolean =>
    (solids.get(`${String(Math.floor(x))},${String(Math.floor(z))}`) ?? []).some((f) => f(x, y, z));
  const out = new Map<string, SightLine[]>();
  for (let y = by; y < by + h; y++)
    for (let x = bx; x < bx + w; x++) {
      if (state(x, y) !== CELL.SOLID || (only && !only.has(`${String(x)},${String(y)}`))) continue;
      for (const [dx, dy, side] of SIDES) {
        if (state(x + dx, y + dy) !== CELL.OPEN) continue;
        const floor = top(x + dx, y + dy);
        for (const t of ROCK_SIGHT.across)
          for (const lift of ROCK_SIGHT.heights) {
            // the line enters the face at its open side and runs into the rock (plan, then world)
            const [sx, sy] = dx !== 0 ? [dx > 0 ? x + 1 : x, y + t] : [x + t, dy > 0 ? y + 1 : y];
            const height = floor + lift;
            const at = (d: number, along = 0): [number, number] => {
              const p = frame.point(
                sx - dx * d + (dx === 0 ? along : 0),
                sy - dy * d + (dy === 0 ? along : 0),
              );
              return [p.x, p.z];
            };
            const [ex, ez] = at(0.25);
            const under = [0.3, 0.6, 1.0].some((up) => held(ex, height + up, ez));
            // (rock beside it from its height up a slit's least length: a shallower dip is the skyline's roughness)
            const beside = (sign: 1 | -1): boolean =>
              ROCK_SIGHT.beside.some((k) => {
                const [bx2, bz2] = at(0.5, sign * k);
                return held(bx2, height, bz2) && held(bx2, height + ROCK_SIGHT.slit, bz2);
              });
            if (!under && !(beside(1) && beside(-1))) continue;
            for (let d: number = ROCK_SIGHT.step; d <= ROCK_SIGHT.depth; d += ROCK_SIGHT.step) {
              const [wx, wz] = at(d);
              if (held(wx, height, wz)) break;
              if (state(Math.floor(sx - dx * d), Math.floor(sy - dy * d)) !== CELL.SOLID) {
                const k = `${String(x)},${String(y)}`;
                out.set(k, [
                  ...(out.get(k) ?? []),
                  { side, floor, height, across: t, label: `${side} +${String(lift)} t${String(t)}` },
                ]);
                break;
              }
            }
          }
      }
    }
  return out;
}
