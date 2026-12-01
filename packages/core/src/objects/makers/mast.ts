/**
 * The `mast` maker (an assembly): an upright at its station with its yards and sails. The ship kit's mast sections when
 * the palettes have them, else poles stacked (a 2 x 2 bundle of them for the lower 40 % when tall) with a top; one
 * straight yard per level, shrinking upward (1.4, 0.98, 0.7 x the beam: spars overhang the beam by 40 %); sails one
 * pale surface or furled (set sails only from the kit's sails or a cloth piece the palette marks light, `paleCloth`,
 * panels edge to edge in two staggered layers; otherwise every yard carries a furled roll); a pennant from the tallest
 * masthead; on the kit's hull the shrouds and their ratlines. A derelict body's masts stand at half height with their
 * lowest yard only and no sails.
 */
import { run } from "../../arrange/along";
import { layer, twin } from "../../arrange/copies";
import { polyline } from "../../arrange/path";
import { lengthwise, type ArrangePiece, type Arrangement, type Placed } from "../../arrange/piece";
import { transform } from "../../arrange/transform";
import { maxOf, pushAll } from "../../util/lists";
import { DECK_FLOOR, SHIP_KIT_FRAME, deckAt, type BodyFrame } from "../body";
import { kitOr, type ObjectKit } from "../kit";
import { at, part, type Part } from "../recipe";
import type { ComposedPart, MakerContext, ResolvedMast } from "./context";

/** Yard lengths over the beam, lowest first (overhang 40 %, then 0.7 and 0.5 of the longest). */
export const YARD_RATIOS = [1.4, 0.98, 0.7] as const;

/** A mast's yards: three levels from 12 tall up, else one; lengths YARD_RATIOS x the beam. */
export function yardsOf(height: number, beam: number): ResolvedMast["yards"] {
  const levels = height >= 12 ? [0.35, 0.6, 0.82] : [0.82];
  return levels.map((f, k) => ({ y: f * height, length: (YARD_RATIOS[k] ?? 0.7) * beam }));
}

