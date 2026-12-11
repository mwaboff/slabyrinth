/**
 * Generator 8: the ops on a plan's assemblies (contracts/ops.ts `set_assembly`, `edit_assembly`, and `remove` naming an
 * assembly), applied to applyOps' draft plan (ops/apply.ts). Whether the result is a valid plan is validation's
 * (plan/assemblies.ts, arrange/assembly.ts through the resolver's checks); these only make the edit or say why not.
 */
import type { Assembly, AssemblyPart, MapPlan } from "../contracts/plan";
import type { AssemblyEdit, OpError } from "../contracts/ops";
import { AssemblyPartSchema } from "../plan/schema";
import { zodIssueToPlanIssue } from "../plan/zodIssues";
import { cloneJson } from "../util/canonical";
import { listForHint } from "../util/strings";

/** Where an assembly op reports (paths below the op) and marks what it changed. */
export interface AssemblyOpSink {
  err(code: OpError["code"], path: string, message: string, hint?: string): void;
  changed(id: string, how: "added" | "updated" | "removed"): void;
}

export const isAssembly = (plan: MapPlan, id: string): boolean =>
  (plan.assemblies ?? []).some((a) => a.id === id);

/** `set_assembly`: the assembly added, or replacing the one of its id. */
export function setAssembly(plan: MapPlan, value: Assembly, sink: AssemblyOpSink): void {
  const list = (plan.assemblies ??= []);
  const at = list.findIndex((a) => a.id === value.id);
  if (at >= 0) {
    list[at] = value;
    sink.changed(value.id, "updated");
  } else {
    list.push(value);
    sink.changed(value.id, "added");
  }
}

/** The placements (stamp ids) and the assemblies (`use`) that build an assembly. */
export function placementsOf(plan: MapPlan, id: string): { stamps: string[]; uses: string[] } {
  const stamps = plan.levels.flatMap((l) =>
    (l.stamps ?? []).filter((s) => s.assembly === id).map((s) => s.id),
  );
  const uses = (plan.assemblies ?? [])
    .filter((a) => a.id !== id && usesIn(a.parts).includes(id))
    .map((a) => a.id);
  return { stamps, uses };
}

function usesIn(parts: readonly AssemblyPart[]): string[] {
  return parts.flatMap((p) => [
    ...("op" in p && p.op === "use" ? [p.assembly] : []),
    ...("parts" in p ? usesIn(p.parts) : []),
  ]);
}

/** `remove` of an assembly: removed when nothing places or uses it, else refused naming what does. */
export function removeAssembly(plan: MapPlan, id: string, sink: AssemblyOpSink): void {
  const { stamps, uses } = placementsOf(plan, id);
  if (stamps.length > 0 || uses.length > 0) {
    const what = [
      ...(stamps.length > 0 ? [`placed by ${listForHint(stamps)}`] : []),
      ...(uses.length > 0 ? [`used by assembly ${listForHint(uses)}`] : []),
    ].join(" and ");
    sink.err(
      "not_applicable",
      "",
      `assembly "${id}" is ${what}`,
      "remove those placements (and uses) first, in this op or an earlier one",
    );
    return;
  }
  plan.assemblies = (plan.assemblies ?? []).filter((a) => a.id !== id);
  if (plan.assemblies.length === 0) delete plan.assemblies;
  dropUnusedSnapshots(plan);
  sink.changed(id, "removed");
}

/**
 * The plan's piece snapshots kept to those an assembly names or a kit's facts name (its joint pieces); with no
 * assemblies left, no snapshots and no kit facts either.
 */
function dropUnusedSnapshots(plan: MapPlan): void {
  if (plan.assemblies === undefined) {
    delete plan.pieces;
    delete plan.kits;
    return;
  }
  if (plan.pieces === undefined) return;
  const named = new Set(plan.assemblies.flatMap((a) => Object.values(a.pieces)));
  const kitText = JSON.stringify(plan.kits ?? {});
  plan.pieces = Object.fromEntries(
    Object.entries(plan.pieces).filter(([uuid]) => named.has(uuid) || kitText.includes(uuid)),
  );
}

