/**
 * A step of several calls, one of which was refused: what was written after it, to build on its result or to look at
 * it, is not run. Run anyway, it came back with a fault of its own ("stale_version", "no placement") that sent the
 * model after the wrong thing, or with a picture of the map as it was before.
 */

/** The calls that change the map. */
const CHANGES: ReadonlySet<string> = new Set(["create_plan", "edit_plan", "write_assembly"]);

/** The calls that look at the map. */
const LOOKS: ReadonlySet<string> = new Set([
  "view_plan",
  "view_map_image",
  "view_build_3d",
  "compile_preview",
]);

/** The step's last change of the map if it was refused, after one more call of the step ran. */
export function refusedAfter(before: string | null, name: string, ok: boolean): string | null {
  if (!CHANGES.has(name)) return before;
  return ok ? null : name;
}

/**
 * Why a call written after a refused change is not run; null: it runs. A look waits for the change; a change waits
 * unless it names the version the map is at (it was not written on top of the refused one).
 */
export function notRun(name: string, input: unknown, refused: string | null, head: number): string | null {
  if (refused === null) return null;
  const base = (input as { baseVersion?: unknown } | null)?.baseVersion;
  if (!LOOKS.has(name) && !(CHANGES.has(name) && typeof base === "number" && base !== head)) return null;
  const at = head > 0 ? `the plan is still v${String(head)}` : "there is still no plan";
  return `Not run: the call before it was refused (${refused}), and ${at}. Put that one right, then call ${name} again.`;
}
