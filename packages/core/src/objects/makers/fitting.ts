/**
 * The `fitting` maker: one thing by its name, where it belongs on the body (the budget goes to function). Each fitting
 * is its own small rule:
 * - coils: belaying fittings round a mast's foot (three, on a ring clear of the mast's base), on the mast it names;
 * - hatch (a preset's, no rooms aboard: with rooms the hatch is the ladder's hole, a link of the level): a grating or
 *   two covers in a plank coaming, in the waist's clear stretch the boat does not take;
 * - capstan: the ship kit's, on the centre line midway between the back deck's break and the main mast;
 * - boat: a ship's boat in the longest clear stretch of a deep body's waist (between two masts, or aft of the main
 *   mast), the ship kit's three boat sections end to end, else a whole small open hull built by the same makers;
 * - helm: the ship kit's, just aft of the raised back deck's break on it (else 2.5 from the back), facing forward;
 * - anchor: the ship kit's, a pair hung outside the bow;
 * - lantern: on the rail, one each side at the back and one at the bow (a decked body);
 * - cargo, shelter, sweep (a preset's, no rooms aboard): crates, sacks and barrels on deck, a shelter aft, a steering
 *   sweep over the back;
 * - thwarts, oars: an open body's two seats across and a pair of oars each side.
 */
import { run } from "../../arrange/along";
import { mirror, ring } from "../../arrange/copies";
import { vary } from "../../arrange/modifiers";
import { polyline } from "../../arrange/path";
import {
  bounds,
  lengthwise,
  single,
  type ArrangePiece,
  type Arrangement,
  type Placed,
} from "../../arrange/piece";
import { generatorProfile } from "../../plan/generator";
import { rest } from "../../arrange/support";
import { transform } from "../../arrange/transform";
import { hashUnitMixed } from "../../util/hash";
import { minOf, pushAll } from "../../util/lists";
import {
  DECK_FLOOR,
  KIT_RAIL,
  deckAt,
  deckInset,
  shellReach,
  shellTop,
  sideAt,
  type BodyFrame,
} from "../body";
import { lineRun } from "./line";
import { yawFacing } from "../facing";
import { kitOr, type ObjectKit } from "../kit";
import { hintFitting } from "./onDeck";
import { closedOutline, halfWidthAt } from "../outline";
import { at, part, piecesOf, type Part } from "../recipe";
import { mainMasts, onDeck, type ComposedPart, type MakerContext } from "./context";

/**
 * The top of the side's rail at station x: the kit's rail tile's top over the deck there, else the planked side's top
 * with its railing and cap rail.
 */
export function railTopAt(d: BodyFrame, kit: ObjectKit, x: number): number {
  const kitRail = kit.piece("shipRail");
  const plank = kit.piece("plank");
  // (a raft has no rail: its deck's edge)
  if (d.form === "raft") return deckAt(d, x);
  return d.hull && kitRail
    ? deckAt(d, x) - (deckAt(d, x) === d.deck ? DECK_FLOOR : 0) + kitRail.variant.geom.size.y
    : shellTop(d, x) +
        (d.railed ? (kit.piece("rail")?.variant.geom.size.y ?? 0) - 0.02 : 0) +
        (plank?.variant.geom.size.y ?? 0.15) -
        0.02;
}

export function makeFitting(p: ComposedPart, ctx: MakerContext): Part[] {
  if (p.opts?.hint !== undefined) return hintFitting(p, ctx);
  switch (p.opts?.fitting) {
    case "coils":
      return coils(p, ctx);
    case "hatch":
      return hatch(ctx);
    case "capstan":
      return capstan(p, ctx);
    case "boat":
      return p.opts.place === "outside" ? slungBoat(p, ctx) : boat(ctx);
    case "helm":
      return helm(ctx);
    case "anchor":
      return anchors(ctx);
    case "lantern":
      return lanterns(ctx);
    case "cargo":
      return cargo(ctx);
    case "shelter":
      return shelter(ctx);
    case "sweep":
      return sweep(ctx);
    case "thwarts":
      return thwarts(ctx);
    case "oars":
      return oars(ctx);
    case undefined:
      return [];
  }
}

const TILT = (d: BodyFrame) => ({ seed: `${d.seed}:cargo`, yaw: 15, along: 0.06, across: 0.06 });

