/**
 * Realize, the game's grid (generator 8, `tilesOnGrid`): the safety net behind every stage. The game draws a tile (a
 * min-corner piece) with its stored corner on the half-tile grid across and the quarter-tile grid up, at the quarter
 * turn at or below its stored turn (util/tileGrid.ts); a stage lays its tiles there by construction where its own
 * arithmetic places them, and this pass, run once a level's every stage has emitted, stores on the grid any tile that
 * is still off it, so the build, verify, the pictures and the slab all hold what the game draws:
 *
 * - The tiles of one part move by ONE common vector. A part is the element that laid them (an instance split into
 *   `<id>#<n>` is one element) and, for an arrangement's pieces, the group the maker or recipe declared, in its paste
 *   layer. Tiles of a part whose stored corners sit at different places off the grid (a rough rock face laid at seeded
 *   fractions) cannot share a vector: each such set (tiles with the same remainder on the grid) moves by its own. Tiles
 *   of different parts that touch at the same remainder join one set (two runs meeting end to end stay joined).
 * - The vector goes toward closure: of the grid points on either side on each axis (at most eight vectors), the one
 *   under which the set's tiles touch or overlap the most pieces outside the set (into an overlap, down onto what holds
 *   them, never to the side that opens a gap), a new overlap whose faces lie in one plane counting against it (it
 *   would flicker), an arrangement's tiles first keeping to the cells they were laid in (its instance claims them);
 *   among equals the shortest, then the one the game itself would draw (an exact half step: the even point), so a tile
 *   with no joint goes where the game puts it. Never worse than the game: when the vector puts a tile into a cell the
 *   game's own snap keeps it out of, or breaks a joint that snap keeps and is no better joined for it, the set takes
 *   the game's snap, tile by tile.
 * - The part's props move by the same vector when every tile of the part took that one (so a prop seated on the part's
 *   tiles stays seated); a part some of whose tiles already stood on the grid keeps its props where they are.
 * - A prop of another part that rested on a moved tile's top, or hung on its face, is re-seated with it (and what
 *   stands on that prop); a tile of another part there keeps its own vector and is only counted as left (reported).
 * - A tile stored at a turn that is not a quarter turn is stored at the quarter turn the game draws it at (counted).
 *
 * Every move is counted (`GridMoves`) and carried on the realized set, so the golden detail and the sweep report it
 * per plan; the aim for stages that lay on the grid by construction is none.
 * Reads and writes: the level's placements, their boxes (`rebox`) and turns.
 */
import type { Box3, OrientationCalibration, PlacedAsset, Placement } from "../../contracts/compiler";
import { maxOf, minOf } from "../../util/lists";
import { snapTile, TILE_STEP_ACROSS, TILE_STEP_UP, tileTurn } from "../../util/tileGrid";
import { placementBox, worldTurn } from "../geometry";
import type { RealizeLevel } from "./level";

/** What the net moved on one build (every level). */
export interface GridMoves {
  /** Tiles moved onto the grid. */
  tiles: number;
  /** Parts (or sets of a part) whose tiles moved. */
  parts: number;
  /** Props moved with their part's tiles. */
  props: number;
  /** Props of another part re-seated on a moved tile. */
  reseated: number;
  /** Tiles of another part that rested on a moved tile and moved by their own vector (or not at all). */
  left: number;
  /** Tiles stored at a turn that is not a quarter turn, stored at the one the game draws. */
  turned: number;
  /** Rock faces the net left open and a face column closed (compile/realize/rockWalls.ts closeOpenedFaces). */
  columns: number;
}

export const noGridMoves = (): GridMoves => ({
  tiles: 0,
  parts: 0,
  props: 0,
  reseated: 0,
  left: 0,
  turned: 0,
  columns: 0,
});

/** Two boxes this near touch (tiles: the joint rules' touch). */
const TOUCH = 0.02;
/** Hash cell of the contact index (tiles). */
const CELL = 2;
/** Its height (tiles). */
const CELL_UP = 1;
type V3 = readonly [number, number, number];

const shifted = (b: Box3, v: V3): Box3 => ({
  min: { x: b.min.x + v[0], y: b.min.y + v[1], z: b.min.z + v[2] },
  max: { x: b.max.x + v[0], y: b.max.y + v[1], z: b.max.z + v[2] },
});

