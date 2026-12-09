/**
 * The kit table's measured fit test on made kits (CI has no game install): a band laid on a wall's top that continues
 * its face closes the straight joint, a band set back from the face by more than the proud limit does not, a curved
 * band closes the curve joint of a curved wall, a post that covers a run's end caps it and closes a convex corner; a kit
 * with nothing that fits has none (empty lists) for the shapes it has, and nothing at all for shapes it has no surface
 * for; the module is the family's common extents.
 */
import { describe, expect, it } from "vitest";
import {
  common,
  cuboid,
  kitFacts,
  readPieceShape,
  surfaceSamples,
  type KitPiece,
  type MeshData,
  type PieceGeom,
} from "../src/index";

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

/** A piece whose collider is the box from (0,0,0) to `size` and whose mesh is `mesh`. */
function piece(id: string, size: [number, number, number], mesh: MeshData): KitPiece {
  const geom: PieceGeom = {
    size: { x: size[0], y: size[1], z: size[2] },
    originAt: "minCorner",
    boundsCenter: { x: size[0] / 2, y: size[1] / 2, z: size[2] / 2 },
  };
  const samples = surfaceSamples(mesh);
  const shape = readPieceShape(mesh, geom, samples);
  if (!shape) throw new Error(`${id} has no surface`);
  return { id, geom, shape, samples };
}

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): MeshData =>
  cuboid({ x: x0, y: y0, z: z0 }, { x: x1, y: y1, z: z1 });

/** A quarter ring about (0, 0) seen from above, between radii r0 and r1, from height y0 to y1 (12 facets). */
function quarterRing(r0: number, r1: number, y0: number, y1: number): MeshData {
  const parts: MeshData[] = [];
  const at = (r: number, a: number): [number, number] => [r * Math.cos(a), r * Math.sin(a)];
  for (let k = 0; k < 12; k++) {
    const a0 = (k / 12) * (Math.PI / 2);
    const a1 = ((k + 1) / 12) * (Math.PI / 2);
    const c = [at(r0, a0), at(r1, a0), at(r0, a1), at(r1, a1)];
    const corner = (i: number): [number, number, number] => {
      const p = c[(i & 1) + (i & 4 ? 2 : 0)] ?? [0, 0];
      return [p[0], i & 2 ? y1 : y0, p[1]];
    };
    const base = cuboid({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 });
    parts.push({
      positions: Float32Array.from(Array.from({ length: 8 }, (_, i) => corner(i)).flat()),
      indices: base.indices,
    });
  }
  return join(...parts);
}

describe("the kit table's fit test", () => {
  const wall = piece("a-wall", [2, 2, 0.5], box(0, 0, 0, 2, 2, 0.5));
  const band = piece("b-band", [2, 0.5, 1], box(0, 0, 0, 2, 0.5, 1));
  const shy = piece("c-shy", [2, 0.5, 0.5], box(0, 0, 0.1, 2, 0.5, 0.4));
  const post = piece("d-post", [0.5, 2, 0.5], box(0, 0, 0, 0.5, 2, 0.5));
  const curve = piece("e-curve", [2, 2, 2], quarterRing(1.5, 2, 0, 2));
  const curvedBand = piece("f-curved-band", [2, 0.5, 2], quarterRing(1.4, 2, 0, 0.5));

  it("closes a straight course with a band that continues the wall's face, not one set back past the proud limit", () => {
    const k = kitFacts([wall, band, shy, post]);
    expect(k.surfaces.straight).toEqual(["a-wall"]);
    const fits = k.joints.straight;
    const b = fits.find((f) => f.piece === "b-band");
    expect(b).toBeDefined();
    expect(b?.gap).toBeLessThanOrEqual(0.02);
    // set on the wall's top
    expect(b?.offset[1]).toBeCloseTo(2, 3);
    // the shy band's faces stand 0.1 behind the wall's on both sides, past the proud limit: it closes neither
    expect(fits.find((f) => f.piece === "c-shy")).toBeUndefined();
    expect(kitFacts([wall, shy]).joints.straight).toEqual([]);
  });

  it("caps a run's end and closes a convex corner with a post that covers the run's end", () => {
    const k = kitFacts([wall, band, post]);
    expect(k.joints.end.map((f) => f.piece)).toEqual(["d-post"]);
    expect(k.joints.outer.map((f) => f.piece)).toEqual(["d-post"]);
    // set flush against the run's end
    expect(k.joints.end[0]?.offset[0]).toBeCloseTo(1.25, 3);
  });

  it("closes a curve's course with a curved band whose outer face follows the curve", () => {
    const k = kitFacts([curve, curvedBand, band]);
    expect(k.surfaces.curve).toEqual(["e-curve"]);
    expect(k.joints.curve.map((f) => f.piece)).toEqual(["f-curved-band"]);
    // the straight band does not follow the curve
    expect(k.joints.curve.find((f) => f.piece === "b-band")).toBeUndefined();
  });

  it("has none for the shapes it has and nothing fits, and no entry for shapes it has no surface for", () => {
    const k = kitFacts([wall, shy]);
    expect(k.surfaces.straight).toEqual(["a-wall"]);
    expect(k.joints.straight).toEqual([]);
    expect(k.joints.end).toEqual([]);
    expect(k.surfaces.curve).toEqual([]);
    expect(k.joints.curve).toEqual([]);
  });

  it("finds the module's common extents", () => {
    expect(common([2.01, 2.02, 0.5, 0.51, 0.49, 1.3])).toEqual([0.5, 2.02]);
    const k = kitFacts([wall, band, post, shy]);
    expect(k.module.heights).toEqual([0.5, 2]);
  });
});
