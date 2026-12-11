/**
 * Generator 8 (`assemblies`): which pieces of the map's assembly placements are built, decided once for the whole map
 * where its total is known (compile/realize.ts, before any level is laid):
 *   missing  a piece the user's catalog lacks (AssetAvailability "missing"; with no catalog every piece is present) is
 *            dropped, `verify_assembly_piece_missing` (warning) naming the placement and the piece;
 *   cap      the map's assembly pieces past PLAN_LIMITS.assemblyPiecesPerMap are thinned, finest tier first
 *            (arrange/budget.ts thin, the same draw every time), `verify_assembly_cap` (warning).
 * Nothing else is read: no palette, no catalog beyond availability, so the same plan builds the same pieces anywhere
 * the pieces are present. Assemblies keep their own budget, apart from the recipes' per-level cap.
 */
import type { CompileDiagnosticCode, CompileEstimate, PaletteCatalog } from "../../contracts/compiler";
import { PLAN_LIMITS } from "../../contracts/plan";
import type { ResolvedArrangementPiece, ResolvedPlan } from "../../contracts/resolved";
import { thin } from "../../arrange";
import { turnedHalfExtents } from "../../util/turn";
import type { AddDiag } from "./context";

/** The codes this file emits (VERIFY_CODES lists them). */
export const ASSEMBLY_CODES = [
  "verify_assembly_piece_missing",
  "verify_assembly_cap",
] as const satisfies readonly CompileDiagnosticCode[];

/** By instance id, the indices of its pieces that are built (absent: an instance of no assembly, every piece). */
export type AssemblyKept = ReadonlyMap<string, ReadonlySet<number>>;

export function keptAssemblyPieces(
  resolved: ResolvedPlan,
  palettes: PaletteCatalog,
  addDiag: AddDiag,
  cap: number = PLAN_LIMITS.assemblyPiecesPerMap,
): AssemblyKept {
  const present: Array<{ inst: string; i: number; tier?: number }> = [];
  const kept = new Map<string, Set<number>>();
  for (const L of resolved.levels)
    for (const inst of L.arrangements ?? []) {
      if (inst.assembly === undefined) continue;
      kept.set(inst.id, new Set());
      const missing = new Map<string, string>();
      inst.pieces.forEach((p, i) => {
        if (palettes.availability.status(p.asset) === "missing") {
          missing.set(p.asset, p.snapshot?.name ?? p.asset);
          return;
        }
        present.push({ inst: inst.id, i, ...(p.tier !== undefined ? { tier: p.tier } : {}) });
      });
      for (const [asset, name] of missing)
        addDiag({
          severity: "warning",
          code: "verify_assembly_piece_missing",
          message: `Placement ${inst.id} of assembly "${inst.assembly}": "${name}" (${asset}) is not in your TaleSpire; its pieces were dropped`,
          levelId: L.id,
          elementId: inst.id,
          hint: "pick another piece for it in the assembly (find_pieces like the missing one)",
        });
    }
  const built = present.length > cap ? thin(present, { cap, seed: "assemblies" }) : present;
  if (built.length < present.length)
    addDiag({
      severity: "warning",
      code: "verify_assembly_cap",
      message: `The map's assemblies place ${present.length} pieces, more than the ${cap} a map may hold; ${present.length - built.length} of the finest detail were left out`,
      hint: "use fewer placements, or mark fine parts detail and simplify the designs",
    });
  for (const k of built) kept.get(k.inst)?.add(k.i);
  return kept;
}

/**
 * Each assembly as built (CompileEstimate.assemblies), in the order the map first places it: its placements, the
 * pieces the build placed of them, the pieces dropped as not in the user's catalog, and its size at turn 0 (tiles,
 * its pieces' colliders, one placement's). Absent when the map places none.
 */
export function assemblyEstimate(
  resolved: ResolvedPlan,
  placedBy: ReadonlyMap<string, number>,
  palettes: PaletteCatalog,
  names: ReadonlyMap<string, string>,
): NonNullable<CompileEstimate["assemblies"]> | undefined {
  const out = new Map<string, NonNullable<CompileEstimate["assemblies"]>[number]>();
  for (const L of resolved.levels)
    for (const inst of L.arrangements ?? []) {
      const id = inst.assembly;
      if (id === undefined) continue;
      const missing = inst.pieces.filter((p) => palettes.availability.status(p.asset) === "missing").length;
      const had = out.get(id);
      if (had) {
        had.placements++;
        had.pieces += placedBy.get(inst.id) ?? 0;
        had.missing += missing;
        continue;
      }
      out.set(id, {
        id,
        name: names.get(id) ?? id,
        placements: 1,
        pieces: placedBy.get(inst.id) ?? 0,
        missing,
        size: sizeOf(inst.pieces),
      });
    }
  return out.size > 0 ? [...out.values()] : undefined;
}

/** The box round an instance's pieces in its own frame (turn 0), tiles: west-east, north-south, tall. */
function sizeOf(pieces: readonly ResolvedArrangementPiece[]): { we: number; ns: number; tall: number } {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of pieces) {
    const s = p.snapshot?.size;
    if (!s) continue;
    const h = turnedHalfExtents(s.x, s.z, p.yaw);
    const box = [
      [p.x - h.x, p.x + h.x],
      [p.y, p.y + s.y],
      [p.z - h.z, p.z + h.z],
    ] as const;
    box.forEach(([a, b], k) => {
      lo[k] = Math.min(lo[k] ?? a, a);
      hi[k] = Math.max(hi[k] ?? b, b);
    });
  }
  const span = (k: number): number => Math.round(Math.max(0, (hi[k] ?? 0) - (lo[k] ?? 0)) * 100) / 100;
  return { we: span(0), ns: span(2), tall: span(1) };
}
