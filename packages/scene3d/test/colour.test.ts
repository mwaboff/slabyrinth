/**
 * The colour view's readers and maths on hand-made data: the texture block decoders (BC1, BC3, BC4 and the plain
 * formats) against blocks with known colours, the UV-weighted average over a two-triangle mesh on a two-colour
 * texture, a whole synthetic textured prefab read from a bundle, the colour side file, the install source in colour
 * mode (and nothing written in the default mode), and the raster drawing a mesh's vertex colours only when asked.
 */
import { describe, expect, it } from "vitest";
import {
  boxMeshSource,
  decodeBC1Block,
  decodeBC4Block,
  decodeColourFile,
  decodeMip,
  deltaE,
  encodeColourFile,
  legible,
  linearToRgb,
  renderScene,
  rgbToLab,
  surfaceColour,
  toLinear,
  triangleMean,
  trueColourReport,
  type MeshColours,
  type Pixels,
  type Rgb,
  type Scene,
  type SceneInstance,
  type ShotSpec,
  type SurfaceInput,
} from "../src/index";
import { LoadedBundle, findPrefabRoot, prefabGeometry } from "../src/unity/prefab";
import { prefabColour } from "../src/unity/surface";
import { mipFor } from "../src/unity/texture";
import { serializedFile, texturedQuadPrefab, unityFsBundle } from "./synthetic/unity";

const texel = (out: Uint8Array, i: number): number[] => [...out.subarray(i * 4, i * 4 + 4)];

describe("texture block decoders", () => {
  it("BC1 four-colour block: end points and the two thirds between", () => {
    // c0 pure red (0xF800) > c1 pure blue (0x001F): four colours; texels 0..3 use indices 0, 1, 2, 3
    const block = Uint8Array.from([0x00, 0xf8, 0x1f, 0x00, 0b11100100, 0, 0, 0]);
    const out = new Uint8Array(64);
    decodeBC1Block(block, 0, out);
    expect(texel(out, 0)).toEqual([255, 0, 0, 255]);
    expect(texel(out, 1)).toEqual([0, 0, 255, 255]);
    expect(texel(out, 2)).toEqual([170, 0, 85, 255]);
    expect(texel(out, 3)).toEqual([85, 0, 170, 255]);
    expect(texel(out, 15)).toEqual([255, 0, 0, 255]);
  });

  it("BC1 three-colour block: the midpoint and transparent black", () => {
    // c0 blue (0x001F) <= c1 red (0xF800): index 2 is the mean, index 3 transparent black
    const block = Uint8Array.from([0x1f, 0x00, 0x00, 0xf8, 0b11100100, 0, 0, 0]);
    const out = new Uint8Array(64);
    decodeBC1Block(block, 0, out);
    expect(texel(out, 2)).toEqual([128, 0, 128, 255]);
    expect(texel(out, 3)).toEqual([0, 0, 0, 0]);
  });

  it("BC4 / BC3 alpha: eight-value and six-value palettes, 3-bit indices across the 48 bits", () => {
    const out = new Uint8Array(16);
    // a0 255 > a1 0: indices 0, 1, 2 for texels 0, 1, 2 (bits 0 | 1 << 3 | 2 << 6 = 0x88); texel 8 gets index 7 (hi word)
    decodeBC4Block(Uint8Array.from([255, 0, 0x88, 0, 0, 7, 0, 0]), 0, out, 0, 1);
    expect([...out.subarray(0, 3)]).toEqual([255, 0, 219]);
    expect(out[8]).toBe(Math.round((1 * 255 + 6 * 0) / 7));
    // a0 0 <= a1 255: six values, then 0 and 255; texel 0 index 6, texel 1 index 7, texel 2 index 2
    decodeBC4Block(Uint8Array.from([0, 255, 6 | (7 << 3) | ((2 & 3) << 6), 0, 0, 0, 0, 0]), 0, out, 0, 1);
    expect([...out.subarray(0, 3)]).toEqual([0, 255, 51]);
  });

  it("decodes a BC3 texture: colour from the BC1 half (always four colours), alpha from the BC4 half", () => {
    const block = Uint8Array.from([255, 0, 0, 0, 0, 0, 0, 0, 0x1f, 0x00, 0x00, 0xf8, 0, 0, 0, 0]);
    const px = decodeMip(
      { name: "t", format: 12, width: 4, height: 4, mipCount: 1, colorSpace: 1 },
      block,
      0,
    );
    // c0 (blue) <= c1 (red) would be three-colour in BC1, but BC3 forces four: index 0 is c0, fully opaque
    expect(texel(px.rgba, 0)).toEqual([0, 0, 255, 255]);
  });

  it("decodes plain formats and finds a mip level after the larger ones", () => {
    const argb = decodeMip(
      { name: "t", format: 5, width: 1, height: 1, mipCount: 1, colorSpace: 1 },
      Uint8Array.from([7, 10, 20, 30]),
      0,
    );
    expect(texel(argb.rgba, 0)).toEqual([10, 20, 30, 7]);
    const rgb = decodeMip(
      { name: "t", format: 3, width: 1, height: 1, mipCount: 1, colorSpace: 1 },
      Uint8Array.from([1, 2, 3]),
      0,
    );
    expect(texel(rgb.rgba, 0)).toEqual([1, 2, 3, 255]);
    // 4x4 RGBA32 then its 2x2 mip (64 bytes in), then 1x1
    const img = new Uint8Array(64 + 16 + 4);
    img.set([9, 8, 7, 6], 64);
    const info = { name: "t", format: 4, width: 4, height: 4, mipCount: 3, colorSpace: 1 };
    const m1 = decodeMip(info, img, 1);
    expect([m1.width, m1.height]).toEqual([2, 2]);
    expect(texel(m1.rgba, 0)).toEqual([9, 8, 7, 6]);
    expect(mipFor(info, 2)).toBe(1);
    expect(mipFor(info, 64)).toBe(0);
  });

  it("refuses formats it does not decode, and mips the image does not hold", () => {
    expect(() =>
      decodeMip(
        { name: "t", format: 28, width: 4, height: 4, mipCount: 1, colorSpace: 1 },
        new Uint8Array(8),
        0,
      ),
    ).toThrow(/crunched/);
    expect(() =>
      decodeMip(
        { name: "t", format: 10, width: 8, height: 8, mipCount: 1, colorSpace: 1 },
        new Uint8Array(8),
        0,
      ),
    ).toThrow();
  });
});

