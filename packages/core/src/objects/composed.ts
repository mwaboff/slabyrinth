/**
 * The composed recipe (generator 7's `Level.objects`, and every preset that writes a body and parts: objects/vessel.ts):
 * a thing is its body and the parts that make it, each built by the maker its `make` names (objects/makers/). One build:
 *   1. the body's frame (objects/body.ts), its decks and the spaces under them;
 *   2. the parts resolved before any is built: masts at their stations (whole tiles; a mast over a flat body's open
 *      waist steps on the deck just forward of it), attachments to the part they stand on;
 *   3. every part made in the order written, each maker seeing the stations the makers before it took;
 *   4. parts of one name merged (a fitting on each mast is one part of the build), then packed with the hull and the
 *      decks first (`PACK_FIRST`: `unflicker` settles the cap and railing before the courses, and the packing keeps the
 *      hull and the decks it carries in the first instance, the keel last of them so a second instance can open on the
 *      ground), and the draft turned to face +z.
 * The recipe framework (objects/recipe.ts) holds the budget, the levels of detail and unflicker. Deterministic.
 */
import { placedBox } from "../arrange/piece";
import type { ComposedObject, ObjectEnd, ObjectForm } from "../contracts/plan";
import { isDecked, objectForm, objectRaised, objectStoreys } from "../plan/composedObjects";
import { generatorProfile } from "../plan/generator";
import { hashUnitMixed } from "../util/hash";
import { houseSpaces } from "./makers/onDeck";
import {
  RAISED_MIN,
  WAIST_MIN,
  bodyFrame,
  bodyWays,
  deckInset,
  decksOf,
  kitBeams,
  kitGridLength,
  kitHullOf,
  sideAt,
  waterlineOf,
  type BodyFrame,
  type BodySpec,
} from "./body";
import type { ObjectKit } from "./kit";
import {
  MAKERS,
  unbuiltWhy,
  mastHeightOf,
  mastStages,
  yardsOf,
  type ComposedPart,
  type GroundAt,
  type MakerContext,
  type ResolvedMast,
} from "./makers";
import { closedOutline } from "./outline";
import {
  buildObject,
  turnDraft,
  type BuiltObject,
  type Draft,
  type ObjectParams,
  type ObjectRecipe,
  type Part,
  type SlotDef,
} from "./recipe";

/** A composed object's parameters: its size is the body's length. */
export interface ComposedParams extends ObjectParams {
  readonly form: ObjectForm;
  readonly beam?: number;
  readonly back: ObjectEnd;
  readonly front?: ObjectEnd;
  readonly freeboard?: number;
  readonly sheer?: number;
  readonly raised: BodySpec["raised"];
  readonly storeys?: BodySpec["storeys"];
  readonly wealth?: BodySpec["wealth"];
  readonly draft?: number;
  readonly raisedLift?: number;
  readonly interior?: boolean;
  readonly clear?: readonly number[];
  readonly gangway?: BodySpec["gangway"];
  readonly parts: readonly ComposedPart[];
  /** The map surface under the frame where the object stands (a site gives it: resolve/objectSite.ts), for lines. */
  readonly ground?: GroundAt;
}

/** The body spec a composed object's frame is read from. */
export function bodySpecOf(p: ComposedParams): BodySpec {
  return {
    length: p.size,
    form: p.form,
    ...(p.beam !== undefined ? { beam: p.beam } : {}),
    back: p.back,
    ...(p.front !== undefined ? { front: p.front } : {}),
    ...(p.freeboard !== undefined ? { freeboard: p.freeboard } : {}),
    ...(p.sheer !== undefined ? { sheer: p.sheer } : {}),
    raised: p.raised,
    ...(p.storeys !== undefined ? { storeys: p.storeys } : {}),
    ...(p.wealth !== undefined ? { wealth: p.wealth } : {}),
    ...(p.draft !== undefined ? { draft: p.draft } : {}),
    ...(p.raisedLift !== undefined ? { raisedLift: p.raisedLift } : {}),
    ...(p.interior !== undefined ? { interior: p.interior } : {}),
    ...(p.clear !== undefined ? { clear: p.clear } : {}),
    ...(p.gangway !== undefined ? { gangway: p.gangway } : {}),
    ...(p.condition !== undefined ? { condition: p.condition } : {}),
    seed: p.seed,
  };
}

