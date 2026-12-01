/**
 * The colour view's material families on hand-made materials (albedo, tint, water, glass, ice, triplanar, emissive,
 * fire, fallback), what each gives a surface, see-through water and fallback surfaces in the raster, the fallback
 * report, the colour file's key following its recipe, and the readers' containment: a malformed texture costs only its
 * own sub-mesh (and is not decoded twice), UVs in a second stream as half floats, bad UVs, block images whose sides are
 * not a multiple of 4.
 */
import { describe, expect, it } from "vitest";
import {
  COLOUR_RECIPE,
  classifyMaterial,
  colourKey,
  decodeMip,
  linearToRgb,
  renderScene,
  surfaceColour,
  toLinear,
  triangleMean,
  trueColourReport,
  type Rgb,
  type Scene,
  type SceneInstance,
  type ShotSpec,
} from "../src/index";
import { LoadedBundle, findPrefabRoot, meshSurface } from "../src/unity/prefab";
import { bundleTexture, prefabColour } from "../src/unity/surface";
import type { Obj } from "../src/unity/serialized";
import { serializedFile, texturedQuadPrefab, unityFsBundle } from "./synthetic/unity";

type C3 = [number, number, number];

/** A material object as the type-tree reader gives it. */
function material(o: {
  tex?: Record<string, bigint | { id: bigint; external: true }>;
  colours?: Record<string, C3>;
  floats?: Record<string, number>;
  keywords?: string[];
}): Obj {
  return {
    m_Name: "m",
    m_ValidKeywords: o.keywords ?? [],
    m_SavedProperties: {
      m_TexEnvs: Object.entries(o.tex ?? {}).map(([first, t]) => ({
        first,
        second: {
          m_Texture: typeof t === "bigint" ? { m_FileID: 0, m_PathID: t } : { m_FileID: 1, m_PathID: t.id },
          m_Scale: { x: 1, y: 1 },
          m_Offset: { x: 0, y: 0 },
        },
      })),
      m_Floats: Object.entries(o.floats ?? {}).map(([first, second]) => ({ first, second })),
      m_Colors: Object.entries(o.colours ?? {}).map(([first, c]) => ({
        first,
        second: { r: c[0], g: c[1], b: c[2], a: 1 },
      })),
    },
  };
}

/** A material colour (sRGB 0..1) in linear light, as the reader's float32 table gives it. */
const lin = (c: C3): C3 => c.map((v) => Math.fround(toLinear(Math.round(v * 255)))) as C3;

