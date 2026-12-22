/**
 * Is a round body's skin closed? Lines of sight from places along its path, every way, against its pieces' drawn boxes:
 * the share that gets out at the worst place, and where. One that leaves past an end without a skin is no hole, and a
 * place in a piece has nothing open round it. Boxes, not meshes: a piece with holes of its own reads as whole.
 */
import type { BodyField } from "./bodyField";
import type { Cut } from "./bodyRaster";
import { placesAt, reached, type Line, type V3 } from "./curve";
import { poseOf } from "./jointsShape";
import type { Placed } from "./piece";
import { lineMeets, solidOf, type Solid } from "./walkSpace";

/** Pieces beside a cut end up to this far from it (tiles). */
const EDGE = 0.15;
/** The share of the lines from one place that may get out (grazing ones between two pieces a hair apart). */
export const OPEN_SHARE = 0.004;
const RAYS = 960;
/** Places lie this far apart along the path (tiles), at most this many; from its ends, where the skin lies, twice that. */
const APART = 0.25;
const PLACES = 200;
/** A gap between two pieces on the path shorter than twice this is none (tiles). */
const SLIT = 0.08;

/** Directions spread evenly round a ball. */
const WAYS = Array.from({ length: RAYS }, (_, i): V3 => {
  const y = 1 - (2 * i + 1) / RAYS;
  const a = i * Math.PI * (3 - Math.sqrt(5));
  const r = Math.sqrt(1 - y * y);
  return [Math.cos(a) * r, y, Math.sin(a) * r];
});

/** The share of the lines that get out of a body through its skin at its worst place, and a point where one does. */
export function leaks(
  line: Line,
  body: BodyField,
  whole: BodyField,
  pieces: readonly Placed[],
  cuts: readonly Cut[],
  deep: number,
): { share: number; at: V3 | null } {
  const boxes = pieces.map((p) => solidOf({ pose: poseOf(p), name: "" }));
  /** Out through a cut: in the skin, no further from the cut than its ragged edge, a piece's course up or down. */
  const throughCut = (p: V3): boolean =>
    body.at(...p) > -deep &&
    cuts.some((b) =>
      [0, 1, 2].every((k) => {
        const by = k === 1 ? deep : EDGE;
        return (p[k] as number) > (b.lo[k] as number) - by && (p[k] as number) < (b.hi[k] as number) + by;
      }),
    );
  const total = reached(line).ends.at(-1) as number;
  const lead = line.closed ? 0 : Math.min(2 * APART, total / 2);
  const n = Math.min(PLACES, Math.ceil((total - 2 * lead) / APART));
  let worst: { share: number; at: V3 | null } = { share: 0, at: null };
  for (let i = 0; i <= n; i++) {
    const along = lead + ((total - 2 * lead) * i) / Math.max(1, n);
    const near = [along - SLIT, along, along + SLIT].map((s) => Math.max(0, Math.min(total, s)));
    const round = placesAt(line, near);
    if (round.some((p) => boxes.some((b) => lineMeets(p, [0, 0, 0], b)))) continue;
    const o = round[1] as V3;
    // (the nearest first: they stop most lines)
    const far = (b: Solid): number => Math.hypot(b.x - o[0], (b.lo + b.hi) / 2 - o[1], b.z - o[2]);
    boxes.sort((a, b) => far(a) - far(b));
    let out = 0;
    let first: V3 | null = null;
    for (const d of WAYS) {
      if (boxes.some((b) => lineMeets(o, d, b))) continue;
      const p: [number, number, number] = [...o];
      let open = false;
      while (!open && whole.at(...p) < 0 && body.at(...p) < 0.02) {
        for (const k of [0, 1, 2] as const) p[k] += d[k] * 0.05;
        open = throughCut(p);
      }
      if (open || whole.at(...p) < 0) continue;
      out++;
      first ??= p;
    }
    if (out / RAYS > worst.share) worst = { share: out / RAYS, at: first };
  }
  return worst;
}
