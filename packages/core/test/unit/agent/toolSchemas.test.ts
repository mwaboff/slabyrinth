/**
 * The tool-input Zod schemas (what the executor enforces, agent/inputs.ts) against the JSON Schema the model is shown
 * (the working tool list, agent/tools.ts): the same properties, the same required ones, and every limit the executor
 * enforces (minimum/maximum, length and item bounds, enums) shown to the model too. A limit the model is not told
 * about makes it fail calls it was never warned of. Plan content (create_plan's `plan`, edit_plan's ops) is held to
 * the plan schema and checked by the plan tests; this walks the tool envelopes.
 *
 * And every schema as sent is one the API takes: a request with one bad tool fails whole.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { TOOL_INPUT_SCHEMAS } from "../../../src/agent/inputs";
import { toolsForConversation } from "../../../src/agent/serialize";
import { TOOL_DEFINITIONS } from "../../../src/agent/tools";

type Json = Record<string, unknown>;
const LIMITS = [
  "minimum",
  "maximum",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "enum",
  "const",
] as const;

/** Every difference between what the executor enforces (`zod`) and what the model is shown (`shown`), by path. */
function differences(zod: Json, shown: Json, at: string, out: string[]): void {
  for (const k of LIMITS) {
    if (zod[k] === undefined) continue;
    const z1 = JSON.stringify(zod[k]);
    const s1 = shown[k] === undefined ? "nothing" : JSON.stringify(shown[k]);
    if (z1 !== s1) out.push(`${at}: ${k} enforced ${z1}, shown ${s1}`);
  }
  const zp = zod["properties"] as Record<string, Json> | undefined;
  const sp = shown["properties"] as Record<string, Json> | undefined;
  if (zp !== undefined) {
    const zk = Object.keys(zp).sort();
    const sk = Object.keys(sp ?? {}).sort();
    if (JSON.stringify(zk) !== JSON.stringify(sk))
      out.push(`${at}: properties ${zk.join(",")} vs shown ${sk.join(",")}`);
    const zr = [...((zod["required"] as string[] | undefined) ?? [])].sort();
    const sr = [...((shown["required"] as string[] | undefined) ?? [])].sort();
    if (JSON.stringify(zr) !== JSON.stringify(sr))
      out.push(`${at}: required ${zr.join(",")} vs shown ${sr.join(",")}`);
    for (const key of zk) if (sp?.[key]) differences(zp[key] as Json, sp[key], `${at}.${key}`, out);
  }
  const zi = zod["items"] as Json | undefined;
  const si = shown["items"] as Json | undefined;
  if (zi !== undefined && si !== undefined) differences(zi, si, `${at}[]`, out);
}

/** Content the plan schema owns (not part of a tool envelope). */
const PLAN_CONTENT = new Set(["create_plan.plan", "edit_plan.ops"]);

/** z.int()'s safe-integer bounds: not a limit anyone chose. */
const SAFE_INT = /: (minimum|maximum) enforced -?9007199254740991, shown nothing$/;

/**
 * Limits the executor enforces that the working tool text (tools-1.9.0) does not show. Showing them is model-facing
 * text (a tools-version decision for the owner); until then the list is pinned so a NEW unshown limit, or a shown one
 * that changes, fails here. Properties, required fields and enums must already agree everywhere.
 */
