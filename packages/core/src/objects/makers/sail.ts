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
 * Placed off the mast as built (makers/solids.ts `standingIn`: a cluster of poles, the kit's wide base), never through
 * it. The sail as laid (its whole rows, its rows' real reach) keeps its row's proportion and a gaff shorter than its boom,
 * else it is furled and said.
 * Sail cloth only (the ship kit's set and slanted sail pieces): with none, the sail is furled on its boom; never a wall,
 * banner or window piece. Furled, a fore-and-aft sail lies on its boom with its gaff lowered on it (no gaff aloft).
 */
import { run } from "../../arrange/along";
import { fusedRun, planeOffset, type FusedRun } from "../../arrange/fused";
import { polyline } from "../../arrange/path";
import { lengthwise, placedBox, type ArrangePiece, type Placed } from "../../arrange/piece";
import { transform } from "../../arrange/transform";
import type { ObjectRig } from "../../contracts/plan";
import { maxOf, pushAll } from "../../util/lists";
import { kitOr, type ObjectKit } from "../kit";
import { at, part, type Part } from "../recipe";
import type { MakerContext, ResolvedMast } from "./context";
import { HEADROOM } from "./overhead";
import { skipForRig, standingIn, standsUnder } from "./solids";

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
  /**
   * Its proportion: the least and the most of its height (foot to head) over the length of its foot. A gaff sail
   * stands about as tall as it is long (a spanker 0.55 to 1.6), a battened junk sail taller (0.9 to 2.6).
   */
  readonly aspect: readonly [least: number, most: number];
}

export const ALONG_RIGS: Readonly<Partial<Record<ObjectRig, AlongRig>>> = {
  fore_and_aft: {
    head: "lowerStage",
    leech: "slant",
    beam: 1.6,
    length: 0.45,
    aspect: [0.55, 1.6],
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
    aspect: [0.9, 2.6],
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
/** The shortest foot (tiles) a sail along the body is set on; shorter, it is furled on its boom or left out. */
export const LEAST_LONG = 1.5;
/** How far (tiles) a sail and its spars stand off the mast as built: laced beside it, never through it. */
export const OFF_MAST = 0.05;
/** The lowest a boom stands over its mast's foot (tiles): the band of the mast an along rig is placed beside. */
const LOWEST_BOOM = 1.8;
/** How far a gaff reaches past its sail's head (tiles). */
const GAFF_OVER = 0.2;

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

/** One row of a sail as it will be laid: its bottom, its fused run of modules, the slanted piece at its leech. */
interface LaidRow {
  /** Its index among the rows the drop was spread to (its planes). */
  readonly r: number;
  readonly yb: number;
  readonly run: FusedRun;
  readonly slanted: boolean;
  /** How far it reaches aft from the luff (its run and its slanted piece). */
  readonly reach: number;
}

/** A sail as it will be laid: its rows, its height (foot to head), its foot's length and its head's (under the gaff). */
interface Laid {
  readonly rows: readonly LaidRow[];
  readonly height: number;
  readonly foot: number;
  readonly head: number;
}

/**
 * A mast's sail along the body (see the file header). `x` the mast's axis, `foot` the deck it stands on, `mast` the
 * mast's own pieces as built (the rig is placed off them); `height` what it stands to (a broken mast less).
 */
export function alongRig(
  ctx: MakerContext,
  m: ResolvedMast,
  x: number,
  foot: number,
  height: number,
  mast: readonly Placed[],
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
  const mastTop = foot + height - 0.3;
  const cloth = sailCloth(kit);
  const roll = kit.piece("shipFurled") ?? kit.piece(kitOr(kit, "shipRope", "rope"));
  // the mast as built over the heights the rig may span (its lowest boom to its head): the luff aft of it, a sail
  // beside it outside it (each piece's own half depth across, so its box clears the poles' boxes)
  const body = standingIn(mast, foot + LOWEST_BOOM, mastTop) ?? { x0: x, x1: x, z0: 0, z1: 0 };
  const beside = (halfDepth: number): number => (rig.ahead > 0 ? body.z1 + OFF_MAST + halfDepth : 0);
  const clothHalf = maxOf(
    [...cloth.modules, ...(cloth.slant ? [cloth.slant] : [])].map((p) => p.variant.geom.size.z / 2),
  );
  // the room aft of the mast: to the stern, or a tile short of the next mast aft
  const aftMast = ctx.masts.filter((q) => q.x < m.x).sort((a, b) => b.x - a.x)[0];
  const luff = body.x0 - OFF_MAST;
  const stop = Math.max(-half + 0.3, aftMast ? aftMast.x + 0.8 : -Infinity);
  const want = Math.min(rig.beam * beam, rig.length * d.plan.length, 0.6 * m.height);
  const ahead = rig.ahead * want;
  let long = Math.min(want - ahead, luff - stop);
  const from = luff + ahead;
  // a panel sail hangs beside its mast, a fore-and-aft one on its centre line behind it
  const zs = beside(Math.max(0, clothHalf));
  // the foot: standing headroom over what stands under the sail's whole length (makers/solids.ts: the decks and
  // everything the object's other parts built), the boom under it; something too tall to clear under the mast's
  // head stops the boom and its sail short of it aft, while the sail keeps its least length
  const skip = skipForRig(ctx, m.id);
  let boomY: number;
  let stopped: string | null = null;
  for (;;) {
    if (long < LEAST_LONG)
      return {
        parts: [],
        made: "",
        short: stopped
          ? `no room for its sail: ${stopped} stands under it, too tall to clear below the mast's head`
          : "no room aft of the mast for its sail (the stern or the next mast)",
      };
    const stretch = { x0: luff - long, x1: from, z0: zs - 0.5, z1: zs + 0.5 };
    const under = standsUnder(ctx, stretch, mastTop, skip);
    boomY = Math.max(foot + LOWEST_BOOM, under.top + HEADROOM);
    if (boomY + ph + LEAST_DROP <= mastTop) break;
    const h = under.highest ? placedBox(under.highest.piece) : null;
    // (only a thing aft of the luff can be stopped short of; one at the mast leaves no sail)
    if (!h || h.max.x + 0.5 >= luff - LEAST_LONG) {
      long = 0;
      stopped = h ? `"${under.highest?.partId ?? ""}"` : "the deck";
      continue;
    }
    stopped = `"${under.highest?.partId ?? ""}"`;
    long = Math.min(long, luff - (h.max.x + 0.5));
  }
  const roomLong = long;
  const sailFoot = boomY + ph - 0.05;
  const sizes = [...new Set(cloth.modules.map((p) => p.measures.length))];
  const sw = cloth.slant?.measures.length ?? 0;
  // the sail as it will be laid: `n` whole rows bottom up, edge to edge (a row half buried under the next shows too
  // little of itself), each row's length by the rig's leech, and its run as laid
  const layRows = (n: number, foot: number): Laid => {
    const full = foot + ahead;
    const ys = Array.from({ length: Math.max(0, n) }, (_, r) => sailFoot + r * ROW);
    const rows: LaidRow[] = [];
    ys.forEach((yb, r) => {
      const t = ys.length > 1 ? r / (ys.length - 1) : 0;
      // a slanted leech: in by half the rise; a curved one widest a third of the way up, the head three quarters of it
      const len =
        rig.leech === "slant"
          ? full - (yb - sailFoot) / 2
          : full * (0.75 + 0.25 * Math.sin(Math.PI * (0.25 + 0.75 * t)));
      if (len < 0.75) return;
      const slanted = rig.leech === "slant" && cloth.slant !== null && len >= 1;
      const laid = fusedRun(0, slanted ? len - sw : len, sizes);
      rows.push({ r, yb, run: laid, slanted, reach: laid.length + (slanted ? sw : 0) });
    });
    const first = rows[0];
    const last = rows[rows.length - 1];
    return {
      rows,
      height: last ? last.yb + ROW - sailFoot : 0,
      foot: first?.reach ?? 0,
      // (a slanted piece's cut runs out at its top: the head is the run under it)
      head: last ? (last.slanted ? last.run.length : last.reach) : 0,
    };
  };
  // whole rows to a head: the nearest count to `top` (or the most at or under it), under the mast's head
  const mostRows = Math.max(0, Math.floor((mastTop - sailFoot) / ROW + 1e-6));
  const rowsTo = (top: number, under = false): number =>
    Math.min(mostRows, Math.max(0, (under ? Math.floor : Math.round)((top - sailFoot) / ROW + 1e-6)));
  const [least, most] = rig.aspect;
  // a spar as built: at least one whole plank, laid from its mast end (`sparAt`)
  const pl = plank.measures.length;
  const sparLength = (l: number): number => Math.max(pl, l);
  // what the sail as laid breaks of its row: too low for its foot, too tall, or a gaff no shorter than its boom
  const fault = (s: Laid, foot: number): "low" | "high" | "gaff" | null =>
    s.rows.length === 0 || s.height < LEAST_DROP || s.height < least * s.foot - 1e-6
      ? "low"
      : s.height > most * s.foot + 1e-6
        ? "high"
        : rig.gaff && sparLength(Math.max(1, s.head) + GAFF_OVER) >= sparLength(foot + ahead) - 1e-6
          ? "gaff"
          : null;
  let n = rowsTo(
    foot + (rig.head === "lowerStage" ? lowerStageTop - 0.3 : Math.min(0.75 * m.height, height - 0.3)),
  );
  // the sail's proportion (its rig's row), of the sail as laid: too low for its foot (or a gaff as long as its boom),
  // its head rises up the mast a whole row at a time as far as the mast allows, then its foot shortens; too tall, its
  // head comes down; a sail that still breaks its row is furled, and said
  const set = m.sails === "set" && m.broken === null && cloth.modules.length > 0;
  let raised = false;
  let shortened = false;
  let shape = layRows(n, long);
  for (let i = 0; set && i < 60 && long >= LEAST_LONG; i++) {
    const f = fault(shape, long);
    if (f === null) break;
    if (f === "high") n = rowsTo(sailFoot + most * shape.foot, true);
    else if (n < mostRows) {
      n++;
      raised = true;
    } else if (f === "low" && shape.rows.length > 0) {
      long -= Math.max(0.1, shape.foot - shape.height / least);
      shortened = true;
    } else break;
    shape = layRows(n, long);
  }
  const unshaped = set && (long < LEAST_LONG || fault(shape, long) !== null);
  const proportioned = [
    stopped ? `stopped short of ${stopped}` : "",
    shortened
      ? "its foot shortened to keep its proportion"
      : raised
        ? "its head raised to keep its proportion"
        : "",
  ]
    .filter(Boolean)
    .join(", ");
  // (a sail whose proportion leaves it outside its row is furled on the boom the room allows)
  if (unshaped) long = roomLong;
  const to = luff - long;
  const broken = m.broken !== null;
  const spars: Placed[] = [];
  // a spar from its mast end `a` toward `b` (aft); one shorter than a plank is a whole plank from its mast end, never
  // centred on its span (it would reach forward into the mast)
  const sparAt = (y: number, a: number, b: number, z = 0): void => {
    const end = a + (b < a ? -1 : 1) * sparLength(Math.abs(b - a));
    pushAll(
      spars,
      transform(
        run(lengthwise(plank), {
          path: polyline([
            [a, z],
            [end, z],
          ]),
          overlap: 0.005,
        }),
        { dy: y },
      ),
    );
  };
  if (!set || unshaped) {
    // furled: the sail lashed along its boom, the gaff lowered on it (no gaff aloft, no bare spar); beside the mast
    // as the set sail would be
    const rz = beside(roll ? roll.measures.width / 2 : 0);
    sparAt(boomY, from, to, rz);
    const out: Part[] = [part(`${name} boom`, "top", spars, { hold: "fastened" })];
    if (roll && !broken)
      out.push(
        part(
          `${name} furled sails`,
          "sails",
          transform(
            run(lengthwise(roll), {
              path: polyline([
                [from - 0.2, rz],
                [to + 0.2, rz],
              ]),
              overlap: 0.05,
            }),
            { dy: boomY + ph - 0.02 },
          ),
          { rung: 100, kind: "detail", hold: "fastened" },
        ),
      );
    const asked = m.sails === "set" && !broken;
    const why =
      asked && cloth.modules.length === 0
        ? "furled on its boom: no sail cloth in the palettes"
        : asked
          ? "furled on its boom: under the mast's head it has no room for a sail of its rig's proportion"
          : "furled on its boom";
    return {
      parts: out,
      made: `${why} (${round1(long + ahead)} long)`,
      ...(asked ? { short: why } : {}),
    };
  }
  const moduleOf = (size: number): ArrangePiece | undefined =>
    cloth.modules.find((p) => p.measures.length === size);
  const sail: Placed[] = [];
  for (const row of shape.rows) {
    row.run.pieces.forEach((c, k) => {
      const piece = moduleOf(c.size);
      if (piece) sail.push(at(piece, from - c.centre, row.yb, zs + planeOffset(row.r, k)));
    });
    if (row.slanted && cloth.slant)
      // the cut edge aft: the piece's square edge (-x) toward the mast, turned half round, beside the row's last
      sail.push(
        at(
          cloth.slant,
          from - row.run.length - sw / 2,
          row.yb,
          zs + planeOffset(row.r, row.run.pieces.length),
          180,
        ),
      );
    if (rig.battens) sparAt(row.yb + ROW - 0.05, from, from - row.reach, zs + 0.15);
  }
  if (sail.length === 0)
    return { parts: [], made: "", short: "no sail cloth row fits the mast's lower stage" };
  sparAt(boomY, from, to, zs);
  const topY = sailFoot + shape.height;
  if (rig.gaff) sparAt(topY - 0.05, from, from - Math.max(1, shape.head) - GAFF_OVER);
  const shape0 =
    rig.leech === "curve"
      ? "a battened sail with a curved leech"
      : cloth.slant
        ? shape.head <= 0.05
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
    made: `${shape0}, ${round1(shape.foot)} along the foot and ${round1(shape.height)} tall, ${sail.length} pieces${proportioned ? ` (${proportioned})` : ""}`,
    ...(stopped ? { short: `stopped short of ${stopped}, too tall to clear under the mast's head` } : {}),
  };
}

const round1 = (v: number): number => Math.round(v * 10) / 10;
