/**
 * The one set of box helpers every layer of scene3d uses, over core's own (compile/geometry.ts `emptyBox`, `growBox`),
 * and the one reading of a piece's paste layer.
 */
import { emptyBox, growBox } from "@slabyrinth/core";
import type { Box3, Scene } from "../types/index";

export { emptyBox, growBox };

export const copyBox = (b: Box3): Box3 => ({ min: { ...b.min }, max: { ...b.max } });

/** The box of some of a scene's pieces (by index; empty when none). */
export function boxOfPieces(scene: Scene, idx: Iterable<number>): Box3 {
  const b = emptyBox();
  for (const i of idx) {
    const a = scene.instances[i]?.aabb;
    if (a) growBox(b, a);
  }
  return b;
}

/** Do two boxes come within `d` of each other? */
export function boxesNear(a: Box3, b: Box3, d: number): boolean {
  return (
    a.max.x + d >= b.min.x &&
    b.max.x + d >= a.min.x &&
    a.max.y + d >= b.min.y &&
    b.max.y + d >= a.min.y &&
    a.max.z + d >= b.min.z &&
    b.max.z + d >= a.min.z
  );
}

/** The gap between two boxes (0 when they meet or overlap). */
export function boxGap(a: Box3, b: Box3): number {
  return Math.hypot(
    Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x),
    Math.max(0, a.min.y - b.max.y, b.min.y - a.max.y),
    Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z),
  );
}

/** A box grown by `d` on every side. */
export function grownBox(b: Box3, d: number): Box3 {
  return {
    min: { x: b.min.x - d, y: b.min.y - d, z: b.min.z - d },
    max: { x: b.max.x + d, y: b.max.y + d, z: b.max.z + d },
  };
}

/** The storey of a paste layer ("storey:<n>"), or null for any other layer. */
export function storeyOf(layer: string): number | null {
  if (!layer.startsWith("storey:")) return null;
  const n = Number(layer.slice("storey:".length));
  return Number.isFinite(n) ? n : null;
}
