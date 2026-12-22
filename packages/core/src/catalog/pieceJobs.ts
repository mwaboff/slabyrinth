/**
 * What pieces make in bulk, for find_pieces `use`: "a closed skin, smooth, light", "a plain ball about 2 across", "a thin
 * line". A piece's name says what it was drawn as, not what twenty of it side by side look like; that is measured here,
 * from the facts pass alone (the drawn box, where each side ends, the surface's area). No piece, no kit, no kind of
 * thing a piece may belong to is named: a form is a shape, and any catalog is read alike.
 *
 * How plain a piece is: its surface against that of the plain form in the same box. A box has all of its box's surface,
 * a cylinder pi/4 of it, a ball pi/6. More is trim, planks, leaves or a filled inside; less is gaps or slopes. How well
 * copies close: how much of its side faces the drawn shape reaches (its ends, against the full height and depth), and
 * how much of the face between them is open (a railing has full ends too). What is painted on it is not measured, and
 * no line here claims it; what was not measured of a piece is said.
 */
import { maxOf, minOf } from "../util/lists";
import { PIECE_COLOUR_FAMILIES, pieceMaterialOf, pieceWordStem } from "./pieceWords";

type Xyz = readonly [number, number, number];
type Side = "N" | "E" | "S" | "W";

/**
 * A face of a piece, seen along an axis: the share of its box that shows nothing, how far it is from level (tiles), and
 * the share of its box's four corners that is filled (none of a circle's is).
 */
export interface PieceFace {
  readonly open: number;
  readonly uneven: number;
  readonly corners: number;
}

/** What is read of a piece (agent/pieceIndex.ts PieceFacts is one). */
export interface FormFacts {
  readonly visible: { readonly min: Xyz; readonly max: Xyz };
  readonly ends: Readonly<
    Record<Side, { readonly lo: number; readonly hi: number; readonly across: readonly [number, number] }>
  >;
  /** Its surface (square tiles); absent: how plain it is is not known. */
  readonly area?: number;
  /** Its faces seen along x, along z (the better of the two sides) and from above; absent: openings are not known. */
  readonly faces?: Readonly<Record<"x" | "y" | "z", PieceFace>>;
}

/** How well a piece makes a form (0 not at all, 1 as well as any), and what it is as that form, in words. */
export interface Fit {
  readonly fit: number;
  readonly said: string;
}

/** A piece's measures, as the forms read them. */
interface Shape {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Its surface as a share of its box's; undefined when it was not measured. */
  readonly surface: number | undefined;
  /** For each side, the share of the piece's height and of its width there that the drawn end reaches. */
  readonly up: Readonly<Record<Side, number>>;
  readonly across: Readonly<Record<Side, number>>;
  /** The mean height of its four ends' middles, as a share of its height. */
  readonly middle: number;
  readonly faces: FormFacts["faces"];
}

const CYLINDER = Math.PI / 4;
const BALL = Math.PI / 6;
/** How near a side's extreme the facts pass counts a point as that end (tiles; scene3d geom/pieceShape.ts END_BAND). */
const END = 0.05;
/** What a piece whose surface was not measured is taken for: neither plain nor fussy. */
const UNKNOWN = 0.7;
/** Below this a piece does not make the form. */
export const LEAST_FIT = 0.35;

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
/** 1 at `ideal`, 0 at `slack` from it and beyond. */
const near = (v: number, ideal: number, slack: number): number => clamp(1 - Math.abs(v - ideal) / slack);
const fmt = (v: number): string => String(Math.round(v * 100) / 100);

function shapeOf(f: FormFacts): Shape {
  const [x, y, z] = [0, 1, 2].map((i) =>
    Math.max(1e-3, (f.visible.max[i] ?? 0) - (f.visible.min[i] ?? 0)),
  ) as [number, number, number];
  const each = (of: (s: Side) => number): Record<Side, number> => ({
    N: of("N"),
    E: of("E"),
    S: of("S"),
    W: of("W"),
  });
  const sides = Object.values(f.ends);
  return {
    x,
    y,
    z,
    surface: f.area === undefined ? undefined : f.area / (2 * (x * y + y * z + x * z)),
    up: each((s) => clamp((f.ends[s].hi - f.ends[s].lo) / y)),
    across: each((s) =>
      clamp((f.ends[s].across[1] - f.ends[s].across[0]) / (s === "N" || s === "S" ? x : z)),
    ),
    middle: sides.reduce((t, e) => t + (e.lo + e.hi) / 2 - f.visible.min[1], 0) / sides.length / y,
    faces: f.faces,
  };
}

/** How near a piece's surface is to that of the plain form (`ideal` of its box's). */
const plain = (s: Shape, ideal: number): number =>
  s.surface === undefined ? UNKNOWN : near(s.surface / ideal, 1, s.surface > ideal ? 0.6 : 0.4);

