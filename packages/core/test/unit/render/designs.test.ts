/**
 * The plan's own designs on the 2D map (render/display/designs.ts): each placement is drawn where its pieces really
 * are, what people meet on foot solid and what is over their heads dashed; what sits on a roof is not drawn.
 */
import { describe, expect, it } from "vitest";
import type { AssemblyPart, AssemblyPiece, MapPlan, StampRef, Structure } from "../../../src/contracts/plan";
import type { DisplayItem } from "../../../src/contracts/resolved";
import { bundledPalettes } from "../../../src/palette";
import { buildPlanDisplayList } from "../../../src/render";
import { resolvePlan } from "../../../src/resolve";

const piece = (n: number, name: string, x: number, y: number, z: number): AssemblyPiece => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  name,
  kind: "prop",
  size: { x, y, z },
  originAt: "center",
  boundsCenter: { x: 0, y: y / 2, z: 0 },
});
const PIECES = {
  leg: piece(1, "leg", 1, 3, 1),
  beam: piece(2, "beam", 9, 0.5, 1),
  slab: piece(3, "slab", 4, 0.5, 3),
  pole: piece(4, "pole", 0.1, 4, 0.1),
};
const DESIGNS: Record<string, AssemblyPart[]> = {
  gantry: [
    { piece: "leg", at: [-4, 0, 0] },
    { piece: "leg", at: [4, 0, 0] },
    { piece: "beam", at: [0, 3, 0] },
  ],
  raft: [{ piece: "slab", at: [0, 0, 0] }],
  flagpole: [
    { piece: "pole", at: [0, 0, 0] },
    { piece: "leg", at: [0, 4, 0] },
  ],
  lamp: [{ piece: "pole", at: [0, 0, 0] }],
};

/** A yard of open grass, 20 by 14, with these placements. */
function yard(stamps: Array<Partial<StampRef>>, structures: Structure[] = []): MapPlan {
  return {
    schema: "slabyrinth/plan@1",
    generator: 9,
    id: "7f0d3a52-6c1e-4b7a-9d35-1e8a4c2b9f60",
    title: "Yard",
    summary: "Designs on open ground.",
    kind: "outdoor",
    seed: 3,
    theme: "wood_town",
    levels: [
      {
        id: "yard",
        name: "Yard",
        elevation: 0,
        bounds: { x: 0, y: 0, w: 20, h: 14 },
        base: { type: "ground", material: "grass" },
        areas: [],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
        structures,
        stamps: stamps.map((s, i) => ({ id: `s${i}`, at: [10, 6], rot: 0, ...s })),
      },
    ],
    links: [],
    assemblies: Object.entries(DESIGNS).map(([id, parts]) => ({
      id,
      name: id,
      pieces: Object.fromEntries(Object.entries(PIECES).map(([k, p]) => [k, p.id])),
      parts,
    })),
    pieces: Object.fromEntries(Object.values(PIECES).map((p) => [p.id, p])),
  } as unknown as MapPlan;
}

/** What is drawn of placement `id`, by style: the box of each ring as [x0, y0, x1, y1], sorted. */
function drawn(plan: MapPlan, id = "s0"): Record<string, number[][]> {
  const list = buildPlanDisplayList(resolvePlan(plan, bundledPalettes()), "yard");
  const boxOf = (ring: number[]): number[] => {
    const xs = ring.filter((_, i) => i % 2 === 0);
    const ys = ring.filter((_, i) => i % 2 === 1);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const boxes = (it: DisplayItem): number[][] =>
    (it.geom?.rings ?? []).map(boxOf).sort((p, q) => (p[0] ?? 0) - (q[0] ?? 0) || (p[1] ?? 0) - (q[1] ?? 0));
  return Object.fromEntries(
    (list?.items ?? []).filter((it) => it.ref === id).map((it) => [it.style, boxes(it)]),
  );
}

describe("a plan's own designs on the 2D map", () => {
  it("what people meet on foot is solid, the whole of it dashed where more hangs overhead", () => {
    expect(drawn(yard([{ assembly: "gantry" }]))).toEqual({
      "object-hull": [
        [6, 6, 7, 7],
        [14, 6, 15, 7],
      ],
      "object-overhead": [[6, 6, 15, 7]],
    });
  });

  it("turned and shifted as the build places it", () => {
    expect(drawn(yard([{ assembly: "gantry", rot: 90, shift: [0.5, 0] }]))).toEqual({
      "object-hull": [
        [10.5, 2, 11.5, 3],
        [10.5, 10, 11.5, 11],
      ],
      "object-overhead": [[10.5, 2, 11.5, 11]],
    });
  });

  it("a low thing is one solid outline; a post thinner than the raster still shows", () => {
    expect(drawn(yard([{ assembly: "raft" }]))).toEqual({ "object-hull": [[8.5, 5, 12.5, 8]] });
    expect(Object.keys(drawn(yard([{ assembly: "lamp" }])))).toEqual(["object-hull"]);
  });

  it("the part beyond the map's edge is cut off", () => {
    expect(drawn(yard([{ assembly: "raft", at: [0, 6] }]))).toEqual({ "object-hull": [[0, 5, 2.5, 8]] });
  });

  it("a thing hung in the open is dashed", () => {
    expect(drawn(yard([{ assembly: "raft", lift: 6 }]))).toEqual({ "object-overhead": [[8.5, 5, 12.5, 8]] });
  });

  it("a thing on a building's roof is not on the floor plan", () => {
    const house = {
      id: "house",
      kind: "building",
      wings: [{ x: 6, y: 3, w: 9, h: 7 }],
      storeys: [{}],
      roof: { type: "flat" },
      openings: [{ kind: "door", side: "S" }],
    } as unknown as Structure;
    expect(drawn(yard([{ assembly: "raft", lift: 6 }], [house]))).toEqual({});
  });

  it("less than a square of overhang is not worth a line", () => {
    expect(Object.keys(drawn(yard([{ assembly: "flagpole" }])))).toEqual(["object-hull"]);
  });
});
