/**
 * Generator 8 (`assemblies`): the level's placements of the plan's assemblies (Level.stamps naming `assembly`), set on
 * the ground as arrangement instances (ResolvedLevel.arrangements, recipe "assembly"), before the level's features,
 * furnishing and dressing, so those keep off the cells a solid placement takes.
 *
 * Each placement: the assembly expanded once from the plan's snapshots (arrange/assembly.ts); its origin on the cell
 * `at` moved by `shift`, at the cell's floor top plus `lift`, and, for a design that holds a tile, moved to the game's
 * grid (`placementOrigin`, so its tiles stand as the design laid them); its parts through the shared joint closer
 * under `jointsClosed` (arrange/joints.ts closeJoints: no joint code of its own), with the plan's measured facts for
 * pieces no committed table holds (palette/planMeasures.ts) and only the plan's snapshotted pieces to close with;
 * turned `rot`. A solid claim's covered cells (a cell counted when a quarter of it is covered) are reserved like a
 * blocking feature's; one over a road's carriageway, a stair or a link, through a wall, over a composed object's ground
 * or over another solid placement is `assembly_overlaps` (warning).
 *
 * Generator 9 (`assemblyWays`): a placement with no claim takes what its pieces take (arrange/walkCells.ts): the cells
 * nobody can stand in are reserved, the sides it closes and the low floors it lays are kept on it (`walk`, measured with
 * the pieces of what stands beside it); it overlaps a way it blocks, a wall it stands over and a design its pieces run
 * through. The claim "none" takes nothing.
 *
 * Reads: the plan's assemblies and pieces, the level's grid, its roads and links. Writes: arrangement instances,
 * reserved cells, the floors placements lay.
 */
import type { AssemblyPiece, MapPlan, Side, StampRef } from "../../contracts/plan";
import type { ResolvedArrangement, ResolvedArrangementPiece, ResolvedLink } from "../../contracts/resolved";
import { CELL, CELL_FLAG, EDGE } from "../../contracts/resolved";
import {
  closeJoints,
  expandAssembly,
  expansionHoldsTile,
  JOINT,
  libraryOf,
  noJointReport,
  placementOrigin,
  placedBox,
  planPointOf,
  toInstance,
  transform,
  type AssemblyLibrary,
  type Carried,
  type Deck,
  type Placed,
} from "../../arrange";
import { SnapshotPieces } from "../../arrange/assemblyFrame";
import { floorLayers, poseOf } from "../../arrange/jointsShape";
import { cellWalk, cellWalks, type Standing } from "../../arrange/walkCells";
import { seen, solidOf, WALK, type Solid, type WalkPiece } from "../../arrange/walkSpace";
import { OPPOSITE, SIDES, SIDE_STEP } from "../../gen/gridGeometry";
import { buildCache } from "../../util/build";
import { maxOf, minOf, pushAll } from "../../util/lists";
import { TILE_GRID_ASSUMED } from "../../util/tileGrid";
import { withPlanMeasures } from "../../palette/planMeasures";
import { generatorProfile } from "../../plan/generator";
import { isRunLink } from "../../plan/links";
import type { ArrangementRecords } from "./arrangements";
import type { FeatureWork } from "./features";
import type { ReadOnly, ResolveGrid } from "./grid";
import type { PathRecords } from "./paths";

/**
 * One library (and so one expansion of each design) per plan object within one build (util/build.ts buildCache): a
 * plan changed in place between builds is expanded as it is now.
 */
const LIBRARIES = buildCache<AssemblyLibrary>();
const libFor = (plan: MapPlan): AssemblyLibrary => LIBRARIES(plan, () => libraryOf(plan));

/** A covered cell counts when at least this share of it is under the placement's pieces (contracts AssemblyClaim). */
const COVER_SHARE = 0.25;
/** Two designs that touch, or lean a post into each other, do not run through each other (tiles, square tiles). */
const THROUGH_HEIGHT = 0.1;
const THROUGH_AREA = 0.1;

