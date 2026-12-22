/**
 * The assembly expander (generator 8, switch `assemblies`): an assembly of the plan (MapPlan.assemblies) expanded into
 * placed pieces in its own frame (x east, y up, z north, tiles; the origin on the ground at the middle of its
 * footprint; its front to the south), from the plan's piece snapshots only (MapPlan.pieces), so the build never reads
 * a catalog. Pure and deterministic: every placement of an assembly builds the same pieces.
 *
 * Its parts, each an operator over the parts inside it (contracts/plan.ts AssemblyPart):
 *   piece   one piece at `at`, turned `turn`;
 *   run, stack, grid, ring   copies (arrange/assemblyCopies.ts, with their end rules);
 *   mirror  the parts and a copy reflected across a line, each piece turned to point the reflected way (a piece
 *           cannot be mirror-imaged): its `pieceAxis` (default: the mirror's axis) is the one reflected;
 *   group   the parts turned about the group's origin and moved to `at`;
 *   use     another assembly of the plan, turned and moved like a group (nesting at most PLAN_LIMITS.assemblyDepth
 *           deep, no cycles);
 *   along   one piece end to end along a path (arrange/assemblyAlong.ts);
 *   revolve a round surface of one prop, rings course on course (arrange/assemblyRevolve.ts; switch `shapeHelpers`);
 *   loft    a closed outline built up in courses (arrange/assemblyLoft.ts; switch `shapeHelpers`).
 *
 * Every piece carries the group of the part that laid it (its path and role, for the joint closer and the checks):
 * the innermost operator over it, or a piece part's own when it states a role; the role written, else the operator's
 * default (a revolve, a loft, a closed ring or a stack with a height: surface; an along or a run with a length: member;
 * a grid: rests; anything else: part). `detail` puts a part's pieces in the budget's finest tier.
 *
 * Tiles (the design's §1.7): a tile turned off a quarter turn, by its own turn or by an operator's, refuses the part
 * that turned it (`assembly_invalid`, the part named and the fix); every part's tiles are put on the game's grid by
 * one vector for the part (its props with them), a tile still off it alone, and every move is logged. A placement of
 * an assembly that holds a tile has its origin put on the grid first (`placementOrigin`), so its tiles stand as here.
 */
import type {
  Assembly,
  AssemblyLoft,
  AssemblyMirror,
  AssemblyPart,
  AssemblyPiece,
  AssemblyRevolve,
  AssemblyRing,
  KitSnapshot,
  MapPlan,
  PlanIssue,
  Tiles3,
} from "../contracts/plan";
import { PLAN_LIMITS } from "../contracts/plan";
import { generatorProfile } from "../plan/generator";
import { withPlanMeasures } from "../palette/planMeasures";
import { snapTile, tileGridBelow, TILE_GRID_ASSUMED, TILE_STEP_ACROSS, TILE_STEP_UP } from "../util/tileGrid";
import { alongPieces, type AlongWay } from "./assemblyAlong";
import { openJoints, type OpenJoint } from "./shellSeams";
import { loftPieces } from "./assemblyLoft";
import { revolvePieces, type ShellContext } from "./assemblyRevolve";
import {
  gridCopies,
  ringCopies,
  ringTurns,
  runCopies,
  stackCopies,
  type CopyContext,
} from "./assemblyCopies";
import {
  holdsTile,
  isTile,
  turnedTile,
  num,
  on15,
  onGrid,
  onQuarter,
  SnapshotPieces,
  type ExpandLog,
} from "./assemblyFrame";
import { pushAll } from "../util/lists";
import { bodyPieces, HALF } from "./assemblyBody";
import { turnAbout, type V3 } from "./curve";
import {
  bounds,
  snapYaw,
  type ArrangePiece,
  type Carried,
  type Deck,
  type GroupRole,
  type PieceGroup,
  type Placed,
} from "./piece";
import { carriedBy, transform } from "./transform";

export type { AssemblyProblem, ExpandLog, TileMove } from "./assemblyFrame";

/**
 * What an expansion reads: the plan's assemblies (for `use`) and its piece snapshots; whether its generator builds the
 * shape helpers (`shapeHelpers`: absent, it does), and the flicker assumptions the helpers keep to (util/tileGrid.ts
 * TILE_GRID_ASSUMED by default; a test may give either answer).
 */
export interface AssemblyLibrary {
  readonly assemblies: readonly Assembly[];
  readonly pieces: Readonly<Record<string, AssemblyPiece>>;
  /** The plan's kit facts (MapPlan.kits): with `pieces`, what the expander knows of pieces no table holds. */
  readonly kits?: Readonly<Record<string, KitSnapshot>>;
  readonly shapeHelpers?: boolean;
  /** Whether its generator chains lines at any slope (switch `slopeLines`; absent, it does). */
  readonly slopeLines?: boolean;
  /** Whether its generator builds a `sweep` (switch `roundBodies`; absent, it does). */
  readonly roundBodies?: boolean;
  /** Whether a sweep's cuts and floors are built (switch `bodyOpenings`; absent, they are). */
  readonly bodyOpenings?: boolean;
  /** Whether a part of more than half the pieces a design may have is told of (switch `crowdingNamed`; absent, it is). */
  readonly crowdingNamed?: boolean;
  readonly flickers?: { readonly sameOverlap: boolean; readonly sharedPlane: boolean };
}

