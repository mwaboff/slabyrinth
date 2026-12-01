/**
 * The plan word `Level.objects` (generator 7, switch `composedObjects`) reaching the build: the first step of
 * resolvePlan. Each level's objects become site specs (the object and its level) and the plan without them goes to the
 * site stage (resolve/objectSite.ts `resolveWithObjects`), which adds the decks and rooms aboard, resolves, and places
 * the pieces the makers build. A plan with no objects, or below generator 7, resolves as before.
 *
 * What the model is told is in its own plan's words: an object's placement is checked on its whole footprint (off the
 * map, over another object, over a room or a building of the plan) as one error naming the object; a part its maker
 * built nothing for is a warning naming the part and why; and every issue about an element the site stage made (a deck,
 * a room aboard, a ladder, a level under or over the decks) is reported against the object that made it, with its
 * path in the plan, never an id or a path the plan does not have.
 */
import type { MapPlan, PlanIssue, Severity, Vec2 } from "../contracts/plan";
import type { ResolvedPlan } from "../contracts/resolved";
import { forEachMaskCell } from "../gen/mask";
import { rasterizeShape } from "../gen/shapes";
import type { ResolvePalettes } from "../palette/resolve";
import { maxOf } from "../util/lists";
import type { CompileDiagnostic, CompileEstimate } from "../contracts/compiler";
import { resolveWithObjects, siteLevelNames, type ObjectSite, type ObjectSpec } from "./objectSite";
import type { ResolveOptions } from "./resolvePlan";
import { resolvedHash } from "./resolvePlan";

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

/** Area kinds of the plan a hull may never stand over. */
const ENCLOSED = new Set(["room", "building", "corridor", "cave"]);

/** Where an object is in the plan: its level, its index there, its JSON pointer. */
interface ObjectAt {
  readonly id: string;
  readonly level: string;
  readonly path: string;
}

function objectsAt(plan: MapPlan): Map<string, ObjectAt> {
  const out = new Map<string, ObjectAt>();
  plan.levels.forEach((lv, li) => {
    (lv.objects ?? []).forEach((o, oi) => {
      out.set(o.id, { id: o.id, level: lv.id, path: `/levels/${li}/objects/${oi}` });
    });
  });
  return out;
}

const key = (c: Vec2): string => `${c[0]},${c[1]}`;

/** Placement errors on an object's whole footprint (see the file header), by object id. */
function placementIssues(plan: MapPlan, resolved: ResolvedPlan, sites: readonly ObjectSite[]): PlanIssue[] {
  const where = objectsAt(plan);
  const out: PlanIssue[] = [];
  const err = (s: ObjectSite, message: string, hint: string): void => {
    const at = where.get(s.spec.id);
    out.push({
      severity: "error",
      code: "object_invalid",
      message,
      hint,
      elementId: s.spec.id,
      levelId: s.spec.level,
      ...(at ? { path: at.path } : {}),
    });
  };
  for (const s of sites) {
    const lv = plan.levels.find((l) => l.id === s.spec.level);
    if (!lv) continue;
    const b = lv.bounds;
    const foot = s.placed.footprint;
    const past = (f: (c: Vec2) => number): number => Math.max(0, maxOf(foot.map(f)));
    const west = past((c) => b.x - c[0]);
    const east = past((c) => c[0] - (b.x + b.w - 1));
    const north = past((c) => b.y - c[1]);
    const south = past((c) => c[1] - (b.y + b.h - 1));
    const out1 = [
      west > 0 ? `${west} cells past the west edge` : "",
      east > 0 ? `${east} cells past the east edge` : "",
      north > 0 ? `${north} cells past the north edge` : "",
      south > 0 ? `${south} cells past the south edge` : "",
    ].filter(Boolean);
    if (out1.length > 0) {
      const to: Vec2 = [s.anchor.at[0] + west - east, s.anchor.at[1] + north - south];
      err(
        s,
        `object "${s.spec.id}" sticks out of level "${lv.id}": its hull reaches ${out1.join(" and ")}`,
        `move it to at: [${to.join(", ")}], turn it, or make it shorter`,
      );
      continue;
    }
    // over a room, a building, a corridor or a cave of the plan (its own shape: the site's decks paint over it)
    {
      const footSet = new Set(foot.map(key));
      const clip = { x0: b.x, y0: b.y, x1: b.x + b.w - 1, y1: b.y + b.h - 1 };
      const hit = new Set<string>();
      for (const a of lv.areas) {
        if (!ENCLOSED.has(a.kind)) continue;
        forEachMaskCell(rasterizeShape(a.shape, { planSeed: plan.seed, clip }), (x, y) => {
          if (footSet.has(`${x},${y}`)) hit.add(a.id);
        });
      }
      for (const st of resolved.levels.find((l) => l.id === lv.id)?.structures ?? [])
        if (st.cells.some((c) => footSet.has(key(c)))) hit.add(st.id);
      if (hit.size > 0)
        err(
          s,
          `object "${s.spec.id}" stands over ${[...hit].map((h) => `"${h}"`).join(", ")} of the plan: a hull cannot share cells with a room or a building`,
          "move the object into open water beside dry ground, or move the room",
        );
    }
  }
  // two hulls over each other
  for (let i = 0; i < sites.length; i++)
    for (let j = i + 1; j < sites.length; j++) {
      const a = sites[i] as ObjectSite;
      const c = sites[j] as ObjectSite;
      if (a.spec.level !== c.spec.level) continue;
      const fa = new Set(a.placed.footprint.map(key));
      const n = c.placed.footprint.filter((q) => fa.has(key(q))).length;
      if (n > 0)
        err(
          c,
          `object "${c.spec.id}" overlaps object "${a.spec.id}" by ${n} cells`,
          `move "${c.spec.id}" clear of "${a.spec.id}" (their hulls cannot share cells)`,
        );
    }
  return out;
}