/**
 * The plan word's object as the composed recipe's parameters: the body's defaults asked of plan/composedObjects.ts;
 * a decked body placed as a site has rooms aboard.
 */
export function composedParamsOf(obj: ComposedObject, seed: string | number): ComposedParams {
  const b = obj.body;
  const raised = objectRaised(b);
  return {
    size: b.length,
    seed,
    form: objectForm(b),
    ...(b.beam !== undefined ? { beam: b.beam } : {}),
    back: b.back ?? "square",
    ...(b.front !== undefined ? { front: b.front } : {}),
    ...(b.freeboard !== undefined ? { freeboard: b.freeboard } : {}),
    ...(b.sheer !== undefined ? { sheer: b.sheer } : {}),
    raised: { back: raised.includes("back"), front: raised.includes("front") },
    ...(isDecked(b) ? { storeys: objectStoreys(b) } : {}),
    interior: isDecked(b),
    ...(obj.condition !== undefined ? { condition: obj.condition } : {}),
    parts: obj.parts,
  };
}

/** How far (tiles) a mast keeps from a raised deck's break when the body has rooms aboard (the cabin's door is there). */
const BREAK_CLEAR = 2;

/** The masts resolved on the frame (see the file header), in part order. */
export function resolveMasts(
  d: BodyFrame,
  parts: readonly ComposedPart[],
  /** The generator whose switches apply (none: a preset outside a plan, as the oldest builds it). */
  generator?: number,
): ResolvedMast[] {
  const L = d.plan.length;
  const out: ResolvedMast[] = [];
  for (const p of parts) {
    const sized = generator !== undefined && generatorProfile(generator).mastsFromBody;
    if (p.make !== "mast" || p.at === undefined || !("along" in p.at)) continue;
    // a stated height, else (generator 7, `mastsFromBody`) the body's for a mast at its place along
    const height = p.size?.height ?? (sized ? mastHeightOf(d, p.at.along) : undefined);
    if (height === undefined) continue;
    const asked = Math.round(p.at.along * L - L / 2);
    const rig = p.opts?.rig ?? "square";
    let x = asked;
    const oh = d.openHold;
    const margin = d.hull ? 2 : 1;
    if (oh && x > oh[0] - margin && x < oh[1] + margin) x = oh[1] + margin;
    // with rooms aboard a raised deck's break holds the cabin's door from the main deck: a mast keeps two tiles clear of
    // it, on the side it was asked for (the door and the cell in front of it stay walkable)
    if (d.interior)
      for (const r of [d.aft, d.fore])
        if (r && Math.abs(x - r.x) < BREAK_CLEAR) x = x >= r.x ? r.x + BREAK_CLEAR : r.x - BREAK_CLEAR;
    out.push({
      id: p.id,
      index: out.length,
      x,
      ...(x !== asked ? { askedX: asked } : {}),
      height,
      yards: yardsOf(height, 2 * d.plan.halfBeam, rig, sized),
      sails: p.opts?.sails ?? "furled",
      rig,
      // a stated break, else a derelict body's masts at a height of their own (0.35..0.65 of it)
      broken:
        p.opts?.broken ??
        (d.condition !== "derelict"
          ? null
          : generator !== undefined && generatorProfile(generator).mastsOwnBreak
            ? 0.35 + 0.3 * hashUnitMixed("broken", d.seed, p.id)
            : 0.5),
    });
  }
  // generator 7 (`sailShapes`): on a ship whose other masts are square-rigged, a fore-and-aft mast carries its gaff sail
  // over its lower stage and square sails over that (a mizzen)
  if (
    generator !== undefined &&
    generatorProfile(generator).sailShapes &&
    out.some((q) => q.rig === "square")
  )
    return out.map((q) => {
      if (q.rig !== "fore_and_aft") return q;
      const lower = mastStages(q.height)[0]?.to ?? q.height;
      const yards = yardsOf(q.height, 2 * d.plan.halfBeam, "square", true).filter((y) => y.y > lower + 0.5);
      return yards.length > 0 ? { ...q, yards } : q;
    });
  return out;
}

