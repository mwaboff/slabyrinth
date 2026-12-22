/**
 * `sweep` (generator 9, switch `roundBodies`; arrange/assembly.ts): a round hollow body round a path in any direction,
 * of props. Its shape is a field (bodyField.ts); what it is laid from changes along the path with its thickness:
 *
 *   about one piece thick   single pieces one after another (assemblyChain.ts), each as thick as the body there;
 *   thicker                 a skin in level courses (bodySkin.ts) of the biggest piece of the list that suits: no longer,
 *                           deeper or higher than lets it follow the shape.
 *
 * Where two stretches meet each reaches a little into the other. The whole is then looked at from inside (bodyCheck.ts)
 * and refused while light gets in; the checks that compare neighbours skip it (its group is `open`).
 */
import type { AssemblySweep } from "../contracts/plan";
import { PLAN_LIMITS } from "../contracts/plan";
import { contentCache } from "../util/build";
import { canonicalJson } from "../util/canonical";
import { maxOf, minOf, pushAll } from "../util/lists";
import { overlapArea, turnedFootprint } from "../util/turn";
import { lineOf, type AlongWay } from "./assemblyAlong";
import { chainAlong } from "./assemblyChain";
import type { CopyContext } from "./assemblyCopies";
import { num } from "./assemblyFrame";
import { courseStep, measured, rowStep, type Measured } from "./assemblyShell";
import { leaks, OPEN_SHARE, roomIn, within } from "./bodyCheck";
import { between, BodyField, goneOn, radiusAt, swelling, type Swelling } from "./bodyField";
import { floorIn, type BodyFloor } from "./bodyFloor";
import { gridOver, type Cut } from "./bodyRaster";
import { headingsOf, skinOf } from "./bodySkin";
import { placesAt, reached, type V3 } from "./curve";
import { placedBox, type ArrangePiece, type Placed } from "./piece";

const CAP = PLAN_LIMITS.piecesPerAssembly;
/** A part of more pieces than this leaves the rest of its design thin: a bigger piece of the design is named. */
export const HALF = CAP / 2;
/** A single piece may be this much thinner or thicker than the body it makes; where nothing else suits, `LOOSE` more. */
const THIN = 0.72;
const THICK = 1.4;
const LOOSE = 1.15;
/** An end thinner than every piece is laid of the thinnest, if that is no more than this thicker (tiles). */
const TIP = 0.5;
/** The path is read for its thickness every this much of its length (tiles), at most this many times. */
const READ = 0.25;
const READS = 400;
/** A skin that needs at least this many pieces is not laid of fine ones where bigger do (about twice as many are laid). */
const FEW = 64;
/** Two stretches laid differently reach this far into each other (tiles). */
const INTO = 0.15;

/** A stretch of the path, from and to in tiles along it: a skin of one piece, or single pieces (null). */
interface Run {
  readonly from: number;
  readonly to: number;
  readonly skin: Measured | null;
}

/** What laying a body came to: its pieces, or why it is refused. */
interface Body {
  readonly laid: Placed[] | null;
  readonly refused: ReadonlyArray<readonly [message: string, hint: string]>;
  readonly notes: readonly string[];
  /** What another piece of the design is held against (none: refused before a skin was laid). */
  readonly skin?: Laid;
}

/** What a body's skin came to. */
interface Laid {
  /** How many pieces it takes: about, where it is refused as too many. */
  readonly takes: number;
  /** How thick it is, and how wide its inside is where people are to get in (null: they are not). */
  readonly thick: number;
  readonly wide: number | null;
  readonly uses: readonly Measured[];
  /** About how many of one other piece would do instead; null where that does not suit. */
  readonly instead: (m: Measured) => number | null;
}
/** Bodies by all that they are laid from: one takes seconds when it is big, and most calls of a session change none. */
const BODIES = contentCache<Body>(64);