describe("material families", () => {
  const PLACABLE = "Taleweaver/PlacableShader";

  it("albedo: a texture under any shader that is not water, glass, triplanar or emissive", () => {
    const c = classifyMaterial(
      material({ tex: { _MainTex: 5n }, colours: { _Color: [0.475, 0.031, 0.89] } }),
      PLACABLE,
    );
    expect(c).toMatchObject({ family: "albedo", source: "texture" });
  });

  it("tint: no texture under a Unity built-in shader (which applies _Color)", () => {
    const c = classifyMaterial(material({ colours: { _Color: [0.2, 0.4, 0.6] } }), "Standard");
    expect(c).toEqual({ family: "tint", source: "flat", colour: lin([0.2, 0.4, 0.6]), alpha: 1 });
  });

  it("fallback: no texture under the game's own shader (its _Color is not applied)", () => {
    const c = classifyMaterial(material({ colours: { _Color: [0.2, 0.4, 0.6] } }), PLACABLE);
    expect(c).toMatchObject({ family: "fallback" });
  });

  it("water: the deep colour first, see-through; a water shader with no colour is a fallback", () => {
    const m = material({
      tex: { _Triplanar: 3n },
      colours: { _Color: [0.8, 0.8, 0.8], _DepthColor: [0.125, 0.3, 0.3], _WaterTint: [0.6, 0.7, 0.8] },
    });
    expect(classifyMaterial(m, "Taleweaver/WaterBlock")).toEqual({
      family: "water",
      source: "flat",
      colour: lin([0.125, 0.3, 0.3]),
      alpha: COLOUR_RECIPE.alpha.water,
    });
    const shallow = material({ colours: { _DepthColor: [0, 0, 0], _UnderWaterColor: [0.1, 0.5, 0.6] } });
    expect(classifyMaterial(shallow, "Taleweaver/WaterObject")).toMatchObject({
      colour: lin([0.1, 0.5, 0.6]),
    });
    expect(classifyMaterial(material({}), "Taleweaver/WaterObject")).toMatchObject({ family: "fallback" });
  });

  it("glass and ice: their tint (ice: its internal colour), see-through", () => {
    const glass = classifyMaterial(
      material({ tex: { _MainTex: 4n }, colours: { _Color: [0.1, 0.4, 0.7] } }),
      "Taleweaver/PlacableGlassShader",
    );
    expect(glass).toMatchObject({
      family: "glass",
      colour: lin([0.1, 0.4, 0.7]),
      alpha: COLOUR_RECIPE.alpha.glass,
    });
    const ice = classifyMaterial(
      material({ colours: { _Color: [0.5, 0.5, 0.5], _InternalColor: [0.07, 0.25, 0.36] } }),
      "Taleweaver/IceObject",
    );
    expect(ice).toMatchObject({ family: "glass", colour: lin([0.07, 0.25, 0.36]) });
  });

  it("triplanar: a world-mapped top texture beside the UV-mapped side texture", () => {
    const c = classifyMaterial(
      material({ tex: { _MainTex: 2n, _Top_BC: 9n } }),
      "Taleweaver/TilingGroundShader",
    );
    expect(c).toMatchObject({ family: "triplanar", source: "triplanar", top: 9n });
  });

  it("emissive: its texture when it has one, else its tint or emission (HDR scaled into range)", () => {
    expect(
      classifyMaterial(material({ tex: { _MainTex: 2n } }), "Taleweaver/PlacableGlowShaderMasked"),
    ).toMatchObject({
      family: "emissive",
      source: "texture",
    });
    const splat = classifyMaterial(
      material({ tex: { _Plastic: 7n }, colours: { _Color: [1, 1, 1], _Tint: [0.93, 0.56, 0.76] } }),
      "Taleweaver/PlacablePlasticShader",
    );
    expect(splat).toMatchObject({ family: "emissive", colour: lin([0.93, 0.56, 0.76]) });
    const fire = classifyMaterial(
      material({ tex: { _MainTex: 2n }, colours: { _Emissive: [0, 0, 0], _Tint: [4, 2, 1] } }),
      "Taleweaver/PlacableFireShader",
    );
    // a fire shader takes its colour, not its texture; the HDR (4, 2, 1) is scaled to (1, 0.5, 0.25)
    expect(fire).toMatchObject({ family: "emissive", source: "flat", colour: lin([1, 0.5, 0.25]) });
  });

  it("fallback: an albedo texture in another bundle", () => {
    const c = classifyMaterial(material({ tex: { _MainTex: { id: 5n, external: true } } }), PLACABLE);
    expect(c).toMatchObject({ family: "fallback", reason: "albedo texture in another bundle" });
  });
});

describe("families in the surface colours", () => {
  const quad = [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1];
  // triangle A (0, 1, 2) lies flat (up-facing); triangle B (0, 3, 4) stands up (a wall)

  it("a fallback sub-mesh is counted, flagged per vertex and left out of the piece's colour", () => {
    const c = surfaceColour([
      {
        positions: quad,
        uv: null,
        submeshes: [
          {
            triangles: Uint32Array.from([0, 1, 2]),
            material: "a",
            texture: null,
            format: null,
            look: { kind: "flat", family: "tint", colour: [0, 1, 0], alpha: 1 },
          },
          {
            triangles: Uint32Array.from([0, 3, 4]),
            material: "b",
            texture: null,
            format: null,
            look: { kind: "fallback", reason: "test" },
          },
        ],
      },
    ]);
    expect(c.rgb).toEqual([0, 255, 0]);
    expect(c.area).toBeCloseTo(0.5);
    expect(c.fallbackArea).toBeCloseTo(0.5);
    // vertex 0 meets a known triangle: not a fallback; vertices 3 and 4 only the fallback one
    expect([...c.fallback]).toEqual([0, 0, 0, 1, 1]);
    expect(c.submeshes.map((s) => [s.family, s.reason])).toEqual([
      ["tint", ""],
      ["fallback", "test"],
    ]);
  });

  it("water is see-through per vertex; triplanar takes its top colour on up-facing triangles only", () => {
    const c = surfaceColour([
      {
        positions: quad,
        uv: null,
        submeshes: [
          {
            triangles: Uint32Array.from([0, 1, 2]),
            material: "w",
            texture: null,
            format: null,
            look: { kind: "flat", family: "water", colour: [0, 0, 1], alpha: 0.5 },
          },
        ],
      },
      {
        positions: quad,
        uv: null,
        submeshes: [
          {
            triangles: Uint32Array.from([0, 1, 2, 0, 3, 4]),
            material: "g",
            texture: null,
            format: null,
            look: { kind: "triplanar", side: null, top: [0, 1, 0] },
          },
        ],
      },
    ]);
    expect(c.alpha[1]).toBe(128);
    expect(c.alpha[5 + 1]).toBe(255);
    expect(c.submeshes.map((s) => s.family)).toEqual(["water", "triplanar"]);
    // with no side texture the wall takes the top colour too
    expect([...c.vertexRgb.subarray(18, 21)]).toEqual([0, 255, 0]);
  });
});

