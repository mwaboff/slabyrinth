/**
 * The colour a prefab's surface shows (the colour view): each drawn mesh's sub-meshes, each coloured the way its
 * material's own data says, averaged over the triangles in linear light (each triangle weighted by its area in the
 * prefab's space). Gives one colour per vertex (the area-weighted mean of the triangles that meet at it, so a UV seam
 * keeps its sides apart), one per sub-mesh and one for the whole prefab, plus per vertex how opaque the surface is and
 * whether its colour is a fallback.
 *
 * Every material is put in one family by where its visible colour comes from (`classifyMaterial`: its shader's name
 * and its own properties, read from the bundle; general rules, no per-piece list):
 * - albedo: its `_MainTex` (or `_BaseMap`/`_BaseColorMap`) averaged under each triangle's UVs, with tiling and
 *   offset. `_Color` is NOT multiplied in: over the stock catalog (2026-12) the untinted texture matches the game's
 *   icons far better (median ΔE 12 against 21) and 82 materials carry a placeholder purple the shader ignores.
 * - tint: no texture, a Unity built-in shader (Standard, Autodesk Interactive, Unlit, Legacy): its `_Color`.
 * - water: a water shader: its deep/under-water colour, drawn see-through so the bed under it shows.
 * - glass: a glass or ice shader: its tint (ice: its internal colour), drawn see-through.
 * - triplanar: a ground shader with a world-mapped top texture (`_Top_BC`): that texture's mean on up-facing
 *   triangles (world mapping covers it evenly), the UV-mapped `_MainTex` on the others.
 * - emissive: an emissive, glow, plastic, screen or fire shader: its albedo texture when it has one, else its
 *   emission or tint colour (HDR values scaled into range). Fire and particle shaders always take the emission.
 * - fallback: nothing in the material says its colour (a Taleweaver shader without a texture, whose `_Color` the game
 *   ignores; a texture that is unreadable, of an undecoded format or in another bundle; no material). The scene draws
 *   such a surface in its piece's by-kind colour and counts it.
 */
import { LINEAR, linearToRgb } from "../geom/colourSpace";
import type { Rgb } from "../types/index";
import { decodeMip, mipFor, textureBytes, textureInfo, type Pixels } from "./texture";
import { applyAll, localPptr, meshSurface, prefabRenderers, type LoadedBundle } from "./prefab";
import { isObj, list, num, obj, objList, str, type Obj } from "./serialized";

type Lin = [number, number, number];

/** Mip side the averages are taken at (texels on the longer side): small enough to be cheap, big enough to be fair. */
export const COLOUR_MIP = 64;
/** sRGB grey stored for a surface whose colour is a fallback (the scene draws its by-kind colour instead). */
export const UNKNOWN_SURFACE: Rgb = [128, 128, 128];

/** Where a surface's visible colour comes from (see the header). */
export type SurfaceFamily = "albedo" | "tint" | "water" | "glass" | "triplanar" | "emissive" | "fallback";

/**
 * Everything the colours depend on besides the bundle's bytes: a change to any of it changes the colour side file's
 * key (source/colourFile.ts `colourKey`), so stale colours are read again. `rules` is bumped by hand when the
 * classification code changes in a way these tables do not show.
 */
export const COLOUR_RECIPE = {
  rules: 2,
  mip: COLOUR_MIP,
  albedo: ["_MainTex", "_BaseMap", "_BaseColorMap"],
  tint: ["_Color", "_BaseColor"],
  water: ["_DepthColor", "_UnderWaterColor", "_WaterTint", "_Color"],
  glass: ["_Color", "_Tint"],
  ice: ["_InternalColor", "_Color"],
  emission: ["_Tint", "_EmissiveColor", "_GlowColor", "_EmissionColor"],
  fire: ["_Emissive", "_Tint", "_EmissiveColor", "_GlowColor", "_EmissionColor"],
  top: "_Top_BC",
  /** How opaque each see-through family is drawn. */
  alpha: { water: 0.55, glass: 0.4 },
  /** A triangle whose normal's y is at least this is "up-facing" (the triplanar top). */
  upFacing: 0.5,
} as const;