/** Round the foot of the mast it is on, clear of the mast's base: belaying fittings (none in a site's lanes). */
function coils(p: ComposedPart, ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  const on = p.at !== undefined && "on" in p.at ? p.at.on : undefined;
  const m = ctx.masts.find((q) => q.id === on);
  const fitting = kit.piece(kitOr(kit, "shipCoil", "fitting"));
  const pole = kit.piece("pole");
  if (!m || !fitting || !pole) return [];
  const kitFoot = kit.standIn("shipMast")?.pieces.find((q) => q.variant.variant === "base");
  const foot = kitFoot
    ? kitFoot.measures.length
    : d.form === "deep"
      ? 1.15 * pole.measures.length
      : pole.measures.length;
  const r = foot / 2 + 0.45;
  // (none in a lane the site keeps clear: a ladder's arrival and the cells beside it)
  const feet = onDeck(
    d,
    ring(single(fitting), { count: 3, radius: r, start: 30 + 60 * hashUnitMixed(d.seed, "foot", m.x) }),
    m.x,
    0,
  ).filter((q) => !d.clear.some((c) => Math.abs(q.x - c) < 1.5));
  return [part("mast fittings", "stowage", feet, { rung: 100, kind: "detail" })];
}

/**
 * The waist's clear stretches (between the main mast and the one forward of it; aft of the main mast to the back
 * deck's break) and which the boat and the hatch take: the boat the first long enough with no lane in it (when the
 * body carries a boat), the hatch the other.
 */
function waist(ctx: MakerContext): { boatAt: [number, number] | null; hx: number; boatLength: number } {
  const d = ctx.frame;
  const L = d.plan.length;
  const half = L / 2;
  const { main, fore } = mainMasts(ctx.masts);
  const boatLength = Math.min(6, Math.max(4.5, 0.17 * L));
  const stretches: [number, number][] = [];
  if (main && fore) stretches.push([main.x + 1.2, fore.x - 1.2]);
  if (main) stretches.push([(d.aft?.x ?? -half + 2) + 0.6, main.x - 1.2]);
  // generator 7 (`boatsWhole`): a body with no mast has its whole main deck between its ends (or raised decks)
  if (!main && generatorProfile(ctx.kit.generator).boatsWhole)
    stretches.push([(d.aft?.x ?? -half + 2) + 0.6, (d.fore?.x ?? half - 3) - 0.6]);
  const carries = ctx.parts.some((q) => q.make === "fitting" && q.opts?.fitting === "boat");
  // never over a lane the site keeps clear (a hatch's ladder, the gangway)
  const boatAt = carries
    ? (stretches.find(([a, b]) => b - a >= boatLength && !d.clear.some((c) => c > a - 1 && c < b + 1)) ??
      null)
    : null;
  const hatchAt = stretches.find((s) => s !== boatAt && s[1] - s[0] >= 2.6);
  return {
    boatAt,
    hx: hatchAt ? Math.round((hatchAt[0] + hatchAt[1]) / 2) : Math.round(0.1 * L),
    boatLength,
  };
}

/** The hatch (no rooms aboard): the kit's grating, else two flat covers, in a plank coaming; its station is taken. */
function hatch(ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  if (!ctx.surfaces.some((s) => s.id === "deck")) return [];
  const { hx } = waist(ctx);
  ctx.busy.push(hx);
  const cover = kit.piece("hatch");
  const plank = kit.piece("plank");
  if (!cover || !plank || d.interior) return [];
  const grating = kit.piece("shipGrating");
  const covers = grating
    ? onDeck(d, single(grating), hx, 0)
    : [-0.5, 0.5].flatMap((dz) => onDeck(d, single(cover), hx, dz));
  const coaming = transform(
    run(lengthwise(plank), {
      path: polyline(
        [
          [hx - 1.15, -1.15],
          [hx + 1.15, -1.15],
          [hx + 1.15, 1.15],
          [hx - 1.15, 1.15],
        ],
        true,
      ),
      overlap: 0.05,
    }),
    { dy: d.deck },
  );
  return [part("hatch", "stowage", [...coaming, ...covers], { rung: 100, kind: "detail" })];
}

/**
 * The capstan (the ship kit's) on the centre line midway between the back deck's break, whose door has its apron, and
 * the main mast; only where that stretch leaves the door's two cells and the mast's foot clear.
 */
