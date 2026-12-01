/**
 * A Texture2D's pixels at one mip level, decoded to RGBA8, for the colour view (a piece's albedo, averaged over its
 * surface: unity/surface.ts). Only the mip asked for is decoded (a small one: the colour view needs averages, not
 * detail), from the bundle's `.resS` stream or the object's own image data.
 *
 * Rows are as Unity stores them: row 0 is the bottom of the image (v = 0), so texel (x, y) answers uv
 * ((x + 0.5) / w, (y + 0.5) / h) with no flip.
 *
 * Formats decoded: the uncompressed 8-bit ones (Alpha8, R8, RGB24, RGBA32, ARGB32, BGRA32, RGB565) and the block ones
 * BC1 (DXT1), BC3 (DXT5) and BC4. Anything else (BC7, crunched, ETC/ASTC, half and float) is UnsupportedFormat: the
 * stock catalog (2026-12) has 1,194 BC3, 591 BC1, 11 RGB24 and 6 Alpha8 textures and none of those.
 *
 * Texels are returned as stored; a texture whose `m_ColorSpace` is 0 (linear) is marked `linear` by the colour reader
 * (unity/surface.ts) so its values are averaged as linear light, not decoded from sRGB.
 */
import { checkedRange, checkedSize } from "./bounded";
import { DecodeError, UnsupportedFormat } from "./errors";
import { isObj, num, str, bytes, type Obj } from "./serialized";

/** Unity's TextureFormat numbers this reader knows by name (for reports), decoded or not. */
export const TEXTURE_FORMAT_NAMES: Readonly<Record<number, string>> = {
  1: "Alpha8",
  2: "ARGB4444",
  3: "RGB24",
  4: "RGBA32",
  5: "ARGB32",
  7: "RGB565",
  9: "R16",
  10: "DXT1 (BC1)",
  12: "DXT5 (BC3)",
  13: "RGBA4444",
  14: "BGRA32",
  15: "RHalf",
  16: "RGHalf",
  17: "RGBAHalf",
  18: "RFloat",
  19: "RGFloat",
  20: "RGBAFloat",
  24: "BC6H",
  25: "BC7",
  26: "BC4",
  27: "BC5",
  28: "DXT1 crunched",
  29: "DXT5 crunched",
  62: "RG16",
  63: "R8",
};

/** Bytes per pixel of the plain formats, or per 4x4 block of the block formats. */
const PLAIN: Readonly<Record<number, number>> = { 1: 1, 63: 1, 3: 3, 4: 4, 5: 4, 14: 4, 7: 2 };
const BLOCK: Readonly<Record<number, number>> = { 10: 8, 12: 16, 26: 8 };

/** Is a texture format one this reader decodes? */
export const decodableFormat = (format: number): boolean => format in PLAIN || format in BLOCK;

/** Largest mip this reader decodes (pixels on a side): far above what an average needs, below what would hurt. */
const MAX_SIDE = 4096;

export interface Pixels {
  width: number;
  height: number;
  /** RGBA8, row 0 at v = 0. */
  rgba: Uint8Array;
  /** The values are linear light (a linear-colour-space texture), not sRGB-encoded. Absent: sRGB. */
  linear?: boolean;
}

/** A Texture2D's header facts (read from its type tree). */
export interface TextureInfo {
  name: string;
  format: number;
  width: number;
  height: number;
  mipCount: number;
  /** 1: the texels are sRGB-encoded (colour); 0: linear (masks, normals). */
  colorSpace: number;
}

export function textureInfo(tex: Obj): TextureInfo {
  return {
    name: str(tex, "m_Name"),
    format: num(tex, "m_TextureFormat"),
    width: num(tex, "m_Width"),
    height: num(tex, "m_Height"),
    mipCount: Math.max(1, num(tex, "m_MipCount")),
    colorSpace: "m_ColorSpace" in tex ? num(tex, "m_ColorSpace") : 1,
  };
}

/** Bytes of one mip level of a w x h image in `format`. */
export function mipBytes(format: number, w: number, h: number): number {
  const plain = PLAIN[format];
  if (plain !== undefined) return w * h * plain;
  const block = BLOCK[format];
  if (block !== undefined) return Math.ceil(w / 4) * Math.ceil(h / 4) * block;
  throw new UnsupportedFormat(`texture format ${TEXTURE_FORMAT_NAMES[format] ?? String(format)}`);
}

