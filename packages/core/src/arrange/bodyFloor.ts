/**
 * A level floor inside a round body (AssemblySweep.floors; arrange/assemblyBody.ts): rows of a piece out to a little
 * past the skin's inner face, none past its outside. A cut goes through it, unless the cut is a way in beside it. A
 * floor that lies in the bottom skin takes its place: what of the skin would come up through it is left out.
 */
import type { SnapshotPieces } from "./assemblyFrame";
import type { Measured } from "./assemblyShell";
import type { BodyField } from "./bodyField";
import { cellsUnder, cutBetween, depthIn, gridOver, outlines, type Cut } from "./bodyRaster";
import { movedClear, reachesInto, rows } from "./bodySkin";
import { PROUD } from "./fused";
import type { Deck, Placed, XZ } from "./piece";

/** How far the floor reaches into the skin (tiles); its pieces stay this far, a cell's width, short of the outside. */
const INTO = 0.12;
const SHORT = 0.06;
/** A cut beside a floor that starts no further below its top than this is a way in (the contract's). */
const STEP = 0.5;
/** A piece of the skin with its top closer than this under a floor's top would show through it. */
const UNDER = 0.1;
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
  readonly pieces: Placed[];
  readonly deck: Deck;
  /** The pieces of the skin that lie where it does. */
  readonly instead: ReadonlySet<Placed>;
  /** The cuts that go through it. */
  readonly holes: readonly Cut[];
}

/** The floor with its top at `y`, of one piece; null where the body has no inside there. */
export function floorIn(
  { body, whole, cuts, deep, headings }: FloorShape,
  y: number,
  m: Measured,
  skin: readonly Placed[],
  snaps: SnapshotPieces,
): BodyFloor | null {
  const plan = whole.plan(y - m.height, y);
  if (plan === null || y > body.top || y < body.bottom) return null;
  const g = gridOver(plan, CELL, 0.3);
  // (its foot too: a body narrows downwards)
  const slices = [y - 0.01, Math.max(body.bottom + 0.01, y - m.height)].flatMap((h) => [
    whole.slice(h, g),
    body.slice(h, g),
  ]);
  const out = slices.reduce((a, b) => a.map((v, c) => Math.max(v, b[c] as number)));
  const depth = depthIn((c) => (out[c] as number) < 0, g);
  const above = body.slice(y + 0.1, g);
  const wall = depthIn((c) => (above[c] as number) < 0, g);
  const holes = cuts.filter((cut) => {
    const from = Math.max(cut.lo[1], body.bottom);
    if (from >= y - 1e-6 || cut.hi[1] <= y + 1e-6) return false;
    const within = cutBetween([cut], g, cut.lo[1], cut.hi[1]);
    const opens = wall.some((d, c) => d > 0 && d <= deep && within?.(c) === true);
    return !(opens && from >= y - STEP - 1e-6);
  });
  const hole = cutBetween(holes, g, y - m.height, y);
  const covered = new Uint8Array(g.nx * g.nz);
  const need = (c: number): boolean => (depth[c] as number) > deep - INTO && !hole?.(c);
  const free = (c: number): boolean => (depth[c] as number) > SHORT && !hole?.(c);
  const inside = [...covered.keys()].filter(need);
  if (inside.length === 0) return null;
  const pieces: Placed[] = [];
  // (a piece that would show outside is pulled in, and may leave a gap for the next pass)
  for (let pass = 0; pass < 3; pass++) {
    const thick = depthIn((c) => covered[c] === 0 && need(c), g);
    const rest = inside.filter((c) => (thick[c] as number) > CELL);
    if (rest.length === 0) break;
    const laid = headings
      .map((h) => rows(rest, free, g, m, h, y - m.height + PROUD, snaps))
      .reduce((best, r) => (r.length < best.length ? r : best));
    const shut = (c: number): boolean => !free(c);
    for (const p of laid) {
      const q = reachesInto(p, shut, g) ? movedClear(p, shut, g, m, 8) : p;
      if (!q || !cellsUnder(q, g).some((c) => covered[c] === 0 && need(c))) continue;
      pieces.push(q);
      for (const c of cellsUnder(q, g, 0.01)) covered[c] = 1;
    }
  }
  // what of the skin comes up through it goes, where the floor or the rest of the skin closes what it closed
  const beside = skin.filter((p) => p.y < y && p.y + p.piece.variant.geom.size.y > y - UNDER);
  const closed = new Uint16Array(g.nx * g.nz);
  for (const p of beside) for (const c of cellsUnder(p, g)) closed[c] = (closed[c] as number) + 1;
  const instead = new Set<Placed>();
  for (const p of beside) {
    const under = cellsUnder(p, g);
    if (!under.some((c) => (depth[c] as number) > deep + INTO)) continue;
    if (!under.every((c) => (closed[c] as number) > 1 || covered[c] === 1 || (depth[c] as number) === 0))
      continue;
    instead.add(p);
    for (const c of under) closed[c] = (closed[c] as number) - 1;
  }
  // where people may stand on it, clear of the skin (all of it, where that is nowhere), its outline as one ring: a loop
  // inside another, or beside it, is joined by a line there and back
  const within = (by: number): XZ[][] => outlines(depth.map((d) => by - d), g); // prettier-ignore
  const clear = within(deep + INTO);
  const loops = (clear.length > 0 ? clear : within(deep - INTO)).map((l) =>
    l.filter((_, i) => i % Math.ceil(l.length / 48) === 0),
  );
  const start = loops[0]?.[0];
  const corners = start ? loops.flatMap((l): XZ[] => [...l, l[0] as XZ, start]) : [];
  return {
    pieces,
    deck: { corners, y, floor: true },
    instead,
    holes,
  };
}