/** The library of a plan. */
export const libraryOf = (
  plan: Pick<MapPlan, "assemblies" | "pieces" | "kits" | "generator">,
): AssemblyLibrary => ({
  assemblies: plan.assemblies ?? [],
  pieces: plan.pieces ?? {},
  kits: plan.kits ?? {},
  shapeHelpers: generatorProfile(plan).shapeHelpers,
  slopeLines: generatorProfile(plan).slopeLines,
  roundBodies: generatorProfile(plan).roundBodies,
  bodyOpenings: generatorProfile(plan).bodyOpenings,
  crowdingNamed: generatorProfile(plan).crowdingNamed,
});

/**
 * An assembly expanded: its pieces in its own frame, its floors and ways with those of the designs it uses, and what the
 * expander refused, changed and moved.
 */
export interface AssemblyExpansion extends ExpandLog, Carried {
  readonly pieces: readonly Placed[];
}

/** An expansion with the deepest chain of designs it nests (itself first), for the nesting limit. */
interface Expanded extends AssemblyExpansion {
  readonly deepest: readonly string[];
}

/**
 * The expansions of one library, each design expanded once (a `use` reads the design's own expansion, never expands it
 * again), and the designs being expanded now (a `use` of one of them is a cycle).
 */
interface Memo {
  readonly done: Map<string, Expanded>;
  readonly busy: string[];
  readonly snaps: SnapshotPieces;
}
const MEMOS = new WeakMap<AssemblyLibrary, Memo>();

/** The expansion's state: the library, its memo, the log, and whether the piece budget is spent. */
interface Run {
  readonly lib: AssemblyLibrary;
  readonly memo: Memo;
  readonly snaps: SnapshotPieces;
  readonly log: ExpandLog;
  /** The assembly being expanded (names every seed, so placements of it build alike). */
  readonly root: string;
  /** The deepest chain of designs its `use`s reach (itself first). */
  deepest: readonly string[];
  /** Past PLAN_LIMITS.piecesPerAssembly somewhere: refused, nothing more is expanded. */
  over: boolean;
}

/** Where a part is: its assembly, its pointer, and its group path. */
interface Where {
  readonly assembly: Assembly;
  /** JSON pointer of the part within its assembly. */
  readonly pointer: string;
  /** The group path: the pointer, below the `use` parts that led here. */
  readonly path: string;
  /** Under a part marked `detail`. */
  readonly detail: boolean;
  /** A ring about a level line carries this part's path round (`ringAboutLevel`). */
  readonly carried?: NonNullable<AlongWay["carried"]>;
}

/** The part as notes and problems name it. */
const labelOf = (part: AssemblyPart, w: Where): string =>
  `part ${part.id !== undefined ? `"${part.id}"` : w.pointer}`;

const CAP = PLAN_LIMITS.piecesPerAssembly;

/**
 * Expands the plan assembly `id` (a missing one: no pieces and a problem). Each design of a library is expanded once
 * (memoised by the library object); a design it uses is read from that design's own expansion, and its problems are
 * listed with it. No list of pieces grows past PLAN_LIMITS.piecesPerAssembly by more than one part's own pieces: the
 * expansion stops there and refuses the part.
 */
export function expandAssembly(id: string, lib: AssemblyLibrary): AssemblyExpansion {
  // (the plan's own measured facts answer for its snapshotted pieces wherever an expansion runs: a build, its
  // validation, the write tool's result; palette/planMeasures.ts, after the committed tables)
  return withPlanMeasures({ pieces: lib.pieces, kits: lib.kits ?? {} }, () => expanded(id, lib));
}

function expanded(id: string, lib: AssemblyLibrary): Expanded {
  let memo = MEMOS.get(lib);
  if (memo === undefined) {
    memo = { done: new Map(), busy: [], snaps: new SnapshotPieces(lib.pieces) };
    MEMOS.set(lib, memo);
  }
  const had = memo.done.get(id);
  if (had !== undefined) return had;
  const run: Run = {
    lib,
    memo,
    snaps: memo.snaps,
    log: { problems: [], notes: [], moves: [] },
    root: id,
    deepest: [id],
    over: false,
  };
  const assembly = lib.assemblies.find((a) => a.id === id);
  if (assembly === undefined) {
    run.log.problems.push({
      assembly: id,
      path: "",
      message: `no assembly "${id}"`,
      hint: "name one of the plan's assemblies",
    });
    return { ...run.log, pieces: [], decks: [], ways: [], deepest: [id] };
  }
  memo.busy.push(id);
  checkWritten(assembly, run);
  const pieces = partsOf(assembly.parts, { assembly, pointer: "", path: "", detail: false }, run, true);
  memo.busy.pop();
  const result: Expanded = {
    ...run.log,
    pieces: run.log.problems.length > 0 ? [] : pieces.map(putDown),
    decks: [
      ...(assembly.decks ?? []).map(({ x0, z0, x1, z1, y }): Deck => ({
        corners: [
          [x0, z0],
          [x1, z0],
          [x1, z1],
          [x0, z1],
        ],
        y,
      })),
      ...pieces.flatMap((p) => p.carries?.decks ?? []),
    ],
    ways: [...(assembly.ways ?? []), ...pieces.flatMap((p) => p.carries?.ways ?? [])],
    deepest: run.deepest,
  };
  memo.done.set(id, result);
  return result;
}

