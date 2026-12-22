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
 * Reads: the plan's assemblies and pieces, the level's grid, its roads. Writes: arrangement instances, reserved cells.
 */
import type { AssemblyPiece, MapPlan, StampRef } from "../../contracts/plan";
import type { ResolvedArrangement, ResolvedArrangementPiece } from "../../contracts/resolved";
import { CELL_FLAG, EDGE } from "../../contracts/resolved";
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
  type AssemblyLibrary,
  type Carried,
  type Deck,
  type Placed,
} from "../../arrange";
import { SnapshotPieces } from "../../arrange/assemblyFrame";
import { floorLayers } from "../../arrange/jointsShape";
import { buildCache } from "../../util/build";
import { TILE_GRID_ASSUMED } from "../../util/tileGrid";
import { withPlanMeasures } from "../../palette/planMeasures";
import { generatorProfile } from "../../plan/generator";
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

export function stepAssemblies(
  work: ResolveGrid,
  features: FeatureWork,
  arrangements: ArrangementRecords,
  paths: ReadOnly<PathRecords>,
): void {
  if (!work.profile.assemblies) return;
  const plan = work.plan;
  const stamps = work.level.stamps ?? [];
  if (!stamps.some(builds)) return;
  const lib = libFor(plan);
  const snaps = new SnapshotPieces(lib.pieces);
  const carriageway = new Set(
    paths.roads.flatMap((r) => r.carriageway.map(([x, y]) => work.idx(x, y))).filter((i) => i >= 0),
  );
  const solid = new Map<number, string>();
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
    const claim = s.claim ?? "solid";
    const inst = toInstance(pieces, {
      id: s.id,
      recipe: "assembly",
      anchor: { at, base, turn: s.rot },
      blocking: claim === "solid",
      seed: s.id,
    });
    const built: ResolvedArrangement = {
      ...inst,
      cells: coveredCells(pieces, at, s.rot),
      pieces: inst.pieces.map((p) => withSnapshot(p, lib.pieces)),
      assembly: id,
      claim,
    };
    arrangements.attachAssembly(built);
    if (claim !== "solid") continue;
    const cells = built.cells.map(([x, y]) => work.idx(x, y)).filter((i) => i >= 0);
    const over = overlaps(work, cells, carriageway, solid);
    if (over.length > 0)
      work.issue(
        "warning",
        "assembly_overlaps",
        `stamp "${s.id}" (assembly "${id}") stands over ${over.join(", ")}`,
        {
          path: `/levels/${li}/stamps/${si}`,
          elementId: s.id,
          cell: s.at,
          hint: "move it (at, shift) or turn it (rot) so it keeps off them",
        },
      );
    for (const i of cells) {
      solid.set(i, s.id);
      work.assemblyCells.set(i, s.id);
    }
    features.reserve(cells);
  }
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

/** What a solid placement's cells stand over that it must keep off (assembly_overlaps), in words. */
function overlaps(
  work: ResolveGrid,
  cells: readonly number[],
  carriageway: ReadonlySet<number>,
  solid: ReadonlyMap<number, string>,
): string[] {
  const found = new Set<string>();
  const own = new Set(cells);
  for (const i of cells) {
    const flags = work.flags[i] as number;
    if (carriageway.has(i)) found.add("a road's carriageway");
    if ((flags & (CELL_FLAG.STEPS | CELL_FLAG.LINK)) !== 0) found.add("a stair or a link");
    if (work.holdsObjects && work.objectAt(i) !== null)
      found.add(`composed object "${work.objectAt(i) ?? ""}"`);
    const other = solid.get(i);
    if (other !== undefined) found.add(`stamp "${other}"`);
    // a wall between two of its own cells: it stands through a wall
    const [x, y] = work.cellXY(i);
    for (const side of ["E", "S"] as const) {
      const j = side === "E" ? work.idx(x + 1, y) : work.idx(x, y + 1);
      if (own.has(j) && work.edgeKindAt(x, y, side) === EDGE.WALL) found.add("a wall");
    }
  }
  return [...found];
}

/** A placement this build places: of one of the plan's assemblies (an imported slab's stays reserved). */
const builds = (s: StampRef): s is StampRef & { assembly: string } =>
  s.assembly !== undefined && s.stampId === undefined;