function capstan(p: ComposedPart, ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  const main = ctx.surfaces.find((s) => s.id === "deck");
  const piece = kit.piece("shipCapstan");
  if (!main || !piece || !d.hull) return [];
  const xs = main.polygon.map((q) => q[0]);
  const breakX = d.aft?.x ?? minOf(xs);
  const mast = mainMasts(ctx.masts).main;
  const cx = mast ? (breakX + mast.x) / 2 : breakX + 3;
  if (cx - breakX < 2 + piece.measures.length / 2) {
    ctx.notes.set(p.id, {
      built: "",
      why: "the tallest mast stands too close to the raised back deck's break: the capstan needs about 3 tiles of deck between them (its door's apron and its own foot)",
    });
    return [];
  }
  if (ctx.busy.some((b) => Math.abs(b - cx) < 1.6)) {
    ctx.notes.set(p.id, {
      built: "",
      why: "its place midway between the raised back deck's break and the tallest mast is taken (a mast, the hatch, a way across or a bay row's station)",
    });
    return [];
  }
  ctx.busy.push(cx);
  return [part("capstan", "stowage", [at(piece, cx, d.deck, 0)], { rung: 100, kind: "detail" })];
}

/** The ship's boat in the waist (see `waist`): the kit's boat sections, else a whole small open hull. */
/**
 * A ship's boat slung outside the rail (generator 7, `boatsWhole`): the same small boat the waist would stow, built
 * whole, hung along the side it is asked for (`opts.side`, default left) from two davits at the rail, its keel a
 * little under the rail's top, clear of the hull's side; on any decked body with a waist long enough for it.
 */
function slungBoat(p: ComposedPart, ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  if (!generatorProfile(kit.generator).boatsWhole) return boat(ctx);
  const { boatAt, boatLength } = waist(ctx);
  const s = p.opts?.side === "right" ? -1 : 1;
  // (outside the rail it needs only a stretch of the side clear of masts and the gangway's port on that side: the
  // waist's lanes on deck are not in its way)
  const half = d.plan.length / 2;
  const free = (x: number): boolean =>
    ctx.masts.every((m) => Math.abs(m.x - x) > boatLength / 2 + 0.6) &&
    !(d.gangway && d.gangway.side === s && Math.abs(d.gangway.x - x) < boatLength / 2 + 1) &&
    Math.abs(x) < half - boatLength / 2 - 2;
  const candidates = [
    ...(boatAt ? [(boatAt[0] + boatAt[1]) / 2] : []),
    ...Array.from(
      { length: Math.max(0, Math.floor(d.plan.length) - 3) },
      (_, k) => -half + 2 + boatLength / 2 + k,
    ),
  ];
  const bx = candidates.find(free);
  if (bx === undefined) {
    ctx.notes.set(p.id, {
      built: "",
      why: "no stretch of the side clear of masts and the gangway is long enough for it",
    });
    return [];
  }
  const whole = ctx.buildWhole(
    [
      { id: "hull", make: "shell" },
      { id: "thwarts", make: "fitting", opts: { fitting: "thwarts" } },
    ],
    { length: boatLength, seed: `${d.seed}:boat`, budget: 400, condition: d.condition },
  );
  const pieces = piecesOf(whole);
  if (pieces.length === 0) return [];
  // (the whole boat's frame runs along z; turned a quarter it runs along the ship)
  const turned = transform(pieces, { turn: 90 });
  const box = bounds(turned);
  const rail = railTopAt(d, kit, bx);
  // its keel a little under the rail's top; its inboard side clear of the shell's reach along its whole length and
  // height (objects/body.ts `shellReach`: the outline at each height with the skin laid on it), on any body form
  const bottom = rail - 0.6;
  const top = bottom + box.max.y - box.min.y;
  const x0 = bx - (box.max.x - box.min.x) / 2;
  const x1 = bx + (box.max.x - box.min.x) / 2;
  const clear = shellReach(d, kit, x0, x1, bottom, top) + OUTBOARD_CLEAR;
  const zc = s > 0 ? clear - box.min.z : -clear - box.max.z;
  const hung = transform(turned, { dx: bx - (box.min.x + box.max.x) / 2, dy: bottom - box.min.y, dz: zc });
  const out = [part("ship's boat", "stowage", hung, { rung: 200, kind: "detail", hold: "fastened" })];
  pushAll(out, davits(ctx, bx, boatLength, s, s * (clear + (box.max.z - box.min.z) / 2), top));
  return out;
}