/** A piece without what it carried (it is the design's now). */
function putDown(p: Placed): Placed {
  if (!p.carries) return p;
  const bare = { ...p };
  delete bare.carries;
  return bare;
}

function refuse(run: Run, a: Assembly, path: string, message: string, hint: string): void {
  run.log.problems.push({ assembly: a.id, path, message, hint });
}

/** What is wrong with an assembly as written, before any part is expanded: too many parts, a part id used twice. */
function checkWritten(a: Assembly, run: Run): void {
  let count = 0;
  const ids = new Map<string, string>();
  const walk = (parts: readonly AssemblyPart[], pointer: string): void => {
    parts.forEach((p, i) => {
      count += 1;
      const at = `${pointer}/parts/${i}`;
      if (p.id !== undefined) {
        const had = ids.get(p.id);
        if (had !== undefined)
          refuse(
            run,
            a,
            `${at}/id`,
            `part id "${p.id}" is used at ${had} and again at ${at}`,
            "give each part its own id",
          );
        else ids.set(p.id, at);
      }
      if ("parts" in p) walk(p.parts, at);
    });
  };
  walk(a.parts, "");
  if (count > PLAN_LIMITS.partsPerAssembly)
    refuse(
      run,
      a,
      "/parts",
      `assembly "${a.id}" has ${count} written parts (nested parts counted); the limit is ${PLAN_LIMITS.partsPerAssembly}`,
      "repeat parts with run, grid, stack or ring instead of writing each, or place another assembly with use",
    );
}

/** A list of parts, each expanded at its pointer; `top`: the assembly's own list (every piece leaves with a group). */
function partsOf(parts: readonly AssemblyPart[], w: Where, run: Run, top: boolean): Placed[] {
  const out: Placed[] = [];
  for (const [i, part] of parts.entries()) {
    if (run.over) return [];
    const pointer = `${w.pointer}/parts/${i}`;
    const at: Where = {
      ...w,
      pointer,
      path: `${w.path}/parts/${i}`,
      detail: w.detail || part.detail === true,
    };
    const laid = partOf(part, at, run);
    pushAll(out, top ? withGroup(laid, groupOf(part, at)) : laid);
    if (out.length > CAP) {
      run.over = true;
      refuse(
        run,
        w.assembly,
        pointer,
        `${labelOf(part, at)}: the pieces reach ${out.length} here, past the limit of ${CAP} an assembly expands to`,
        "use fewer copies, larger pieces, or split it into designs placed apart",
      );
    }
    if (top && laid.length > HALF && run.lib.crowdingNamed !== false)
      run.log.notes.push(
        `${labelOf(part, at)} takes ${laid.length} of the ${CAP} pieces a design may have: larger pieces or fewer copies there leave more for the rest`,
      );
  }
  return run.over ? [] : out;
}

/** The role a part's pieces take: written, else its operator's default. */
function roleOf(part: AssemblyPart): GroupRole {
  if (part.role !== undefined) return part.role;
  if (!("op" in part)) return "part";
  switch (part.op) {
    case "ring":
      return part.closed === true ? "surface" : "part";
    case "stack":
      return part.height !== undefined ? "surface" : "part";
    case "run":
      return part.length !== undefined ? "member" : "part";
    case "along":
      return "member";
    case "revolve":
    case "loft":
    case "sweep":
      return "surface";
    case "grid":
      return "rests";
    default:
      return "part";
  }
}

/** Groups a part's author stated (a written role or `open`): a copying operator over them keeps them. */
const WRITTEN = new WeakSet<PieceGroup>();

function groupOf(part: AssemblyPart, w: Where): PieceGroup {
  // (a body's seams are read from inside it, all at once, when it is laid: arrange/bodyCheck.ts)
  const open = part.open === true || ("op" in part && part.op === "sweep");
  const g: PieceGroup = { path: w.path, role: roleOf(part), ...(open ? { open } : {}) };
  if (part.role !== undefined || part.open === true) WRITTEN.add(g);
  return g;
}

/**
 * Which group a piece of a copying operator (run, stack, grid, ring, mirror) is in. A group is the part that carries
 * the role, and the copy of every copier above it:
 *   - copies the role-carrying part makes itself are sections of one whole (a run whose role is member, written or
 *     its default, over single pieces is one chain);
 *   - copies an operator makes of a part that carries a role are separate instances, each its own group (two rails in
 *     a grid are two members; a mirror of a member is two members);
 *   - a copier whose author wrote a role is the whole only over what carries no role of its own: the groups its parts
 *     took by default give way to it, a role written on a part below it stands (the signed text: a part's role says
 *     what its own pieces must do, so a written role is never overruled). With no written role the copier is a
 *     container and its parts keep their own roles, copy by copy.
 * `forCopies` strips the default groups under a written role; `copyOf` makes each copy's groups its own.
 */
function forCopies(child: readonly Placed[]): Placed[] {
  return child.map((p) => {
    if (!p.group || WRITTEN.has(p.group)) return p;
    const q = { ...p };
    delete q.group;
    return q;
  });
}

