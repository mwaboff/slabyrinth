/**
 * The long axis of a line piece (a rope, a chain, a shroud's net, a tackle), read from its mesh. TaleSpire turns a piece
 * about the vertical only, so a sloping line is laid from pieces whose mesh is already sloped (parts-method rule 1):
 * the line maker needs each piece's own axis, from its low end to its high end, to chain pieces end to end along a run.
 *
 * Read in the piece's own frame (unturned): the principal axis of the mesh's surface (area-weighted triangle centres),
 * its ends where the vertices' projections on it end, and how thick the piece is across that axis (twice the farthest
 * vertex from it). Points are above the collider's bottom and from the collider's footprint centre, the frame core
 * places a piece in (`Placed`: footprint centre x, z; bottom y).
 */
import type { MeshData, PieceGeom } from "../types/index";

/** A piece's long axis: its low and high ends (x, y, z) and its thickness across the axis (tiles). */
export interface LineAxis {
  readonly lo: readonly [number, number, number];
  readonly hi: readonly [number, number, number];
  readonly thick: number;
}

/** The long axis of a mesh with its collider, or null when the mesh has no surface. */
export function readLineAxis(mesh: MeshData, geom: PieceGeom): LineAxis | null {
  const p = mesh.positions;
  const ix = mesh.indices;
  const v = (i: number): [number, number, number] => [p[i * 3] ?? 0, p[i * 3 + 1] ?? 0, p[i * 3 + 2] ?? 0];
  let w = 0;
  const m = [0, 0, 0];
  const centres: Array<{ c: [number, number, number]; a: number }> = [];
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const [a, b, d] = [v(ix[t] ?? 0), v(ix[t + 1] ?? 0), v(ix[t + 2] ?? 0)];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const q = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const area =
      Math.hypot(
        (u[1] ?? 0) * (q[2] ?? 0) - (u[2] ?? 0) * (q[1] ?? 0),
        (u[2] ?? 0) * (q[0] ?? 0) - (u[0] ?? 0) * (q[2] ?? 0),
        (u[0] ?? 0) * (q[1] ?? 0) - (u[1] ?? 0) * (q[0] ?? 0),
      ) / 2;
    if (!(area > 0)) continue;
    const c: [number, number, number] = [
      (a[0] + b[0] + d[0]) / 3,
      (a[1] + b[1] + d[1]) / 3,
      (a[2] + b[2] + d[2]) / 3,
    ];
    centres.push({ c, a: area });
    w += area;
    for (let k = 0; k < 3; k++) m[k] = (m[k] ?? 0) + (c[k] ?? 0) * area;
  }
  if (!(w > 0)) return null;
  const mean: [number, number, number] = [(m[0] ?? 0) / w, (m[1] ?? 0) / w, (m[2] ?? 0) / w];
  // the covariance of the surface, and its principal axis by power iteration from each axis (the largest wins)
  const cov = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const { c, a } of centres) {
    const d = [c[0] - mean[0], c[1] - mean[1], c[2] - mean[2]];
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        cov[i * 3 + j] = (cov[i * 3 + j] ?? 0) + (a * (d[i] ?? 0) * (d[j] ?? 0)) / w;
  }
  const mul = (x: readonly number[]): number[] =>
    [0, 1, 2].map(
      (i) =>
        (cov[i * 3] ?? 0) * (x[0] ?? 0) +
        (cov[i * 3 + 1] ?? 0) * (x[1] ?? 0) +
        (cov[i * 3 + 2] ?? 0) * (x[2] ?? 0),
    );
  let axis = [1, 0, 0];
  let best = -1;
  for (const start of [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 1, 1],
  ]) {
    let x = start;
    for (let k = 0; k < 100; k++) {
      const n = mul(x);
      const l = Math.hypot(n[0] ?? 0, n[1] ?? 0, n[2] ?? 0);
      if (!(l > 0)) break;
      x = n.map((q) => q / l);
    }
    const r = mul(x).reduce((s, q, i) => s + q * (x[i] ?? 0), 0);
    if (r > best) {
      best = r;
      axis = x;
    }
  }
  // the low end first
  if ((axis[1] ?? 0) < 0) axis = axis.map((q) => -q);
  let lo = Infinity;
  let hi = -Infinity;
  let across = 0;
  for (let i = 0; i + 2 < p.length; i += 3) {
    const d = [(p[i] ?? 0) - mean[0], (p[i + 1] ?? 0) - mean[1], (p[i + 2] ?? 0) - mean[2]];
    const s = (d[0] ?? 0) * (axis[0] ?? 0) + (d[1] ?? 0) * (axis[1] ?? 0) + (d[2] ?? 0) * (axis[2] ?? 0);
    lo = Math.min(lo, s);
    hi = Math.max(hi, s);
    across = Math.max(
      across,
      Math.hypot(
        (d[0] ?? 0) - s * (axis[0] ?? 0),
        (d[1] ?? 0) - s * (axis[1] ?? 0),
        (d[2] ?? 0) - s * (axis[2] ?? 0),
      ),
    );
  }
  // (from the collider's footprint centre and bottom)
  const c = geom.boundsCenter;
  const bottom = c.y - geom.size.y / 2;
  const end = (s: number): [number, number, number] => [
    mean[0] + s * (axis[0] ?? 0) - c.x,
    mean[1] + s * (axis[1] ?? 0) - bottom,
    mean[2] + s * (axis[2] ?? 0) - c.z,
  ];
  return { lo: end(lo), hi: end(hi), thick: 2 * across };
}
