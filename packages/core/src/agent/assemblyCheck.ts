/**
 * Generator 8: the cheap checks of one assembly with no meshes and no picture, in core (the contract's
 * AssemblyCheckReport, `measuredOn: "probes"`; the scene worker measures on meshes): the design alone at its origin, as a placement lays it before
 * its turn (resolve/level/assemblies.ts designPieces, through the shared joint closer), read by the build's own checks
 * on the pieces' measured shapes (the plan's snapshots and the committed tables, palette/planMeasures.ts), never on
 * collider boxes:
 *   open_seam, member_broken, detached  the seam and connection checks (compile/verify/joints.ts), as the build's
 *                                       switches run them;
 *   floating, flicker                   compile/verify/assemblies.ts (its base the frame's ground, none when every
 *                                       placement of it is mounted in the air);
 *   scale                               its size against `meant`, off by more than SCALE_SHARE on an axis;
 *   walk, and `people`                  compile/verify/assemblyWalk.ts: the ways and floors it states, and where people
 *                                       can go on it (generator 9; the same on meshes).
 * What only meshes tell (hidden pieces, a clash with what it stands in) is the scene worker's. A finding's
 * point is in the design's frame (tiles: x east, y up, z north, its origin on the ground at the middle of its
 * footprint); its part is the id of the part it is on (the nearest written one above it), else that part's pointer.
 * Worst first: by the review's weight of its kind (review/thresholds.ts: open seams, broken members, detached parts,
 * floating, scale), flicker (a note) last; then the larger first.
 */
import type { CompileDiagnosticCode } from "../contracts/compiler";
import type { Assembly, ElementId, MapPlan } from "../contracts/plan";
import { expandAssembly, libraryOf, placedBox, type PieceGroup, type Placed } from "../arrange";
import { isTile } from "../arrange/assemblyFrame";
import { drawnBox, poseOf } from "../arrange/jointsShape";
import type { RealizedSet } from "../compile/realize/output";
import {
  assemblyFindings,
  builderFaces,
  flickerFinding,
  floatingWords,
  flushTwins,
  groupAir,
  inPathOrder,
  laidDesign,
  partLabel,
  type FlickerPair,
  type PosedPiece,
} from "../compile/verify/assemblies";
import {
  assemblyLine,
  betweenPartFindings,
  detachedWords,
  memberBreakWhat,
  memberChain,
  memberWords,
  partFindings,
  seamWords,
  type CheckedPiece,
  type CheckedThing,
  type PieceFinding,
} from "../compile/verify/joints";
import { designWalk, peopleWords, walkFindings } from "../compile/verify/assemblyWalk";
import { withPlanMeasures } from "../palette/planMeasures";
import { generatorProfile } from "../plan/generator";
import { designFloors, designPieces } from "../resolve/level/assemblies";
import { asOneBuild } from "../util/build";
import { maxOf, minOf } from "../util/lists";
import { turnedHalfExtents } from "../util/turn";
import type { AssemblyCheckReport } from "./toolContract";

export { partLabel };

/**
 * The error code a host puts on ToolContext.checkAssembly's rejection when the turn was stopped (Stop in chat): the
 * tool then ends the call instead of checking on probes and carrying on.
 */
export const STOPPED_CODE = "stopped";

/** A design measuring more than this share off its `meant` on an axis is off scale (the design's 25 %). */
export const SCALE_SHARE = 0.25;

type Finding = AssemblyCheckReport["findings"][number];

/** The report's word for each build check it reads, in the order worst first. */
const CODE_OF: ReadonlyArray<readonly [CompileDiagnosticCode | "scale", Finding["code"]]> = [
  ["verify_surface_open", "open_seam"],
  ["verify_member_broken", "member_broken"],
  ["verify_part_detached", "detached"],
  ["verify_assembly_floating", "floating"],
  ["scale", "scale"],
  ["verify_assembly_flicker", "flicker"],
];

