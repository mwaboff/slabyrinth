/**
 * The colour a prefab's surface shows (the colour view): each drawn mesh's sub-meshes with their materials' albedo
 * textures, averaged over the triangles as they are textured (UV-weighted, each triangle weighted by its area in the
 * prefab's space), in linear light. Gives one colour per vertex (the area-weighted mean of the triangles that meet at
 * it, so a UV seam keeps its sides apart), one per sub-mesh and one for the whole prefab.
 *
 * The albedo is the material's `_MainTex` (the property every stock material names; `_BaseMap` and `_BaseColorMap` are
 * read too), with its tiling and offset. Its `_Color` is NOT multiplied in: measured over the whole stock catalog
 * (2026-12), the untinted texture matches the game's own icons far better (median ΔE 12 against 21), and 82 stock
 * materials carry a placeholder purple `_Color` the game's shader plainly ignores. A sub-mesh whose material has no
 * albedo texture shows its `_Color` alone; one whose texture cannot be decoded (or lives in another bundle) is grey and
 * counted as such. Texels the material cuts out (alpha test) are not counted.
 */
import { LINEAR, linearToRgb } from "../geom/colourSpace";
import type { Rgb } from "../types/index";
import { UnsupportedFormat } from "./errors";
import { decodeMip, mipFor, textureBytes, textureInfo, type Pixels } from "./texture";
import { applyAll, localPptr, meshSurface, prefabRenderers, type LoadedBundle } from "./prefab";
import { isObj, list, num, obj, objList, str, type Obj } from "./serialized";

/** Mip side the averages are taken at (texels on the longer side): small enough to be cheap, big enough to be fair. */
export const COLOUR_MIP = 64;
/** sRGB grey of a surface whose colour is not known (unreadable texture, missing material). */
export const UNKNOWN_SURFACE: Rgb = [128, 128, 128];

/** Why a sub-mesh has the colour it has. */
export type SurfaceSource =
  /** its albedo texture, averaged over its triangles */
  | "texture"
  /** its material has no albedo texture: its tint colour */
  | "tint"
  /** its albedo texture is in another bundle (not read) */
  | "external"
  /** its albedo texture's format is not decoded */
  | "unsupported"
  /** its mesh has no UVs: the texture's plain average */
  | "no-uv"
  /** no material for this sub-mesh */
  | "no-material";

export interface SubmeshColour {
  material: string;
  texture: string | null;
  /** The texture's format number (Unity TextureFormat), when there is one. */
  format: number | null;
  source: SurfaceSource;
  /** sRGB. */
  rgb: Rgb;
  /** Surface area (square tiles, in the prefab's space). */
  area: number;
  triangles: number;
}

export interface PrefabColour {
  /** sRGB per vertex, 3 bytes each, in prefabGeometry's vertex order. */
  vertexRgb: Uint8Array;
  /** sRGB per vertex of its sub-mesh's colour (the per-sub-mesh view), 3 bytes each. */
  submeshRgb: Uint8Array;
  submeshes: SubmeshColour[];
  /** The whole prefab's area-weighted colour (sRGB). */
  rgb: Rgb;
  area: number;
}

/** The albedo a material names, its tiling, and its tint (linear light). */
export interface Albedo {
  texture: bigint;
  /** The texture is in another file of the bundle set (not read). */
  external: boolean;
  scale: [number, number];
  offset: [number, number];
  tint: [number, number, number];
  /** The material cuts texels whose alpha is below this (alpha test), or null. */
  cutoff: number | null;
}

const ALBEDO_PROPS = ["_MainTex", "_BaseMap", "_BaseColorMap"];
const TINT_PROPS = ["_Color", "_BaseColor"];

