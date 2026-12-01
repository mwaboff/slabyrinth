/**
 * The plan word `Level.objects` (generator 7, switch `composedObjects`) reaching the build: the first step of
 * resolvePlan. Each level's objects become site specs (the object and its level) and the plan without them goes to the
 * site stage (resolve/objectSite.ts `resolveWithObjects`), which adds the decks and rooms aboard, resolves, and places
 * the pieces the makers build. A plan with no objects, or below generator 7, resolves as before.
 */
import type { MapPlan } from "../contracts/plan";
import type { ObjectSpec } from "./objectSite";

/** The objects of every level, each with the level whose floor its main deck stands at, in plan order. */
export function planObjectSpecs(plan: MapPlan): ObjectSpec[] {
  return plan.levels.flatMap((lv) => (lv.objects ?? []).map((o) => ({ ...o, level: lv.id })));
}

/** The plan with no level carrying objects (what the site stage expands and resolves). */
export function withoutObjects(plan: MapPlan): MapPlan {
  return {
    ...plan,
    levels: plan.levels.map((lv) => {
      if (lv.objects === undefined) return lv;
      const rest = { ...lv };
      delete rest.objects;
      return rest;
    }),
  };
}