const touches = (a: Box3, b: Box3): boolean =>
  a.min.x <= b.max.x + TOUCH &&
  b.min.x <= a.max.x + TOUCH &&
  a.min.y <= b.max.y + TOUCH &&
  b.min.y <= a.max.y + TOUCH &&
  a.min.z <= b.max.z + TOUCH &&
  b.min.z <= a.max.z + TOUCH;

/** Does box `q` rest on box `b`'s top (its bottom at that top, over it in plan)? */
const restsOn = (q: Box3, b: Box3): boolean =>
  Math.abs(q.min.y - b.max.y) <= TOUCH &&
  q.max.x > b.min.x &&
  q.min.x < b.max.x &&
  q.max.z > b.min.z &&
  q.min.z < b.max.z;

/** The whole-tile cells a box's footprint reaches into (beyond a touch). */
function cellSet(b: Box3, size = 1): Set<string> {
  const out = new Set<string>();
  const f = (v: number): number => Math.floor(v / size);
  for (let x = f(b.min.x + TOUCH); x <= f(b.max.x - TOUCH); x++)
    for (let z = f(b.min.z + TOUCH); z <= f(b.max.z - TOUCH); z++) out.add(`${String(x)},${String(z)}`);
  return out;
}

/** The whole-tile cells a box's footprint reaches into (beyond a touch), as a key. */
const cellsOf = (b: Box3): string =>
  [b.min.x + TOUCH, b.max.x - TOUCH, b.min.z + TOUCH, b.max.z - TOUCH].map((v) => Math.floor(v)).join(",");

/** The remainder of `v` on a grid of `step`, in [0, step), to 1e-6 of a step. */
function remainder(v: number, step: number): number {
  const q = Math.round((v / step) * 1e6) / 1e6;
  const r = q - Math.floor(q);
  return r < 1e-6 || r > 1 - 1e-6 ? 0 : r * step;
}

/** The moves along one axis that bring a coordinate with remainder `r` onto the grid: none, or down and up. */
const axisMoves = (r: number, step: number): number[] => (r === 0 ? [0] : [-r, step - r]);

/** The part a placement belongs to (see the header). */
function partOf(p: Placement, group: string | undefined): string {
  const id = p.source.elementId ?? "";
  const hash = id.lastIndexOf("#");
  const element = hash > 0 && /^\d+$/.test(id.slice(hash + 1)) ? id.slice(0, hash) : id;
  return `${element}\n${group ?? ""}\n${p.layer ?? ""}`;
}

export function snapTilesToGrid(lv: RealizeLevel): void {
  const { ctx, placements, rebox } = lv;
  if (!ctx.profile.tilesOnGrid) return;
  const { placed, turns, orientation, gridMoves, groups, frame } = ctx;
  // a world cell ("x,z") open on the level: walked, so a tile is never moved into it where the game leaves it free
  const isOpen = (key: string): boolean => {
    const [x = 0, z = 0] = key.split(",").map(Number);
    const [px, py] = frame.cellAt(x + 0.5, z + 0.5);
    return lv.V.inBounds(px, py) && lv.V.cell(px, py).open;
  };
  snapPlacementsToGrid(placements, { placed, turns, orientation, gridMoves, groups, rebox, isOpen });
}

/** What the net reads and writes beside the placements (a realize level's, or a test's). */
export interface GridNetCtx {
  readonly placed: ReadonlyMap<Placement, PlacedAsset>;
  readonly turns: Map<Placement, number>;
  readonly orientation: Pick<OrientationCalibration, "rotSense">;
  readonly gridMoves: GridMoves;
  readonly groups: ReadonlyMap<Placement, { readonly path: string }>;
  readonly rebox: (p: Placement, box: Box3) => void;
  /** Is a world cell ("x,z") open floor (a way through)? Absent: no cell is known open. */
  readonly isOpen?: (cell: string) => boolean;
}