/** The pieces of a `sweep` part; null when it is refused (c.refuse says why). `design`: every prop of its design. */
export function bodyPieces(
  part: AssemblySweep,
  pieces: readonly ArrangePiece[],
  floorPieces: readonly ArrangePiece[],
  design: readonly ArrangePiece[],
  c: CopyContext,
  carried?: AlongWay["carried"],
): Placed[] | null {
  const facts = [...pieces, ...floorPieces].map((p) => [c.keyOf(p.variant.uuid), c.snaps.snapshotOf(p) ?? null]); // prettier-ignore
  const drawn = (carried && lineOf(part, c)?.points.map((p) => carried.to(p))) ?? null;
  const key = canonicalJson([{ ...part, note: undefined }, c.seed, c.label, facts, drawn]);
  const { laid, refused, notes, skin } = BODIES(key, () => {
    const body = { refused: [] as Array<readonly [string, string]>, notes: [] as string[] };
    let skin: Laid | undefined;
    const own: CopyContext = {
      ...c,
      refuse: (message, hint) => body.refused.push([message, hint]),
      log: { problems: [], notes: body.notes, moves: [] },
    };
    const laid = layBody(part, pieces, floorPieces, own, (s) => (skin = s), carried);
    return { ...body, laid, ...(skin ? { skin } : {}) };
  });
  const better = skin ? betterOf(skin, design, c) : "";
  for (const [message, hint] of refused) c.refuse(message, `${hint}${better}`);
  pushAll(c.log.notes, notes.map((n) => `${n}${better}`)); // prettier-ignore
  return laid;
}

/** Another piece of the design that would do better: far fewer of it, or a thinner one where the inside is narrow. */
function betterOf(skin: Laid, design: readonly ArrangePiece[], c: CopyContext): string {
  const others = design.flatMap((p) => {
    const m = measured(p, c.snaps);
    const takes = skin.uses.some((u) => u.piece.variant.uuid === p.variant.uuid) ? null : skin.instead(m);
    return takes === null || takes > HALF ? [] : [{ m, takes, more: 2 * (skin.thick - m.depth) }];
  });
  const name = (m: Measured): string => c.keyOf(m.piece.variant.uuid);
  if (skin.takes > HALF) {
    // (the finest of those: it follows the shape best)
    const [fewer] = others.filter((o) => o.takes < skin.takes / 2).sort((a, b) => b.takes - a.takes);
    return fewer ? `; of ${name(fewer.m)} it would take about ${String(fewer.takes)}` : "";
  }
  const [thinnest] = others.sort((a, b) => b.more - a.more);
  return thinnest && skin.wide !== null && thinnest.more > Math.max(0.2, 0.15 * skin.wide)
    ? `; ${name(thinnest.m)}, ${num(thinnest.m.depth)} thick, would leave ${num(thinnest.more)} more, for about ${String(thinnest.takes)} pieces`
    : "";
}