/** How far a part carried outboard stands off the body's shell (tiles). */
const OUTBOARD_CLEAR = 0.15;

/**
 * A pair of davits for a boat hung outboard at station `bx`: each a post standing on the deck inside the rail, tall
 * enough to clear the boat's gunwale (`top`), an arm along its top out over the boat's centre (`zBoat`), and the falls
 * hanging from the arm's end to the gunwale (the line maker's run: objects/makers/line.ts).
 */
function davits(
  ctx: MakerContext,
  bx: number,
  boatLength: number,
  s: 1 | -1,
  zBoat: number,
  top: number,
): Part[] {
  const { frame: d, kit } = ctx;
  const post = kit.piece("post") ?? kit.piece("pole");
  const plank = kit.piece("plank");
  if (!post || !plank) return [];
  const deck = deckAt(d, bx);
  const inner = halfWidthAt(closedOutline(sideAt(d, deck)), bx) - deckInset(d, kit) - 0.3;
  const zPost = s * inner;
  const ph = post.variant.geom.size.y;
  // as many posts stacked as stand the arm a little over the gunwale
  const stack = Math.max(1, Math.ceil((top + 0.5 - deck) / (ph - 0.05)));
  const armY = deck + stack * (ph - 0.05) + 0.05 - plank.variant.geom.size.y;
  const posts: Placed[] = [];
  const arms: Placed[] = [];
  const falls: Placed[] = [];
  const hanging = kit.piece("shipRopeHanging") ?? kit.piece("pole");
  for (const e of [-1, 1]) {
    const x = bx + e * 0.35 * boatLength;
    for (let k = 0; k < stack; k++) posts.push(at(post, x, deck + k * (ph - 0.05), zPost));
    pushAll(
      arms,
      transform(
        run(lengthwise(plank), {
          path: polyline([
            [x, zPost],
            [x, zBoat],
          ]),
          overlap: 0.05,
        }),
        { dy: armY },
      ),
    );
    const fall = lineRun(
      { rope: null, upright: hanging },
      { x, y: armY, z: zBoat },
      { x, y: top, z: zBoat },
      0,
    );
    pushAll(falls, fall.pieces);
  }
  const parts = [
    part("davits", "stowage", posts, { rung: 200, kind: "detail" }),
    part("davit arms", "stowage", arms, { rung: 200, kind: "detail", hold: "fastened" }),
  ];
  if (falls.length > 0)
    parts.push(part("davit falls", "rigging", falls, { rung: 200, kind: "detail", hold: "fastened" }));
  return parts;
}

function boat(ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  if (d.form !== "deep" || !ctx.surfaces.some((s) => s.id === "deck")) return [];
  const { boatAt, boatLength } = waist(ctx);
  if (!boatAt) return [];
  const kitBoat = kit.standIn("shipBoat")?.pieces ?? [];
  const section = (v: string): ArrangePiece | undefined => kitBoat.find((q) => q.variant.variant === v);
  const [bow, mid, aft] = [section("bow"), section("mid"), section("stern")];
  const bx = (boatAt[0] + boatAt[1]) / 2;
  if (bow && mid && aft) {
    // the ship kit's boat, its three sections end to end along the waist (ASSUMED: the sections' length runs along
    // their z, the bow section's open end toward -z); end to end, touching (an overlap would make their gunwale tops
    // flicker)
    const sections = [
      at(aft, bx - (aft.measures.width + mid.measures.width) / 2, d.deck, 0, 90),
      at(mid, bx, d.deck, 0, 90),
      at(bow, bx + (mid.measures.width + bow.measures.width) / 2, d.deck, 0, 90),
    ];
    return [part("ship's boat", "stowage", sections, { rung: 200, kind: "detail" })];
  }
  // the stowed boat at full detail, so it reads as a small hull (bottom boards, thwarts), never a heap
  const whole = ctx.buildWhole(
    [
      { id: "hull", make: "shell" },
      { id: "wale", make: "band" },
      { id: "thwarts", make: "fitting", opts: { fitting: "thwarts" } },
      { id: "oars", make: "fitting", opts: { fitting: "oars" } },
    ],
    { length: boatLength, seed: `${d.seed}:boat`, budget: 400, condition: d.condition },
  );
  const lowest = minOf(piecesOf(whole).map((q) => q.y));
  const set = (a: Arrangement) => transform(a, { turn: 90, dx: bx, dy: d.deck - lowest });
  const fastened = whole.parts.filter((q) => q.hold === "fastened").flatMap((q) => q.pieces);
  const resting = whole.parts.filter((q) => q.hold !== "fastened").flatMap((q) => q.pieces);
  const parts = [part("ship's boat", "stowage", set(resting), { rung: 200, kind: "detail" })];
  if (fastened.length > 0)
    parts.push(
      part("ship's boat oars", "stowage", set(fastened), {
        rung: 200,
        kind: "detail",
        hold: "fastened",
      }),
    );
  return parts;
}