export interface SubmeshColour {
  material: string;
  /** The material's shader name ("" when it was not read). */
  shader: string;
  texture: string | null;
  /** The texture's format number (Unity TextureFormat), when there is one. */
  format: number | null;
  family: SurfaceFamily;
  /** Why a fallback is one, in a few words (empty otherwise). */
  reason: string;
  /** sRGB (UNKNOWN_SURFACE for a fallback). */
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
  /** Opacity per vertex, 0..255 (255 opaque; water and glass less). */
  alpha: Uint8Array;
  /** 1 where the vertex's colour is a fallback (only fallback surfaces meet there), else 0. */
  fallback: Uint8Array;
  submeshes: SubmeshColour[];
  /** The area-weighted colour of the surfaces whose colour is known (sRGB). */
  rgb: Rgb;
  /** Area whose colour is known, and area that is a fallback. */
  area: number;
  fallbackArea: number;
}

/** The albedo a material names, with its tiling, and its alpha test. */
export interface Albedo {
  texture: bigint;
  /** The texture is in another file of the bundle set (not read). */
  external: boolean;
  scale: [number, number];
  offset: [number, number];
  /** Its `_Color` (linear light); used only where the family says so. */
  tint: Lin;
  /** The material cuts texels whose alpha is below this (alpha test), or null. */
  cutoff: number | null;
}

/** A texture property's texture: its local id, whether it is in another file, its tiling. */
function texEnv(envs: Map<string, Obj>, name: string): { id: bigint; external: boolean; env: Obj } | null {
  const env = envs.get(name);
  if (!env) return null;
  const t = env["m_Texture"];
  if (!isObj(t)) return null;
  const id = localPptr(t);
  const external = num(t, "m_FileID") !== 0 && num(t, "m_PathID") !== 0;
  if (id === 0n && !external) return null;
  return { id, external, env };
}

function envsOf(mat: Obj): Map<string, Obj> {
  const props = obj(mat, "m_SavedProperties");
  return new Map(objList(props, "m_TexEnvs").map((e) => [str(e, "first"), obj(e, "second")]));
}

/** A material colour property (stored as sRGB 0..1, HDR may exceed 1) in linear light, scaled into range. */
function colourProp(mat: Obj, name: string): Lin | null {
  const props = obj(mat, "m_SavedProperties");
  const e = objList(props, "m_Colors").find((c) => str(c, "first") === name);
  if (!e) return null;
  const c = obj(e, "second");
  const r = num(c, "r");
  const g = num(c, "g");
  const b = num(c, "b");
  let v = [r, g, b];
  if (!v.every(Number.isFinite)) return null;
  const top = Math.max(r, g, b);
  if (top > 1) v = v.map((x) => x / top);
  return v.map((x) => LINEAR[Math.round(clamp01(x) * 255)] ?? 0) as Lin;
}

/** The first of the properties that holds a colour that is not black. */
function firstColour(mat: Obj, names: readonly string[]): Lin | null {
  for (const n of names) {
    const c = colourProp(mat, n);
    if (c && Math.max(c[0], c[1], c[2]) > 0.0005) return c;
  }
  return null;
}