/** Every report code, worst first (the probes' order, with what only meshes tell in its place). */
const RANK: readonly Finding["code"][] = [
  "open_seam",
  "member_broken",
  "detached",
  "floating",
  "clash",
  "walk",
  "scale",
  "flicker",
  "hidden",
];

const r2 = (v: number): number => Math.round(v * 100) / 100 + 0;

/** One finding before it is ranked: its code, the group path of its part, its point in the design's frame. */
interface RawFinding {
  code: Finding["code"];
  path: string;
  at: readonly [number, number, number];
  text: string;
  count: number;
}

/**
 * How far above the ground design `id` hangs where it is first placed (a lift, a mount on a wall): where people come
 * to it from. 0 when it is not placed; null when every placement is in the air, where nobody walks up to it.
 */
function hangsAt(plan: MapPlan, id: ElementId): number | null {
  const stamps = plan.levels.flatMap((l) => (l.stamps ?? []).filter((s) => s.assembly === id));
  const first = stamps.find((s) => s.on?.to !== "air");
  if (!first) return stamps.length === 0 ? 0 : null;
  return (first.lift ?? 0) + (first.on?.to === "face" ? (first.on.height ?? 0) : 0);
}

/**
 * The report of a design's findings, worst first (by RANK, then the larger), with its size and scale, and from
 * generator 9 where people can go on it when it hangs `drop` over the ground (measured on its pieces' boxes, whatever
 * measured the findings). A part that floats is said once, as floating: floating subsumes "touches nothing else"
 * (detached) for the same part.
 */
function reportOf(
  plan: MapPlan,
  design: Assembly,
  placed: readonly Placed[],
  measuredOn: AssemblyCheckReport["measuredOn"],
  told: readonly RawFinding[],
  drop: number | null,
): AssemblyCheckReport {
  const size = sizeOf(placed);
  const walk =
    generatorProfile(plan).assemblyWalk && drop !== null
      ? designWalk(plan, placed, designFloors(plan, design.id), () => -drop)
      : null;
  const found = told.concat(
    (walk ? walkFindings(design.id, walk) : []).map((f) => ({
      code: "walk" as const,
      path: f.path,
      at: f.at,
      text: f.message,
      count: f.count,
    })),
  );
  const people = walk ? peopleWords(walk) : [];
  const floats = new Set(found.filter((f) => f.code === "floating").map((f) => f.path));
  const findings = found
    .filter((f) => !(f.code === "detached" && floats.has(f.path)))
    .map((f) => ({
      code: f.code,
      part: partLabel(design, f.path),
      at: [r2(f.at[0]), r2(f.at[1]), r2(f.at[2])] as const,
      text: f.text,
      rank: RANK.indexOf(f.code),
      count: f.count,
    }));
  const off = scaleOff(design, size);
  if (off !== null)
    findings.push({
      code: "scale",
      part: "",
      at: [0, r2(size.tall / 2), 0],
      text: off,
      rank: RANK.indexOf("scale"),
      count: 1,
    });
  findings.sort((a, b) => a.rank - b.rank || b.count - a.count);
  return {
    measuredOn,
    pieces: placed.length,
    size,
    findings: findings.map(({ code, part, at, text }) => ({ code, part, at, text })),
    ...(people.length > 0 ? { people } : {}),
  };
}

/**
 * The checks of assembly `id` of `plan` on measured probes; null when the plan has no such design to build. One build
 * (util/build.ts asOneBuild): what it keeps as scratch is released when it ends.
 */
export function checkAssemblyOnProbes(plan: MapPlan, id: ElementId): AssemblyCheckReport | null {
  return asOneBuild(() => probesReport(plan, id));
}