/** The frame and the masts of a composed object, as its build reads them (a site lays its lanes by them). */
export function composedLayout(
  p: ComposedParams,
  kit: ObjectKit,
): { frame: BodyFrame; masts: ResolvedMast[] } {
  const frame = bodyFrame(bodySpecOf(p), kit);
  return { frame, masts: resolveMasts(frame, p.parts, kit.generator) };
}

/** The parts listed first, in this order (see the file header). */
const PACK_FIRST = [
  "cap rail",
  "bulwark rail",
  "hull",
  "hull storeys",
  "stem and stern",
  "raised sides",
  "joint plugs",
  "stem",
  "sternpost",
  "decks",
  "breaks",
  "wale",
  "keel",
];

/** Consecutive parts of one name and kind made one (a fitting on each mast is one part of the build). */
function mergeNamed(parts: readonly Part[]): Part[] {
  const out: Part[] = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    if (
      last &&
      last.name === p.name &&
      last.slot === p.slot &&
      last.rung === p.rung &&
      last.kind === p.kind &&
      last.hold === p.hold
    )
      out[out.length - 1] = { ...last, pieces: [...last.pieces, ...p.pieces] };
    else out.push(p);
  }
  return out;
}

export const COMPOSED_SLOTS: Readonly<Record<string, SlotDef>> & {
  readonly mass: SlotDef;
  readonly supports: SlotDef;
  readonly face: SlotDef;
  readonly top: SlotDef;
} = {
  mass: {
    doc: "the hull: the ship kit's hull tiles on the grid and a raised deck's kit walls, else bands and joint plugs",
  },
  supports: { doc: "stem post, stern post (the banded hull)" },
  face: { doc: "the bulwark: the kit's rail tiles, curved bow and stern rail, else cap rail and railing" },
  top: { doc: "masts, yards, bowsprit, boom" },
  trim: { doc: "the wale" },
  frame: { doc: "the keel" },
  deck: { doc: "walkable decks, the breaks' bulkheads and steps" },
  sails: { doc: "set (the kit's sails, else pale cloth) or furled sails" },
  rigging: { doc: "shrouds with ratlines (the kit's), a pennant" },
  stowage: {
    doc: "mast fittings, deck kits, cannon, capstan, helm, anchors, lanterns, hatch, cargo, ship's boat, thwarts, oars, shelter, sweep",
  },
};

/**
 * Which hull a decked body was built as, in the plan's words: the ship kit's grid hull (its beam and length on the
 * grid), or planked on 15° facets and why not the kit (no kit tiles in the palettes, a stated freeboard or sheer, a
 * beam the kit does not build, a length off its grid, or a body narrower than the kit's narrowest), with what would.
 */
export function hullSaid(d: BodyFrame, kit: ObjectKit, b: BodySpec): string {
  const beam = String(Math.round(2 * d.plan.halfBeam * 100) / 100);
  const length = String(d.plan.length);
  if (d.hull) return `the ship kit's hull, ${beam} wide and ${length} long (on the kit's grid)`;
  const h = kitHullOf(kit);
  const planked = `planked on 15° facets, ${beam} wide`;
  if (!h) return `${planked}: the theme's palettes have no ship kit hull`;
  const beams = kitBeams(h, b.back);
  const grid = kitGridLength(h, b.length);
  const why: string[] = [];
  if (b.freeboard !== undefined || b.sheer !== undefined) why.push("a freeboard or sheer was stated");
  if (b.beam !== undefined && !beams.some((w) => Math.abs(w - (b.beam ?? 0)) < 1e-9))
    why.push(`the kit's hull is ${beams.map(String).join(" or ")} wide, not ${String(b.beam)}`);
  if (Math.abs(grid - b.length) > 1e-9)
    why.push(`its grid builds lengths like ${String(grid)}, not ${String(b.length)}`);
  if (why.length === 0) why.push(`the body's own beam is narrower than the kit's ${String(beams[0] ?? 8)}`);
  return `${planked}: not the ship kit's hull, since ${why.join(", and ")}; for the kit's, leave the beam unstated or write ${beams.map(String).join(" or ")}, on a length of its grid`;
}

