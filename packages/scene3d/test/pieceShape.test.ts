/**
 * The facts pass on made meshes (CI has no game install): surface samples cover the surface to their spacing; the
 * distance between two placed pieces reads a touching pair at 0.02 or less and a gap within 0.02 of the exact one (a
 * brute-force distance over every vertex, edge and face); a sloped section's ends are its real ends, not its box's, so
 * sections chained by their boxes are found apart while sections chained on their measured ends touch; outlines and
 * classes of runs, corners, curves, caps and tiles; colour families; the cache formats round trip and refuse another
 * version.
 */
import { describe, expect, it } from "vitest";
import { quarterArc } from "../src/geom/pieceShape";
import { SILHOUETTE_GAP, parseSilhouette, silhouetteGap, silhouetteText } from "@slabyrinth/core";
import {
  PIECE_FACTS_VERSION,
  TriangleGrid,
  colourFamily,
  cuboid,
  decodeFactsFile,
  decodeProbes,
  encodeFactsFile,
  encodeProbes,
  faceFacts,
  factsKey,
  measurePiece,
  placeMesh,
  placeSamples,
  readPieceFacts,
  readPieceShape,
  surfaceDistance,
  surfaceSamples,
  type MeshData,
  type PieceGeom,
  type Pose,
} from "../src/index";

/** Meshes joined into one. */
function join(...ms: MeshData[]): MeshData {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const m of ms) {
    const base = positions.length / 3;
    positions.push(...m.positions);
    for (const i of m.indices) indices.push(i + base);
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

/** A six-sided solid between 8 corners (bit 1 x, 2 y, 4 z = the far side), faces as cuboid's. */
function hexahedron(c: ReadonlyArray<readonly [number, number, number]>): MeshData {
  const base = cuboid({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 });
  return { positions: Float32Array.from(c.flatMap((p) => [...p])), indices: base.indices };
}

/**
 * A sloped bar along z from 0 to `length`, `width` across x, `thick` tall, its underside rising `rise` a tile from
 * height `y0`: with a block standing up at its high end and one hanging down at its low end (a fitting each), so its
 * box is taller than the bar at both ends, as a real member section's is.
 */
function slopedSection(o: {
  length: number;
  width: number;
  thick: number;
  rise: number;
  y0: number;
  /** How far the fittings stand past the bar (default 0.3). */
  fitting?: number;
}): MeshData {
  const { length: L, width: w, thick: t, rise: r, y0 } = o;
  const f = o.fitting ?? 0.3;
  const corner = (i: number): [number, number, number] => {
    const z = i & 4 ? L : 0;
    return [i & 1 ? w / 2 : -w / 2, y0 + r * z + (i & 2 ? t : 0), z];
  };
  const bar = hexahedron(Array.from({ length: 8 }, (_, i) => corner(i)));
  const up = cuboid(
    { x: -0.05, y: y0 + r * (L - 0.4), z: L - 0.4 },
    { x: 0.05, y: y0 + r * L + t + f, z: L - 0.3 },
  );
  const down = cuboid({ x: -0.05, y: y0 - f, z: 0.3 }, { x: 0.05, y: y0 + r * 0.4, z: 0.4 });
  return join(bar, up, down);
}

/** A collider round a mesh's box (the game's is about the drawn box), its footprint centred on the box. */
function colliderOf(m: MeshData): PieceGeom {
  let x0 = Infinity;
  let y0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < m.positions.length; i += 3) {
    const [x = 0, y = 0, z = 0] = [m.positions[i], m.positions[i + 1], m.positions[i + 2]];
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    z0 = Math.min(z0, z);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
    z1 = Math.max(z1, z);
  }
  return {
    size: { x: x1 - x0, y: y1 - y0, z: z1 - z0 },
    originAt: "center",
    boundsCenter: { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2 },
  };
}

type V = readonly [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v: number): number => Math.max(0, Math.min(1, v));