/** Copy `k` of an operator's parts: every group a part below carries becomes this copy's own (`<path>#<k>`). */
function copier(): (child: readonly Placed[], k: number) => Placed[] {
  const made = new Map<PieceGroup, Map<number, PieceGroup>>();
  const own = (g: PieceGroup, k: number): PieceGroup => {
    let byCopy = made.get(g);
    if (byCopy === undefined) made.set(g, (byCopy = new Map<number, PieceGroup>()));
    let to = byCopy.get(k);
    if (to === undefined) {
      to = { ...g, path: `${g.path}#${k}` };
      if (WRITTEN.has(g)) WRITTEN.add(to);
      byCopy.set(k, to);
    }
    return to;
  };
  // (and every path, flush joint and shell a part below laid becomes this copy's own: Placed.section, flush, shell)
  return (child, k) =>
    child.map((p) => ({
      ...p,
      ...(p.group ? { group: own(p.group, k) } : {}),
      ...(p.section ? { section: { ...p.section, path: `${p.section.path}#${String(k)}` } } : {}),
      ...(p.flush ? { flush: p.flush.map((f) => ({ ...f, joint: `${f.joint}#${String(k)}` })) } : {}),
      ...(p.shell ? { shell: { ...p.shell, shell: `${p.shell.shell}#${String(k)}` } } : {}),
    }));
}

/** Pieces with no group yet take `g`. */
const withGroup = (a: readonly Placed[], g: PieceGroup): Placed[] =>
  a.map((p) => (p.group ? p : { ...p, group: g }));

/** One part expanded in its parent's frame, its tiles on the grid; [] when it is refused. */
function partOf(part: AssemblyPart, w: Where, run: Run): Placed[] {
  const label = labelOf(part, w);
  const state = { refused: false };
  const no = (message: string, hint: string): void => {
    state.refused = true;
    refuse(run, w.assembly, w.pointer, `${label}: ${message}`, hint);
  };
  let laid = layPart(part, w, run, label, no);
  if (state.refused || laid === null) return [];
  // an operator's pieces belong to it; a bare piece's to the operator over it, unless it states a role of its own
  if ("op" in part || part.role !== undefined || part.open === true) laid = withGroup(laid, groupOf(part, w));
  if (w.detail) laid = laid.map((p) => ({ ...p, tier: 3 }));
  return onGrid(laid, label, run.log);
}

/** The pieces a part lays, before its group and the grid; null when it is refused (`no` says why). */
function layPart(
  part: AssemblyPart,
  w: Where,
  run: Run,
  label: string,
  no: (message: string, hint: string) => void,
): Placed[] | null {
  if (!("op" in part)) return pieceAt(part.piece, part.at, part.turn ?? 0, w, run, no);
  if (part.op === "use") return usePart(part, w, run, no);
  if (part.op === "revolve" || part.op === "loft") return shapePart(part, w, run, label, no);
  if (part.op === "along") {
    const pieces = piecesOf(part.piece, w, run, no);
    const slope = part.slope === undefined ? undefined : pieceOf(part.slope, w, run, no);
    if (pieces === null || slope === null) return null;
    const laid = alongPieces(part, pieces, slope, copyContext(part, w, run, label, no), {
      slopes: run.lib.slopeLines !== false,
      ...(w.carried ? { carried: w.carried } : {}),
    });
    return laid === null ? null : turnsChecked(laid, no, w);
  }
  if (part.op === "sweep") {
    if (run.lib.roundBodies === false) {
      no("sweep is not built yet", "for a round shape use revolve");
      return null;
    }
    const boxes = (["cuts", "floors"] as const).filter((k) => part[k] !== undefined);
    if (run.lib.bodyOpenings === false && boxes.length > 0) {
      no(`${boxes.join(" and ")} in a sweep are not built yet`, `leave ${boxes.join(" and ")} out`);
      return null;
    }
    const fixed = [...(part.stretch === undefined ? [] : ["stretch"]), ...boxes];
    if (w.carried && fixed.length > 0) {
      const names = fixed.join(" and ");
      no(`it is in a ring with axis, which turns its path but not its ${names}`, `leave ${names} out`);
      return null;
    }
    const pieces = piecesOf(part.piece, w, run, no);
    const floors = piecesOf((part.floors ?? []).map((f) => f.piece), w, run, no); // prettier-ignore
    if (pieces === null || floors === null) return null;
    const design = Object.values(w.assembly.pieces).flatMap((id) => {
      const snap = run.lib.pieces[id];
      return snap?.kind === "prop" ? [run.snaps.piece(snap)] : [];
    });
    return bodyPieces(part, pieces, floors, design, copyContext(part, w, run, label, no), w.carried);
  }
  if (part.op === "ring" && part.axis !== undefined)
    return ringAboutLevel(part, part.axis, w, run, no, copyContext(part, w, run, label, no));
  const parts = partsOf(part.parts, w, run, false);
  // parts refused inside it leave nothing to copy (their problems are logged)
  if (parts.length === 0) return [];
  const written = part.role !== undefined || part.open === true;
  const child = part.op !== "group" && written ? forCopies(parts) : parts;
  const c = copyContext(part, w, run, label, no);
  switch (part.op) {
    case "run":
      return runCopies(part, child, c);
    case "stack":
      return stackCopies(part, child, c);
    case "grid":
      return gridCopies(part, child, c);
    case "ring": {
      const laid = ringCopies(part, child, c);
      return laid === null ? null : turnsChecked(laid, no, w);
    }
    case "mirror":
      if (child.length * 2 > CAP) {
        no(`it makes ${child.length * 2} pieces, over ${CAP} pieces`, "mirror fewer parts");
        return null;
      }
      return mirrored(part, child, c.copy);
    case "group": {
      const turn = part.turn ?? 0;
      if (!on15(turn)) {
        no(`turn ${num(turn)}° is not a multiple of 15`, "a piece turns in 15° steps: 0, 15, 30, 45, …");
        return null;
      }
      const [dx, dy, dz] = part.at ?? [0, 0, 0];
      return turnsChecked(transform(child, { turn, dx, dy, dz }), no, w);
    }
  }
}

