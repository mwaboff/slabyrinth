/**
 * What can be put ON a body, as three general mechanisms (slice 2, class F), each over any stock piece the free words
 * of a hint name (objects/lexicon.ts `findByHint`, as a custom feature's hint is read):
 * - a fitting by hint: one thing at a station along the body and a place across it, on a named deck, facing a way;
 * - a row along the side: a thing repeated at a pitch along one or both sides, facing out, on the rail, hung outside
 *   it or lying over it (shields on a gunwale, oars through the side, fenders, lights: the mechanism, not the list);
 * - a house: a small house or shelter on the main deck by footprint and height, walled (a room with a door the site
 *   lays: resolve/objectSite.ts) or open on corner posts, roofed, canopied or open to the sky.
 * Each says what it became (`ctx.made`), or why it built less or nothing (`ctx.notes`), in the plan's words.
 */
import type { ArrangePiece, Placed, XZ } from "../../arrange/piece";
import { maxOf, minOf, pushAll } from "../../util/lists";
import { OBJECT_BAYS, OBJECT_FITTINGS, OBJECT_MAKES } from "../../contracts/plan";
import { hintWords } from "../../palette/hintRank";
import { STOREY, sideAt, type BodyFrame } from "../body";
import { floorOver } from "../deck";
import { pieceFacts } from "../../gen/pieceFacts";
import { FACING, frontOf, yawFacing } from "../facing";
import { closedOutline, halfWidthAt } from "../outline";
import { at, part, type Part, type Space, type Surface } from "../recipe";
import type { ComposedPart, MakerContext } from "./context";
import { railTopAt } from "./fitting";

const round1 = (n: number): string => String(Math.round(n * 10) / 10);

/** A piece's name as the catalog has it, trimmed (the report quotes it). */
const nameOf = (p: ArrangePiece, hint: string): string => (p.variant.name ?? hint).trim();

/** A piece's size in the plan's words: along x across x tall, tiles. */
const sizeOf = (p: ArrangePiece): string => {
  const g = p.variant.geom.size;
  return `${round1(g.x)} x ${round1(g.z)} x ${round1(g.y)} tiles`;
};

/**
 * When free words that matched no piece name a word of the object's own (a fitting, a bay, a make: "capstan",
 * "guns", "mast"), what to write instead; else nothing.
 */
function namedWord(hint: string): string {
  const words = hintWords(hint);
  const as = (list: readonly string[], what: string): string | null => {
    const w = list.find((x) => words.some((h) => x.replace(/_/g, " ").startsWith(h)));
    return w === undefined ? null : `: "${w}" is ${what}`;
  };
  return (
    as(OBJECT_FITTINGS, "a fitting of its own: write opts.fitting instead of opts.hint") ??
    as(OBJECT_BAYS, "a bay row's station: write a bay_row part with opts.bay") ??
    as(OBJECT_MAKES, "a part of its own: write it as that make") ??
    ""
  );
}

/** Whether a point lies inside a polygon (even-odd). */
function inside(poly: readonly XZ[], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i] as XZ;
    const [xj, zj] = poly[j] as XZ;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** The plan's word for each deck the shell declares that a part may stand on (the others are inside the hull). */
const DECK_WORDS: Readonly<Record<string, "main" | "back" | "front">> = {
  deck: "main",
  quarterdeck: "back",
  forecastle: "front",
};

/**
 * The deck a thing standing at (x, z) stands on (rule: what stands on a deck stands on the surface actually there):
 * the one a part names, else the top-most open deck over the station. Null with the decks that are there, in the
 * plan's words, when the named one is not (or none is).
 */
export function deckAtStation(
  surfaces: readonly Surface[],
  x: number,
  z: number,
  named?: "main" | "back" | "front",
): { deck: Surface } | { deck: null; there: string[] } {
  const open = surfaces.filter((s) => DECK_WORDS[s.id] !== undefined || surfaces.length === 1);
  const here = open.filter((s) => inside(s.polygon, x, z)).sort((a, b) => b.y - a.y);
  const word = (s: Surface): string => DECK_WORDS[s.id] ?? "main";
  const found = named === undefined ? here[0] : here.find((s) => word(s) === named);
  return found ? { deck: found } : { deck: null, there: here.map(word) };
}

/** Why nothing stands at a station: the decks there and what to write. */
const offDeckWhy = (along: number, across: number, named: string | undefined, there: string[]): string =>
  there.length === 0
    ? `along ${String(along)}, across ${String(across)} has no deck to stand on (an open waist, or off the side): move it along or in`
    : `along ${String(along)}, across ${String(across)} has no ${named ?? "main"} deck: the ${there.join(" and ")} deck${there.length > 1 ? "s are" : " is"} there (write deck: "${there[0] ?? "main"}")`;