/** The distance between two segments. */
function segSeg(p1: V, q1: V, p2: V, q2: V): number {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  let s = 0;
  let t = 0;
  if (a <= 1e-12 && e <= 1e-12) return Math.sqrt(dot(r, r));
  if (a <= 1e-12) t = clamp(f / e);
  else {
    const c = dot(d1, r);
    if (e <= 1e-12) s = clamp(-c / a);
    else {
      const b = dot(d1, d2);
      const den = a * e - b * b;
      s = den !== 0 ? clamp((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a);
      }
    }
  }
  const c1: V = [p1[0] + d1[0] * s, p1[1] + d1[1] * s, p1[2] + d1[2] * s];
  const c2: V = [p2[0] + d2[0] * t, p2[1] + d2[1] * t, p2[2] + d2[2] * t];
  const d = sub(c1, c2);
  return Math.sqrt(dot(d, d));
}

/** The exact distance between two meshes that do not cross: every vertex to every face, every edge to every edge. */
function exactDistance(a: MeshData, b: MeshData): number {
  const v = (m: MeshData, i: number): V => [
    m.positions[i * 3] ?? 0,
    m.positions[i * 3 + 1] ?? 0,
    m.positions[i * 3 + 2] ?? 0,
  ];
  const tris = (m: MeshData): Array<[V, V, V]> => {
    const out: Array<[V, V, V]> = [];
    for (let t = 0; t + 2 < m.indices.length; t += 3)
      out.push([v(m, m.indices[t] ?? 0), v(m, m.indices[t + 1] ?? 0), v(m, m.indices[t + 2] ?? 0)]);
    return out;
  };
  const ta = tris(a);
  const tb = tris(b);
  let best = Infinity;
  const ga = new TriangleGrid(a, 0.25);
  const gb = new TriangleGrid(b, 0.25);
  for (let i = 0; i < a.positions.length / 3; i++) best = Math.min(best, gb.nearest(...v(a, i), 10));
  for (let i = 0; i < b.positions.length / 3; i++) best = Math.min(best, ga.nearest(...v(b, i), 10));
  for (const [p, q, r] of ta)
    for (const [s, t, u] of tb)
      for (const [e1, e2] of [
        [p, q],
        [q, r],
        [r, p],
      ] as const)
        for (const [f1, f2] of [
          [s, t],
          [t, u],
          [u, s],
        ] as const)
          best = Math.min(best, segSeg(e1, e2, f1, f2));
  return best;
}

/** A piece placed: its samples and triangles where `pose` puts it. */
function placed(m: MeshData, pose: Pose) {
  return {
    samples: placeSamples(surfaceSamples(m), pose),
    grid: new TriangleGrid(placeMesh(m, pose)),
    mesh: placeMesh(m, pose),
  };
}

describe("surface samples", () => {
  it("leave no point of a surface farther than their spacing from a sample", () => {
    const m = join(
      hexahedron([
        [0, 0, 0],
        [1.7, 0.1, 0],
        [0, 0.9, 0.2],
        [1.6, 1.1, 0.1],
        [0.1, 0, 0.6],
        [1.8, 0.2, 0.5],
        [0, 1.2, 0.7],
        [1.7, 1.0, 0.6],
      ]),
      cuboid({ x: 2, y: 0, z: 0 }, { x: 2.03, y: 2.5, z: 0.01 }),
    );
    const s = surfaceSamples(m, 0.02);
    const cells = new Map<string, number[]>();
    const key = (x: number, y: number, z: number): string =>
      `${String(Math.floor(x / 0.02))},${String(Math.floor(y / 0.02))},${String(Math.floor(z / 0.02))}`;
    for (let i = 0; i < s.points.length; i += 3) {
      const k = key(s.points[i] ?? 0, s.points[i + 1] ?? 0, s.points[i + 2] ?? 0);
      cells.set(k, [...(cells.get(k) ?? []), i]);
    }
    const nearest = (p: readonly number[]): number => {
      let best = Infinity;
      for (const dx of [-1, 0, 1])
        for (const dy of [-1, 0, 1])
          for (const dz of [-1, 0, 1])
            for (const i of cells.get(
              key((p[0] ?? 0) + dx * 0.02, (p[1] ?? 0) + dy * 0.02, (p[2] ?? 0) + dz * 0.02),
            ) ?? [])
              best = Math.min(
                best,
                Math.hypot(
                  (s.points[i] ?? 0) - (p[0] ?? 0),
                  (s.points[i + 1] ?? 0) - (p[1] ?? 0),
                  (s.points[i + 2] ?? 0) - (p[2] ?? 0),
                ),
              );
      return best;
    };
    // points on every triangle (a fixed pseudo-random spread), each within 0.02 of some sample
    let seed = 7;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    let worst = 0;
    for (let t = 0; t + 2 < m.indices.length; t += 3)
      for (let k = 0; k < 40; k++) {
        let u = rnd();
        let w = rnd();
        if (u + w > 1) [u, w] = [1 - u, 1 - w];
        const at = (j: number, c: number): number => m.positions[(m.indices[t + j] ?? 0) * 3 + c] ?? 0;
        const p = [0, 1, 2].map((c) => at(0, c) + u * (at(1, c) - at(0, c)) + w * (at(2, c) - at(0, c)));
        worst = Math.max(worst, nearest(p));
      }
    expect(worst).toBeLessThanOrEqual(0.02);
  });
});