describe("colour arithmetic", () => {
  it("Lab: white is L 100, ΔE is 0 for the same colour and large between red and green", () => {
    expect(rgbToLab([255, 255, 255])[0]).toBeCloseTo(100, 1);
    expect(deltaE([10, 20, 30], [10, 20, 30])).toBe(0);
    expect(deltaE([255, 0, 0], [0, 255, 0])).toBeGreaterThan(100);
    expect(linearToRgb(toLinear(200), toLinear(100), toLinear(0))).toEqual([200, 100, 0]);
  });

  it("legible lifts black to the floor and barely moves light colours", () => {
    expect(rgbToLab(legible([0, 0, 0]))[0]).toBeGreaterThan(20);
    expect(deltaE(legible([230, 220, 200]), [230, 220, 200])).toBeLessThan(4);
  });
});

/** A W x H RGBA texture from rows of sRGB colours (row 0 at v = 0). */
function texture(rows: Rgb[][]): Pixels {
  const H = rows.length;
  const W = rows[0]?.length ?? 0;
  const rgba = new Uint8Array(W * H * 4);
  rows.forEach((row, y) => {
    row.forEach((c, x) => {
      rgba.set([...c, 255], (y * W + x) * 4);
    });
  });
  return { width: W, height: H, rgba };
}

const RED: Rgb = [255, 0, 0];
const BLUE: Rgb = [0, 0, 255];
const lin = (c: Rgb): [number, number, number] => [toLinear(c[0]), toLinear(c[1]), toLinear(c[2])];