/** The helm (the ship kit's): on the raised back deck just aft of its break, else aft on the main deck; facing forward. */
function helm(ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  const piece = kit.piece("shipHelm");
  if (!piece) return [];
  const hx = d.aft ? d.aft.x - 1.5 : -d.plan.length / 2 + 2.5;
  // (a control: its operator faces the way the body travels, its front +x; objects/facing.ts)
  return [
    part("helm", "stowage", [at(piece, hx, deckAt(d, hx), 0, yawFacing(piece, [1, 0], 90))], {
      rung: 100,
      kind: "detail",
    }),
  ];
}

/** An anchor (the ship kit's) hung outside each side of the bow. */
function anchors(ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  const piece = kit.piece("shipAnchor");
  if (!piece) return [];
  const ax = d.plan.length / 2 - 0.35 * d.plan.bowTaper;
  const y = shellTop(d, ax) - piece.variant.geom.size.y - 0.2;
  const z = halfWidthAt(closedOutline(sideAt(d, y)), ax) + piece.measures.width / 2 + 0.03;
  return [
    part("anchors", "stowage", mirror([at(piece, ax, y, z)], { axis: "z", at: 0 }), {
      rung: 200,
      kind: "detail",
      hold: "fastened",
    }),
  ];
}

/** Lanterns on the cap rail (a decked body): one at each quarter aft, one at the bow. */
function lanterns(ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  const lantern = kit.piece(kitOr(kit, "shipLantern", "lantern"));
  if (!lantern || d.form === "open") return [];
  const half = d.plan.length / 2;
  const capTop = (x: number): number => railTopAt(d, kit, x);
  // by the place's wealth: a poor body hangs its stern pair only, a modest one a bow light too, a wealthy one a pair
  // amidships, a lavish one a pair every 4 tiles along its waist
  const stations: Array<{ x: number; sides: number[]; rail: boolean }> = [
    { x: -half + 0.8, sides: [-1, 1], rail: true },
    ...(d.wealth >= 1 ? [{ x: half - 0.25 * d.plan.bowTaper, sides: [1], rail: false }] : []),
    ...(d.wealth >= 2 ? [{ x: 0, sides: [-1, 1], rail: false }] : []),
    ...(d.wealth >= 3
      ? Array.from({ length: Math.max(0, Math.floor((d.plan.length * 0.5) / 4)) }, (_, k) => ({
          x: -half * 0.5 + 4 * k + 2,
          sides: [-1, 1],
          rail: false,
        })).filter((s) => Math.abs(s.x) > 1)
      : []),
  ];
  const lights: Placed[] = [];
  for (const { x, sides, rail } of stations) {
    // (on the kit's grid the rail runs straight to the square stern: the lantern hangs on it)
    const z =
      d.hull && rail ? d.plan.halfBeam - KIT_RAIL / 2 : halfWidthAt(closedOutline(sideAt(d, d.deck)), x);
    for (const s of sides) lights.push(at(lantern, x, capTop(x) - 0.02, s * z));
  }
  return [part("lanterns", "stowage", lights, { rung: 100, kind: "detail" })];
}