/** The net over a list of placements (see the header). */
export function snapPlacementsToGrid(placements: readonly Placement[], net: GridNetCtx): void {
  const { placed, turns, orientation, gridMoves, groups, rebox } = net;
  const isOpen = net.isOpen ?? ((): boolean => false);
  const isTile = (p: Placement): boolean => placed.get(p)?.geom.originAt === "minCorner";
  const boxOf = (p: Placement): Box3 | undefined => placed.get(p)?.box;

  // the quarter turn the game draws a tile at
  for (const p of placements) {
    if (!isTile(p) || p.rot % 90 === 0) continue;
    const info = placed.get(p);
    if (!info) continue;
    p.rot = tileTurn(p.rot);
    const cw = worldTurn(p.rot, orientation);
    turns.set(p, cw);
    info.box = placementBox(info.geom, p.x, p.y, p.z, cw);
    rebox(p, info.box);
    gridMoves.turned++;
  }

  // every placement's box in a hash, for the contacts a move makes or breaks (kept up to date as pieces move)
  const index = new Map<number, Set<Placement>>();
  // (filed by height too: a cave's rock and a tall wall stack many pieces over one cell, and every contact read here
  // needs the boxes within a touch of each other up and down; a cell's key is a number, cells within ±2^12 of the
  // origin each way)
  const keysOf = (b: Box3): number[] => {
    const out: number[] = [];
    const o = 1 << 12;
    for (let x = Math.floor((b.min.x - TOUCH) / CELL); x <= Math.floor((b.max.x + TOUCH) / CELL); x++)
      for (let z = Math.floor((b.min.z - TOUCH) / CELL); z <= Math.floor((b.max.z + TOUCH) / CELL); z++)
        for (
          let y = Math.floor((b.min.y - TOUCH) / CELL_UP);
          y <= Math.floor((b.max.y + TOUCH) / CELL_UP);
          y++
        )
          out.push(((x + o) * 8192 + (z + o)) * 8192 + (y + o));
    return out;
  };
  const indexAdd = (p: Placement, b: Box3): void => {
    for (const k of keysOf(b)) {
      const l = index.get(k);
      if (l) l.add(p);
      else index.set(k, new Set([p]));
    }
  };
  for (const p of placements) {
    const b = boxOf(p);
    if (b) indexAdd(p, b);
  }
  const near = (b: Box3): Set<Placement> => {
    const out = new Set<Placement>();
    for (const k of keysOf(b)) for (const q of index.get(k) ?? []) out.add(q);
    return out;
  };

  // the parts, each its tiles off the grid with their remainder, and its props
  const parts = new Map<string, { tiles: Placement[]; props: Placement[]; onGrid: number }>();
  const partKey = new Map<Placement, string>();
  const rkOf = new Map<Placement, string>();
  for (const p of placements) {
    const key = partOf(p, groups.get(p)?.path);
    let part = parts.get(key);
    if (!part) parts.set(key, (part = { tiles: [], props: [], onGrid: 0 }));
    if (!isTile(p)) {
      part.props.push(p);
      continue;
    }
    const r: V3 = [
      remainder(p.x, TILE_STEP_ACROSS),
      remainder(p.y, TILE_STEP_UP),
      remainder(p.z, TILE_STEP_ACROSS),
    ];
    if (r[0] === 0 && r[1] === 0 && r[2] === 0) {
      part.onGrid++;
      continue;
    }
    part.tiles.push(p);
    partKey.set(p, key);
    rkOf.set(p, r.map((v) => v.toFixed(6)).join(","));
  }

  // the sets that move by one vector: a part's tiles of one remainder, joined with the tiles of any other part they
  // touch at that same remainder (two runs of different parts meeting end to end stay joined)
  const root = new Map<Placement, Placement>();
  const find = (p: Placement): Placement => {
    let r = p;
    while (root.get(r) !== r) r = root.get(r) ?? r;
    root.set(p, r);
    return r;
  };
  const union = (a: Placement, b: Placement): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) root.set(rb, ra);
  };
  const firstOf = new Map<string, Placement>();
  for (const p of rkOf.keys()) {
    root.set(p, p);
    const k = `${partKey.get(p) ?? ""}\n${rkOf.get(p) ?? ""}`;
    const f = firstOf.get(k);
    if (f) union(f, p);
    else firstOf.set(k, p);
  }
  for (const p of rkOf.keys()) {
    const b = boxOf(p);
    if (!b) continue;
    for (const q of near(b)) {
      const qb = boxOf(q);
      if (q !== p && rkOf.get(q) === rkOf.get(p) && qb && touches(b, qb)) union(p, q);
    }
  }
  const sets = new Map<Placement, Placement[]>();
  for (const p of rkOf.keys()) {
    const r = find(p);
    const l = sets.get(r);
    if (l) l.push(p);
    else sets.set(r, [p]);
  }

  const move = (p: Placement, v: V3, snap: boolean): void => {
    const info = placed.get(p);
    p.x = snap ? snapTile(p.x + v[0], TILE_STEP_ACROSS) : p.x + v[0];
    p.y = snap ? snapTile(p.y + v[1], TILE_STEP_UP) : p.y + v[1];
    p.z = snap ? snapTile(p.z + v[2], TILE_STEP_ACROSS) : p.z + v[2];
    if (!info) return;
    for (const k of keysOf(info.box)) index.get(k)?.delete(p);
    info.box = placementBox(info.geom, p.x, p.y, p.z, turns.get(p) ?? worldTurn(p.rot, orientation));
    indexAdd(p, info.box);
    rebox(p, info.box);
  };

  // (a prop moves once: with its own part's tiles, or re-seated on another part's moved tile)
  const seated = new Set<Placement>();
  const vectorOf = new Map<Placement, V3>();
  for (const set of sets.values()) {
    const [rx = 0, ry = 0, rz = 0] = (rkOf.get(set[0] as Placement) ?? "").split(",").map(Number);
    const moves = closingMoves(
      set,
      [rx, ry, rz],
      boxOf,
      near,
      set.some((p) => groups.has(p)),
      isTile,
      isOpen,
    );
    // (the set and its parts' props, once a set: a cave's rock is one set of hundreds of tiles)
    const keys = new Set(set.map((p) => partKey.get(p) ?? ""));
    const mine = new Set([...set, ...[...keys].flatMap((key) => parts.get(key)?.props ?? [])]);
    for (const p of set) {
      const v = moves.get(p) ?? [0, 0, 0];
      const was = boxOf(p);
      move(p, v, true);
      vectorOf.set(p, v);
      reseat([{ p, was }], v, mine, { placed, isTile, near, move, gridMoves, seated });
    }
    gridMoves.tiles += set.length;
    gridMoves.parts++;
  }
  // a part's props go with its tiles when they all took one vector (none of them stood on the grid already)
  for (const part of parts.values()) {
    if (part.tiles.length === 0 || part.onGrid > 0) continue;
    const v = vectorOf.get(part.tiles[0] as Placement);
    if (!v || part.tiles.some((t) => !sameV(vectorOf.get(t), v))) continue;
    for (const p of part.props) {
      if (seated.has(p)) continue;
      seated.add(p);
      move(p, v, false);
      gridMoves.props++;
    }
  }
}