/**
 * A `ring` with an axis (generator 9): copies round the level line through its centre, turning as an arc counts
 * (arrange/curve.ts turnAbout). The path of a line or a body is carried round and laid again there, a line's pieces with
 * their middles on it; any other part is laid once and its middle carried round, its pieces turned as written (none can
 * tilt).
 */
function ringAboutLevel(
  part: AssemblyRing,
  axis: "x" | "z",
  w: Where,
  run: Run,
  no: (message: string, hint: string) => void,
  c: CopyContext,
): Placed[] | null {
  const [x, y, z] = part.centre;
  if (z === undefined) {
    no("it goes round a level line and its centre has two numbers", "give centre [x, y, z], y its height");
    return null;
  }
  if (part.face !== undefined || part.closed !== undefined) {
    no("face and closed go with a ring about an upright line", "leave them out with axis");
    return null;
  }
  const turns = ringTurns(part, c, false);
  if (turns === null) return null;
  const { count, step } = turns;
  const centre: V3 = [x, y, z];
  const written = part.role !== undefined || part.open === true;
  const out: Placed[] = [];
  part.parts.forEach((inner, i) => {
    const at: Where = {
      ...w,
      pointer: `${w.pointer}/parts/${i}`,
      path: `${w.path}/parts/${i}`,
      detail: w.detail || inner.detail === true,
    };
    const line = "op" in inner && (inner.op === "along" || inner.op === "sweep");
    const once = line ? [] : partOf(inner, at, run);
    const b = bounds(once);
    const middle: V3 = [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2];
    for (let k = 0; k < count && out.length <= CAP; k++) {
      const to = (p: V3): V3 => turnAbout(centre, axis, k * step, p);
      let laid: readonly Placed[];
      if (line) {
        const said = run.log.notes.length;
        laid = partOf(inner, { ...at, carried: { to, heading: axis === "x" ? 90 : 0 } }, run);
        // (what is said of the first copy is not said again of each)
        if (k > 0) run.log.notes.length = said;
      } else {
        const m = to(middle);
        laid = transform(once, { dx: m[0] - middle[0], dy: m[1] - middle[1], dz: m[2] - middle[2] });
      }
      if (laid.length === 0) return;
      pushAll(out, c.copy(written ? forCopies(laid) : laid, k));
    }
  });
  return out;
}

function copyContext(
  part: AssemblyPart,
  w: Where,
  run: Run,
  label: string,
  no: (message: string, hint: string) => void,
): CopyContext {
  return {
    snaps: run.snaps,
    log: run.log,
    label,
    seed: `${run.root}${w.path}`,
    role: roleOf(part),
    open: part.open === true,
    table: run.lib.pieces,
    refuse: no,
    copy: copier(),
    keyOf: (uuid) => Object.entries(w.assembly.pieces).find(([, id]) => id === uuid)?.[0] ?? uuid,
  };
}

/**
 * What stands in for a shape helper where the plan's generator does not build them (`shapeHelpers` off; the text the
 * schema gave before they were built).
 */
const SHAPES_NOT_BUILT: Readonly<Record<"revolve" | "loft", string>> = {
  revolve: "for a round shape use ring (copies round a centre) and stack (courses of them)",
  loft: "for an outline built up in courses use along with closed (one course) inside stack",
};

/**
 * `revolve` and `loft` (switch `shapeHelpers`): their pieces from the assembly's keys, laid by arrange/assemblyRevolve.ts
 * and assemblyLoft.ts with the flicker assumptions of util/tileGrid.ts. A revolve lays props only (its facets turn in
 * 15° steps): a tile as its piece or band is refused as any tile turned off a quarter turn is, a tile cap likewise; a
 * loft's tiles are refused where they would turn off a quarter turn (a side or a corner's facet at a slant, a corner
 * tile at a corner that is not square), naming the part.
 */
