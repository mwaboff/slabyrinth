/**
 * How well a stock piece answers free words (a custom feature's hint, a composed object's part by hint): the one
 * ranking both callers use (compile/realize/features.ts `customAsset`, objects/lexicon.ts `findByHint`). A name must
 * hold every word of the hint; among those the ranking reads facts the palette and the catalog already hold, not words
 * of the name:
 *   - the palette's own classification: a piece whose role names the thing ("cannon" in ship.cannon) over one listed
 *     under another ("cannon pile" in ship.shot, "Anchor wheel" in ship.capstan);
 *   - a whole standalone thing over a part of a structure or its remains: a tile (the catalog's kind) or a piece of a
 *     structure's or a ruin's role family (STRUCTURE_FAMILIES: "Tent Roof" in canopy.awning, a wagon wheel in
 *     ruin_prop) ranks after any whole thing;
 *   - where such a piece normally stands: a piece of the role family the place belongs to (a ship's deck: ship.*, the
 *     steering wheel over a wagon's) first;
 *   - a thing a person stands beside on a deck: no post-shaped fixture taller than a person (a street lamp, a column),
 *     nothing over 2.5 tall;
 *   - the size asked, when one is given; then the plainest name.
 * One word list stays, the last resort: words that name many of the thing (a pile, a row), which nothing else tells
 * from a catalog entry (it carries no count and no role).
 */
import type { RoleName } from "../contracts/compiler";
import { roleFamily } from "./roles";

/** The words of a hint a piece's name must hold: each of three letters or more, a plural's s dropped. */
export function hintWords(hint: string): string[] {
  return hint
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3)
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));
}

/**
 * Role families whose pieces are parts of a structure or the ground (walls, roofs, floors, canopies, posts of a
 * facade) or the remains of things (ruins): never a whole thing to stand somewhere by itself.
 */
export const STRUCTURE_FAMILIES: ReadonlySet<string> = new Set([
  "balcony",
  "bed",
  "bridge",
  "canopy",
  "cap",
  "chimney",
  "chimney_top",
  "cliff",
  "corner_pier",
  "crenel",
  "facade",
  "facade_post",
  "fill",
  "finial",
  "fire_escape",
  "floor",
  "footing",
  "gate",
  "ledge",
  "link",
  "marking",
  "opening",
  "over_door",
  "parapet",
  "pier",
  "porch_post",
  "ramp",
  "roof",
  "roof_clutter",
  "roof_terrace",
  "ruin_block",
  "ruin_growth",
  "ruin_prop",
  "ruin_rubble",
  "sign_band",
  "stall",
  "stairs",
  "stairs_block",
  "step",
  "wall",
  "wall_light",
  "wall_pipe",
  "wall_post",
  "wall_unit",
  "window",
]);

/** The last resort: words that name many of the thing, not one (a catalog entry carries no count). */
const MANY = ["pile", "stack", "heap", "row", "line", "set"];

/** A candidate piece: its name and collider size (x along, z across, y tall), and what its source knows of it. */
export interface HintPiece {
  readonly name: string;
  readonly size: { readonly x: number; readonly y: number; readonly z: number };
  /** The palette role it is listed under (a palette's piece). */
  readonly role?: RoleName;
  /** The catalog's kind (a catalog entry): a tile is part of a structure or the ground. */
  readonly kind?: "tile" | "prop";
}

/** Where the thing will stand, and how big it was asked to be (tiles), when known. */
export interface HintPlace {
  /** On a deck: a thing a person stands beside (no tall fixture, nothing over 2.5 tall). */
  readonly onDeck?: boolean;
  /** The role family of the place it stands in (a ship's deck: "ship"): its own pieces first. */
  readonly family?: string;
  /** The size asked: along, across, tall. */
  readonly size?: { readonly x?: number; readonly z?: number; readonly y?: number };
}

/** The rank of a piece for the hint (lower is better), or null when its name does not hold every word. */
export function hintRank(hint: string, piece: HintPiece, place: HintPlace = {}): number | null {
  const words = hintWords(hint);
  const n = piece.name.toLowerCase();
  const startsAny = (ws: readonly string[], w: string): boolean => ws.some((x) => x.startsWith(w));
  // every hint word begins a word of the name ("tent" is not in "Extention")
  const nameWords = n.split(/[^a-z]+/).filter((w) => w.length >= 3);
  if (words.length === 0 || !words.every((w) => startsAny(nameWords, w))) return null;
  const size = piece.size;
  let r = 0;
  const family = piece.role !== undefined ? roleFamily(piece.role) : null;
  // the palette's own classification names the thing
  const roleWords = (piece.role ?? "").toLowerCase().split(/[^a-z]+/);
  if (piece.role !== undefined && words.some((w) => startsAny(roleWords, w))) r -= 40;
  // a part of a structure or its remains, after any whole thing
  if (piece.kind === "tile" || (family !== null && STRUCTURE_FAMILIES.has(family))) r += 100;
  // where such a piece normally stands
  if (place.family !== undefined && family === place.family) r -= 30;
  // many of the thing (the last resort: no fact says so)
  r += 100 * MANY.filter((w) => nameWords.some((nw) => nw.startsWith(w)) && !words.includes(w)).length;
  if (place.onDeck) {
    // a fixture shaped as a post taller than a person (a street lamp, a column) stands on ground, not on a deck
    if (size.y > 1.5 && 2 * Math.max(size.x, size.z) <= size.y) r += 60;
    if (size.y > 2.5) r += 40 * (size.y - 2.5);
  }
  const want = place.size;
  if (want) {
    const off = (a: number | undefined, b: number): number =>
      a === undefined ? 0 : Math.abs(Math.log(Math.max(0.1, b) / Math.max(0.1, a)));
    r +=
      30 *
      (off(want.x, Math.max(size.x, size.z)) + off(want.z, Math.min(size.x, size.z)) + off(want.y, size.y));
  }
  // the plainest name: the fewest other words, then the shortest
  r += 5 * (nameWords.length - words.length) + 0.01 * n.length;
  return r;
}
