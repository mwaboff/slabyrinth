/**
 * The `mast` maker (an assembly): an upright at its station with its yards and sails. The ship kit's mast sections when
 * the palettes have them, else poles stacked (a 2 x 2 bundle of them for the lower 40 % when tall) with a top; one
 * straight yard per level, shrinking upward (1.4, 0.98, 0.7 x the beam: spars overhang the beam by 40 %); sails one
 * pale surface or furled (set sails only from the kit's sails or a cloth piece the palette marks light, `paleCloth`,
 * panels edge to edge in two staggered layers; otherwise every yard carries a furled roll); a pennant from the tallest
 * masthead; on the kit's hull the shrouds and their ratlines. Its rig (`opts.rig`) sets how the sail hangs: square
 * (yards across), panel (battens across, a tall sail between them), fore-and-aft (a boom and gaff along the body) or
 * bare. A broken mast (stated, or a derelict body's) stands to its break with its lowest yard under it and no sails.
 */
import { run } from "../../arrange/along";
import { layer, twin } from "../../arrange/copies";
import { polyline } from "../../arrange/path";
import {
  bounds,
  lengthwise,
  placedBox,
  type ArrangePiece,
  type Arrangement,
  type Placed,
} from "../../arrange/piece";
import { transform } from "../../arrange/transform";
import type { ObjectRig } from "../../contracts/plan";
import { generatorProfile } from "../../plan/generator";
import { maxOf, minOf, pushAll } from "../../util/lists";
import { DECK_FLOOR, STOREY, deckAt, type BodyFrame } from "../body";
import { kitOr, type ObjectKit } from "../kit";
import { at, part, type Part } from "../recipe";
import type { ComposedPart, MakerContext, ResolvedMast } from "./context";
import { chainRun, climberAxis } from "./line";
import { HEADROOM } from "./overhead";
import { skipForRig, standingIn, standsUnder } from "./solids";
import { ALONG_RIGS, OFF_MAST, alongRig } from "./sail";

/** Yard lengths over the beam, lowest first (overhang 40 %, then 0.7 and 0.5 of the longest). */
export const YARD_RATIOS = [1.4, 0.98, 0.7] as const;

/** How far apart (tiles) a panel rig's battens stand: each panel of its sail about a cloth piece deep. */
const BATTEN_PITCH = 1.4;

/**
 * A mast's yards across the body, by its rig: square, three levels from 12 tall up, else one, lengths YARD_RATIOS x
 * the beam; panel, a batten every `BATTEN_PITCH` from a quarter of the height to near the head, 0.8 x the beam (a tall
 * sail of stiffened panels); fore-and-aft and bare, none (a fore-and-aft sail hangs on its boom and gaff, along).
 */
export function yardsOf(
  height: number,
  beam: number,
  rig: ObjectRig = "square",
  fromBody = false,
): ResolvedMast["yards"] {
  if (rig === "fore_and_aft" || rig === "bare") return [];
  if (fromBody) return yardsFromBody(height, beam, rig);
  if (rig === "panel") {
    const out: { y: number; length: number }[] = [];
    for (let y = 0.25 * height; y <= 0.9 * height + 1e-9; y += BATTEN_PITCH)
      out.push({ y, length: 0.8 * beam });
    return out;
  }
  const levels = height >= 12 ? [0.35, 0.6, 0.82] : [0.82];
  return levels.map((f, k) => ({ y: f * height, length: (YARD_RATIOS[k] ?? 0.7) * beam }));
}

export function makeMast(p: ComposedPart, ctx: MakerContext): Part[] {
  const m = ctx.masts.find((q) => q.id === p.id);
  return m ? mastParts(ctx.frame, ctx.kit, m, ctx.masts, ctx) : [];
}

/** How far a furled sail hangs under its yard (the kit's furled sail, else a roll of rope two deep). */
function furlDrop(kit: ObjectKit): number {
  const furl = kit.piece("shipFurled");
  if (furl) return furl.variant.geom.size.y;
  const rope = kit.piece(kitOr(kit, "shipRope", "rope"));
  return rope ? 2 * rope.variant.geom.size.y : 0;
}

/** A yard cleared: where it stands, and the lowest a piece it carries may reach (absolute: headroom over what is under). */
interface ClearedYard {
  readonly y: number;
  readonly length: number;
  readonly floor: number;
}