export function makeMast(p: ComposedPart, ctx: MakerContext): Part[] {
  const m = ctx.masts.find((q) => q.id === p.id);
  return m ? mastParts(ctx.frame, ctx.kit, m, ctx.masts) : [];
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

/** A mast of the ship kit's sections: the base at the foot, mid sections stacked, the top section last. */
function kitMast(kit: ObjectKit, x: number, foot: number, height: number): Placed[] | null {
  const pieces = kit.standIn("shipMast")?.pieces ?? [];
  const named = (v: string): ArrangePiece | undefined => pieces.find((p) => p.variant.variant === v);
  const mid = named("mid") ?? pieces[0];
  if (!mid) return null;
  const base = named("base") ?? mid;
  const top = named("top") ?? mid;
  const out: Placed[] = [at(base, x, foot, 0)];
  let y = base.variant.geom.size.y - 0.05;
  const topH = top.variant.geom.size.y;
  for (; y + topH < height - 0.05; y += mid.variant.geom.size.y - 0.05) out.push(at(mid, x, foot + y, 0));
  out.push(at(top, x, foot + y, 0));
  return out;
}

function mastParts(d: BodyFrame, kit: ObjectKit, m: ResolvedMast, all: readonly ResolvedMast[]): Part[] {
  const pole = kit.piece("pole");
  const plank = kit.piece("plank");
  if (!pole) return [];
  const foot = deckAt(d, m.x);
  const len = pole.variant.geom.size.y;
  const w = pole.measures.length;
  const broken = d.condition === "derelict";
  const height = broken ? 0.5 * m.height : m.height;
  const lowTop = m.height >= 8 ? 0.4 * m.height : 0;
  // the ship kit's mast sections first; else poles stacked, a 2 x 2 bundle of them for the lower 40 % when tall
  const fromKit = kitMast(kit, m.x, foot, height);
  const mast: Placed[] = fromKit ?? [];
  let y = 0;
  const pitch = 1.15 * w;
  if (!fromKit)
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
  if (!fromKit) for (; y < height - 0.3; y += len - 0.35) mast.push(at(pole, ux, foot + y, uz));
  const name = `mast ${m.index + 1}`;
  const parts: Part[] = [part(name, "top", mast)];
  const hatch = kit.piece("hatch");
  if (hatch && lowTop > 0)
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
  if (plank) {
    const levels = broken ? m.yards.slice(0, 1) : m.yards;
    // one straight spar square across the body, centred on the mast's axis
    const yards = levels.flatMap((yd) =>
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
    );
    parts.push(part(`${name} yards`, "top", yards, { hold: "fastened" }));
    pushAll(parts, sailParts(d, kit, m.sails, ux, foot, broken ? [] : levels, name));
  }
  const shroud = kit.piece("shipShrouds");
  const lowest = m.yards[0];
  if (shroud && d.hull && lowest && !broken) {
    // the standing rigging: each side a shroud with its ratlines from the rail's top up toward the mast, piece on
    // piece (each climbs its height and its depth inward), stopping short of the mast and of the lowest yard. Its foot
    // stands ON the rail (rule: a part's foot on the surface actually under it): the first piece's outer, lower end
    // over the rail's top, not over the deck beside it
    const rise = shroud.variant.geom.size.y - 0.03;
    const step = shroud.measures.width;
    const railTop = kit.piece("shipRail")?.variant.geom.size.y ?? 1.25;
    const out: Placed[] = [];
    for (const s of [1, -1]) {
      for (let k = 0; ; k++) {
        const z = s * (d.plan.halfBeam - step * (k + 0.5));
        // (the kit's rail stands from under the deck's floor: its top is its height over the deck's floor bottom)
        const y = foot - DECK_FLOOR + railTop + rise * k;
        if (Math.abs(z) < 0.9 || y + rise > foot + lowest.y) break;
        out.push(at(shroud, ux - 0.7, y, z, SHIP_KIT_FRAME.plusZYaw + (s > 0 ? 180 : 0)));
      }
    }
    if (out.length > 0)
      parts.push(part(`${name} shrouds`, "rigging", out, { rung: 100, kind: "detail", hold: "fastened" }));
  }
  return parts;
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
): Part[] {
  if (sails === "none" || yards.length === 0) return [];
  const kitSails = kit.standIn("shipSail")?.pieces ?? [];
  if (sails === "set" && kitSails.length > 0) return kitSailParts(d, kitSails, x, foot, yards, name);
  const rope = kit.piece(kitOr(kit, "shipRope", "rope"));
  // a sail of the ship kit is a sail whatever its tone; any other cloth only when the palette marks it pale
  const cloth = sails === "set" ? (kit.piece("shipSail") ?? paleCloth(kit.mix("cloth"))) : null;
  const furl = kit.piece("shipFurled");
  const set: Placed[] = [];
  const furled: Placed[] = [];
  yards.forEach((yd, i) => {
    const below = i === 0 ? null : yards[i - 1];
    if (cloth && below) {
      const gap = yd.y - below.y - 0.2;
      const rows = Math.min(2, Math.floor(gap / (cloth.variant.geom.size.y - 0.05)));
      if (rows >= 1) {
        pushAll(set, transform(sailPanels(cloth, yd.length, rows), { dx: x + 0.25, dy: foot + yd.y }));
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
        transform(run(lengthwise(furl), { path, overlap: 0.05 }), { dy: foot + yd.y - fh + 0.02 }),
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
      transform(lash, { dx: -rw / 2, dy: foot + yd.y - rh + 0.02 }),
      transform(lash, { dx: rw / 2, dy: foot + yd.y - rh + 0.02 }),
      transform(lash, { dy: foot + yd.y - 2 * rh + 0.05 }),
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
): Part[] {
  const set: Placed[] = [];
  yards.forEach((yd, i) => {
    const below = i === 0 ? deckAt(d, x) - foot + 2.2 : (yards[i - 1]?.y ?? 0) + 0.2;
    const drop = yd.y - below;
    const fit = sails.filter((p) => p.variant.geom.size.y <= drop + 0.01);
    const tallest = maxOf(fit.map((p) => p.variant.geom.size.y));
    const row = fit
      .filter((p) => Math.abs(p.variant.geom.size.y - tallest) < 0.05)
      .sort((a, b) => b.measures.length - a.measures.length);
    if (row.length === 0) return;
    // panels across the yard (along the frame's z), centred, their tops just under it
    // (within the deck's whole cells: a sail stands over the deck that carries it, never out over the water)
    const span = Math.min(0.9 * yd.length, 2 * (d.plan.halfBeam - 1));
    for (let z = -span / 2; z < span / 2 - 0.3;) {
      const p = row.find((q) => z + q.measures.length <= span / 2 + 0.3) ?? row[row.length - 1];
      if (!p) break;
      set.push(at(p, x + 0.3, foot + yd.y - p.variant.geom.size.y - 0.05, z + p.measures.length / 2, 90));
      z += p.measures.length;
    }
  });
  return set.length > 0
    ? [part(`${name} sails`, "sails", set, { rung: 100, kind: "detail", hold: "fastened" })]
    : [];
}
