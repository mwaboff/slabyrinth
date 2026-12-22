/**
 * What the plan check found, as the GM reads it. Core's approval gate decides what counts as a problem, and every
 * count on screen (the chip, the approve popover, the build page, the chat) is taken from here, so they all agree.
 */
import { approvalGate, type GatedIssue } from "@slabyrinth/core/plan";

export interface PlanCheck<I extends GatedIssue> {
  /** What the GM has to fix or accept to approve; what can't be built stands first. */
  problems: I[];
  /** Worth a look; never in the way. */
  warnings: I[];
  notes: I[];
  /** False: one of the problems stops the build, so there is nothing to accept. */
  buildable: boolean;
}

export function planCheck<I extends GatedIssue>(issues: readonly I[]): PlanCheck<I> {
  const gate = approvalGate(issues, false);
  const broken = approvalGate(issues, true).blocking;
  return {
    problems: [...broken, ...gate.blocking.filter((i) => !broken.includes(i))],
    warnings: gate.checks.warnings,
    notes: gate.checks.info,
    buildable: broken.length === 0,
  };
}

/** "7 problems", "1 problem". */
export const counted = (n: number, one: string): string => `${String(n)} ${one}${n === 1 ? "" : "s"}`;

/** "7 problems · 4 warnings"; empty when the plan is clean. */
export function countsText(c: Pick<PlanCheck<GatedIssue>, "problems" | "warnings">): string {
  return [
    c.problems.length > 0 ? counted(c.problems.length, "problem") : "",
    c.warnings.length > 0 ? counted(c.warnings.length, "warning") : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