describe("containment in the readers", () => {
  const lbOf = (o: Parameters<typeof texturedQuadPrefab>[1]): LoadedBundle =>
    new LoadedBundle(unityFsBundle([{ path: "CAB-1", data: serializedFile(texturedQuadPrefab("quad", o)) }]));

  it("a malformed texture costs its own sub-mesh only, and is not decoded twice", () => {
    const lb = lbOf({ left: [200, 40, 40], right: [0, 0, 0], tint: [0, 1, 0], badTexture: true });
    const c = prefabColour(lb, findPrefabRoot(lb, "quad") ?? 0n);
    expect(c.submeshes.map((s) => s.family)).toEqual(["fallback", "tint"]);
    expect(c.submeshes[0]?.reason).toMatch(/texture unreadable/);
    expect(c.rgb).toEqual([0, 255, 0]);
    const first = bundleTexture(lb, 8n).read;
    expect(first.kind).toBe("failed");
    expect(bundleTexture(lb, 8n).read).toBe(first);
  });

  it("reads UV set 0 from a second vertex stream stored as half floats", () => {
    const lb = lbOf({ left: [200, 40, 40], right: [0, 0, 0], tint: [0, 1, 0], uvStream1Half: true });
    const mesh = lb.get(5n);
    const s = mesh ? meshSurface(lb, mesh, true) : null;
    expect(s?.uv?.[2]).toBeCloseTo(0.45, 3);
    expect(s?.uv?.[7]).toBeCloseTo(0.9, 3);
    const c = prefabColour(lb, findPrefabRoot(lb, "quad") ?? 0n);
    expect(c.submeshes[0]?.rgb).toEqual([200, 40, 40]);
  });

  it("UVs that are not numbers take the texture's mean, not nothing", () => {
    const px = { width: 2, height: 1, rgba: Uint8Array.from([255, 0, 0, 255, 0, 0, 255, 255]) };
    const mean: C3 = [0.5, 0, 0.5];
    expect(triangleMean(px, [NaN, 0, 1], [0, 0, 1], { clampU: true, clampV: true }, null, mean)).toEqual(
      mean,
    );
  });

  it("decodes a block image whose sides are not a multiple of 4 (a 6x6 BC1)", () => {
    // four blocks; block 3 (bottom-right in storage order, rows 4..5, columns 4..5) is pure blue, the others red
    const red = [0x00, 0xf8, 0x00, 0xf8, 0, 0, 0, 0];
    const blue = [0x1f, 0x00, 0x1f, 0x00, 0, 0, 0, 0];
    const img = Uint8Array.from([...red, ...red, ...red, ...blue]);
    const px = decodeMip({ name: "t", format: 10, width: 6, height: 6, mipCount: 1, colorSpace: 1 }, img, 0);
    expect(px.rgba.length).toBe(6 * 6 * 4);
    expect([...px.rgba.subarray((5 * 6 + 5) * 4, (5 * 6 + 5) * 4 + 3)]).toEqual([0, 0, 255]);
    expect([...px.rgba.subarray((3 * 6 + 3) * 4, (3 * 6 + 3) * 4 + 3)]).toEqual([255, 0, 0]);
  });

  it("averages a linear-colour-space texture as linear values", () => {
    const lb = lbOf({ left: [128, 128, 128], right: [0, 0, 0], tint: [0, 1, 0] });
    const tex = lb.get(8n);
    if (tex) tex["m_ColorSpace"] = 0;
    const read = bundleTexture(lb, 8n).read;
    expect(read.kind === "pixels" && read.px.linear).toBe(true);
    // 128 as linear light is shown as sRGB 188, not as itself
    const c = prefabColour(lb, findPrefabRoot(lb, "quad") ?? 0n);
    expect(c.submeshes[0]?.rgb).toEqual(linearToRgb(128 / 255, 128 / 255, 128 / 255));
  });
});

describe("the colour file's key follows its recipe", () => {
  it("changes with the mip, the properties read, or the rules", () => {
    const k = colourKey("mesh-key");
    expect(colourKey("mesh-key")).toBe(k);
    expect(colourKey("mesh-key", { ...COLOUR_RECIPE, mip: 32 })).not.toBe(k);
    expect(colourKey("mesh-key", { ...COLOUR_RECIPE, albedo: ["_MainTex"] })).not.toBe(k);
    expect(colourKey("mesh-key", { ...COLOUR_RECIPE, rules: COLOUR_RECIPE.rules + 1 })).not.toBe(k);
    expect(colourKey("other-key")).not.toBe(k);
  });
});