/**
 * Generator 7 (`sparsClearDecks`): the yards that keep standing headroom with the sail they carry under them (`drop`)
 * over what stands under their span (makers/solids.ts `standsUnder`: the decks, everything the object's other parts
 * built, this mast's own sail along the body), bottom up. A yard too low is moved up its mast to where it clears, a
 * tile over the yard under it and short of the masthead. Something under it too tall to clear that way (a pole, a tall
 * house) shortens the yard to stop 0.3 short of it across, while it keeps half its length; else the yard is left out.
 */
function clearYards(
  ctx: MakerContext,
  own: string,
  ownAlong: readonly Placed[],
  yards: ResolvedMast["yards"],
  x: number,
  foot: number,
  top: number,
  drop: number,
): { yards: ClearedYard[]; dropped: number; shortened: number } {
  const out: ClearedYard[] = [];
  let dropped = 0;
  let shortened = 0;
  const skip = skipForRig(ctx, own);
  for (const yd of yards) {
    let length = yd.length;
    let placed: ClearedYard | null = null;
    for (;;) {
      const stretch = { x0: x - 0.5, x1: x + 0.5, z0: -length / 2, z1: length / 2 };
      const under = standsUnder(ctx, stretch, foot + top, skip);
      // (this mast's own sail along the body, under its square yards on a mizzen)
      const along = maxOf(
        ownAlong
          .map(placedBox)
          .filter(
            (b) => b.max.z > -length / 2 && b.min.z < length / 2 && b.max.x > x - 0.5 && b.min.x < x + 0.5,
          )
          .map((b) => b.max.y),
      );
      const floor = Math.max(under.top, ownAlong.length > 0 ? along : -Infinity) + HEADROOM;
      const y = Math.max(yd.y, floor + drop - foot, (out[out.length - 1]?.y ?? -Infinity) + 1);
      if (y <= top - 0.3) {
        placed = { y, length, floor };
        break;
      }
      // too tall to clear by rising: stop short of it across, if it stands off the centre line
      const h = under.highest ? placedBox(under.highest.piece) : null;
      const inner = h ? Math.min(Math.abs(h.min.z), Math.abs(h.max.z)) : 0;
      const straddles = h !== null && h.min.z < 0 && h.max.z > 0;
      const shorter = 2 * (inner - 0.3);
      if (!h || straddles || shorter < 0.5 * yd.length || shorter >= length - 1e-6) break;
      length = shorter;
    }
    if (!placed) dropped++;
    else {
      if (placed.length < yd.length) shortened++;
      out.push(placed);
    }
  }
  return { yards: out, dropped, shortened };
}

/**
 * The cloth a set sail may be made of: a cloth piece the palette marks light-toned and not coloured (one pale
 * surface), else null (sails stay furled). Palettes without tone data have none.
 */
export function paleCloth(candidates: readonly ArrangePiece[]): ArrangePiece | null {
  const neutral = new Set(["white", "grey", "gray", "cream", "neutral", "beige"]);
  return (
    candidates.find(
      (p) => p.variant.tone === "light" && (p.variant.hue === undefined || neutral.has(p.variant.hue)),
    ) ?? null
  );
}

/**
 * A set sail of one cloth piece under a yard: panels edge to edge (8 % overlap) along the yard, `rows` deep, and a
 * second skin just behind shifted half a panel (the `layer` operator), so the joints of one layer fall on the middles of
 * the other and the surface reads as one. Built along local z, centred, its top at y = 0.
 */
export function sailPanels(cloth: ArrangePiece, length: number, rows: number): Arrangement {
  const cw = cloth.measures.length;
  const ch = cloth.variant.geom.size.y;
  const across = Math.max(1, Math.ceil((0.9 * length) / (0.92 * cw)));
  const one: Placed[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < across; c++)
      pushAll(
        one,
        transform(lengthwise(cloth), {
          turn: 90,
          dz: (c - (across - 1) / 2) * 0.92 * cw,
          dy: -(r + 1) * (ch - 0.05),
        }),
      );
  return layer(one, { normal: "x", proud: -0.04, shift: (0.92 * cw) / 2 });
}

/**
 * Yards from the body (generator 7, `mastsFromBody`): a square rig's count by height (1 under 8, 2 under 16, 3 under
 * 30, else 4), spread from 0.35 of the height to 0.85, the lowest 1.4 x the beam and each above 0.72 of the one
 * under it; a panel rig's battens a quarter of the height plus one (3 to 8 of them), 0.8 x the beam.
 */