/** Places the level's assemblies. Returns the cells people walk in them and just outside them (`walkedCells`). */
export function stepAssemblies(
  work: ResolveGrid,
  features: FeatureWork,
  arrangements: ArrangementRecords,
  paths: ReadOnly<PathRecords>,
  links: readonly ResolvedLink[],
): number[] {
  const walked: number[] = [];
  if (!work.profile.assemblies) return walked;
  const plan = work.plan;
  const stamps = work.level.stamps ?? [];
  if (!stamps.some(builds)) return walked;
  const lib = libFor(plan);
  const snaps = new SnapshotPieces(lib.pieces);
  const carriageway = new Set(
    paths.roads.flatMap((r) => r.carriageway.map(([x, y]) => work.idx(x, y))).filter((i) => i >= 0),
  );
  const solid = new Map<number, string>();
  const local = (cells: ReadonlyArray<readonly [number, number]>): number[] =>
    cells.map(([x, y]) => work.idx(x, y)).filter((i) => i >= 0);
  /** Switch `assemblyWays`: the placements so far as solids where they stand, to see which run through which. */
  const laid = new Map<string, readonly Solid[]>();
  const placed: Array<{ built: ResolvedArrangement; covered: readonly number[]; here?: Standing }> = [];
  const runs = new Map(
    links
      .filter((l) => l.fromLevel === work.level.id && isRunLink(l.kind))
      .flatMap((l) => local(l.lowerCells).map((i) => [i, l.dir] as const)),
  );
  const ground = (x: number, z: number): number | null => groundOf(work, x, -z);
  const li = plan.levels.findIndex((l) => l.id === work.level.id);
  for (const [si, s] of stamps.entries()) {
    if (!builds(s)) continue;
    const id = s.assembly;
    const design = lib.assemblies.find((a) => a.id === id);
    const exp = expandAssembly(id, lib);
    // (a design that cannot be expanded is refused by validation; nothing of it is built)
    if (design === undefined || exp.problems.length > 0 || exp.pieces.length === 0) continue;
    const [dx, dz] = s.shift ?? [0, 0];
    const cell = work.idx(s.at[0], s.at[1]);
    const floor = work.featureBase(cell, s.lift ?? 0);
    // plan y grows southwards: the frame's north (+z) is minus plan y
    const origin = placementOrigin(
      [s.at[0] + 0.5 + dx, floor, -(s.at[1] + 0.5 - dz)],
      expansionHoldsTile(exp),
    ).at;
    const at: [number, number] = [origin[0], -origin[2]];
    const base = origin[1];
    const pieces = closed(exp.pieces, plan, snaps, work.profile.jointsClosed, designFloors(plan, id).decks);
    const ways = work.profile.assemblyWays;
    const claim = s.claim ?? (ways ? undefined : "solid");
    const inst = toInstance(pieces, {
      id: s.id,
      recipe: "assembly",
      anchor: { at, base, turn: s.rot },
      blocking: claim !== "none",
      seed: s.id,
    });
    const built: ResolvedArrangement = {
      ...inst,
      cells: coveredCells(pieces, at, s.rot),
      pieces: inst.pieces.map((p) => withSnapshot(p, lib.pieces)),
      assembly: id,
      ...(claim ? { claim } : {}),
    };
    if (claim === "none") {
      placed.push({ built, covered: [] });
      continue;
    }
    // what it stands over, and the floors later placements stand on, are its own: measured with nothing beside it
    const here = ways ? standing(plan, pieces, designFloors(plan, id), at, base, s.rot) : undefined;
    const alone =
      here && claim === undefined
        ? withPlanMeasures(plan, () => cellWalk(here.pieces, here.ways, ground))
        : undefined;
    const covered = local(built.cells);
    const over = overlaps(work, alone ? local(alone.blocked) : covered, covered, carriageway, solid);
    if (here) {
      pushAll(over, closes(work, alone?.walls ?? [], carriageway, runs));
      const solids = withPlanMeasures(plan, () => here.pieces.map(solidOf));
      for (const [other, theirs] of laid) if (runThrough(solids, theirs)) over.push(`stamp "${other}"`);
      laid.set(s.id, solids);
    }
    for (const f of alone?.floors ?? []) work.assemblyFloors.set(work.idx(...f.at), f.y);
    placed.push({ built, covered, ...(here ? { here: { ...here, alone } } : {}) });
    if (over.length > 0)
      work.issue(
        "warning",
        "assembly_overlaps",
        `stamp "${s.id}" (assembly "${id}") stands over ${[...new Set(over)].join(", ")}`,
        {
          path: `/levels/${li}/stamps/${si}`,
          elementId: s.id,
          cell: s.at,
          hint: "move it (at, shift) or turn it (rot) so it keeps off them",
        },
      );
    if (!ways) for (const i of covered) solid.set(i, s.id);
  }

  // where people go, measured with what stands beside each (over the level's own floor: the pieces are all there now)
  work.assemblyFloors.clear();
  const measured = placed.flatMap(({ here }) => (here ? [here] : []));
  const walks = withPlanMeasures(plan, () => cellWalks(measured, ground));
  for (const { built, covered, here } of placed) {
    const walk = here && built.claim === undefined ? walks[measured.indexOf(here)] : undefined;
    arrangements.attachAssembly(walk ? { ...built, walk } : built);
    const cells = walk ? local(walk.blocked) : covered;
    const own = new Set(covered);
    for (const i of cells) if (own.has(i) || !work.assemblyCells.has(i)) work.assemblyCells.set(i, built.id);
    features.reserve(cells);
    for (const f of walk?.floors ?? []) work.assemblyFloors.set(work.idx(...f.at), f.y);
    if (walk) pushAll(walked, local(walkedCells(walk, built.cells)));
  }
  return walked;
}

