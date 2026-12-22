/**
 * Is a round body's skin closed? Lines of sight from places along its path, every way, against its pieces' drawn boxes:
 * the share that gets out, and where. One that leaves past an end without a skin is no hole. Boxes, not meshes: a piece
 * with holes of its own reads as whole.
 */
import type { BodyField } from "./bodyField";
import type { Cut } from "./bodyRaster";
import { evenly, type Line, type V3 } from "./curve";
import { poseOf } from "./jointsShape";
import type { Placed } from "./piece";
import { solidOf, type Solid } from "./walkSpace";

/** The share of lines that may get out (a grazing one between two pieces a hair apart) before a skin counts as open. */
export const OPEN_SHARE = 0.005;
/** Pieces beside a cut end up to this far from it (tiles). */
const EDGE = 0.15;
const RAYS = 240;
const PLACES = 24;

/** Directions spread evenly round a ball. */
const WAYS = Array.from({ length: RAYS }, (_, i): V3 => {
  const y = 1 - (2 * i + 1) / RAYS;
  const a = i * Math.PI * (3 - Math.sqrt(5));
  const r = Math.sqrt(1 - y * y);
  return [Math.cos(a) * r, y, Math.sin(a) * r];
});

/** Does a line from `o` along `d` meet a box (or start in it)? */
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

/** The share of lines from inside a body that get out through its skin, and a place where one does. */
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
  const { at } = evenly(line, (l) => 2 * Math.max(1, Math.min(PLACES, Math.ceil(l))));
  let [all, out] = [0, 0];
  let first: V3 | null = null;
  // (the middles of even shares of the path: its ends lie in the skin itself)
  for (const o of at.length > 2 ? at.filter((_, i) => i % 2 === 1) : at.slice(0, 1))
    for (const d of WAYS) {
      all++;
      if (boxes.some((b) => meets(o, d, b))) continue;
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
  return { share: out / Math.max(1, all), at: first };
}