/** The way a facing word points in the frame (front +x, left +z); "out" and "in" by the side `z` stands on. */
function facingDir(facing: string | undefined, z: number): XZ {
  const s = z >= 0 ? 1 : -1;
  if (facing === "aft") return [-1, 0];
  if (facing === "out") return [0, s];
  if (facing === "in") return [0, -s];
  return [1, 0];
}

/** How near the deck's edge (tiles) a thing stands at the rail. */
const AT_RAIL = 1.0;

/**
 * The way a thing by hint faces, and how the build says it: a stated facing always; else, for a piece with a front
 * (gen/pieceFacts.ts `front`, the one source the facing rule reads), the way its job faces (a control the way the body
 * travels) or, for any other front, the way where it stands says: at the rail (within AT_RAIL of the deck's edge, off
 * the centre line) out over the side, amidships forward. A piece with no front is not turned and says so.
 */
function defaultFacing(
  piece: ArrangePiece,
  stated: string | undefined,
  x: number,
  z: number,
  deck: Surface,
): { facing: string; said: string } {
  if (stated !== undefined) return { facing: stated, said: `facing ${stated}` };
  if (!frontOf(piece)) return { facing: "forward", said: "with no front to face any way" };
  if (pieceFacts(piece.variant.name).front?.faces === "travel")
    return { facing: "forward", said: "facing forward (a control faces the way the body travels)" };
  const atRail = Math.abs(z) > FACING.centre && halfWidthAt(deck.polygon, x) - Math.abs(z) <= AT_RAIL;
  return atRail
    ? { facing: "out", said: "facing out (it stands at the rail)" }
    : { facing: "forward", said: "facing forward (it stands amidships)" };
}

/** A fitting by hint: the piece its words name, at its station and place across, on its deck, facing its way. */
export function hintFitting(p: ComposedPart, ctx: MakerContext): Part[] {
  const hint = p.opts?.hint ?? "";
  const piece = ctx.kit.byHint(hint);
  const d = ctx.frame;
  if (!piece) {
    ctx.notes.set(p.id, {
      built: "",
      why: `no stock piece's name holds the words "${hint}"${namedWord(hint)}`,
    });
    return [];
  }
  const place = p.at && "along" in p.at ? p.at : { along: 0.5 };
  const x = place.along * d.plan.length - d.plan.length / 2;
  const z = place.across ?? 0;
  const found = deckAtStation(ctx.surfaces, x, z, place.deck);
  if (!found.deck) {
    ctx.notes.set(p.id, { built: "", why: offDeckWhy(place.along, z, place.deck, found.there) });
    return [];
  }
  const deck = found.deck;
  const { facing, said } = defaultFacing(piece, p.opts?.facing, x, z, deck);
  ctx.made.set(p.id, `"${nameOf(piece, hint)}" (${sizeOf(piece)}), ${said}`);
  return [
    part(p.id, "stowage", [at(piece, x, deck.y, z, yawFacing(piece, facingDir(facing, z)))], {
      rung: 100,
      kind: "detail",
    }),
  ];
}