/** Deck cargo (no rooms aboard: with rooms the cargo is in the hold): crates, some stacked, sacks and barrels. */
function cargo(ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  if (d.interior) return [];
  const L = d.plan.length;
  const crate = kit.piece("crate");
  const sack = kit.piece("sack");
  const barrel = kit.piece("barrel");
  const out: Placed[] = [];
  for (let x = -0.3 * L; x < -0.3 * L + 0.27 * L; x += 1.2)
    for (const z of [-0.65, 0.65]) {
      const i = Math.round(x * 10 + z * 3);
      if (crate && hashUnitMixed(d.seed, "crate", i) < 0.75)
        pushAll(
          out,
          onDeck(
            d,
            hashUnitMixed(d.seed, "stack", i) < 0.45 ? rest(single(crate), single(crate)) : single(crate),
            x,
            z,
          ),
        );
    }
  if (sack)
    for (let k = 0; k < 4; k++)
      pushAll(out, onDeck(d, single(sack), 0.05 * L + 0.45 * k, -0.9 + 0.3 * (k % 2)));
  if (barrel) for (let k = 0; k < 3; k++) pushAll(out, onDeck(d, single(barrel), 0.05 * L + 0.7 * k, 1.0));
  return out.length > 0 ? [part("cargo", "stowage", vary(out, TILT(d)), { rung: 100, kind: "detail" })] : [];
}

/** A shelter aft on deck (no rooms aboard: with rooms the shelter is the cabin). */
function shelter(ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  const piece = kit.piece("shelter");
  if (d.interior || !piece) return [];
  return [
    part("shelter", "stowage", onDeck(d, single(piece, 90), -d.plan.length / 2 + 2.2, 0), {
      rung: 200,
      kind: "detail",
    }),
  ];
}

/** A steering sweep over the back (no rooms aboard). */
function sweep(ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  const plank = kit.piece("plank");
  if (d.interior || !plank) return [];
  const half = d.plan.length / 2;
  const s = run(lengthwise(plank), {
    path: polyline([
      [-half + 1.2, 0.35],
      [-half - 2, 0.35],
    ]),
    overlap: 0.05,
  });
  return [
    part("sweep", "stowage", transform(s, { dy: shellTop(d, -half) + (plank.variant.geom.size.y - 0.04) }), {
      rung: 100,
      kind: "detail",
      hold: "fastened",
    }),
  ];
}

/** An open body's two seats across (where the beam holds a bench). */
/**
 * The seats' stations along an open body (±0.12 of its length), each moved clear of a mast's foot (rule: a fitting
 * keeps clear of other parts' feet): a seat's half width and half a tile from the mast, on the side it was asked.
 */
function seatStations(ctx: MakerContext): number[] {
  const L = ctx.frame.plan.length;
  // (the mast's foot: its widest section, the kit's base or the plain pole)
  const foot = [...(ctx.kit.standIn("shipMast")?.pieces ?? []), ...(ctx.kit.standIn("pole")?.pieces ?? [])]
    .map((p) => Math.max(p.variant.geom.size.x, p.variant.geom.size.z))
    .reduce((m, w) => Math.max(m, w), 0);
  const half = (ctx.kit.piece("bench")?.measures.width ?? 0.5) / 2 + foot / 2 + 0.05;
  return [-0.12 * L, 0.12 * L].map((x) => {
    const m = ctx.masts.find((q) => Math.abs(q.x - x) < half);
    return m ? m.x + (x >= m.x ? half : -half) : x;
  });
}

function thwarts(ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  const bench = kit.piece("bench");
  const deck = ctx.surfaces[0];
  if (d.form !== "open" || !bench || !deck) return [];
  const seats = seatStations(ctx).flatMap((x) =>
    2 * halfWidthAt(deck.polygon, x) >= bench.measures.length + 0.05
      ? onDeck(d, single(bench, bench.measures.runAxis === "z" ? 0 : 90), x, 0)
      : [],
  );
  return seats.length > 0 ? [part("thwarts", "stowage", seats, { rung: 50, kind: "detail" })] : [];
}

/** An open body's oars, a pair each side at its thwarts; with no mast they are its top. */
function oars(ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  const plank = kit.piece("plank");
  if (d.form !== "open" || !plank) return [];
  const out: Placed[] = [];
  const capH = plank.variant.geom.size.y;
  for (const x of seatStations(ctx)) {
    const y = shellTop(d, x) + capH - 0.04;
    const z = halfWidthAt(closedOutline(sideAt(d, y - 0.3)), x);
    pushAll(
      out,
      mirror(transform(lengthwise(plank), { turn: -75, dx: x, dz: z, dy: y }), { axis: "z", at: 0 }),
    );
  }
  return [part("oars", ctx.masts.length === 0 ? "top" : "stowage", out, { hold: "fastened" })];
}