const sameV = (a: V3 | undefined, b: V3): boolean =>
  !!a && a.every((c, i) => Math.abs(c - (b[i] ?? 0)) < 1e-9);

/** Do two boxes' faces across one axis (their low ends, or their high ends) lie within TOUCH of one plane? */
const plane = (al: number, bl: number, ah: number, bh: number): boolean =>
  Math.abs(al - bl) <= TOUCH || Math.abs(ah - bh) <= TOUCH;

/** Shared face area (tiles²) of two boxes' faces that face the same way within TOUCH of one plane. */
function coplanarArea(a: Box3, b: Box3): number {
  // (the overlap along each axis, and whether the faces across it lie in one plane)
  const dx = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
  const dy = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
  const dz = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
  let best = 0;
  if (dy > 0 && dz > 0 && plane(a.min.x, b.min.x, a.max.x, b.max.x)) best = Math.max(best, dy * dz);
  if (dx > 0 && dz > 0 && plane(a.min.y, b.min.y, a.max.y, b.max.y)) best = Math.max(best, dx * dz);
  if (dx > 0 && dy > 0 && plane(a.min.z, b.min.z, a.max.z, b.max.z)) best = Math.max(best, dx * dy);
  return best;
}

/** Two faces facing one way in one plane over this much area flicker (the overlap meter's 0.05 tiles²). */
const FLICKER_AREA = 0.05;

/**
 * Each tile's move for one set with remainders `r` (see the header): the one vector toward closure, unless the game's
 * own snap, tile by tile, keeps the set better joined (then that).
 */