/** A row along the side: the thing its hint names, repeated at its pitch along one or both sides, facing out. */
export function makeRow(p: ComposedPart, ctx: MakerContext): Part[] {
  const d = ctx.frame;
  const hint = p.opts?.hint ?? "";
  const piece = ctx.kit.byHint(hint);
  const deck = ctx.surfaces.find((s) => s.id === "deck") ?? ctx.surfaces[0];
  if (!piece || !deck) {
    ctx.notes.set(p.id, {
      built: "",
      why: piece
        ? "the body has no deck to run it along"
        : `no stock piece's name holds the words "${hint}"${namedWord(hint)}`,
    });
    return [];
  }
  const g = piece.variant.geom.size;
  // facing out, a thing lies along the side by its longer plan extent (a fence's length, a shield's face): the default
  // pitch sets them edge to edge with a hand's gap
  const pitch = p.repeat?.pitch ?? Math.max(0.5, Math.max(g.x, g.z) + 0.1);
  // along the whole side (over an open waist and the raised decks too), short of the tapering ends
  const outline = closedOutline(sideAt(d, d.deck));
  const xs = outline.map((q) => q[0]);
  const full = (x: number): boolean => halfWidthAt(outline, x) >= 0.75 * d.plan.halfBeam;
  let a = minOf(xs);
  let b = maxOf(xs);
  while (a < b && !full(a)) a += 0.25;
  while (b > a && !full(b)) b -= 0.25;
  const lo = a + pitch / 2;
  const hi = b - pitch / 2;
  const fit = Math.max(0, Math.floor((hi - lo) / pitch) + 1);
  const count = Math.min(p.repeat?.count ?? fit, fit);
  const sides = p.opts?.side === "left" ? [1] : p.opts?.side === "right" ? [-1] : [1, -1];
  const place = p.opts?.place ?? "on";
  const start = (lo + hi) / 2 - ((count - 1) * pitch) / 2;
  const out: Placed[] = [];
  for (let k = 0; k < count; k++) {
    const x = start + k * pitch;
    const top = railTopAt(d, ctx.kit, x);
    const hw = halfWidthAt(outline, x);
    for (const s of sides) {
      // (never across the gangway's port)
      if (d.gangway && d.gangway.side === s && Math.abs(d.gangway.x - x) < 1) continue;
      const depth = Math.min(g.x, g.z);
      const z = place === "outside" ? s * (hw + depth / 2) : place === "over" ? s * hw : s * (hw - depth / 2);
      const y = place === "on" ? top : top - g.y * (place === "over" ? 0.5 : 0.6);
      out.push(at(piece, x, y, z, yawFacing(piece, [0, s])));
    }
  }
  if (out.length === 0) {
    ctx.notes.set(p.id, { built: "", why: "no station along the deck holds it" });
    return [];
  }
  ctx.made.set(p.id, `"${nameOf(piece, hint)}" (${sizeOf(piece)}), ${String(count)} a side, facing out`);
  if (p.repeat?.count !== undefined && count < p.repeat.count)
    ctx.notes.set(p.id, {
      built: `${String(count)} a side of the ${String(p.repeat.count)} asked`,
      why: `the side's full-width stretch holds no more ${round1(pitch)} apart`,
    });
  return [part(p.id, "stowage", out, { rung: 100, kind: "detail", hold: "fastened" })];
}

/**
 * A house's footprint on the deck at its station (the top-most there): its rectangle in the frame, the deck, its floor
 * and wall top. Walled only on the main deck of a body with rooms aboard (the site's room is on the main deck's level).
 */
export function houseBox(
  p: ComposedPart,
  d: BodyFrame,
  surfaces: readonly Surface[],
): { polygon: XZ[]; floorY: number; top: number; walled: boolean; deck: Surface } | null {
  const at_ = p.at && "along" in p.at ? p.at : null;
  const len = p.size?.length;
  const wid = p.size?.width;
  if (!at_ || len === undefined || wid === undefined) return null;
  const cx = at_.along * d.plan.length - d.plan.length / 2;
  const cz = at_.across ?? 0;
  const found = deckAtStation(surfaces, cx, cz);
  if (!found.deck) return null;
  const deck = found.deck;
  const polygon: XZ[] = [
    [cx - len / 2, cz - wid / 2],
    [cx + len / 2, cz - wid / 2],
    [cx + len / 2, cz + wid / 2],
    [cx - len / 2, cz + wid / 2],
  ];
  // a walled house is a room the level walls (only with rooms aboard: otherwise it stands open on its posts); its roof
  // where a deck over it would be, a storey up; an open one's at its stated height
  const walled = (p.opts?.walls ?? "walled") === "walled" && d.interior && deck.id === "deck";
  const top = deck.y + (walled ? STOREY : (p.size?.height ?? 2));
  return { polygon, floorY: deck.y, top, walled, deck };
}

/** The spaces of a body's walled houses (`house:<part id>`), the rooms the site lays with a door onto the deck. */
export function houseSpaces(
  parts: readonly ComposedPart[],
  d: BodyFrame,
  surfaces: readonly Surface[],
): Space[] {
  return parts.flatMap((p) => {
    if (p.make !== "house") return [];
    const box = houseBox(p, d, surfaces);
    if (!box || !box.walled || !box.polygon.every(([x, z]) => inside(box.deck.polygon, x, z))) return [];
    return [{ id: `house:${p.id}`, floorY: box.floorY, ceilingY: box.top, polygon: box.polygon }];
  });
}