/** A material's albedo texture, tiling, tint and alpha test. */
export function materialAlbedo(mat: Obj): Albedo {
  const props = obj(mat, "m_SavedProperties");
  const envs = new Map(objList(props, "m_TexEnvs").map((e) => [str(e, "first"), obj(e, "second")]));
  let texture = 0n;
  let external = false;
  let scale: [number, number] = [1, 1];
  let offset: [number, number] = [0, 0];
  for (const name of ALBEDO_PROPS) {
    const env = envs.get(name);
    if (!env) continue;
    const t = env["m_Texture"];
    if (!isObj(t)) continue;
    const id = localPptr(t);
    const ext = num(t, "m_FileID") !== 0 && num(t, "m_PathID") !== 0;
    if (id === 0n && !ext) continue;
    texture = id;
    external = ext;
    const s = obj(env, "m_Scale");
    const o = obj(env, "m_Offset");
    scale = [num(s, "x"), num(s, "y")];
    offset = [num(o, "x"), num(o, "y")];
    break;
  }
  const colours = new Map(objList(props, "m_Colors").map((e) => [str(e, "first"), obj(e, "second")]));
  let tint: [number, number, number] = [1, 1, 1];
  for (const name of TINT_PROPS) {
    const c = colours.get(name);
    if (!c) continue;
    // material colours are stored as sRGB values (0..1)
    tint = [num(c, "r"), num(c, "g"), num(c, "b")].map((v) => LINEAR[Math.round(clamp01(v) * 255)] ?? 0) as [
      number,
      number,
      number,
    ];
    break;
  }
  const floats = new Map(objList(props, "m_Floats").map((e) => [str(e, "first"), num(e, "second")]));
  const keywords = [...listOfStrings(mat, "m_ValidKeywords"), ...listOfStrings(mat, "m_ShaderKeywords")];
  const alphaTest = keywords.some((k) => k.includes("ALPHATEST")) || floats.get("_Mode") === 1;
  const cutoff = alphaTest ? (floats.get("_Cutoff") ?? 0.5) : null;
  return { texture, external, scale, offset, tint, cutoff };
}

function listOfStrings(o: Obj, name: string): string[] {
  const v = o[name];
  if (v === undefined) return [];
  if (typeof v === "string") return v.split(" ").filter((s) => s.length > 0);
  return list(o, name).filter((s): s is string => typeof s === "string");
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** A decoded albedo mip with its wrap modes, or why there is none. */
type Texels = {
  kind: "pixels";
  px: Pixels;
  clampU: boolean;
  clampV: boolean;
  mean: [number, number, number];
};
type TextureRead = Texels | { kind: "unsupported"; format: number } | { kind: "missing" };

const TEXTURES = new WeakMap<LoadedBundle, Map<bigint, TextureRead>>();

/** A bundle's texture, decoded once at the colour mip (cached on the bundle). */
export function bundleTexture(
  lb: LoadedBundle,
  id: bigint,
): { info: ReturnType<typeof textureInfo> | null; read: TextureRead } {
  let m = TEXTURES.get(lb);
  if (!m) TEXTURES.set(lb, (m = new Map<bigint, TextureRead>()));
  const tex = lb.get(id);
  const info = tex ? textureInfo(tex) : null;
  let hit = m.get(id);
  if (!hit) {
    if (!tex || !info) hit = { kind: "missing" };
    else {
      try {
        const px = decodeMip(info, textureBytes(tex, lb.resS), mipFor(info, COLOUR_MIP));
        const ts = obj(tex, "m_TextureSettings");
        hit = {
          kind: "pixels",
          px,
          clampU: num(ts, "m_WrapU") === 1,
          clampV: num(ts, "m_WrapV") === 1,
          mean: meanOf(px, null),
        };
      } catch (e) {
        if (!(e instanceof UnsupportedFormat)) throw e;
        hit = { kind: "unsupported", format: info.format };
      }
    }
    m.set(id, hit);
  }
  return { info, read: hit };
}

/** The plain mean of a texture's texels in linear light (texels under `cutoff` alpha left out when one is given). */
export function meanOf(px: Pixels, cutoff: number | null): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const cut = cutoff === null ? -1 : cutoff * 255;
  for (let i = 0; i < px.width * px.height; i++) {
    if ((px.rgba[i * 4 + 3] ?? 255) < cut) continue;
    r += LINEAR[px.rgba[i * 4] ?? 0] ?? 0;
    g += LINEAR[px.rgba[i * 4 + 1] ?? 0] ?? 0;
    b += LINEAR[px.rgba[i * 4 + 2] ?? 0] ?? 0;
    n++;
  }
  return n > 0 ? [r / n, g / n, b / n] : [0, 0, 0];
}