function layBody(
  part: AssemblySweep,
  pieces: readonly ArrangePiece[],
  floorPieces: readonly ArrangePiece[],
  c: CopyContext,
  say: (skin: Laid) => void,
  carried?: AlongWay["carried"],
): Placed[] | null {
  const no = (message: string, hint: string): null => {
    c.refuse(message, hint);
    return null;
  };
  const tile = [...pieces, ...floorPieces].find((p) => p.measures.kind === "tile");
  if (tile !== undefined)
    return no(
      `${c.keyOf(tile.variant.uuid)} is a tile: sweep lays props only`,
      `Use a prop of the same shape (find_pieces like:${tile.variant.uuid.slice(0, 8)} kind:prop).`,
    );
  const drawn = lineOf(part, c);
  if (drawn === null) return null;
  const line = { points: drawn.points.map((p) => carried?.to(p) ?? p), closed: drawn.closed };
  const total = reached(line).ends.at(-1) as number;
  if (part.openEnds !== undefined && (line.closed || total < 1e-9))
    return no(
      `its path ${line.closed ? "is closed" : "is one point, a ball"} and has no ends to open`,
      "leave openEnds out",
    );
  const stretch = part.stretch ?? [1, 1, 1];
  const cuts = (part.cuts ?? []).map(({ from, to }): Cut => {
    const by = (f: (a: number, b: number) => number): V3 => [f(from[0], to[0]), f(from[1], to[1]), f(from[2], to[2])]; // prettier-ignore
    return { lo: by(Math.min), hi: by(Math.max) };
  });
  const shape = swelling(line, part.radius, Array.isArray(part.path) ? part.path.length : null);
  const listed = pieces.map((p) => measured(p, c.snaps));
  const runs = laidFrom(shape, stretch, listed, total);
  if (!Array.isArray(runs)) {
    const { across, band, flat, steep } = runs;
    const wide = flat < 0.5 ? Math.min(across, band) : across;
    const range = (size: number): string => `${num(size * THIN)} to ${num(size * THICK)}`;
    const up =
      steep < 0.1
        ? `${range(band)} high`
        : flat < 0.1
          ? `${range(band)} long`
          : `with ${num(steep)} of its length and ${num(flat)} of its height together ${range(band)} (pieces cannot tilt),`;
    return no(
      `at [${runs.at.map(num).join(", ")}] it is ${num(Math.min(across, band))} thick, and none of its pieces suits that`,
      `list a piece ${range(across)} deep and ${up} to go one after another there, or one at most ${num(wide * 0.8)} long, ${num((wide * 2) / 3)} deep and ${num(flat < 0.5 ? wide : Math.min(wide, band))} high for a skin`,
    );
  }

  const start = part.openEnds === "start" || part.openEnds === "both";
  const end = part.openEnds === "end" || part.openEnds === "both";
  const on = 2 + 2 * maxOf(listed.map((m) => Math.max(m.length, m.height)));
  const long = goneOn(shape, start, end, on);
  const [zero, far] = [start ? on : 0, reached(long.line).ends.at(-1) as number];
  const [body, whole] = [new BodyField(shape, stretch), new BodyField(long, stretch)];
  const skins = runs.flatMap((r) => r.skin ?? []);
  const thick = Math.max(0, maxOf(skins.map((s) => s.depth)));
  const instead = (m: Measured): number | null => {
    const alone = laidFrom(shape, stretch, [m], total);
    return Array.isArray(alone) && alone.every((r) => r.skin) ? 2 * fewestOf(shape, stretch, alone) : null;
  };
  const many = (takes: number): null => {
    say({ takes, thick, wide: null, uses: skins, instead });
    return tooMany(c, takes);
  };
  const floors: BodyFloor[] = [];
  for (const [i, { y }] of (part.floors ?? []).entries()) {
    const floorPiece = floorPieces[i] as ArrangePiece;
    const m = measured(floorPiece, c.snaps);
    const deep = minOf(skins.map((s) => s.depth));
    const headings = headingsOf(line.points);
    const laid = skins.length > 0 ? floorIn({ body, whole, cuts, deep, headings }, y, m, c.snaps) : null;
    if (laid === null)
      return no(
        `its floor at ${num(y)} lies outside it, or where it is too narrow for one`,
        `put the top of a floor between ${num(body.bottom)} and ${num(body.top)}, where the body is well over ${num(2 * thick)} wide: its skin is ${num(thick)} thick on each side`,
      );
    if (laid.pieces.length === 0)
      return no(
        `no ${c.keyOf(floorPiece.variant.uuid)} fits in its floor at ${num(y)}: it is ${num(m.length)} long, and the body is too narrow there`,
        "use a shorter piece for that floor, or put the floor where the body is wider",
      );
    floors.push(laid);
  }
  const ways = cuts.map((cut) => through(cut, body, thick));
  let low = -Infinity;
  const out: Placed[] = [];
  const said: string[] = [];
  for (const [i, r] of runs.entries()) {
    const joins = [
      runs[i - 1] ?? (line.closed ? runs.at(-1) : undefined),
      runs[i + 1] ?? (line.closed ? runs[0] : undefined),
    ];
    const alone = runs.length === 1;
    const from = zero + Math.max(0, alone ? 0 : r.from - (joins[0] ? INTO : 0));
    const to = zero + (alone ? total : Math.min(total, r.to + (joins[1] ? INTO : 0)));
    // (open: the path's own end without a skin, or where another skin goes on)
    const open = [r.from <= 0 && start, r.to >= total && end].map(
      (own, k) => own || (!alone && joins[k]?.skin !== null && joins[k] !== undefined),
    );
    const mine = between(long, from, to);
    if (r.skin === null) {
      const all = singles(mine, drawn.curved, stretch, pieces, c);
      const laid = all.filter((p) => !cuts.some((cut) => inCut(p, cut)));
      pushAll(out, laid);
      said.push(`${countsOf(laid, c)} one after another`);
      continue;
    }
    const own = new BodyField(mine, stretch);
    const fewest = fewestIn(own, r.skin);
    // (well over the limit before it is laid: a guess refuses nothing that may fit)
    if (fewest > 1.5 * CAP) return many(2 * fewest);
    const [a, b] = [mine.line.points[0] as V3, mine.line.points.at(-1) as V3];
    const skin = skinOf(
      {
        body: own,
        whole: open.some(Boolean)
          ? new BodyField(between(long, open[0] ? 0 : from, open[1] ? far : to), stretch)
          : own,
        stands: Math.hypot(b[0] - a[0], b[2] - a[2]) <= Math.abs(b[1] - a[1]),
        headings: headingsOf(mine.line.points),
        cuts: ways,
        floors,
      },
      r.skin,
      CAP - out.length,
      c.snaps,
      `${c.seed}/${String(i)}`,
    );
    if (out.length + skin.takes > CAP) return many(out.length + skin.takes);
    pushAll(out, skin.pieces);
    low = Math.max(low, skin.low);
    // (a short stretch that its neighbours reach over needs none)
    if (skin.pieces.length > 0) said.push(`${countsOf(skin.pieces, c)} in ${String(skin.courses)} courses`);
  }
  for (const f of floors) said.push(`${countsOf(f.pieces, c)} in a floor at ${num(f.y)}`);
  const idle = cuts.findIndex(
    (cut) => !opens(cut, body, skins) && !floors.some((f) => f.holes.includes(cut)),
  );
  if (idle >= 0) {
    const [x0, z0, x1, z1] = body.plan(-Infinity, Infinity) ?? [0, 0, 0, 0];
    return no(
      `its cut ${String(idle + 1)} opens nothing: no skin and no floor of it lies there`,
      `it reaches from [${[x0, body.bottom, z0].map(num).join(", ")}] to [${[x1, body.top, z1].map(num).join(", ")}]: a cut goes from outside it to inside`,
    );
  }
  if (!c.open) {
    // (a floor closes the body only where it lies in place of its skin)
    const closing = floors.filter((f) => f.y <= low).flatMap((f) => f.pieces);
    const [p, wide] = [line.points, 1.5 * maxOf([...stretch])];
    const seen = leaks(line, body, whole, [...out, ...closing], {
      cuts: ways,
      deep: thick,
      low,
      course: Math.max(0, maxOf(skins.map((s) => s.height))),
      ends: [
        ...(start ? [{ at: p[0] as V3, from: p[1] as V3, round: wide * radiusAt(shape, 0) }] : []),
        ...(end ? [{ at: p.at(-1) as V3, from: p.at(-2) as V3, round: wide * radiusAt(shape, total) }] : []),
      ],
    });
    if (seen.share > OPEN_SHARE && seen.at) {
      const at = seen.at;
      const long = maxOf(skins.map((s) => s.length));
      const cut = cuts.findIndex((b) => within(at, b, long, long)) + 1;
      const [where, hint] =
        at[1] < low
          ? [
              ", between its lowest floor and its skin",
              "put that floor a little higher, or use a smaller piece",
            ]
          : cut > 0
            ? [
                `, beside its cut ${String(cut)}: a piece ${num(long)} long finds no room there and would reach into the cut`,
                `use a piece at most ${num(long / 2)} long, or a smaller cut or a wider body there`,
              ]
            : ["", "use a smaller piece, a thicker body or a gentler bend there"];
      return no(
        `its skin would not close: ${num(seen.share * 100)} % of the lines from one place inside get out, such as at [${at.map(num).join(", ")}]${where}`,
        hint,
      );
    }
  }
  const all = [...out, ...floors.flatMap((f) => f.pieces)];
  if (all.length > CAP) return many(all.length);
  // (the inside, where people are to get in)
  const heights = floors.length > 0 ? floors.map((f) => f.y) : cuts.length > 0 || start || end ? [null] : [];
  const rooms = skins.length > 0 ? heights.map((y) => ({ y, ...roomIn(line, all, y) })) : [];
  const skinned = skins.length > 0 ? [`its skin is ${num(thick)} thick`] : [];
  c.log.notes.push(
    [`${c.label}: a body of ${said.join(", then ")}`, ...skinned, ...rooms.map(roomWords)].join("; "),
  );
  const wide = rooms.length > 0 ? minOf(rooms.map((r) => r.wide)) : null;
  say({ takes: all.length, thick, wide, uses: skins, instead });
  const laid = floors.flatMap((f, i) =>
    f.pieces.map((p, k): Placed => ({
      ...p,
      shell: { shell: `${c.seed}/floor${String(i)}`, course: 0, kind: "course" },
      ...(k === 0 ? { carries: { decks: [f.deck], ways: [] } } : {}),
    })),
  );
  return [...out, ...laid];
}