/** A material's albedo texture, tiling, tint and alpha test. */
export function materialAlbedo(mat: Obj): Albedo {
  const envs = envsOf(mat);
  let texture = 0n;
  let external = false;
  let scale: [number, number] = [1, 1];
  let offset: [number, number] = [0, 0];
  for (const name of COLOUR_RECIPE.albedo) {
    const t = texEnv(envs, name);
    if (!t) continue;
    texture = t.id;
    external = t.external;
    const s = obj(t.env, "m_Scale");
    const o = obj(t.env, "m_Offset");
    scale = [num(s, "x"), num(s, "y")];
    offset = [num(o, "x"), num(o, "y")];
    break;
  }
  const tint = firstColour(mat, COLOUR_RECIPE.tint) ?? [1, 1, 1];
  const props = obj(mat, "m_SavedProperties");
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

/** A Unity built-in shader (which applies `_Color`), as opposed to the game's own (which does not). */
const builtIn = (shader: string): boolean =>
  shader === "" || !shader.includes("/") || /^(unlit|legacy shaders|mobile|particles)\//i.test(shader);

/** How one material's visible colour is found (see the header). */
export type MaterialClass =
  | { family: "albedo" | "emissive" | "glass"; source: "texture"; albedo: Albedo; alpha: number }
  | { family: "triplanar"; source: "triplanar"; albedo: Albedo; top: bigint }
  | { family: "tint" | "water" | "glass" | "emissive"; source: "flat"; colour: Lin; alpha: number }
  | { family: "fallback"; source: "none"; reason: string };

/** The family of a material from its shader's name and its own properties (pure: tests build materials by hand). */
export function classifyMaterial(mat: Obj, shader: string): MaterialClass {
  const s = shader.toLowerCase();
  const albedo = materialAlbedo(mat);
  const fallback = (reason: string): MaterialClass => ({ family: "fallback", source: "none", reason });
  const flat = (
    family: "tint" | "water" | "glass" | "emissive",
    names: readonly string[],
    alpha: number,
  ): MaterialClass => {
    const colour = firstColour(mat, names);
    return colour ? { family, source: "flat", colour, alpha } : fallback(`${family} shader without a colour`);
  };
  if (s.includes("water")) return flat("water", COLOUR_RECIPE.water, COLOUR_RECIPE.alpha.water);
  if (s.includes("glass")) return flat("glass", COLOUR_RECIPE.glass, COLOUR_RECIPE.alpha.glass);
  if (/(^|\/)ice/.test(s)) return flat("glass", COLOUR_RECIPE.ice, COLOUR_RECIPE.alpha.glass);
  const top = texEnv(envsOf(mat), COLOUR_RECIPE.top);
  if (top && !top.external) return { family: "triplanar", source: "triplanar", albedo, top: top.id };
  if (s.includes("fire") || s.includes("particle")) return flat("emissive", COLOUR_RECIPE.fire, 1);
  const emissive = /emiss|glow|plastic|screen/.test(s);
  if (albedo.external) return fallback("albedo texture in another bundle");
  if (albedo.texture !== 0n)
    return { family: emissive ? "emissive" : "albedo", source: "texture", albedo, alpha: 1 };
  if (emissive) return flat("emissive", COLOUR_RECIPE.emission, 1);
  if (builtIn(shader)) return flat("tint", COLOUR_RECIPE.tint, 1);
  return fallback("game shader without a texture (its _Color is not applied)");
}

/** A decoded mip with its wrap modes, or why there is none. */
type Texels = {
  kind: "pixels";
  px: Pixels;
  clampU: boolean;
  clampV: boolean;
  mean: Lin;
};
type TextureRead = Texels | { kind: "failed"; reason: string };

const TEXTURES = new WeakMap<LoadedBundle, Map<bigint, TextureRead>>();
const SHADERS = new WeakMap<LoadedBundle, Map<bigint, string>>();

/**
 * A bundle's texture, decoded once at the colour mip (cached on the bundle). Any failure (an undecoded format, a bad
 * stream range, a missing field) is that texture's alone and is cached too, so the prefabs sharing it are not held up
 * and do not decode it again. A linear (non-sRGB) texture's texels are taken as linear values.
 */
export function bundleTexture(
  lb: LoadedBundle,
  id: bigint,
): { info: ReturnType<typeof textureInfo> | null; read: TextureRead } {
  let m = TEXTURES.get(lb);
  if (!m) TEXTURES.set(lb, (m = new Map<bigint, TextureRead>()));
  let info: ReturnType<typeof textureInfo> | null = null;
  let hit = m.get(id);
  try {
    const tex = lb.get(id);
    info = tex ? textureInfo(tex) : null;
    if (!hit) {
      if (!tex || !info) hit = { kind: "failed", reason: "texture missing" };
      else {
        const px = decodeMip(info, textureBytes(tex, lb.resS), mipFor(info, COLOUR_MIP));
        const ts = obj(tex, "m_TextureSettings");
        const shown: Pixels = info.colorSpace === 0 ? { ...px, linear: true } : px;
        hit = {
          kind: "pixels",
          px: shown,
          clampU: num(ts, "m_WrapU") === 1,
          clampV: num(ts, "m_WrapV") === 1,
          mean: meanOf(shown, null),
        };
      }
    }
  } catch (e) {
    hit ??= { kind: "failed", reason: e instanceof Error ? e.message : String(e) };
  }
  m.set(id, hit);
  return { info, read: hit };
}

/** A material's shader name (its parsed form's name), "" when it is in another file or cannot be read; cached. */
export function shaderName(lb: LoadedBundle, mat: Obj): string {
  const p = mat["m_Shader"];
  if (!isObj(p) || num(p, "m_FileID") !== 0) return "";
  const id = localPptr(p);
  let m = SHADERS.get(lb);
  if (!m) SHADERS.set(lb, (m = new Map<bigint, string>()));
  let name = m.get(id);
  if (name === undefined) {
    try {
      const sh = id === 0n ? undefined : lb.get(id);
      const pf = sh?.["m_ParsedForm"];
      name = isObj(pf) ? str(pf, "m_Name") : sh && typeof sh["m_Name"] === "string" ? sh["m_Name"] : "";
    } catch {
      name = "";
    }
    m.set(id, name);
  }
  return name;
}

/** 0..255 to linear light, by the texture's colour space. */
const IDENTITY: Float32Array = Float32Array.from({ length: 256 }, (_, i) => i / 255);
const lutOf = (px: Pixels): Float32Array => (px.linear ? IDENTITY : LINEAR);

/** The plain mean of a texture's texels in linear light (texels under `cutoff` alpha left out when one is given). */
export function meanOf(px: Pixels, cutoff: number | null): Lin {
  const L = lutOf(px);
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const cut = cutoff === null ? -1 : cutoff * 255;
  for (let i = 0; i < px.width * px.height; i++) {
    if ((px.rgba[i * 4 + 3] ?? 255) < cut) continue;
    r += L[px.rgba[i * 4] ?? 0] ?? 0;
    g += L[px.rgba[i * 4 + 1] ?? 0] ?? 0;
    b += L[px.rgba[i * 4 + 2] ?? 0] ?? 0;
    n++;
  }
  return n > 0 ? [r / n, g / n, b / n] : [0, 0, 0];
}

/**
 * The mean colour (linear light) of the texels whose centres fall inside a UV triangle (texture-space, repeat or
 * clamp per axis), or the texel at its centroid when it covers none; null when every texel it covers is cut out.
 * A triangle spanning more than four whole textures, or with UVs that are not numbers, returns the texture's mean.
 */
export function triangleMean(
  px: Pixels,
  u: readonly [number, number, number],
  v: readonly [number, number, number],
  wrap: { clampU: boolean; clampV: boolean },
  cutoff: number | null,
  textureMean: readonly [number, number, number],
): Lin | null {
  const L = lutOf(px);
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
  if (!Number.isFinite(minX + maxX + minY + maxY)) return [...textureMean];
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
        r += L[px.rgba[k] ?? 0] ?? 0;
        g += L[px.rgba[k + 1] ?? 0] ?? 0;
        b += L[px.rgba[k + 2] ?? 0] ?? 0;
        n++;
      }
  if (covered === 0) {
    const k = (wrapY(Math.floor((y0 + y1 + y2) / 3)) * W + wrapX(Math.floor((x0 + x1 + x2) / 3))) * 4;
    if ((px.rgba[k + 3] ?? 255) < cut) return null;
    return [L[px.rgba[k] ?? 0] ?? 0, L[px.rgba[k + 1] ?? 0] ?? 0, L[px.rgba[k + 2] ?? 0] ?? 0];
  }
  return n > 0 ? [r / n, g / n, b / n] : null;
}