function shapePart(
  part: AssemblyRevolve | AssemblyLoft,
  w: Where,
  run: Run,
  label: string,
  no: (message: string, hint: string) => void,
): Placed[] | null {
  if (run.lib.shapeHelpers === false) {
    no(`${part.op} is not built yet`, SHAPES_NOT_BUILT[part.op]);
    return null;
  }
  const flickers = run.lib.flickers ?? {
    sameOverlap: TILE_GRID_ASSUMED.sameOverlapFlickers,
    sharedPlane: TILE_GRID_ASSUMED.sharedPlaneFlickers,
  };
  const c: ShellContext = {
    ...copyContext(part, w, run, label, no),
    overlapFlickers: flickers.sameOverlap,
    planeFlickers: flickers.sharedPlane,
    path: w.path,
  };
  const optional = (key: string | undefined): ArrangePiece | null | undefined =>
    key === undefined ? undefined : pieceOf(key, w, run, no);
  const piece = pieceOf(part.piece, w, run, no);
  const band = optional(part.band);
  if (part.op === "revolve") {
    const cap = optional(part.cap);
    if (piece === null || band === null || cap === null) return null;
    for (const [key, p] of [
      [part.piece, piece],
      [part.band, band],
    ] as const)
      if (key !== undefined && p !== undefined && p.measures.kind === "tile") {
        turnedTile(key, p.variant.uuid, no);
        return null;
      }
    if (part.cap !== undefined && cap !== undefined && cap.measures.kind === "tile") {
      no(
        `${part.cap} is a tile: revolve lays props only.`,
        `Use a prop of the same shape (find_pieces like:${cap.variant.uuid.slice(0, 8)} kind:prop).`,
      );
      return null;
    }
    const laid = revolvePieces(
      part,
      { piece, ...(cap !== undefined ? { cap } : {}), ...(band !== undefined ? { band } : {}) },
      c,
    );
    return laid === null ? null : closedOrRefused(laid, part, w, no, c.keyOf(piece.variant.uuid));
  }
  const corner = optional(part.corner);
  const top = optional(part.top);
  if (piece === null || band === null || corner === null || top === null) return null;
  const laid = loftPieces(
    part,
    {
      piece,
      ...(corner !== undefined ? { corner } : {}),
      ...(top !== undefined ? { top } : {}),
      ...(band !== undefined ? { band } : {}),
    },
    c,
  );
  if (laid === null) return null;
  const turned = turnsChecked(laid, no, w);
  return turned === null ? null : closedOrRefused(turned, part, w, no, c.keyOf(piece.variant.uuid));
}

/**
 * A helper's pieces read with the build's own seam readings (arrange/shellSeams.ts) before they are handed back:
 * any open joint refuses the part, saying where it would be and what the model can change.
 */
function closedOrRefused(
  laid: Placed[],
  part: AssemblyRevolve | AssemblyLoft,
  w: Where,
  no: (message: string, hint: string) => void,
  key: string,
): Placed[] | null {
  // (laid where the slab stores a piece, to the hundredth of a tile, so the build reads exactly what is read here)
  const q = (v: number): number => Math.round(v * 100) / 100 + 0;
  const grouped = withGroup(laid, groupOf(part, w)).map((p) => ({ ...p, x: q(p.x), y: q(p.y), z: q(p.z) }));
  if (part.open === true) return grouped;
  const open = openJoints(grouped)[0];
  if (open === undefined) return grouped;
  const tiles = new Set(grouped.filter(isTile).map((p) => p.piece.variant.uuid.toLowerCase()));
  const [message, hint] = openJointWords(
    open,
    part,
    w.path,
    key,
    (id) => keyIn(w.assembly, id),
    (id) => tiles.has(id.toLowerCase()),
  );
  no(message, hint);
  return null;
}

/**
 * What a helper's refusal says of the open joint its pieces would leave (closedOrRefused): a top, band or cap apart
 * from what it lies on or against (two groups); else two pieces of one run apart (a hole) or a seam between courses
 * or within one group (two pieces of one top apart are a seam or hole of it). Heights in the frame the model wrote:
 * above the part's base, as a profile's and a loft's courses are. `path` the part's group path, `key` its piece's key,
 * `keyOf` a piece id's key, `tile` whether a piece id is a tile.
 */
export function openJointWords(
  open: OpenJoint,
  part: AssemblyRevolve | AssemblyLoft,
  path: string,
  key: string,
  keyOf: (id: string) => string,
  tile: (id: string) => boolean,
): [message: string, hint: string] {
  const base = part.base ?? 0;
  const between = `${num(open.from - base)} and ${num(open.to - base)} high`;
  const of = (p: string): string => p.slice(path.length + 1).split("/")[0] ?? "";
  const extra =
    open.lower === open.upper
      ? undefined
      : [of(open.lower), of(open.upper)].find((s) => s === "top" || s === "band" || s === "cap");
  if (extra !== undefined) {
    // (a top stands clear of a course under it only where a course leans out past the one under it: say which)
    const courses = part.op === "loft" ? part.courses : [];
    const out = courses.findIndex((inset, k) => k > 0 && inset < (courses[k - 1] ?? inset));
    return [
      `its ${extra} would stand ${num(open.gap)} clear of the pieces next to it, between ${between}`,
      extra === "top" && out > 0
        ? `course ${String(out + 1)} leans out past the one under it: let the insets grow toward the top, or leave top out`
        : `leave ${extra} out`,
    ];
  }
  if (open.kind === "hole") {
    const [a, b] = open.pieces.map(keyOf);
    const t = open.pieces.find(tile);
    return [
      `its pieces ${a ?? ""} and ${b ?? ""} would not meet along a course, leaving a gap ${num(open.gap)} wide between ${between}`,
      part.op === "revolve"
        ? "use a piece whose ends meet round a ring: one with square, full ends"
        : t !== undefined
          ? `use pieces whose ends meet there: another corner piece, or a prop of the same shape (find_pieces like:${t.slice(0, 8)} kind:prop)`
          : "use pieces whose ends meet there: another corner piece, or a piece with square, full ends",
    ];
  }
  return [
    `its courses would leave a seam ${num(open.gap)} wide between ${between}`,
    part.op === "loft"
      ? `there its courses step further than ${key} closes: step the insets less, or use a smaller piece`
      : part.profile !== undefined
        ? `there its profile turns back on itself or steps further than ${key} closes: make it run only outward or only inward there, step it less, or use a smaller piece`
        : `there its shape steps further than ${key} closes: use a smaller piece, or change its radius or height`,
  ];
}

