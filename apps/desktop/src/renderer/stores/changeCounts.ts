/**
 * How many of a turn's plan versions changed the map and how many changed only what Claude builds from pieces (core
 * `versionBudget`, the rule main's engine spends its two budgets by), for the limit cards. Each version is read
 * with its parent (plan:getVersion) once per project; a version that cannot be read counts as a map change, as every
 * version did before the two budgets.
 */
import { useEffect, useState } from "react";
import { versionBudget } from "@slabyrinth/core/plan";
import type { MapPlan } from "@slabyrinth/core/contracts/plan";
import { tryCall } from "../bridge/client";
import { useProject } from "./project";

export interface ChangeCounts {
  map: number;
  assembly: number;
}

/** The plans read, by project and version (a version's plan never changes; one that could not be read is not kept). */
const plans = new Map<string, Promise<MapPlan | null>>();
const planAt = (projectId: string, version: number): Promise<MapPlan | null> => {
  if (version <= 0) return Promise.resolve(null);
  const key = `${projectId}:${String(version)}`;
  const kept = plans.get(key);
  if (kept) return kept;
  // (a bridge that answers with no plan, or none at all, counts the version as a map change)
  const p = Promise.resolve()
    .then(() => tryCall("plan:getVersion", { version }))
    .then((r) => (r.ok ? ((r.value as MapPlan | undefined) ?? null) : null))
    .catch((err: unknown) => {
      console.warn(`reading v${String(version)} for the limit card failed: ${String(err)}`);
      return null;
    });
  plans.set(key, p);
  void p.then((plan) => {
    if (plan === null) plans.delete(key);
  });
  return p;
};

/**
 * Whether `version` spent the assembly budget (core `versionBudget`, the engine's gate). The snapshot does not carry
 * the conversation's tools version, so the gate is read as open; a conversation without the two budgets cannot make an
 * assembly change (no write_assembly, and a placement needs a design), and a version that changes nothing is a map
 * change either way.
 */
async function assemblyOnly(projectId: string, version: number): Promise<boolean> {
  const row = useProject.getState().snap?.versions.find((v) => v.number === version);
  const [before, after] = await Promise.all([
    planAt(projectId, row?.parentNumber ?? version - 1),
    planAt(projectId, version),
  ]);
  // told = true for every conversation: an older tools version cannot make an assembly-only version (core tools.test)
  return after !== null && before !== null && versionBudget(true, before, after) === "assembly";
}

/** The counts of `versions` (all map changes until read). */
export async function changeCounts(versions: readonly number[]): Promise<ChangeCounts> {
  const projectId = useProject.getState().snap?.projectId ?? "";
  const only = await Promise.all(versions.map((v) => assemblyOnly(projectId, v)));
  const assembly = only.filter(Boolean).length;
  return { map: versions.length - assembly, assembly };
}

/** The counts of a turn's versions: every version a map change until they are read. */
export function useChangeCounts(versions: readonly number[]): ChangeCounts {
  const key = versions.join(",");
  const [counts, setCounts] = useState<{ key: string; c: ChangeCounts } | null>(null);
  useEffect(() => {
    let alive = true;
    void changeCounts(key === "" ? [] : key.split(",").map(Number)).then((c) => {
      if (alive) setCounts({ key, c });
    });
    return () => {
      alive = false;
    };
  }, [key]);
  return counts?.key === key ? counts.c : { map: versions.length, assembly: 0 };
}
