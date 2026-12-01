/**
 * Colour arithmetic for the colour view: sRGB <-> linear light (averages are taken in linear light, as a GPU filters an
 * sRGB texture), CIE Lab (D65) and the CIE76 difference ΔE between two colours (about 2.3 is just noticeable; over
 * 10 reads as a different colour).
 */
import type { Rgb } from "../types/index";

/** One sRGB channel (0..255) to linear light (0..1). */
export function toLinear(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** A 256-entry table of toLinear, for the hot loops. */
export const LINEAR: Float32Array = Float32Array.from({ length: 256 }, (_, i) => toLinear(i));

/** Linear light (0..1, clamped) to one sRGB channel (0..255). */
export function toSrgb(l: number): number {
  const v = Math.max(0, Math.min(1, l));
  const s = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(s * 255);
}

export function linearToRgb(r: number, g: number, b: number): Rgb {
  return [toSrgb(r), toSrgb(g), toSrgb(b)];
}

/** CIE L*a*b* (D65 white) of an sRGB colour. */
export function rgbToLab(c: Rgb): [number, number, number] {
  const r = toLinear(c[0]);
  const g = toLinear(c[1]);
  const b = toLinear(c[2]);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** An sRGB colour of CIE L*a*b* (D65), clamped into the sRGB gamut. */
export function labToRgb(L: number, a: number, b: number): Rgb {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const inv = (f: number): number => (f ** 3 > 216 / 24389 ? f ** 3 : (116 * f - 16) / (24389 / 27));
  const x = inv(fx) * 0.95047;
  const y = inv(fy);
  const z = inv(fz) * 1.08883;
  return linearToRgb(
    3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
    -0.969266 * x + 1.8760108 * y + 0.041556 * z,
    0.0556434 * x - 0.2040259 * y + 1.0572252 * z,
  );
}

/** Lightness (L*) a displayed albedo is lifted to at least: near-black stays readable on the dark background. */
export const LEGIBLE_FLOOR = 22;

/**
 * A true colour as the colour view shows it: L* mapped from 0..100 to LEGIBLE_FLOOR..100 (hue and chroma kept), so a
 * black iron piece is a dark grey that its outline and shading still show against the background, and light colours
 * barely move.
 */
export function legible(c: Rgb): Rgb {
  const [L, a, b] = rgbToLab(c);
  return labToRgb(LEGIBLE_FLOOR + L * (1 - LEGIBLE_FLOOR / 100), a, b);
}

/** CIE76 ΔE between two sRGB colours. */
export function deltaE(p: Rgb, q: Rgb): number {
  const a = rgbToLab(p);
  const b = rgbToLab(q);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