describe("the distance between two placed pieces", () => {
  const cube = cuboid({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 });
  const at = (x: number, y = 0, z = 0): Pose => ({ turn: 0, at: { x, y, z } });

  it("reads a touching pair at 0.02 or less, and a gap within 0.02 of itself", () => {
    expect(surfaceDistance(placed(cube, at(0)), placed(cube, at(1)))).toBeLessThanOrEqual(0.02);
    expect(surfaceDistance(placed(cube, at(0)), placed(cube, at(0.5, 0.3, 0.2)))).toBe(0);
    for (const gap of [0.03, 0.1, 0.33]) {
      const d = surfaceDistance(placed(cube, at(0)), placed(cube, at(1 + gap, 0.2, 0.1)), 1);
      expect(Math.abs(d - gap)).toBeLessThanOrEqual(0.02);
    }
    // turned: a quarter turn and an eighth
    const d = surfaceDistance(placed(cube, at(0)), placed(cube, { turn: 90, at: { x: 1.2, y: 0, z: 1 } }), 1);
    expect(Math.abs(d - 0.2)).toBeLessThanOrEqual(0.02);
    expect(surfaceDistance(placed(cube, at(0)), placed(cube, at(3)), 0.5)).toBe(Infinity);
  });

  it("finds sloped sections chained by their boxes apart, and sections chained on their measured ends touching", () => {
    const section = slopedSection({ length: 3.5, width: 0.5, thick: 0.25, rise: 0.55, y0: 0 });
    const geom = colliderOf(section);
    const shape = readPieceShape(section, geom);
    if (!shape) throw new Error("the section has a surface");
    const bottom = geom.boundsCenter.y - geom.size.y / 2;
    // its ends are the bar's, about 0.3 inside its box at each end
    expect(shape.ends.S.lo - shape.visible.min[1]).toBeCloseTo(0.3, 2);
    expect(shape.visible.max[1] - shape.ends.N.hi).toBeCloseTo(0.3 - 0.55 * 0.4 + 0.55 * 0.4, 1);
    expect(shape.ends.S.lo + bottom).toBeCloseTo(0, 3);
    expect(shape.ends.S.hi + bottom).toBeCloseTo(0.25, 3);
    expect(shape.ends.N.lo + bottom).toBeCloseTo(0.55 * 3.5, 3);
    expect(shape.slope).toBeCloseTo(0.55, 2);
    // chained by box: the next section's box starts where this one's ends, up and along
    const byBox: Pose = { turn: 0, at: { x: 0, y: geom.size.y, z: geom.size.z } };
    const a = placed(section, { turn: 0, at: { x: 0, y: 0, z: 0 } });
    const b = placed(section, byBox);
    const exact = exactDistance(a.mesh, b.mesh);
    expect(exact).toBeGreaterThan(0.2);
    expect(Math.abs(surfaceDistance(a, b, 1) - exact)).toBeLessThanOrEqual(0.02);
    // chained on measured ends: the next section's low end set on this one's high end
    const byEnds: Pose = {
      turn: 0,
      at: { x: 0, y: shape.ends.N.lo - shape.ends.S.lo, z: shape.visible.max[2] - shape.visible.min[2] },
    };
    expect(surfaceDistance(a, placed(section, byEnds), 1)).toBeLessThanOrEqual(0.02);
  });
});

