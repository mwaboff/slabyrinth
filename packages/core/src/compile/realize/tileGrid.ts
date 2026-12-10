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
 *   fractions) cannot share a vector: each such set (tiles with the same remainder on the grid) moves by its own.
 * - The vector goes toward closure: of the grid points on either side on each axis (at most eight vectors), the one
 *   under which the set's tiles touch or overlap the most pieces outside the set (into an overlap, down onto what holds
 *   them, never to the side that opens a gap), an arrangement's tiles first keeping to the cells they were laid in
 *   (its instance claims them); among equals the shortest, then the one the game itself would draw (an
 *   exact half step: the even point), so a tile with no joint goes where the game puts it.
 * - The part's props move by the same vector when every tile of the part took that one (so a prop seated on the part's
 *   tiles stays seated); a part some of whose tiles already stood on the grid keeps its props where they are.
 * - A prop of another part that rested on a moved tile's top is re-seated on it (moved up or down with it); a tile of
 *   another part that rested on it keeps its own vector and is counted as left (reported).
 * - A tile stored at a turn that is not a quarter turn is stored at the quarter turn the game draws it at (counted).
 *
 * Every move is counted (`GridMoves`) and carried on the realized set, so the golden detail and the sweep report it
 * per plan; the aim for stages that lay on the grid by construction is none.
 * Reads and writes: the level's placements, their boxes (`rebox`) and turns.
 */
import type { Box3, OrientationCalibration, PlacedAsset, Placement } from "../../contracts/compiler";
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
}

export const noGridMoves = (): GridMoves => ({
  tiles: 0,
  parts: 0,
  props: 0,
  reseated: 0,
  left: 0,
  turned: 0,
});

/** Two boxes this near touch (tiles: the joint rules' touch). */
const TOUCH = 0.02;
/** Hash cell of the contact index (tiles). */
const CELL = 2;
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
  const { placed, turns, orientation, gridMoves, groups } = ctx;
  snapPlacementsToGrid(placements, { placed, turns, orientation, gridMoves, groups, rebox });
}

/** What the net reads and writes beside the placements (a realize level's, or a test's). */
export interface GridNetCtx {
  readonly placed: ReadonlyMap<Placement, PlacedAsset>;
  readonly turns: Map<Placement, number>;
  readonly orientation: Pick<OrientationCalibration, "rotSense">;
  readonly gridMoves: GridMoves;
  readonly groups: ReadonlyMap<Placement, { readonly path: string }>;
  readonly rebox: (p: Placement, box: Box3) => void;
}

/** The net over a list of placements (see the header). */
export function snapPlacementsToGrid(placements: readonly Placement[], net: GridNetCtx): void {
  const { placed, turns, orientation, gridMoves, groups, rebox } = net;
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

  // every placement's box in a hash, for the contacts a move makes or breaks
  const index = new Map<string, Placement[]>();
  const keysOf = (b: Box3): string[] => {
    const out: string[] = [];
    for (let x = Math.floor((b.min.x - TOUCH) / CELL); x <= Math.floor((b.max.x + TOUCH) / CELL); x++)
      for (let z = Math.floor((b.min.z - TOUCH) / CELL); z <= Math.floor((b.max.z + TOUCH) / CELL); z++)
        out.push(`${String(x)},${String(z)}`);
    return out;
  };
  for (const p of placements) {
    const b = boxOf(p);
    if (!b) continue;
    for (const k of keysOf(b)) {
      const l = index.get(k);
      if (l) l.push(p);
      else index.set(k, [p]);
    }
  }
  const near = (b: Box3): Set<Placement> => {
    const out = new Set<Placement>();
    for (const k of keysOf(b)) for (const q of index.get(k) ?? []) out.add(q);
    return out;
  };

  // the parts, each its tiles off the grid split by their remainder, and its props
  const parts = new Map<string, { tiles: Map<string, Placement[]>; props: Placement[]; onGrid: number }>();
  for (const p of placements) {
    const key = partOf(p, groups.get(p)?.path);
    let part = parts.get(key);
    if (!part) parts.set(key, (part = { tiles: new Map(), props: [], onGrid: 0 }));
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
    const rk = r.map((v) => v.toFixed(6)).join(",");
    const set = part.tiles.get(rk);
    if (set) set.push(p);
    else part.tiles.set(rk, [p]);
  }

  const move = (p: Placement, v: V3, snap: boolean): void => {
    const info = placed.get(p);
    p.x = snap ? snapTile(p.x + v[0], TILE_STEP_ACROSS) : p.x + v[0];
    p.y = snap ? snapTile(p.y + v[1], TILE_STEP_UP) : p.y + v[1];
    p.z = snap ? snapTile(p.z + v[2], TILE_STEP_ACROSS) : p.z + v[2];
    if (!info) return;
    info.box = placementBox(info.geom, p.x, p.y, p.z, turns.get(p) ?? worldTurn(p.rot, orientation));
    rebox(p, info.box);
  };

  // (a prop moves once: with its own part's tiles, or re-seated on another part's moved tile)
  const seated = new Set<Placement>();
  for (const part of parts.values()) {
    if (part.tiles.size === 0) continue;
    let biggest: { set: Placement[]; v: V3 } | null = null;
    for (const [rk, set] of [...part.tiles].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const [rx = 0, ry = 0, rz = 0] = rk.split(",").map(Number);
      const v = closingVector(
        set,
        [rx, ry, rz],
        boxOf,
        near,
        set.some((p) => groups.has(p)),
      );
      const moved = set.map((p) => ({ p, was: boxOf(p) }));
      for (const p of set) move(p, v, true);
      reseat(moved, v, new Set([...set, ...part.props]), { placed, isTile, near, move, gridMoves, seated });
      gridMoves.tiles += set.length;
      gridMoves.parts++;
      if (!biggest || set.length > biggest.set.length) biggest = { set, v };
    }
    // the part's props go with its tiles when they all took one vector (none of them stood on the grid already)
    if (part.tiles.size === 1 && part.onGrid === 0 && biggest)
      for (const p of part.props) {
        if (seated.has(p)) continue;
        seated.add(p);
        move(p, biggest.v, false);
        gridMoves.props++;
      }
  }
}

/** The vector toward closure for one set of a part's tiles with remainders `r` (see the header). */
function closingVector(
  set: readonly Placement[],
  r: V3,
  boxOf: (p: Placement) => Box3 | undefined,
  near: (b: Box3) => Set<Placement>,
  keepCells: boolean,
): V3 {
  // what the set holds up or carries on its faces rides with it (a prop is re-seated, below): its contacts say nothing
  // about closure
  const own = new Set(set);
  for (const p of set) {
    const b = boxOf(p);
    if (!b) continue;
    for (const q of near(b)) {
      const qb = boxOf(q);
      if (qb && (restsOn(qb, b) || skinMove(qb, b, [1, 0, 1]) !== null)) own.add(q);
    }
  }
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
          for (const q of near(m)) {
            if (own.has(q)) continue;
            const qb = boxOf(q);
            if (qb && touches(m, qb)) score++;
          }
        }
        const size = Math.abs(vx) + Math.abs(vy) + Math.abs(vz);
        const isGame = v.every((c, i) => Math.abs(c - (game[i] ?? 0)) < 1e-9);
        const better =
          !best ||
          out < best.out ||
          (out === best.out &&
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