/** The key (Assembly.pieces) of a piece of the assembly, by its id; the id when no key names it. */
const keyIn = (a: Assembly, uuid: string): string =>
  Object.entries(a.pieces).find(([, id]) => id === uuid)?.[0] ?? uuid;

/** The arrangement pieces of a part's key or list of keys; null when one is refused. */
function piecesOf(
  keys: string | readonly string[],
  w: Where,
  run: Run,
  no: (message: string, hint: string) => void,
): ArrangePiece[] | null {
  const all = [keys].flat().map((k) => pieceOf(k, w, run, no));
  return all.some((p) => p === null) ? null : all.filter((p) => p !== null);
}

/** The arrangement piece of a key of the part's assembly; null (and refused) when the key or its snapshot is missing. */
function pieceOf(
  key: string,
  w: Where,
  run: Run,
  no: (message: string, hint: string) => void,
): ArrangePiece | null {
  const uuid = w.assembly.pieces[key];
  if (uuid === undefined) {
    const keys = Object.keys(w.assembly.pieces);
    no(
      `names piece "${key}", which assembly "${w.assembly.id}" has no key for`,
      keys.length > 0 ? `its keys: ${keys.join(", ")}` : "add the piece to the assembly's pieces",
    );
    return null;
  }
  const snap = run.lib.pieces[uuid];
  if (snap === undefined) {
    no(
      `piece "${key}" (${uuid}) has no snapshot in the plan's pieces`,
      "write the assembly again so the app stores it",
    );
    return null;
  }
  return run.snaps.piece(snap);
}

/** One piece at `at`, turned `turn`: a multiple of 15, a tile's a quarter turn. */
function pieceAt(
  key: string,
  at: Tiles3,
  turn: number,
  w: Where,
  run: Run,
  no: (message: string, hint: string) => void,
): Placed[] | null {
  const piece = pieceOf(key, w, run, no);
  if (piece === null) return null;
  if (!on15(turn)) {
    no(`turn ${num(turn)}° is not a multiple of 15`, "a piece turns in 15° steps: 0, 15, 30, 45, …");
    return null;
  }
  if (piece.measures.kind === "tile" && !onQuarter(turn)) {
    turnedTile(key, piece.variant.uuid, no);
    return null;
  }
  return [{ piece, x: at[0], y: at[1], z: at[2], yaw: snapYaw(turn) }];
}

/**
 * The pieces an operator turned, refused when it turned a tile off a quarter turn. Its parts' own tiles were checked
 * when they were laid, so a tile off a quarter turn here is this operator's doing.
 */
function turnsChecked(
  laid: readonly Placed[],
  no: (message: string, hint: string) => void,
  w: Where,
): Placed[] | null {
  const off = laid.find((p) => isTile(p) && !onQuarter(p.yaw));
  if (off === undefined) return [...laid];
  const uuid = off.piece.variant.uuid;
  const key = Object.entries(w.assembly.pieces).find(([, id]) => id === uuid)?.[0] ?? uuid;
  turnedTile(key, uuid, no);
  return null;
}

/** `mirror`: the parts and a copy reflected across the line, each piece turned so its `pieceAxis` points the reflected way. */
function mirrored(
  part: AssemblyMirror,
  child: readonly Placed[],
  copyOf: (child: readonly Placed[], k: number) => Placed[],
): Placed[] {
  const pieceAxis = part.pieceAxis ?? part.axis;
  // reflecting x turns a piece's own x to 180 - yaw and its own z to -yaw; reflecting z the other way round
  const flip = (yaw: number): number => snapYaw((part.axis === pieceAxis ? 180 : 0) - yaw);
  const over = ([x, y, z]: V3): V3 =>
    part.axis === "x" ? [2 * part.line - x, y, z] : [x, y, 2 * part.line - z];
  const copy = child.map((p) => {
    const [x, y, z] = over([p.x, p.y, p.z]);
    return { ...p, x, y, z, yaw: flip(p.yaw), ...carriedBy(p, over) };
  });
  return [...copyOf(child, 0), ...copyOf(copy, 1)];
}