/** The smallest mip level whose longer side is at least `target` (the full image when it is smaller). */
export function mipFor(info: TextureInfo, target: number): number {
  let level = 0;
  while (
    level + 1 < info.mipCount &&
    Math.max(info.width >> (level + 1), info.height >> (level + 1)) >= Math.max(1, target)
  )
    level++;
  return level;
}

/** The texture's image bytes: from the bundle's .resS stream when it streams, else its own image data. */
export function textureBytes(tex: Obj, resS: Uint8Array | undefined): Uint8Array {
  const sd = tex["m_StreamData"];
  if (isObj(sd) && num(sd, "size") > 0) {
    if (!resS) throw new DecodeError("texture streams from .resS but the bundle has none");
    const off = checkedRange("texture stream", num(sd, "offset"), num(sd, "size"), resS.length);
    return resS.subarray(off, off + num(sd, "size"));
  }
  return bytes(tex, "image data");
}

/** Decodes one mip level of a texture (header facts and its whole image, mip 0 first). */
export function decodeMip(info: TextureInfo, image: Uint8Array, level: number): Pixels {
  const { format } = info;
  if (!decodableFormat(format))
    throw new UnsupportedFormat(`texture format ${TEXTURE_FORMAT_NAMES[format] ?? String(format)}`);
  checkedSize("texture width", info.width, MAX_SIDE * 4);
  checkedSize("texture height", info.height, MAX_SIDE * 4);
  if (level < 0 || level >= info.mipCount) throw new DecodeError(`texture has no mip ${String(level)}`);
  let off = 0;
  for (let l = 0; l < level; l++)
    off += mipBytes(format, Math.max(1, info.width >> l), Math.max(1, info.height >> l));
  const w = Math.max(1, info.width >> level);
  const h = Math.max(1, info.height >> level);
  checkedSize("texture mip", Math.max(w, h), MAX_SIDE);
  const n = mipBytes(format, w, h);
  checkedRange("texture mip", off, n, image.length);
  const src = image.subarray(off, off + n);
  const rgba = new Uint8Array(w * h * 4);
  if (format in PLAIN) decodePlain(format, src, w * h, rgba);
  else decodeBlocks(format, src, w, h, rgba);
  return { width: w, height: h, rgba };
}

function decodePlain(format: number, s: Uint8Array, n: number, out: Uint8Array): void {
  for (let i = 0; i < n; i++) {
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 255;
    switch (format) {
      case 1: // Alpha8
        r = g = b = 255;
        a = s[i] ?? 0;
        break;
      case 63: // R8
        r = s[i] ?? 0;
        break;
      case 3:
        r = s[i * 3] ?? 0;
        g = s[i * 3 + 1] ?? 0;
        b = s[i * 3 + 2] ?? 0;
        break;
      case 4:
        r = s[i * 4] ?? 0;
        g = s[i * 4 + 1] ?? 0;
        b = s[i * 4 + 2] ?? 0;
        a = s[i * 4 + 3] ?? 0;
        break;
      case 5: // ARGB32
        a = s[i * 4] ?? 0;
        r = s[i * 4 + 1] ?? 0;
        g = s[i * 4 + 2] ?? 0;
        b = s[i * 4 + 3] ?? 0;
        break;
      case 14: // BGRA32
        b = s[i * 4] ?? 0;
        g = s[i * 4 + 1] ?? 0;
        r = s[i * 4 + 2] ?? 0;
        a = s[i * 4 + 3] ?? 0;
        break;
      case 7: {
        const v = (s[i * 2] ?? 0) | ((s[i * 2 + 1] ?? 0) << 8);
        [r, g, b] = rgb565(v);
        break;
      }
    }
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = a;
  }
}

/** A 5:6:5 colour to 8 bits a channel (the high bits repeated into the low ones). */
export function rgb565(v: number): [number, number, number] {
  const r = (v >> 11) & 31;
  const g = (v >> 5) & 63;
  const b = v & 31;
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
}