/** "clear over its floor at 0.5: 3.2 wide, 4.1 high". */
function roomWords({ y, wide, high }: { y: number | null; wide: number; high: number }): string {
  const size = (v: number): string => (v === Infinity ? "open" : num(v));
  const room =
    wide > 0 ? `${size(wide)} wide, ${size(high)} high` : "none along its path, its pieces fill it";
  return `clear ${y === null ? "inside" : `over its floor at ${num(y)}`}: ${room}`;
}

/** How thick a body's skins are at most, at its flanks or its top (0: it has none). */
const thickest = (skins: readonly Measured[]): number =>
  Math.max(0, maxOf(skins.map((s) => s.depth)), maxOf(skins.map((s) => s.height)));

/** Whether a cut takes anything out of a body's skin: a place in it no deeper in the body than the skin is thick. */
function opens(cut: Cut, body: BodyField, skins: readonly Measured[]): boolean {
  const deep = thickest(skins);
  const along = ([0, 1, 2] as const).map((k) => {
    const n = Math.min(24, Math.ceil((cut.hi[k] - cut.lo[k]) / 0.15) + 1);
    return Array.from({ length: n + 1 }, (_, i) => cut.lo[k] + ((cut.hi[k] - cut.lo[k]) * i) / n);
  });
  return (along[0] ?? []).some((x) =>
    (along[1] ?? []).some((y) =>
      (along[2] ?? []).some((z) => {
        const at = body.at(x, y, z);
        return at < 0 && at > -deep;
      }),
    ),
  );
}