/** How much of the two faces across an axis the piece reaches: 1 closes against its own copy along that axis. */
const closes = (s: Shape, axis: "x" | "z"): number => {
  const [a, b]: [Side, Side] = axis === "x" ? ["E", "W"] : ["N", "S"];
  return Math.min(s.up[a] * s.across[a], s.up[b] * s.across[b]);
};

/** The share of the form's own outline that is open, seen along an axis (a circle leaves 1 - pi/4 of its box). */
const opening = (s: Shape, axis: "x" | "y" | "z", ideal: number): number =>
  Math.max(0, (s.faces?.[axis].open ?? 0) - (1 - ideal));

/** How whole and level the face seen along an axis is. */
const level = (s: Shape, axis: "x" | "y" | "z", ideal = 1): number =>
  s.faces === undefined
    ? UNKNOWN
    : clamp(1 - 2.5 * opening(s, axis, ideal)) * near(s.faces[axis].uneven, 0, 0.3);

/**
 * What else the piece is than the plain form, by its measures: openings, an uneven face, trim or parts, gaps where
 * copies meet; and what was not measured. "" when there is nothing to say.
 */
function besides(s: Shape, axis: "x" | "y" | "z", ideal: number, closed = 1): string {
  const out: string[] = [];
  const face = axis === "y" ? "its top" : "its face";
  const open = opening(s, axis, ideal);
  if (open > 0.04) out.push(`${String(Math.round(open * 100))} % of ${face} is open`);
  if (s.faces && s.faces[axis].uneven > 0.03) out.push(`${face} is uneven by ${fmt(s.faces[axis].uneven)}`);
  const more = s.surface === undefined ? 0 : s.surface / ideal;
  if (more > 1.2) out.push(`${fmt(more)} times a plain one's surface: trim, parts or an inside`);
  if (closed < 0.8) out.push("its sides are not full: gaps where copies meet");
  if (s.faces === undefined) out.push("openings not measured");
  return out.map((o) => `; ${o}`).join("");
}

const skin = (s: Shape): Fit => {
  const along = closes(s, "x") * s.x >= closes(s, "z") * s.z ? "x" : "z";
  const [wide, thick, seen] = along === "x" ? ([s.x, s.z, "z"] as const) : ([s.z, s.x, "x"] as const);
  const closed = closes(s, along);
  // (a face as small as a hand takes hundreds of copies; one as thick as it is wide or high is more a block than a skin)
  const face = Math.min(1, Math.sqrt((wide * s.y) / 0.5));
  const thin = clamp(1.25 - (0.5 * thick) / Math.min(wide, s.y));
  return {
    fit: closed * plain(s, 1) * level(s, seen) * face * thin,
    said: `side by side along ${along}: ${fmt(wide)} wide, ${fmt(s.y)} high, ${fmt(thick)} thick${besides(s, seen, 1, closed)}`,
  };
};

const floor = (s: Shape): Fit => {
  const closed = Math.min(closes(s, "x"), closes(s, "z"));
  const flat = near(s.y / Math.min(s.x, s.z), 0, 1) * Math.min(1, Math.min(s.x, s.z) / 0.7);
  return {
    fit: closed * plain(s, 1) * level(s, "y") * flat,
    said: `side by side both ways: ${fmt(s.x)} × ${fmt(s.z)}, ${fmt(s.y)} thick${besides(s, "y", 1, closed)}`,
  };
};

const block = (s: Shape): Fit => {
  const closed = Math.min(closes(s, "x"), closes(s, "z"));
  const even = Math.min(s.x, s.y, s.z) / Math.max(s.x, s.y, s.z);
  // (its worst face)
  const [worst] = (["x", "y", "z"] as const).toSorted((a, b) => level(s, a) - level(s, b));
  return {
    fit: closed * plain(s, 1) * level(s, worst ?? "y") * clamp(0.4 + even),
    said: `a box, side by side both ways${besides(s, worst ?? "y", 1, closed)}`,
  };
};

/**
 * How round a section `across` wide is, from what its sides reach: near each side's extreme a circle has a short arc, a
 * square its whole width. The worst side counts: a quarter round has two whole ones.
 */
function round(across: number, reached: readonly number[]): number {
  const arc = (2 * Math.sqrt(Math.max(0, across * END - END * END))) / across;
  return minOf(reached.map((r) => near(r, Math.min(1, arc), 0.4)));
}