/**
 * One BC1 colour block (8 bytes at `at`) into 16 RGBA texels (row-major, 4 bytes each). `fourColour` forces the
 * four-colour mode (BC2/BC3 colour blocks); otherwise c0 <= c1 selects three colours and transparent black.
 */
export function decodeBC1Block(s: Uint8Array, at: number, out: Uint8Array, fourColour = false): void {
  const c0 = (s[at] ?? 0) | ((s[at + 1] ?? 0) << 8);
  const c1 = (s[at + 2] ?? 0) | ((s[at + 3] ?? 0) << 8);
  const p0 = rgb565(c0);
  const p1 = rgb565(c1);
  const pal: number[][] = [
    [...p0, 255],
    [...p1, 255],
  ];
  if (fourColour || c0 > c1) {
    pal.push(
      [0, 1, 2].map((k) => Math.round((2 * (p0[k] ?? 0) + (p1[k] ?? 0)) / 3)).concat(255),
      [0, 1, 2].map((k) => Math.round(((p0[k] ?? 0) + 2 * (p1[k] ?? 0)) / 3)).concat(255),
    );
  } else {
    pal.push([0, 1, 2].map((k) => Math.round(((p0[k] ?? 0) + (p1[k] ?? 0)) / 2)).concat(255), [0, 0, 0, 0]);
  }
  const bits =
    ((s[at + 4] ?? 0) | ((s[at + 5] ?? 0) << 8) | ((s[at + 6] ?? 0) << 16) | ((s[at + 7] ?? 0) << 24)) >>> 0;
  for (let i = 0; i < 16; i++) {
    const c = pal[(bits >>> (2 * i)) & 3] ?? [0, 0, 0, 0];
    out.set(c, i * 4);
  }
}

/** One BC4 block (8 bytes at `at`: two end values and 16 3-bit indices) into 16 values, written every `stride` bytes. */
export function decodeBC4Block(
  s: Uint8Array,
  at: number,
  out: Uint8Array,
  offset: number,
  stride: number,
): void {
  const a0 = s[at] ?? 0;
  const a1 = s[at + 1] ?? 0;
  const pal = [a0, a1];
  if (a0 > a1) for (let k = 1; k < 7; k++) pal.push(Math.round(((7 - k) * a0 + k * a1) / 7));
  else {
    for (let k = 1; k < 5; k++) pal.push(Math.round(((5 - k) * a0 + k * a1) / 5));
    pal.push(0, 255);
  }
  // 48 bits of indices, little-endian, 3 bits per texel
  let lo = ((s[at + 2] ?? 0) | ((s[at + 3] ?? 0) << 8) | ((s[at + 4] ?? 0) << 16)) >>> 0;
  let hi = ((s[at + 5] ?? 0) | ((s[at + 6] ?? 0) << 8) | ((s[at + 7] ?? 0) << 16)) >>> 0;
  for (let i = 0; i < 16; i++) {
    const idx = i < 8 ? lo & 7 : hi & 7;
    if (i < 8) lo >>>= 3;
    else hi >>>= 3;
    out[offset + i * stride] = pal[idx] ?? 0;
  }
}

function decodeBlocks(format: number, s: Uint8Array, w: number, h: number, out: Uint8Array): void {
  const bw = Math.ceil(w / 4);
  const bh = Math.ceil(h / 4);
  const size = BLOCK[format] ?? 8;
  const tile = new Uint8Array(64);
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++) {
      const at = (by * bw + bx) * size;
      if (format === 10) decodeBC1Block(s, at, tile);
      else if (format === 12) {
        decodeBC1Block(s, at + 8, tile, true);
        decodeBC4Block(s, at, tile, 3, 4);
      } else if (format === 26) {
        decodeBC4Block(s, at, tile, 0, 4);
        for (let i = 0; i < 16; i++) {
          tile[i * 4 + 1] = tile[i * 4 + 2] = 0;
          tile[i * 4 + 3] = 255;
        }
      }
      for (let y = 0; y < 4; y++) {
        const py = by * 4 + y;
        if (py >= h) break;
        for (let x = 0; x < 4; x++) {
          const px = bx * 4 + x;
          if (px >= w) break;
          out.set(tile.subarray((y * 4 + x) * 4, (y * 4 + x) * 4 + 4), (py * w + px) * 4);
        }
      }
    }
}
