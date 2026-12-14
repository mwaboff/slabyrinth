/**
 * Level-link arithmetic (architecture §2.6) and the entry level the links are walked from. Pure and
 * resolver-independent, so validation can check link consistency (rise, computed arrival) and WP2's resolver can
 * reuse the exact same footprints.
 */
import { BUILD_CONSTANTS } from "../contracts/plan";
import type { LevelLink, LinkKind, MapPlan, Side, Vec2 } from "../contracts/plan";
import type { ResolvedLink } from "../contracts/resolved";
import { buildTable } from "../util/build";
import { pushAll } from "../util/lists";

/**
 * What each link kind IS, as data: one row per kind of the plan's LINK_KINDS, read by the geometry below, validation,
 * the resolver's link pass and the playability walk instead of kind names. A new kind gets one row here.
 */
export interface LinkKindInfo {
  /**
   * The cells it takes: a straight run toward `dir`, one cell per stairRisePerCell of rise and `width` wide (stairs,
   * a ramp: the arrival is past its end); a 2×2 square (a spiral stair); one cell (the rest: the arrival is above it).
   */
  footprint: "run" | "square" | "cell";
  /**
   * What its arrival must be on the upper level: open floor (a run, a hatch you climb out of), an open cell (a ladder
   * or a spiral stair comes up through a stairwell), or nothing (a pit drop only lands below).
   */
  arrival: "floor" | "open" | "none";
  /**
   * What it cuts in the upper level's floor above its lower cells: a stairwell (the climb comes up through it), a hole
   * (a pit), or nothing (a trapdoor is a hatch in a floor that stays).
   */
  cuts: "stairwell" | "hole" | null;
  /** Can be climbed from the lower level to the upper (a pit drop only goes down). */
  climbsUp: boolean;
  /**
   * Its upper end is a hatch: the upper level has no approach to keep clear, and climbing up through it from below
   * needs something to climb (the playability check suggests a ladder).
   */
  hatch: boolean;
}

const row = (info: Partial<LinkKindInfo>): LinkKindInfo => ({
  footprint: "cell",
  arrival: "open",
  cuts: "stairwell",
  climbsUp: true,
  hatch: false,
  ...info,
});

export const LINK_KIND_INFO: Readonly<Record<LinkKind, LinkKindInfo>> = {
  stairs: row({ footprint: "run", arrival: "floor" }),
  spiral_stairs: row({ footprint: "square" }),
  ladder: row({}),
  ramp: row({ footprint: "run", arrival: "floor" }),
  trapdoor: row({ arrival: "floor", cuts: null, hatch: true }),
  pit_drop: row({ arrival: "none", cuts: "hole", climbsUp: false }),
};

/** What a link of this kind is (LINK_KIND_INFO). */
export function linkKindInfo(kind: LinkKind): LinkKindInfo {
  return LINK_KIND_INFO[kind];
}

/** Does a link of this kind climb along a run of cells (stairs, a ramp), not stand in one place? */
export function isRunLink(kind: LinkKind): boolean {
  return LINK_KIND_INFO[kind].footprint === "run";
}

/**
 * Entry level id: plan.entryLevel, else the level with the smallest |elevation| (ties: plan order). The one rule: the
 * playability walk and verify's reachability ask it (verify of a plan-less build passes the resolved levels).
 */
export function entryLevelId(plan: {
  readonly entryLevel?: string | undefined;
  readonly levels: readonly { readonly id: string; readonly elevation: number }[];
}): string | undefined {
  if (plan.entryLevel && plan.levels.some((l) => l.id === plan.entryLevel)) return plan.entryLevel;
  let best: { id: string; e: number } | undefined;
  for (const l of plan.levels)
    if (!best || Math.abs(l.elevation) < best.e) best = { id: l.id, e: Math.abs(l.elevation) };
  return best?.id;
}

/** Unit step per side in plan space (y grows south). */
export const SIDE_STEP: Record<Side, Vec2> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