/**
 * A cut that ends inside a skin `deep` thick, made to go through it: else a strip of the wall stands behind a door. Its
 * innermost side is moved in to where the skin behind the thinnest place on it ends.
 */
function through({ lo, hi }: Cut, body: BodyField, deep: number): Cut {
  const middle = lo.map((v, k) => (v + (hi[k] as number)) / 2);
  const at = (k: number, v: number, rest: readonly number[] = middle): V3 =>
    [0, 1, 2].map((i) => (i === k ? v : (rest[i] as number))) as unknown as V3;
  const sides = [0, 1, 2].flatMap((k) => [
    { k, out: -1, v: hi[k] as number },
    { k, out: 1, v: lo[k] as number },
  ]);
  const [inner] = sides.sort((a, b) => body.at(...at(a.k, a.v)) - body.at(...at(b.k, b.v)));
  if (inner === undefined || body.at(...at(inner.k, inner.v)) >= 0) return { lo, hi };
  const { k, out, v } = inner;
  /** From a place on that side back out through the skin: what is missing of its thickness. */
  const missing = (rest: readonly number[]): number => {
    if (body.at(...at(k, v, rest)) >= 0) return 0;
    let far = 0;
    while (far < deep && body.at(...at(k, v + out * far, rest)) < 0) far += 0.05;
    return Math.max(0, deep - far);
  };
  const spread = [0.02, 0.5, 0.98];
  const places = spread.flatMap((a) =>
    spread.map((b) =>
      [a, b, k === 0 ? a : b].map((t, i) => (1 - t) * (lo[i] as number) + t * (hi[i] as number)),
    ),
  );
  const by = maxOf(places.map(missing));
  const moved = v - out * (by > 0 ? by + 0.05 : 0);
  return out < 0 ? { lo, hi: at(k, moved, hi) } : { lo: at(k, moved, lo), hi };
}

function tooMany(c: CopyContext, count: number): null {
  c.refuse(
    `its skin takes about ${String(count)} pieces, over ${String(CAP)}`,
    `use a piece that covers ${num((1.2 * count) / CAP)} times as much, or make the body ${num(Math.sqrt((1.2 * count) / CAP))} times smaller`,
  );
  return null;
}

