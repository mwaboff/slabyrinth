/**
 * The support check's reading of what stands under part of a piece (checks/support.ts), on compound meshes: a piece
 * rests on what stands under it set in from its feet only where its own underside meets that thing's surface, over a
 * plan overlap of more than a touch. So a beam on narrower posts rests, while a table lifted off the floor over a crate
 * it does not reach, and an arch floating over a block in its opening, still float.
 */
import { describe, expect, it } from "vitest";
import { runChecks, type MeshData } from "../src/index";
import { box, planOf, sceneOf, type Piece } from "./jointScene";

/** One mesh of several (a table: its top and four legs). */
function merged(...parts: MeshData[]): MeshData {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const m of parts) {
    const base = positions.length / 3;
    positions.push(...m.positions);
    for (const k of m.indices) indices.push(k + base);
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

const floor: Piece = { name: "floor", mesh: box(-1, 0, -1, 5, 0.5, 4), at: [0, 0, 0], role: "floor" };

/** A table 3 x 2 with corner legs 0.15 across, its top 0.1 thick at 1, its feet at `lift` over the floor. */
const table = (lift: number): Piece => ({
  name: "table",
  mesh: merged(
    box(0, 0.9, 0, 3, 1, 2),
    box(0, 0, 0, 0.15, 0.9, 0.15),
    box(2.85, 0, 0, 3, 0.9, 0.15),
    box(0, 0, 1.85, 0.15, 0.9, 2),
    box(2.85, 0, 1.85, 3, 0.9, 2),
  ),
  at: [0, 0.5 + lift, 0],
});

/** An arch 3 wide and 2 tall, its opening 1 wide and 1.4 tall, its feet at `lift` over the floor. */
const arch = (lift: number): Piece => ({
  name: "arch",
  mesh: merged(box(0, 0, 0, 1, 2, 1), box(2, 0, 0, 3, 2, 1), box(1, 1.4, 0, 2, 2, 1)),
  at: [0, 0.5 + lift, 0],
});

const floating = (pieces: Piece[]): Array<{ names: string[]; gap: number | undefined }> =>
  runChecks(sceneOf(pieces), planOf())
    .findings.filter((f) => f.code === "floating")
    .map((f) => ({ names: f.pieces.map((p) => p.name), gap: f.measure["gap"] }));

describe("what stands under part of a piece carries it only where its own underside meets it", () => {
  it("a table lifted 0.2 off the floor over a crate under one end that it does not reach still floats", () => {
    const crate: Piece = { name: "crate", mesh: box(2.2, 0, 0.5, 2.8, 0.5, 1.5), at: [0, 0.5, 0] };
    const f = floating([floor, table(0.2), crate]);
    expect(f.map((x) => x.names)).toEqual([["table"]]);
    expect(f[0]?.gap).toBeCloseTo(0.2, 2);
  });

  it("an arch floating 0.3 over a block in its opening, touching nothing, still floats", () => {
    // (to one side of the opening: not under the arch's centre line, which carries what runs up through it)
    const block: Piece = { name: "block", mesh: box(1.05, 0, 0.2, 1.35, 0.6, 0.8), at: [0, 0.5, 0] };
    const f = floating([floor, arch(0.3), block]);
    expect(f.map((x) => x.names)).toEqual([["arch"]]);
    expect(f[0]?.gap).toBeCloseTo(0.3, 2);
  });

  it("the same table and arch on the floor stand", () => {
    const crate: Piece = { name: "crate", mesh: box(2.2, 0, 0.5, 2.8, 0.5, 1.5), at: [0, 0.5, 0] };
    expect(floating([floor, table(0), crate])).toEqual([]);
    expect(floating([floor, arch(0)])).toEqual([]);
  });
});