describe("a piece's measured shape", () => {
  const read = (m: MeshData) => {
    const s = readPieceShape(m, colliderOf(m));
    if (!s) throw new Error("no surface");
    return s;
  };

  it("tells runs, corners, curves, caps and tiles apart, and the inside of a corner or curve", () => {
    const run = read(cuboid({ x: 0, y: 0, z: 0 }, { x: 2, y: 2, z: 0.5 }));
    expect([run.outline, run.shape, run.slope]).toEqual(["straight", "panel", undefined]);
    expect(run.ends.E).toEqual({ lo: 0, hi: 2, across: [-0.25, 0.25] });
    const corner = read(
      join(
        cuboid({ x: 0, y: 0, z: 0 }, { x: 2, y: 2, z: 0.5 }),
        cuboid({ x: 0, y: 0, z: 0 }, { x: 0.5, y: 2, z: 2 }),
      ),
    );
    expect([corner.outline, corner.inside]).toEqual(["corner", "NE"]);
    // a quarter ring about its south-west corner, outer radius 2, inner 1.5
    const arc: MeshData[] = [];
    for (let k = 0; k < 12; k++) {
      const a0 = (k / 12) * (Math.PI / 2);
      const a1 = ((k + 1) / 12) * (Math.PI / 2);
      const p = (r: number, a: number): [number, number] => [r * Math.cos(a), r * Math.sin(a)];
      const [o0, o1, i0, i1] = [p(2, a0), p(2, a1), p(1.5, a0), p(1.5, a1)];
      arc.push(
        hexahedron([
          [i0[0], 0, i0[1]],
          [o0[0], 0, o0[1]],
          [i0[0], 2, i0[1]],
          [o0[0], 2, o0[1]],
          [i1[0], 0, i1[1]],
          [o1[0], 0, o1[1]],
          [i1[0], 2, i1[1]],
          [o1[0], 2, o1[1]],
        ]),
      );
    }
    const curve = read(join(...arc));
    expect([curve.outline, curve.inside, curve.shape]).toEqual(["curve", "SW", "curved"]);
    const post = read(cuboid({ x: 0, y: 0, z: 0 }, { x: 0.5, y: 2, z: 0.5 }));
    expect([post.outline, post.shape]).toEqual(["cap", "post"]);
    const tile = read(cuboid({ x: 0, y: 0, z: 0 }, { x: 1, y: 0.2, z: 1 }));
    expect([tile.outline, tile.shape]).toEqual(["area", "flat"]);
  });

  it("names colour families by hue and value", () => {
    expect(colourFamily([200, 30, 30])).toBe("red");
    expect(colourFamily([30, 160, 40])).toBe("green");
    expect(colourFamily([40, 60, 200])).toBe("blue");
    expect(colourFamily([120, 80, 40])).toBe("brown");
    expect(colourFamily([128, 128, 128])).toBe("grey");
    expect(colourFamily([250, 250, 250])).toBe("white");
    expect(colourFamily([10, 10, 10])).toBe("black");
  });
});

describe("a stair rising along z on a square footprint", () => {
  it("is read as sloping along z", () => {
    const steps = [0, 1, 2, 3].map((k) =>
      cuboid({ x: 0, y: 0, z: k * 0.25 }, { x: 1, y: (k + 1) * 0.25, z: (k + 1) * 0.25 }),
    );
    const stair = join(...steps);
    const s = readPieceShape(stair, colliderOf(stair));
    expect(s?.long).toBeNull();
    expect(s?.slopeAxis).toBe("z");
    // a tread's run over its rise: one tile up over one tile, read through the steps
    expect(Math.abs((s?.slope ?? 0) - 1)).toBeLessThan(0.1);
    expect(s?.shape).toBe("slope");
  });
});

