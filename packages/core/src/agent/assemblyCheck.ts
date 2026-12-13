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
 *   scale                               its size against `meant`, off by more than SCALE_SHARE on an axis.
 * What only meshes tell (hidden pieces, a clash with what it stands in, headroom) is the scene worker's. A finding's
 * point is in the design's frame (tiles: x east, y up, z north, its origin on the ground at the middle of its
 * footprint); its part is the id of the part it is on (the nearest written one above it), else that part's pointer.
 * Worst first: by the review's weight of its kind (review/thresholds.ts: open seams, broken members, detached parts,
 * floating, scale), flicker (a note) last; then the larger first.
 */
import type { CompileDiagnosticCode } from "../contracts/compiler";
import type { Assembly, AssemblyPart, ElementId, MapPlan } from "../contracts/plan";
import { placedBox, type PieceGroup, type Placed } from "../arrange";
import { isTile } from "../arrange/assemblyFrame";
import { poseOf } from "../arrange/jointsShape";
import { assemblyFindings } from "../compile/verify/assemblies";
import {
  betweenPartFindings,
  partFindings,
  type CheckedPiece,
  type CheckedThing,
  type PieceFinding,
} from "../compile/verify/joints";
import { withPlanMeasures } from "../palette/planMeasures";
import { generatorProfile } from "../plan/generator";
import { designPieces } from "../resolve/level/assemblies";
import { maxOf, minOf } from "../util/lists";
import { turnedHalfExtents } from "../util/turn";
import type { AssemblyCheckReport } from "./toolContract";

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

const r2 = (v: number): number => Math.round(v * 100) / 100 + 0;

/** The checks of assembly `id` of `plan` on measured probes; null when the plan has no such design to build. */
export function checkAssemblyOnProbes(plan: MapPlan, id: ElementId): AssemblyCheckReport | null {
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
        oneLine: true,
      }),
      ...assemblyFindings(
        id,
        placed.map((p, i) => ({
          pose: items[i]?.pose ?? poseOf(p),
          ...(p.group ? { group: p.group } : {}),
          tile: isTile(p),
        })),
        inAir ? null : 0,
      ),
    ];
    const size = sizeOf(placed);
    const findings: Array<Finding & { rank: number; count: number }> = found.flatMap((f) => {
      const k = CODE_OF.findIndex(([c]) => c === f.code);
      const code = CODE_OF[k]?.[1];
      return code === undefined
        ? []
        : [
            {
              code,
              part: partLabel(design, f.path),
              at: [r2(f.at[0]), r2(f.at[1]), r2(f.at[2])] as const,
              text: f.message,
              rank: k,
              count: f.count,
            },
          ];
    });
    const off = scaleOff(design, size);
    if (off !== null)
      findings.push({
        code: "scale",
        part: "",
        at: [0, r2(size.tall / 2), 0],
        text: off,
        rank: CODE_OF.findIndex(([c]) => c === "scale"),
        count: 1,
      });
    findings.sort((a, b) => a.rank - b.rank || b.count - a.count);
    return {
      measuredOn: "probes",
      pieces: placed.length,
      size,
      findings: findings.map(({ code, part, at, text }) => ({ code, part, at, text })),
    };
  });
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
  const said = axes.map((k) => `${k} ${String(r2(meant[k] ?? 0))}`).join(", ");
  return `${design.name} measures ${String(size.we)} × ${String(size.ns)} × ${String(size.tall)} tiles, meant ${said}`;
}

/**
 * The part a group path is on, as the author names it: the id of the deepest part along the path that has one (not
 * looking into a design it uses: that part is the `use`), else the pointer of the part the path reaches ("" for none).
 * Copies (`#k`) are the part's own.
 */
export function partLabel(design: Assembly, path: string): string {
  const toks = path.replace(/#\d+/g, "").split("/").filter(Boolean);
  let parts: readonly AssemblyPart[] | undefined = design.parts;
  let label = "";
  let pointer = "";
  for (let k = 0; k + 1 < toks.length && parts; k += 2) {
    if (toks[k] !== "parts") break;
    const i = Number(toks[k + 1]);
    const part: AssemblyPart | undefined = parts[i];
    if (!part) break;
    pointer = `${pointer}/parts/${String(i)}`;
    if (part.id !== undefined) label = part.id;
    if ("op" in part && part.op === "use") break;
    parts = "parts" in part ? part.parts : undefined;
  }
  return label !== "" ? label : pointer;
}
