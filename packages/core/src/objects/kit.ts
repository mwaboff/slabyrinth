/**
 * The kit an object recipe builds with: the theme's stand-ins (objects/lexicon.ts, memoized), a seeded piece choice
 * among a stand-in's near candidates, and the record of what stood in for what (the proof's and the report's list of
 * stand-ins used, borrowed, simplified and missing).
 */
import type { Material, ThemeId } from "../contracts/plan";
import { fromVariant, type ArrangePiece } from "../arrange/piece";
import { thinnestDrawnFloor, type PlanRoles } from "../palette/planRoles";
import { GENERIC_THEME } from "../palette/resolve";
import { hashUnitMixed } from "../util/hash";
import { findByHint, findStandIn, STAND_INS, type StandIn, type StandInDef, type StandInId } from "./lexicon";

export interface ObjectKit {
  readonly theme: ThemeId;
  /** The generator the kit's roles are seen by (its palette roles' `minGenerator`; a recipe's switches read it). */
  readonly generator: number;
  /** The stand-in, or null when nothing stands in for it (the part is skipped). */
  standIn(id: StandInId): StandIn | null;
  /** The best candidate of a stand-in, or null. */
  piece(id: StandInId): ArrangePiece | null;
  /** One of the stand-in's near candidates, named by hash parts (variety without a stream), or null. */
  pick(id: StandInId, ...parts: ReadonlyArray<string | number>): ArrangePiece | null;
  /** The near candidates of a stand-in (the mix a `pick` arrangement operator may vary over), best first. */
  mix(id: StandInId): readonly ArrangePiece[];
  /** Every stand-in asked so far and what it found, in asking order. */
  readonly asked: ReadonlyMap<StandInId, StandIn | null>;
  /**
   * A stock piece by free words (objects/lexicon.ts `findByHint`), or null; memoized. With `shape`, only among pieces of
   * that shape (a rope's drop: a piece that hangs straight), memoized by its name.
   */
  byHint(hint: string, shape?: HintShape): ArrangePiece | null;
  /** A piece the theme's palettes list, by its asset id (a kit's joint or filler piece), or null; memoized. */
  byAsset(asset: string): ArrangePiece | null;
  /** Every piece the theme's palettes list (the props a joint's band may be of: arrange/jointsCover.ts); memoized. */
  pieces(): readonly ArrangePiece[];
  /**
   * How thick, drawn, the floor the level paves with `material` in `theme` (default: the kit's) is at least, asked of
   * the palette the build uses as realize asks it (palette/planRoles.ts `thinnestDrawnFloor`); undefined when unknown.
   */
  floorThickness(material: Material, theme?: ThemeId): number | undefined;
}

/** A shape a piece by hint must have, by a name (the memo's key) and its test. */
export interface HintShape {
  readonly name: string;
  readonly accept: (piece: ArrangePiece) => boolean;
}

/**
 * The kit stand-in when the palettes have its pieces (the ship kit, objects/lexicon.ts `kit`), else today's stand-in:
 * the id a recipe asks for, so a recipe without the kit asks exactly as it did before (same ids, same seeded picks).
 */
export function kitOr<K extends StandInId, F extends StandInId>(kit: ObjectKit, want: K, today: F): K | F {
  return kit.standIn(want) ? want : today;
}

/**
 * The kit families each object recipe prefers (data, not recipe code): a stand-in with a form in a preferred family
 * (objects/lexicon.ts `forms`) takes that form when the palettes have it. Empty: the plain stand-ins.
 */
export const OBJECT_KITS: Readonly<Record<string, readonly string[]>> = {
  platform: ["ship"],
};

/**
 * A kit for the theme, preferring the kit families `prefer` (an object's own, `OBJECT_KITS`). The memo lives as long
 * as the kit (one build).
 */
export function createKit(
  roles: PlanRoles,
  theme: ThemeId,
  prefer: readonly string[] = [],
  /** The role family of the place its parts by hint stand in (a vessel's deck: "ship"; objects/body.ts SETTING_FAMILY). */
  hintFamily?: string,
): ObjectKit {
  const asked = new Map<StandInId, StandIn | null>();
  const hinted = new Map<string, ArrangePiece | null>();
  let byId: Map<string, ArrangePiece> | undefined;
  let all: readonly ArrangePiece[] | undefined;
  const formOf = (id: StandInId): StandIn | null => {
    const forms: Readonly<Record<string, string>> | undefined = (STAND_INS[id] as StandInDef).forms;
    for (const family of prefer) {
      const alt = forms?.[family];
      const found = alt !== undefined ? findStandIn(roles, theme, alt as StandInId) : null;
      // the form answers for the stand-in asked (its id), so a recipe never sees which family supplied it
      if (found) return { ...found, id };
    }
    return null;
  };
  const standIn = (id: StandInId): StandIn | null => {
    if (!asked.has(id)) asked.set(id, formOf(id) ?? findStandIn(roles, theme, id));
    return asked.get(id) ?? null;
  };
  const mix = (id: StandInId): readonly ArrangePiece[] => {
    const s = standIn(id);
    return s ? s.pieces.slice(0, Math.max(1, s.near)) : [];
  };
  return {
    theme,
    generator: roles.generator,
    standIn,
    piece: (id) => standIn(id)?.pieces[0] ?? null,
    pick: (id, ...parts) => {
      const m = mix(id);
      return m[Math.floor(hashUnitMixed("standin", id, ...parts) * m.length)] ?? null;
    },
    mix,
    asked,
    byHint: (hint, shape) => {
      const k = `${hint.toLowerCase()}${shape ? `|${shape.name}` : ""}`;
      if (!hinted.has(k))
        hinted.set(
          k,
          findByHint(
            roles,
            theme,
            hint,
            {
              onDeck: true,
              ...(hintFamily !== undefined ? { family: hintFamily } : {}),
            },
            shape?.accept,
          ),
        );
      return hinted.get(k) ?? null;
    },
    byAsset: (asset) => {
      byId ??= assetIndex(roles, theme);
      return byId.get(asset.toLowerCase()) ?? null;
    },
    pieces: () => {
      byId ??= assetIndex(roles, theme);
      all ??= [...byId.values()];
      return all;
    },
    floorThickness: (material, at = theme) => thinnestDrawnFloor(roles, at, material),
  };
}

/**
 * Every piece the theme's palette (and the fallback palette) lists, by its asset id: the first role, in role order,
 * that lists it (the joint closer asks a kit's pieces by asset: arrange/joints.ts).
 */
function assetIndex(roles: PlanRoles, theme: ThemeId): Map<string, ArrangePiece> {
  const out = new Map<string, ArrangePiece>();
  const themes = [roles.paletteTheme(theme), GENERIC_THEME];
  for (const t of themes)
    for (const role of [...roles.roleNames(t)].sort()) {
      const res = roles.resolve(t, role).resolution;
      if (!res) continue;
      for (const v of res.variants) {
        const id = v.wanted.toLowerCase();
        if (!out.has(id)) out.set(id, fromVariant(res.paletteId, role, v));
      }
    }
  return out;
}
