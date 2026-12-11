/**
 * Generator 8: the measured facts a plan carries for its assemblies (MapPlan.pieces' measured ends and visible boxes,
 * MapPlan.kits), read through the same lookups as the committed tables (palette/pieceShape.ts measuredShape,
 * palette/kits.ts measuredKit and kitOf), so the joint closer and its checks work for a piece no bundled palette names
 * with no second copy of their logic. The committed tables answer first (they are measured on the bundled pieces);
 * the plan's facts answer only for what the tables do not hold, and only while a stage runs with them
 * (`withPlanMeasures`), so nothing a released generator builds can read them.
 *
 * What a snapshot cannot say is left unsaid: its outline seen from above is not stored, so its shape reads "other"
 * (no rule takes it for a straight run, a corner or a curve); a piece without measured ends and visible box, or whose
 * fallback words name no shape class, has no measured shape at all (it is read by its box, as an unmeasured piece is).
 */
import { PIECE_SHAPE_CLASSES, type PieceShapeClass } from "../catalog/pieceWords";
import type { AssemblyPiece, KitSnapshot, MapPlan } from "../contracts/plan";
import { JOINT_SHAPES, type JointShapeName, type MeasuredKit, type MeasuredShape } from "./measured";

interface Overlay {
  readonly pieces: Readonly<Record<string, AssemblyPiece>>;
  readonly kits: Readonly<Record<string, KitSnapshot>>;
  readonly shapes: Map<string, MeasuredShape | null>;
  readonly measuredKits: Map<string, MeasuredKit | null>;
  readonly kitOf: Map<string, string>;
}

/** The plan facts in force (set only for the length of `withPlanMeasures`). */
let current: Overlay | null = null;

/** Runs `run` with the plan's measured facts answering where the committed tables do not; restores what was before. */
export function withPlanMeasures<T>(plan: Pick<MapPlan, "pieces" | "kits">, run: () => T): T {
  const kits = plan.kits ?? {};
  const kitOf = new Map<string, string>();
  for (const [name, k] of Object.entries(kits))
    for (const ids of Object.values(k.surfaces)) for (const id of ids) kitOf.set(id.toLowerCase(), name);
  const before = current;
  current = { pieces: plan.pieces ?? {}, kits, shapes: new Map(), measuredKits: new Map(), kitOf };
  try {
    return run();
  } finally {
    current = before;
  }
}

const isShapeClass = (w: string | undefined): w is PieceShapeClass =>
  w !== undefined && (PIECE_SHAPE_CLASSES as readonly string[]).includes(w);

/** A snapshot's measured shape, as the committed table would hold it; null when it cannot say one. */
function shapeOf(p: AssemblyPiece): MeasuredShape | null {
  const e = p.ends;
  const shape = p.like?.[0];
  if (!p.visible || !e?.N || !e.E || !e.S || !e.W || !isShapeClass(shape)) return null;
  const end = (s: NonNullable<typeof e.N>) => [s.lo, s.hi, s.across[0], s.across[1]] as const;
  const v = p.visible;
  return {
    name: p.name,
    size: [p.size.x, p.size.y, p.size.z],
    mesh: "",
    visible: [v.min.x, v.min.y, v.min.z, v.max.x, v.max.y, v.max.z],
    ends: { N: end(e.N), E: end(e.E), S: end(e.S), W: end(e.W) },
    ...(e.slope !== undefined ? { slope: e.slope } : {}),
    outline: "other",
    shape,
    ...(p.kit !== undefined ? { kit: p.kit } : {}),
  };
}

/** The plan's measured shape of `asset`, when a stage runs with plan facts and the plan measured it. */
export function planShape(asset: string): MeasuredShape | undefined {
  if (current === null) return undefined;
  const id = asset.toLowerCase();
  let m = current.shapes.get(id);
  if (m === undefined) {
    const p = Object.hasOwn(current.pieces, id) ? current.pieces[id] : undefined;
    m = p ? shapeOf(p) : null;
    current.shapes.set(id, m);
  }
  return m ?? undefined;
}

/** A kit's name is its family and the height its surfaces share (palette/kits.ts kitName). */
function familyAndHeight(name: string): [string, number] {
  const at = name.lastIndexOf(" ");
  const h = Number(name.slice(at + 1));
  return at > 0 && Number.isFinite(h) ? [name.slice(0, at), h] : [name, 0];
}

/** A kit snapshot as the committed table would hold it. */
function kitOfSnapshot(name: string, k: KitSnapshot): MeasuredKit {
  const [family, height] = familyAndHeight(name);
  const per = <T>(f: (s: JointShapeName) => readonly T[]): Record<JointShapeName, readonly T[]> =>
    Object.fromEntries(JOINT_SHAPES.map((s) => [s, f(s)])) as Record<JointShapeName, readonly T[]>;
  return {
    family,
    height,
    module: { heights: k.module.heights, widths: k.module.widths, rises: k.module.rises ?? [] },
    shapes: JOINT_SHAPES.filter((s) => (k.surfaces[s]?.length ?? 0) > 0),
    leaf: k.leaf === true,
    low: k.low === true,
    surfaces: per((s) => (k.surfaces[s] ?? []).map((id) => id.toLowerCase())),
    // (a snapshot keeps no off-grid reference values: its laid place and gap stand for them)
    joints: per((s) => (k.joints[s] ?? []).map((f) => ({ ...f, measured: f.offset, measuredGap: f.gap }))),
  };
}

/** The plan's measured kit `name`, when a stage runs with plan facts and the plan holds it. */
export function planKit(name: string): MeasuredKit | undefined {
  if (current === null) return undefined;
  let m = current.measuredKits.get(name);
  if (m === undefined) {
    const k = Object.hasOwn(current.kits, name) ? current.kits[name] : undefined;
    m = k ? kitOfSnapshot(name, k) : null;
    current.measuredKits.set(name, m);
  }
  return m ?? undefined;
}

/** The plan kit whose surface piece `piece` is, when a stage runs with plan facts. */
export function planKitOf(piece: string): string | undefined {
  return current?.kitOf.get(piece.toLowerCase());
}
