/**
 * The model's tools work a plan out (resolve it) once. Its checks, its changed-area views, its design review, its issue
 * maps and the check at the end of the turn all ask for the resolve of the same plan, and each used to work it out
 * again on the main process, where the window waits for it. The last two plans are kept: the one before a change and
 * the one after. A resolve belongs to the palettes object it was made with, and is matched by the plan's content (the
 * checks are handed a parsed copy), so a stale one is never taken; one that throws is not kept.
 */
import type { MapPlan } from "@slabyrinth/core/contracts/plan";
import type { PaletteCatalog } from "@slabyrinth/core/contracts/compiler";
import type { ResolvedPlan } from "@slabyrinth/core/contracts/resolved";
import { defaultExecutorPorts, type ExecutorPorts } from "@slabyrinth/core/agent";
import { sizeLimits, validatePlan } from "@slabyrinth/core/plan";
import { planRules, resolvePlan } from "@slabyrinth/core/resolve";
import { canonicalJson } from "@slabyrinth/core/util";

const KEPT = 2;

export function resolveOncePorts(): ExecutorPorts {
  /** Last used first. */
  let kept: Array<{ key: string; palettes: PaletteCatalog; resolved: ResolvedPlan }> = [];
  const once = (plan: MapPlan, palettes: PaletteCatalog): ResolvedPlan => {
    const key = canonicalJson(plan);
    const entry = kept.find((k) => k.palettes === palettes && k.key === key) ?? {
      key,
      palettes,
      resolved: resolvePlan(plan, palettes),
    };
    kept = [entry, ...kept.filter((k) => k !== entry)].slice(0, KEPT);
    return entry.resolved;
  };
  /** For the checks: nothing when it throws, so that they resolve for themselves and say why it cannot be done. */
  const onceOrNone = (plan: MapPlan, palettes: PaletteCatalog): ResolvedPlan | undefined => {
    try {
      return once(plan, palettes);
    } catch {
      return undefined;
    }
  };
  return {
    ...defaultExecutorPorts,
    resolvePlan: (plan, palettes, version) => ({ ...once(plan, palettes), planVersion: version }),
    validatePlan: (input, ctx) =>
      validatePlan(input, {
        checks: planRules(ctx.palettes, { resolvedFor: (plan) => onceOrNone(plan, ctx.palettes) }).checks,
        ...(ctx.themes !== undefined ? { themes: ctx.themes } : {}),
        ...(ctx.sizeTier !== undefined ? { limits: sizeLimits(ctx.sizeTier) } : {}),
      }),
  };
}
