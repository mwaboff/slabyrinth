/**
 * Generator 8: the structural rules of a plan's assemblies (MapPlan.assemblies, pieces) and their placements
 * (Level.stamps naming `assembly`) that need no expansion: ids, the piece table against the plan's snapshots, which
 * placements are built, mounts and claims built so far, and designs nothing places. What only an expansion can tell
 * (a part's keys, turns and limits, a tile turned off a quarter turn) is arrange/assembly.ts's, reported through the
 * resolver's checks.
 */
import type {
  Assembly,
  AssemblyPart,
  ElementId,
  MapPlan,
  PlanIssueCode,
  Severity,
  Vec2,
} from "../contracts/plan";
import { pushAll } from "../util/lists";
import { listForHint, nearest } from "../util/strings";
import { KIND_LABEL, freeId, type ElementLocation } from "./elements";

/** One problem, with what validate.ts's sink takes. */
export interface AssemblyPlanProblem {
  severity: Severity;
  code: PlanIssueCode;
  path: string;
  message: string;
  hint: string;
  elementId?: ElementId;
  levelId?: string;
  cell?: Vec2;
}

/** How many keys one assembly's piece table may hold (contracts/plan.ts Assembly.pieces). */
export const PIECE_TABLE_MAX = 64;

/** The mounts and claims built so far; the others are refused, not yet built. */
const BUILT_MOUNTS: ReadonlySet<string> = new Set(["ground"]);
const BUILT_CLAIMS: ReadonlySet<string> = new Set(["solid"]);
/** Every problem of the plan's assemblies and placements that needs no expansion, in plan order. */
export function assemblyPlanProblems(
  plan: MapPlan,
  elements: readonly ElementLocation[],
): AssemblyPlanProblem[] {
  const out: AssemblyPlanProblem[] = [];
  const designs = plan.assemblies ?? [];
  const pieces = plan.pieces ?? {};
  const taken = new Map(elements.map((e) => [e.id, e] as const));
  const used = new Set(elements.map((e) => e.id));
  const seen = new Set<string>();
  designs.forEach((a, ai) => {
    const path = `/assemblies/${ai}`;
    const clash = taken.get(a.id);
    if (clash !== undefined || seen.has(a.id)) {
      const suggestion = freeId(`${a.id}_2`, used);
      used.add(suggestion);
      out.push({
        severity: "error",
        code: "id_duplicate",
        path: `${path}/id`,
        message: `id "${a.id}" is used by ${clash !== undefined ? `${KIND_LABEL[clash.kind]} ${clash.path}` : "another assembly"} and again by assembly ${path}`,
        hint: `ids are unique across the whole plan; rename this one, e.g. "${suggestion}"`,
        elementId: a.id,
      });
    }
    seen.add(a.id);
    const keys = Object.keys(a.pieces);
    if (keys.length > PIECE_TABLE_MAX)
      out.push({
        severity: "error",
        code: "assembly_invalid",
        path: `${path}/pieces`,
        message: `assembly "${a.id}": its piece table has ${keys.length} keys; the limit is ${PIECE_TABLE_MAX}`,
        hint: "remove keys no part names, or split the design and place one inside the other with use",
        elementId: a.id,
      });
    for (const key of keys) {
      const id = a.pieces[key] ?? "";
      if (pieces[id] !== undefined) continue;
      out.push({
        severity: "error",
        code: "assembly_invalid",
        path: `${path}/pieces/${key}`,
        message: `assembly "${a.id}": piece "${key}" names ${id}, which has no snapshot in the plan's pieces`,
        hint: "write the assembly again with write_assembly so the app stores the piece, or name another piece",
        elementId: a.id,
      });
    }
  });

  const ids = designs.map((a) => a.id);
  const placed = new Set<string>();
  plan.levels.forEach((level, li) => {
    (level.stamps ?? []).forEach((s, si) => {
      const path = `/levels/${li}/stamps/${si}`;
      const extra = { elementId: s.id, levelId: level.id };
      if (s.stampId !== undefined) {
        out.push({
          severity: "error",
          code: "stamp_unsupported",
          path: `${path}/stampId`,
          message: `stamp "${s.id}" names an imported slab ("${s.stampId}"); imported slab stamps are reserved and not built yet`,
          hint: "place one of the plan's assemblies instead (assembly: its id), or remove the placement",
          ...extra,
        });
        return;
      }
      if (s.assembly === undefined) {
        out.push({
          severity: "error",
          code: "schema",
          path,
          message: `stamp "${s.id}" names no assembly`,
          hint: `set assembly to the id of one of the plan's assemblies${ids.length > 0 ? ` (${listForHint(ids)})` : ""}`,
          ...extra,
        });
        return;
      }
      placed.add(s.assembly);
      if (!ids.includes(s.assembly)) {
        const near = nearest(s.assembly, ids);
        out.push({
          severity: "error",
          code: "ref_unknown",
          path: `${path}/assembly`,
          message: `stamp "${s.id}" places assembly "${s.assembly}", which the plan does not have`,
          hint: `${near !== undefined ? `did you mean "${near}"? ` : ""}assemblies: ${ids.length > 0 ? listForHint(ids) : "(none)"}`,
          ...extra,
        });
      }
      const b = level.bounds;
      if (s.at[0] < b.x || s.at[0] >= b.x + b.w || s.at[1] < b.y || s.at[1] >= b.y + b.h)
        out.push({
          severity: "error",
          code: "bounds_exceeded",
          path: `${path}/at`,
          message: `stamp "${s.id}" at [${s.at.join(",")}] is outside level "${level.id}" (x ${b.x}..${b.x + b.w - 1}, y ${b.y}..${b.y + b.h - 1})`,
          hint: "move it onto the level",
          ...extra,
          cell: s.at,
        });
      if (s.on !== undefined && !BUILT_MOUNTS.has(s.on.to))
        out.push({
          severity: "error",
          code: "assembly_mount_invalid",
          path: `${path}/on`,
          message: `stamp "${s.id}": the ${s.on.to} mount is not yet built; only the ground is`,
          hint: 'leave on out (the ground) or set it to { "to": "ground" }; raise the base with lift',
          ...extra,
        });
      // no signed code names a claim; a placement field this build does not support yet is stamp_unsupported's
      if (s.claim !== undefined && !BUILT_CLAIMS.has(s.claim))
        out.push({
          severity: "error",
          code: "stamp_unsupported",
          path: `${path}/claim`,
          message: `stamp "${s.id}": the claim "${s.claim}" is not yet built; only "solid" is`,
          hint: 'leave claim out (solid) or set it to "solid"',
          ...extra,
        });
    });
  });

  // a design another design uses is built wherever that one is placed
  const reached = new Set(placed);
  const queue = [...placed];
  for (let id = queue.pop(); id !== undefined; id = queue.pop())
    for (const inner of usesOf(designs.find((a) => a.id === id)?.parts ?? []))
      if (!reached.has(inner)) {
        reached.add(inner);
        queue.push(inner);
      }
  designs.forEach((a, ai) => {
    if (reached.has(a.id)) return;
    out.push({
      severity: "info",
      code: "assembly_unplaced",
      path: `/assemblies/${ai}`,
      message: `assembly "${a.id}" (${a.name}) is not placed: nothing builds it`,
      hint: "place it with a stamp on a level (assembly, at, rot), use it inside another assembly, or remove it",
      elementId: a.id,
    });
  });
  return out;
}

