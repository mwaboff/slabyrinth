/**
 * Generator 8 (tools-1.14.0 on): what one GM message may spend, told to the model, and what it changed unseen. The app
 * holds the limits (apps/desktop shared/agentSettings.ts turnLimits); core says which versions spend which budget, which
 * assemblies a version changed and which one a close-up shows, and writes the lines the model reads (02-contract-text
 * §3.7 and §6, signed).
 */
import type { MapPlan } from "../contracts/plan";
import { canonicalJson } from "../util/canonical";
import { offersCloseUps } from "./toolRun/view3dTool";

/**
 * Whether a conversation on `toolsVersion` has the generator-8 budgets and is told what is left of them: exactly when
 * its tools offer close-ups (tools-1.14.0 on). Older conversations keep one revision limit, one picture budget and the
 * old step limit, and are told nothing.
 */
export const tellsBudgets = (toolsVersion: string | undefined): boolean => offersCloseUps(toolsVersion);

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

/** The assembly a close-up shows (close:<placement id> or design:<assembly id>), or null for any other view. */
export function closeUpAssembly(plan: MapPlan | null, shot: string): string | null {
  if (shot.startsWith("design:")) return shot.slice("design:".length);
  if (!shot.startsWith("close:")) return null;
  const id = shot.slice("close:".length);
  for (const l of plan?.levels ?? [])
    for (const s of l.stamps ?? []) if (s.id === id) return s.assembly ?? null;
  return null;
}

/** An assembly's name in `plan` (its id when it has none or is gone). */
export function assemblyName(plan: MapPlan | null, id: string): string {
  return plan?.assemblies?.find((a) => a.id === id)?.name ?? id;
}

/** The view that shows an assembly: its first placement's close-up, or the design alone before it is placed. */
export function lookAt(plan: MapPlan | null, id: string): string {
  for (const l of plan?.levels ?? [])
    for (const s of l.stamps ?? []) if (s.assembly === id) return `close:${s.id}`;
  return `design:${id}`;
}

/** What is left of one message's budgets. */
export interface BudgetsLeft {
  mapChanges: number;
  assemblyChanges: number;
  pictures: number;
  closeUps: number;
}

/**
 * The last line of a result that committed a version or made a picture (§3.7, signed): what is left this message, and
 * after a close-up or an assembly write how many close-ups are left for that assembly.
 */
export function leftLine(left: BudgetsLeft, forOne?: { closeUps: number; name: string }): string {
  const one = forOne === undefined ? "" : ` (${String(forOne.closeUps)} for ${forOne.name})`;
  return `Left this message: map changes ${String(left.mapChanges)}, assembly changes ${String(left.assemblyChanges)}, pictures ${String(left.pictures)}, close-ups ${String(left.closeUps)}${one}.`;
}

/** A close-up refused because the message's close-ups are spent (new working text; view_build_3d's error message). */
export const noMoreCloseUps = (allowed: number): string =>
  `no more close-ups for this message (the GM allows ${String(allowed)} per message)`;

/** A close-up refused because one assembly's close-ups for the message are spent (new working text). */
export const noMoreCloseUpsOf = (name: string, perAssembly: number): string =>
  `no more close-ups of ${name} for this message (at most ${String(perAssembly)} per assembly)`;

/**
 * The app's one nudge in a turn (§6, signed) for an assembly changed after the model's last look at it: `looked`, the
 * version it last looked at (null: it has not looked at it in this conversation), `now` the head version.
 */
export function unseenLine(name: string, looked: number | null, now: number, view: string): string {
  const when =
    looked === null
      ? `You wrote ${name} (now v${String(now)}) and have not looked at it yet.`
      : `You changed ${name} after your last look at it (v${String(looked)}, now v${String(now)}).`;
  return `${when} Look at it with view_build_3d ${view} and fix what you see, or tell the GM why not.`;
}