export interface LinkGeometry {
  /** elevation(to) − elevation(from); must be > 0. */
  rise: number;
  /** Run length in cells (stairs/ramp: ceil(rise / stairRisePerCell); others 1, spiral 2). */
  length: number;
  /** Cells occupied on the LOWER level (from.level). */
  lowerCells: Vec2[];
  /** Cells on the UPPER level vertically above the lower footprint (stairwell / hole / hatch). */
  upperCells: Vec2[];
  /** Computed `to.at`: first cell of the arrival footprint on the upper level. */
  arrival: Vec2;
  /** All arrival cells on the upper level (width-wide for stairs/ramp, 2×2 for spiral stairs). */
  arrivalCells: Vec2[];
}

/**
 * The exact shape of a link a stage of the build generated (design 09 §2.1: a building's stair or ladder between its
 * storeys, its rise the building's own floor-to-floor height, not its levels' elevations), for the links of the plan
 * copy that build resolves. `linkGeometry` answers with it, so every reader of a link's cells (the resolver's link pass,
 * the cells kept clear, the furnisher's keep-out, caves) agrees with the stage. Empty until a stage registers one.
 */
const LINK_SHAPES = buildTable<LevelLink, LinkGeometry>("a generated link's shape");

/** Registers the shape of a link a stage generated, for the rest of the build (`LINK_SHAPES`). */
export function registerLinkShape(link: LevelLink, shape: LinkGeometry): void {
  LINK_SHAPES.set(link, shape);
}

/**
 * Computes the footprint of a link given the two level elevations (a link whose shape a stage registered: that shape,
 * `registerLinkShape`).
 *  - stairs/ramp: lower cells = from.at + k·dir (k = 0..L−1), `width` wide (extends east for N/S runs, south for
 *    E/W runs); arrival = from.at + L·dir.
 *  - spiral_stairs: 2×2 at from.at; arrival is the same footprint.
 *  - ladder, trapdoor, pit_drop: one cell; arrival is the same cell.
 */
export function linkGeometry(link: LevelLink, fromElevation: number, toElevation: number): LinkGeometry {
  const shape = LINK_SHAPES.get(link);
  if (shape !== undefined)
    return {
      ...shape,
      lowerCells: shape.lowerCells.slice(),
      upperCells: shape.upperCells.slice(),
      arrivalCells: shape.arrivalCells.slice(),
    };
  const rise = toElevation - fromElevation;
  const [fx, fy] = link.from.at;
  const width = link.width ?? 1;
  const { footprint } = LINK_KIND_INFO[link.kind];
  if (footprint === "run") {
    const dir = link.dir ?? "N";
    const [sx, sy] = SIDE_STEP[dir];
    const across: Vec2 = dir === "N" || dir === "S" ? [1, 0] : [0, 1];
    const length = Math.max(1, Math.ceil(rise / BUILD_CONSTANTS.stairRisePerCell));
    const strip = (x: number, y: number): Vec2[] =>
      Array.from({ length: width }, (_, w): Vec2 => [x + across[0] * w, y + across[1] * w]);
    const lowerCells: Vec2[] = [];
    for (let k = 0; k < length; k++) pushAll(lowerCells, strip(fx + sx * k, fy + sy * k));
    const arrival: Vec2 = [fx + sx * length, fy + sy * length];
    return {
      rise,
      length,
      lowerCells,
      upperCells: lowerCells.slice(),
      arrival,
      arrivalCells: strip(arrival[0], arrival[1]),
    };
  }
  if (footprint === "square") {
    const cells: Vec2[] = [
      [fx, fy],
      [fx + 1, fy],
      [fx, fy + 1],
      [fx + 1, fy + 1],
    ];
    return {
      rise,
      length: 2,
      lowerCells: cells,
      upperCells: cells.slice(),
      arrival: [fx, fy],
      arrivalCells: cells.slice(),
    };
  }
  const cell: Vec2 = [fx, fy];
  return { rise, length: 1, lowerCells: [cell], upperCells: [cell], arrival: cell, arrivalCells: [cell] };
}