function yardsFromBody(height: number, beam: number, rig: ObjectRig): ResolvedMast["yards"] {
  if (rig === "panel") {
    const n = Math.max(3, Math.min(8, Math.round(0.25 * height) + 1));
    const step = (0.9 - 0.25) / (n - 1);
    return Array.from({ length: n }, (_, k) => ({ y: (0.25 + k * step) * height, length: 0.8 * beam }));
  }
  const n = height < 8 ? 1 : height < 16 ? 2 : height < 30 ? 3 : 4;
  return Array.from({ length: n }, (_, k) => ({
    y: (n === 1 ? 0.75 : 0.35 + (0.5 * k) / (n - 1)) * height,
    length: 1.4 * 0.72 ** k * beam,
  }));
}

/** A mast's girth at the deck (tiles) as its body sets it: about a ninth of the beam, 0.2 to 1.4. */
export const mastGirth = (beam: number): number => Math.max(0.2, Math.min(1.4, 0.11 * beam));

/**
 * A mast's height when the plan states none (generator 7): from the body's length (0.8 of it on a decked body, 0.65
 * on an open boat or a raft, 3 to 60), less toward the ends, so the tallest stands near the middle.
 */
export function mastHeightOf(d: BodyFrame, along: number): number {
  const decked = d.form === "flat" || d.form === "deep";
  const base =
    (decked ? 0.8 : 0.65) * d.plan.length + (decked ? STOREY * Math.max(0, d.storeys.length - 1) : 0);
  const h = base * (1 - 1.2 * (along - 0.5) ** 2);
  return Math.round(Math.max(3, Math.min(60, h)) * 4) / 4;
}

/**
 * A mast's stages from the body (generator 7): one under 8 tall; a lower mast to 0.6 and a topmast from 0.5 under 16;
 * else a lower mast to 0.45, a topmast from 0.38 to 0.75 and a topgallant from 0.68. Each overlaps the one under it
 * at a doubling, where a top stands (at the lower one's head, less a little).
 */
export function mastStages(height: number): Array<{ from: number; to: number }> {
  if (height < 8) return [{ from: 0, to: height }];
  if (height < 16)
    return [
      { from: 0, to: 0.6 * height },
      { from: 0.5 * height, to: height },
    ];
  return [
    { from: 0, to: 0.45 * height },
    { from: 0.38 * height, to: 0.75 * height },
    { from: 0.68 * height, to: height },
  ];
}

/**
 * A mast of poles sized from the body: each stage stacked from its foot to its head, the lowest a 2 x 2 bundle when
 * the girth wants it, each stage above set just forward of the one under it (the doubling), a top at each doubling.
 * Returns the mast's pieces, the tops' pieces and where its head stands (x, z).
 */
function stagedMast(
  kit: ObjectKit,
  x: number,
  foot: number,
  height: number,
  full: number,
  girth: number,
): { mast: Placed[]; tops: Placed[]; head: [number, number] } {
  const pole = kit.piece("pole");
  const post = kit.piece("post") ?? pole;
  const hatch = kit.piece("hatch");
  if (!pole || !post) return { mast: [], tops: [], head: [x, 0] };
  const w = pole.measures.length;
  const bundle = girth >= 1.8 * w;
  const mast: Placed[] = [];
  const tops: Placed[] = [];
  let hx = x;
  mastStages(full).forEach((s, k) => {
    if (s.from >= height - 0.3) return;
    const to = Math.min(s.to, height);
    // the upper stages forward of the one under them, by the lower's half girth and theirs
    const sx = k === 0 ? x : hx + (k === 1 && bundle ? 1.15 * w : w) * 0.9;
    const piece = k >= 2 ? post : pole;
    const len = piece.variant.geom.size.y;
    const at4 = k === 0 && bundle;
    for (let y = s.from; y < to - 0.3; y += len - 0.35) {
      const yy = Math.min(y, to - len);
      if (at4)
        for (const [dx, dz] of [
          [-0.5, -0.5],
          [0.5, -0.5],
          [-0.5, 0.5],
          [0.5, 0.5],
        ] as const)
          mast.push(at(pole, sx + dx * 1.15 * w, foot + Math.max(s.from, yy), dz * 1.15 * w));
      else mast.push(at(piece, sx, foot + Math.max(s.from, yy), 0));
    }
    // a top at the doubling, where this stage's head and the next's foot overlap
    const next = mastStages(full)[k + 1];
    if (hatch && next && next.from < height - 0.3)
      tops.push(at(hatch, (sx + sx + w) / 2, foot + next.from, 0));
    hx = sx;
  });
  return { mast, tops, head: [hx, 0] };
}