function probesReport(plan: MapPlan, id: ElementId): AssemblyCheckReport | null {
  const design = plan.assemblies?.find((a) => a.id === id);
  if (!design) return null;
  return withPlanMeasures(plan, () => {
    const placed = designPieces(plan, id);
    if (!placed) return null;
    const profile = generatorProfile(plan);
    const items = placed.map((p): CheckedPiece => {
      const b = placedBox(p);
      return { pose: poseOf(p), box: b, levelId: "" };
    });
    const parts = new Map<string, { g: PieceGroup; items: CheckedPiece[] }>();
    placed.forEach((p, i) => {
      const g = p.group;
      const it = items[i];
      if (!g || !it || g.role === "apart" || g.role === "rests") return;
      const part = parts.get(g.path) ?? { g, items: [] };
      part.items.push(it);
      parts.set(g.path, part);
    });
    const thing: CheckedThing = { name: id, levelId: "", all: items, parts };
    const placements = plan.levels.flatMap((l) => (l.stamps ?? []).filter((s) => s.assembly === id));
    const inAir = placements.length > 0 && placements.every((s) => s.on?.to === "air");
    const found: PieceFinding[] = [
      ...(profile.surfaceSeams ? betweenPartFindings(thing) : []),
      ...partFindings(thing, {
        surfaceSeams: profile.surfaceSeams,
        partsConnected: profile.partsConnected,
        line: assemblyLine(profile),
      }),
      ...assemblyFindings(
        id,
        placed.map((p, i) => ({
          pose: items[i]?.pose ?? poseOf(p),
          ...(p.group ? { group: p.group } : {}),
          // (alone, the design's own frame is the frame it stands in)
          laid: { x: p.x, y: p.y, z: p.z },
          tile: isTile(p),
        })),
        inAir ? null : 0,
        [],
        // (the design laid alone is its own laid design: each piece is found at its own place)
        { design, laid: placed },
      ),
    ];
    const raw = found.flatMap((f): RawFinding[] => {
      const code = CODE_OF.find(([c]) => c === f.code)?.[1];
      return code === undefined ? [] : [{ code, path: f.path, at: f.at, text: f.message, count: f.count }];
    });
    return reportOf(plan, design, placed, "probes", raw, hangsAt(plan, id));
  });
}

/**
 * What a close-up's panel says of assembly `id` of `plan` from its expansion (as write_assembly's header counts it):
 * its name, its pieces, tiles and props, and the tiles moved to the game's grid. Null when there is no such design.
 */
export function assemblyCounts(
  plan: MapPlan,
  id: ElementId,
): {
  name: string;
  pieces: number;
  tiles: number;
  props: number;
  moved: number;
  /** Its size as write_assembly's header and the checks give it (the colliders of the design as laid). */
  size: AssemblyCheckReport["size"];
  /** Its lowest and highest point in its own frame (tiles above its base). */
  low: number;
  high: number;
} | null {
  return asOneBuild(() => {
    const design = plan.assemblies?.find((a) => a.id === id);
    if (!design) return null;
    const exp = expandAssembly(id, libraryOf(plan));
    const tiles = exp.pieces.filter((p) => p.piece.measures.kind === "tile").length;
    const laid = withPlanMeasures(plan, () => designPieces(plan, id)) ?? exp.pieces;
    const ys = laid.flatMap((p) => [p.y, p.y + p.piece.variant.geom.size.y]);
    return {
      name: design.name,
      pieces: exp.pieces.length,
      tiles,
      props: exp.pieces.length - tiles,
      moved: exp.moves.reduce((s, m) => s + m.tiles, 0),
      size: sizeOf(laid),
      low: r2(minOf(ys.length > 0 ? ys : [0])),
      high: r2(maxOf(ys.length > 0 ? ys : [0])),
    };
  });
}

/** The assembly a placement of `plan` places (its id), or null when `id` is no assembly placement. */
export function assemblyOfPlacement(plan: MapPlan, id: ElementId): ElementId | null {
  for (const l of plan.levels) for (const s of l.stamps ?? []) if (s.id === id) return s.assembly ?? null;
  return null;
}