/** A triangle's area in 3D and the y of its unit normal (0 when degenerate). */
function areaAndUp(p: ArrayLike<number>, a: number, b: number, c: number): [number, number] {
  const ax = p[a * 3] ?? 0;
  const ay = p[a * 3 + 1] ?? 0;
  const az = p[a * 3 + 2] ?? 0;
  const e1x = (p[b * 3] ?? 0) - ax;
  const e1y = (p[b * 3 + 1] ?? 0) - ay;
  const e1z = (p[b * 3 + 2] ?? 0) - az;
  const e2x = (p[c * 3] ?? 0) - ax;
  const e2y = (p[c * 3 + 1] ?? 0) - ay;
  const e2z = (p[c * 3 + 2] ?? 0) - az;
  const nx = e1y * e2z - e1z * e2y;
  const ny = e1z * e2x - e1x * e2z;
  const nz = e1x * e2y - e1y * e2x;
  const l = Math.hypot(nx, ny, nz);
  return [0.5 * l, l > 0 ? ny / l : 0];
}

/** A decoded texture as a sub-mesh averages it. */
export interface TextureLook {
  px: Pixels;
  wrap: { clampU: boolean; clampV: boolean };
  mean: Lin;
  albedo: Albedo;
}

/** How a sub-mesh's triangles get their colour (what the reader decided, independent of Unity objects). */
export type SurfaceLook =
  | ({ kind: "texture"; family: "albedo" | "emissive" | "glass"; alpha: number } & TextureLook)
  | { kind: "triplanar"; side: TextureLook | null; top: Lin }
  | { kind: "flat"; family: "tint" | "water" | "glass" | "emissive"; colour: Lin; alpha: number }
  | { kind: "fallback"; reason: string };