/** A part's list and its index there, by part id, at any depth. */
function findPart(
  parts: AssemblyPart[],
  id: string,
): { list: AssemblyPart[]; index: number; part: AssemblyPart } | undefined {
  for (const [index, part] of parts.entries()) {
    if (part.id === id) return { list: parts, index, part };
    if ("parts" in part) {
      const inner = findPart(part.parts, id);
      if (inner) return inner;
    }
  }
  return undefined;
}

/** `edit_assembly`: its edits in order, on a copy; nothing changes when one fails. */
export function editAssembly(
  plan: MapPlan,
  id: string,
  edits: readonly AssemblyEdit[],
  sink: AssemblyOpSink,
): void {
  const list = plan.assemblies ?? [];
  const at = list.findIndex((a) => a.id === id);
  const original = list[at];
  if (original === undefined) {
    sink.err(
      "unknown_id",
      "/id",
      `no assembly "${id}"`,
      `assemblies: ${list.length > 0 ? listForHint(list.map((a) => a.id)) : "(none)"}`,
    );
    return;
  }
  const a = cloneJson(original);
  const state = { failed: false };
  const no = (path: string, code: OpError["code"], message: string, hint: string): void => {
    state.failed = true;
    sink.err(code, path, message, hint);
  };
  edits.forEach((e, i) => {
    const path = `/edits/${i}`;
    if ("pieces" in e) {
      const next = { ...a.pieces, ...e.pieces };
      a.pieces = Object.fromEntries(
        Object.entries(next).filter((kv): kv is [string, string] => kv[1] !== null),
      );
      return;
    }
    if ("add" in e) {
      const into = e.into === undefined ? null : findPart(a.parts, e.into);
      if (e.into !== undefined && (into === null || into === undefined || !("parts" in into.part))) {
        no(`${path}/into`, "unknown_id", `no operator part "${e.into}" with inner parts`, partIds(a));
        return;
      }
      const host = into && "parts" in into.part ? into.part.parts : a.parts;
      if (e.after !== undefined && e.after !== null) {
        const after = findPart(a.parts, e.after);
        if (!after) {
          no(`${path}/after`, "unknown_id", `no part "${e.after}"`, partIds(a));
          return;
        }
        after.list.splice(after.index + 1, 0, e.add);
      } else if (into) host.push(e.add);
      else host.unshift(e.add);
      return;
    }
    const found = findPart(a.parts, e.part);
    if (!found) {
      no(`${path}/part`, "unknown_id", `no part "${e.part}" in assembly "${id}"`, partIds(a));
      return;
    }
    if ("remove" in e) {
      found.list.splice(found.index, 1);
      return;
    }
    const merged: Record<string, unknown> = Object.fromEntries(
      Object.entries({ ...(found.part as unknown as Record<string, unknown>), ...e.set }).filter(
        ([, v]) => v !== null,
      ),
    );
    const parsed = AssemblyPartSchema.safeParse(merged);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const pi = zodIssueToPlanIssue(issue, merged, AssemblyPartSchema);
        no(`${path}/set${pi.path ?? ""}`, "invalid_value", pi.message, pi.hint ?? "");
      }
      return;
    }
    found.list[found.index] = parsed.data;
  });
  if (state.failed) return;
  list[at] = a;
  sink.changed(id, "updated");
}

const partIds = (a: Assembly): string => {
  const ids: string[] = [];
  const walk = (ps: readonly AssemblyPart[]): void => {
    for (const p of ps) {
      if (p.id !== undefined) ids.push(p.id);
      if ("parts" in p) walk(p.parts);
    }
  };
  walk(a.parts);
  return ids.length > 0 ? `part ids: ${listForHint(ids)}` : "give the parts ids (id) to edit them";
};