describe("see-through and fallback surfaces in the raster", () => {
  const plane = (y: number): Float32Array => Float32Array.from([0, y, 0, 4, y, 0, 4, y, 4, 0, y, 4]);
  const red = Uint8Array.from([255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0]);
  const blue = Uint8Array.from([0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 255]);
  const mesh = (y: number, vertex: Uint8Array, alpha: number, fallback = 0) => ({
    positions: plane(y),
    indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
    colours: {
      vertex,
      submesh: vertex,
      alpha: new Uint8Array(4).fill(alpha),
      fallback: new Uint8Array(4).fill(fallback),
      rgb: [vertex[0] ?? 0, vertex[1] ?? 0, vertex[2] ?? 0] as Rgb,
      area: fallback ? 0 : 16,
      fallbackArea: fallback ? 16 : 0,
    },
  });
  const inst = (key: string, y: number, o: Partial<SceneInstance> = {}): SceneInstance => ({
    uuid: key,
    name: key,
    meshKey: key,
    rotDeg: 0,
    at: { x: 0, y: 0, z: 0 },
    aabb: { min: { x: 0, y, z: 0 }, max: { x: 4, y, z: 4 } },
    colourClass: "floor",
    colour: [200, 200, 200],
    kindColour: [0, 200, 0],
    fallbackShare: 0,
    levelId: "l",
    levelIndex: 0,
    layer: "site",
    role: null,
    elementId: null,
    cell: null,
    stand: "mesh",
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
    width: 32,
    height: 32,
  };
  const scene = (instances: SceneInstance[], meshes: Record<string, ReturnType<typeof mesh>>): Scene => ({
    origin: "slab",
    instances,
    meshes: new Map(Object.entries(meshes)),
    levels: [],
    bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 1, z: 4 } },
    fallbacks: [],
    meshSource: "test",
    colourMode: "true",
  });
  const centre = (s: Scene): number[] => {
    const img = renderScene(s, shot);
    const k = (16 * 32 + 16) * 4;
    return [...img.rgba.subarray(k, k + 3)];
  };

  it("a see-through surface over a red floor blends with it, whichever is listed first", () => {
    const meshes = { floor: mesh(0, red, 255), water: mesh(0.5, blue, 128) };
    const a = centre(scene([inst("water", 0.5), inst("floor", 0)], meshes));
    const b = centre(scene([inst("floor", 0), inst("water", 0.5)], meshes));
    expect(a).toEqual(b);
    expect(a[0]).toBeGreaterThan(40);
    expect(a[2]).toBeGreaterThan(40);
  });

  it("contact shading darkens a floor beside something standing on it, in true colour only", () => {
    const floor = mesh(0, red, 255);
    // a small raised plate over the floor's middle (x, z 1.75..2.25), 0.5 up: nearer the camera
    const plate = {
      ...mesh(0.5, red, 255),
      positions: Float32Array.from([1.75, 0.5, 1.75, 2.25, 0.5, 1.75, 2.25, 0.5, 2.25, 1.75, 0.5, 2.25]),
    };
    const s = scene([inst("floor", 0), inst("plate", 0.5)], { floor, plate });
    const img = renderScene(s, { ...shot, width: 64, height: 64 });
    const red8 = (x: number, y: number): number => img.rgba[(y * 64 + x) * 4] ?? 0;
    // next to the plate (it spans pixels ~29..34) against far from it
    expect(red8(26, 32)).toBeLessThan(red8(16, 32));
    const byKind: Scene = { ...s };
    delete byKind.colourMode;
    const flat = renderScene(byKind, { ...shot, width: 64, height: 64 });
    expect(flat.rgba[(32 * 64 + 26) * 4]).toBe(flat.rgba[(32 * 64 + 16) * 4]);
  });

  it("a fallback surface is drawn in its piece's by-kind colour", () => {
    const c = centre(scene([inst("f", 0, { fallbackShare: 1 })], { f: mesh(0, red, 255, 1) }));
    expect(c[1]).toBeGreaterThan(100);
    expect(c[0]).toBe(0);
  });

  it("a water cell's bed gets a see-through water sheet in the by-kind water colour, and the report counts it", () => {
    const s = scene([inst("bed", 0, { colourClass: "water", kindColour: [0, 0, 255] })], {
      bed: mesh(0, red, 255),
    });
    const c = centre(s);
    expect(c[0]).toBeGreaterThan(30);
    expect(c[2]).toBeGreaterThan(60);
    expect(trueColourReport(s)).toMatchObject({ pieces: 1, waterSheets: 1, fallbackPieces: 0 });
  });
});