describe("the core path: a pair's gap from committed silhouettes", () => {
  /** A made section read by the facts pass, its silhouette as the table writes it and core parses it back. */
  const read = (m: MeshData) => {
    const geom = colliderOf(m);
    const facts = readPieceFacts(m, geom);
    const sil = facts ? parseSilhouette(silhouetteText(facts.silhouette)) : null;
    if (!facts || !sil) throw new Error("no silhouette");
    return { geom, sil, solid: facts.shape.outline === "straight" };
  };
  /** The mesh where a placing-frame pose puts it (footprint centre and collider bottom at `at`). */
  const world = (m: MeshData, geom: PieceGeom, at: { x: number; y: number; z: number }) =>
    placeMesh(m, {
      turn: 0,
      at: {
        x: at.x - geom.boundsCenter.x,
        y: at.y - (geom.boundsCenter.y - geom.size.y / 2),
        z: at.z - geom.boundsCenter.z,
      },
    });

  it("reads a made break of 0.33 between sections chained by their colliders, and a pair chained on ends as closed", () => {
    const section = slopedSection({
      length: 3.5,
      width: 0.5,
      thick: 0.25,
      rise: 0.55,
      y0: 0,
      fitting: 0.177,
    });
    const { geom, sil, solid } = read(section);
    expect(solid).toBe(true);
    const a = { x: 0, y: 0, z: 0 };
    const byBox = { x: 0, y: geom.size.y, z: geom.size.z };
    const exact = exactDistance(world(section, geom, a), world(section, geom, byBox));
    expect(Math.abs(exact - 0.33)).toBeLessThan(0.02);
    const gap = silhouetteGap(
      { silhouette: sil, pose: { turn: 0, at: a }, solid },
      { silhouette: sil, pose: { turn: 0, at: byBox }, solid },
    );
    expect(gap.measured).toBe(true);
    if (gap.measured) expect(Math.abs(gap.gap - exact)).toBeLessThanOrEqual(0.02);
    // chained on the measured ends: the next section's low end on this one's high end
    const shape = readPieceShape(section, geom);
    if (!shape) throw new Error("no shape");
    const byEnds = {
      x: 0,
      y: shape.ends.N.lo - shape.ends.S.lo,
      z: shape.visible.max[2] - shape.visible.min[2],
    };
    const closed = silhouetteGap(
      { silhouette: sil, pose: { turn: 0, at: a }, solid },
      { silhouette: sil, pose: { turn: 0, at: byEnds }, solid },
    );
    expect(closed.measured && closed.gap <= SILHOUETTE_GAP.touch).toBe(true);
    // a piece that is not solid across its section cannot be told touching: not measured
    const unsure = silhouetteGap(
      { silhouette: sil, pose: { turn: 0, at: a }, solid: false },
      { silhouette: sil, pose: { turn: 0, at: byEnds }, solid },
    );
    expect(unsure.measured).toBe(false);
  });
});

describe("the facts cache formats", () => {
  it("round trip by asset id under a key of mesh, collider and recipe, and another version reads as empty", () => {
    const m = cuboid({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 });
    const geom = colliderOf(m);
    const reading = measurePiece(m, geom);
    if (!reading) throw new Error("no surface");
    // the reading's frame is the collider: the same mesh on another collider is another key
    expect(reading.key).toBe(factsKey(reading.mesh, geom));
    expect(factsKey(reading.mesh, { ...geom, size: { ...geom.size, y: 2 } })).not.toBe(reading.key);
    expect(factsKey("00000000", geom)).not.toBe(reading.key);
    const id = "cccccccc-0000-4000-8000-000000000001";
    const entry = { key: reading.key, mesh: reading.mesh, shape: reading.shape };
    const text = encodeFactsFile({ [id]: entry });
    expect(decodeFactsFile(text)).toEqual({ [id]: entry });
    const older = text.replace(`"version":${String(PIECE_FACTS_VERSION)}`, '"version":0');
    expect(older).not.toBe(text);
    expect(decodeFactsFile(older)).toEqual({});
    expect(decodeFactsFile("not json")).toEqual({});
    const bin = encodeProbes(new Map([[id, { key: reading.key, probe: reading.probe }]]));
    const back = decodeProbes(bin);
    expect(back.get(id)?.key).toBe(reading.key);
    expect([...(back.get(id)?.probe.top ?? [])]).toEqual([...reading.probe.top]);
    const old = bin.slice();
    old[4] = 0;
    expect(decodeProbes(old).size).toBe(0);
  });
});

