/**
 * Which pieces of an install no palette names may stand beside a palette piece in a new map (generator 9): the content
 * of MapPlan.relatives, which the app writes when a plan is made (core palette/relatives.ts joins them to that plan's
 * palettes).
 *
 * A new piece is a relative of a bundled palette's piece when the two are one kind of thing made twice: the same name
 * but for its number, of one kit, stored and used alike (one that gives light, plays an effect or opens is another
 * thing), as large, of one measured shape and outline, facing one way, and of a like colour. How near they must be
 * depends on how they are laid: tiles stand side by side in one floor or wall, so a relative has the same collider,
 * draws the same box, reaches as far on every side and is of nearly the same colour (a paler tile reads as a patch, a
 * taller one as a step, a cut corner as a hole); props stand alone, so a quarter larger or another shade is only
 * variety. What fails any test, or is not measured yet, is left out: the piece search still finds it.
 *
 * There is no list of exceptions. Pieces the code knows something about by sight (core gen/pieceFacts.ts: it gives
 * light, has a front, breaks a floor) have no relatives, since that cannot be assumed of another piece, and neither do
 * the roles core `takesRelatives` leaves out (doors, windows, stairs, lights, roofs, joints, markers ...).
 */
import {
  JOINING_PIECES,
  MEASURED_SIZE_TOLERANCE,
  RelativePieceSchema,
  UNSPECIFIED_LIMITS,
  bundledPalettes,
  pieceFacts,
  pieceWordStem,
  takesRelatives,
  type CatalogAsset,
  type MapPlan,
  type Palette,
} from "@slabyrinth/core";
import { deltaE } from "./colourSpace";
import { FRONT, SHAPE_SIDES, type PieceShape } from "./pieceShape";

type Relatives = NonNullable<MapPlan["relatives"]>;

export const RELATIVE = {
  /**
   * Tiles: how far each side of the drawn box may differ, and how far along and up each side the drawn shape reaches
   * (tiles; worn stone wavers, a cut corner is more), and the colours (CIE76 ΔE; 10 reads as another).
   */
  tile: { drawn: 0.03, side: 0.1, colour: 10 },
  /** Props: how far each side of the collider and of the drawn box may differ, as a share, and the colours. */
  prop: { size: 0.25, colour: 20 },
} as const;

export interface RelativesInput {
  /** The install's catalog. */
  readonly assets: readonly CatalogAsset[];
  /** A piece's measured shape, by lower-case id, read on the collider the catalog gives; undefined: not measured. */
  readonly shapeOf: (id: string) => PieceShape | undefined;
  /** The palettes maps are built with now (bundled and the user's): a piece one of them names is no new piece. */
  readonly palettes: readonly Palette[];
}

/**
 * A piece's name without what only counts it: numbers, sizes ("2x2"), a version ("v2") and a letter at the end ("A").
 * "Floor 1x1 02" and "Floor 1x1 05" are one name; "Floor corner" is another.
 */
export function nameStem(name: string): string {
  const words = name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/\d+\s*x\s*\d+(\s*x\s*\d+)?/g, " ")
    .replace(/\bv\d+\b/g, " ")
    // (a letter right after a number is part of it: "06b")
    .replace(/\d+[a-z]?(?![a-z])/g, " ")
    .split(/[^a-z]+/)
    .filter(Boolean);
  while (words.length > 1 && words.at(-1)?.length === 1) words.pop();
  return words.join(" ");
}

type Xyz = readonly [number, number, number];
const xyz = (v: { x: number; y: number; z: number }): Xyz => [v.x, v.y, v.z];
const drawn = (s: PieceShape): Xyz =>
  [0, 1, 2].map((i) => (s.visible.max[i] ?? 0) - (s.visible.min[i] ?? 0)) as [number, number, number];
const within = (a: Xyz, b: Xyz, by: (of: number) => number): boolean =>
  a.every((v, i) => Math.abs(v - (b[i] ?? 0)) <= by(b[i] ?? 0));
const sureFront = (s: PieceShape): string | null =>
  s.front && s.front.confidence >= FRONT.sure ? s.front.side : null;

/**
 * What the game's own words for a piece say it does: gives light, plays an effect, opens. (That it is animated says
 * nothing: a wall with a turning fan is a wall.)
 */
const DOES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    light: "light lamp lantern torch candle fire campfire bonfire fireplace glow glowing",
    effect: "effect vfx fx smoke steam spark particle",
    opens: "door gate hatch window shutter",
  }).flatMap(([does, words]) => words.split(" ").map((w) => [w, does] as const)),
);
/** What the tags (and the group) of a piece say it does, in one word. */
const does = (a: CatalogAsset): string =>
  [
    ...new Set(
      [a.groupTag, ...a.tags]
        .flatMap((t) => t.split(/[^A-Za-z]+/))
        .flatMap((w) => DOES.get(pieceWordStem(w)) ?? []),
    ),
  ]
    .sort()
    .join();

/** Two outlines seen from above are one, as far as they were read ("other": a prop's that is none of the classes). */
const sameOutline = (a: PieceShape, b: PieceShape, tile: boolean): boolean =>
  (a.outline === b.outline || (!tile && (a.outline === "other" || b.outline === "other"))) &&
  a.inside === b.inside &&
  a.rounded === b.rounded;

