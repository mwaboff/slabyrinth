/**
 * Generator 8: what a plan version changed of the things built from pieces, the one rule the app spends its two
 * per-message budgets by (main's engine) and counts them by (the renderer's limit cards): a version that changes only
 * assemblies, their placements and what the app writes for them is an assembly change, any other a map change.
 */
import type { MapPlan } from "../contracts/plan";
import { canonicalJson } from "../util/canonical";

/**
 * The plan without its assemblies, their placements and what the app writes for them (the piece and kit snapshots):
 * what a map change changes.
 */
function mapPart(plan: MapPlan): string {
  const rest: Partial<MapPlan> = { ...plan, levels: plan.levels.map((l) => ({ ...l, stamps: [] })) };
  delete rest.assemblies;
  delete rest.pieces;
  delete rest.kits;
  return canonicalJson(rest);
}

/**
 * Whether the version `after` changes only assemblies and their placements against `before` (it spends the assembly
 * budget, not the map's). A first plan (no `before`) is a map change.
 */
export function assemblyOnlyChange(before: MapPlan | null, after: MapPlan): boolean {
  return before !== null && mapPart(before) === mapPart(after);
}

/** The assemblies `after` adds or changes against `before` (their designs; a placement moved is not a change of it). */
export function changedDesigns(before: MapPlan | null, after: MapPlan): string[] {
  const was = new Map((before?.assemblies ?? []).map((a) => [a.id, canonicalJson(a)]));
  return (after.assemblies ?? []).filter((a) => was.get(a.id) !== canonicalJson(a)).map((a) => a.id);
}
