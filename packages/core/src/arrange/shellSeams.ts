/**
 * A shape helper reads its own pieces with the build's own seam readings before it hands them back (arrange/joints.ts
 * surfaceGaps within each declared surface, partSlits between its parts: what compile/verify/joints.ts reports as
 * `verify_surface_open`), so a helper never returns a shell its own build would then report open with a hint the
 * model cannot follow from outside the helper: it refuses the part instead, saying where and why
 * (arrange/assembly.ts). Pieces and their measured shapes only.
 */
import { contentCache } from "../util/build";
import { canonicalJson } from "../util/canonical";
import { partSlits, partView, surfaceGaps } from "./joints";
import { drawnBox, poseOf, shapeOf } from "./jointsShape";
import type { Placed } from "./piece";

/** A seam this wide or more is open (the build's: compile/verify/joints.ts SEAMS.open; a test holds them equal). */
export const OPEN_SEAM = 0.1;

/**
 * An open joint a helper's pieces would leave: a slit between a piece and one over it, or a hole along a run between
 * two pieces in line; its width, the heights it lies between, the two groups' paths and the two pieces (asset ids).
 */
export interface OpenJoint {
  readonly kind: "slit" | "hole";
  readonly gap: number;
  readonly from: number;
  readonly to: number;
  readonly lower: string;
  readonly upper: string;
  readonly pieces: readonly [string, string];
}

/** Readings by all that is read: a big shell takes half a second, and most edits of a map change none of its designs. */
const READINGS = contentCache<readonly OpenJoint[]>(32);

/** The open joints of a helper's pieces, read as the build reads them (see the header), widest first. */
export function openJoints(laid: readonly Placed[]): readonly OpenJoint[] {
  const used = new Map(laid.map((p) => [p.piece.variant.wanted, p]));
  const facts = [...used.values()].map((p) => [p.piece.variant.uuid, p.piece.variant.geom, shapeOf(poseOf(p)) ?? null]); // prettier-ignore
  const poses = laid.map((p) => [p.piece.variant.wanted, p.x, p.y, p.z, p.yaw, p.group ?? null]);
  return READINGS(canonicalJson([[...used.keys()], facts, poses]), () => readJoints(laid));
}

function readJoints(laid: readonly Placed[]): OpenJoint[] {
  // (read as laid: the expander stores a helper's pieces to the hundredth of a tile, as the slab does. The readings
  // are not quite the same wherever a shell stands (a sampled station on a borderline joint can fall either side), so
  // it is read where it is laid and moved off its frame's origin each way, and is closed only where all agree)
  const seen: OpenJoint[] = [];
  for (const [dx, dz] of SHIFTS) {
    const moved = laid.map((p) => ({ ...p, x: p.x + dx, z: p.z + dz }));
    for (const j of read(moved)) seen.push(j);
    if (seen.length > 0) break;
  }
  return seen.sort((x, y) => y.gap - x.gap || x.from - y.from);
}

/** Where a shell is read: as laid, and moved off its frame's origin by whole and half tiles each way. */
const SHIFTS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [7.5, 0],
  [0, 7.5],
  [-7.5, -7.5],
  [12.5, 11.5],
];

/** The open joints of pieces in one frame (see openJoints). */
function read(pieces: readonly Placed[]): OpenJoint[] {
  const groups = new Map<string, Placed[]>();
  for (const p of pieces) {
    const k = p.group?.path ?? "";
    const l = groups.get(k);
    if (l) l.push(p);
    else groups.set(k, [p]);
  }
  const out: OpenJoint[] = [];
  for (const [path, ps] of groups) {
    const g = ps[0]?.group;
    if (g?.role !== "surface" || g.open === true) continue;
    const others = pieces.filter((q) => q.group?.path !== path).map(poseOf);
    for (const s of surfaceGaps(ps.map(poseOf), others)) {
      if (s.gap < OPEN_SEAM) continue;
      const a = ps[s.i];
      const b = ps[s.j];
      if (!a || !b) continue;
      const [ba, bb] = [drawnBox(poseOf(a)), drawnBox(poseOf(b))];
      out.push({
        kind: s.kind,
        gap: s.gap,
        // (a slit from the lower piece's top to the upper's foot; a hole over the heights the two share)
        from: s.kind === "slit" ? ba.max[1] : Math.max(ba.min[1], bb.min[1]),
        to: s.kind === "slit" ? bb.min[1] : Math.min(ba.max[1], bb.max[1]),
        lower: path,
        upper: path,
        pieces: [a.piece.variant.uuid, b.piece.variant.uuid],
      });
    }
  }
  const joinable = [...groups].filter(([, ps]) => {
    const r = ps[0]?.group?.role;
    return r === "surface" || r === "part" || r === "member";
  });
  if (joinable.length >= 2)
    for (const s of partSlits(joinable.map(([, ps]) => partView(ps.map(poseOf), ps[0]?.group)))) {
      if (s.gap < OPEN_SEAM) continue;
      const pieceAt = ([k, i]: readonly [number, number]): string =>
        joinable[k]?.[1][i]?.piece.variant.uuid ?? "";
      out.push({
        kind: "slit",
        gap: s.gap,
        from: s.top,
        to: s.foot,
        lower: joinable[s.lower[0]]?.[0] ?? "",
        upper: joinable[s.upper[0]]?.[0] ?? "",
        pieces: [pieceAt(s.lower), pieceAt(s.upper)],
      });
    }
  return out;
}
