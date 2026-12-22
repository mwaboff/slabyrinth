/** Lighter copies of a shape: fewer triangles, the same outline and colours, no corner moved by more than a cell. */
import { describe, expect, it } from "vitest";
import type { MeshGeometry } from "../sceneSource";
import { LOD_CELLS, ShapeTable, shapeLevels, simplifyMesh } from "./simplify";

/** A ball of radius `r` round (r, r, r), each corner coloured by its height. */
function ball(rings: number, r = 0.5): MeshGeometry {
  const positions: number[] = [];
  const colour: number[] = [];
  const indices: number[] = [];
  const row = rings * 2 + 1;
  for (let i = 0; i <= rings; i++)
    for (let j = 0; j < row; j++) {
      const up = (Math.PI * i) / rings;
      const round = (2 * Math.PI * j) / (row - 1);
      const y = r - r * Math.cos(up);
      positions.push(r + r * Math.sin(up) * Math.cos(round), y, r + r * Math.sin(up) * Math.sin(round));
      colour.push(Math.round((y / (2 * r)) * 255), 10, 20, 255);
      if (i < rings && j < row - 1) {
        const a = i * row + j;
        indices.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
  return {
    key: "ball",
    positions: Float32Array.from(positions),
    indices: Uint16Array.from(indices),
    colour: Uint8Array.from(colour),
  };
}

const extent = (g: MeshGeometry): number[] =>
  [0, 1, 2].flatMap((k) => {
    const v = [...g.positions].filter((_, i) => i % 3 === k);
    return [Math.min(...v), Math.max(...v)];
  });

describe("lighter copies of a shape", () => {
  it("are lighter the coarser they are, and keep the shape's extent and, about, its colours", () => {
    const shape = ball(16);
    let before = shape.indices.length;
    for (const cell of LOD_CELLS) {
      const copy = simplifyMesh(shape, cell);
      expect(copy.indices.length).toBeGreaterThan(0);
      expect(copy.indices.length).toBeLessThanOrEqual(before);
      before = copy.indices.length;
      expect(extent(copy)).toEqual(extent(shape));
      const n = copy.positions.length / 3;
      expect(Math.max(...copy.indices)).toBeLessThan(n);
      // the ball's red is its height: a copy's corner has the red of a height at most a cell away
      expect(copy.colour).toHaveLength(n * 4);
      for (let i = 0; i < n; i++) {
        const [red = 0, green, blue, opacity] = (copy.colour ?? []).slice(i * 4, i * 4 + 4);
        expect(Math.abs(red / 255 - (copy.positions[i * 3 + 1] ?? 0))).toBeLessThanOrEqual(cell);
        expect([green, blue, opacity]).toEqual([10, 20, 255]);
      }
    }
    expect(before).toBeLessThan(shape.indices.length / 10);
  });

  it("a corner whose colour is not known neither dims nor thins the others of its cell", () => {
    const flat: MeshGeometry = {
      key: "flat",
      positions: Float32Array.from([0, 0, 0, 0.1, 0, 0, 2, 0, 0, 2, 0, 2]),
      indices: Uint16Array.from([0, 2, 3, 1, 2, 3]),
      colour: Uint8Array.from([200, 100, 50, 255, 9, 9, 9, 0, 0, 0, 0, 0, 80, 80, 80, 128]),
    };
    const copy = simplifyMesh(flat, 1);
    const at = [...copy.positions].findIndex((v, i) => i % 3 === 0 && v === 0) / 3;
    expect([...(copy.colour ?? [])].slice(at * 4, at * 4 + 4)).toEqual([200, 100, 50, 255]);
    // one with no known corner stays unknown: drawn in the colour of its kind
    expect([...(copy.colour ?? [])].filter((_, i) => i % 4 === 3).sort()).toEqual([0, 128, 255]);
  });

  it("a cobbled tile keeps its outline and both its sides, and its top stays level", () => {
    // a 1 x 0.1 x 1 slab cut into 8 x 8 squares, every other corner of its top a groove
    const positions: number[] = [];
    const indices: number[] = [];
    for (const y of [0, 0.1])
      for (let z = 0; z <= 8; z++)
        for (let x = 0; x <= 8; x++) positions.push(x / 8, y > 0 && (x + z) % 2 === 1 ? 0.07 : y, z / 8);
    for (const side of [0, 81])
      for (let z = 0; z < 8; z++)
        for (let x = 0; x < 8; x++) {
          const a = side + z * 9 + x;
          indices.push(a, a + 1, a + 9, a + 1, a + 10, a + 9);
        }
    const tile = {
      key: "tile",
      positions: Float32Array.from(positions),
      indices: Uint16Array.from(indices),
    };
    for (const cell of LOD_CELLS) expect(extent(simplifyMesh(tile, cell))).toEqual(extent(tile));
    for (const cell of LOD_CELLS.slice(1)) {
      const heights = [...simplifyMesh(tile, cell).positions].filter((_, i) => i % 3 === 1);
      expect(new Set(heights.map((y) => y.toFixed(3)))).toEqual(new Set(["0.000", "0.100"]));
    }
    expect(simplifyMesh(tile, 1).indices.length / 3).toBe(4);
  });

  it("a railing does not vanish far away: a copy that loses its posts is not made, nor a coarser one", () => {
    // two rows of thin square posts, 0.04 wide and 1 tall, each cut into 8 along its height
    const positions: number[] = [];
    const indices: number[] = [];
    const corners = [0, 0, 0.04, 0, 0.04, 0.04, 0, 0.04];
    for (let post = 0; post < 24; post++) {
      const x = (post % 12) / 6;
      const z = post < 12 ? 0 : 0.3;
      const first = positions.length / 3;
      for (let y = 0; y <= 8; y++)
        for (let i = 0; i < 4; i++)
          positions.push(x + (corners[i * 2] ?? 0), y / 8, z + (corners[i * 2 + 1] ?? 0));
      for (let y = 0; y < 8; y++)
        for (let i = 0; i < 4; i++) {
          const [a, b] = [first + y * 4 + i, first + y * 4 + ((i + 1) % 4)];
          indices.push(a, b, a + 4, b, b + 4, a + 4);
        }
    }
    const railing: MeshGeometry = {
      key: "railing",
      positions: Float32Array.from(positions),
      indices: Uint16Array.from(indices),
    };
    // seen from the front (x, y) or the side: how much its triangles cover, both faces counted
    const covers = (g: MeshGeometry): number => {
      let sum = 0;
      for (let t = 0; t < g.indices.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => {
          const i = (g.indices[t + k] ?? 0) * 3;
          return [g.positions[i] ?? 0, g.positions[i + 1] ?? 0, g.positions[i + 2] ?? 0];
        }) as [number[], number[], number[]];
        for (const k of [0, 2]) {
          const d = (p: number[], q: number): number => (p[q] ?? 0) - (a[q] ?? 0);
          sum += Math.abs(d(b, k) * d(c, 1) - d(b, 1) * d(c, k)) / 2;
        }
      }
      return sum;
    };
    const all = covers(railing);
    expect(covers(simplifyMesh(railing, 1))).toBeLessThan(all * 0.45);
    let drawn = railing;
    for (const level of shapeLevels(railing)) {
      drawn = level ?? drawn;
      expect(covers(drawn)).toBeGreaterThan(all * 0.45);
    }
    // one refused, so are the coarser ones: a coarse grid can hit the posts again by luck
    const levels = shapeLevels(railing);
    const last = levels.findLastIndex((l) => l !== null);
    expect(levels).toHaveLength(LOD_CELLS.length + 1);
    expect(levels.slice(last + 1).every((l) => l === null)).toBe(true);
    expect(last).toBeLessThan(LOD_CELLS.length);
  });

  it("a shape that is light already gets no copies: every level draws it", () => {
    const crate: MeshGeometry = {
      key: "crate",
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 1]),
      indices: Uint16Array.from([0, 1, 2, 0, 2, 3]),
    };
    const levels = shapeLevels(crate);
    expect(levels).toEqual([crate, null, null, null, null]);
    const table = new ShapeTable(3);
    const uploaded: number[] = [];
    table.set(1, levels, (handle) => uploaded.push(handle));
    expect(uploaded).toEqual([1]);
    for (let level = 0; level <= LOD_CELLS.length; level++) {
      expect(table.handle(level, 1)).toBe(1);
      expect(table.triangles(level, 1)).toBe(2);
    }
  });

  it("the table draws each level's own copy, and names every handle to free", () => {
    const table = new ShapeTable(3);
    const uploaded = new Map<number, number>();
    table.set(2, shapeLevels(ball(16)), (handle, g) => uploaded.set(handle, g.indices.length / 3));
    expect(uploaded.size).toBeGreaterThan(2);
    let before = Infinity;
    for (let level = 0; level <= LOD_CELLS.length; level++) {
      const tris = table.triangles(level, 2);
      expect(tris).toBe(uploaded.get(table.handle(level, 2)));
      expect(tris).toBeLessThanOrEqual(before);
      before = tris;
    }
    for (const handle of uploaded.keys()) expect(table.handlesOf(2)).toContain(handle);
  });
});
