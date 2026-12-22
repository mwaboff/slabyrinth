/**
 * The piece index of find_pieces (generator 8, contract `PieceIndex`): the user's catalog with what the facts pass
 * measured of each piece (scene3d geom/pieceShape.ts: drawn box, ends, slope, shape class, colour, front; kept by the
 * app in its data folder, and for the bundled palettes' pieces committed in palette/pieceShapes.ts) and the kit tables
 * (the kit a surface piece is in, the joints a piece closes). Pure: the caller reads the files and hands over only
 * readings taken on the collider the catalog gives; nothing here reads a cache or the install.
 *
 * search: every filter of FindPiecesInput, all of them together. shape and colour are the measured ones; glow and the
 * material colours (metal, wood, stone) are told by a piece's words, which a mesh cannot tell; size is the drawn box when
 * measured, else the collider, matched either way round (every piece turns a quarter); words and use go through the
 * synonym table (catalog/pieceWords.ts), use also through the measured shapes a word implies and the joints a piece
 * closes; a use that names a form in bulk (a closed skin, a ball 2 across, a thin line) ranks by what is measured
 * instead (catalog/pieceJobs.ts), and each hit's line then says what the piece is as that form; like is the same shape class, colour family and size within 40 %; theme is the pieces that theme's palettes
 * name. Hits are ranked, 12 a page. Zero hits say so, with the nearest pieces by the other filters (never an empty
 * answer that reads as a hit). With no filter at all the answer is the digest: what exists, by shape class, colour family
 * and kits by setting, under DIGEST_MAX_CHARS.
 *
 * Ids: each piece is shown by the shortest prefix of its uuid's hex digits, at least 8, that no other catalog piece
 * shares; snapshot takes such a prefix (or the whole id) and answers the piece's AssemblyPiece, or null when no piece or
 * more than one starts with it.
 */
import { jobOf, LEAST_FIT, type FormFacts, type Job } from "../catalog/pieceJobs";
import {
  PIECE_COLOUR_FAMILIES,
  PIECE_MATERIAL_WORDS,
  PIECE_WORD_GROUPS,
  pieceMaterialOf,
  pieceWordStem,
  pieceWordsFor,
  type PieceColourFamily,
  type PieceMaterialFamily,
  type PieceShapeClass,
  type PieceShapeWord,
} from "../catalog/pieceWords";
import type { CatalogAsset, Palette } from "../contracts/compiler";
import type { AssemblyPiece, PieceEnd } from "../contracts/plan";
import { MEASURED_KITS } from "../palette/kitJoints";
import { kitName } from "../palette/kits";
import { MEASURED_FRONT_SURE, measuredEntry, palettePieces, type MeasuredShape } from "../palette/measured";
import { MEASURED_SHAPES } from "../palette/pieceShapes";
import { GENERIC_THEME, themeChain } from "../palette/resolve";
import type { FindPiecesInput, PieceIndex } from "./toolContract";

type Side = "N" | "E" | "S" | "W";
const SIDES: readonly Side[] = ["N", "E", "S", "W"];
type Xyz = readonly [number, number, number];

/**
 * What the facts pass measured of one piece, in its collider's frame (x, z from the footprint centre, y above the
 * collider's bottom, tiles, turn 0). scene3d's PieceShape is one. `area` (its surface, square tiles) is in what the app
 * keeps and not in the committed table.
 */
export interface PieceFacts extends FormFacts {
  readonly slope?: number;
  readonly shape: PieceShapeClass;
  readonly colour?: { readonly family: PieceColourFamily; readonly value: "dark" | "mid" | "light" };
  readonly front?: { readonly side: Side; readonly confidence: number };
}

/** One family's kit tables as the kit pass measured them (scene3d's KitFactsEntry is one). */
export interface PieceKitTables {
  readonly kits: ReadonlyArray<{
    readonly height: number;
    readonly surfaces: Readonly<Record<string, readonly string[]>>;
    readonly joints: Readonly<Record<string, ReadonlyArray<{ readonly piece: string }>>>;
  }>;
}

export interface PieceIndexInput {
  /** The user's catalog. */
  readonly assets: readonly CatalogAsset[];
  /** Measured facts by asset id, each read on the collider the catalog gives (the caller checks the reading's key). */
  readonly facts?: Readonly<Record<string, PieceFacts>>;
  /** The kit tables by family (the catalog's kit folder). */
  readonly kits?: Readonly<Record<string, PieceKitTables>>;
  /** The palettes builds use, by theme (the `theme` filter). */
  readonly palettes?: Readonly<Record<string, Palette>>;
}