function closingMoves(
  set: readonly Placement[],
  r: V3,
  boxOf: (p: Placement) => Box3 | undefined,
  near: (b: Box3) => Set<Placement>,
  keepCells: boolean,
  isTile: (p: Placement) => boolean,
  isOpen: (cell: string) => boolean,
): Map<Placement, V3> {
  // what the set holds up or carries on its faces rides with it (a prop is re-seated): its contacts say nothing about
  // closure
  const own = ridersOf(set, boxOf, near);
  const v = closingVector(set, r, boxOf, near, keepCells, isTile, own);
  const game = new Map<Placement, V3>(
    set.map((p) => [
      p,
      [
        snapTile(p.x, TILE_STEP_ACROSS) - p.x,
        snapTile(p.y, TILE_STEP_UP) - p.y,
        snapTile(p.z, TILE_STEP_ACROSS) - p.z,
      ] as V3,
    ]),
  );
  // (the game's own snap chosen for every tile: nothing to weigh)
  if (set.every((p) => sameV(game.get(p), v))) return game;
  const ours = new Map<Placement, V3>(set.map((p) => [p, v]));
  // how the set is joined to what is outside it under some moves: joints made (a clean touch or overlap), less new
  // faces in one plane; and the joints the game's snap keeps that these moves break
  const joined = (moves: ReadonlyMap<Placement, V3>): { score: number; broken: number } => {
    let score = 0;
    let broken = 0;
    for (const p of set) {
      const b = boxOf(p);
      if (!b) continue;
      const m = shifted(b, moves.get(p) ?? [0, 0, 0]);
      const g = shifted(b, game.get(p) ?? [0, 0, 0]);
      for (const q of near(m)) {
        if (own.has(q)) continue;
        const qb = boxOf(q);
        if (!qb) continue;
        const qTile = isTile(q);
        score += jointWith(m, b, qb, qTile);
        // a joint with a tile the game keeps and this breaks, or a prop this stands into and the game does not
        if (
          qTile
            ? !touches(m, qb) && jointWith(g, b, qb, true) > 0
            : jointWith(m, b, qb, false) < jointWith(g, b, qb, false)
        )
          broken++;
      }
    }
    return { score, broken };
  };
  // never into a cell the game's own snap leaves the tile out of (a street cell, a way through, a door's landing)
  // (the cells the set's tiles reach under each: a run keeps its whole span, which the game's own snap covers too)
  const reach = (moves: ReadonlyMap<Placement, V3>): Set<string> => {
    const out = new Set<string>();
    for (const p of set) {
      const b = boxOf(p);
      if (b) for (const c of cellSet(shifted(b, moves.get(p) ?? [0, 0, 0]))) out.add(c);
    }
    return out;
  };
  const gameCells = reach(game);
  if ([...reach(ours)].some((c) => !gameCells.has(c))) return game;
  // and no tile into the part of an open cell (a street, a way through, a landing) its own snap by the game leaves
  // free: read by half cells, the grid's own step across
  const intoOpen = set.some((p) => {
    const b = boxOf(p);
    if (!b) return false;
    const g = cellSet(shifted(b, game.get(p) ?? [0, 0, 0]), 0.5);
    return [...cellSet(shifted(b, ours.get(p) ?? [0, 0, 0]), 0.5)].some((c) => {
      if (g.has(c)) return false;
      const [hx = 0, hz = 0] = c.split(",").map(Number);
      return isOpen(`${String(Math.floor(hx / 2))},${String(Math.floor(hz / 2))}`);
    });
  });
  if (intoOpen) return game;
  // never worse joined than the game's own snap: it wins when ours breaks a joint it keeps and is no better for it
  const a = joined(ours);
  return a.broken > 0 && joined(game).score >= a.score ? game : ours;
}

/** Would `m` (box `b` moved) newly show a face in one plane with `q` (it would flicker)? */
const newCoplanar = (m: Box3, b: Box3, q: Box3): boolean =>
  coplanarArea(m, q) >= FLICKER_AREA && coplanarArea(b, q) < FLICKER_AREA;

/** Do two boxes overlap by more than a touch on every axis (one stands into the other)? */
const intrudes = (a: Box3, b: Box3): boolean =>
  Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x) > TOUCH &&
  Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y) > TOUCH &&
  Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z) > TOUCH;

/**
 * What a tile moved from `b` to `m` does to its joint with `q`: with a tile, a joint made (a clean touch or overlap)
 * counts 1 and a new face in one plane with it (it would flicker) -1; with a prop, standing newly into it counts
 * -INTO_PROP (a tile closes on tiles, never by walking into the furniture beside it); else 0.
 */
/** Standing a tile into a prop outweighs any number of joints the move makes: it is never chosen when avoidable. */
const INTO_PROP = 1000;