/** A house: its roof (or canopy) over its footprint, on corner posts when it is open; its walls are the site's room. */
export function makeHouse(p: ComposedPart, ctx: MakerContext): Part[] {
  const d = ctx.frame;
  const box = houseBox(p, d, ctx.surfaces);
  if (!box) {
    const at_ = p.at && "along" in p.at ? p.at : null;
    const there = at_
      ? deckAtStation(ctx.surfaces, at_.along * d.plan.length - d.plan.length / 2, at_.across ?? 0)
      : null;
    ctx.notes.set(p.id, {
      built: "",
      why:
        there && !there.deck
          ? offDeckWhy(at_?.along ?? 0, at_?.across ?? 0, undefined, there.there)
          : "a house needs at, size.length and size.width",
    });
    return [];
  }
  const deck = box.deck;
  if (!box.polygon.every(([x, z]) => inside(deck.polygon, x, z))) {
    const xs = deck.polygon.map((q) => q[0]);
    const [x0, x1] = [minOf(xs), maxOf(xs)];
    const share = (x: number): string => round1((x + d.plan.length / 2) / d.plan.length);
    ctx.notes.set(p.id, {
      built: "",
      why: `its footprint reaches off the ${DECK_WORDS[deck.id] ?? "main"} deck, which runs from along ${share(x0)} to ${share(x1)} and is ${round1(2 * halfWidthAt(deck.polygon, (x0 + x1) / 2))} wide at its middle: make it smaller or move it`,
    });
    return [];
  }
  if ((p.opts?.walls ?? "walled") === "walled" && !box.walled)
    ctx.notes.set(p.id, {
      built: `open on posts, ${round1(box.top - box.floorY)} tall`,
      why:
        d.interior && deck.id !== "deck"
          ? `a walled house is a room on the main deck, and it stands on the ${DECK_WORDS[deck.id] ?? "raised"} deck`
          : "a walled house is a room aboard, and this body has none (an open body, a raft, or a body not placed on a level)",
    });
  const out: Placed[] = [];
  if (!box.walled) {
    const post = ctx.kit.piece("post") ?? ctx.kit.piece("pole");
    if (post) {
      const ph = post.variant.geom.size.y;
      const [x0, z0] = box.polygon[0] ?? [0, 0];
      // each corner's post just inside it, stacked to the roof's underside (never under the deck)
      for (const [x, z] of box.polygon) {
        const cx = x + (x > x0 ? -0.15 : 0.15);
        const cz = z + (z > z0 ? -0.15 : 0.15);
        for (let y = box.floorY; y < box.top - 0.05; y += ph - 0.05)
          out.push(at(post, cx, Math.max(box.floorY, Math.min(y, box.top - ph)), cz));
      }
    }
  }
  const roof = p.opts?.roof ?? "roof";
  if (roof !== "none") {
    const tiles =
      roof === "canopy"
        ? { small: "canopy" as const, big: "canopy" as const }
        : { small: "deckSmall" as const, big: "deck" as const };
    pushAll(out, floorOver(box.polygon, box.top, ctx.kit, `${d.seed}:${p.id}`, tiles));
  }
  ctx.made.set(
    p.id,
    `${box.walled ? "a walled" : "an open"} house ${round1(p.size?.length ?? 0)} x ${round1(p.size?.width ?? 0)}, ${roof === "none" ? "open to the sky" : roof === "canopy" ? "under a canopy" : "roofed"}`,
  );
  return out.length > 0
    ? [part(p.id, "deck", out, { rung: 50, kind: "silhouette" })]
    : [part(p.id, "deck", [], {})];
}

/** A bare upright (a pole, a funnel, a flagstaff): the piece stacked to its height at its station, no rig. */
export function makePole(p: ComposedPart, ctx: MakerContext): Part[] {
  const d = ctx.frame;
  const pole = ctx.kit.piece("pole");
  const at_ = p.at && "along" in p.at ? p.at : null;
  const h = p.size?.height;
  if (!pole || !at_ || h === undefined) {
    ctx.notes.set(p.id, {
      built: "",
      why: pole ? "a pole needs at.along and size.height" : "the theme has no pole piece",
    });
    return [];
  }
  const x = Math.round(at_.along * d.plan.length - d.plan.length / 2);
  // on the deck at its station (a raised deck over the cabin, never up through it)
  const found = deckAtStation(ctx.surfaces, x, at_.across ?? 0);
  if (!found.deck) {
    ctx.notes.set(p.id, { built: "", why: offDeckWhy(at_.along, at_.across ?? 0, undefined, found.there) });
    return [];
  }
  const foot = found.deck.y;
  const len = pole.variant.geom.size.y;
  const out: Placed[] = [];
  for (let y = 0; y < h - 0.05; y += len - 0.3)
    out.push(at(pole, x, foot + Math.min(y, h - len), at_.across ?? 0));
  return [part(`pole ${p.id}`, "top", out, { hold: "fastened" })];
}