/** One mesh's input to surfaceColour (tests build it by hand). */
export interface SurfaceInput {
  /** Positions in the prefab's space. */
  positions: ArrayLike<number>;
  uv: Float32Array | null;
  submeshes: ReadonlyArray<{
    triangles: Uint32Array;
    material: string;
    shader?: string;
    texture: string | null;
    format: number | null;
    look: SurfaceLook;
  }>;
}

/** Accumulates linear colour times weight. */
class Sum {
  r = 0;
  g = 0;
  b = 0;
  w = 0;
  a = 0;
  add(c: readonly [number, number, number], w: number, alpha = 1): void {
    this.r += c[0] * w;
    this.g += c[1] * w;
    this.b += c[2] * w;
    this.a += alpha * w;
    this.w += w;
  }
  addSum(s: Sum): void {
    this.r += s.r;
    this.g += s.g;
    this.b += s.b;
    this.a += s.a;
    this.w += s.w;
  }
  mean(): Lin | null {
    return this.w > 0 ? [this.r / this.w, this.g / this.w, this.b / this.w] : null;
  }
}

const UNKNOWN_LINEAR: Lin = [
  LINEAR[UNKNOWN_SURFACE[0]] ?? 0,
  LINEAR[UNKNOWN_SURFACE[1]] ?? 0,
  LINEAR[UNKNOWN_SURFACE[2]] ?? 0,
];