/** Whether a piece's box reaches into a cut. */
function inCut(p: Placed, { lo, hi }: Cut): boolean {
  const { x, z } = p.piece.variant.geom.size;
  const b = placedBox(p);
  const [wide, long] = [hi[0] - lo[0], hi[2] - lo[2]];
  const box = turnedFootprint(lo[0] + wide / 2, lo[2] + long / 2, wide, long, 0);
  const foot = turnedFootprint(p.x, p.z, x, z, p.yaw);
  return b.min.y < hi[1] && b.max.y > lo[1] && overlapArea(foot, box) > 1e-3;
}

/** "12 brick and 3 log". */
function countsOf(laid: readonly Placed[], c: CopyContext): string {
  const by = new Map<string, number>();
  for (const p of laid) {
    const key = c.keyOf(p.piece.variant.uuid);
    by.set(key, (by.get(key) ?? 0) + 1);
  }
  return [...by].map(([key, n]) => `${String(n)} ${key}`).join(" and ");
}

/** Single pieces along a path, each about as thick as the body there, their middles on it; a kink is a corner of them. */
function singles(
  s: Swelling,
  curved: boolean,
  stretch: V3,
  pieces: readonly ArrangePiece[],
  c: CopyContext,
): Placed[] {
  const thick = (along: number): readonly [number, number] => {
    const { across, band } = sectionAt(s, stretch, along - READ / 2, along + READ / 2);
    return [across, band];
  };
  const corners = curved ? {} : { corners: [false, false] as const };
  const { pieces: laid } = chainAlong(s.line, pieces, { middle: true, thick, ...corners }, c.snaps);
  return laid.map((p) => ({ ...p, shell: { shell: `${c.seed}/line`, course: 0, kind: "course" as const } }));
}

/** A body at a place of its path, as a piece there is measured against it. */
interface Section {
  readonly at: V3;
  /** How level and how upright the path runs there. */
  readonly flat: number;
  readonly steep: number;
  /** How thick the body is over the ground across the path, and up; where it climbs, over the ground along it. */
  readonly across: number;
  readonly band: number;
}

function sectionAt(s: Swelling, stretch: V3, from: number, to: number): Section {
  const total = reached(s.line).ends.at(-1) as number;
  const [a, at, b] = placesAt(s.line, [Math.max(0, from), Math.max(0, Math.min(total, (from + to) / 2)), Math.min(total, to)]) as [V3, V3, V3]; // prettier-ignore
  const run = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const all = Math.hypot(run, b[1] - a[1]);
  const [flat, steep] = all > 0 ? [run / all, Math.abs(b[1] - a[1]) / all] : [1, 0];
  const [x, z] = run > 1e-6 ? [(b[0] - a[0]) / run, (b[2] - a[2]) / run] : [1, 0];
  const two = 2 * radiusAt(s, (from + to) / 2);
  // (a body that is one point is as thin as its thinner way)
  const over = (u: number, v: number): number =>
    two * (all > 0 ? 1 / Math.hypot(u / stretch[0], v / stretch[2]) : Math.min(stretch[0], stretch[2]));
  return { at, flat, steep, across: over(z, x), band: flat < 0.5 ? over(x, z) : two * stretch[1] };
}

/** How thick a line of a piece is up; where the line climbs, as much of its length counts (pieces cannot tilt). */
const bandOf = (m: Measured, { flat, steep }: Section): number => m.length * steep + m.height * flat;

/**
 * What a path is laid from, stretch by stretch, or a place where nothing of the list suits. Pieces fine enough to
 * follow the shape well, while that takes few or not much more than the biggest that suit: else a small piece listed
 * for a thin end would make all of it dearer.
 */
function laidFrom(s: Swelling, stretch: V3, listed: readonly Measured[], total: number): Run[] | Section {
  const fine = runsOf(s, stretch, listed, total, true);
  const big = runsOf(s, stretch, listed, total, false);
  if (!Array.isArray(fine) || !Array.isArray(big)) return fine;
  const same = fine.every(({ skin }, i) => skin === big[i]?.skin);
  const cost = (runs: readonly Run[]): number => fewestOf(s, stretch, runs);
  return same || cost(fine) <= Math.max(FEW, 2 * cost(big)) ? fine : big;
}

/** The fewest pieces the skins of a path can take. */
const fewestOf = (s: Swelling, stretch: V3, runs: readonly Run[]): number =>
  runs.reduce(
    (sum, r) => sum + (r.skin ? fewestIn(new BodyField(between(s, r.from, r.to), stretch), r.skin) : 0),
    0,
  );