/** The id the design-alone plan gives the design's one placement. */
export const ALONE_PLACEMENT = "alone";

/** A plan of a design alone, and the id of the design's one placement in it. */
export interface DesignAlone {
  plan: MapPlan;
  assembly: ElementId;
  placement: ElementId;
  /** How far above the ground it hangs in the map it is from (`hangsAt`; alone, it stands on the ground). */
  hangsAt: number | null;
}

/** Open ground round a design alone, tiles each side. */
const ALONE_MARGIN = 3;

/**
 * Assembly `id` of `plan` alone (the design: views and the checks on meshes, as the design's frame is checked on
 * probes): a plan of one level of open ground with nothing but one placement of the design, unturned, on the ground at
 * the middle, its designs, pieces and kits those of `plan`. Null when the plan has no such design or it cannot be
 * expanded.
 */
export function designAlone(plan: MapPlan, id: ElementId): DesignAlone | null {
  return asOneBuild(() => aloneOf(plan, id));
}

function aloneOf(plan: MapPlan, id: ElementId): DesignAlone | null {
  const design = plan.assemblies?.find((a) => a.id === id);
  if (!design) return null;
  const placed = withPlanMeasures(plan, () => designPieces(plan, id));
  if (!placed) return null;
  const xs = placed.flatMap((p) => {
    const b = placedBox(p);
    return [Math.abs(b.min.x), Math.abs(b.max.x)];
  });
  const zs = placed.flatMap((p) => {
    const b = placedBox(p);
    return [Math.abs(b.min.z), Math.abs(b.max.z)];
  });
  const w = 2 * (Math.ceil(maxOf([0, ...xs])) + ALONE_MARGIN);
  const h = 2 * (Math.ceil(maxOf([0, ...zs])) + ALONE_MARGIN);
  const at: readonly [number, number] = [w / 2, h / 2];
  const level = plan.levels[0];
  const alone: MapPlan = {
    schema: plan.schema,
    generator: plan.generator,
    id: plan.id,
    title: design.name,
    kind: "outdoor",
    seed: plan.seed,
    theme: plan.theme,
    levels: [
      {
        id: "ground",
        name: "Ground",
        elevation: 0,
        bounds: { x: 0, y: 0, w, h },
        base: { type: "ground", material: level?.base.type === "ground" ? level.base.material : "grass" },
        areas: [],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
        stamps: [{ id: ALONE_PLACEMENT, assembly: id, at: [at[0], at[1]], rot: 0 }],
      },
    ],
    links: [],
    ...(plan.assemblies ? { assemblies: plan.assemblies } : {}),
    ...(plan.pieces ? { pieces: plan.pieces } : {}),
    ...(plan.kits ? { kits: plan.kits } : {}),
  };
  return { plan: alone, assembly: id, placement: ALONE_PLACEMENT, hangsAt: hangsAt(plan, id) };
}

/** What the scene worker measured on the meshes of a design alone, its pieces by index in the alone build's placements. */
export interface MeshMeasures {
  /**
   * Findings of the scene checks (their codes mapped to the report's): the design's own pieces in each, and its point
   * in the world (a floating group's at its bottom, as on probes; another's at the middle of its box).
   */
  findings: ReadonlyArray<{
    code: Finding["code"];
    pieces: readonly number[];
    at: readonly [number, number, number];
    /** What decided it (tiles): `gap` (floating: the air under the group; detached, member: the gap), `width` (seams). */
    measure?: Readonly<Record<string, number>>;
  }>;
  /** The overlap meter's coplanar pairs with at least one of the two seen, each face's normal and a point on it. */
  coplanar: ReadonlyArray<{
    a: number;
    b: number;
    normal: { readonly x: number; readonly y: number; readonly z: number };
    at: readonly [number, number, number];
  }>;
}