/** Hits per page. */
export const PIECE_PAGE = 12;
/** The digest's ceiling: 1,500 tokens at about 4 characters a token. */
export const DIGEST_MAX_CHARS = 6000;
/** The shortest id shown or taken (hex digits). */
export const PIECE_ID_MIN = 8;
/** `size.about` matches within this share of each side; `like` within LIKE_SIZE. */
export const ABOUT_SIZE = 0.3;
export const LIKE_SIZE = 0.4;
/** Below this a side is matched within an absolute margin instead (tiles): a share of almost nothing is nothing. */
const SIZE_FLOOR = 0.05;

/**
 * The uses a measured kit joint gives a piece (`use` words): a piece the kit table lists as closing a joint of that
 * shape is good for covering such a joint.
 */
const JOINT_USES: Readonly<Record<string, readonly string[]>> = {
  straight: ["course", "coping"],
  inner: ["corner"],
  outer: ["corner"],
  curve: ["curve"],
  end: ["cap", "end"],
};
const ANY_JOINT_USES: readonly string[] = ["joint", "cover", "seam"];

/** Words that say nothing about a piece. */
const STOP = new Set([
  "a",
  "an",
  "the",
  "of",
  "with",
  "and",
  "or",
  "on",
  "in",
  "for",
  "to",
  "that",
  "is",
  "it",
  "as",
]);

/** The words that make a piece one that gives or shows light (the synonym table's glow groups). */
const GLOW_WORDS: ReadonlySet<string> = new Set(
  PIECE_WORD_GROUPS.filter((g) => g.shapes.includes("glow")).flatMap((g) => g.words),
);

/** The words of a text, stemmed: camelCase split, letters only, two or more of them. */
function wordsOf(text: string): string[] {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 1)
    .map(pieceWordStem);
}

interface Entry {
  readonly asset: CatalogAsset;
  /** The uuid, lower case. */
  readonly id: string;
  /** Its 32 hex digits. */
  readonly hex: string;
  /** The shortest prefix of `hex` (≥ PIECE_ID_MIN) no other catalog piece shares. */
  short: string;
  readonly facts: PieceFacts | undefined;
  readonly kit: string | undefined;
  readonly name: ReadonlySet<string>;
  /** Its kit folder's and tags' words. */
  readonly other: ReadonlySet<string>;
  /** What the kit table says it is good for (JOINT_USES). */
  readonly uses: ReadonlySet<string>;
  readonly glow: boolean;
  readonly materials: ReadonlySet<PieceMaterialFamily>;
  /** Drawn size when measured, else the collider's: x, y, z tiles. */
  readonly size: Xyz;
}

interface Token {
  readonly forms: readonly string[];
  readonly shapes: readonly PieceShapeWord[];
}

type SizeFilter = NonNullable<FindPiecesInput["size"]>;

/** What a piece should be good for: its words, and the form they ask for, if they do (catalog/pieceJobs.ts). */
interface Use {
  readonly tokens: readonly Token[];
  readonly job: Job | null;
}

/** The filters of one search, as the index reads them. */
interface Filters {
  words?: readonly Token[];
  use?: Use;
  shape?: PieceShapeWord;
  size?: SizeFilter;
  kind?: "tile" | "prop";
  colour?: NonNullable<FindPiecesInput["colour"]>;
  /** null: an id that is no one piece (nothing is like it). */
  like?: Entry | null;
  theme?: ReadonlySet<string>;
}

type FilterName = keyof Filters;
/** Which filter is left out first when nothing matches them all: words miss most often, kind and size least. */
const DROP_ORDER: readonly FilterName[] = [
  "words",
  "use",
  "colour",
  "theme",
  "shape",
  "like",
  "size",
  "kind",
];
/** The order filters are named in. */
const NAME_ORDER: readonly FilterName[] = [
  "words",
  "shape",
  "size",
  "kind",
  "colour",
  "use",
  "like",
  "theme",
];

const SURE_FRONT = MEASURED_FRONT_SURE;