/** The covered cells people can stand in, and the cells beside them they come from: a way in is kept clear. */
function walkedCells(
  walk: NonNullable<ResolvedArrangement["walk"]>,
  covered: ReadonlyArray<readonly [number, number]>,
): Array<[number, number]> {
  const beside = (x: number, y: number, side: Side): [number, number] => [
    x + SIDE_STEP[side][0],
    y + SIDE_STEP[side][1],
  ];
  const blocked = new Set(walk.blocked.map(String));
  const shut = new Set(
    walk.walls.flatMap(({ at: [x, y], side }) => [
      `${x},${y}:${side}`,
      `${String(beside(x, y, side))}:${OPPOSITE[side]}`,
    ]),
  );
  return covered.flatMap(([x, y]) =>
    blocked.has(`${x},${y}`)
      ? []
      : [
          [x, y] as [number, number],
          ...SIDES.filter((s) => !shut.has(`${x},${y}:${s}`)).map((s) => beside(x, y, s)),
        ],
  );
}

/**
 * A design alone, as a placement would lay it at the frame's origin before its turn (on the ground at y 0, which is on
 * the game's grid): its expansion through the shared joint closer, in its own frame (x east, y up, z north). Null when
 * the plan has no such design or it cannot be expanded (validation refuses it).
 */
export function designPieces(plan: MapPlan, id: string): Placed[] | null {
  const lib = libFor(plan);
  const design = lib.assemblies.find((a) => a.id === id);
  const exp = expandAssembly(id, lib);
  if (design === undefined || exp.problems.length > 0) return null;
  const snaps = new SnapshotPieces(lib.pieces);
  return closed(exp.pieces, plan, snaps, generatorProfile(plan).jointsClosed, designFloors(plan, id).decks);
}

/** The floors and ways a design states, with those of the designs it uses (switch `assemblyWalk`: its own floors alone). */
export function designFloors(plan: MapPlan, id: string): Carried {
  const { decks, ways } = expandAssembly(id, libFor(plan));
  const own = plan.assemblies?.find((a) => a.id === id)?.decks?.length ?? 0;
  return generatorProfile(plan).assemblyWalk ? { decks, ways } : { decks: decks.slice(0, own), ways: [] };
}

/**
 * The expansion's parts through the shared joint closer (`jointsClosed`): its pieces by group, what stands on its
 * ground (y = 0) or on a declared deck carried there, a joint piece's depth hidden in a deck's layer or the pieces' own
 * solid, closing with the plan's snapshotted pieces only.
 */
function closed(
  pieces: readonly Placed[],
  plan: MapPlan,
  snaps: SnapshotPieces,
  jointsClosed: boolean,
  decks: readonly Deck[],
): Placed[] {
  if (!jointsClosed) return [...pieces];
  const byPath = new Map<string, Placed[]>();
  for (const p of pieces) {
    const k = p.group?.path ?? "";
    const list = byPath.get(k) ?? [];
    list.push(p);
    byPath.set(k, list);
  }
  const parts = [...byPath.values()];
  const table = plan.pieces ?? {};
  const pieceFor = (asset: string): ReturnType<SnapshotPieces["piece"]> | null => {
    const snap = table[asset.toLowerCase()];
    return snap ? snaps.piece(snap) : null;
  };
  const pool = Object.values(table)
    .filter((p) => p.kind === "prop")
    .map((p) => snaps.piece(p));
  const floors = [
    { y: 0, polygon: [] as Array<readonly [number, number]> },
    ...decks.map((d) => ({ y: d.y, polygon: [...d.corners] })),
  ];
  const meet = JOINT.touch + JOINT.reading;
  return withPlanMeasures(plan, () =>
    closeJoints(
      parts,
      pieceFor,
      noJointReport(),
      (_x, _z, y) => floors.some((f) => Math.abs(y - f.y) <= meet),
      [],
      floorLayers(floors.slice(1), parts),
      pool,
      TILE_GRID_ASSUMED.sameOverlapFlickers,
      undefined,
      TILE_GRID_ASSUMED.sharedPlaneFlickers,
      [],
      // (the expander lays its sections on their measured extents with the joint overlap: where they stand is meant)
      "measure",
    ).flat(),
  );
}

