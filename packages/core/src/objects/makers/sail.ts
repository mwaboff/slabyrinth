/**
 * Sails that hang along the body (generator 7, `sailShapes`): one mechanism, the rig a data row of it (`ALONG_RIGS`).
 * A sail is rows of sail-cloth pieces, stepped, whose lengths follow the sail's shape between its spars: each row laid
 * from the luff (at the mast) aft to the leech as one fused run (arrange/fused.ts: ends buried in the next piece, no two
 * overlapping faces on one plane), so a slanted or curved leech is made of rows that end anywhere, not of whole tiles.
 *
 * - fore_and_aft (a gaff sail): a trapezoid between a boom low and a gaff over the mast's lower stage, aft of the mast;
 *   its leech the slanted sail piece's own cut where the palettes have one (1 across per 2 up: the gaff as long as the
 *   foot less half the sail's height, a triangle when that runs out), else whole rows stepping in.
 * - panel (a battened, junk sail): a tall sail beside the mast, a little of it ahead of it, its leech curved (widest a
 *   third of the way up), a batten along the top of every row, from over the deck's headroom to the mast's rigged height.
 * Square sails hang across the body on yards and are not this (objects/makers/mast.ts): a rectangle of whole pieces.
 *
 * Sized from the mast's stage and the body: no longer than the room aft of the mast (the stern, the next mast) and the
 * body allows; every spar and the sail keep standing headroom over the deck and houses actually under them (overhead.ts).
 * Sail cloth only (the ship kit's set and slanted sail pieces): with none, the sail is furled on its boom; never a wall,
 * banner or window piece. Furled, a fore-and-aft sail lies on its boom with its gaff lowered on it (no gaff aloft).
 */
import { run } from "../../arrange/along";
import { fusedRun, planeOffset, PROUD } from "../../arrange/fused";
import { polyline } from "../../arrange/path";
import { lengthwise, type ArrangePiece, type Placed } from "../../arrange/piece";
import { transform } from "../../arrange/transform";
import type { ObjectRig } from "../../contracts/plan";
import { pushAll } from "../../util/lists";
import { kitOr, type ObjectKit } from "../kit";
import { at, part, type Part } from "../recipe";
import type { MakerContext, ResolvedMast } from "./context";
import { HEADROOM, topUnder } from "./overhead";

/** A sail's shape along the body, by rig (data: a new rig is a row). */
interface AlongRig {
  /** Where the head stands, as a share of the mast's height: its lower stage's head, or its rigged height. */
  readonly head: "lowerStage" | "rigged";
  /** The shape of its rows' lengths: a slanted leech (gaff sail) or a curved one (panel). */
  readonly leech: "slant" | "curve";
  /** Its longest row over the body's beam and over its length (the lesser rules). */
  readonly beam: number;
  readonly length: number;
  /** The share of a row ahead of the mast (a junk sail's luff stands forward of it). */
  readonly ahead: number;
  /** Spars: a boom under its foot, a gaff over its head, a batten over every row. */
  readonly boom: boolean;
  readonly gaff: boolean;
  readonly battens: boolean;
}

export const ALONG_RIGS: Readonly<Partial<Record<ObjectRig, AlongRig>>> = {
  fore_and_aft: {
    head: "lowerStage",
    leech: "slant",
    beam: 1.6,
    length: 0.45,
    ahead: 0,
    boom: true,
    gaff: true,
    battens: false,
  },
  panel: {
    head: "rigged",
    leech: "curve",
    beam: 1,
    length: 0.3,
    ahead: 0.15,
    boom: true,
    gaff: false,
    battens: true,
  },
};

/** A sail row's piece height (the ship kit's small sails are 2 tall). */
const ROW = 2;
/** The least drop (tiles) between a sail's foot and head: one row less a little. */
const LEAST_DROP = 1.6;

