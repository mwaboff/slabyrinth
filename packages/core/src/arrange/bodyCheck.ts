/**
 * Is a round body's skin closed? Lines of sight from places along its path, every way, against its pieces' drawn boxes:
 * the share that gets out at the worst place, and where. One that leaves past an end without a skin is no hole, and a
 * place in a piece has nothing open round it. Boxes, not meshes: a piece with holes of its own reads as whole.
 */
import type { BodyField } from "./bodyField";
import { placesAt, reached, type Line, type V3 } from "./curve";
import { poseOf } from "./jointsShape";
import type { Placed } from "./piece";
import { solidOf, type Solid } from "./walkSpace";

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

/** Does a line from `o` along `d` meet a box (or start in it)? With no way at all: is `o` in it? */
function meets(o: V3, d: V3, b: Solid): boolean {
  const [x, z] = [o[0] - b.x, o[2] - b.z];
  const from = [x * b.c - z * b.s, o[1], x * b.s + z * b.c];
  const way = [d[0] * b.c - d[2] * b.s, d[1], d[0] * b.s + d[2] * b.c];
  const lo = [b.min[0], b.lo, b.min[1]];
  const hi = [b.max[0], b.hi, b.max[1]];
  let [near, far] = [0, Infinity];
  for (let k = 0; k < 3; k++) {
    const [p, v, l, h] = [from[k], way[k], lo[k], hi[k]] as [number, number, number, number];
    if (Math.abs(v) < 1e-12) {
      if (p < l || p > h) return false;
      continue;
    }
    const [s, t] = [(l - p) / v, (h - p) / v];
    near = Math.max(near, Math.min(s, t));
    far = Math.min(far, Math.max(s, t));
    if (near > far) return false;
  }
  return true;
}

/** The share of the lines that get out of a body through its skin at its worst place, and a point where one does. */
export function leaks(
  line: Line,
  body: BodyField,
  whole: BodyField,
  pieces: readonly Placed[],
): { share: number; at: V3 | null } {
  const boxes = pieces.map((p) => solidOf({ pose: poseOf(p), name: "" }));
  const total = reached(line).ends.at(-1) as number;
  const lead = line.closed ? 0 : Math.min(2 * APART, total / 2);
  const n = Math.min(PLACES, Math.ceil((total - 2 * lead) / APART));
  let worst: { share: number; at: V3 | null } = { share: 0, at: null };
  for (let i = 0; i <= n; i++) {
    const along = lead + ((total - 2 * lead) * i) / Math.max(1, n);
    const near = [along - SLIT, along, along + SLIT].map((s) => Math.max(0, Math.min(total, s)));
    const round = placesAt(line, near);
    if (round.some((p) => boxes.some((b) => meets(p, [0, 0, 0], b)))) continue;
    const o = round[1] as V3;
    // (the nearest first: they stop most lines)
    const far = (b: Solid): number => Math.hypot(b.x - o[0], (b.lo + b.hi) / 2 - o[1], b.z - o[2]);
    boxes.sort((a, b) => far(a) - far(b));
    let out = 0;
    let first: V3 | null = null;
    for (const d of WAYS) {
      if (boxes.some((b) => meets(o, d, b))) continue;
      const p: [number, number, number] = [...o];
      while (whole.at(...p) < 0 && body.at(...p) < 0.02)
        for (const k of [0, 1, 2] as const) p[k] += d[k] * 0.05;
      if (whole.at(...p) < 0) continue;
      out++;
      first ??= p;
    }
    if (out / RAYS > worst.share) worst = { share: out / RAYS, at: first };
  }
  return worst;
}