/** The hidden finding, one per part (meshes only: no view shows the pieces). */
export const hiddenWords = (n: number, name: string): string =>
  n === 1
    ? `1 piece of ${name} cannot be seen from any side or from above, so it adds nothing to the look`
    : `${String(n)} pieces of ${name} cannot be seen from any side or from above, so they add nothing to the look`;

/**
 * A finding measured on meshes in the words the checks on probes give it (one place for each: compile/verify's
 * floatingWords, and joints.ts seamWords, memberWords, detachedWords), so the model reads one wording whichever side
 * measured; no scene check's own words reach it. Floating as the signed sentences 1 and 2 (the design alone has no
 * lift, so never the lift forms); a member's break between its pieces numbered along it as on probes. Null when it
 * cannot be said as on probes (a clash, which the probes never report and has no signed words yet; a gap not
 * measured): it is left out. (Open seams and hidden pieces are said one line per part: `perPart`.)
 */
function meshWords(
  f: MeshMeasures["findings"][number],
  name: string,
  design: Assembly,
  path: string,
  chainAt: (pieces: readonly number[]) => readonly [number, number] | null,
): string | null {
  const gap = f.measure?.["gap"];
  switch (f.code) {
    case "floating":
      return floatingWords(name, f.pieces.length, design, path, gap ?? null);
    case "detached":
      return gap === undefined ? null : detachedWords(f.pieces.length, name, path, gap);
    case "member_broken": {
      const ij = chainAt(f.pieces);
      return ij === null || gap === undefined
        ? null
        : memberWords(path, name, memberBreakWhat(ij[0], ij[1], gap));
    }
    default:
      return null;
  }
}

/**
 * The checks of a design alone as measured on its meshes (ToolContext.checkAssembly, `measuredOn: "meshes"`): the scene
 * checks' findings, and the meter's coplanar pairs less what the builder lays by construction (the same rule as on
 * probes: compile/verify/assemblies.ts builderFaces, from the facts its operators state, Placed.section and
 * Placed.flush), worded as on probes; parts, points (in the design's frame), ranking and scale as on probes. `set`: the
 * alone plan's realized build (its placements, in the order the scene's pieces are).
 */
export function checkAssemblyOnMeshes(
  alone: DesignAlone,
  set: RealizedSet,
  measured: MeshMeasures,
): AssemblyCheckReport | null {
  return asOneBuild(() => meshesReport(alone, set, measured));
}