const KNOWN_UNSHOWN = [
  ...["avoid", "mustInclude"].flatMap((k) => [
    `update_brief.set.${k}: maxItems enforced 20, shown nothing`,
    `update_brief.set.${k}[]: maxLength enforced 200, shown nothing`,
  ]),
  ...["heightSq", "widthSq"].flatMap((k) => [
    `update_brief.set.footprint.${k}: minimum enforced 1, shown nothing`,
    `update_brief.set.footprint.${k}: maximum enforced 512, shown nothing`,
  ]),
  "update_brief.set.levels.count: minimum enforced 1, shown nothing",
  "update_brief.set.levels.count: maximum enforced 8, shown nothing",
  "update_brief.set.levels.names: maxItems enforced 8, shown nothing",
  "update_brief.set.levels.names[]: maxLength enforced 80, shown nothing",
  "update_brief.set.mapType: minLength enforced 1, shown nothing",
  "update_brief.set.mapType: maxLength enforced 80, shown nothing",
  ...(
    [
      ["level", 30],
      ["size", 12],
      ["tier", 10],
    ] as const
  ).flatMap(([k, max]) => [
    `update_brief.set.party.${k}: minimum enforced 1, shown nothing`,
    `update_brief.set.party.${k}: maximum enforced ${max}, shown nothing`,
  ]),
  "update_brief.set.theme: minLength enforced 1, shown nothing",
  "update_brief.set.theme: maxLength enforced 64, shown nothing",
  "update_brief.set.tone: maxLength enforced 80, shown nothing",
  ...(
    [
      ["default", 200],
      ["id", 40],
      ["text", 300],
    ] as const
  ).flatMap(([k, max]) => [
    `ask_questions.questions[].${k}: minLength enforced 1, shown nothing`,
    `ask_questions.questions[].${k}: maxLength enforced ${max}, shown nothing`,
  ]),
  "ask_questions.questions[].options[]: minLength enforced 1, shown nothing",
  "ask_questions.questions[].options[]: maxLength enforced 80, shown nothing",
  ...["create_plan", "edit_plan"].flatMap((t) => [
    `${t}.changes[]: maxLength enforced 200, shown nothing`,
    `${t}.summary: minLength enforced 1, shown nothing`,
    `${t}.summary: maxLength enforced 80, shown nothing`,
  ]),
  "edit_plan.baseVersion: minimum enforced 0, shown nothing",
  "view_plan.ids: maxItems enforced 200, shown nothing",
  ...["view_plan", "view_map_image"].flatMap((t) => [
    `${t}.region.h: minimum enforced 1, shown nothing`,
    `${t}.region.w: minimum enforced 1, shown nothing`,
  ]),
  "view_map_image.level: minLength enforced 1, shown nothing",
  "compile_preview.levels: maxItems enforced 8, shown nothing",
  // write_assembly (tools-1.14.0, the signed §3.3 text): the plan's own limits on a deck and a name, and the parts list
  // and a way's points shown through their $ref (this comparison does not follow one)
  ...["from", "to"].flatMap((k) => [
    `write_assembly.ways[].${k}: maxItems enforced 3, shown nothing`,
    `write_assembly.ways[].${k}: minItems enforced 3, shown nothing`,
  ]),
  "write_assembly.baseVersion: minimum enforced 0, shown nothing",
  ...["x0", "x1", "y", "z0", "z1"].flatMap((k) => [
    `write_assembly.decks[].${k}: maximum enforced 256, shown nothing`,
    `write_assembly.decks[].${k}: minimum enforced -256, shown nothing`,
  ]),
  "write_assembly.name: minLength enforced 1, shown nothing",
  "write_assembly.parts: maxItems enforced 160, shown nothing",
  "write_assembly.parts: minItems enforced 1, shown nothing",
  "write_assembly.pieces[].id: maxLength enforced 64, shown nothing",
  // find_pieces show (the contract's pictures of single pieces): taken, but not offered while no app draws them
  // (PieceIndex.sheet), as every call for one was answered "not available here"
  "find_pieces: properties colour,kind,like,page,shape,show,size,theme,use,words vs shown colour,kind,like,page,shape,size,theme,use,words",
];

describe("tool input schemas: what is enforced is what the model is shown", () => {
  it("every tool: same properties, required fields and enums; unshown limits are exactly the pinned list", () => {
    const out: string[] = [];
    for (const def of TOOL_DEFINITIONS) {
      const zod = z.toJSONSchema(TOOL_INPUT_SCHEMAS[def.name], { io: "input" }) as Json;
      const shown: Json = def.inputSchema;
      const zp = { ...((zod["properties"] ?? {}) as Record<string, Json>) };
      for (const key of Object.keys(zp)) if (PLAN_CONTENT.has(`${def.name}.${key}`)) zp[key] = {};
      differences({ ...zod, properties: zp }, shown, def.name, out);
    }
    expect(out.filter((d) => !SAFE_INT.test(d)).sort()).toEqual([...KNOWN_UNSHOWN].sort());
  });
});

/** The JSON Schema types. */
const TYPES = new Set(["object", "array", "string", "number", "integer", "boolean", "null"]);
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 0;
const isStrings = (v: unknown): boolean => Array.isArray(v) && v.every((s) => typeof s === "string");
const isRegex = (v: unknown): boolean => {
  try {
    return typeof v === "string" && new RegExp(v, "u") instanceof RegExp;
  } catch {
    return false;
  }
};

/**
 * The JSON Schema (2020-12) keywords the tools use, each with what its value must be. A keyword not listed fails: a
 * misspelt or draft-specific one is dropped or refused by the API, so a new one is looked up before it is added here.
 */