/** A mast of the ship kit's sections: the base at the foot, mid sections stacked, the top section last. */
function kitMast(kit: ObjectKit, x: number, foot: number, height: number, stump: boolean): Placed[] | null {
  const pieces = kit.standIn("shipMast")?.pieces ?? [];
  const named = (v: string): ArrangePiece | undefined => pieces.find((p) => p.variant.variant === v);
  const mid = named("mid") ?? pieces[0];
  if (!mid) return null;
  const base = named("base") ?? mid;
  // (a broken mast ends in a mid section, square across: no masthead over its break)
  const top = stump ? mid : (named("top") ?? mid);
  const out: Placed[] = [at(base, x, foot, 0)];
  let y = base.variant.geom.size.y - 0.05;
  const topH = top.variant.geom.size.y;
  for (; y + topH < height - 0.05; y += mid.variant.geom.size.y - 0.05) out.push(at(mid, x, foot + y, 0));
  out.push(at(top, x, foot + y, 0));
  return out;
}

function mastParts(
  d: BodyFrame,
  kit: ObjectKit,
  asked: ResolvedMast,
  all: readonly ResolvedMast[],
  ctx: MakerContext,
): Part[] {
  const g = generatorProfile(kit.generator);
  // generator 7 (`sailShapes`): a panel sail hangs along the body on its battens (sail.ts), not on yards across it
  const along = g.sailShapes && ALONG_RIGS[asked.rig] !== undefined;
  const acrossYards = along && asked.rig === "panel" ? [] : asked.yards;
  let m: ResolvedMast = { ...asked, yards: acrossYards };
  // (each yard's floor once cleared: the lowest its sail may hang)
  let floors: readonly number[] = [];
  const pole = kit.piece("pole");
  const plank = kit.piece("plank");
  if (!pole) return [];
  const foot = deckAt(d, m.x);
  const len = pole.variant.geom.size.y;
  const w = pole.measures.length;
  const broken = m.broken !== null;
  const height = m.broken !== null ? m.broken * m.height : m.height;
  const sized = generatorProfile(kit.generator).mastsFromBody;
  const lowTop = m.height >= 8 ? 0.4 * m.height : 0;
  // generator 7 (`mastsFromBody`): the kit's mast only on a body broad enough for it, else poles in stages
  const girth = mastGirth(2 * d.plan.halfBeam);
  // (its widest section, the base)
  const kitBase = Math.max(
    0,
    maxOf((kit.standIn("shipMast")?.pieces ?? []).map((p) => p.variant.geom.size.x)),
  );
  const kitFits = !sized || kitBase <= 1.3 * girth;
  const fromKit = kitFits
    ? kitMast(kit, m.x, foot, height, broken && generatorProfile(kit.generator).mastsOwnBreak)
    : null;
  const staged = sized && !fromKit ? stagedMast(kit, m.x, foot, height, m.height, girth) : null;
  const mast: Placed[] = fromKit ?? staged?.mast ?? [];
  let y = 0;
  const pitch = 1.15 * w;
  if (!fromKit && !staged)
    for (; y < lowTop - 0.3; y += len - 0.35)
      for (const [dx, dz] of [
        [-0.5, -0.5],
        [0.5, -0.5],
        [-0.5, 0.5],
        [0.5, 0.5],
      ] as const)
        mast.push(at(pole, m.x + dx * pitch, foot + y, dz * pitch));
  const [ux, uz] = y > 0 ? [m.x + pitch / 2, pitch / 2] : [m.x, 0];
  if (y > 0) y -= 0.6;
  if (!fromKit && !staged) for (; y < height - 0.3; y += len - 0.35) mast.push(at(pole, ux, foot + y, uz));
  const name = `mast ${m.index + 1}`;
  const parts: Part[] = [part(name, "top", mast)];
  const hatch = kit.piece("hatch");
  if (staged && staged.tops.length > 0)
    parts.push(part(`${name} top`, "stowage", staged.tops, { rung: 100, kind: "detail" }));
  // (the top stands on the mast: none over a break under it)
  else if (!staged && hatch && lowTop > 0 && lowTop < height - 0.3)
    parts.push(
      part(`${name} top`, "stowage", [at(hatch, ux, foot + lowTop, uz)], { rung: 100, kind: "detail" }),
    );
  // a pennant (two-faced) flying aft from the tallest masthead
  const cloth = kit.piece("cloth");
  const head = mast[mast.length - 1];
  const tallest = all.findIndex((q) => q.height === maxOf(all.map((r) => r.height))) === m.index;
  if (cloth && head && tallest && !broken) {
    const pennant = transform(lengthwise(cloth), {
      dx: head.x - cloth.measures.length / 2 - head.piece.measures.length / 2,
      dz: head.z,
      dy: head.y + head.piece.variant.geom.size.y - cloth.variant.geom.size.y - 0.3,
    });
    parts.push(
      part("pennant", "rigging", twin(pennant, { turn: 180 }), {
        rung: 200,
        kind: "detail",
        hold: "fastened",
      }),
    );
  }
  if (along) {
    // generator 7 (`sailShapes`): the sail along the body by its rig's row (sail.ts), sized from the lower stage
    const lower = mastStages(m.height)[0]?.to ?? m.height;
    // (placed off the mast as built, its poles' own boxes)
    const made = alongRig(ctx, m, ux, foot, height, mast, lower, name);
    pushAll(parts, made.parts);
    if (made.made) ctx.made.set(m.id, made.made);
    if (made.short)
      ctx.notes.set(m.id, {
        built: made.parts.length > 0 ? made.made : "its mast without a sail",
        why: made.short,
      });
  } else if (plank && m.rig === "fore_and_aft")
    pushAll(parts, foreAndAft(d, kit, m, plank, ux, foot, height, broken, name, ctx));
  // generator 7 (`sparsClearDecks`): every yard and the sail it carries clear what stands under them (makers/solids.ts),
  // moved up, shortened or left out and said
  if (g.sparsClearDecks) {
    const kitSails = kit.standIn("shipSail")?.pieces ?? [];
    // (a set sail of the kit's hangs at least its shortest panel under the yard; furled, the roll)
    const drop =
      m.sails === "set" && kitSails.length > 0 && !broken
        ? // (and the 0.05 it hangs under its yard and the 0.06 kitSailParts keeps over the floor)
          minOf(kitSails.map((p) => p.variant.geom.size.y)) + 0.11
        : furlDrop(kit);
    const ownAlong = parts.filter((p) => p.slot === "sails").flatMap((p) => p.pieces);
    const cleared = clearYards(ctx, m.id, ownAlong, acrossYards, m.x, foot, m.height, drop);
    if (cleared.dropped > 0 || cleared.shortened > 0)
      ctx.notes.set(m.id, {
        built: `${cleared.yards.length} of its ${acrossYards.length} yards${cleared.shortened > 0 ? `, ${cleared.shortened} shortened` : ""}`,
        why: "a yard with its sail under it would hang within standing headroom of the deck or of something the object built under it, with no room higher up the mast",
      });
    m = { ...m, yards: cleared.yards.map((yd) => ({ y: yd.y, length: yd.length })) };
    floors = cleared.yards.map((yd) => yd.floor);
  }
  if (plank) {
    // a broken mast keeps its lowest yard (generator 7, `mastsOwnBreak`: only one under the break)
    const under = generatorProfile(kit.generator).mastsOwnBreak
      ? m.yards.filter((yd) => yd.y < height - 0.3)
      : m.yards;
    const levels = broken ? under.slice(0, 1) : m.yards;
    // generator 7 (`sailShapes`): a yard, the sail under it and its furled roll hang forward of the mast as built at
    // the heights they span (makers/solids.ts `standingIn`: its cluster of poles, the stage set forward of the one under
    // it, the kit's wide base), a yard against its forward face, its cloth just off it; before, on the mast's axis
    const front = (a: Arrangement): number => {
      const b = bounds(a);
      return standingIn(mast, b.min.y, b.max.y)?.x1 ?? ux;
    };
    const aftAt = (a: Arrangement, face: number): Arrangement =>
      a.length === 0 ? a : transform(a, { dx: face - bounds(a).min.x });
    const yardAt = (a: Arrangement): Arrangement => (g.sailShapes ? aftAt(a, front(a)) : a);
    const hang = g.sailShapes ? (a: Arrangement): Arrangement => aftAt(a, front(a) + OFF_MAST) : null;
    // one straight spar square across the body, centred on the mast's axis
    const yards = levels.flatMap((yd) =>
      yardAt(
        transform(
          run(lengthwise(plank), {
            path: polyline([
              [ux, -yd.length / 2],
              [ux, yd.length / 2],
            ]),
            // the fewest planks end to end, barely overlapping: their tops never flicker, so none is lifted and the
            // spar stays straight
            overlap: 0.005,
          }),
          {
            dy: foot + yd.y,
          },
        ),
      ),
    );
    parts.push(part(`${name} yards`, "top", yards, { hold: "fastened" }));
    if (along && m.rig === "panel") {
      // (its battens and sail are the along rig's)
    } else if (m.rig === "panel" && m.sails === "set" && !broken)
      pushAll(parts, panelSail(kit, ux, foot, levels, name));
    else pushAll(parts, sailParts(d, kit, m.sails, ux, foot, broken ? [] : levels, name, floors, hang));
  }
  const shroud = kit.piece("shipShrouds");
  // (a mast with no yards stays to 0.6 of its height)
  const lowest = m.yards[0] ?? { y: 0.6 * m.height };
  if (shroud && d.hull && !broken) {
    // the standing rigging: each side a shroud with its ratlines from the rail's top up toward the mast, piece on
    // piece (each climbs its height and its depth inward), stopping short of the mast and of the lowest yard. Its foot
    // stands ON the rail (rule: a part's foot on the surface actually under it): the first piece's outer, lower end
    // over the rail's top, not over the deck beside it
    // (one code path for a rope between two points, objects/makers/line.ts: the shroud's net chained along its own
    // climb from the rail's top, as many pieces as stay off the mast and under its lowest yard)
    const axis = climberAxis(shroud);
    const rise = axis.hi[1] - axis.lo[1];
    const step = axis.hi[2] - axis.lo[2];
    const railTop = kit.piece("shipRail")?.variant.geom.size.y ?? 1.25;
    const out: Placed[] = [];
    for (const s of [1, -1]) {
      // (the kit's rail stands from under the deck's floor: its top is its height over the deck's floor bottom)
      const y0 = foot - DECK_FLOOR + railTop;
      let n = 0;
      while (Math.abs(d.plan.halfBeam - step * (n + 0.5)) >= 0.9 && y0 + rise * n + rise <= foot + lowest.y)
        n++;
      if (n === 0) continue;
      const from = { x: ux - 0.7, y: y0, z: s * d.plan.halfBeam };
      const to = { x: ux - 0.7, y: y0 + n * rise, z: s * (d.plan.halfBeam - n * step) };
      pushAll(out, chainRun(shroud, axis, from, to, n));
    }
    if (out.length > 0)
      parts.push(part(`${name} shrouds`, "rigging", out, { rung: 100, kind: "detail", hold: "fastened" }));
  }
  return parts;
}