function meshesReport(
  alone: DesignAlone,
  set: RealizedSet,
  measured: MeshMeasures,
): AssemblyCheckReport | null {
  const design = alone.plan.assemblies?.find((a) => a.id === alone.assembly);
  if (!design) return null;
  return withPlanMeasures(alone.plan, () => {
    const placed = designPieces(alone.plan, alone.assembly);
    if (!placed) return null;
    // the build's pieces as the checks read them (null: not the design's), with the facts its operators stated
    const all = set.levels.flatMap((lv) => lv.placements);
    const posed = all.map((p): PosedPiece | null => {
      const info = set.placed.get(p);
      if (!info || p.source.elementId !== alone.placement) return null;
      const b = info.box;
      const g = set.groups.get(p);
      const laid = set.laidAt?.get(p);
      return {
        pose: {
          asset: p.asset,
          geom: info.geom,
          x: (b.min.x + b.max.x) / 2,
          y: b.min.y,
          z: (b.min.z + b.max.z) / 2,
          yaw: set.turns.get(p) ?? p.rot,
        },
        ...(g ? { group: g } : {}),
        ...(laid ? { laid } : {}),
        tile: info.geom.originAt === "minCorner",
      };
    });
    const mine = posed.flatMap((p, i) => (p ? [{ p, i }] : []));
    // the design's frame in the build: the unturned placement moves every piece by one offset, read from a piece as the
    // checks pose it (its footprint's middle, its bottom) and where the design laid it (RealizedSet.laidAt: the same
    // point in the design's frame), so a point measured in the world is said where probes say it
    const ref = mine.find((m) => m.p.laid !== undefined)?.p;
    if (!ref?.laid) return null;
    const [ox, oy, oz] = [ref.pose.x - ref.laid.x, ref.pose.y - ref.laid.y, ref.pose.z - ref.laid.z];
    const frame = (p: readonly [number, number, number]): [number, number, number] => [
      p[0] - ox,
      p[1] - oy,
      p[2] - oz,
    ];
    const read = inPathOrder(
      mine.map((m) => m.p),
      laidDesign(alone.plan, alone.assembly),
    );
    const at = new Map(mine.map((m, k) => [m.i, k]));
    const twinOf = flushTwins(read);
    const pairs: FlickerPair[] = [];
    for (const c of measured.coplanar) {
      const ka = at.get(c.a);
      const kb = at.get(c.b);
      const pa = ka === undefined ? undefined : read[ka];
      const pb = kb === undefined ? undefined : read[kb];
      if (ka === undefined || kb === undefined || !pa || !pb) continue;
      const spared = builderFaces(pa, pb, twinOf);
      if (spared === "pair" || spared(c.normal.x, c.normal.y, c.normal.z)) continue;
      pairs.push({ a: ka, b: kb, face: c.normal.y > 0.5 ? "top" : "side", at: frame(c.at) });
    }
    // a member's break: its two pieces' places along the member, numbered as on probes (joints.ts memberChain)
    const chainAt = (pieces: readonly number[]): readonly [number, number] | null => {
      const ks = pieces.map((i) => at.get(i)).filter((k): k is number => k !== undefined);
      const first = ks[0] === undefined ? undefined : read[ks[0]];
      const path = first?.group?.path;
      if (ks.length < 2 || path === undefined) return null;
      const members = read
        .map((p, k) => ({ p, k }))
        .filter(({ p }) => p.group?.path === path)
        // (the order reads the poses only)
        .map(({ p, k }) => ({ pose: p.pose, box: { min: p.pose, max: p.pose }, levelId: "", k }));
      const order = memberChain(members, assemblyLine(generatorProfile(alone.plan))).map((m) => m.k);
      const [i, j] = [order.indexOf(ks[0] ?? -1), order.indexOf(ks[1] ?? -1)].sort((a, b) => a - b);
      return i === undefined || j === undefined || i < 0 ? null : [i, j];
    };
    // a floating group's point and the air under it: the one rule probes read them by (groupAir), on the same boxes
    const boxes = read.map((p) => drawnBox(p.pose));
    const pathOf = (k: number | undefined): string =>
      (k === undefined ? undefined : read[k]?.group?.path) ?? "";
    const keysOf = (f: MeshMeasures["findings"][number]): number[] =>
      f.pieces.map((i) => at.get(i)).filter((x): x is number => x !== undefined);
    const raw: RawFinding[] = measured.findings.flatMap((f) => {
      if (f.code === "open_seam" || f.code === "hidden") return [];
      const ks = keysOf(f);
      const path = pathOf(ks[0]);
      if (f.code === "floating" && ks.length > 0) {
        const mine = new Set(ks);
        const air = groupAir(
          boxes,
          ks,
          oy,
          boxes.filter((_, j) => !mine.has(j)),
        );
        const text = floatingWords(alone.assembly, ks.length, design, path, air.above);
        return [{ code: f.code, path, at: frame(air.at), text, count: ks.length }];
      }
      const text = meshWords(f, alone.assembly, design, path, chainAt);
      return text === null ? [] : [{ code: f.code, path, at: frame(f.at), text, count: f.pieces.length }];
    });
    // open seams and hidden pieces: one line per part, as probes count a part's seams (its group path the key); a
    // part's seams at its widest, its hidden pieces at the middle of their boxes
    const seams = perPart(
      measured.findings.filter((f) => f.code === "open_seam" && f.measure?.["width"] !== undefined),
      (f) => pathOf(keysOf(f)[0]),
    );
    for (const [path, fs] of seams) {
      const widest = fs.reduce((w, f) => ((f.measure?.["width"] ?? 0) > (w.measure?.["width"] ?? 0) ? f : w));
      const width = widest.measure?.["width"] ?? 0;
      raw.push({
        code: "open_seam",
        path,
        at: frame(widest.at),
        text: seamWords(fs.length, alone.assembly, path, width),
        count: fs.length,
      });
    }
    const hiddenKeys = [
      ...new Set(measured.findings.filter((f) => f.code === "hidden").flatMap((f) => keysOf(f))),
    ];
    for (const [path, ks] of perPart(hiddenKeys, pathOf)) {
      const bs = ks.flatMap((k) => (boxes[k] ? [boxes[k]] : []));
      const mid = (axis: 0 | 1 | 2): number =>
        (minOf(bs.map((b) => b.min[axis])) + maxOf(bs.map((b) => b.max[axis]))) / 2;
      raw.push({
        code: "hidden",
        path,
        at: frame([mid(0), mid(1), mid(2)]),
        text: hiddenWords(ks.length, alone.assembly),
        count: ks.length,
      });
    }
    const flicker = flickerFinding(alone.assembly, pairs, read, design);
    if (flicker)
      raw.push({
        code: "flicker",
        path: flicker.path,
        at: flicker.at,
        text: flicker.message,
        count: flicker.count,
      });
    return reportOf(alone.plan, design, placed, "meshes", raw, alone.hangsAt);
  });
}