/** The sail cloth an along sail is made of: 2-tall thin sail pieces, the widest first, and the slanted one. */
function sailCloth(kit: ObjectKit): { modules: ArrangePiece[]; slant: ArrangePiece | null } {
  const thin = (p: ArrangePiece): boolean =>
    p.variant.geom.size.z < 0.3 && Math.abs(p.variant.geom.size.y - ROW) < 0.25;
  const modules = (kit.standIn("shipSail")?.pieces ?? [])
    .filter(thin)
    .sort((a, b) => b.measures.length - a.measures.length);
  const slant =
    (kit.standIn("shipSailSlanted")?.pieces ?? [])
      .filter(thin)
      .sort((a, b) => a.measures.length - b.measures.length)[0] ?? null;
  return { modules, slant };
}

/** What a mast's along rig was built as, for the made-note. */
export interface AlongMade {
  readonly parts: Part[];
  /** In the plan's words: the sail's shape and size, or why it is furled or left out. */
  readonly made: string;
  /** Set when the sail or a spar was built less than asked, and why. */
  readonly short?: string;
}

/**
 * A mast's sail along the body (see the file header). `x` the mast's axis, `foot` the deck it stands on, `girth` its
 * width at the foot; `height` what it stands to (a broken mast less).
 */
export function alongRig(
  ctx: MakerContext,
  m: ResolvedMast,
  x: number,
  foot: number,
  height: number,
  girth: number,
  lowerStageTop: number,
  name: string,
): AlongMade {
  const { frame: d, kit } = ctx;
  const rig = ALONG_RIGS[m.rig];
  const plank = kit.piece("plank");
  if (!rig || !plank || m.sails === "none") return { parts: [], made: "a bare mast (no sail asked)" };
  const ph = plank.variant.geom.size.y;
  const half = d.plan.length / 2;
  const beam = 2 * d.plan.halfBeam;
  // the room aft of the mast: to the stern, or a tile short of the next mast aft
  const aftMast = ctx.masts.filter((q) => q.x < m.x).sort((a, b) => b.x - a.x)[0];
  const luff = x - girth / 2 - 0.05;
  const stop = Math.max(-half + 0.3, aftMast ? aftMast.x + 0.8 : -Infinity);
  const want = Math.min(rig.beam * beam, rig.length * d.plan.length, 0.6 * m.height);
  const ahead = rig.ahead * want;
  const long = Math.min(want - ahead, luff - stop);
  if (long < 1.5)
    return {
      parts: [],
      made: "",
      short: "no room aft of the mast for its sail (the stern or the next mast)",
    };
  const from = luff + ahead;
  const to = luff - long;
  // the foot: standing headroom over every deck and house under the sail's length (overhead.ts), the boom under it
  const under = topUnder(d, ctx.parts, ctx.surfaces, to, from, -0.5, 0.5);
  const boomY = Math.max(foot + 1.8, under + HEADROOM);
  const sailFoot = boomY + ph - 0.05;
  const headY =
    foot + (rig.head === "lowerStage" ? lowerStageTop - 0.3 : Math.min(0.75 * m.height, height - 0.3));
  const broken = m.broken !== null;
  const spars: Placed[] = [];
  const sparAt = (y: number, a: number, b: number, z = 0): void => {
    pushAll(
      spars,
      transform(
        run(lengthwise(plank), {
          path: polyline([
            [a, z],
            [b, z],
          ]),
          overlap: 0.005,
        }),
        { dy: y },
      ),
    );
  };
  if (boomY > foot + height - LEAST_DROP)
    return { parts: [], made: "", short: "its boom cannot clear the deck under it below the mast's head" };
  // a broken mast keeps its boom, sail lowered on it
  const set = m.sails === "set" && !broken;
  const cloth = sailCloth(kit);
  const drop = headY - sailFoot;
  if (!set || cloth.modules.length === 0 || drop < LEAST_DROP) {
    // furled: the sail lashed along its boom, the gaff lowered on it (no gaff aloft, no bare spar)
    sparAt(boomY, from, to);
    const roll = kit.piece("shipFurled") ?? kit.piece(kitOr(kit, "shipRope", "rope"));
    const out: Part[] = [part(`${name} boom`, "top", spars, { hold: "fastened" })];
    if (roll && !broken)
      out.push(
        part(
          `${name} furled sails`,
          "sails",
          transform(
            run(lengthwise(roll), {
              path: polyline([
                [from - 0.2, 0],
                [to + 0.2, 0],
              ]),
              overlap: 0.05,
            }),
            { dy: boomY + ph - 0.02 },
          ),
          { rung: 100, kind: "detail", hold: "fastened" },
        ),
      );
    const why =
      set && cloth.modules.length === 0
        ? "furled on its boom: no sail cloth in the palettes"
        : set
          ? "furled on its boom: the mast's lower stage has no room for a sail over the deck's headroom"
          : "furled on its boom";
    return {
      parts: out,
      made: `${why} (${round1(long + ahead)} long)`,
      ...(set ? { short: why } : {}),
    };
  }
  // the rows: bottom up, spread to the drop exactly (rows overlap a little where whole rows do not fit)
  const rows = fusedRun(sailFoot, drop, [ROW]).pieces.map((c) => c.centre - ROW / 2);
  const sizes = [...new Set(cloth.modules.map((p) => p.measures.length))];
  const moduleOf = (size: number): ArrangePiece | undefined =>
    cloth.modules.find((p) => p.measures.length === size);
  const lengths = rows.map((yb, r) => {
    const t = rows.length > 1 ? r / (rows.length - 1) : 0;
    if (rig.leech === "slant") return long + ahead - (yb - sailFoot) / 2;
    // a curved leech: widest a third of the way up, the head three quarters of it
    return (long + ahead) * (0.75 + 0.25 * Math.sin(Math.PI * (0.25 + 0.75 * t)));
  });
  const sail: Placed[] = [];
  // a panel sail hangs beside its mast, a fore-and-aft one on its centre line behind it
  const zs = rig.ahead > 0 ? girth / 2 + 4 * PROUD : 0;
  let topLength = 0;
  let topY = sailFoot;
  rows.forEach((yb, r) => {
    const len = lengths[r] ?? 0;
    if (len < 0.75) return;
    const slanted = rig.leech === "slant" && cloth.slant !== null && len >= 1;
    const body = slanted ? len - (cloth.slant?.measures.length ?? 1) : len;
    const laid = fusedRun(0, body, sizes);
    laid.pieces.forEach((c, k) => {
      const piece = moduleOf(c.size);
      if (piece) sail.push(at(piece, from - c.centre, yb, zs + planeOffset(r, k)));
    });
    let reach = laid.length;
    if (slanted && cloth.slant) {
      // the cut edge aft: the piece's square edge (-x) toward the mast, turned half round, beside the row's last
      const sw = cloth.slant.measures.length;
      sail.push(
        at(cloth.slant, from - laid.length - sw / 2, yb, zs + planeOffset(r, laid.pieces.length), 180),
      );
      reach = laid.length + sw;
    }
    topLength = reach;
    topY = yb + ROW;
    if (rig.battens) sparAt(yb + ROW - 0.05, from, from - reach, zs + 0.15);
  });
  if (sail.length === 0)
    return { parts: [], made: "", short: "no sail cloth row fits the mast's lower stage" };
  sparAt(boomY, from, to, zs);
  if (rig.gaff) sparAt(topY - 0.05, from, from - Math.max(1, topLength) - 0.2);
  const shape =
    rig.leech === "curve"
      ? "a battened sail with a curved leech"
      : cloth.slant
        ? topLength <= 1.05
          ? "a triangle (the slanted sail piece's cut, 1 across per 2 up)"
          : "a trapezoid (gaff shorter than boom, the leech the slanted sail piece's cut)"
        : "a trapezoid stepped row by row (no slanted sail piece in the palettes)";
  return {
    parts: [
      part(`${name} boom`, "top", spars, { hold: "fastened" }),
      {
        ...part(`${name} sail`, "sails", sail, { rung: 100, kind: "detail", hold: "fastened" }),
        fused: true,
      },
    ],
    made: `${shape}, ${round1(long + ahead)} along the foot and ${round1(topY - sailFoot)} tall, ${sail.length} pieces`,
  };
}

const round1 = (v: number): number => Math.round(v * 10) / 10;