/** `use`: another assembly's parts, turned about its origin and moved; no cycle, at most PLAN_LIMITS.assemblyDepth deep. */
function usePart(
  part: Extract<AssemblyPart, { op: "use" }>,
  w: Where,
  run: Run,
  no: (message: string, hint: string) => void,
): Placed[] | null {
  const inner = run.lib.assemblies.find((a) => a.id === part.assembly);
  if (inner === undefined) {
    const ids = run.lib.assemblies.map((a) => a.id);
    no(
      `uses assembly "${part.assembly}", which the plan does not have`,
      `assemblies: ${ids.join(", ") || "(none)"}`,
    );
    return null;
  }
  if (run.memo.busy.includes(inner.id)) {
    no(
      `uses "${inner.id}", which leads back to itself (${[...run.memo.busy, inner.id].join(" → ")})`,
      "an assembly cannot contain itself: copy the parts you need instead",
    );
    return null;
  }
  const turn = part.turn ?? 0;
  if (!on15(turn)) {
    no(`turn ${num(turn)}° is not a multiple of 15`, "a piece turns in 15° steps: 0, 15, 30, 45, …");
    return null;
  }
  // the design's own expansion, once per library; its problems are listed with it
  const own = expanded(inner.id, run.lib);
  for (const p of own.problems) if (!run.log.problems.includes(p)) run.log.problems.push(p);
  if (own.problems.length > 0) {
    no(
      `uses "${inner.id}", which cannot be built (its problems are listed with it)`,
      `fix "${inner.id}" first`,
    );
    return null;
  }
  const chain = [w.assembly.id, ...own.deepest];
  if (chain.length - 1 > PLAN_LIMITS.assemblyDepth) {
    no(
      `nests assemblies ${chain.length - 1} deep (${chain.join(" → ")}); the limit is ${PLAN_LIMITS.assemblyDepth}`,
      "flatten one level: write its parts into the design that uses it",
    );
    return null;
  }
  if (chain.length > run.deepest.length) run.deepest = chain;
  // its pieces under this use's path, in the finest tier under a detail part
  const moved = new Map<PieceGroup, PieceGroup>();
  const regroup = (g: PieceGroup): PieceGroup => {
    let to = moved.get(g);
    if (to === undefined) {
      to = { ...g, path: `${w.path}/${inner.id}${g.path}` };
      if (WRITTEN.has(g)) WRITTEN.add(to);
      moved.set(g, to);
    }
    return to;
  };
  const laid: Placed[] = own.pieces.map((p) => ({
    ...p,
    ...(p.group ? { group: regroup(p.group) } : {}),
    // (a path the used design laid is this use's own: another use of it lays another)
    ...(p.section ? { section: { ...p.section, path: `${w.path}/${inner.id}:${p.section.path}` } } : {}),
    ...(p.flush ? { flush: p.flush.map((f) => ({ ...f, joint: `${w.path}/${inner.id}:${f.joint}` })) } : {}),
    ...(p.shell ? { shell: { ...p.shell, shell: `${w.path}/${inner.id}:${p.shell.shell}` } } : {}),
    ...(w.detail ? { tier: 3 } : {}),
  }));
  // (its floors and ways come along on one of its pieces)
  if (laid[0] && own.decks.length + own.ways.length > 0)
    laid[0] = { ...laid[0], carries: { decks: own.decks, ways: own.ways } };
  const [dx, dy, dz] = part.at ?? [0, 0, 0];
  // (a tile of the used design is named by its key there)
  return turnsChecked(transform(laid, { turn, dx, dy, dz }), no, { ...w, assembly: inner });
}

/**
 * Where a placement's origin goes (the design's §1.7 point 4): for an assembly that holds a tile, x and z to the
 * nearest point of the half-tile grid and y down to the quarter-tile grid, so its tiles stand on the game's grid as
 * the expansion laid them; `moved` says by how much (absent: not moved). An assembly of props only keeps its origin.
 */
export function placementOrigin(origin: Tiles3, holdsTiles: boolean): { at: Tiles3; moved?: Tiles3 } {
  if (!holdsTiles) return { at: origin };
  const at: Tiles3 = [
    snapTile(origin[0], TILE_STEP_ACROSS),
    tileGridBelow(origin[1], TILE_STEP_UP),
    snapTile(origin[2], TILE_STEP_ACROSS),
  ];
  const by: Tiles3 = [at[0] - origin[0], at[1] - origin[1], at[2] - origin[2]];
  return by.every((v) => Math.abs(v) < 1e-9) ? { at: origin } : { at, moved: by };
}

/** Whether an expansion holds a tile (its placements' origins then go to the grid). */
export const expansionHoldsTile = (e: Pick<AssemblyExpansion, "pieces">): boolean => holdsTile(e.pieces);

/**
 * The plan issues of every assembly's expansion (`assembly_invalid`, an error each, at the part's path in the plan,
 * the part named and the fix), each problem once though a design used inside others is expanded with each.
 */
export function assemblyIssues(plan: MapPlan): PlanIssue[] {
  const lib = libraryOf(plan);
  const seen = new Set<string>();
  const out: PlanIssue[] = [];
  for (const a of lib.assemblies)
    for (const p of expandAssembly(a.id, lib).problems) {
      const key = `${p.assembly}\n${p.path}\n${p.message}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const index = lib.assemblies.findIndex((d) => d.id === p.assembly);
      out.push({
        severity: "error",
        code: "assembly_invalid",
        message: p.message,
        path: `/assemblies/${index}${p.path}`,
        elementId: p.assembly,
        hint: p.hint,
      });
    }
  return out;
}