/** A triangle's UV-weighted colour on a texture look (its tiling applied), or the texture mean without UVs. */
function textured(t: TextureLook, uv: Float32Array | null, i0: number, i1: number, i2: number): Lin | null {
  if (!uv) return t.mean;
  const [sx, sy] = t.albedo.scale;
  const [ox, oy] = t.albedo.offset;
  return triangleMean(
    t.px,
    [(uv[i0 * 2] ?? 0) * sx + ox, (uv[i1 * 2] ?? 0) * sx + ox, (uv[i2 * 2] ?? 0) * sx + ox],
    [(uv[i0 * 2 + 1] ?? 0) * sy + oy, (uv[i1 * 2 + 1] ?? 0) * sy + oy, (uv[i2 * 2 + 1] ?? 0) * sy + oy],
    t.wrap,
    t.albedo.cutoff,
    t.mean,
  );
}

/** The colours of a list of meshes (each its own vertices, joined in order): per vertex, per sub-mesh, whole. */
export function surfaceColour(meshes: readonly SurfaceInput[]): PrefabColour {
  let nv = 0;
  for (const m of meshes) nv += Math.floor(m.positions.length / 3);
  const vertexRgb = new Uint8Array(nv * 3);
  const submeshRgb = new Uint8Array(nv * 3);
  const alpha = new Uint8Array(nv).fill(255);
  const fallback = new Uint8Array(nv);
  const submeshes: SubmeshColour[] = [];
  const whole = new Sum();
  let fallbackArea = 0;
  let base = 0;
  for (const m of meshes) {
    const n = Math.floor(m.positions.length / 3);
    const perVertex = Array.from({ length: n }, () => new Sum());
    const vertexSub = new Int32Array(n).fill(-1);
    for (const sm of m.submeshes) {
      const sum = new Sum();
      const T = sm.triangles;
      const look = sm.look;
      const family: SurfaceFamily =
        look.kind === "texture" || look.kind === "flat"
          ? look.family
          : look.kind === "triplanar"
            ? "triplanar"
            : "fallback";
      const shownAlpha = look.kind === "texture" || look.kind === "flat" ? look.alpha : 1;
      let area = 0;
      const tris = Math.floor(T.length / 3);
      for (let t = 0; t < tris; t++) {
        const i0 = T[t * 3] ?? 0;
        const i1 = T[t * 3 + 1] ?? 0;
        const i2 = T[t * 3 + 2] ?? 0;
        const [w, up] = areaAndUp(m.positions, i0, i1, i2);
        area += w;
        let c: Lin | null;
        if (look.kind === "texture") c = textured(look, m.uv, i0, i1, i2);
        else if (look.kind === "triplanar")
          c = up >= COLOUR_RECIPE.upFacing || !look.side ? look.top : textured(look.side, m.uv, i0, i1, i2);
        else if (look.kind === "flat") c = look.colour;
        else {
          fallbackArea += w;
          for (const i of [i0, i1, i2]) if (vertexSub[i] === -1) vertexSub[i] = submeshes.length;
          continue;
        }
        if (!c) continue; // wholly cut out: it shows nothing
        sum.add(c, w, shownAlpha);
        for (const i of [i0, i1, i2]) {
          perVertex[i]?.add(c, w > 0 ? w : 1e-12, shownAlpha);
          if (vertexSub[i] === -1) vertexSub[i] = submeshes.length;
        }
      }
      whole.addSum(sum);
      submeshes.push({
        material: sm.material,
        shader: sm.shader ?? "",
        texture: sm.texture,
        format: sm.format,
        family,
        reason: look.kind === "fallback" ? look.reason : "",
        rgb: linearToRgb(...(sum.mean() ?? UNKNOWN_LINEAR)),
        area,
        triangles: tris,
      });
    }
    for (let i = 0; i < n; i++) {
      const pv = perVertex[i];
      const known = pv?.mean();
      vertexRgb.set(known ? linearToRgb(...known) : UNKNOWN_SURFACE, (base + i) * 3);
      if (!known) fallback[base + i] = vertexSub[i] === -1 ? 0 : 1;
      else if (pv) alpha[base + i] = Math.round(255 * clamp01(pv.a / pv.w));
      const s = submeshes[vertexSub[i] ?? -1];
      submeshRgb.set(s && s.family !== "fallback" ? s.rgb : UNKNOWN_SURFACE, (base + i) * 3);
    }
    base += n;
  }
  return {
    vertexRgb,
    submeshRgb,
    alpha,
    fallback,
    submeshes,
    rgb: linearToRgb(...(whole.mean() ?? UNKNOWN_LINEAR)),
    area: whole.w,
    fallbackArea,
  };
}