/** A committed palette reading (palette/pieceShapes.ts) as facts. */
function fromCommitted(m: MeasuredShape): PieceFacts {
  const v = m.visible;
  const [family, value] = (m.colour ?? "").split("/");
  const colour: PieceFacts["colour"] =
    (PIECE_COLOUR_FAMILIES as readonly string[]).includes(family ?? "") &&
    (value === "dark" || value === "mid" || value === "light")
      ? { family: family as PieceColourFamily, value }
      : undefined;
  const ends = Object.fromEntries(
    SIDES.map((s) => {
      const e = m.ends[s];
      return [s, { lo: e[0], hi: e[1], across: [e[2], e[3]] as const }];
    }),
  ) as PieceFacts["ends"];
  return {
    visible: { min: [v[0], v[1], v[2]], max: [v[3], v[4], v[5]] },
    ends,
    ...(m.slope !== undefined ? { slope: m.slope } : {}),
    shape: m.shape,
    ...(colour ? { colour } : {}),
    ...(m.front ? { front: { side: m.front[0], confidence: m.front[1] } } : {}),
  };
}

/** Each piece's kit (the kit its surface is in) and the joint shapes it closes, user tables first, then committed. */
function kitFacts(kits: PieceIndexInput["kits"]): {
  kitOf: Map<string, string>;
  joints: Map<string, Set<string>>;
} {
  const kitOf = new Map<string, string>();
  const joints = new Map<string, Set<string>>();
  const add = (
    name: string,
    surfaces: Readonly<Record<string, readonly string[]>>,
    fits: Readonly<Record<string, ReadonlyArray<{ readonly piece: string }>>>,
  ): void => {
    for (const ids of Object.values(surfaces))
      for (const id of ids) if (!kitOf.has(id.toLowerCase())) kitOf.set(id.toLowerCase(), name);
    for (const [shape, list] of Object.entries(fits))
      for (const f of list) {
        const id = f.piece.toLowerCase();
        const s = joints.get(id) ?? new Set<string>();
        s.add(shape);
        joints.set(id, s);
      }
  };
  for (const family of Object.keys(kits ?? {}).sort())
    for (const k of kits?.[family]?.kits ?? []) add(kitName(family, k.height), k.surfaces, k.joints);
  for (const name of Object.keys(MEASURED_KITS).sort()) {
    const k = MEASURED_KITS[name];
    if (k) add(name, k.surfaces, k.joints);
  }
  return { kitOf, joints };
}

function sizeOf(a: CatalogAsset, f: PieceFacts | undefined): Xyz {
  if (!f) return [a.size.x, a.size.y, a.size.z];
  return [
    f.visible.max[0] - f.visible.min[0],
    f.visible.max[1] - f.visible.min[1],
    f.visible.max[2] - f.visible.min[2],
  ];
}

