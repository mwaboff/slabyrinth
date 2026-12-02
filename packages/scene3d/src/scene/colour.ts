/**
 * Plain colours by class of piece (design D7). The class is the scene's one classifier (scene/classify.ts: role, layer,
 * material, palette roles, the catalog's and core's own facts), the same the checks read. A small lightness jitter
 * per asset id keeps neighbouring different pieces apart.
 */
import { hashUnitMixed } from "@slabyrinth/core";
import type { ColourClass, Rgb } from "../types/index";
import { pieceClass } from "./classify";

export type { ClassInput, PieceFacts } from "./classify";

/** Every class, in legend order, with its colour and its plain name. */
export const COLOUR_CLASSES: Readonly<Record<ColourClass, { rgb: Rgb; label: string }>> = {
  floor: { rgb: [150, 148, 146], label: "Floor" },
  terrain: { rgb: [138, 106, 74], label: "Natural ground" },
  water: { rgb: [62, 122, 204], label: "Water" },
  wall: { rgb: [196, 182, 160], label: "Wall" },
  opening: { rgb: [232, 162, 44], label: "Door, window, gate" },
  stairs: { rgb: [132, 206, 92], label: "Stairs, ladder" },
  roof: { rgb: [182, 84, 58], label: "Roof" },
  light: { rgb: [250, 226, 84], label: "Light" },
  plant: { rgb: [52, 120, 58], label: "Plant, tree, rock" },
  tall_prop: { rgb: [44, 104, 124], label: "Tall prop" },
  prop: { rgb: [72, 178, 184], label: "Prop" },
  marker: { rgb: [226, 52, 200], label: "Alignment marker" },
  unknown: { rgb: [214, 64, 64], label: "Unknown piece" },
};

/** The class of a piece: scene/classify.ts `pieceClass` (kept under its first name). */
export const colourClass = pieceClass;

/**
 * What not to trust in a true-colour picture: how many pieces are drawn wholly or partly in their by-kind colour
 * (their true colour is not known: unread, a box, a surface whose material says nothing), how many water cells show a
 * by-kind water sheet (water is a board setting, in no slab), and the assets behind most of it.
 */
export interface TrueColourReport {
  pieces: number;
  /** Pieces with any surface in its by-kind colour. */
  fallbackPieces: number;
  /** Of those, pieces wholly in their by-kind colour. */
  wholeFallbackPieces: number;
  /** Water cells drawn with a see-through by-kind water sheet over their bed. */
  waterSheets: number;
  /** The assets with fallback surfaces, most pieces first (at most 12): how many pieces and what share of each. */
  assets: Array<{ uuid: string; name: string; count: number; share: number }>;
}

/** The true-colour report of a scene (null for a by-kind scene). */
export function trueColourReport(scene: {
  colourMode?: string;
  instances: ReadonlyArray<{ uuid: string; name: string; fallbackShare?: number; colourClass: ColourClass }>;
}): TrueColourReport | null {
  if (scene.colourMode !== "true") return null;
  const byAsset = new Map<string, { uuid: string; name: string; count: number; share: number }>();
  let fallbackPieces = 0;
  let wholeFallbackPieces = 0;
  let waterSheets = 0;
  for (const i of scene.instances) {
    if (i.colourClass === "water") waterSheets++;
    const s = i.fallbackShare ?? 0;
    if (s <= 0) continue;
    fallbackPieces++;
    if (s >= 1) wholeFallbackPieces++;
    const a = byAsset.get(i.uuid);
    if (a) a.count++;
    else byAsset.set(i.uuid, { uuid: i.uuid, name: i.name, count: 1, share: Math.round(s * 100) / 100 });
  }
  return {
    pieces: scene.instances.length,
    fallbackPieces,
    wholeFallbackPieces,
    waterSheets,
    assets: [...byAsset.values()]
      .sort((p, q) => q.count - p.count || p.uuid.localeCompare(q.uuid))
      .slice(0, 12),
  };
}

/** The colour of a piece of class `cls`, lightened or darkened up to 8% by its asset id. */
export function pieceColour(cls: ColourClass, uuid: string): Rgb {
  const base = COLOUR_CLASSES[cls].rgb;
  const k = 0.92 + 0.16 * hashUnitMixed("scene3d-colour", uuid);
  return [
    Math.min(255, Math.round(base[0] * k)),
    Math.min(255, Math.round(base[1] * k)),
    Math.min(255, Math.round(base[2] * k)),
  ];
}