const KEYWORDS: Readonly<Record<string, (v: unknown) => boolean>> = {
  type: (v) => (Array.isArray(v) ? v : [v]).every((t) => TYPES.has(t as string)),
  description: (v) => typeof v === "string" && v.length > 0,
  enum: (v) => Array.isArray(v) && v.length > 0 && new Set(v).size === v.length,
  const: (v) => v !== undefined,
  default: (v) => v !== undefined,
  pattern: isRegex,
  minimum: (v) => Number.isFinite(v),
  maximum: (v) => Number.isFinite(v),
  exclusiveMinimum: (v) => Number.isFinite(v),
  multipleOf: (v) => Number.isFinite(v) && (v as number) > 0,
  minLength: isCount,
  maxLength: isCount,
  minItems: isCount,
  maxItems: isCount,
  uniqueItems: (v) => typeof v === "boolean",
  minProperties: isCount,
  required: isStrings,
  additionalProperties: (v) => typeof v === "boolean" || isObject(v),
  properties: isObject,
  items: isObject,
  anyOf: (v) => Array.isArray(v) && v.length > 0,
  oneOf: (v) => Array.isArray(v) && v.length > 0,
  $defs: isObject,
  $ref: (v) => typeof v === "string",
};

/** Everything wrong with `schema` (a node of the tool schema `root`), by path. */
function schemaFaults(schema: unknown, root: Json, at: string, out: string[]): void {
  if (!isObject(schema)) {
    out.push(`${at}: not a schema`);
    return;
  }
  for (const [k, v] of Object.entries(schema)) {
    const valid = Object.hasOwn(KEYWORDS, k) ? KEYWORDS[k] : undefined;
    if (valid === undefined) out.push(`${at}: unsupported keyword ${k}`);
    else if (!valid(v)) out.push(`${at}: bad value of ${k}`);
  }
  const { $ref: ref, properties, required, $defs, items, additionalProperties: extra } = schema;
  if (typeof ref === "string") {
    const name = /^#\/\$defs\/(\w+)$/.exec(ref)?.[1];
    if (name === undefined || !Object.hasOwn(root["$defs"] ?? {}, name))
      out.push(`${at}: $ref ${ref} names nothing`);
  }
  // (a schema with no properties of its own may require what a branch beside it declares)
  if (isObject(properties) && Array.isArray(required))
    for (const r of required as string[])
      if (!Object.hasOwn(properties, r)) out.push(`${at}: requires ${r}, which it does not declare`);
  if (isObject(properties))
    for (const [k, v] of Object.entries(properties)) schemaFaults(v, root, `${at}.${k}`, out);
  if (isObject($defs)) for (const [k, v] of Object.entries($defs)) schemaFaults(v, root, `${at}#${k}`, out);
  if (items !== undefined) schemaFaults(items, root, `${at}[]`, out);
  if (isObject(extra)) schemaFaults(extra, root, `${at}.*`, out);
  for (const k of ["anyOf", "oneOf"] as const)
    if (Array.isArray(schema[k]))
      schema[k].forEach((v, i) => {
        schemaFaults(v, root, `${at}.${k}[${String(i)}]`, out);
      });
}

describe("tool definitions are valid for the API", () => {
  const tools = toolsForConversation(true);

  it("names are the API's kind and each is used once; every tool has a description", () => {
    for (const t of tools) {
      expect(t.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
      expect(t.description.trim().length, t.name).toBeGreaterThan(0);
    }
    expect(new Set(tools.map((t) => t.name)).size).toBe(tools.length);
  });

  it.each(tools.map((t) => [t.name, t.inputSchema] as const))(
    "%s: an object schema of known keywords, every $ref resolved",
    (name, schema) => {
      expect(schema["type"]).toBe("object");
      // (the API takes no union at the top level)
      for (const k of ["anyOf", "oneOf", "allOf"]) expect(schema).not.toHaveProperty(k);
      const out: string[] = [];
      schemaFaults(schema, schema, name, out);
      expect(out).toEqual([]);
    },
  );

  it("the check sees a bad schema", () => {
    const bad: Json = {
      type: "object",
      required: ["gone"],
      properties: {
        a: { type: "text" },
        b: { $ref: "#/$defs/none" },
        c: { pattern: "(" },
        d: { nullable: true },
      },
    };
    const out: string[] = [];
    schemaFaults(bad, bad, "t", out);
    expect(out).toHaveLength(5);
  });
});
