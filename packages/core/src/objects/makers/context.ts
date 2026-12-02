/**
 * What a maker is given (objects/composed.ts builds it once per build): the body's frame, the kit, the level of
 * detail, the decks and spaces the shell declares, every part resolved to where it stands (masts at their stations,
 * attachments to the part they stand on), and the stations along the main deck the makers before it took. A maker is
 * a function of its part and this context: it returns `Part`s of the recipe framework (objects/recipe.ts), so the
 * budget, packing, facing and unflicker are the framework's.
 */
import type { Arrangement } from "../../arrange/piece";
import { transform } from "../../arrange/transform";
import type {
  ObjectBay,
  ObjectDeck,
  ObjectFitting,
  ObjectLineEnd,
  ObjectMake,
  ObjectPart,
  ObjectRig,
  ObjectSails,
} from "../../contracts/plan";
import { deckAt, type BodyFrame } from "../body";
import type { ObjectKit } from "../kit";
import type { BuiltObject, Condition, Part, Space, Surface } from "../recipe";

/**
 * A fitting a preset may ask for beyond the plan word's: things only a body without rooms carries (a hatch with its
 * coaming, deck cargo, a shelter, a steering sweep). The plan word lists only what a placed object builds.
 */
export type ComposedFitting = ObjectFitting | "hatch" | "cargo" | "shelter" | "sweep";

/**
 * A part as the makers read it: the plan word's `ObjectPart`, widened for presets (a spar at `along: 0` is a boom
 * aft, which only a body without rooms carries; the fittings of `ComposedFitting`).
 */
export interface ComposedPart {
  readonly id: string;
  readonly make: ObjectMake;
  readonly at?:
    | { readonly along: number; readonly across?: number; readonly deck?: ObjectDeck }
    | { readonly on: string; readonly where: "foot" };
  readonly size?: { readonly height?: number; readonly length?: number; readonly width?: number };
  readonly repeat?: { readonly count?: number; readonly pitch?: number };
  /** A line's two ends. */
  readonly from?: ObjectLineEnd;
  readonly to?: ObjectLineEnd;
  readonly opts?: {
    readonly sails?: ObjectSails;
    readonly bay?: ObjectBay;
    readonly fitting?: ComposedFitting;
  } & Omit<NonNullable<ObjectPart["opts"]>, "sails" | "bay" | "fitting">;
}

/** A mast resolved: its station on the frame (whole tiles), height over its deck, yards bottom up, sails. */
export interface ResolvedMast {
  readonly id: string;
  /** Its index among the object's masts (its parts are named `mast <index + 1>`). */
  readonly index: number;
  readonly x: number;
  /** The station it was asked for, when the build moved it (off an open waist, clear of a cabin's door). */
  readonly askedX?: number;
  readonly height: number;
  readonly yards: readonly { readonly y: number; readonly length: number }[];
  readonly sails: ObjectSails;
  /** How its sails hang: across the body on yards, along it on a boom and gaff, battened panels, or none. */
  readonly rig: ObjectRig;
  /** The share of its height it stands to when broken (stated, else a derelict body's at random), else null. */
  readonly broken: number | null;
}

export interface MakerContext {
  readonly frame: BodyFrame;
  readonly kit: ObjectKit;
  readonly lod: number;
  readonly surfaces: readonly Surface[];
  readonly spaces: readonly Space[];
  readonly parts: readonly ComposedPart[];
  /** The masts, in part order. */
  readonly masts: readonly ResolvedMast[];
  /** Stations (frame x) along the main deck already taken: masts, a site's lanes, then what each maker adds. */
  readonly busy: number[];
  /**
   * What a maker says about a part it built less of than asked, or nothing of, in the plan's words: how much it built
   * (empty when nothing) and the actual reason. Read by the composed recipe (objects/composed.ts).
   */
  readonly notes: Map<string, { readonly built: string; readonly why: string }>;
  /** What a part by hint became, in the plan's words ("Barrel 01", 0.6 x 0.6 x 0.8 tiles, facing out), by part id. */
  readonly made: Map<string, string>;
  /**
   * What each part's maker built, by part id, as it was built (every maker but `line` runs first): the geometry a line
   * fixed to a part reads its anchor points from (makers/line.ts `lineEnd`), never a copy of that maker's numbers.
   */
  readonly built: Map<string, readonly Part[]>;
  /** Where each line was fixed, two ends a side (objects/recipe.ts Draft.anchors). */
  readonly anchors: Map<string, Array<{ readonly x: number; readonly y: number; readonly z: number }>>;
  /** Builds a whole small object (a ship's boat) through the same makers. */
  readonly buildWhole: (parts: readonly ComposedPart[], body: WholeBody) => BuiltObject;
  /** The map surface under a point of the frame, off the object (objects/composed.ts ComposedParams.ground). */
  readonly ground?: GroundAt;
}

/**
 * The height (frame y) of the map surface actually under a point (x along, z across) of an object's frame where it
 * stands, and what it is in the plan's words ("the water", "area \"quay\"", "the ground"): the quay's top, the
 * ground's, the water's surface; null where the map has nothing there. A site knows it
 * (resolve/objectSite.ts); an object built outside a map has none, and a point off it stands at the deck on its rim.
 */
export type GroundAt = (x: number, z: number) => { readonly y: number; readonly what: string } | null;

/** The body of a small whole object a maker builds (a ship's boat). */
export interface WholeBody {
  readonly length: number;
  readonly seed: string;
  readonly budget: number;
  readonly condition: Condition;
}

export type Maker = (part: ComposedPart, ctx: MakerContext) => Part[];

/** An arrangement stood on the deck at station x, z across. */
export const onDeck = (d: BodyFrame, a: Arrangement, x: number, z: number): Arrangement =>
  transform(a, { dx: x, dz: z, dy: deckAt(d, x) });

/** The main mast (the tallest, the first of equals) and the mast nearest forward of it. */
export function mainMasts(masts: readonly ResolvedMast[]): {
  main: ResolvedMast | undefined;
  fore: ResolvedMast | undefined;
} {
  const main = masts.reduce<ResolvedMast | undefined>(
    (m, q) => (!m || q.height > m.height ? q : m),
    undefined,
  );
  const fore = main
    ? masts
        .filter((q) => q.x > main.x)
        .reduce<ResolvedMast | undefined>((m, q) => (!m || q.x < m.x ? q : m), undefined)
    : undefined;
  return { main, fore };
}