/** The longest common prefix of two strings. */
function common(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/**
 * How far a size is from asked sides, as the largest share off on one side (0 = exact), the better way round; null when
 * a side is off by more than `share` (or below `min` / above `max`).
 */
function sizeMiss(size: Xyz, want: SizeFilter, share: number): number | null {
  let best: number | null = null;
  const turned: Xyz = [size[2], size[1], size[0]];
  for (const s of [size, turned]) {
    let miss = 0;
    let fits = true;
    for (let i = 0; i < 3 && fits; i++) {
      const v = s[i] ?? 0;
      const lo = want.min?.[i];
      const hi = want.max?.[i];
      if ((lo !== undefined && v < lo - 1e-9) || (hi !== undefined && v > hi + 1e-9)) fits = false;
      const a = want.about?.[i];
      if (a !== undefined) {
        const off = Math.abs(v - a);
        if (off > Math.max(share * a, SIZE_FLOOR) + 1e-9) fits = false;
        miss = Math.max(miss, off / Math.max(a, SIZE_FLOOR));
      }
    }
    if (fits && (best === null || miss < best)) best = miss;
  }
  return best;
}

const fmt = (v: number): string => String(Math.round(v * 100) / 100);
/** A count with thousands separated ("2,875"). */
const count = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
/** A share as a percentage ("60 %"). */
const pct = (share: number): string => `${String(Math.round(share * 100))} %`;

/** A catalog name as one field of a line. */
const clean = (name: string): string => {
  const t = name.replace(/[|\r\n\t]+/g, " ").trim();
  return t.length > 60 ? `${t.slice(0, 59)}…` : t;
};

function colourWords(e: Entry): string[] {
  const out: string[] = [];
  const c = e.facts?.colour;
  if (c)
    out.push(
      c.value === "mid" || c.family === "black" || c.family === "white" ? c.family : `${c.value} ${c.family}`,
    );
  for (const m of e.materials) out.push(m);
  return out;
}

/** The last field of a hit line: shape, colour, front side (what is not measured says so). */
function describe(e: Entry): string {
  const f = e.facts;
  const parts: string[] = [f ? f.shape : "not measured", ...(e.glow ? ["glow"] : []), ...colourWords(e)];
  if (f?.front) parts.push(f.front.confidence >= SURE_FRONT ? `front ${f.front.side}` : "front unsure");
  else if (f) parts.push("no front");
  return parts.join(", ");
}

/**
 * The lines of a search's hits; asked for a form, each that makes it ends with what the piece is as that form, as
 * measured (one offered as the nearest by the other filters may not make it, and then nothing is said).
 */
function hitLines(hits: readonly Entry[], asked: Filters): string[] {
  const job = asked.use?.job;
  return hits.map((e) => {
    const [x, y, z] = e.size;
    const made = job && e.facts ? job.fit(e.facts) : null;
    const as = made && made.fit >= LEAST_FIT ? ` | ${made.said}` : "";
    return `${e.short} | ${clean(e.asset.name)} | ${e.asset.kind} | ${fmt(x)} × ${fmt(y)} × ${fmt(z)} | ${describe(e)}${as}`;
  });
}

function tokens(text: string | undefined): Token[] {
  const seen = new Set<string>();
  const out: Token[] = [];
  for (const w of wordsOf(text ?? "")) {
    if (STOP.has(w) || seen.has(w)) continue;
    seen.add(w);
    const g = pieceWordsFor(w);
    out.push({ forms: [...new Set([w, ...g.words.map(pieceWordStem)])], shapes: g.shapes });
  }
  return out;
}

function hasShape(e: Entry, shape: PieceShapeWord): boolean {
  return shape === "glow" ? e.glow : e.facts?.shape === shape;
}

function hasColour(e: Entry, colour: NonNullable<Filters["colour"]>): boolean {
  if (colour === "metal" || colour === "wood" || colour === "stone") return e.materials.has(colour);
  const c = e.facts?.colour;
  if (!c) return false;
  return colour === "dark" || colour === "light" ? c.value === colour : c.family === colour;
}

/**
 * How well a piece's words answer the search words (0: none of them): in its name over its kit and tags, the word
 * itself over a synonym, whole words over the start of one.
 */
function wordScore(e: Entry, ts: readonly Token[], loose: boolean): number {
  let score = 0;
  for (const t of ts) {
    let best = 0;
    for (const f of t.forms) {
      const own = f === t.forms[0] ? 0.5 : 0;
      if (e.name.has(f)) best = Math.max(best, 2.5 + own);
      else if (e.other.has(f)) best = Math.max(best, 0.8 + own / 2);
      else if (f.length >= 4 && [...e.name].some((w) => w.startsWith(f))) best = Math.max(best, 1.5);
      else if (
        loose &&
        f.length >= 3 &&
        // a piece word inside a search word counts only from three letters ("on" is inside too many words)
        [...e.name, ...e.other].some((w) => w.includes(f) || (w.length >= 3 && f.includes(w)))
      )
        best = Math.max(best, 0.5);
    }
    if (best > 0 && t.shapes.some((s) => hasShape(e, s))) best += 0.5;
    score += best;
  }
  return score;
}

/** How well a piece answers what it should be good for: its words, the joints it closes, the shapes the words imply. */
function useScore(e: Entry, ts: readonly Token[]): number {
  let score = 0;
  for (const t of ts) {
    let best = 0;
    for (const f of t.forms) {
      if (e.uses.has(f)) best = Math.max(best, 2.5);
      else if (e.name.has(f)) best = Math.max(best, 2);
      else if (e.other.has(f)) best = Math.max(best, 1);
    }
    if (t.shapes.some((s) => hasShape(e, s))) best = Math.max(best, 1);
    score += best;
  }
  return score;
}

const COLOUR_WORDS: ReadonlySet<string> = new Set(["light", "dark", ...PIECE_COLOUR_FAMILIES]);

/**
 * How far a piece is of the stuff a word asks for: 1 its words say that word ("brick"), less when they only say its
 * family (another stone), far less when they say nothing of what it is made of, least when they say something else. (A
 * piece half as plain of the right stuff still comes before a plain one nobody says is.)
 */
function madeOf(e: Entry, word: string, family: PieceMaterialFamily): number {
  // ("wooden", "metallic": the family itself)
  if (e.materials.has(family))
    return word.startsWith(family) || e.name.has(word) || e.other.has(word) ? 1 : 0.7;
  return e.materials.size === 0 ? 0.3 : 0.2;
}

/**
 * How well a piece does a job: how well it makes the form, less where it is not the size, colour or stuff asked for or
 * gives light unasked, a little more where its name says a word of it. A piece not measured yet comes after those, when
 * its name says the form (on a new install that is all there is). Null: it does not make the form, or nothing says so.
 */
function jobScore(e: Entry, job: Job): number | null {
  const named = job.rest.filter((w) => !COLOUR_WORDS.has(w));
  const byName = Math.min(0.6, wordScore(e, tokens(named.join(" ")), false) / 5);
  const lamp = e.glow && !named.some((w) => GLOW_WORDS.has(w));
  if (!e.facts)
    return !lamp && job.words.some((w) => e.name.has(w)) ? ((1 + byName) / 100) * job.near(e.size) : null;
  const { fit } = job.fit(e.facts);
  if (fit < LEAST_FIT) return null;
  let s = 4 * fit * job.near(e.size);
  for (const w of job.rest) {
    const family = pieceMaterialOf(w);
    if (family) s *= madeOf(e, w, family);
    else if (COLOUR_WORDS.has(w) && !hasColour(e, w as NonNullable<Filters["colour"]>))
      s *= (w === "light" || w === "dark") && e.facts.colour?.value === "mid" ? 0.75 : 0.5;
  }
  if (lamp) s *= 0.6;
  return s + byName;
}

/** How unlike a piece is to `like` (0: the same size), or null when it is not alike (shape, colour, size). */
function likeMiss(target: Entry, e: Entry, share: number, colour: boolean): number | null {
  if (e.id === target.id) return null;
  const t = target.facts;
  if (t) {
    if (!e.facts || e.facts.shape !== t.shape) return null;
    if (colour && t.colour && e.facts.colour?.family !== t.colour.family) return null;
  }
  return sizeMiss(e.size, { about: target.size }, share);
}

export function createPieceIndex(input: PieceIndexInput): PieceIndex {
  const { kitOf, joints } = kitFacts(input.kits);
  const byId = new Map<string, Entry>();
  for (const a of input.assets) {
    const id = a.uuid.toLowerCase();
    const hex = id.replace(/-/g, "");
    if (byId.has(id) || !/^[0-9a-f]{32}$/.test(hex)) continue;
    const committed = measuredEntry(MEASURED_SHAPES, id, a);
    const facts = input.facts?.[id] ?? (committed ? fromCommitted(committed) : undefined);
    const name = new Set(wordsOf(a.name));
    const other = new Set([...wordsOf(a.folder), ...a.tags.flatMap(wordsOf)]);
    const all = [...name, ...other];
    const shapes = joints.get(id);
    const uses = new Set<string>(
      shapes ? [...ANY_JOINT_USES, ...[...shapes].flatMap((s) => JOINT_USES[s] ?? [])] : [],
    );
    const kit = kitOf.get(id);
    byId.set(id, {
      asset: a,
      id,
      hex,
      short: hex.slice(0, PIECE_ID_MIN),
      facts,
      kit,
      name,
      other,
      uses,
      glow: all.some((w) => GLOW_WORDS.has(w)),
      materials: new Set(all.flatMap((w) => pieceMaterialOf(w) ?? [])),
      size: sizeOf(a, facts),
    });
  }
  // the shortest unique prefix of each id, among every catalog piece (deprecated ones too: an id must stay one piece)
  const sorted = [...byId.values()].sort((p, q) => (p.hex < q.hex ? -1 : p.hex > q.hex ? 1 : 0));
  sorted.forEach((e, i) => {
    const prev = sorted[i - 1];
    const next = sorted[i + 1];
    const shared = Math.max(prev ? common(prev.hex, e.hex) : 0, next ? common(next.hex, e.hex) : 0);
    e.short = e.hex.slice(0, Math.max(PIECE_ID_MIN, shared + 1));
  });
  const searchable = sorted
    .filter((e) => !e.asset.deprecated)
    .sort((p, q) =>
      p.asset.name < q.asset.name ? -1 : p.asset.name > q.asset.name ? 1 : p.hex < q.hex ? -1 : 1,
    );

  const find = (idOrPrefix: string): Entry | null => {
    const p = idOrPrefix.trim().toLowerCase().replace(/-/g, "");
    if (!/^[0-9a-f]+$/.test(p) || p.length < PIECE_ID_MIN || p.length > 32) return null;
    const found = sorted.filter((e) => e.hex.startsWith(p));
    return found.length === 1 ? (found[0] ?? null) : null;
  };

  const themePieces = (theme: string): Set<string> => {
    const palettes = input.palettes ?? {};
    const chain = themeChain(palettes, theme).filter((t) => t !== GENERIC_THEME || theme === GENERIC_THEME);
    const own = Object.fromEntries(chain.flatMap((t) => (palettes[t] ? [[t, palettes[t]] as const] : [])));
    return new Set(palettePieces(own).map((p) => p.asset));
  };

  /** The pieces that pass every filter, best first; `loose` widens words and size for a nearest answer. */
  const run = (f: Filters, loose = false): Entry[] => {
    if (f.like === null || f.words?.length === 0 || f.use?.tokens.length === 0) return [];
    if (f.size && f.size.about === undefined && f.size.min === undefined && f.size.max === undefined)
      return [];
    const scored: Array<{ e: Entry; s: number }> = [];
    for (const e of searchable) {
      if (f.kind && e.asset.kind !== f.kind) continue;
      if (f.shape && !hasShape(e, f.shape)) continue;
      if (f.colour && !hasColour(e, f.colour)) continue;
      if (f.theme && !f.theme.has(e.id)) continue;
      let s = 0;
      if (f.size) {
        const miss = sizeMiss(e.size, f.size, loose ? 2 * ABOUT_SIZE : ABOUT_SIZE);
        if (miss === null) continue;
        s += 1 - miss;
      }
      if (f.like) {
        const miss = likeMiss(f.like, e, loose ? 2 * LIKE_SIZE : LIKE_SIZE, !loose);
        if (miss === null) continue;
        s += 2 - miss;
      }
      if (f.words && f.words.length > 0) {
        const w = wordScore(e, f.words, loose);
        if (w <= 0) continue;
        s += w;
      }
      if (f.use) {
        const u = f.use.job ? jobScore(e, f.use.job) : useScore(e, f.use.tokens);
        if (u === null || u <= 0) continue;
        s += u;
      }
      scored.push({ e, s: s + (e.facts ? 0.01 : 0) });
    }
    // searchable is in name order, and the sort is stable: equal scores stay by name
    return scored.sort((a, b) => b.s - a.s).map((x) => x.e);
  };

  const given = (f: Filters): FilterName[] => NAME_ORDER.filter((k) => f[k] !== undefined);
  const named = (ks: readonly FilterName[]): string =>
    ks.length <= 1 ? (ks[0] ?? "") : `${ks.slice(0, -1).join(", ")} and ${ks[ks.length - 1] ?? ""}`;

  const measuredCount = searchable.filter((e) => e.facts).length;
  /**
   * No hidden misses: a filter on what is measured (a shape class other than glow, a measured colour, or `like` of a
   * measured piece) passes over every piece not measured yet, so the answer says how many are; "" when all are, or no
   * such filter was used.
   */
  const coverage = (f: Filters): string => {
    const measuredColour = f.colour !== undefined && !(f.colour in PIECE_MATERIAL_WORDS);
    const uses =
      (f.shape !== undefined && f.shape !== "glow") ||
      measuredColour ||
      f.like?.facts !== undefined ||
      (f.use !== undefined && f.use.job !== null);
    if (!uses || measuredCount >= searchable.length) return "";
    return ` (shape and colour known for ${count(measuredCount)} of ${count(searchable.length)} pieces so far)`;
  };
  /** `like` of a piece not measured yet: compared by size only, and the answer says so. */
  const likeNote = (f: Filters): string =>
    f.like && !f.like.facts ? ` (${f.like.short} is not measured yet, so it is compared by size only)` : "";

  /** For one filter taken loosely: what was loosened, in the code's own numbers. */
  const loosened = (only: FilterName, f: Filters): string | null => {
    if (only === "words") return "Nearest by parts of your words:";
    if (only === "size") return `Nearest within ${pct(2 * ABOUT_SIZE)} of your size:`;
    if (only === "like")
      return f.like?.facts
        ? `Nearest of the same shape, any colour, size within ${pct(2 * LIKE_SIZE)}:`
        : `Nearest within ${pct(2 * LIKE_SIZE)} of its size:`;
    return null;
  };

  /** Zero hits: say so, and the nearest by the other filters (or, for one filter, by it taken loosely). */
  const nearest = (f: Filters): string[] => {
    const none = `No piece matches all of that.${coverage(f)}${likeNote(f)}`;
    const ks = given(f);
    if (ks.length > 1) {
      for (const drop of DROP_ORDER) {
        if (!ks.includes(drop)) continue;
        const rest = Object.fromEntries(Object.entries(f).filter(([k]) => k !== drop)) as Filters;
        const hits = run(rest).slice(0, 3);
        if (hits.length > 0)
          return [`${none} Nearest by ${named(ks.filter((k) => k !== drop))}:`, ...hitLines(hits, f)];
      }
      return [none];
    }
    const only = ks[0];
    const header = only === undefined ? null : loosened(only, f);
    if (header !== null) {
      const hits = run(f, true).slice(0, 3);
      if (hits.length > 0) return [`${none} ${header}`, ...hitLines(hits, f)];
    }
    return [none];
  };

  const filtersOf = (q: FindPiecesInput): Filters => {
    // words or a use with no word in them, and a size with no side, are filters still: they match nothing
    const f: Filters = {};
    if (q.words !== undefined) f.words = tokens(q.words);
    if (q.use !== undefined) f.use = { tokens: tokens(q.use), job: jobOf(q.use) };
    if (q.shape !== undefined) f.shape = q.shape;
    if (q.size !== undefined) f.size = q.size;
    if (q.kind !== undefined) f.kind = q.kind;
    if (q.colour !== undefined) f.colour = q.colour;
    // an unknown or ambiguous id is like nothing (the tool refuses it before asking)
    if (q.like !== undefined) f.like = find(q.like);
    if (q.theme !== undefined) f.theme = themePieces(q.theme);
    return f;
  };

  let digestText: string | null = null;

  return {
    search(q) {
      const f = filtersOf(q);
      if (given(f).length === 0) {
        digestText ??= digest(searchable);
        return { lines: [], total: searchable.length, digest: digestText };
      }
      const hits = run(f);
      if (hits.length === 0) return { lines: nearest(f), total: 0 };
      const page = Math.max(1, Math.floor(q.page ?? 1));
      const pages = Math.ceil(hits.length / PIECE_PAGE);
      const shown = hits.slice((page - 1) * PIECE_PAGE, page * PIECE_PAGE);
      // a page past the last has no lines (the tool says so); any other starts with its header
      if (shown.length === 0) return { lines: [], total: hits.length };
      const where =
        pages > 1 ? `; page ${String(page)} of ${String(pages)}, ${String(PIECE_PAGE)} a page` : "";
      const header = `${count(hits.length)} ${hits.length === 1 ? "piece matches" : "pieces match"}${coverage(f)}${likeNote(f)}${where}:`;
      return { lines: [header, ...hitLines(shown, f)], total: hits.length };
    },
    snapshot(idOrPrefix) {
      const e = find(idOrPrefix);
      return e ? snapshotOf(e) : null;
    },
  };
}

function snapshotOf(e: Entry): AssemblyPiece {
  const a = e.asset;
  const f = e.facts;
  const xyz = (v: Xyz) => ({ x: v[0], y: v[1], z: v[2] });
  const ends = f
    ? {
        ...Object.fromEntries(
          SIDES.map((s): [Side, PieceEnd] => [
            s,
            { lo: f.ends[s].lo, hi: f.ends[s].hi, across: [f.ends[s].across[0], f.ends[s].across[1]] },
          ]),
        ),
        ...(f.slope !== undefined ? { slope: f.slope } : {}),
      }
    : undefined;
  const like = [
    ...(f ? [f.shape] : []),
    ...(f?.colour ? [f.colour.family] : []),
    ...[...e.materials],
    ...[...e.name].filter((w) => !STOP.has(w)).slice(0, 3),
  ];
  return {
    id: e.id,
    name: a.name,
    kind: a.kind,
    size: { x: a.size.x, y: a.size.y, z: a.size.z },
    originAt: a.originAt,
    boundsCenter: { x: a.boundsCenter.x, y: a.boundsCenter.y, z: a.boundsCenter.z },
    ...(f ? { visible: { min: xyz(f.visible.min), max: xyz(f.visible.max) } } : {}),
    ...(ends ? { ends } : {}),
    ...(e.kit !== undefined ? { kit: e.kit } : {}),
    ...(like.length > 0 ? { like } : {}),
  };
}

// ───────────────────────────── the digest ─────────────────────────────

const SHAPE_LIST: readonly PieceShapeWord[] = [
  "round",
  "curved",
  "flat",
  "panel",
  "post",
  "long",
  "block",
  "slope",
  "upright_round",
  "hollow",
  "organic",
  "pile",
  "glow",
];
const COLOUR_LIST: ReadonlyArray<NonNullable<Filters["colour"]>> = [
  "dark",
  "light",
  ...PIECE_COLOUR_FAMILIES,
  "metal",
  "wood",
  "stone",
];

/** `k` example names spread over a name-ordered list (distinct names). */
function examples(list: readonly Entry[], k: number): string[] {
  const names: string[] = [];
  for (const e of list) {
    const c = clean(e.asset.name);
    const n = c.length > 32 ? `${c.slice(0, 31)}…` : c;
    if (names.at(-1) !== n) names.push(n);
  }
  if (k <= 0 || names.length === 0) return [];
  const out: string[] = [];
  for (let i = 0; i < k && i < names.length; i++) {
    const n = names[Math.floor((i * names.length) / Math.min(k, names.length))];
    if (n !== undefined && !out.includes(n)) out.push(n);
  }
  return out;
}

function digestLines(pieces: readonly Entry[], k: number, kitsShown: number): string[] {
  const measured = pieces.filter((e) => e.facts).length;
  const props = pieces.filter((e) => e.asset.kind === "prop").length;
  const row = (label: string, list: readonly Entry[], note: string): string => {
    const ex = examples(list, k);
    return `- ${label} ${String(list.length)}${note}${ex.length > 0 ? `: ${ex.join("; ")}` : ""}`;
  };
  const lines = [
    `PIECE DIGEST: ${String(pieces.length)} pieces in your catalog (${String(props)} props, ${String(pieces.length - props)} tiles); shape and colour measured on ${String(measured)}${measured < pieces.length ? `, the other ${String(pieces.length - measured)} found by words, size and kind only` : ""}.`,
    // (02-contract-text §3.2, amendment 05)
    `Tiles (grid, quarter turns): ${String(pieces.length - props)}. Props (anywhere, 15° turns): ${String(props)}.`,
    "Shape classes (pieces: examples):",
    ...SHAPE_LIST.map((s) =>
      row(
        s,
        pieces.filter((e) => hasShape(e, s)),
        s === "glow" ? " (by name)" : "",
      ),
    ),
    "Colour families (pieces: examples):",
    ...COLOUR_LIST.map((c) =>
      row(
        c,
        pieces.filter((e) => hasColour(e, c)),
        c === "metal" || c === "wood" || c === "stone" ? " (by name)" : "",
      ),
    ),
    "Kits by setting (kit pieces):",
  ];
  const settings = new Map<string, Map<string, number>>();
  for (const e of pieces) {
    const pack = e.asset.pack.trim() || "Other";
    const kits = settings.get(pack) ?? new Map<string, number>();
    const kit = clean(e.asset.folder) || "(no kit)";
    kits.set(kit, (kits.get(kit) ?? 0) + 1);
    settings.set(pack, kits);
  }
  for (const pack of [...settings.keys()].sort()) {
    const kits = [...(settings.get(pack) ?? new Map<string, number>()).entries()].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
    );
    const shown = kits.slice(0, kitsShown).map(([n, c]) => `${n} ${String(c)}`);
    const more = kits.length - shown.length;
    lines.push(
      `- ${clean(pack)} (${String(kits.length)} ${kits.length === 1 ? "kit" : "kits"}): ${shown.join(", ")}${more > 0 ? `, and ${String(more)} more` : ""}`,
    );
  }
  lines.push(
    "Search next by shape, colour, size, use, words, like <id> or theme <id>; 12 hits a page, ids are the first column.",
  );
  return lines;
}

/** The digest: as much as fits DIGEST_MAX_CHARS (fewer examples, then fewer kits), never more. */
function digest(pieces: readonly Entry[]): string {
  for (const [k, kits] of [
    [3, 200],
    [2, 200],
    [2, 40],
    [1, 25],
    [1, 12],
    [0, 8],
    [0, 3],
  ] as const) {
    const text = digestLines(pieces, k, kits).join("\n");
    if (text.length <= DIGEST_MAX_CHARS) return text;
  }
  const text = digestLines(pieces, 0, 0).join("\n");
  return text.length <= DIGEST_MAX_CHARS ? text : `${text.slice(0, DIGEST_MAX_CHARS - 1)}…`;
}
