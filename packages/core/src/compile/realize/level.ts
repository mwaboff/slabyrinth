/**
 * Realize, one level as every pass sees it: the resolved level (read through its view), the facts the passes derive
 * from it once, and the one way to place an asset (`emit`), which collects the level's placements and box.
 * Reads: the plan-wide context and the resolved level. Writes: `placements` and `levelBox`, only through `emit` and
 * `rebox`, and the context's `placed` (each placement's name, geometry and box; the set carries it).
 *
 * What one pass leaves for a later one is not stored here: the pass returns it and compile/realize.ts hands it to the
 * passes that read it (the ownership table is at the top of compile/realize.ts).
 */
import type { Box3, Placement, PlacementRole } from "../../contracts/compiler";
import { CELL, type ResolvedLevel } from "../../contracts/resolved";
import type { ResolvedVariant } from "../../palette/resolve";
import { ROTATION_STEP } from "../../slab/codec";
import type { LevelFacts } from "../buildFacts";
import { emptyBox, growBox, placementBox, worldTurn } from "../geometry";
import { h32Utf16 } from "../../util/hash";
import type { RealizeCtx } from "./context";
import type { LevelCell, LevelGrid } from "../../resolve/levelGrid";
import type { WallFaces } from "../../resolve/wallFaces";

export const EPS = 1e-6;

/** Places one asset (world tiles, rotation in degrees) and records its box and name. */
export type Emit = (
  v: ResolvedVariant,
  role: PlacementRole,
  x: number,
  y: number,
  z: number,
  rotDeg: number,
  source: Placement["source"],
  layer?: string,
) => void;

export class RealizeLevel {
  /** The resolved level's cells and edges, read-only, in plan coordinates (resolve/levelGrid.ts). */
  readonly V: LevelGrid;
  /** The level's elevation (absolute tiles). */
  readonly elev: number;
  /** This level's placements in emission order (output.ts sorts them). */
  readonly placements: readonly Placement[];
  /** World box of this level's placements. */
  readonly levelBox: Readonly<Box3>;
  /** Cells of the level's outcrops (cell index, `V.index`): rock columns, not floor tiles. */
  readonly outcropCells: ReadonlySet<number>;
  /** Reference floor height of each area (resolve/wallspan.ts), for wall spans. */
  readonly refHeights: ReadonlyMap<number, number>;
  /** Edges and openings buildings build themselves (realize/structures/): the wall passes leave them alone. */
  readonly claimed: LevelFacts["claims"];
  /** The level's wall faces (resolve/wallFaces.ts): the shell, the wall runs and their rock columns read them. */
  readonly faces: WallFaces;
  /**
   * Relative ground height outside the level bounds: with the generator's `foundation` switch the level stands on a
   * solid foundation down to its lowest floor (raised land has thickness seen from the side); else 0.
   */
  readonly outsideGround: number;

  /**
   * The stage now emitting (compile/realize.ts sets it before each pass; `emit` records it in `ctx.stageOf`, which the
   * grid net counts its moves by).
   */
  stage = "";

  /** Seeded quarter turn for square whole-cell blocks (mixes up repeated rock faces). */
  readonly blockTurn: (v: ResolvedVariant, key: string) => number;
  /** Absolute floor top of a cell. */
  readonly topOf: (c: LevelCell) => number;
  readonly emit: Emit;
  /**
   * Replaces the world box of a placement already emitted (a tile turned off the quarter turns, whose box is its turned
   * outline); the level box keeps both.
   */
  readonly rebox: (p: Placement, box: Box3) => void;

  constructor(
    readonly ctx: RealizeCtx,
    readonly L: ResolvedLevel,
  ) {
    const { facts, seed, orientation, palettes, profile, placed, turns } = ctx;
    const placements: Placement[] = [];
    const levelBox = emptyBox();
    this.placements = placements;
    this.levelBox = levelBox;
    // the grid, faces and claims verify measures by (compile/buildFacts.ts)
    const { grid: V, refHeights, claims, faces } = facts.of(L);
    this.V = V;
    this.outcropCells = V.outcropCells();
    this.blockTurn = (v: ResolvedVariant, key: string): number =>
      Math.abs(v.geom.size.x - v.geom.size.z) < 0.05 ? (h32Utf16(`${seed}:${L.id}:turn:${key}`) % 4) * 90 : 0;
    const elev = L.elevation;
    this.elev = elev;
    this.topOf = (c: LevelCell): number => elev + c.height + 0.5;
    this.refHeights = refHeights;
    // buildings build their own shell (realize/structures/)
    this.claimed = claims;
    this.faces = faces;
    this.outsideGround = profile.foundation ? Math.min(lowestGround(L), -(L.foundation ?? 0)) : 0;

    this.emit = (
      v: ResolvedVariant,
      role: PlacementRole,
      x: number,
      y: number,
      z: number,
      rotDeg: number,
      source: Placement["source"],
      layer?: string,
    ): void => {
      const rot = (((Math.round(rotDeg / ROTATION_STEP) * ROTATION_STEP) % 360) + 360) % 360;
      const p: Placement = {
        asset: v.uuid,
        x: x + v.offset.x,
        y: y + v.offset.y,
        z: z + v.offset.z,
        rot,
        role,
        levelId: L.id,
        source,
      };
      if (layer !== undefined) p.layer = layer;
      // the piece's world turn, decided here once (every later reader takes it from `turns`)
      const cw = worldTurn(rot, orientation);
      const box = placementBox(v.geom, p.x, p.y, p.z, cw);
      placed.set(p, { name: v.name ?? palettes.availability.name(v.uuid) ?? v.uuid, geom: v.geom, box });
      turns.set(p, cw);
      ctx.stageOf.set(p, this.stage);
      growBox(levelBox, box);
      placements.push(p);
    };
    this.rebox = (p: Placement, box: Box3): void => {
      const known = placed.get(p);
      if (known) known.box = box;
      growBox(levelBox, box);
    };
  }
}

/** The lowest ground of a level (relative tiles, at most 0): its open cells and the ground under its bridges. */
function lowestGround(L: ResolvedLevel): number {
  let lowest = 0;
  for (let i = 0; i < L.bounds.w * L.bounds.h; i++)
    if (L.cells.state[i] === CELL.OPEN) lowest = Math.min(lowest, (L.cells.height[i] ?? 0) / 4);
  for (const b of L.bridges ?? []) for (const q of b.under) lowest = Math.min(lowest, q / 4);
  return lowest;
}
