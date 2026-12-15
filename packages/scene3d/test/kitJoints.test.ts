/**
 * The kit table's measured fit test on made kits (CI has no game install): surfaces sharing a height form a kit; a band
 * laid on a wall's top that continues its face closes the straight joint, with its gap's side recorded, a band set back
 * from the face by more than the proud limit does not, a curved band closes the curve joint of a curved wall, a post
 * that matches a run's end caps it and closes a convex corner while a bigger post that only hides the end is refused; a
 * piece whose ends meet no other surface's end to end (a leaf set in an opening) is no surface; each fit carries its
 * gap with the joint piece snapped to the game's half-tile grid; a kit with nothing that fits has none (empty lists) for the shapes it has, and nothing at all for shapes it has no
 * surface for; a family of unrelated props forms no kit and so has no joints; the module is the kit's common extents.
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

/** The one kit a set of pieces forms (it must form exactly one). */
function oneKit(pieces: KitPiece[]) {
  const kits = kitFacts(pieces);
  expect(kits).toHaveLength(1);
  const k = kits[0];
  if (!k) throw new Error("no kit");
  return k;
}

describe("the kit table's fit test", () => {
  const wall = piece("a-wall", [2, 2, 0.5], box(0, 0, 0, 2, 2, 0.5));
  const short = piece("a-wall-short", [1, 2, 0.5], box(0, 0, 0, 1, 2, 0.5));
  const band = piece("b-band", [2, 0.5, 1], box(0, 0, 0, 2, 0.5, 1));
  const shy = piece("c-shy", [2, 0.5, 0.5], box(0, 0, 0.1, 2, 0.5, 0.4));
  const post = piece("d-post", [0.5, 2, 0.5], box(0, 0, 0, 0.5, 2, 0.5));
  const curve = piece("e-curve", [2, 2, 2], quarterRing(1.5, 2, 0, 2));
  const curvedBand = piece("f-curved-band", [2, 0.5, 2], quarterRing(1.4, 2, 0, 0.5));

  it("closes a straight course with a band that continues the wall's face, not one set back past the proud limit", () => {
    const k = oneKit([wall, short, band, shy, post]);
    expect(k.height).toBeCloseTo(2, 2);
    expect(k.surfaces.straight).toEqual(["a-wall", "a-wall-short"]);
    const b = k.joints.straight.find((f) => f.piece === "b-band" && f.on === "a-wall");
    expect(b).toBeDefined();
    expect(Math.abs(b?.gap ?? 1)).toBeLessThanOrEqual(0.02);
    // set on the wall's top
    expect(b?.offset[1]).toBeCloseTo(2, 3);
    // the shy band's faces stand 0.1 behind the wall's on both sides, past the proud limit: it closes neither
    expect(k.joints.straight.find((f) => f.piece === "c-shy")).toBeUndefined();
    expect(oneKit([wall, short, shy]).joints.straight).toEqual([]);
  });

  it("records a gap's side: proud of the face is positive, set back negative", () => {
    // a band 0.04 wider than the wall on both faces, and a lower one 0.02 narrower on both (each still covers its top;
    // the best piece of each height is kept)
    const proud = piece("g-proud", [2, 0.5, 0.5], box(0, 0, -0.04, 2, 0.5, 0.54));
    const back = piece("h-back", [2, 0.3, 0.5], box(0, 0, 0.02, 2, 0.3, 0.48));
    const fits = oneKit([wall, short, proud, back]).joints.straight.filter((f) => f.on === "a-wall");
    const gap = (id: string): number => fits.find((f) => f.piece === id)?.gap ?? NaN;
    expect(gap("g-proud")).toBeCloseTo(0.04, 2);
    expect(gap("h-back")).toBeCloseTo(-0.02, 2);
  });

  it("caps each of a run's ends and closes a convex corner with a post that matches both runs' ends", () => {
    const k = oneKit([wall, short, band, post]);
    const ends = k.joints.end.filter((f) => f.on === "a-wall");
    expect(ends.map((f) => `${f.piece} ${f.end ?? ""}`).sort()).toEqual(["d-post E", "d-post W"]);
    // set flush against each end
    expect(ends.find((f) => f.end === "E")?.offset[0]).toBeCloseTo(1.25, 3);
    expect(ends.find((f) => f.end === "W")?.offset[0]).toBeCloseTo(-1.25, 3);
    // a corner cap at the east end: a side face at right angles meets the other run's end, recorded at its turn
    const corners = k.joints.outer.filter((f) => f.on === "a-wall" && f.end === "E");
    expect(corners.length).toBeGreaterThan(0);
    for (const f of corners) {
      expect(Object.keys(f.meets ?? {}).every((s) => s === "N" || s === "S")).toBe(true);
      expect([...(f.meets?.N ?? []), ...(f.meets?.S ?? [])]).toContain("a-wall-short:W");
    }
  });

  it("refuses a cap that hides a run's end but does not match it", () => {
    const big = piece("i-big-post", [0.55, 2.5, 0.55], box(0, 0, 0, 0.55, 2.5, 0.55));
    const k = oneKit([wall, short, big]);
    expect(k.joints.end).toEqual([]);
    expect(k.joints.outer).toEqual([]);
  });

  it("closes a curve's course with a curved band whose outer face follows the curve", () => {
    const k = oneKit([curve, wall, curvedBand, band]);
    expect(k.surfaces.curve).toEqual(["e-curve"]);
    expect(k.joints.curve.map((f) => f.piece)).toEqual(["f-curved-band"]);
    // the straight band does not follow the curve (nor has the curve's outline)
    expect(k.joints.curve.find((f) => f.piece === "b-band")).toBeUndefined();
  });

  it("has none for the shapes it has and nothing fits, and no entry for shapes it has no surface for", () => {
    const k = oneKit([wall, short, shy]);
    expect(k.joints.straight).toEqual([]);
    expect(k.joints.end).toEqual([]);
    expect(k.surfaces.curve).toEqual([]);
    expect(k.joints.curve).toEqual([]);
  });

  it("forms no kit of unrelated props: no shared module, no surfaces among props, no joints", () => {
    const crate = piece("p-crate", [1, 1, 1], box(0, 0, 0, 1, 1, 1));
    const sign = piece("p-sign", [2, 2, 0.1], box(0, 0, 0, 2, 2, 0.1));
    const shelf = { ...piece("p-shelf", [1, 1.5, 0.4], box(0, 0, 0, 1, 1.5, 0.4)), tile: false };
    const shelf2 = { ...piece("p-shelf-2", [2, 1.5, 0.4], box(0, 0, 0, 2, 1.5, 0.4)), tile: false };
    const rug = { ...piece("p-rug", [2, 0.02, 1], box(0, 0, 0, 2, 0.02, 1)), tile: false };
    const mop = piece("p-mop", [0.4, 1.2, 0.4], box(0, 0, 0, 0.4, 1.2, 0.4));
    expect(kitFacts([crate, sign, shelf, shelf2, rug, mop])).toEqual([]);
    // two surfaces of different heights share no module either
    expect(kitFacts([wall, piece("q-low", [2, 1, 0.5], box(0, 0, 0, 2, 1, 0.5)), band])).toEqual([]);
  });

  it("counts a piece a surface only when it chains: a leaf set in an opening, its ends like no neighbour's, is none", () => {
    // as tall as the walls and as thin as a run, but a thin leaf whose ends read nothing like a wall's end
    const leaf = piece("j-leaf", [2, 2, 0.5], box(0, 0.2, 0.2, 2, 1.8, 0.3));
    const k = oneKit([wall, short, leaf, band]);
    expect(k.surfaces.straight).toEqual(["a-wall", "a-wall-short"]);
    expect(k.joints.straight.find((f) => f.on === "j-leaf")).toBeUndefined();
    // a wall with nothing of its kit to meet end to end but the leaf forms no kit
    expect(kitFacts([wall, leaf, band])).toEqual([]);
  });

  it("lays each joint piece on the game's tile grid and says whether it still closes there", () => {
    // the band set flush with one face sits on the grid: laid where measured, the same gap
    const b = oneKit([wall, short, band]).joints.straight.find(
      (f) => f.on === "a-wall" && f.piece === "b-band",
    );
    expect(b?.offset).toEqual(b?.measured);
    expect(b?.gap).toBe(b?.measuredGap);
    // a cap set on the grid closes the end where the table says
    const cap = oneKit([wall, short, post]).joints.end.find((f) => f.on === "a-wall" && f.end === "E");
    expect(cap?.gap).toBe(0);
    expect(cap?.offset).toEqual(cap?.measured);
    // a band drawn 0.1 above its collider's bottom (its collider's bottom 1.9 over the wall's): of the grid points
    // either side, 2.0 would leave a 0.1 slit under it, so it is laid at 1.75, sunk 0.15 into the top (its drawn ends
    // and its face set in and out of the wall's, so none of its faces lies in a face of the wall)
    const raised = piece("l-raised", [2, 0.5, 1], box(0.05, 0.1, -0.05, 1.95, 0.5, 1));
    const up = oneKit([wall, short, raised]).joints.straight.find((f) => f.on === "a-wall");
    expect(up?.measured[1]).toBeCloseTo(1.9, 3);
    expect(up?.offset[1]).toBeCloseTo(1.75, 3);
    // the same band with its ends and face in the wall's: sunk, its faces would lie in the wall's over 0.15 of their
    // height and flicker (KIT.flicker), and raised it leaves a slit: no fit
    const flush = piece("l-flush", [2, 0.5, 1], box(0, 0.1, 0, 2, 0.5, 1));
    expect(oneKit([wall, short, flush]).joints.straight.find((f) => f.on === "a-wall")).toBeUndefined();
    // drawn 0.06 below it (2.06 over the wall): laid at 2.0, sunk 0.06 into the top
    const low = piece("m-low", [2, 0.5, 1], box(0.05, -0.06, -0.05, 1.95, 0.5, 1));
    const down = oneKit([wall, short, low]).joints.straight.find((f) => f.on === "a-wall");
    expect(down?.offset[1]).toBeCloseTo(2, 3);
    // a band drawn 0.3 above its collider's bottom, only 0.2 of it showing: sunk 0.2 is past half of it, raised 0.05 a
    // slit; no grid point closes, it is no fit
    const thin = piece("p-thin", [2, 0.5, 1], box(0, 0.3, 0, 2, 0.5, 1));
    expect(oneKit([wall, short, thin]).joints.straight).toEqual([]);
  });

  it("measures no course on a kit lower than its family's main kit, but does on a family of low walls only", () => {
    const rail = piece("r-rail", [2, 1, 0.5], box(0, 0, 0, 2, 1, 0.5));
    const railShort = piece("r-rail-short", [1, 1, 0.5], box(0, 0, 0, 1, 1, 0.5));
    const wall3 = piece("a-wall-3", [1, 2, 0.5], box(0, 0, 0, 1, 2, 0.5));
    const deck = piece("s-deck", [2, 0.4, 1], box(0, 0, 0, 2, 0.4, 1));
    const kits = kitFacts([wall, short, wall3, rail, railShort, band, deck]);
    const low = kits.find((k) => k.height < 1.5);
    const main = kits.find((k) => k.height > 1.5);
    expect(low?.low).toBe(true);
    expect(low?.joints.straight).toEqual([]);
    expect(main?.low).toBe(false);
    expect(main?.joints.straight.length).toBeGreaterThan(0);
    // the same rails with no taller kit beside them: their own main kit, a coping course measured
    expect(oneKit([rail, railShort, deck]).joints.straight.length).toBeGreaterThan(0);
  });

  it("tells a kit of leaves (thin, set in an opening) from a kit of walls", () => {
    expect(oneKit([wall, short, band]).leaf).toBe(false);
    const leafA = piece("n-leaf", [2, 2, 0.5], box(0, 0, 0.2, 2, 2, 0.3));
    const leafB = piece("o-leaf-short", [1, 2, 0.5], box(0, 0, 0.2, 1, 2, 0.3));
    expect(oneKit([leafA, leafB]).leaf).toBe(true);
  });

  it("finds the module's common extents", () => {
    expect(common([2.01, 2.02, 0.5, 0.51, 0.49, 1.3])).toEqual([0.5, 2.02]);
    // the kit's own pieces: its surfaces and the pieces that close its joints (a value needs two of them, or one joint
    // piece closing the joints of two surfaces: the band on both walls is the kit's 0.5 course over its 2)
    const kit = oneKit([wall, short, band, post, shy]);
    expect(new Set(kit.joints.straight.filter((f) => f.piece === "b-band").map((f) => f.on)).size).toBe(2);
    expect(kit.module.heights).toEqual([2, 0.5]);
  });
});