/**
 * The mean colour (linear light) of the texels whose centres fall inside a UV triangle (texture-space, repeat or
 * clamp per axis), or the texel at its centroid when it covers none; null when every texel it covers is cut out.
 * A triangle spanning more than four whole textures returns the texture's mean (it tiles evenly enough).
 */
export function triangleMean(
  px: Pixels,
  u: readonly [number, number, number],
  v: readonly [number, number, number],
  wrap: { clampU: boolean; clampV: boolean },
  cutoff: number | null,
  textureMean: readonly [number, number, number],
): [number, number, number] | null {
  const W = px.width;
  const H = px.height;
  const x0 = u[0] * W;
  const x1 = u[1] * W;
  const x2 = u[2] * W;
  const y0 = v[0] * H;
  const y1 = v[1] * H;
  const y2 = v[2] * H;
  const minX = Math.floor(Math.min(x0, x1, x2));
  const maxX = Math.ceil(Math.max(x0, x1, x2));
  const minY = Math.floor(Math.min(y0, y1, y2));
  const maxY = Math.ceil(Math.max(y0, y1, y2));
  if (!Number.isFinite(minX + maxX + minY + maxY)) return null;
  if ((maxX - minX) * (maxY - minY) > 4 * W * H) return [...textureMean];
  const cut = cutoff === null ? -1 : cutoff * 255;
  const wrapX = (x: number): number => (wrap.clampU ? Math.max(0, Math.min(W - 1, x)) : ((x % W) + W) % W);
  const wrapY = (y: number): number => (wrap.clampV ? Math.max(0, Math.min(H - 1, y)) : ((y % H) + H) % H);
  const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  let covered = 0;
  if (area !== 0)
    for (let y = minY; y < maxY; y++)
      for (let x = minX; x < maxX; x++) {
        const px_ = x + 0.5;
        const py = y + 0.5;
        const w0 = ((x1 - px_) * (y2 - py) - (x2 - px_) * (y1 - py)) / area;
        const w1 = ((x2 - px_) * (y0 - py) - (x0 - px_) * (y2 - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        covered++;
        const k = (wrapY(y) * W + wrapX(x)) * 4;
        if ((px.rgba[k + 3] ?? 255) < cut) continue;
        r += LINEAR[px.rgba[k] ?? 0] ?? 0;
        g += LINEAR[px.rgba[k + 1] ?? 0] ?? 0;
        b += LINEAR[px.rgba[k + 2] ?? 0] ?? 0;
        n++;
      }
  if (covered === 0) {
    const k = (wrapY(Math.floor((y0 + y1 + y2) / 3)) * W + wrapX(Math.floor((x0 + x1 + x2) / 3))) * 4;
    if ((px.rgba[k + 3] ?? 255) < cut) return null;
    return [LINEAR[px.rgba[k] ?? 0] ?? 0, LINEAR[px.rgba[k + 1] ?? 0] ?? 0, LINEAR[px.rgba[k + 2] ?? 0] ?? 0];
  }
  return n > 0 ? [r / n, g / n, b / n] : null;
}

/** Twice-area-free triangle area in 3D (half the cross product's length). */
function area3(p: ArrayLike<number>, a: number, b: number, c: number): number {
  const ax = p[a * 3] ?? 0;
  const ay = p[a * 3 + 1] ?? 0;
  const az = p[a * 3 + 2] ?? 0;
  const e1x = (p[b * 3] ?? 0) - ax;
  const e1y = (p[b * 3 + 1] ?? 0) - ay;
  const e1z = (p[b * 3 + 2] ?? 0) - az;
  const e2x = (p[c * 3] ?? 0) - ax;
  const e2y = (p[c * 3 + 1] ?? 0) - ay;
  const e2z = (p[c * 3 + 2] ?? 0) - az;
  return 0.5 * Math.hypot(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x);
}

/** One textured mesh's input to surfaceColour: what the reader decoded, independent of Unity objects (tests build it). */
export interface SurfaceInput {
  /** Positions in the prefab's space. */
  positions: ArrayLike<number>;
  uv: Float32Array | null;
  submeshes: ReadonlyArray<{
    triangles: Uint32Array;
    material: string;
    texture: string | null;
    format: number | null;
    /** What to average: the decoded texture, a tint alone, or a fixed reason it is unknown. */
    albedo:
      | {
          kind: "texture";
          px: Pixels;
          wrap: { clampU: boolean; clampV: boolean };
          mean: [number, number, number];
          albedo: Albedo;
        }
      | { kind: "tint"; tint: [number, number, number] }
      | { kind: "unknown"; source: Exclude<SurfaceSource, "texture" | "tint" | "no-uv"> };
  }>;
}

/** Accumulates linear colour times weight. */
class Sum {
  r = 0;
  g = 0;
  b = 0;
  w = 0;
  add(c: readonly [number, number, number], w: number): void {
    this.r += c[0] * w;
    this.g += c[1] * w;
    this.b += c[2] * w;
    this.w += w;
  }
  addSum(s: Sum): void {
    this.r += s.r;
    this.g += s.g;
    this.b += s.b;
    this.w += s.w;
  }
  mean(): [number, number, number] | null {
    return this.w > 0 ? [this.r / this.w, this.g / this.w, this.b / this.w] : null;
  }
}

const UNKNOWN_LINEAR: [number, number, number] = [
  LINEAR[UNKNOWN_SURFACE[0]] ?? 0,
  LINEAR[UNKNOWN_SURFACE[1]] ?? 0,
  LINEAR[UNKNOWN_SURFACE[2]] ?? 0,
];

/** The colours of a list of meshes (each its own vertices, joined in order): per vertex, per sub-mesh, whole. */
export function surfaceColour(meshes: readonly SurfaceInput[]): PrefabColour {
  let nv = 0;
  for (const m of meshes) nv += Math.floor(m.positions.length / 3);
  const vertexRgb = new Uint8Array(nv * 3);
  const submeshRgb = new Uint8Array(nv * 3);
  const submeshes: SubmeshColour[] = [];
  const whole = new Sum();
  let base = 0;
  for (const m of meshes) {
    const n = Math.floor(m.positions.length / 3);
    const perVertex = Array.from({ length: n }, () => new Sum());
    const vertexSub = new Int32Array(n).fill(-1);
    for (const sm of m.submeshes) {
      const sum = new Sum();
      const T = sm.triangles;
      const a = sm.albedo;
      const source: SurfaceSource =
        a.kind === "texture" ? (m.uv ? "texture" : "no-uv") : a.kind === "tint" ? "tint" : a.source;
      let area = 0;
      const tris = Math.floor(T.length / 3);
      for (let t = 0; t < tris; t++) {
        const i0 = T[t * 3] ?? 0;
        const i1 = T[t * 3 + 1] ?? 0;
        const i2 = T[t * 3 + 2] ?? 0;
        const w = area3(m.positions, i0, i1, i2);
        area += w;
        let c: [number, number, number] | null;
        if (a.kind === "texture") {
          if (m.uv) {
            const sx = a.albedo.scale[0];
            const sy = a.albedo.scale[1];
            const ox = a.albedo.offset[0];
            const oy = a.albedo.offset[1];
            const U = m.uv;
            c = triangleMean(
              a.px,
              [(U[i0 * 2] ?? 0) * sx + ox, (U[i1 * 2] ?? 0) * sx + ox, (U[i2 * 2] ?? 0) * sx + ox],
              [
                (U[i0 * 2 + 1] ?? 0) * sy + oy,
                (U[i1 * 2 + 1] ?? 0) * sy + oy,
                (U[i2 * 2 + 1] ?? 0) * sy + oy,
              ],
              a.wrap,
              a.albedo.cutoff,
              a.mean,
            );
          } else c = a.mean;
        } else if (a.kind === "tint") c = a.tint;
        else c = UNKNOWN_LINEAR;
        if (!c) continue; // wholly cut out: it shows nothing
        sum.add(c, w);
        for (const i of [i0, i1, i2]) {
          perVertex[i]?.add(c, w > 0 ? w : 1e-12);
          if (vertexSub[i] === -1) vertexSub[i] = submeshes.length;
        }
      }
      whole.addSum(sum);
      submeshes.push({
        material: sm.material,
        texture: sm.texture,
        format: sm.format,
        source,
        rgb: linearToRgb(...(sum.mean() ?? UNKNOWN_LINEAR)),
        area,
        triangles: tris,
      });
    }
    for (let i = 0; i < n; i++) {
      const c = linearToRgb(...(perVertex[i]?.mean() ?? UNKNOWN_LINEAR));
      vertexRgb.set(c, (base + i) * 3);
      const s = submeshes[vertexSub[i] ?? -1];
      submeshRgb.set(s ? s.rgb : UNKNOWN_SURFACE, (base + i) * 3);
    }
    base += n;
  }
  return {
    vertexRgb,
    submeshRgb,
    submeshes,
    rgb: linearToRgb(...(whole.mean() ?? UNKNOWN_LINEAR)),
    area: whole.w,
  };
}

/** The surface inputs of a prefab's drawn meshes, read from its bundle (positions in the prefab root's space). */
export function prefabSurfaceInputs(lb: LoadedBundle, rootGo: bigint): SurfaceInput[] {
  const out: SurfaceInput[] = [];
  for (const r of prefabRenderers(lb, rootGo)) {
    const s = meshSurface(lb, r.mesh, true);
    const positions: number[] = [];
    applyAll(r.matrix, s.positions, positions);
    const mats = list(r.renderer, "m_Materials");
    const subs: SurfaceInput["submeshes"][number][] = [];
    s.submeshes.forEach((triangles, i) => {
      // Unity draws sub-mesh i with material i; a sub-mesh past the last material is not drawn
      const p = mats[i];
      const mat = isObj(p) ? lb.get(localPptr(p)) : undefined;
      if (!mat) {
        if (triangles.length > 0)
          subs.push({
            triangles,
            material: "",
            texture: null,
            format: null,
            albedo: { kind: "unknown", source: "no-material" },
          });
        return;
      }
      const name = str(mat, "m_Name");
      const al = materialAlbedo(mat);
      if (al.external) {
        subs.push({
          triangles,
          material: name,
          texture: null,
          format: null,
          albedo: { kind: "unknown", source: "external" },
        });
        return;
      }
      if (al.texture === 0n) {
        subs.push({
          triangles,
          material: name,
          texture: null,
          format: null,
          albedo: { kind: "tint", tint: al.tint },
        });
        return;
      }
      const { info, read } = bundleTexture(lb, al.texture);
      if (read.kind === "pixels")
        subs.push({
          triangles,
          material: name,
          texture: info?.name ?? null,
          format: info?.format ?? null,
          albedo: { kind: "texture", px: read.px, wrap: read, mean: read.mean, albedo: al },
        });
      else
        subs.push({
          triangles,
          material: name,
          texture: info?.name ?? null,
          format: info?.format ?? null,
          albedo: { kind: "unknown", source: read.kind === "unsupported" ? "unsupported" : "no-material" },
        });
    });
    out.push({ positions, uv: s.uv, submeshes: subs });
  }
  return out;
}

/** The colours of a prefab (its vertices in prefabGeometry's order). */
export function prefabColour(lb: LoadedBundle, rootGo: bigint): PrefabColour {
  return surfaceColour(prefabSurfaceInputs(lb, rootGo));
}