/**
 * The words an assembly is written in, with where each stands: its own fields ("ways"), an operator ("sweep"), its fields
 * ("along smooth") and the forms one takes ("along arc"). Plan/generator.ts VOCABULARY says which need a later generator.
 */
export function wordsOf(a: Assembly, path: string): Array<{ word: string; path: string }> {
  const out = Object.keys(a).map((word) => ({ word, path: `${path}/${word}` }));
  const walk = (parts: readonly AssemblyPart[], base: string): void => {
    parts.forEach((p, i) => {
      if (!("op" in p)) return;
      const at = `${base}/parts/${i}`;
      const add = (word: string, field: string): void => {
        out.push({ word: `${p.op} ${word}`, path: `${at}/${field}` });
      };
      out.push({ word: p.op, path: `${at}/op` });
      for (const field of Object.keys(p)) add(field, field);
      if ("piece" in p && Array.isArray(p.piece)) add("list of pieces", "piece");
      if ("path" in p && !Array.isArray(p.path)) add("arc", "path");
      if (p.op === "ring" && p.centre.length === 3) add("centre of 3", "centre");
      if ("parts" in p) walk(p.parts, at);
    });
  };
  walk(a.parts, path);
  return out;
}

/** The assemblies a list of parts names with `use`, at any depth. */
function usesOf(parts: readonly AssemblyPart[]): string[] {
  const out: string[] = [];
  for (const p of parts) {
    if ("op" in p && p.op === "use") out.push(p.assembly);
    if ("parts" in p) pushAll(out, usesOf(p.parts));
  }
  return out;
}