/**
 * A fore-and-aft rig: a boom low along the body aft of the mast and a gaff near its head, the sail between them along
 * the centre line (set: the kit's sail or a pale cloth, panels edge to edge; furled: rolled along the boom). Its
 * length is the lesser of 0.45 of the body and 0.6 of the mast; a broken mast keeps its boom only.
 */
function foreAndAft(
  d: BodyFrame,
  kit: ObjectKit,
  m: ResolvedMast,
  plank: ArrangePiece,
  x: number,
  foot: number,
  height: number,
  broken: boolean,
  name: string,
  ctx: MakerContext,
): Part[] {
  const len = Math.min(0.45 * d.plan.length, 0.6 * m.height);
  const clears = generatorProfile(kit.generator).sparsClearDecks;
  // generator 7 (`sparsClearDecks`): the boom keeps standing headroom over every deck and house along it (a raised
  // deck aft of the mast's break stands a storey over the mast's own deck)
  const boomY = clears
    ? Math.max(
        foot + Math.min(1.8, 0.3 * height),
        standsUnder(
          ctx,
          { x0: x - 0.2 - len, x1: x - 0.2, z0: -0.3, z1: 0.3 },
          foot + 0.85 * m.height,
          skipForRig(ctx, m.id),
        ).top + HEADROOM,
      )
    : foot + Math.min(1.8, 0.3 * height);
  const gaffY = foot + 0.85 * m.height;
  if (clears && boomY > gaffY - 1) {
    ctx.notes.set(m.id, {
      built: "its mast without its boom and gaff",
      why: "its boom cannot clear the deck under it below its gaff",
    });
    return [];
  }
  const spar = (y: number, l: number): Arrangement =>
    transform(
      run(lengthwise(plank), {
        path: polyline([
          [x - 0.2, 0],
          [x - 0.2 - l, 0],
        ]),
        overlap: 0.005,
      }),
      { dy: y },
    );
  // generator 7 (`sparsClearDecks`): a gaff carries its set sail or is lowered on the boom with it (never bare aloft);
  // with no sail the rig is not built
  if (clears && m.sails === "none") return [];
  const cloth = m.sails === "set" ? (kit.piece("shipSail") ?? paleCloth(kit.mix("cloth"))) : null;
  const gaffAloft = !broken && (!clears || cloth !== null);
  const spars = [...spar(boomY, len), ...(gaffAloft ? spar(gaffY, 0.8 * len) : [])];
  const parts: Part[] = [part(`${name} boom`, "top", spars, { hold: "fastened" })];
  if (broken || m.sails === "none") return parts;
  if (cloth) {
    const ch = cloth.variant.geom.size.y;
    const rows = Math.max(1, Math.min(8, Math.floor((gaffY - boomY - 0.1) / (ch - 0.05))));
    const sail = transform(sailPanels(cloth, 0.8 * len, rows), {
      turn: 90,
      dx: x - 0.2 - 0.4 * len,
      dy: gaffY,
    });
    parts.push(part(`${name} sails`, "sails", sail, { rung: 100, kind: "detail", hold: "fastened" }));
    return parts;
  }
  const roll = kit.piece("shipFurled") ?? kit.piece(kitOr(kit, "shipRope", "rope"));
  if (roll) {
    const lash = run(lengthwise(roll), {
      path: polyline([
        [x - 0.4, 0],
        [x - 0.2 - 0.95 * len, 0],
      ]),
      overlap: 0.05,
    });
    parts.push(
      part(
        `${name} furled sails`,
        "sails",
        transform(lash, { dy: boomY + plank.variant.geom.size.y - 0.02 }),
        {
          rung: 100,
          kind: "detail",
          hold: "fastened",
        },
      ),
    );
  }
  return parts;
}

