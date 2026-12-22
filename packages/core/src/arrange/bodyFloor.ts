/**
 * A level floor inside a round body (AssemblySweep.floors; arrange/assemblyBody.ts): rows of a piece out to a little
 * past the skin's inner face, none past its outside. A cut goes through it, unless the cut is a way in beside it. It is
 * laid before the skin, which leaves out what such a floor closes in the bottom (arrange/bodySkin.ts).
 */
import type { SnapshotPieces } from "./assemblyFrame";
import type { Measured } from "./assemblyShell";
import type { BodyField } from "./bodyField";
import { cellsUnder, cutBetween, depthIn, gridOver, outlines, xOf, zOf, type Cut } from "./bodyRaster";
import { fewestRows, INTO, movedClear, reachesInto } from "./bodySkin";
import { PROUD } from "./fused";
import type { Deck, Placed, XZ } from "./piece";

/** Its pieces stay this far, a cell's width, short of the body's outside (tiles). */
const SHORT = 0.06;
/** A cut beside a floor that starts no further below its top than this is a way in (the contract's). */
const STEP = 0.5;
const CELL = 0.06;

export interface FloorShape {
  /** The body, and it gone on past its open ends (arrange/bodyField.ts `goneOn`). */
  readonly body: BodyField;
  readonly whole: BodyField;
  readonly cuts: readonly Cut[];
  /** How deep its skin is. */
  readonly deep: number;
  readonly headings: readonly number[];
}

export interface BodyFloor {
  /** The height of its top. */
  readonly y: number;
  /** None where no piece fits. */
  readonly pieces: Placed[];
  readonly deck: Deck;
  /** The cuts that go through it. */
  readonly holes: readonly Cut[];
  /** Where it lies: how far a point is inside the body there (0: no piece of it there). */
  readonly under: (x: number, z: number) => number;
}

/** The floor with its top at `y`, of one piece; null where the body has no inside there. */
export function floorIn(
  { body, whole, cuts, deep, headings }: FloorShape,
  y: number,
  m: Measured,
  snaps: SnapshotPieces,
): BodyFloor | null {
  const plan = whole.plan(y - m.height, y);
  if (plan === null || y > body.top || y < body.bottom) return null;
  const g = gridOver(plan, CELL, 0.3);
  // (its foot too: a body narrows downwards)
  const slices = [y - 0.01, Math.max(body.bottom + 0.01, y - m.height)].flatMap((h) => [
    whole.slice(h, g, 0),
    body.slice(h, g, 0),
  ]);
  const depth = depthIn((c) => slices.every((v) => (v[c] as number) < 0), g);
  const above = body.slice(y + 0.1, g, 0);
  const wall = depthIn((c) => (above[c] as number) < 0, g);
  const holes = cuts.filter((cut) => {
    const from = Math.max(cut.lo[1], body.bottom);
    if (from >= y - 1e-6 || cut.hi[1] <= y + 1e-6) return false;
    const within = cutBetween([cut], g, cut.lo[1], cut.hi[1]);
    const opens = wall.some((d, c) => d > 0 && d <= deep && within?.(xOf(g, c), zOf(g, c)) === true);
    return !(opens && from >= y - STEP - 1e-6);
  });
  const hole = cutBetween(holes, g, y - m.height, y);
  const covered = new Uint8Array(g.nx * g.nz);
  const unholed = (c: number): boolean => hole?.(xOf(g, c), zOf(g, c)) !== true;
  const need = (c: number): boolean => (depth[c] as number) > deep - INTO && unholed(c);
  const free = (c: number): boolean => (depth[c] as number) > SHORT && unholed(c);
  const shut = (c: number): boolean => !free(c);
  const inside = [...covered.keys()].filter(need);
  if (inside.length === 0) return null;
  const pieces: Placed[] = [];
  // (a piece that would show outside is pulled in, and may leave a gap for the next pass)
  for (let pass = 0; pass < 3; pass++) {
    const thick = depthIn((c) => covered[c] === 0 && need(c), g);
    const rest = inside.filter((c) => (thick[c] as number) > CELL);
    if (rest.length === 0) break;
    for (const p of fewestRows(rest, free, g, m, headings, y - m.height + PROUD, snaps)) {
      const q = reachesInto(p, shut, g) ? movedClear(p, shut, g, m) : p;
      if (!q || !cellsUnder(q, g).some((c) => covered[c] === 0 && need(c))) continue;
      pieces.push(q);
      for (const c of cellsUnder(q, g, 0.01)) covered[c] = 1;
    }
  }
  // where people may stand on it, clear of the skin, its outline as one ring: a loop inside another, or beside it, is
  // joined by a line there and back
  const clear = outlines(depth.map((d) => deep + INTO - d), g); // prettier-ignore
  if (clear.length === 0) return null;
  const loops = clear.map((l) => l.filter((_, i) => i % Math.ceil(l.length / 48) === 0));
  const start = loops[0]?.[0];
  const corners = start ? loops.flatMap((l): XZ[] => [...l, l[0] as XZ, start]) : [];
  const under = (x: number, z: number): number => {
    const [i, j] = [Math.round((x - g.x0) / g.q), Math.round((z - g.z0) / g.q)];
    const c = j * g.nx + i;
    return i >= 0 && i < g.nx && covered[c] === 1 ? (depth[c] as number) : 0;
  };
  return { y, pieces, deck: { corners, y, floor: true }, holes, under };
}