/** Round seen along an axis, with two sides as wide as each other and no corner filled (an L and a square have some). */
function roundAbout(s: Shape, axis: "x" | "y" | "z"): number {
  const [a, b] = axis === "y" ? [s.x, s.z] : axis === "x" ? [s.z, s.y] : [s.x, s.y];
  const reached = axis === "y" ? Object.values(s.across) : axis === "x" ? [s.up.N, s.up.S] : [s.up.E, s.up.W];
  const clear = clamp(1 - 3 * (s.faces?.[axis].corners ?? 0));
  return near(Math.min(a, b) / Math.max(a, b), 1, 0.2) * round((a + b) / 2, reached) * clear;
}

const ball = (s: Shape): Fit => {
  const across = (s.x + s.z) / 2;
  const even = roundAbout(s, "y");
  // a ball's sides end at its middle; higher in the piece, with height to spare, is a ball on something
  const under = s.y - across;
  if (under > 0.08 * s.y && Math.abs(s.y * (1 - s.middle) - across / 2) < 0.12 * across)
    return {
      fit: 0.5 * even * plain(s, BALL),
      said: `a ball ${fmt(across)} across on something ${fmt(under)} high`,
    };
  const whole = near(s.y / across, 1, 0.25) * near(s.middle, 0.5, 0.2) * round(s.y, Object.values(s.up));
  const more =
    s.surface !== undefined && s.surface / BALL > 1.2 ? "; more than a plain ball: trim or parts" : "";
  return { fit: even * whole * plain(s, BALL), said: `a ball ${fmt(across)} across${more}` };
};

const disc = (s: Shape): Fit => {
  const axes = [
    { axis: "y", thick: s.y, across: Math.max(s.x, s.z), lies: "lies flat" },
    { axis: "x", thick: s.x, across: Math.max(s.y, s.z), lies: "stands on edge" },
    { axis: "z", thick: s.z, across: Math.max(s.x, s.y), lies: "stands on edge" },
  ] as const;
  const { axis, thick, across, lies } = axes.reduce((p, q) => (q.thick < p.thick ? q : p));
  // (between two alike the wider: a small one is as often food or a coin)
  const flat = clamp(1.6 - (2 * thick) / across) * Math.min(1, 0.7 + 0.3 * across);
  return {
    fit: roundAbout(s, axis) * plain(s, CYLINDER) * level(s, axis, CYLINDER) * flat,
    said: `a disc ${fmt(across)} across, ${fmt(thick)} thick, ${lies}${besides(s, axis, CYLINDER)}`,
  };
};

const column = (s: Shape): Fit => {
  const across = Math.max(s.x, s.z);
  // (upright all the way: seen from a side it fills its box, a figure or a stool does not)
  const upright = s.faces === undefined ? UNKNOWN : clamp(1 - 2.5 * opening(s, "x", 1));
  return {
    fit: roundAbout(s, "y") * plain(s, CYLINDER) * upright * clamp(s.y / across / 2),
    said: `a round column ${fmt(across)} across, ${fmt(s.y)} high${besides(s, "y", CYLINDER)}`,
  };
};

const line = (s: Shape): Fit => {
  const axis = s.y >= Math.max(s.x, s.z) ? "y" : s.x >= s.z ? "x" : "z";
  const long = s[axis];
  const thick = maxOf((["x", "y", "z"] as const).filter((a) => a !== axis).map((a) => s[a]));
  // straight: its sides are reached along its whole length (a slanting one touches each side at one end only)
  const straight =
    axis === "y"
      ? (s.up.N + s.up.E + s.up.S + s.up.W) / 4
      : axis === "x"
        ? (s.across.N + s.across.S) / 2
        : (s.across.E + s.across.W) / 2;
  // (less surface than its box is a round line, or one thinner than a fitting at its end: as good a line)
  const bare = s.surface !== undefined && s.surface <= 1 ? 1 : plain(s, 1);
  return {
    fit: straight * bare * clamp((long / thick - 1.5) / 4),
    said: `a line ${fmt(long)} long, ${fmt(thick)} thick, ${axis === "y" ? "upright" : "level"}${s.surface !== undefined && s.surface > 1.2 ? "; with trim or parts" : ""}`,
  };
};

const list = (words: string): readonly string[] => words.split(" ");

/** The forms, and the words (singular) that ask for one. */
const FORMS: ReadonlyArray<readonly [words: readonly string[], read: (s: Shape) => Fit]> = [
  [list("skin shell hull casing cladding surface membrane wall panel plate sheet"), skin],
  [list("floor deck paving plate sheet"), floor],
  [list("ball sphere orb globe bead"), ball],
  [list("disc disk coin"), disc],
  [list("column pillar cylinder drum"), column],
  [list("line wire cable cord rod pole bar beam spar strut rail mast stick pipe tube"), line],
  [list("block box cube brick filler"), block],
];
const isForm = (w: string): boolean => FORMS.some(([ws]) => ws.includes(w));