/**
 * A panel rig's set sail: one sail from its top batten down to its lowest (the battens lie across it), of the kit's sail
 * or a pale cloth, as many rows as fill the drop, as wide as the battens less a little; none without such a cloth.
 */
function panelSail(
  kit: ObjectKit,
  x: number,
  foot: number,
  battens: readonly { y: number; length: number }[],
  name: string,
): Part[] {
  const top = battens[battens.length - 1];
  const low = battens[0];
  const cloth = kit.piece("shipSail") ?? paleCloth(kit.mix("cloth"));
  if (!top || !low || !cloth) return [];
  const ch = cloth.variant.geom.size.y;
  const rows = Math.max(1, Math.floor((top.y - low.y + 0.1) / (ch - 0.05)));
  const sail = transform(sailPanels(cloth, 0.95 * top.length, rows), { dx: x + 0.25, dy: foot + top.y });
  return [part(`${name} sails`, "sails", sail, { rung: 100, kind: "detail", hold: "fastened" })];
}

/** Furled rolls lashed along every yard; set sails (one pale cloth, two layers) under all but the lowest. */
function sailParts(
  d: BodyFrame,
  kit: ObjectKit,
  sails: ResolvedMast["sails"],
  x: number,
  foot: number,
  yards: readonly { y: number; length: number }[],
  name: string,
  /** Generator 7 (`sparsClearDecks`): the lowest each yard's sail may hang (absolute), by yard; none before. */
  floors: readonly number[] = [],
  /** Generator 7 (`sailShapes`): moves what hangs from a yard off the mast as built; none before (on its axis). */
  hang: ((a: Arrangement) => Arrangement) | null = null,
): Part[] {
  if (sails === "none" || yards.length === 0) return [];
  const off = hang ?? ((a: Arrangement): Arrangement => a);
  // (the lowest a sail under yard i may reach, over the mast's foot)
  const floorAt = (i: number): number => (floors[i] ?? -Infinity) - foot;
  const kitSails = kit.standIn("shipSail")?.pieces ?? [];
  if (sails === "set" && kitSails.length > 0)
    return kitSailParts(d, kitSails, x, foot, yards, name, floorAt, off);
  const rope = kit.piece(kitOr(kit, "shipRope", "rope"));
  // a sail of the ship kit is a sail whatever its tone; any other cloth only when the palette marks it pale (generator 7,
  // `sailShapes`: sail cloth only, never a wall hanging, banner or sign: furled without it)
  const pale = generatorProfile(kit.generator).sailShapes ? null : paleCloth(kit.mix("cloth"));
  const cloth = sails === "set" ? (kit.piece("shipSail") ?? pale) : null;
  const furl = kit.piece("shipFurled");
  const set: Placed[] = [];
  const furled: Placed[] = [];
  yards.forEach((yd, i) => {
    const below = i === 0 ? null : yards[i - 1];
    if (cloth && below) {
      const gap = yd.y - Math.max(below.y + 0.2, floorAt(i));
      const rows = Math.min(2, Math.floor(gap / (cloth.variant.geom.size.y - 0.05)));
      if (rows >= 1) {
        pushAll(set, off(transform(sailPanels(cloth, yd.length, rows), { dx: x + 0.25, dy: foot + yd.y })));
        return;
      }
    }
    const path = polyline([
      [x, -0.45 * yd.length],
      [x, 0.45 * yd.length],
    ]);
    if (furl) {
      // the kit's furled sail hangs under the yard, end to end along it
      const fh = furl.variant.geom.size.y;
      pushAll(
        furled,
        off(transform(run(lengthwise(furl), { path, overlap: 0.05 }), { dy: foot + yd.y - fh + 0.02 })),
      );
      return;
    }
    if (!rope) return;
    const rh = rope.variant.geom.size.y;
    const rw = rope.measures.width;
    const lash = run(lengthwise(rope), { path, overlap: 0.08 });
    // a tight roll: two lines side by side just under the yard, a third under them
    pushAll(
      furled,
      off([
        ...transform(lash, { dx: -rw / 2, dy: foot + yd.y - rh + 0.02 }),
        ...transform(lash, { dx: rw / 2, dy: foot + yd.y - rh + 0.02 }),
        ...transform(lash, { dy: foot + yd.y - 2 * rh + 0.05 }),
      ]),
    );
  });
  const parts: Part[] = [];
  if (set.length > 0)
    parts.push(part(`${name} sails`, "sails", set, { rung: 100, kind: "detail", hold: "fastened" }));
  if (furled.length > 0)
    parts.push(
      part(`${name} furled sails`, "sails", furled, { rung: 100, kind: "detail", hold: "fastened" }),
    );
  return parts;
}

