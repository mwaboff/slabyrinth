/**
 * A mesh's surface frame: the principal axes of its surface (area-weighted triangle centres) and how far its vertices
 * reach along each, in the mesh's own frame. What a piece's length and thickness are, whichever way it lies: a level
 * beam, an upright post and a sloped section are read alike (the joint checks' members).
 *
 * (geom/lineAxis.ts reads the long axis of line pieces for a committed table and keeps its own reading, so that
 * table stays byte-stable.)
 */
import type { MeshData } from "../types/index";

export interface PrincipalAxes {
  /** The surface's centre (area-weighted). */
  readonly centre: readonly [number, number, number];
  /** Unit axes, longest spread first. */
  readonly axes: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
  /** The vertices' least and greatest projection on each axis, from the centre. */
  readonly from: readonly [number, number, number];
  readonly to: readonly [number, number, number];
}

/** Eigenvectors of a symmetric 3 × 3 matrix (row-major) by Jacobi rotations, largest eigenvalue first. */
function eigen(m: number[]): Array<{ value: number; vector: [number, number, number] }> {
  const a = m.slice();
  const v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const at = (r: number, c: number): number => a[r * 3 + c] ?? 0;
  for (let sweep = 0; sweep < 50; sweep++) {
    const off = Math.abs(at(0, 1)) + Math.abs(at(0, 2)) + Math.abs(at(1, 2));
    if (off < 1e-15) break;
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ] as const) {
      const apq = at(p, q);
      if (Math.abs(apq) < 1e-18) continue;
      const theta = (at(q, q) - at(p, p)) / (2 * apq);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) {
        const akp = at(k, p);
        const akq = at(k, q);
        a[k * 3 + p] = c * akp - s * akq;
        a[k * 3 + q] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = at(p, k);
        const aqk = at(q, k);
        a[p * 3 + k] = c * apk - s * aqk;
        a[q * 3 + k] = s * apk + c * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k * 3 + p] ?? 0;
        const vkq = v[k * 3 + q] ?? 0;
        v[k * 3 + p] = c * vkp - s * vkq;
        v[k * 3 + q] = s * vkp + c * vkq;
      }
    }
  }
  return [0, 1, 2]
    .map((k) => ({
      value: at(k, k),
      vector: [v[k] ?? 0, v[3 + k] ?? 0, v[6 + k] ?? 0] as [number, number, number],
    }))
    .sort((x, y) => y.value - x.value);
}

/** The principal axes of a mesh's surface, or null when it has none. */
export function principalAxes(mesh: MeshData): PrincipalAxes | null {
  const p = mesh.positions;
  const ix = mesh.indices;
  const corner = (i: number): [number, number, number] => [
    p[i * 3] ?? 0,
    p[i * 3 + 1] ?? 0,
    p[i * 3 + 2] ?? 0,
  ];
  let w = 0;
  const m = [0, 0, 0];
  const centres: Array<{ c: [number, number, number]; a: number }> = [];
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const a = corner(ix[t] ?? 0);
    const b = corner(ix[t + 1] ?? 0);
    const d = corner(ix[t + 2] ?? 0);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const q = [d[0] - a[0], d[1] - a[1], d[2] - a[2]] as const;
    const area =
      Math.hypot(u[1] * q[2] - u[2] * q[1], u[2] * q[0] - u[0] * q[2], u[0] * q[1] - u[1] * q[0]) / 2;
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
  const centre: [number, number, number] = [(m[0] ?? 0) / w, (m[1] ?? 0) / w, (m[2] ?? 0) / w];
  const cov = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const { c, a } of centres) {
    const d = [c[0] - centre[0], c[1] - centre[1], c[2] - centre[2]];
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        cov[i * 3 + j] = (cov[i * 3 + j] ?? 0) + (a * (d[i] ?? 0) * (d[j] ?? 0)) / w;
  }
  const e = eigen(cov);
  const axes = e.map((x) => x.vector) as unknown as PrincipalAxes["axes"];
  const from: [number, number, number] = [Infinity, Infinity, Infinity];
  const to: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < p.length; i += 3) {
    const d = [(p[i] ?? 0) - centre[0], (p[i + 1] ?? 0) - centre[1], (p[i + 2] ?? 0) - centre[2]] as const;
    for (let k = 0; k < 3; k++) {
      const ax = axes[k] ?? axes[0];
      const s = d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2];
      from[k] = Math.min(from[k] ?? 0, s);
      to[k] = Math.max(to[k] ?? 0, s);
    }
  }
  return { centre, axes, from, to };
}