const jointWith = (m: Box3, b: Box3, qb: Box3, qTile: boolean): number => {
  if (!qTile) return intrudes(m, qb) && !intrudes(b, qb) ? -INTO_PROP : 0;
  if (!touches(m, qb)) return 0;
  return newCoplanar(m, b, qb) ? -1 : 1;
};

/**
 * The pieces a set holds up or carries hung on its faces, and the set itself: they ride with it (a thing standing on
 * the floor beside a tile does not: the tile must not walk into it).
 */
function ridersOf(
  set: readonly Placement[],
  boxOf: (p: Placement) => Box3 | undefined,
  near: (b: Box3) => Set<Placement>,
): Set<Placement> {
  const own = new Set(set);
  const standing = (q: Placement, qb: Box3): boolean =>
    [...near(qb)].some((s) => {
      const sb = s !== q ? boxOf(s) : undefined;
      return !!sb && restsOn(qb, sb);
    });
  for (const p of set) {
    const b = boxOf(p);
    if (!b) continue;
    for (const q of near(b)) {
      const qb = boxOf(q);
      if (qb && (restsOn(qb, b) || (skinMove(qb, b, [1, 0, 1]) !== null && !standing(q, qb)))) own.add(q);
    }
  }
  return own;
}

/** The vector toward closure for one set of tiles with remainders `r` (see the header). */
function closingVector(
  set: readonly Placement[],
  r: V3,
  boxOf: (p: Placement) => Box3 | undefined,
  near: (b: Box3) => Set<Placement>,
  keepCells: boolean,
  isTile: (p: Placement) => boolean,
  /** The set and what rides with it (ridersOf): their contacts say nothing about closure. */
  own: ReadonlySet<Placement>,
): V3 {
  const steps = [TILE_STEP_ACROSS, TILE_STEP_UP, TILE_STEP_ACROSS] as const;
  const [xs, ys, zs] = r.map((v, i) => axisMoves(v, steps[i] ?? 1)) as [number[], number[], number[]];
  // the game's own choice for the set's first tile (an exact half step goes to the even point)
  const first = set[0];
  const game: V3 = first
    ? [
        snapTile(first.x, TILE_STEP_ACROSS) - first.x,
        snapTile(first.y, TILE_STEP_UP) - first.y,
        snapTile(first.z, TILE_STEP_ACROSS) - first.z,
      ]
    : [0, 0, 0];
  // each tile's neighbourhood read once for every candidate move (they stay within the box grown by the moves, and a
  // contact counted below is a touch or an overlap with the moved box)
  const span = (vs: readonly number[]): [number, number] => [Math.min(0, minOf(vs)), Math.max(0, maxOf(vs))];
  const [[x0, x1], [y0, y1], [z0, z1]] = [span(xs), span(ys), span(zs)];
  const around = new Map<Placement, Array<{ q: Placement; qb: Box3; tile: boolean }>>();
  for (const p of set) {
    const b = boxOf(p);
    if (!b) continue;
    const grown: Box3 = {
      min: { x: b.min.x + x0, y: b.min.y + y0, z: b.min.z + z0 },
      max: { x: b.max.x + x1, y: b.max.y + y1, z: b.max.z + z1 },
    };
    const list: Array<{ q: Placement; qb: Box3; tile: boolean }> = [];
    for (const q of near(grown)) {
      const qb = own.has(q) ? undefined : boxOf(q);
      if (qb) list.push({ q, qb, tile: isTile(q) });
    }
    around.set(p, list);
  }
  let best: { v: V3; out: number; score: number; size: number; game: boolean } | null = null;
  for (const vx of xs)
    for (const vy of ys)
      for (const vz of zs) {
        const v: V3 = [vx, vy, vz];
        let score = 0;
        // an arrangement's tiles (a declared part) keep to the cells they were laid in: the instance claims them
        let out = 0;
        for (const p of set) {
          const b = boxOf(p);
          if (!b) continue;
          const m = shifted(b, v);
          if (keepCells && cellsOf(m) !== cellsOf(b)) out++;
          for (const { qb, tile } of around.get(p) ?? []) score += jointWith(m, b, qb, tile);
        }
        const size = Math.abs(vx) + Math.abs(vy) + Math.abs(vz);
        const isGame = v.every((c, i) => Math.abs(c - (game[i] ?? 0)) < 1e-9);
        const better =
          !best ||
          out < best.out - 1e-9 ||
          (Math.abs(out - best.out) <= 1e-9 &&
            (score > best.score ||
              (score === best.score && size < best.size - 1e-9) ||
              (score === best.score && Math.abs(size - best.size) <= 1e-9 && isGame && !best.game)));
        if (better) best = { v, out, score, size, game: isGame };
      }
  return best?.v ?? game;
}