/** A piece of an assembly with the geometry its snapshot stores (realize places it from this, no palette). */
function withSnapshot(
  p: ResolvedArrangementPiece,
  table: Readonly<Record<string, AssemblyPiece>>,
): ResolvedArrangementPiece {
  const s = table[p.asset.toLowerCase()];
  if (!s) return p;
  return {
    ...p,
    palette: "",
    role: "",
    snapshot: {
      name: s.name,
      kind: s.kind,
      size: { ...s.size },
      originAt: s.originAt,
      boundsCenter: { ...s.boundsCenter },
      ...(s.visible ? { visible: { min: { ...s.visible.min }, max: { ...s.visible.max } } } : {}),
    },
  };
}

/** The plan cells a quarter or more of which the pieces' turned footprints cover, ascending by row then column. */
function coveredCells(
  pieces: readonly Placed[],
  at: readonly [number, number],
  turn: number,
): Array<[number, number]> {
  // the share of each cell's sample points (eight by eight) any piece's footprint covers
  const step = 0.125;
  const n = 1 / step;
  const hit = new Map<string, Set<string>>();
  for (const p of pieces) {
    const b = placedBox(p);
    for (let x = b.min.x + step / 2; x < b.max.x; x += step)
      for (let z = b.min.z + step / 2; z < b.max.z; z += step) {
        const [px, py] = planPointOf(at, turn, x, z);
        const cx = Math.floor(px);
        const cy = Math.floor(py);
        const key = `${cx},${cy}`;
        const sub = `${Math.floor((px - cx) * n)},${Math.floor((py - cy) * n)}`;
        const set = hit.get(key) ?? new Set<string>();
        set.add(sub);
        hit.set(key, set);
      }
  }
  return [...hit.entries()]
    .filter(([, s]) => s.size >= COVER_SHARE * n * n)
    .map(([k]) => k.split(",").map(Number) as [number, number])
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

/** A placed design as the walk reads it: its pieces and ways where they stand, x east and z north (minus plan y). */
function standing(
  plan: MapPlan,
  pieces: readonly Placed[],
  carries: Carried,
  at: readonly [number, number],
  base: number,
  turn: number,
): { pieces: WalkPiece[]; ways: Carried["ways"] } {
  const own = pieces.map((p, k) => (k === 0 ? { ...p, carries } : p));
  const moved = transform(own, { turn, dx: at[0], dy: base, dz: -at[1] });
  return {
    pieces: moved.map((p) => ({
      pose: poseOf(p),
      name: plan.pieces?.[p.piece.variant.uuid.toLowerCase()]?.name ?? "",
    })),
    ways: moved[0]?.carries?.ways ?? [],
  };
}

/** The floor of the plan under a point (cells), what earlier placements laid there included; null where none is. */
function groundOf(work: ResolveGrid, x: number, y: number): number | null {
  const i = work.idx(Math.floor(x), Math.floor(y));
  const floor =
    i >= 0 && work.state[i] === CELL.OPEN && ((work.flags[i] as number) & CELL_FLAG.NO_FLOOR) === 0;
  return floor ? work.featureBase(i, 0) : null;
}

/** Do two placed designs run through each other: more than `THROUGH_AREA` over the ground where pieces of both are? */
function runThrough(a: readonly Solid[], b: readonly Solid[]): boolean {
  const step = WALK.grid;
  const spots = new Set<string>();
  const reach = (s: Solid): number =>
    Math.hypot(Math.max(-s.min[0], s.max[0]), Math.max(-s.min[1], s.max[1]));
  // (only the pieces over the ground both designs reach)
  const shared = (["x", "z"] as const).map((k) => ({
    k,
    lo: maxOf([a, b].map((l) => minOf(l.map((s) => s[k] - reach(s))))),
    hi: minOf([a, b].map((l) => maxOf(l.map((s) => s[k] + reach(s))))),
  }));
  const near = (s: Solid): boolean =>
    shared.every(({ k, lo, hi }) => s[k] + reach(s) > lo && s[k] - reach(s) < hi);
  const others = b.filter(near);
  for (const p of a.filter(near))
    for (const q of others) {
      if (Math.min(p.hi, q.hi) - Math.max(p.lo, q.lo) <= THROUGH_HEIGHT) continue;
      const [rp, rq] = [reach(p), reach(q)];
      // (the middles of the lattice's squares: pieces that only touch share an edge, not a middle)
      const from = (k: "x" | "z"): number => (Math.floor(Math.max(p[k] - rp, q[k] - rq) / step) + 0.5) * step;
      const to = (k: "x" | "z"): number => Math.min(p[k] + rp, q[k] + rq);
      for (let x = from("x"); x <= to("x"); x += step)
        for (let z = from("z"); z <= to("z"); z += step)
          if (seen(p, x, z).away === 0 && seen(q, x, z).away === 0) spots.add(`${x},${z}`);
      if (spots.size * step * step > THROUGH_AREA) return true;
    }
  return false;
}

const ON_ROAD = "a road's carriageway";
const ON_STAIR = "a stair or a link";

/**
 * What a placement stands over that it must keep off (assembly_overlaps), in words: a road, a stair, a link, an object
 * or another solid placement under the cells it `blocks`, a wall anywhere under it (`covered`). In the order of its
 * cells, one after another: the words are in the frozen builds of generator 8 (where it blocks all it covers).
 */
function overlaps(
  work: ResolveGrid,
  blocks: readonly number[],
  covered: readonly number[],
  carriageway: ReadonlySet<number>,
  solid: ReadonlyMap<number, string>,
): string[] {
  const found = new Set<string>();
  const own = new Set(covered);
  const blocked = new Set(blocks);
  for (const i of new Set([...covered, ...blocks])) {
    if (blocked.has(i)) {
      const flags = work.flags[i] as number;
      if (carriageway.has(i)) found.add(ON_ROAD);
      if ((flags & (CELL_FLAG.STEPS | CELL_FLAG.LINK)) !== 0) found.add(ON_STAIR);
      if (work.holdsObjects && work.objectAt(i) !== null)
        found.add(`composed object "${work.objectAt(i) ?? ""}"`);
      const other = solid.get(i);
      if (other !== undefined) found.add(`stamp "${other}"`);
    }
    if (!own.has(i)) continue;
    // a wall between two of its own cells: it stands through a wall
    const [x, y] = work.cellXY(i);
    for (const side of ["E", "S"] as const) {
      const j = side === "E" ? work.idx(x + 1, y) : work.idx(x, y + 1);
      if (own.has(j) && work.edgeKindAt(x, y, side) === EDGE.WALL) found.add("a wall");
    }
  }
  return [...found];
}

/**
 * The same words for the sides a placement closes, where people on a road or a stair go across them: between two cells
 * of the road, or up and down a flight or a link's run (`runs`: its cells and the way it climbs). A rail along one
 * closes sides too, and stops nobody on it.
 */
function closes(
  work: ResolveGrid,
  walls: NonNullable<ResolvedArrangement["walk"]>["walls"],
  carriageway: ReadonlySet<number>,
  runs: ReadonlyMap<number, Side>,
): string[] {
  const climbs = (i: number, side: Side): boolean => {
    if (i < 0) return false;
    const [x, y] = work.cellXY(i);
    const along = [side, OPPOSITE[side]];
    const run = runs.get(i);
    if (run !== undefined) return along.includes(run);
    const steps = ((work.flags[i] as number) & CELL_FLAG.STEPS) !== 0;
    return steps && along.some((s) => work.edgeKindAt(x, y, s) === EDGE.STAIR);
  };
  return walls.flatMap(({ at: [x, y], side }) => {
    const [i, j] = [work.idx(x, y), work.idx(x + SIDE_STEP[side][0], y + SIDE_STEP[side][1])];
    return [
      ...(carriageway.has(i) && carriageway.has(j) ? [ON_ROAD] : []),
      ...(climbs(i, side) || climbs(j, side) ? [ON_STAIR] : []),
    ];
  });
}

/** A placement this build places: of one of the plan's assemblies (an imported slab's stays reserved). */
const builds = (s: StampRef): s is StampRef & { assembly: string } =>
  s.assembly !== undefined && s.stampId === undefined;