/** A warning for every part its maker built nothing for, naming the part and why. */
function unbuiltIssues(plan: MapPlan, sites: readonly ObjectSite[]): PlanIssue[] {
  const where = objectsAt(plan);
  return sites.flatMap((s) => {
    const at = where.get(s.spec.id);
    return s.built.unbuilt.map((u): PlanIssue => {
      const pi = s.spec.parts.findIndex((p) => p.id === u.part);
      return {
        severity: "warning",
        code: "object_part_unbuilt",
        message: `object "${s.spec.id}" part "${u.part}" was built from nothing: ${u.why}`,
        hint: `remove the part, or change what it needs`,
        elementId: s.spec.id,
        levelId: s.spec.level,
        ...(at ? { path: `${at.path}/parts/${pi}` } : {}),
      };
    });
  });
}

/** The object a site-made element id belongs to ("tern~hold-1", "tern#2", "tern@landing"), else null. */
function ownerOf(id: string | undefined, objects: ReadonlyMap<string, ObjectAt>): string | null {
  if (id === undefined) return null;
  const m = /^([a-z][a-z0-9_]*)[~#@.]/.exec(id);
  return m?.[1] !== undefined && objects.has(m[1]) ? m[1] : null;
}

/**
 * A text with every site-made id in the plan's words: an object's own element "tern~cabin-aft~door" reads "tern's cabin
 * aft door", a level the site stage added "landing~below" reads by its name ("Landing, below decks").
 */
export function scrubSiteIds(text: string, plan: MapPlan, levelNames: ReadonlyMap<string, string>): string {
  const objects = objectsAt(plan);
  return text.replace(/\b([a-z][a-z0-9_]*)([~#@][A-Za-z0-9_~#@-]+)/g, (whole, head: string) => {
    if (levelNames.has(whole)) return levelNames.get(whole) as string;
    if (!objects.has(head)) return whole;
    const words = whole
      .slice(head.length + 1)
      .replace(/#\d+$/, "")
      .replace(/[~#@_-]+/g, " ")
      .trim();
    return words ? `${head}'s ${words}` : head;
  });
}

/**
 * Every issue in the plan's own words (see the file header): an issue about a site-made element is reported against
 * its object (its id, its path, its level); the "can't be reached" of an object's decks and rooms is one warning per
 * object saying what to change; an object with a placement error is reported by that error alone.
 */
export function objectIssues(
  plan: MapPlan,
  resolved: ResolvedPlan,
  issues: readonly PlanIssue[],
): PlanIssue[] {
  const objects = objectsAt(plan);
  if (objects.size === 0) return [...issues];
  const planLevels = new Set(plan.levels.map((l) => l.id));
  const levelNames = new Map(resolved.levels.filter((l) => !planLevels.has(l.id)).map((l) => [l.id, l.name]));
  const misplaced = new Set(
    issues
      .filter((i) => i.code === "object_invalid" && i.elementId !== undefined)
      .map((i) => i.elementId as string),
  );
  const unreachable = new Map<string, Severity>();
  const out: PlanIssue[] = [];
  for (const is of issues) {
    const owner = objects.has(is.elementId ?? "") ? (is.elementId as string) : ownerOf(is.elementId, objects);
    const siteLevel = is.levelId !== undefined && !planLevels.has(is.levelId);
    if (owner === null && !siteLevel) {
      out.push(is);
      continue;
    }
    if (owner !== null && misplaced.has(owner) && is.code !== "object_invalid") continue;
    if (owner !== null && is.code === "unreachable") {
      unreachable.set(
        owner,
        is.severity === "error" || unreachable.get(owner) === "error" ? "error" : is.severity,
      );
      continue;
    }
    const at = owner !== null ? objects.get(owner) : undefined;
    const level = at?.level ?? (is.levelId !== undefined ? is.levelId.split("~")[0] : undefined);
    const rest: PlanIssue = { ...is };
    delete rest.cell;
    const mapped: PlanIssue = {
      ...rest,
      message: scrubSiteIds(is.message, plan, levelNames),
      ...(is.hint !== undefined ? { hint: scrubSiteIds(is.hint, plan, levelNames) } : {}),
      ...(owner !== null ? { elementId: owner } : {}),
      ...(level !== undefined ? { levelId: level } : {}),
      ...(at ? { path: is.path?.startsWith(at.path) ? is.path : at.path } : {}),
      ...(is.cell !== undefined && !siteLevel ? { cell: is.cell } : {}),
    };
    if (!at && mapped.path !== undefined && /\/-1(\/|$)/.test(mapped.path)) delete mapped.path;
    out.push(mapped);
  }
  for (const [owner, severity] of unreachable) {
    const at = objects.get(owner) as ObjectAt;
    out.push({
      severity,
      code: "unreachable",
      message: `object "${owner}": its decks and rooms cannot be reached from the map: no gangway reaches dry ground of level "${at.level}" from its main deck`,
      hint: "boardFrom faces open water or no dry ground lies within 3 cells of that side: use the other side, turn the object, or move it beside a quay or a shore",
      elementId: owner,
      levelId: at.level,
      path: at.path,
    });
  }
  return out;
}

/**
 * A build estimate in the plan's own words (compile_preview): a diagnostic about a site-made element names its object,
 * its words read the site's levels by name, and a site-made level's pieces count with the plan level its object is on.
 */
export function estimateInPlanWords(plan: MapPlan, est: CompileEstimate): CompileEstimate {
  const objects = objectsAt(plan);
  if (objects.size === 0) return est;
  const names = siteLevelNames(plan);
  const planLevel = (id: string): string => (names.has(id) ? (id.split("~")[0] as string) : id);
  const owner = (id: string): string => ownerOf(id, objects) ?? id;
  const diagnostics = est.diagnostics.map((d): CompileDiagnostic => {
    const out: CompileDiagnostic = {
      ...d,
      message: scrubSiteIds(d.message, plan, names),
      ...(d.hint !== undefined ? { hint: scrubSiteIds(d.hint, plan, names) } : {}),
      ...(d.levelId !== undefined ? { levelId: planLevel(d.levelId) } : {}),
      ...(d.elementId !== undefined ? { elementId: owner(d.elementId) } : {}),
      ...(d.elementIds !== undefined ? { elementIds: [...new Set(d.elementIds.map(owner))] } : {}),
    };
    if (d.levelId !== undefined && names.has(d.levelId)) delete out.cell;
    return out;
  });
  const perLevel = new Map<string, CompileEstimate["perLevel"][number]>();
  for (const l of est.perLevel) {
    const id = planLevel(l.levelId);
    const was = perLevel.get(id);
    perLevel.set(
      id,
      was
        ? {
            ...was,
            assets: was.assets + l.assets,
            estimatedChunks: Math.max(was.estimatedChunks, l.estimatedChunks),
          }
        : { ...l, levelId: id },
    );
  }
  return { ...est, diagnostics, perLevel: [...perLevel.values()] };
}

/**
 * resolvePlan's step 0 (see the file header). A level filter keeps the levels asked for and the levels the site stage
 * added for objects written on them (an object belongs to the plan level it is written on: asking for that level
 * builds the whole object), so an estimate or a preview of one level counts every piece of its objects.
 */
export function resolvePlanObjects(
  plan: MapPlan,
  specs: readonly ObjectSpec[],
  palettes: ResolvePalettes,
  opts: ResolveOptions,
): ResolvedPlan {
  const { levels: only, ...rest } = opts;
  const r = resolveWithObjects(withoutObjects(plan), specs, palettes, rest);
  const issues = objectIssues(plan, r.resolved, [
    ...placementIssues(plan, r.resolved, r.sites),
    ...unbuiltIssues(plan, r.sites),
    ...r.resolved.issues,
  ]);
  const keep = only ? new Set(only) : null;
  const kept = (id: string): boolean => keep === null || keep.has(id) || keep.has(id.split("~")[0] as string);
  const out: ResolvedPlan = {
    ...r.resolved,
    levels: r.resolved.levels.filter((l) => kept(l.id)),
    links: r.resolved.links.filter((l) => kept(l.fromLevel) || kept(l.toLevel)),
    issues: issues.filter((i) => i.levelId === undefined || kept(i.levelId)),
    hash: "",
  };
  out.hash = resolvedHash(out);
  return out;
}