/** A texture look of the bundle's texture `id`, or why there is none. */
function lookOf(
  lb: LoadedBundle,
  id: bigint,
  albedo: Albedo,
): { look: TextureLook | null; reason: string; name: string | null; format: number | null } {
  const { info, read } = bundleTexture(lb, id);
  const name = info?.name ?? null;
  const format = info?.format ?? null;
  if (read.kind !== "pixels")
    return { look: null, reason: `texture unreadable: ${read.reason}`, name, format };
  return { look: { px: read.px, wrap: read, mean: read.mean, albedo }, reason: "", name, format };
}

/** The surface look of a material in its bundle. */
export function materialLook(
  lb: LoadedBundle,
  mat: Obj,
): { look: SurfaceLook; shader: string; texture: string | null; format: number | null } {
  const shader = shaderName(lb, mat);
  const cls = classifyMaterial(mat, shader);
  if (cls.source === "none")
    return { look: { kind: "fallback", reason: cls.reason }, shader, texture: null, format: null };
  if (cls.source === "flat")
    return {
      look: { kind: "flat", family: cls.family, colour: cls.colour, alpha: cls.alpha },
      shader,
      texture: null,
      format: null,
    };
  if (cls.source === "triplanar") {
    const top = lookOf(lb, cls.top, cls.albedo);
    if (!top.look)
      return {
        look: { kind: "fallback", reason: top.reason },
        shader,
        texture: top.name,
        format: top.format,
      };
    const side =
      cls.albedo.texture !== 0n && !cls.albedo.external
        ? lookOf(lb, cls.albedo.texture, cls.albedo).look
        : null;
    return {
      look: { kind: "triplanar", side, top: top.look.mean },
      shader,
      texture: top.name,
      format: top.format,
    };
  }
  const t = lookOf(lb, cls.albedo.texture, cls.albedo);
  if (!t.look)
    return { look: { kind: "fallback", reason: t.reason }, shader, texture: t.name, format: t.format };
  return {
    look: { kind: "texture", family: cls.family, alpha: cls.alpha, ...t.look },
    shader,
    texture: t.name,
    format: t.format,
  };
}

/** The surface inputs of a prefab's drawn meshes, read from its bundle (positions in the prefab root's space). */
export function prefabSurfaceInputs(lb: LoadedBundle, rootGo: bigint): SurfaceInput[] {
  const out: SurfaceInput[] = [];
  for (const r of prefabRenderers(lb, rootGo)) {
    const s = meshSurface(lb, r.mesh, true);
    const positions: number[] = [];
    applyAll(r.matrix, s.positions, positions);
    const mats = Array.isArray(r.renderer["m_Materials"]) ? list(r.renderer, "m_Materials") : [];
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
            look: { kind: "fallback", reason: "no material" },
          });
        return;
      }
      subs.push({ triangles, material: str(mat, "m_Name"), ...materialLook(lb, mat) });
    });
    out.push({ positions, uv: s.uv, submeshes: subs });
  }
  return out;
}

/** The colours of a prefab (its vertices in prefabGeometry's order). */
export function prefabColour(lb: LoadedBundle, rootGo: bigint): PrefabColour {
  return surfaceColour(prefabSurfaceInputs(lb, rootGo));
}