/**
 * The cells where people step on and off a level's links, on that level (what the playability walk takes as the way
 * on and off, resolve/playability.ts): a flight of stairs or a ramp, the strip before its first step where it starts
 * and the arrival strip beyond its last where it ends; a ladder or a spiral stair, the cells round its opening where it
 * comes up. Where a ladder or a spiral stair starts, its own cells are flagged LINK (and a room counts the cells beside
 * them as ways in); a hatch has no landing above, a drop none at all.
 */
export function linkLandingsOnLevel(plan: Pick<MapPlan, "levels" | "links">, levelId: string): Vec2[] {
  const out: Vec2[] = [];
  for (const link of plan.links) {
    const info = LINK_KIND_INFO[link.kind];
    const lo = plan.levels.find((l) => l.id === link.from.level);
    const up = plan.levels.find((l) => l.id === link.to.level);
    if (!lo || !up) continue;
    const geo = linkGeometry(link, lo.elevation, up.elevation);
    if (info.footprint === "run") {
      if (lo.id === levelId) {
        const [sx, sy] = SIDE_STEP[link.dir ?? "N"];
        const first = geo.lowerCells.slice(0, link.width ?? 1);
        pushAll(
          out,
          first.map((c): Vec2 => [c[0] - sx, c[1] - sy]),
        );
      }
      if (up.id === levelId) pushAll(out, geo.arrivalCells);
    } else if (up.id === levelId && !info.hatch && info.arrival !== "none") {
      const own = new Set(geo.upperCells.map((c) => `${c[0]},${c[1]}`));
      for (const [x, y] of geo.upperCells)
        for (const [dx, dy] of Object.values(SIDE_STEP))
          if (!own.has(`${x + dx},${y + dy}`) && !out.some((c) => c[0] === x + dx && c[1] === y + dy))
            out.push([x + dx, y + dy]);
    }
  }
  return out;
}

/**
 * Every cell a level's links occupy on that level, from `linkGeometry`: the lower run of the links that start here, and
 * the stairwell above it plus the arrival cells of the links that end here. A run climbs from its LOWER end, so the
 * cells are right whichever end of the link this level holds, and the run is as long as the rise needs (not a fixed
 * guess). Anything that must keep clear of a stair or ladder (floor shaping, ragged outlines, room steps) asks here.
 */
export function linkCellsOnLevel(plan: Pick<MapPlan, "levels" | "links">, levelId: string): Vec2[] {
  const out: Vec2[] = [];
  for (const link of plan.links) {
    const lo = plan.levels.find((l) => l.id === link.from.level);
    const up = plan.levels.find((l) => l.id === link.to.level);
    if (!lo || !up) continue;
    const geo = linkGeometry(link, lo.elevation, up.elevation);
    if (lo.id === levelId) pushAll(out, geo.lowerCells);
    if (up.id === levelId) pushAll(out, geo.upperCells, geo.arrivalCells);
  }
  return out;
}

/**
 * The cells a resolved link (its cells laid out) occupies on a level: its run on the level it starts from (the lower,
 * `fromLevel`), its stairwell and arrival on the level it ends on (`toLevel`), none elsewhere. The resolved form of
 * `linkCellsOnLevel`, for readers of a resolved plan.
 */
export function resolvedLinkCells(
  link: Pick<ResolvedLink, "fromLevel" | "toLevel" | "lowerCells" | "upperCells" | "arrival">,
  levelId: string,
): Vec2[] {
  const out: Vec2[] = [];
  if (link.fromLevel === levelId) pushAll(out, link.lowerCells);
  if (link.toLevel === levelId) pushAll(out, link.upperCells, [link.arrival]);
  return out;
}
