/**
 * A hint that names a concrete op must clear what it is the fix for: followed exactly, the op it names gives that way
 * up. The open-ground walk's unreachable warning (resolve/playability.ts checkGroundReach, its hint from `wayOnto`)
 * names a stairs op across one rise; the sweep applies it at each width the hint allows and fails the build when a
 * warning still names that same op or that same rise (the stairs were walled over, laid elsewhere, or not seen by the
 * walk).
 *
 * What this does not ask: that the whole warning goes. The rise named can lead to ground that is itself cut off (a
 * second terrace below, a ragged bank), and then the warning comes back for the next rise down: the hint made progress.
 * Holding the warning itself to "gone" needs the hint to name every rise on the way (a chain of ops).
 */
import type { MapPlan, PlanIssue, TerrainOp } from "../../src/contracts/plan";
import { bundledPalettes } from "../../src/palette";
import { checkPlayability, resolvePlan } from "../../src/resolve/index";

/** The stairs op an unreachable warning's hint names, with the widths it allows. */
const STAIRS_HINT =
  /add a stairs op from \[(-?\d+),(-?\d+)\] to \[(-?\d+),(-?\d+)\] \(width (\d+) or (\d+)\)/;

/** The op's identity in a hint: its from and to. */
const named = (hint: string | undefined): string | undefined =>
  STAIRS_HINT.exec(hint ?? "")
    ?.slice(1, 5)
    .join(",");

/** The rise a warning's message names ("the 2-tile rise between 18,13 and 18,12"), so the model never reads it again. */
const riseOf = (message: string): string | undefined =>
  /the [\d.]+-tile rise between (-?\d+,-?\d+) and (-?\d+,-?\d+)/.exec(message)?.slice(1, 3).join(" ");

/** Each width of each stairs op the unreachable warnings among `issues` name, as a plan with that op added. */
export function hintedStairs(
  plan: MapPlan,
  issues: readonly PlanIssue[],
): Array<{ issue: PlanIssue; width: number; plan: MapPlan }> {
  const out: Array<{ issue: PlanIssue; width: number; plan: MapPlan }> = [];
  for (const issue of issues) {
    if (issue.code !== "unreachable") continue;
    const m = STAIRS_HINT.exec(issue.hint ?? "");
    const li = plan.levels.findIndex((l) => l.id === issue.levelId);
    if (!m || li < 0) continue;
    for (const width of [Number(m[5]), Number(m[6])]) {
      const p = structuredClone(plan);
      const op = {
        id: "hinted_stairs",
        op: "stairs",
        from: [Number(m[1]), Number(m[2])],
        to: [Number(m[3]), Number(m[4])],
        width,
      } as TerrainOp;
      p.levels[li]?.terrain.push(op);
      out.push({ issue, width, plan: p });
    }
  }
  return out;
}

/**
 * The hinted stairs ops among `issues` that, added to `plan` exactly as the hint says, leave a warning naming the same
 * op or the same rise: one line each, empty when every hint clears its rise.
 */
export function hintsLeftStanding(plan: MapPlan, issues: readonly PlanIssue[]): string[] {
  const pal = bundledPalettes();
  const out: string[] = [];
  for (const h of hintedStairs(plan, issues)) {
    const op = named(h.issue.hint);
    const rise = riseOf(h.issue.message);
    const after = checkPlayability(h.plan, resolvePlan(h.plan, pal)).find(
      (a) =>
        a.code === "unreachable" &&
        a.levelId === h.issue.levelId &&
        (named(a.hint) === op || (rise !== undefined && riseOf(a.message) === rise)),
    );
    if (after) out.push(`width ${String(h.width)}: ${h.issue.message} (hint: ${h.issue.hint ?? ""})`);
  }
  return out;
}