/**
 * Pieces of other parts that rested on a tile that moved (its old top under their bottom) or skinned one of its sides
 * (a prop hung on its face: its box at that side, within `SKIN` of it, beside the face, its foot above the tile's): a prop is
 * re-seated by the tile's move up, or across that face; a tile is counted as left (it keeps its own vector).
 */
function reseat(
  moved: ReadonlyArray<{ p: Placement; was: Box3 | undefined }>,
  v: V3,
  mine: ReadonlySet<Placement>,
  k: {
    placed: ReadonlyMap<Placement, PlacedAsset>;
    isTile: (p: Placement) => boolean;
    near: (b: Box3) => Set<Placement>;
    move: (p: Placement, v: V3, snap: boolean) => void;
    gridMoves: GridMoves;
    seated: Set<Placement>;
  },
): void {
  const done = new Set<Placement>();
  for (const { was } of moved) {
    if (!was) continue;
    for (const q of k.near(was)) {
      if (mine.has(q) || done.has(q) || k.seated.has(q)) continue;
      const qb = k.placed.get(q)?.box;
      if (!qb) continue;
      // (a prop on a tile's face is hung there only when nothing holds it up: one standing on a floor or a shelf beside
      // the tile stays where it stands)
      const standing = (): boolean =>
        [...k.near(qb)].some((s) => {
          const sb = s !== q ? k.placed.get(s)?.box : undefined;
          return !!sb && restsOn(qb, sb);
        });
      const by: V3 | null =
        v[1] !== 0 && restsOn(qb, was)
          ? [0, v[1], 0]
          : v[0] !== 0 || v[2] !== 0
            ? skinMove(qb, was, v) && !standing()
              ? skinMove(qb, was, v)
              : null
            : null;
      if (!by) continue;
      done.add(q);
      if (k.isTile(q)) k.gridMoves.left++;
      else {
        // what stands on it goes with it (a candle on a bench beside the wall)
        const riders = [...k.near(qb)].filter((r) => {
          const rb = k.placed.get(r)?.box;
          return r !== q && !mine.has(r) && !k.seated.has(r) && !k.isTile(r) && !!rb && restsOn(rb, qb);
        });
        k.seated.add(q);
        k.move(q, by, false);
        k.gridMoves.reseated++;
        for (const r of riders) {
          k.seated.add(r);
          k.move(r, by, false);
          k.gridMoves.reseated++;
        }
      }
    }
  }
}

/** A prop skins a side face this close to it, outside or set into it (tiles). */
const SKIN = 0.1;

/**
 * The move that keeps a prop on the side face of a tile that moved by `v` (the component across that face), or null
 * when the prop is on none of its sides: its box at that side (within SKIN), beside the face along the other two axes.
 */
function skinMove(q: Box3, was: Box3, v: V3): V3 | null {
  const beside = (a0: number, a1: number, b0: number, b1: number): boolean =>
    a1 > b0 + TOUCH && a0 < b1 - TOUCH;
  // (hung on the face: its foot above the tile's by more than a step up, so a thing standing on the floor beside the
  // tile is not taken for one fastened to it)
  const up = q.min.y > was.min.y + TILE_STEP_UP && beside(q.min.y, q.max.y, was.min.y, was.max.y);
  const atX =
    Math.abs(q.min.x - was.max.x) <= SKIN || Math.abs(q.max.x - was.min.x) <= SKIN
      ? up && beside(q.min.z, q.max.z, was.min.z, was.max.z)
      : false;
  const atZ =
    Math.abs(q.min.z - was.max.z) <= SKIN || Math.abs(q.max.z - was.min.z) <= SKIN
      ? up && beside(q.min.x, q.max.x, was.min.x, was.max.x)
      : false;
  if (atX && v[0] !== 0) return [v[0], 0, 0];
  if (atZ && v[2] !== 0) return [0, 0, v[2]];
  return null;
}