/** One build of a composed object at a level of detail (see the file header). */
export function composedDraft(params: ComposedParams, kit: ObjectKit, lod: number): Draft {
  const d = bodyFrame(bodySpecOf(params), kit);
  // the deck stops at the bulwark: inside the planking, or inside the kit's rail tiles
  const { surfaces, spaces } = decksOf(d, deckInset(d, kit));
  const masts = resolveMasts(d, params.parts, kit.generator);
  const ctx: MakerContext = {
    frame: d,
    kit,
    lod,
    surfaces,
    spaces,
    parts: params.parts,
    masts,
    busy: [...masts.map((m) => m.x), ...d.clear],
    notes: new Map(),
    made: new Map(),
    built: new Map(),
    anchors: new Map(),
    ...(params.ground !== undefined ? { ground: params.ground } : {}),
    buildWhole: (parts, body) =>
      buildObject(
        composed,
        {
          size: body.length,
          seed: body.seed,
          budget: body.budget,
          condition: body.condition,
          form: "open",
          back: "square",
          raised: { back: false, front: false },
          parts,
        },
        kit,
      ),
  };
  // (the shell's and the strake's parts are the body: only they place the object in the map, recipe.ts Part.body)
  // lines last: a line is fixed to points of the parts the other makers built (makers/line.ts lineEnd reads them)
  const build = (p: ComposedPart): Part[] => {
    const out = MAKERS[p.make](p, ctx).map((q): Part =>
      p.make === "shell" || p.make === "band" ? { ...q, body: true } : q,
    );
    ctx.built.set(p.id, out);
    return out;
  };
  // generator 7 (`sparsClearDecks`): the masts after every other part, so their spars and sails read what the others
  // built under them (makers/solids.ts); lines last
  const mastsLast = generatorProfile(kit.generator).sparsClearDecks;
  for (const p of params.parts) if (p.make !== "line" && !(mastsLast && p.make === "mast")) build(p);
  if (mastsLast) for (const p of params.parts) if (p.make === "mast") build(p);
  const made = params.parts.map((p) => ({
    p,
    parts: p.make === "line" ? build(p) : (ctx.built.get(p.id) ?? []),
  }));
  // every part its maker built nothing for, and why (the net under the plan word's rules: objects/makers/unbuilt.ts)
  // a mast the build moved (off an open waist, clear of a cabin's door) says where it stands
  for (const m of masts)
    if (m.askedX !== undefined)
      ctx.notes.set(m.id, {
        built: `at along ${String(Math.round(((m.x + d.plan.length / 2) / d.plan.length) * 100) / 100)}`,
        why:
          d.openHold && m.x === d.openHold[1] + (d.hull ? 2 : 1)
            ? "a mast steps on the deck just forward of a flat body's open waist"
            : "a mast keeps two tiles clear of a raised deck's break, where the cabin's door opens onto the main deck",
      });
  // the raised ends the hull had no room for are the shell's note
  const shell = params.parts.find((p) => p.make === "shell");
  // (every way the shell came out short of what was asked, said together on it)
  const shellSaid: Array<{ built: string; why: string }> = [];
  if (d.dropped.length > 0)
    shellSaid.push({
      built: `without its raised ${d.dropped.join(" and ")}`,
      why: `the hull has no room for it: a raised deck takes ${String(RAISED_MIN)} tiles of the length and the main deck between them at least ${String(WAIST_MIN)}`,
    });
  // the kit's hull has one curved end: a pointed end asked of it is built curved, and said
  const pointedEnds = [
    ...(d.hull && params.front === "pointed" ? ["front"] : []),
    ...(d.hull && params.back === "pointed" ? ["back"] : []),
  ];
  if (pointedEnds.length > 0)
    shellSaid.push({
      built: `with the ship kit's curved end for its pointed ${pointedEnds.join(" and ")}`,
      why: 'the ship kit has one curved end (a round one); write "round", or state a beam off the kit\'s (not 8 or 10) for a planked hull with a pointed end',
    });
  // a planked gun deck in a theme with no gun piece is a closed storey: said on the shell
  if (
    !d.hull &&
    d.storeys.some((s) => s.use === "gun_deck") &&
    !(kit.piece("shipCannon") ?? kit.piece("gun"))
  )
    shellSaid.push({
      built: "with its gun deck closed (no ports, no guns)",
      why: "the theme has no gun piece (the ship kit's cannon)",
    });
  // generator 7 (`hullSaid`): a decked body says which hull it was built as, and what would build the other (an
  // unstated beam chooses silently otherwise)
  if (shell && generatorProfile(kit.generator).hullSaid && isDecked(d))
    ctx.made.set(shell.id, hullSaid(d, kit, bodySpecOf(params)));
  if (shell && shellSaid.length > 0)
    ctx.notes.set(shell.id, {
      built: shellSaid.map((n) => n.built).join(", and "),
      why: shellSaid.map((n) => n.why).join("; "),
    });
  // (a part built short of what it asked is reported the same way, with how much was built: the maker's own note)
  const unbuilt = made.flatMap((m) => {
    const note = ctx.notes.get(m.p.id);
    // (a part the site realises, not pieces, is built: a walled house open to the sky is its room)
    if (m.parts.every((q) => q.pieces.length === 0) && !ctx.made.has(m.p.id))
      return [{ part: m.p.id, why: note?.why ?? unbuiltWhy(m.p, ctx) }];
    return note !== undefined && note.built !== ""
      ? [{ part: m.p.id, why: note.why, built: note.built }]
      : [];
  });
  // the walled houses on deck are rooms the site lays (resolve/objectSite.ts), with rooms aboard only
  const allSpaces = d.interior ? [...spaces, ...houseSpaces(params.parts, d, surfaces)] : spaces;
  const parts = mergeNamed(made.flatMap((m) => m.parts))
    .filter((p) => p.pieces.length > 0)
    .map((p, i) => ({ p, i, o: PACK_FIRST.indexOf(p.name) }))
    .sort((a, b) => (a.o < 0 ? 99 : a.o) - (b.o < 0 ? 99 : b.o) || a.i - b.i)
    .map(({ p }) => p);
  return turnDraft(
    {
      parts,
      footprint: closedOutline(sideAt(d, d.deck)),
      // generator 7 (`hullEndsTuck`): the water meets the hull where it stands at the waterline, its tucked ends in
      // from the deck's (the water stays under an overhanging stern)
      ...(d.tuck.along > 0 ? { waterline: waterlineOf(d) } : {}),
      clearance: 1,
      surfaces,
      spaces: allSpaces,
      ways: bodyWays(d),
      unbuilt,
      made: ctx.made,
      anchors: ctx.anchors,
    },
    -90,
  );
}

export const composed: ObjectRecipe<ComposedParams> = {
  id: "composed",
  doc: "a thing as a body and its parts, each built by the maker its make names (objects/makers/)",
  slots: COMPOSED_SLOTS,
  budget: 2000,
  lods: 3,
  build: composedDraft,
};

/**
 * How long a stretch of a built object's rail a way one cell wide crossing it at station `x` on `side` (+1 left)
 * takes away: every rail piece (the `face` slot) it meets goes whole, so a way across a long piece (the curved bow
 * fence) leaves a long open edge (objects/facing.ts WAY_GAP is the most a way may open). In the built object's frame:
 * the recipe's turn of -90 puts the stations on +z and the left side on -x.
 */
export function bulwarkOpening(obj: BuiltObject, x: number, side: 1 | -1): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of obj.parts) {
    if (p.slot !== "face") continue;
    for (const q of p.pieces) {
      const b = placedBox(q);
      if (b.max.z <= x - 0.5 || b.min.z >= x + 0.5 || -side * (b.min.x + b.max.x) <= 0) continue;
      lo = Math.min(lo, b.min.z);
      hi = Math.max(hi, b.max.z);
    }
  }
  return hi > lo ? hi - lo : 0;
}