describe("the UV-weighted average", () => {
  // a 2x2 texture: left column red, right column blue
  const px = texture([
    [RED, BLUE],
    [RED, BLUE],
  ]);
  const wrap = { clampU: true, clampV: true };
  const mean = lin([128, 0, 128]);

  it("a UV triangle over the left half averages only the red texels", () => {
    const c = triangleMean(px, [0, 0.5, 0], [0, 0, 1], wrap, null, mean);
    expect(c && linearToRgb(...c)).toEqual(RED);
  });

  it("a triangle covering no texel centre takes the texel under its centroid", () => {
    const c = triangleMean(px, [0.8, 0.85, 0.8], [0.1, 0.1, 0.15], wrap, null, mean);
    expect(c && linearToRgb(...c)).toEqual(BLUE);
  });

  it("repeats UVs past 1 unless the texture clamps", () => {
    const c = triangleMean(
      px,
      [1.05, 1.45, 1.05],
      [0.05, 0.05, 0.95],
      { clampU: false, clampV: false },
      null,
      mean,
    );
    expect(c && linearToRgb(...c)).toEqual(RED);
  });

  it("weights each triangle by its 3D area: two triangles over two colours", () => {
    // triangle A (area 0.5) maps onto red, triangle B (area 1.5) onto blue; they share vertices 0 and 2
    const input: SurfaceInput = {
      positions: [0, 0, 0, 1, 0, 0, 0, 0, 1, 4, 0, 0],
      uv: Float32Array.from([0.1, 0.1, 0.4, 0.1, 0.1, 0.9, 0.9, 0.5]),
      submeshes: [
        {
          triangles: Uint32Array.from([0, 1, 2]),
          material: "a",
          texture: "t",
          format: 4,
          look: {
            kind: "texture",
            family: "albedo",
            alpha: 1,
            px,
            wrap,
            mean,
            albedo: {
              texture: 1n,
              external: false,
              scale: [1, 1],
              offset: [0, 0],
              tint: [1, 1, 1],
              cutoff: null,
            },
          },
        },
        {
          triangles: Uint32Array.from([1, 3, 2]),
          material: "b",
          texture: "t",
          format: 4,
          look: {
            kind: "texture",
            family: "albedo",
            alpha: 1,
            px,
            wrap,
            mean,
            albedo: {
              texture: 1n,
              external: false,
              scale: [1, 1],
              offset: [0.5, 0],
              tint: [1, 1, 1],
              cutoff: null,
            },
          },
        },
      ],
    };
    const c = surfaceColour([input]);
    expect(c.submeshes.map((s) => s.rgb)).toEqual([RED, BLUE]);
    expect(c.submeshes.map((s) => s.area)).toEqual([0.5, 1.5]);
    expect(c.area).toBeCloseTo(2);
    // the whole: (0.5 red + 1.5 blue) / 2 in linear light
    expect(c.rgb).toEqual(linearToRgb(0.25, 0, 0.75));
    // vertex 0 touches only A (red); vertex 3 only B (blue); vertex 1 both, by area
    expect([...c.vertexRgb.subarray(0, 3)]).toEqual(RED);
    expect([...c.vertexRgb.subarray(9, 12)]).toEqual(BLUE);
    expect([...c.vertexRgb.subarray(3, 6)]).toEqual(linearToRgb(0.25, 0, 0.75));
    expect([...c.submeshRgb.subarray(9, 12)]).toEqual(BLUE);
  });

  it("leaves out texels the material cuts (alpha test)", () => {
    const cut = texture([[RED, BLUE]]);
    cut.rgba[3] = 0; // the red texel is transparent
    const c = triangleMean(cut, [0, 2, 0], [0, 0, 2], wrap, 0.5, mean);
    expect(c && linearToRgb(...c)).toEqual(BLUE);
  });
});

describe("a textured prefab read from a bundle", () => {
  const bundle = (): LoadedBundle =>
    new LoadedBundle(
      unityFsBundle([
        {
          path: "CAB-1",
          data: serializedFile(
            texturedQuadPrefab("quad", {
              left: [200, 40, 40],
              right: [40, 40, 200],
              tint: [0, 1, 0],
              texturedColor: [0.475, 0.031, 0.89],
            }),
          ),
        },
      ]),
    );

  it("colours each sub-mesh from its material: the texture under its UVs (untinted), else the tint", () => {
    const lb = bundle();
    const root = findPrefabRoot(lb, "quad");
    expect(root).toBeDefined();
    const c = prefabColour(lb, root ?? 0n);
    expect(c.submeshes.map((s) => [s.material, s.family, s.rgb])).toEqual([
      ["mat_textured", "albedo", [200, 40, 40]],
      ["mat_plain", "tint", [0, 255, 0]],
    ]);
    // the vertices follow prefabGeometry's order and count
    expect(c.vertexRgb.length).toBe(prefabGeometry(lb, root ?? 0n).positions.length);
    expect(c.area).toBeCloseTo(1);
  });
});

describe("the colour side file", () => {
  const colours: MeshColours = {
    vertex: Uint8Array.from([1, 2, 3, 4, 5, 6]),
    submesh: Uint8Array.from([7, 8, 9, 7, 8, 9]),
    alpha: Uint8Array.from([255, 140]),
    fallback: Uint8Array.from([0, 1]),
    rgb: [10, 11, 12],
    area: 2.5,
    fallbackArea: 0.5,
  };

  it("round-trips, and is a miss for another key, version or vertex count", () => {
    const f = encodeColourFile(colours, "key-1");
    expect(decodeColourFile(f, "key-1", 2)).toEqual(colours);
    expect(decodeColourFile(f, "key-2", 2)).toBeNull();
    expect(decodeColourFile(f, "key-1", 3)).toBeNull();
    const old = f.slice();
    old[4] = 99;
    expect(decodeColourFile(old, "key-1", 2)).toBeNull();
    expect(decodeColourFile(f.subarray(0, 20), "key-1", 2)).toBeNull();
  });
});

