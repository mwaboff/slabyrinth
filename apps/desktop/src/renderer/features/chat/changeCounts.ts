/**
 * How many of a turn's plan versions changed the map and how many changed only what Claude builds from pieces (core
 * `assemblyOnlyChange`, the rule main's engine spends its two budgets by), for the limit cards. Each version is read
 * with its parent (plan:getVersion) once per project; a version that cannot be read counts as a map change, as every
 * version did before the two budgets.
 */
import { useEffect, useState } from "react";
import { assemblyOnlyChange } from "@slabyrinth/core/agent";
import type { MapPlan } from "@slabyrinth/core/contracts/plan";
import { tryCall } from "../../bridge/client";
import { useProject } from "../../stores/project";

export interface ChangeCounts {
  map: number;
  assembly: number;
}

const plans = new Map<string, Promise<MapPlan | null>>();
const planAt = (projectId: string, version: number): Promise<MapPlan | null> => {
  if (version <= 0) return Promise.resolve(null);
  const key = `${projectId}:${String(version)}`;
  let p = plans.get(key);
  if (!p) {
    p = tryCall("plan:getVersion", { version })
      .then((r) => (r.ok && typeof r.value === "object" && r.value !== null ? r.value : null))
      .catch(() => null);
    plans.set(key, p);
  }
  return p;
};

/** Whether `version` changed only assemblies and their placements against its parent. */
async function assemblyOnly(projectId: string, version: number): Promise<boolean> {
  const row = useProject.getState().snap?.versions.find((v) => v.number === version);
  const [before, after] = await Promise.all([
    planAt(projectId, row?.parentNumber ?? version - 1),
    planAt(projectId, version),
  ]);
  return after !== null && before !== null && assemblyOnlyChange(before, after);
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
