/**
 * Exact distances between triangles and where a segment meets one: what the joint and connection checks measure two
 * placed meshes by, so a reading is the meshes' own (no sampling error, no collider box). Triangles are given by their
 * corners; both faces count.
 */
import { pointTriangleAt, type Xyz } from "./samples";

const dot = (a: Xyz, b: Xyz): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Xyz, b: Xyz): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/**
 * Where the segment from `o` to `o + d` meets the triangle a, b, c, as the share of the segment (0..1), or null
 * (Möller–Trumbore; a segment lying in the triangle's plane does not meet it).
 */
export function segmentTriangle(o: Xyz, d: Xyz, a: Xyz, b: Xyz, c: Xyz): number | null {
  const e1 = sub(b, a);
  const e2 = sub(c, a);
  const p: Xyz = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = dot(e1, p);
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  const t0 = sub(o, a);
  const u = dot(t0, p) * inv;
  if (u < -1e-9 || u > 1 + 1e-9) return null;
  const q: Xyz = [
    t0[1] * e1[2] - t0[2] * e1[1],
    t0[2] * e1[0] - t0[0] * e1[2],
    t0[0] * e1[1] - t0[1] * e1[0],
  ];
  const v = dot(d, q) * inv;
  if (v < -1e-9 || u + v > 1 + 1e-9) return null;
  const t = dot(e2, q) * inv;
  return t >= -1e-9 && t <= 1 + 1e-9 ? Math.min(1, Math.max(0, t)) : null;
}

/** The distance between the segments p1–q1 and p2–q2 (closest points, clamped to both). */
export function segmentSegment(p1: Xyz, q1: Xyz, p2: Xyz, q2: Xyz): number {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  let s: number;
  let t: number;
  if (a <= 1e-12 && e <= 1e-12) {
    s = 0;
    t = 0;
  } else if (a <= 1e-12) {
    s = 0;
    t = Math.min(1, Math.max(0, f / e));
  } else {
    const c = dot(d1, r);
    if (e <= 1e-12) {
      t = 0;
      s = Math.min(1, Math.max(0, -c / a));
    } else {
      const b = dot(d1, d2);
      const den = a * e - b * b;
      s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.min(1, Math.max(0, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.min(1, Math.max(0, (b - c) / a));
      }
    }
  }
  return Math.hypot(
    p1[0] + d1[0] * s - (p2[0] + d2[0] * t),
    p1[1] + d1[1] * s - (p2[1] + d2[1] * t),
    p1[2] + d1[2] * s - (p2[2] + d2[2] * t),
  );
}

/**
 * The distance between two triangles: 0 when they cross (an edge of one meets the other), else the least of each
 * corner to the other triangle and each edge to each edge, which is where two triangles that do not cross come
 * nearest.
 */
export function triangleTriangle(t: readonly [Xyz, Xyz, Xyz], u: readonly [Xyz, Xyz, Xyz]): number {
  for (const [p, q] of [
    [t, u],
    [u, t],
  ] as const)
    for (let i = 0; i < 3; i++) {
      const a = p[i] ?? p[0];
      const b = p[(i + 1) % 3] ?? p[0];
      if (segmentTriangle(a, sub(b, a), q[0], q[1], q[2]) !== null) return 0;
    }
  let best = Infinity;
  for (const [p, q] of [
    [t, u],
    [u, t],
  ] as const)
    for (const v of p) best = Math.min(best, pointTriangleAt(q[0], q[1], q[2], v[0], v[1], v[2]));
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      best = Math.min(
        best,
        segmentSegment(t[i] ?? t[0], t[(i + 1) % 3] ?? t[0], u[j] ?? u[0], u[(j + 1) % 3] ?? u[0]),
      );
  return best;
}
