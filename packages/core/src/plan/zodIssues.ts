/**
 * Turns Zod issues into model-facing PlanIssues (architecture §2.8, §3.4): stable code, JSON-pointer path,
 * the element/level ids on that path, a plain message, and a concrete hint (expected value, valid enum values,
 * nearest valid value, valid keys).
 */
import { z } from "zod";
import type { PlanIssue, PlanIssueCode } from "../contracts/plan";
import { minOf } from "../util/lists";
import { listForHint, nearest } from "../util/strings";
import { ID_PATTERN } from "./schema";

type Key = PropertyKey;

export function toPointer(path: readonly Key[]): string {
  return path.length === 0
    ? ""
    : "/" + path.map((k) => String(k).replace(/~/g, "~0").replace(/\//g, "~1")).join("/");
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Value inside `root` at `path`, or undefined. */
export function valueAt(root: unknown, path: readonly Key[]): unknown {
  let cur: unknown = root;
  for (const k of path) {
    if (Array.isArray(cur) && typeof k === "number") cur = cur[k];
    else if (isRecord(cur) && typeof k === "string") cur = cur[k];
    else return undefined;
  }
  return cur;
}

/** Nearest element id and level id along `path` in raw input (for issue.elementId / levelId). */
export function idsAlong(root: unknown, path: readonly Key[]): { elementId?: string; levelId?: string } {
  const out: { elementId?: string; levelId?: string } = {};
  if (path[0] === "levels" && typeof path[1] === "number") {
    const lv = valueAt(root, path.slice(0, 2));
    if (isRecord(lv) && typeof lv.id === "string") out.levelId = lv.id;
  }
  for (let n = path.length; n >= 1; n--) {
    const v = valueAt(root, path.slice(0, n));
    if (isRecord(v) && typeof v.id === "string") {
      out.elementId = v.id;
      break;
    }
  }
  return out;
}

/** Unwraps optional/readonly/nullable wrappers. */
function unwrap(schema: z.ZodType): z.ZodType {
  let s = schema;
  for (;;) {
    if (
      s instanceof z.ZodExactOptional ||
      s instanceof z.ZodOptional ||
      s instanceof z.ZodNullable ||
      s instanceof z.ZodReadonly
    ) {
      s = s.def.innerType as z.ZodType;
    } else {
      return s;
    }
  }
}

/** Picks the union option matching the data (discriminator literal or first object option containing the keys). */
function pickOption(
  options: readonly z.ZodType[],
  data: unknown,
  discriminator?: string,
): z.ZodType | undefined {
  if (discriminator !== undefined && isRecord(data)) {
    const d = data[discriminator];
    for (const o of options) {
      const u = unwrap(o);
      if (u instanceof z.ZodObject) {
        const lit = (u.shape as Record<string, z.ZodType>)[discriminator];
        if (lit instanceof z.ZodLiteral && lit.values.has(d as never)) return u;
      }
    }
    return undefined;
  }
  // an object option the data names by one of its literal fields (an assembly part's op) before the first object option
  if (isRecord(data)) {
    const named = options.find((o) => {
      const lits = literalFields(unwrap(o));
      return lits.length > 0 && lits.every(([k, lit]) => lit.values.has(data[k] as never));
    });
    if (named !== undefined) return unwrap(named);
  }
  for (const o of options) {
    const u = unwrap(o);
    if (u instanceof z.ZodObject && isRecord(data)) return u;
    if ((u instanceof z.ZodArray || u instanceof z.ZodTuple) && Array.isArray(data)) return u;
  }
  return undefined;
}

/** An object schema's literal fields (`op: "grid"`), by key. */
function literalFields(s: z.ZodType): Array<[string, z.ZodLiteral]> {
  if (!(s instanceof z.ZodObject)) return [];
  return Object.entries(s.shape as Record<string, z.ZodType>).flatMap(([k, v]) =>
    v instanceof z.ZodLiteral ? [[k, v] as [string, z.ZodLiteral]] : [],
  );
}

/** The union the value at `path` is checked against, if it is one (the options before one is picked). */
function unionAt(schema: z.ZodType, root: unknown, path: readonly Key[]): z.ZodUnion | undefined {
  if (path.length === 0) return undefined;
  const parent = schemaAt(schema, root, path.slice(0, -1));
  const k = path[path.length - 1];
  let s: z.ZodType | undefined;
  if (parent instanceof z.ZodObject && typeof k === "string")
    s = (parent.shape as Record<string, z.ZodType | undefined>)[k];
  else if (parent instanceof z.ZodArray) s = parent.element as z.ZodType;
  else if (parent instanceof z.ZodTuple && typeof k === "number")
    s = (parent.def.items as readonly z.ZodType[])[k];
  s = s === undefined ? undefined : unwrap(s);
  return s instanceof z.ZodUnion ? s : undefined;
}

/** A form of a union in words: its literal (`grid`) or, with none, its required fields (`{piece, at}`). */
function formName(s: z.ZodType): string {
  const lits = literalFields(s);
  if (lits.length > 0) return lits.map(([, l]) => [...l.values].map(String).join("|")).join(" ");
  if (!(s instanceof z.ZodObject)) return "another form";
  const shape = s.shape as Record<string, z.ZodType>;
  const required = Object.keys(shape).filter(
    (k) => !(shape[k] instanceof z.ZodExactOptional || shape[k] instanceof z.ZodOptional),
  );
  return `{${required.join(", ")}}`;
}

/** How an operator part is placed, for a placing field it does not take (the signed write_assembly text). */
const PLACED_BY: Readonly<Record<string, (op: string) => string>> = {
  at: (op) => `a ${op} part is placed by the at of the parts inside it, or by a group with at round it`,
  turn: (op) => `a ${op} part is turned by the turn of the parts inside it, or by a group with turn round it`,
};

/** Walks `schema` along `path` (using `root` data to choose union options). */
export function schemaAt(schema: z.ZodType, root: unknown, path: readonly Key[]): z.ZodType | undefined {
  let s: z.ZodType | undefined = unwrap(schema);
  for (let i = 0; i <= path.length; i++) {
    const data = valueAt(root, path.slice(0, i));
    while (s instanceof z.ZodUnion) {
      const disc = s instanceof z.ZodDiscriminatedUnion ? s.def.discriminator : undefined;
      const picked = pickOption(s.options as readonly z.ZodType[], data, disc);
      s = picked === undefined ? undefined : unwrap(picked);
    }
    if (s === undefined || i === path.length) return s;
    const k = path[i];
    if (s instanceof z.ZodObject && typeof k === "string") {
      const next: z.ZodType | undefined = (s.shape as Record<string, z.ZodType | undefined>)[k];
      s = next === undefined ? undefined : unwrap(next);
    } else if (s instanceof z.ZodArray) {
      s = unwrap(s.element as z.ZodType);
    } else if (s instanceof z.ZodTuple && typeof k === "number") {
      const item = (s.def.items as readonly z.ZodType[])[k];
      s = item === undefined ? undefined : unwrap(item);
    } else {
      return undefined;
    }
  }
  return s;
}

const COORD_KEYS = new Set(["x", "y", "w", "h", "cx", "cy", "r", "rx", "ry"]);
const COORD_PARENTS = new Set(["at", "points", "labelAt", "size", "bounds", "from", "to"]);
const SHAPE_ARRAY_KEYS = new Set(["points", "rows"]);

function describe(v: unknown): string {
  if (v === undefined) return "nothing";
  if (v === null) return "null";
  if (Array.isArray(v)) return "an array";
  if (typeof v === "string") return `"${v.length > 40 ? v.slice(0, 40) + "…" : v}"`;
  if (typeof v === "object") return "an object";
  return typeof v === "number" || typeof v === "boolean" ? String(v) : typeof v;
}

/** A ring's own fields but its op and parts (plan/schema.ts AssemblyRingSchema). */
const RING_FIELDS = ["id", "detail", "open", "role", "note", "centre", "count", "every", "face", "closed"];

/**
 * A ring written with a revolve's fields (a piece and a radius), or a revolve with a ring's (inner parts): what each
 * takes, and the ring the call meant, with everything the call said in it (centre, count or every, height, turn), so
 * that sent as it stands it builds there.
 */
function ringOrRevolve(part: Record<string, unknown>): { message: string; hint: string } | undefined {
  const number = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const kept = Object.fromEntries(RING_FIELDS.filter((k) => part[k] !== undefined).map((k) => [k, part[k]]));
  if (kept["count"] === undefined && kept["every"] === undefined) kept["count"] = 8;
  const ring = (more: Record<string, unknown>, parts: string): string =>
    `${JSON.stringify({ op: "ring", ...kept, ...more }).slice(0, -1)},"parts":[${parts}]}`;
  const from = "the first copy stands where its at puts it, so its distance from centre is the radius";
  if (part["op"] === "ring" && part["parts"] === undefined && typeof part["piece"] === "string") {
    const [ax, ay, az] = list(part["at"]).map(number);
    let [cx = 0, cz = 0] = list(part["centre"]).map(number);
    // (a ring with an at and no centre of its own stands about its at)
    if (cx === 0 && cz === 0) [cx, cz] = [ax ?? 0, az ?? 0];
    const y = number(part["y"]) ?? number(part["base"]) ?? ay ?? 0;
    const turn = number(part["turn"]);
    const at = [cx + (number(part["radius"]) ?? 2), y, cz];
    const inner = JSON.stringify({ piece: part["piece"], at, ...(turn !== undefined ? { turn } : {}) });
    return {
      message: "ring copies the parts inside it and takes no piece or radius of its own",
      hint: `write ${ring({ centre: [cx, cz] }, inner)}: ${from}; for a closed round surface built up in courses use revolve`,
    };
  }
  if (part["op"] === "revolve" && part["parts"] !== undefined)
    return {
      message: "revolve builds a round surface from one piece and takes no parts",
      hint: `to copy parts round a centre write ${ring({}, "<the same parts>")}: ${from}; for a surface write {"op":"revolve","piece":<key>,"shape":"cylinder","radius":<tiles>,"height":<tiles>}`,
    };
  return undefined;
}

/**
 * A union no form of which matched, read as the form it was meant as: an assembly part by its `op` (or a piece part,
 * with no op), an assembly edit by its fields. An unknown op lists the ops; otherwise the form whose own fields it
 * breaks least names the field that is missing or wrong. Undefined: the generic text stands.
 */
function unionByOp(
  issue: z.core.$ZodIssue,
  actual: unknown,
  root: unknown,
  rootSchema: z.ZodType,
  path: readonly Key[],
  pointer: string,
): PlanIssue | undefined {
  if (issue.code !== "invalid_union" || !isRecord(actual)) return undefined;
  const op = typeof actual["op"] === "string" ? actual["op"] : undefined;
  const parent = path[path.length - 2];
  if (op === undefined && parent !== "edits" && !("piece" in actual)) return undefined;
  const at = op !== undefined ? `the ${op} part at ${pointer}` : pointer;
  const branches = issue.errors;
  // a form whose own op this is not: its op is another literal, or it has no op at all
  const otherOp = (b: readonly z.core.$ZodIssue[]): boolean =>
    b.some(
      (e) =>
        (e.code === "invalid_value" && e.path.length === 1 && e.path[0] === "op") ||
        (e.code === "unrecognized_keys" && e.path.length === 0 && e.keys.includes("op")),
    );
  const ops = branches.flatMap((b) =>
    b.flatMap((e) =>
      e.code === "invalid_value" && e.path.length === 1 && e.path[0] === "op" ? e.values.map(String) : [],
    ),
  );
  const meant = op !== undefined ? branches.filter((b) => !otherOp(b)) : branches;
  if (op !== undefined && meant.length === 0) {
    const near = nearest(op, ops);
    return {
      severity: "error",
      code: "schema",
      path: pointer,
      message: `unknown op "${op}" at ${pointer}`,
      hint: `${near !== undefined ? `did you mean "${near}"? ` : ""}valid op values: ${listForHint(ops, 30)}`,
    };
  }
  const fewest = minOf(meant.map((b) => b.length));
  const best = meant.filter((b) => b.length === fewest);
  const [first] = best;
  if (first === undefined || first[0] === undefined) return undefined;
  if (best.length > 1) {
    // (forms that each lack one field: name them all)
    const missing = best
      .map((b) => b[0])
      .filter((e) => e !== undefined && e.path.length === 1 && actual[String(e.path[0])] === undefined);
    if (missing.length !== best.length) return undefined;
    const fields = missing.map((e) => `"${String(e?.path[0])}"`);
    return {
      severity: "error",
      code: "schema",
      path: pointer,
      message: `${at} needs ${fields.join(" or ")}`,
      hint: `add one of ${fields.join(", ")}`,
    };
  }
  const inner = zodIssueToPlanIssue(first[0], root, rootSchema, path);
  // (a union inside a union at the same place has named it already)
  return inner.message.startsWith(at) ? inner : { ...inner, message: `${at}: ${inner.message}` };
}

/**
 * The fields an assembly part has that its form does not, where the one at `path` is missing: most often that one under
 * another name ('; "pieces" is no field there: did you mean "piece"?').
 */
function misnamed(root: unknown, rootSchema: z.ZodType, path: readonly Key[]): string {
  const at = path.slice(0, -1);
  const [part, form] = [valueAt(root, at), schemaAt(rootSchema, root, at)];
  if (!path.includes("parts") || !isRecord(part) || !(form instanceof z.ZodObject)) return "";
  const known = Object.keys(form.shape);
  const strays = Object.keys(part).filter((k) => !known.includes(k));
  return strays
    .map((k) => {
      const near = nearest(k, known) ?? (strays.length === 1 ? String(path.at(-1)) : undefined);
      return `; "${k}" is no field there${near === undefined ? "" : `: did you mean "${near}"?`}`;
    })
    .join("");
}

/** Maps one Zod issue to a PlanIssue. `root` is the raw input; `rootSchema` the schema it was parsed with. */
export function zodIssueToPlanIssue(
  issue: z.core.$ZodIssue,
  root: unknown,
  rootSchema: z.ZodType,
  basePath: readonly Key[] = [],
): PlanIssue {
  const path = [...basePath, ...issue.path];
  const pointer = toPointer(path);
  const last = path[path.length - 1];
  const parent = path[path.length - 2];
  const actual = valueAt(root, path);
  const ids = idsAlong(root, path);
  let code: PlanIssueCode = "schema";
  let message = issue.message;
  let hint: string | undefined;

  // (whether no form of a part matched or only its extra fields are wrong depends on which fields the call gave)
  const mixed =
    isRecord(actual) && (issue.code === "invalid_union" || issue.code === "unrecognized_keys")
      ? ringOrRevolve(actual)
      : undefined;
  if (mixed !== undefined)
    return {
      severity: "error",
      code,
      path: pointer,
      message: `the ${String((actual as Record<string, unknown>)["op"])} part at ${pointer}: ${mixed.message}`,
      hint: mixed.hint,
    };

  switch (issue.code) {
    case "invalid_type": {
      if (actual === undefined) {
        message = `required field "${String(last)}" is missing`;
        hint = `add "${String(last)}" (${issue.expected})${misnamed(root, rootSchema, path)}`;
      } else {
        message = `expected ${issue.expected} at ${pointer}, got ${describe(actual)}`;
        hint = issue.expected === "int" ? "use a whole number" : `use a value of type ${issue.expected}`;
      }
      break;
    }
    case "invalid_format": {
      const pattern = "pattern" in issue ? issue.pattern : "";
      if (pattern === String(ID_PATTERN)) {
        code = "id_format";
        const s = typeof actual === "string" ? actual : "";
        const fixed = s
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, "_")
          .replace(/^[^a-z]+/, "")
          .slice(0, 32);
        message = `invalid id ${describe(actual)}: ids are lowercase letters, digits and _, start with a letter, ≤ 32 chars`;
        hint = fixed.length > 0 ? `use "${fixed}"` : 'use an id like "room1"';
      } else {
        hint = `value must match ${pattern}`;
      }
      break;
    }
    case "not_multiple_of": {
      const divisor = issue.divisor;
      const n = typeof actual === "number" ? actual : 0;
      const snapped = Math.round(n / divisor) * divisor;
      code = divisor === 0.25 ? "height_step" : "shape_invalid";
      message =
        divisor === 0.25
          ? `height ${n} at ${pointer} is not a multiple of 0.25 tiles`
          : `${n} at ${pointer} must be a multiple of ${divisor}`;
      hint = `use ${snapped}`;
      break;
    }
    case "too_big":
    case "too_small": {
      const limit = issue.code === "too_big" ? issue.maximum : issue.minimum;
      const word = issue.code === "too_big" ? "at most" : "at least";
      if (issue.origin === "array") {
        const n = Array.isArray(actual) ? actual.length : 0;
        code = SHAPE_ARRAY_KEYS.has(String(last)) ? "shape_invalid" : "limit_exceeded";
        message = `${pointer} has ${n} items; ${word} ${String(limit)} allowed`;
        hint =
          issue.code === "too_big"
            ? `remove ${n - Number(limit)} item(s) or split across levels`
            : `add items to reach ${String(limit)}`;
      } else if (issue.origin === "string") {
        code = issue.code === "too_big" ? "limit_exceeded" : "schema";
        const n = typeof actual === "string" ? actual.length : 0;
        message =
          issue.code === "too_big"
            ? `text at ${pointer} is ${n} chars; at most ${String(limit)} allowed`
            : `text at ${pointer} must not be empty`;
        hint =
          issue.code === "too_big"
            ? `shorten it to ≤ ${String(limit)} characters`
            : "provide a non-empty value";
      } else {
        const isGeom =
          COORD_KEYS.has(String(last)) || COORD_PARENTS.has(String(parent)) || path.includes("bounds");
        code = isGeom ? "bounds_exceeded" : "schema";
        const inclusive = issue.inclusive !== false;
        message = `${describe(actual)} at ${pointer} is out of range: must be ${word} ${String(limit)}${inclusive ? "" : " (exclusive)"}`;
        hint = inclusive
          ? `use a value ${issue.code === "too_big" ? "≤" : "≥"} ${String(limit)}`
          : `use a value ${issue.code === "too_big" ? "<" : ">"} ${String(limit)}`;
      }
      break;
    }
    case "invalid_value": {
      const values = issue.values.map((v) => String(v));
      const near = typeof actual === "string" ? nearest(actual, values) : undefined;
      message = `${describe(actual)} is not a valid value at ${pointer}`;
      hint = `${near !== undefined ? `did you mean "${near}"? ` : ""}valid: ${listForHint(values, 30)}`;
      break;
    }
    case "invalid_union": {
      const disc = "discriminator" in issue ? issue.discriminator : undefined;
      const options =
        "options" in issue && Array.isArray(issue.options) ? issue.options.map((o) => String(o)) : [];
      if (disc !== undefined && options.length > 0) {
        const got = isRecord(actual) ? actual[disc] : actual;
        const near = typeof got === "string" ? nearest(got, options) : undefined;
        message = `unknown ${disc} ${describe(got)} at ${pointer}`;
        hint = `${near !== undefined ? `did you mean "${near}"? ` : ""}valid ${disc} values: ${listForHint(options, 30)}`;
      } else if (last === "from" || last === "to") {
        message = `route endpoint at ${pointer} must be an area id or a [x, y] cell, got ${describe(actual)}`;
        hint = 'use an area id like "hall" or a cell like [4, 7]';
      } else if (actual === undefined && path.includes("parts")) {
        // (a field of an assembly part that takes several forms, absent: missing, as any required field)
        message = `required field "${String(last)}" is missing`;
        hint = `add "${String(last)}"${misnamed(root, rootSchema, path)}`;
      } else {
        const named = unionByOp(issue, actual, root, rootSchema, path, pointer);
        if (named) return { ...named, ...(ids.elementId !== undefined ? { elementId: ids.elementId } : {}) };
        message = `${describe(actual)} at ${pointer} does not match any allowed form`;
        hint = "check the field's type against the schema";
      }
      break;
    }
    case "unrecognized_keys": {
      const target = schemaAt(rootSchema, root, path);
      // the union chose a form the value does not name (a part written as an operator, refused as a piece part, whose
      // op is "unknown"): judge it as the form it names instead
      if (
        target instanceof z.ZodObject &&
        isRecord(actual) &&
        issue.keys.some((k) => literalFields(target).some(([lk]) => lk === k))
      ) {
        const own = target.safeParse(actual);
        const inner = own.success
          ? []
          : own.error.issues.map((e) => zodIssueToPlanIssue(e, root, rootSchema, path));
        if (inner.length > 0) {
          // (everything the form refuses at once, so one more call fixes it)
          const at = `the ${formName(target)} part at ${pointer}`;
          return {
            severity: "error",
            code: "schema",
            path: pointer,
            message: `${at}: ${inner.map((i) => i.message).join("; ")}`,
            hint: inner.flatMap((i) => (i.hint !== undefined ? [i.hint] : [])).join("; "),
            ...(ids.elementId !== undefined ? { elementId: ids.elementId } : {}),
          };
        }
      }
      const valid = target instanceof z.ZodObject ? Object.keys(target.shape) : [];
      const union = unionAt(rootSchema, root, path);
      const siblings = (union?.options ?? []).map((o) => unwrap(o as z.ZodType)).filter((o) => o !== target);
      const op = isRecord(actual) && typeof actual["op"] === "string" ? actual["op"] : undefined;
      const parts = issue.keys.map((k) => {
        const near = nearest(k, valid);
        const takers = siblings
          .filter((o) => o instanceof z.ZodObject && k in (o.shape as object))
          .map(formName);
        const placing = op !== undefined ? PLACED_BY[k] : undefined;
        if (takers.length > 0)
          return `"${k}" is a field of ${listForHint(takers, 12)}, not of ${target ? formName(target) : "this form"}${placing ? `: ${placing(op ?? "")}` : ""}`;
        return near !== undefined ? `"${k}" → did you mean "${near}"?` : `"${k}"`;
      });
      message = `unknown field(s) ${issue.keys.map((k) => `"${k}"`).join(", ")} at ${pointer === "" ? "plan root" : pointer}`;
      hint = `${parts.join("; ")}${valid.length > 0 ? `; valid fields: ${valid.join(", ")}` : ""}`;
      break;
    }
    default: {
      hint = "fix the value to match the plan schema";
    }
  }

  const out: PlanIssue = { severity: "error", code, message, path: pointer, hint };
  if (ids.elementId !== undefined) out.elementId = ids.elementId;
  if (ids.levelId !== undefined) out.levelId = ids.levelId;
  return out;
}
