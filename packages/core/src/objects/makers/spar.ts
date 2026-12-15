/**
 * The `spar` maker: a long beam run from an end of the body. Forward (the plan word's spar), a bowsprit 0.3 of the
 * length: the ship kit's bowsprit sections end to end on its hull (each section's low end on the last one's measured
 * high end: objects/shipKitGeometry.ts), else heavy timbers stepping up with a lighter boom beyond. Aft (`at.along`
 * 0, a preset's), a boom 0.12 of the length from the aftmost mast over the back, only where no raised deck stands a
 * storey up in its way (no rooms aboard, not the kit's hull) and a mast carries it.
 */
import { run } from "../../arrange/along";
import { polyline } from "../../arrange/path";
import { lengthwise, type ArrangePiece, type Arrangement, type Placed } from "../../arrange/piece";
import { transform } from "../../arrange/transform";
import { SHIP_KIT_FRAME, deckAt, shellTop, stemAt } from "../body";
import { MEASURED_PROPS } from "../shipKitGeometry";
import { at, part, type Part } from "../recipe";
import { generatorProfile } from "../../plan/generator";
import type { ComposedPart, MakerContext } from "./context";
import { HEADROOM } from "./overhead";
import { skipForRig, standsUnder } from "./solids";

/** The bowsprit's reach over the length, and the boom's past the back. */
const BOWSPRIT = 0.3;
const BOOM = 0.12;

export function makeSpar(p: ComposedPart, ctx: MakerContext): Part[] {
  const aft = p.at !== undefined && "along" in p.at && p.at.along < 0.5;
  return aft ? boom(ctx) : bowsprit(ctx);
}

function bowsprit(ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  const timber = kit.piece("timber");
  const plank = kit.piece("plank");
  const half = d.plan.length / 2;
  const reach = BOWSPRIT * d.plan.length;
  const sprit = kit.standIn("shipBowsprit")?.pieces ?? [];
  const section = (v: string): ArrangePiece | undefined => sprit.find((q) => q.variant.variant === v);
  const [sBase, sMid, sTop] = [section("base"), section("mid"), section("top")];
  if (d.hull && sBase && sMid && sTop) {
    // the kit's bowsprit: base, mid and top end to end from the stem, each section's low end on the last one's high
    // end (measured: objects/shipKitGeometry.ts; each rises toward its +z, turned to the bow)
    const out: Placed[] = [];
    const ends = MEASURED_PROPS.bowsprit;
    let ox = half - 1.5;
    let oy = d.deck;
    const chain = [
      { q: sBase, e: ends.base },
      { q: sMid, e: ends.mid },
      { q: sTop, e: ends.top },
    ];
    chain.forEach(({ q, e }, i) => {
      if (i > 0) {
        const prev = chain[i - 1]?.e ?? e;
        ox += prev.high[0] - e.low[0];
        // (up by the last one's measured rise to its box's foot: the mesh's 0.2 dip below its origin is not in the
        // catalog box, so the boxes meet and the dip lies along the last section's end)
        oy += prev.high[1] - Math.max(e.low[1], 0);
      }
      // (the piece's box centre lies its bounds centre ahead of its origin)
      out.push(at(q, ox + q.variant.geom.boundsCenter.z, oy, 0, SHIP_KIT_FRAME.bowYaw));
    });
    return [part("bowsprit", "top", out, { hold: "fastened", role: "member" })];
  }
  if (!timber) return [];
  const y0 = shellTop(d, half) - 0.35;
  const x0 = stemAt(d, y0) - 1.2;
  const heavy = run(lengthwise(timber), {
    path: polyline([
      [x0, 0],
      [x0 + 0.65 * reach + 1.2, 0],
    ]),
    overlap: 0.1,
  });
  const boomStart = x0 + 0.65 * reach + 0.6;
  const light = plank
    ? run(lengthwise(plank), {
        path: polyline([
          [boomStart, 0],
          [x0 + reach + 1.2, 0],
        ]),
        overlap: 0.1,
      })
    : [];
  const rise = (a: Arrangement, base: number): Placed[] =>
    a.map((q) => ({ ...q, y: base + 0.1 * (q.x - x0) }));
  return [
    part("bowsprit", "top", [...rise(heavy, y0), ...rise(light, y0 + 0.3)], {
      hold: "fastened",
      role: "member",
    }),
  ];
}

function boom(ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  const plank = kit.piece("plank");
  const aftmost = [...ctx.masts].sort((a, b) => a.x - b.x)[0];
  // with rooms aboard the quarterdeck stands a storey up, where the boom would run through it: no boom
  // (the kit's raised deck aft stands a storey up, where it would run through it too)
  if (!plank || !aftmost || d.interior || d.hull) return [];
  const half = d.plan.length / 2;
  // generator 7 (`sparsClearDecks`): headroom over every deck under its whole length (a raised deck aft)
  const y = generatorProfile(kit.generator).sparsClearDecks
    ? Math.max(
        deckAt(d, aftmost.x) + 2.2,
        standsUnder(
          ctx,
          { x0: -half - BOOM * d.plan.length, x1: aftmost.x, z0: -0.3, z1: 0.3 },
          deckAt(d, aftmost.x) + aftmost.height,
          skipForRig(ctx, ""),
        ).top + HEADROOM,
      )
    : deckAt(d, aftmost.x) + 2.2;
  const b = run(lengthwise(plank), {
    path: polyline([
      [aftmost.x, 0],
      [-half - BOOM * d.plan.length, 0],
    ]),
    overlap: 0.08,
  });
  return [part("boom", "top", transform(b, { dy: y }), { hold: "fastened", role: "member" })];
}
