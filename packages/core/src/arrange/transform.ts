/**
 * Moving a whole arrangement: turned about a point, then moved. Every operator that copies does it through this, so a
 * turn off the 15° grid (a ring of 7) places the copies exactly and snaps each piece's yaw to the grid.
 */
import { rotateXZ } from "../util/turn";
import type { V3 } from "./curve";
import { snapYaw, type Arrangement, type Placed, type XZ } from "./piece";

export interface TransformParams {
  /** Turn about `about` (degrees clockwise; positions turn exactly, yaws snap to 15°). */
  readonly turn?: number;
  readonly about?: XZ;
  readonly dx?: number;
  readonly dy?: number;
  readonly dz?: number;
}

/** Turns the arrangement about a point, then moves it. */
export function transform(a: Arrangement, t: TransformParams): Arrangement {
  const turn = t.turn ?? 0;
  const [ax, az] = t.about ?? [0, 0];
  const dx = t.dx ?? 0;
  const dy = t.dy ?? 0;
  const dz = t.dz ?? 0;
  const move = ([x, y, z]: V3): V3 => {
    const r = rotateXZ(x - ax, z - az, turn);
    return [ax + r.x + dx, y + dy, az + r.z + dz];
  };
  return a.map((p) => {
    const [x, y, z] = move([p.x, p.y, p.z]);
    return { ...p, x, y, z, yaw: snapYaw(p.yaw + turn), ...carriedBy(p, move) };
  });
}

/** What a moved piece carries (Placed.carries), moved with it. */
export function carriedBy(p: Placed, move: (at: V3) => V3): Pick<Placed, "carries"> {
  if (!p.carries) return {};
  const { decks, ways } = p.carries;
  return {
    carries: {
      decks: decks.map((d) => {
        const to = d.corners.map(([x, z]) => move([x, d.y, z]));
        return { ...d, corners: to.map(([x, , z]) => [x, z]), y: to[0]?.[1] ?? d.y };
      }),
      ways: ways.map((w) => ({ from: move(w.from), to: move(w.to) })),
    },
  };
}