/** What every form is measured for anyway, or read as a size (`wanted`): no part of a piece's name. */
const MEASURED = new Set(
  list(
    "plain smooth clean even simple closed bare flat round straight thin thick small tiny big large long tall short wide narrow about",
  ),
);
/** Words that say how a thing is and never which, beside what is measured and what it is made of. */
const DESCRIBES: ReadonlySet<string> = new Set([
  ...MEASURED,
  ...PIECE_COLOUR_FAMILIES,
  ...list("light dark an the and or very"),
]);
/** Words any piece may be called by: "a floor tile" asks for a floor, "a door panel" for a door. */
const ANY_PIECE: ReadonlySet<string> = new Set(
  list("piece tile section segment part element surface panel plate sheet"),
);
/** What follows the thing asked for: "a cap for a column" asks for a cap. */
const LINK =
  /\b(?:of|for|to|on|over|around|under|in|into|with|that|which|between|from|against|round (?:an?|the))\b/;

/**
 * The thing a phrase asks for: its last word that names one, so "a wall lamp" asks for a lamp and "a brick skin" for a
 * skin. Undefined when no word does ("smooth").
 */
function thingOf(phrase: readonly string[]): string | undefined {
  const things = phrase.filter(
    (w, i) =>
      // ("a wall light" is a lamp, "a light wall" and "smooth, light" are not)
      (w === "light" && i === phrase.length - 1 && isForm(phrase[i - 1] ?? "")) ||
      !(DESCRIBES.has(w) || pieceMaterialOf(w) !== undefined || ANY_PIECE.has(w)),
  );
  // (nothing but such words: "a smooth panel", "a brick")
  return things.at(-1) ?? phrase.filter(isForm).at(-1);
}

/** Sizes in words: "about 2 across", "0.1 thick". */
const SIZE = /(\d+(?:\.\d+)?|\.\d+)\s*(?:tiles?\s+)?(across|wide|long|tall|high|thick)\b/g;

/** What a use asks for, when it asks for a form: null when it does not (a rim, a joint cover, a support). */
export interface Job {
  /** The words that ask for the form: all there is to tell a piece by that is not measured yet. */
  readonly words: readonly string[];
  /** The words of the use that are not measured here: the form's own, colours, what it is made of. */
  readonly rest: readonly string[];
  /** How well a piece makes the form, whatever its size. */
  readonly fit: (f: FormFacts) => Fit;
  /** How near a size is to the one asked for (1: it is, or none was); never 0, so the nearest there is comes first. */
  readonly near: (size: Xyz) => number;
}

/** Reads a use. */
export function jobOf(use: string): Job | null {
  // ("for a smooth floor" asks for the floor)
  const text = use.toLowerCase().replace(/^\s*(?:for|as)\s+/, "");
  // ("a block to fill with, grey": what stands after a comma is said of the thing again; a lone letter is no word: "2x2")
  const phrases = text
    .replace(SIZE, " ")
    .split(/[,;]/)
    .map((part) => ((part.split(LINK)[0] ?? "").match(/[a-z]{2,}/g) ?? []).map(pieceWordStem));
  const thing = phrases.map(thingOf).find((t) => t !== undefined);
  const forms = FORMS.filter(([ws]) => thing !== undefined && ws.includes(thing));
  if (forms.length === 0) return null;
  const words = phrases.flat();
  const asks = new Set(words);
  const sizes = [...text.matchAll(SIZE)].map((m) => ({ want: Number(m[1]), of: m[2] ?? "" }));
  const wanted = ([x, y, z]: Xyz): number => {
    const [least = 0, middle = 0, long = 0] = [x, y, z].sort((a, b) => a - b);
    const measure = (of: string): number =>
      of === "long" ? long : of === "thick" ? least : of === "across" || of === "wide" ? Math.max(x, z) : y;
    let w = 1;
    // (twice or half the size asked for is as good as far off; further still, a little less)
    for (const { want, of } of sizes)
      if (want > 0) {
        const off = Math.abs(Math.log2(Math.max(1e-3, measure(of)) / want));
        w *= off < 1 ? 1 - 0.8 * off : 0.2 / off;
      }
    if (asks.has("thin")) w *= clamp(1.1 - 1.6 * middle);
    if (asks.has("thick")) w *= clamp(0.4 + middle);
    if (asks.has("small") || asks.has("tiny")) w *= clamp(1.4 - long);
    if (asks.has("big") || asks.has("large")) w *= clamp(0.3 + long / 3);
    return Math.max(0.05, w);
  };
  return {
    words: forms.flatMap(([ws]) => ws),
    rest: words.filter((w) => !MEASURED.has(w)),
    fit: (f) => {
      const s = shapeOf(f);
      return forms.map(([, read]) => read(s)).reduce((p, q) => (q.fit > p.fit ? q : p));
    },
    near: wanted,
  };
}