/** What a path is laid from, of pieces that follow the shape well where some do (`fine`), or of the biggest that suit. */
function runsOf(
  s: Swelling,
  stretch: V3,
  listed: readonly Measured[],
  total: number,
  fine: boolean,
): Run[] | Section {
  const n = Math.max(1, Math.min(READS, Math.ceil(total / READ)));
  const runs: Run[] = [];
  for (let i = 0; i < n; i++) {
    const [from, to] = [(total * i) / n, (total * (i + 1)) / n];
    const here = sectionAt(s, stretch, from, to);
    const [thick, broad] = [Math.min(here.across, here.band), Math.max(here.across, here.band)];
    // how wide the body is over the ground, and how high (one that climbs: as high as it likes)
    const [wide, high] = here.flat < 0.5 ? [thick, Infinity] : [here.across, here.band];
    const sizes = listed.map((m) => [m.depth, bandOf(m, here)] as const);
    const suit = (t: number, size: number, loose: number): boolean =>
      t >= (THIN / loose) * size && t <= THICK * loose * size;
    const single = (loose: number): boolean =>
      sizes.some(([depth, band]) => suit(depth, here.across, loose) && suit(band, here.band, loose)) ||
      // (an end thinner than every piece: the piece shows no more than this round it)
      (broad <= THICK * thick &&
        sizes.every(([depth, band]) => Math.min(depth, band) >= THIN * thick) &&
        minOf(sizes.map(([depth, band]) => Math.max(depth, band))) <= thick + TIP);
    const suits = (longest: number, highest: number): Measured | undefined =>
      listed
        .filter((m) => m.length <= longest && m.depth <= (wide * 2) / 3 && m.height <= highest)
        .sort((x, y) => y.length * y.height - x.length * x.height)[0];
    // (a body thin one way over the ground is one row of pieces: they may be as long as it is broad)
    const slim = listed.find(
      (m) => m.depth >= THIN * wide && m.depth <= 1.1 * wide && m.length <= 0.8 * broad,
    );
    const skin = single(1)
      ? null
      : ((fine ? suits(0.65 * wide, 0.4 * high) : undefined) ??
        suits(0.8 * wide, 1.05 * high) ??
        slim ??
        (single(LOOSE) ? null : undefined));
    if (skin === undefined) return here;
    const last = runs.at(-1);
    if (last && last.skin === skin) runs[runs.length - 1] = { ...last, to };
    else runs.push({ from, to, skin });
  }
  // (a stretch too short to show, where the thickness wavers round a limit, goes with the one before)
  return runs.reduce<Run[]>((out, r) => {
    const last = out.at(-1);
    if (last && (r.to - r.from < 2 * READ || last.skin === r.skin))
      out[out.length - 1] = { ...last, to: r.to };
    else out.push(r);
    return out;
  }, []);
}

/**
 * The fewest pieces a skin can take, from a coarse look at the body: the faces round it by what one piece adds to them
 * beside and over the others, or its tops and bottoms likewise. (Its cuts and its open ends, which need none, are
 * counted with them; most skins take about twice as many.)
 */
function fewestIn(body: BodyField, m: Measured): number {
  const plan = body.plan(-Infinity, Infinity);
  if (plan === null) return 0;
  const q = Math.max(plan[2] - plan[0], plan[3] - plan[1]) / 40;
  const g = gridOver(plan, q, q);
  const rise = (body.top - body.bottom) / 24;
  let [sides, level] = [0, 0];
  const none = new Float32Array(g.nx * g.nz).fill(1);
  let below = none;
  for (let k = 0; k <= 24; k++) {
    const v = k < 24 ? body.slice(body.bottom + (k + 0.5) * rise, g, 0) : none;
    const inside = (c: number): boolean => (v[c] ?? 1) < 0;
    for (let c = 0; c < v.length; c++) {
      if (inside(c) !== (below[c] as number) < 0) level++;
      if (inside(c) !== inside(c + 1)) sides++;
      if (inside(c) !== inside(c + g.nx)) sides++;
    }
    below = v;
  }
  // (steps along the grid are at most root 2 longer than the outline they follow)
  const round = (sides * q * rise) / Math.SQRT2 / courseStep(m);
  return Math.ceil(Math.max(round, (level * q * q) / m.depth) / rowStep(m));
}
