import type { Severity } from "../contracts/plan";

/** How bad a severity is: error 2, warning 1, info 0. */
export function severityRank(s: Severity): number {
  return s === "error" ? 2 : s === "warning" ? 1 : 0;
}

/** The worse of two severities (error > warning > info). */
export function worseSeverity(a: Severity, b: Severity): Severity {
  return severityRank(b) > severityRank(a) ? b : a;
}