/** `items` by the part each is on (its group path), in the order first met. */
function perPart<T>(items: readonly T[], path: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const t of items) {
    const p = path(t);
    const list = out.get(p);
    if (list) list.push(t);
    else out.set(p, [t]);
  }
  return out;
}

/** The box round the pieces' colliders in the frame, tiles: west-east, north-south, tall (as the build's estimate). */
function sizeOf(pieces: readonly Placed[]): AssemblyCheckReport["size"] {
  if (pieces.length === 0) return { we: 0, ns: 0, tall: 0 };
  const lo: number[][] = [[], [], []];
  const hi: number[][] = [[], [], []];
  for (const p of pieces) {
    const s = p.piece.variant.geom.size;
    const h = turnedHalfExtents(s.x, s.z, p.yaw);
    lo[0]?.push(p.x - h.x);
    hi[0]?.push(p.x + h.x);
    lo[1]?.push(p.y);
    hi[1]?.push(p.y + s.y);
    lo[2]?.push(p.z - h.z);
    hi[2]?.push(p.z + h.z);
  }
  const span = (k: number): number => r2(maxOf(hi[k] ?? []) - minOf(lo[k] ?? []));
  return { we: span(0), ns: span(2), tall: span(1) };
}

/** What the design measures against what it is meant to, when an axis is off by more than SCALE_SHARE; else null. */
function scaleOff(design: Assembly, size: AssemblyCheckReport["size"]): string | null {
  const meant = design.meant;
  if (!meant) return null;
  const axes = (["we", "ns", "tall"] as const).filter((k) => meant[k] !== undefined);
  const off = axes.some((k) => {
    const want = meant[k] ?? 0;
    return want > 0 && Math.abs(size[k] / want - 1) > SCALE_SHARE;
  });
  if (!off) return null;
  // (both labelled alike: every axis the size has, the axes meant says)
  const measured = (["we", "ns", "tall"] as const).map((k) => `${k} ${String(size[k])}`).join(", ");
  const said = axes.map((k) => `${k} ${String(r2(meant[k] ?? 0))}`).join(", ");
  // (named by its id, as every finding of the report is: the name the model wrote and acts on)
  return `${design.id} measures ${measured}, meant ${said}`;
}