describe("a piece's faces are read from its stored depth maps", () => {
  const box = (x0: number, x1: number, y0: number, y1: number, z1 = 0.2): MeshData =>
    cuboid({ x: x0, y: y0, z: 0 }, { x: x1, y: y1, z: z1 });
  const facesOf = (m: MeshData) => {
    const got = measurePiece(m, colliderOf(m));
    if (!got) throw new Error("no surface");
    return faceFacts(got.probe, got.shape.visible);
  };
  it("a full board has no opening and is level; a frame of bars is open between them", () => {
    expect(facesOf(box(0, 2, 0, 2)).z).toEqual({ open: 0, uneven: 0, corners: 1 });
    const frame = facesOf(
      join(box(0, 0.25, 0, 2), box(1.75, 2, 0, 2), box(0, 2, 0, 0.25), box(0, 2, 1.75, 2)),
    );
    // 1.5 x 1.5 of 2 x 2 is open: 12 x 12 cells, one less each way at most
    expect(frame.z.open).toBeGreaterThanOrEqual(0.47);
    expect(frame.z.open).toBeLessThanOrEqual(0.5625);
  });
  it("a face with a step is uneven by the mean of what stands back", () => {
    // half the face stands back by 0.1, on both sides: 0.05, one of its eight columns less at most
    const stepped = facesOf(
      join(box(0, 1, 0, 2, 0.4), cuboid({ x: 1, y: 0, z: 0.1 }, { x: 2, y: 2, z: 0.3 })),
    );
    expect(stepped.z.open).toBe(0);
    expect(stepped.z.uneven).toBeGreaterThan(0.04);
    expect(stepped.z.uneven).toBeLessThan(0.052);
  });
  it("an L has three filled corners, a plus none", () => {
    expect(facesOf(join(box(0, 0.5, 0, 2), box(0, 2, 0, 0.5))).z.corners).toBe(0.75);
    expect(facesOf(join(box(0.75, 1.25, 0, 2), box(0, 2, 0.75, 1.25))).z.corners).toBe(0);
  });
});

describe("a tile's rounded corner is read only where its outline is an arc", () => {
  /** Samples on a 0.02 grid over the box [0, 4]² that `keep` keeps, as the outline reading takes them. */
  const samples = (keep: (x: number, z: number) => boolean): [number, Float32Array, Float32Array] => {
    const xs: number[] = [];
    const zs: number[] = [];
    for (let x = 0; x <= 4; x += 0.02)
      for (let z = 0; z <= 4; z += 0.02)
        if (keep(x, z)) {
          xs.push(x);
          zs.push(z);
        }
    return [xs.length, Float32Array.from(xs), Float32Array.from(zs)];
  };
  it("a quarter disc about the corner opposite its cut one is an arc", () => {
    const [n, xs, zs] = samples((x, z) => Math.hypot(x, z) <= 3.95);
    expect(quarterArc(n, xs, zs, [0, 4, 0, 4], "NE")).toBe(true);
  });
  it("a square with one emptier corner (a notch cut from it) is not", () => {
    const [n, xs, zs] = samples((x, z) => !(x > 3.2 && z > 3.2));
    expect(quarterArc(n, xs, zs, [0, 4, 0, 4], "NE")).toBe(false);
  });
});