/**
 * Set sails of the ship kit: under every yard, the kit's sail panels side by side across the yard's span (90 % of it,
 * at most the deck's width), one layer (they are real sails), the tallest panel that fits the drop to the yard below
 * (or to a man's height over the deck under the lowest yard), the wide panels first and a narrow one to fill.
 */
function kitSailParts(
  d: BodyFrame,
  sails: readonly ArrangePiece[],
  x: number,
  foot: number,
  yards: readonly { y: number; length: number }[],
  name: string,
  floorAt: (i: number) => number = () => -Infinity,
  off: (a: Arrangement) => Arrangement = (a) => a,
): Part[] {
  const set: Placed[] = [];
  yards.forEach((yd, i) => {
    const row: Placed[] = [];
    // (generator 7, `sparsClearDecks`: never under its yard's floor, the headroom over what stands under it)
    // (a panel hangs 0.05 under its yard and may be 0.01 taller than the drop: the floor kept by 0.06 more)
    const below = Math.max(
      i === 0 ? deckAt(d, x) - foot + 2.2 : (yards[i - 1]?.y ?? 0) + 0.2,
      floorAt(i) + 0.06,
    );
    const drop = yd.y - below;
    const fit = sails.filter((p) => p.variant.geom.size.y <= drop + 0.01);
    const tallest = maxOf(fit.map((p) => p.variant.geom.size.y));
    const widest = fit
      .filter((p) => Math.abs(p.variant.geom.size.y - tallest) < 0.05)
      .sort((a, b) => b.measures.length - a.measures.length);
    if (widest.length === 0) return;
    // panels across the yard (along the frame's z), centred, their tops just under it
    // (within the deck's whole cells: a sail stands over the deck that carries it, never out over the water)
    const span = Math.min(0.9 * yd.length, 2 * (d.plan.halfBeam - 1));
    for (let z = -span / 2; z < span / 2 - 0.3;) {
      const p = widest.find((q) => z + q.measures.length <= span / 2 + 0.3) ?? widest[widest.length - 1];
      if (!p) break;
      row.push(at(p, x + 0.3, foot + yd.y - p.variant.geom.size.y - 0.05, z + p.measures.length / 2, 90));
      z += p.measures.length;
    }
    pushAll(set, off(row));
  });
  return set.length > 0
    ? [part(`${name} sails`, "sails", set, { rung: 100, kind: "detail", hold: "fastened" })]
    : [];
}