describe("the raster in the two colour modes", () => {
  // one flat quad facing up, its four vertices coloured red, red, blue, blue
  const quad = {
    positions: Float32Array.from([0, 0, 0, 4, 0, 0, 4, 0, 4, 0, 0, 4]),
    indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
    colours: {
      vertex: Uint8Array.from([255, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 255]),
      submesh: Uint8Array.from([0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0]),
      alpha: new Uint8Array(4).fill(255),
      fallback: new Uint8Array(4),
      rgb: [128, 0, 128] as Rgb,
      area: 16,
      fallbackArea: 0,
    },
  };
  const inst: SceneInstance = {
    uuid: "q",
    name: "q",
    meshKey: "q",
    rotDeg: 0,
    at: { x: 0, y: 0, z: 0 },
    aabb: { min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 0, z: 4 } },
    colourClass: "floor",
    colour: [200, 200, 200],
    levelId: "l",
    levelIndex: 0,
    layer: "site",
    role: null,
    elementId: null,
    cell: null,
    stand: "mesh",
  };
  const scene = (o: Partial<Scene>): Scene => ({
    origin: "slab",
    instances: [inst],
    meshes: new Map([["q", quad]]),
    levels: [],
    bounds: inst.aabb,
    fallbacks: [],
    meshSource: "test",
    ...o,
  });
  const shot: Pick<ShotSpec, "camera" | "cutaway" | "width" | "height"> = {
    camera: {
      projection: "ortho",
      eye: { x: 2, y: 10, z: 2.001 },
      target: { x: 2, y: 0, z: 2 },
      fovDeg: 45,
      halfHeight: 3,
    },
    cutaway: {},
    width: 64,
    height: 64,
  };
  const at = (img: { rgba: Uint8Array; width: number }, x: number, y: number): number[] => [
    ...img.rgba.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 3),
  ];

  it("kind mode draws the instance colour even when the mesh carries colours (unchanged pictures)", () => {
    const img = renderScene(scene({}), shot);
    const c = at(img, 32, 32);
    expect(c[0]).toBe(c[1]);
    expect(c[1]).toBe(c[2]);
  });

  it("true mode interpolates the vertex colours (red one side, blue the other)", () => {
    const img = renderScene(scene({ colourMode: "true" }), shot);
    const seen = new Set<string>();
    for (const [x, y] of [
      [12, 32],
      [52, 32],
      [32, 12],
      [32, 52],
    ] as const) {
      const c = at(img, x, y);
      seen.add((c[0] ?? 0) > (c[2] ?? 0) ? "red" : "blue");
    }
    expect(seen).toEqual(new Set(["red", "blue"]));
  });

  it("true mode per sub-mesh draws the sub-mesh colours (green here)", () => {
    const img = renderScene(scene({ colourMode: "true", surfaceDetail: "submesh" }), shot);
    const c = at(img, 32, 32);
    expect(c[1]).toBeGreaterThan((c[0] ?? 0) + 50);
  });

  it("a scene built in true mode without colours draws every piece in its by-kind colour, counted", async () => {
    const { assembleScene, pieceLookup } = await import("../src/index");
    const s = await assembleScene(
      "slab",
      [
        {
          uuid: "x",
          stored: { x: 0, y: 0, z: 0 },
          rotDeg: 0,
          levelId: "slab",
          layer: "site",
          role: null,
          elementId: null,
          cell: null,
          material: null,
          geom: { size: { x: 1, y: 1, z: 1 }, originAt: "center", boundsCenter: { x: 0, y: 0.5, z: 0 } },
          name: "x",
        },
      ],
      [{ id: "slab", name: "Slab" }],
      pieceLookup({}, null),
      boxMeshSource(),
      { colour: "true" },
    );
    expect(s.colourMode).toBe("true");
    expect(s.instances[0]?.colour).toEqual(s.instances[0]?.kindColour);
    expect(s.instances[0]?.fallbackShare).toBe(1);
    expect(trueColourReport(s)).toMatchObject({ pieces: 1, fallbackPieces: 1, wholeFallbackPieces: 1 });
  });
});
