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
import { planPointOf } from "../arrange";
import { placedBox } from "../arrange/piece";
import { forEachMaskCell } from "../gen/mask";
import { rasterizeShape } from "../gen/shapes";
import {
  areaObject,
  builtLevelIn,
  inStoreyWords,
  isSiteGround,
  planLevelOf,
  storeyNames,
  type StoreyName,
} from "../objects/siteIds";
import { LevelGrid, storeyBuildingAt } from "./levelGrid";
import type { ResolvePalettes } from "../palette/resolve";
import { maxOf } from "../util/lists";
import { worseSeverity } from "../util/severity";
import type { CompileDiagnostic, CompileEstimate } from "../contracts/compiler";
import {
  resolveWithObjects,
  siteLevelNames,
  type Boarding,
  type ObjectSite,
  type ObjectSpec,
} from "./objectSite";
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

/** The plan level each composed object is written on, by id: where every piece of it belongs in a build's layout. */
export function objectLevels(plan: MapPlan): Map<string, string> {
  return new Map([...objectsAt(plan)].map(([id, at]) => [id, at.level]));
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
const round = (n: number): string => String(Math.round(n * 100) / 100);

/** The plan cells under the corners of every piece of a site's object (what reaches past its hull). */
function reachOf(s: ObjectSite): Vec2[] {
  const { at, turn } = s.anchor;
  const out: Vec2[] = [];
  for (const p of s.built.parts)
    for (const q of p.pieces) {
      const bx = placedBox(q);
      for (const [x, z] of [
        [bx.min.x, bx.min.z],
        [bx.min.x, bx.max.z],
        [bx.max.x, bx.min.z],
        [bx.max.x, bx.max.z],
      ] as const) {
        const pp = planPointOf(at, turn, x, z);
        out.push([Math.floor(pp[0]), Math.floor(pp[1])]);
      }
    }
  return out;
}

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
    // (the whole thing: its hull and every piece that reaches past it, a bowsprit over the bow among them)
    const foot = [...s.placed.footprint, ...reachOf(s)];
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
      if (hit.size > 0) {
        err(
          s,
          `object "${s.spec.id}" stands over ${[...hit].map((h) => `"${h}"`).join(", ")} of the plan: a hull cannot share cells with a room or a building`,
          "move the object into open water beside dry ground, or move the room",
        );
        continue;
      }
    }
    // afloat: over the plan's water or open air, never over dry floor; and the water's surface under the deck
    if (s.dry.length > 0) {
      const [x, y] = s.dry[0] as Vec2;
      err(
        s,
        `object "${s.spec.id}" is not over water: ${s.dry.length} cells of its hull stand on dry floor of level "${lv.id}" (e.g. ${x},${y}); only floating things are built as objects`,
        `move it onto water (an area with floor water_deep or water_shallow, a floorHeight of -1 or lower beside the quay), or out over open air on a level over a bed level`,
      );
      continue;
    }
    if (s.shallow !== null) {
      const fh = Math.floor((s.waterline - 0.25 - 0.5 - s.deckElevation) * 4) / 4;
      err(
        s,
        `the water under object "${s.spec.id}" is too shallow for a ${s.spec.body.form} hull: the board's water must stand at its waterline (${round(s.waterline)} tiles up) and this water's bed holds it at ${round(s.shallow)} or higher`,
        `lower the water's bed: give the water area a floorHeight of ${fh} or lower`,
      );
    }
  }
  // the plan's own features a hull's footprint left out
  for (const s of sites)
    for (const f of s.dropped) {
      const li = plan.levels.findIndex((l) => l.id === f.level);
      const fi = li < 0 ? -1 : (plan.levels[li]?.features.findIndex((q) => q.id === f.id) ?? -1);
      out.push({
        severity: "warning",
        code: "feature_blocked",
        message: `feature "${f.id}" stands inside object "${s.spec.id}" and is left out: nothing of the map stands in an object's hull or on its decks`,
        hint: `move it off the object, or make it part of the object (a fitting, or a bay_row with opts.bay "stores")`,
        elementId: f.id,
        levelId: f.level,
        ...(fi >= 0 ? { path: `/levels/${li}/features/${fi}` } : {}),
      });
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
export function unbuiltIssues(
  plan: MapPlan,
  sites: ReadonlyArray<Pick<ObjectSite, "spec"> & { built: Pick<ObjectSite["built"], "unbuilt"> }>,
): PlanIssue[] {
  const where = objectsAt(plan);
  return sites.flatMap((s) => {
    const at = where.get(s.spec.id);
    return s.built.unbuilt.map((u): PlanIssue => {
      const pi = s.spec.parts.findIndex((p) => p.id === u.part);
      return {
        severity: "warning",
        code: "object_part_unbuilt",
        message:
          u.built !== undefined
            ? `object "${s.spec.id}" part "${u.part}" was built ${u.built}, not as asked: ${u.why}`
            : `object "${s.spec.id}" part "${u.part}" was built from nothing: ${u.why}`,
        hint: u.hint ?? `remove the part, or change what it needs`,
        elementId: s.spec.id,
        levelId: s.spec.level,
        // (a part the maker named itself, no part of the plan: no path)
        ...(at && pi >= 0 ? { path: `${at.path}/parts/${pi}` } : {}),
      };
    });
  });
}

/** What a part of each kind takes, said when it became something not meant (only the fields that kind takes). */
const MADE_HINT: Readonly<Record<string, string>> = {
  fitting:
    "if that is not the thing meant, write other words in opts.hint, or move it (at.along, at.across, at.deck)",
  row: "if that is not the thing meant, write other words in opts.hint, or change opts.side, opts.place or repeat",
  house: "if that is not the house meant, change its size (length, width, height), opts.walls or opts.roof",
  line: "if that is not the rope meant, write other words in opts.hint, or change from, to, opts.sag or opts.side",
  shell:
    "for the other hull, change the body's beam or length (the ship kit's hull is 8 or 10 wide on a length of its grid)",
};

/** An info for every part by free words: the stock piece it became, its size and its facing (asked versus built). */
function madeIssues(plan: MapPlan, sites: readonly ObjectSite[]): PlanIssue[] {
  const where = objectsAt(plan);
  return sites.flatMap((s) => {
    const at = where.get(s.spec.id);
    return [...s.built.made].map(([part, what]): PlanIssue => {
      const pi = s.spec.parts.findIndex((p) => p.id === part);
      return {
        severity: "info",
        code: "object_part_made",
        message: `object "${s.spec.id}" part "${part}" became ${what}`,
        hint: MADE_HINT[s.spec.parts[pi]?.make ?? "fitting"] ?? MADE_HINT.fitting ?? "",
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
 * A text with every site-made id in the plan's words: an element of a place aboard reads as that place by its name when
 * `areaNames` knows it ("tern~~cabin-aft~room#3" reads "the captain's cabin aboard tern"), else by its id's words
 * ("tern's cabin aft door"); an object's own pieces on any level ("tern@landing", "tern#2") read as the object; a level
 * the site stage added ("landing~below") reads by its name ("Landing, below decks").
 */
export function scrubSiteIds(
  text: string,
  plan: MapPlan,
  levelNames: ReadonlyMap<string, string>,
  areaNames: ReadonlyMap<string, string> = new Map(),
): string {
  const objects = objectsAt(plan);
  return text.replace(/\b([a-z][a-z0-9_]*)([~#@][A-Za-z0-9_~#@-]+)/g, (whole, head: string) => {
    if (levelNames.has(whole)) return levelNames.get(whole) as string;
    if (!objects.has(head)) return whole;
    const place = /^[^~#@]+~~[^~#@]+/.exec(whole)?.[0];
    const name = place !== undefined ? areaNames.get(place) : undefined;
    if (name !== undefined) return `the ${name.charAt(0).toLowerCase()}${name.slice(1)} aboard ${head}`;
    // (its pieces as instances: "tern#2", "tern@landing", "lighter@canal~above")
    if (!whole.includes("~~") && /^[^~#@]+(#\d+)?(@[^#]*)?$/.test(whole)) return head;
    const words = whole
      .slice(head.length + 1)
      .replace(/#\d+$/, "")
      .replace(/[~#@_-]+/g, " ")
      .trim();
    return words ? `${head}'s ${words}` : head;
  });
}

/** The names of the places a composed object's site laid (`<object>~~<part>`), by area id, from a resolved plan. */
export function siteAreaNames(resolved: Pick<ResolvedPlan, "levels"> | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const L of resolved?.levels ?? [])
    for (const a of L.areas)
      if (a.name !== undefined && areaObject(a.id) !== null && !isSiteGround(a.id)) out.set(a.id, a.name);
  return out;
}

/** Every id and name the plan writes (levels, areas, features, objects and their parts, ops, links, openings). */
function planVocabulary(plan: MapPlan): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v !== null && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        if ((k === "id" || k === "name" || k === "label") && typeof x === "string") out.add(x);
        else walk(x);
      }
  };
  walk(plan.levels);
  walk(plan.links);
  return out;
}

/**
 * What the model or the GM can do about a build problem inside a composed object: its pieces and its places aboard are
 * made by its makers from its body and parts, so the fix is the object's own words.
 */
const objectFix = (id: string): string =>
  `it is part of object "${id}", which its makers build from its body and parts: move the object (its at or heading), or change or remove the part that makes it (edit_plan on ${id}.<part id>)`;

/**
 * A build diagnostic about a composed object in the plan's words: the catalog pieces it names (the model never chose
 * them: the makers and the rooms aboard did) read "a piece", its site-made ids read as the object and its named places,
 * and a hint that names something the plan does not have is replaced by the object's own fix (`objectFix`).
 */
function objectDiagnostic(
  d: CompileDiagnostic,
  owner: string,
  words: (t: string) => string,
  vocabulary: ReadonlySet<string>,
): CompileDiagnostic {
  const pieces = (t: string): string => {
    let s = t;
    for (const a of [...new Set(d.assets ?? [])].sort((p, q) => q.length - p.length))
      if (!vocabulary.has(a)) s = s.split(`"${a}"`).join("a piece").split(a).join("a piece");
    // (any other quoted name the plan does not write is a piece's)
    return s.replace(/"([^"]+)"/g, (whole, inner: string) =>
      vocabulary.has(inner) || /[~#@]/.test(inner) ? whole : "a piece",
    );
  };
  const out: CompileDiagnostic = { ...d, message: words(pieces(d.message)) };
  delete out.assets;
  if (d.repaired !== undefined) out.repaired = words(pieces(d.repaired));
  if (d.hint !== undefined) {
    const said = words(pieces(d.hint));
    out.hint = said === d.hint ? said : objectFix(owner);
  }
  return out;
}

/** Does a JSON pointer name something in the plan? */
function pointsInto(plan: MapPlan, path: string): boolean {
  let cur: unknown = plan;
  for (const k of path.split("/").slice(1)) {
    if (cur === null || typeof cur !== "object" || !(k in (cur as Record<string, unknown>))) return false;
    cur = (cur as Record<string, unknown>)[k];
  }
  return true;
}

/** A path into the plan, shortened to the deepest part of it the plan has ("" when not even its level is). */
function planPath(plan: MapPlan, path: string): string {
  const parts = path.split("/");
  for (let n = parts.length; n > 1; n--) {
    const p = parts.slice(0, n).join("/");
    if (pointsInto(plan, p)) return p;
  }
  return "";
}

/**
 * THE boundary translation for a plan with composed objects (null for a plan with none): any text that reaches the model
 * or the GM in the plan's own words. A site-made element ("tern~cabin-aft~door") reads as its object's ("tern's cabin
 * aft door"), a site-made level ("quay~below") by its name ("Quay, below decks"), and a JSON pointer names only what the
 * plan has (shortened to its deepest part that exists). Used by the tool executor (agent/executor.ts) and the build
 * (compile/compile.ts), so every view, issue, note, diagnostic and paste step passes through it.
 */
export function planWords(
  plan: MapPlan,
  resolved?: Pick<ResolvedPlan, "levels">,
): ((text: string) => string) | null {
  if (objectsAt(plan).size === 0) return null;
  const names = siteLevelNames(plan);
  // (with the resolved plan at hand, a place aboard reads by its name)
  const places = siteAreaNames(resolved);
  const objects = objectsAt(plan);
  // a catalog piece named with the site-made element it belongs to ("Candle" (tern~~cabin-aft~room#3)) is one the
  // object's makers or its rooms' furnisher chose, never the model: it reads "a piece"
  const piece = (text: string): string =>
    text.replace(/"[^"]+" \(([a-z][a-z0-9_]*)([~#@][^)\s]*)?\)/g, (whole, head: string, rest?: string) =>
      objects.has(head) ? `a piece (${head}${rest ?? ""})` : whole,
    );
  return (text) =>
    scrubSiteIds(piece(text), plan, names, places).replace(/\/levels\/-?\d+(?:\/[A-Za-z]+\/-?\d+)*/g, (p) =>
      planPath(plan, p),
    );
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
  const places = siteAreaNames(resolved);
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
    // (the water cut under a hull and the bed under its keel are nobody's place: nothing is said about them)
    if (owner !== null && isSiteGround(is.elementId)) continue;
    // (a deck or room aboard nobody reaches; the object's own boarding warning says its cause and passes through)
    if (owner !== null && is.code === "unreachable" && is.elementId !== owner) {
      const seen = unreachable.get(owner);
      unreachable.set(owner, seen === undefined ? is.severity : worseSeverity(seen, is.severity));
      continue;
    }
    const at = owner !== null ? objects.get(owner) : undefined;
    const level =
      is.levelId !== undefined && planLevels.has(is.levelId)
        ? is.levelId
        : (at?.level ?? (is.levelId !== undefined ? planLevelOf(is.levelId) : undefined));
    const rest: PlanIssue = { ...is };
    delete rest.cell;
    // a hint about a site-made element asks for a change the plan cannot write: the object's own fix instead
    const hint = is.hint !== undefined ? scrubSiteIds(is.hint, plan, levelNames, places) : undefined;
    const mapped: PlanIssue = {
      ...rest,
      message: scrubSiteIds(is.message, plan, levelNames, places),
      ...(hint !== undefined
        ? {
            hint:
              hint !== is.hint && owner !== null && is.code !== "object_invalid" ? objectFix(owner) : hint,
          }
        : {}),
      ...(owner !== null ? { elementId: owner } : {}),
      ...(level !== undefined ? { levelId: level } : {}),
      ...(at ? { path: is.path?.startsWith(at.path) ? is.path : at.path } : {}),
      ...(is.cell !== undefined && !siteLevel ? { cell: is.cell } : {}),
    };
    if (!at && mapped.path !== undefined && /\/-1(\/|$)/.test(mapped.path)) delete mapped.path;
    out.push(mapped);
  }
  // the decks of a body with no way aboard: at sea they are their own island (nothing to say); with ground near, its
  // boarding warning (placementIssues) already says the true cause. Only a boarded body's decks cut off are reported.
  const boarding = BOARDING.get(resolved);
  for (const [owner, severity] of unreachable) {
    const b = boarding?.get(owner);
    if (b !== undefined && b.kind !== "gangway") continue;
    const at = objects.get(owner) as ObjectAt;
    out.push({
      severity,
      code: "unreachable",
      message: `object "${owner}": some of its decks and rooms cannot be reached from its gangway`,
      hint: "a deck aboard has no ladder to it: give the body fewer storeys or raised decks, or move its masts off the hatches",
      elementId: owner,
      levelId: at.level,
      path: at.path,
    });
  }
  return out;
}

/** How each object of a resolved plan is boarded (resolvePlanObjects writes it; objectIssues reads it). */
const BOARDING = new WeakMap<ResolvedPlan, ReadonlyMap<string, Boarding>>();

/** A warning for a decked body with ground near but no way aboard: its true cause and fix (none at sea). */
function boardingIssues(plan: MapPlan, sites: readonly ObjectSite[]): PlanIssue[] {
  const where = objectsAt(plan);
  return sites.flatMap((s): PlanIssue[] => {
    const b = s.boarding;
    if (b.kind !== "none") return [];
    const at = where.get(s.spec.id);
    return [
      {
        severity: "warning",
        code: "unreachable",
        message: `object "${s.spec.id}": nobody can come aboard: ${b.why}`,
        hint: b.hint,
        elementId: s.spec.id,
        levelId: s.spec.level,
        ...(at ? { path: at.path } : {}),
      },
    ];
  });
}

/**
 * Build diagnostics in the plan's own words (the estimate's and the build's): a diagnostic about a site-made element
 * names its object, its level is the plan level, its words pass `planWords`; one about an element an object owns (its
 * pieces, its places aboard and what furnishes them) is the object's (`objectDiagnostic`: no catalog piece the model
 * did not choose, a fix in the plan's terms). `resolved` names the places aboard.
 */
export function diagnosticsInPlanWords(
  plan: MapPlan,
  diags: readonly CompileDiagnostic[],
  resolved?: Pick<ResolvedPlan, "levels"> & Partial<Pick<ResolvedPlan, "links">>,
): CompileDiagnostic[] {
  // what a building's storey level says is said on its plan level, the storey named (objects/siteIds.ts inStoreyWords)
  const names = resolved !== undefined ? storeyNames(resolved) : new Map<string, StoreyName>();
  const folded = diags.map((d) => inStoreyWords(d, names, storeyBuildingAt(resolved)));
  const objects = objectsAt(plan);
  const words = planWords(plan, resolved);
  if (objects.size === 0 || words === null) return folded;
  const vocabulary = planVocabulary(plan);
  const owner = (id: string): string => ownerOf(id, objects) ?? id;
  // WHERE a diagnostic is: a cell of an object's ground (levelGrid.ts LevelGrid.objectAt), or a level its site added
  const grids = new Map<string, LevelGrid>();
  const where = (d: CompileDiagnostic): string | undefined => {
    if (d.levelId === undefined) return undefined;
    const L = resolved?.levels.find((l) => l.id === d.levelId);
    if (L !== undefined && d.cell !== undefined) {
      const g = grids.get(L.id) ?? new LevelGrid(L);
      grids.set(L.id, g);
      const o = g.objectAt(d.cell[0], d.cell[1]);
      if (o !== null) return o;
    }
    // (a building's storey level's diagnostics come here folded onto their plan level, `folded`: never a ship's)
    if (planLevelOf(d.levelId) === d.levelId) return undefined;
    // (a level the site added holds only its objects' places: the object on its plan level)
    return [...objects.values()].find((o) => o.level === planLevelOf(d.levelId ?? ""))?.id;
  };
  return folded.map((d): CompileDiagnostic => {
    const object =
      [d.elementId, ...(d.elementIds ?? [])]
        .map((id) => (id === undefined ? null : objects.has(id) ? id : ownerOf(id, objects)))
        .find((o): o is string => o !== null) ?? where(d);
    const base: CompileDiagnostic =
      object !== undefined
        ? objectDiagnostic(d, object, words, vocabulary)
        : { ...d, message: words(d.message), ...(d.hint !== undefined ? { hint: words(d.hint) } : {}) };
    const out: CompileDiagnostic = {
      ...base,
      ...(d.levelId !== undefined ? { levelId: planLevelOf(d.levelId) } : {}),
      ...(d.elementId !== undefined
        ? { elementId: owner(d.elementId) }
        : object !== undefined
          ? { elementId: object }
          : {}),
      ...(d.elementIds !== undefined ? { elementIds: [...new Set(d.elementIds.map(owner))] } : {}),
    };
    if (d.levelId !== undefined && planLevelOf(d.levelId) !== d.levelId) delete out.cell;
    return out;
  });
}

/**
 * A build estimate in the plan's own words (compile_preview): a diagnostic about a site-made element names its object,
 * its words read the site's levels by name, and a site-made level's pieces count with the plan level its object is on.
 */
export function estimateInPlanWords(
  plan: MapPlan,
  est: CompileEstimate,
  resolved?: Pick<ResolvedPlan, "levels">,
): CompileEstimate {
  // (what a building's storey level says is said on its plan level, objects or not: objects/siteIds.ts inStoreyWords)
  const diagnostics = diagnosticsInPlanWords(plan, est.diagnostics, resolved);
  const objects = objectsAt(plan);
  if (objects.size === 0)
    return diagnostics.every((d, i) => d === est.diagnostics[i]) ? est : { ...est, diagnostics };
  const planLevel = planLevelOf;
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
  const boarding = new Map(r.sites.map((s) => [s.spec.id, s.boarding] as const));
  BOARDING.set(r.resolved, boarding);
  const issues = objectIssues(plan, r.resolved, [
    ...placementIssues(plan, r.resolved, r.sites),
    ...boardingIssues(plan, r.sites),
    ...unbuiltIssues(plan, r.sites),
    ...madeIssues(plan, r.sites),
    ...r.resolved.issues,
  ]);
  const keep = only ? new Set(only) : null;
  const kept = (id: string): boolean => builtLevelIn(id, keep);
  const out: ResolvedPlan = {
    ...r.resolved,
    levels: r.resolved.levels.filter((l) => kept(l.id)),
    links: r.resolved.links.filter((l) => kept(l.fromLevel) || kept(l.toLevel)),
    issues: issues.filter((i) => i.levelId === undefined || kept(i.levelId)),
    hash: "",
  };
  out.hash = resolvedHash(out);
  BOARDING.set(out, boarding);
  return out;
}