/** Both shapes reach as far along and up each side. */
const sameSides = (a: PieceShape, b: PieceShape): boolean =>
  SHAPE_SIDES.every((s) => {
    const [p, q] = [a.ends[s], b.ends[s]];
    return (
      within([p.lo, p.hi, 0], [q.lo, q.hi, 0], () => RELATIVE.tile.side) &&
      within([...p.across, 0], [...q.across, 0], () => RELATIVE.tile.side)
    );
  });

/** How far the new piece's colour is from the palette piece's when it is a relative of it; null when it is none. */
function colourGap(a: CatalogAsset, sa: PieceShape, b: CatalogAsset, sb: PieceShape): number | null {
  if (a.packId !== b.packId || a.folder !== b.folder || a.kind !== b.kind) return null;
  if (a.originAt !== b.originAt || a.interactable !== b.interactable || does(a) !== does(b)) return null;
  if (sa.shape !== sb.shape || sureFront(sa) !== sureFront(sb) || !sa.colour || !sb.colour) return null;
  if (!sameOutline(sa, sb, b.originAt === "minCorner")) return null;
  const alike =
    b.originAt === "minCorner"
      ? within(xyz(a.size), xyz(b.size), () => MEASURED_SIZE_TOLERANCE) &&
        within(xyz(a.boundsCenter), xyz(b.boundsCenter), () => MEASURED_SIZE_TOLERANCE) &&
        within(sa.visible.min, sb.visible.min, () => RELATIVE.tile.drawn) &&
        within(sa.visible.max, sb.visible.max, () => RELATIVE.tile.drawn) &&
        sameSides(sa, sb)
      : within(xyz(a.size), xyz(b.size), (of) => of * RELATIVE.prop.size) &&
        within(drawn(sa), drawn(sb), (of) => of * RELATIVE.prop.size);
  if (!alike) return null;
  const gap = deltaE(sa.colour.rgb, sb.colour.rgb);
  return gap < RELATIVE[b.originAt === "minCorner" ? "tile" : "prop"].colour ? gap : null;
}

/** The palettes' own pieces a new one may stand beside: in a role that takes relatives, whole by itself there. */
function palettePiecesWithRelatives(): Set<string> {
  const out = new Set<string>();
  const known = new Set<string>();
  for (const p of Object.values(bundledPalettes().palettes))
    for (const [role, def] of Object.entries(p.roles))
      for (const v of def.variants) {
        const id = v.asset.toLowerCase();
        if (Object.keys(pieceFacts(v.name)).length > 0) known.add(id);
        if (takesRelatives(role) && (v.parts ?? []).length === 0) out.add(id);
      }
  for (const id of known) out.delete(id);
  return out;
}

/** Every piece a palette names in any way, and the listed ones every catalog's palettes take (core palette/auto.ts). */
function named(palettes: readonly Palette[]): Set<string> {
  const out = new Set(Object.values(JOINING_PIECES).flat());
  for (const p of palettes)
    for (const def of Object.values(p.roles))
      for (const v of def.variants) {
        out.add(v.asset.toLowerCase());
        for (const alt of v.alternates ?? []) out.add(alt.toLowerCase());
        for (const part of v.parts ?? []) out.add(part.asset.toLowerCase());
      }
  return out;
}

/** The relatives of the palettes' pieces in this install, each with the one nearest to it in colour, by id. */
export function relativesOf(o: RelativesInput): Relatives {
  const taken = named([...Object.values(bundledPalettes().palettes), ...o.palettes]);
  const mayHave = palettePiecesWithRelatives();
  const usable = o.assets.filter((a) => !a.deprecated);
  const byStem = new Map<string, CatalogAsset[]>();
  for (const b of usable) {
    if (!mayHave.has(b.uuid.toLowerCase())) continue;
    const stem = nameStem(b.name);
    byStem.set(stem, [...(byStem.get(stem) ?? []), b]);
  }
  const found: Array<[string, Relatives[string]]> = [];
  for (const a of usable) {
    const id = a.uuid.toLowerCase();
    if (taken.has(id) || Object.keys(pieceFacts(a.name)).length > 0) continue;
    const shape = o.shapeOf(id);
    if (!shape) continue;
    let nearest: { of: string; gap: number } | null = null;
    for (const b of byStem.get(nameStem(a.name)) ?? []) {
      const of = b.uuid.toLowerCase();
      const beside = o.shapeOf(of);
      const gap = beside ? colourGap(a, shape, b, beside) : null;
      if (gap === null) continue;
      if (nearest === null || gap < nearest.gap || (gap === nearest.gap && of < nearest.of))
        nearest = { of, gap };
    }
    if (nearest === null) continue;
    const relative = {
      of: nearest.of,
      name: a.name.slice(0, 200),
      size: { ...a.size },
      originAt: a.originAt,
      boundsCenter: { ...a.boundsCenter },
    };
    // (only what a plan may hold: one piece beyond its bounds would have every new plan refused)
    if (RelativePieceSchema.safeParse(relative).success) found.push([id, relative]);
  }
  found.sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0));
  return Object.fromEntries(found.slice(0, UNSPECIFIED_LIMITS.relatives));
}
