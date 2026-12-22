/**
 * Validation of every tool input before it runs (architecture §3.1 "Strict mode"). Streamed tool input
 * (eager input streaming) and JSON-protocol replies are not validated by the provider, so the executor checks each
 * input against Zod schemas that mirror the JSON Schemas in tools.ts. Plan content reuses WP1's plan schemas, so a
 * tool input is held to exactly the rules a stored plan is.
 */
import { z } from "zod";
import { FEATURE_TYPES, type DesignBrief } from "../contracts/plan";
import type { PlanOp } from "../contracts/ops";
import { GAME_SYSTEM_IDS } from "../plan/gameSystems";
import {
  AssemblyEditSchema,
  AssemblyPartSchema,
  AssemblySchema,
  IdSchema,
  PIECE_KEY,
  PlanOpSchema,
} from "../plan/schema";
import { zodIssueToPlanIssue } from "../plan/zodIssues";
import { JSON_DEPTH_MAX, nestsDeeperThan } from "../util/depth";
import { withDefaults } from "./inputDefaults";
import type {
  AskQuestionsInput,
  CompilePreviewInput,
  FindPiecesInput,
  ListCatalogInput,
  Render3dRequest,
  ToolName,
  UpdateBriefInput,
  ViewMapImageInput,
  ViewPlanInput,
  WriteAssemblyInput,
} from "./tools";
import { PIECE_COLOURS, PIECE_SHAPES, RENDER3D_COLOURS } from "./tools";

/** One error line of a rejected tool call (§3.4). */
export interface ReportError {
  op?: number;
  code: string;
  path?: string;
  msg: string;
  hint?: string;
}

/**
 * Marker for a tool input that was not valid JSON (eager input streaming, JSON protocol). Providers wrap the raw
 * text as `{ [INVALID_JSON_KEY]: raw }`; the executor answers with the skill's INVALID_JSON error result.
 */
export const INVALID_JSON_KEY = "__invalid_json__";

export function invalidJsonInput(raw: string): Record<string, string> {
  return { [INVALID_JSON_KEY]: raw };
}

export function invalidJsonRaw(input: unknown): string | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const raw = (input as Record<string, unknown>)[INVALID_JSON_KEY];
  return typeof raw === "string" ? raw : null;
}

const text = (max: number) => z.string().max(max);
const rect = z.strictObject({ x: z.int(), y: z.int(), w: z.int().min(1), h: z.int().min(1) });

/**
 * The value of each brief field, as anyone may set it (the model's update_brief, the GM's brief:update). One table, so
 * the two writers cannot disagree on what a brief holds.
 */
export const BRIEF_VALUE_SCHEMAS = {
  mapType: z.string().min(1).max(80),
  system: z.enum(GAME_SYSTEM_IDS),
  party: z.strictObject({
    tier: z.int().min(1).max(10).optional(),
    level: z.int().min(1).max(30).optional(),
    size: z.int().min(1).max(12).optional(),
  }),
  footprint: z.strictObject({
    preset: z.enum(["small", "medium", "large", "custom"]),
    widthSq: z.int().min(1).max(512),
    heightSq: z.int().min(1).max(512),
  }),
  levels: z.strictObject({ count: z.int().min(1).max(8), names: z.array(text(80)).max(8) }),
  tone: text(80),
  mustInclude: z.array(text(200)).max(20),
  avoid: z.array(text(200)).max(20),
  theme: z.string().min(1).max(64),
} as const satisfies Record<keyof DesignBrief, z.ZodType>;

/**
 * What a SAVED brief field may hold: the same fields with their types but without today's limits, so a project saved
 * by an older build (whose limits differed) still opens. Every field of BRIEF_VALUE_SCHEMAS has its stored form (the
 * `satisfies` makes a missing one a compile error).
 */
export const BRIEF_STORED_SCHEMAS = {
  mapType: z.string(),
  system: z.enum(GAME_SYSTEM_IDS),
  party: z.looseObject({
    tier: z.number().optional(),
    level: z.number().optional(),
    size: z.number().optional(),
  }),
  footprint: z.looseObject({ preset: z.string(), widthSq: z.number(), heightSq: z.number() }),
  levels: z.looseObject({ count: z.number(), names: z.array(z.string()) }),
  tone: z.string(),
  mustInclude: z.array(z.string()),
  avoid: z.array(z.string()),
  theme: z.string(),
} as const satisfies Record<keyof typeof BRIEF_VALUE_SCHEMAS, z.ZodType>;

/** A saved brief: each known field `{ value, source }` of its stored type; unknown fields are kept as they are. */
export const StoredBriefSchema = z.looseObject(
  Object.fromEntries(
    Object.entries(BRIEF_STORED_SCHEMAS).map(([k, v]) => [
      k,
      z.looseObject({ value: v, source: z.enum(["user", "ai"]) }).optional(),
    ]),
  ),
);

const B = BRIEF_VALUE_SCHEMAS;

const BriefSetSchema = z.strictObject({
  mapType: B.mapType.optional(),
  system: B.system.optional(),
  party: B.party.optional(),
  footprint: B.footprint.optional(),
  levels: B.levels.optional(),
  tone: B.tone.optional(),
  mustInclude: B.mustInclude.optional(),
  avoid: B.avoid.optional(),
  theme: B.theme.optional(),
});

/** The GM's brief:update: any field may be set to a value or cleared with null. */
export const BriefPatchSchema = z.strictObject({
  mapType: B.mapType.nullable().optional(),
  system: B.system.nullable().optional(),
  party: B.party.nullable().optional(),
  footprint: B.footprint.nullable().optional(),
  levels: B.levels.nullable().optional(),
  tone: B.tone.nullable().optional(),
  mustInclude: B.mustInclude.nullable().optional(),
  avoid: B.avoid.nullable().optional(),
  theme: B.theme.nullable().optional(),
});

const UpdateBriefSchema = z.strictObject({ set: BriefSetSchema });

const AskQuestionsSchema = z.strictObject({
  questions: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(40),
        text: z.string().min(1).max(300),
        default: z.string().min(1).max(200),
        options: z.array(z.string().min(1).max(80)).min(2).max(4),
      }),
    )
    .min(1)
    .max(3),
});

/** create_plan envelope; the plan itself is checked by validatePlan after the app fills schema/generator/id/seed. */
const CreatePlanEnvelopeSchema = z.strictObject({
  // (left out, it never replaces a plan: a second create_plan is still refused)
  replace: z.boolean().default(false),
  summary: z.string().min(1).max(80),
  changes: z.array(z.string().max(200)).max(6).optional(),
  plan: z.record(z.string(), z.unknown()),
});

const EditPlanSchema = z.strictObject({
  baseVersion: z.int().min(0),
  summary: z.string().min(1).max(80),
  changes: z.array(z.string().max(200)).max(6).default([]),
  ops: z.array(PlanOpSchema).min(1).max(100),
});

const ViewPlanSchema = z.strictObject({
  level: z.string().optional(),
  format: z.enum(["outline", "ascii", "json"]),
  region: rect.optional(),
  ids: z.array(z.string()).max(200).optional(),
});

const ViewMapImageSchema = z.strictObject({
  level: z.string().min(1),
  region: rect.optional(),
  showIds: z.boolean().optional(),
});

/** A 3D view by name: a whole-map kind, or a kind and the level or element it is of ("front:inn"). */
const ShotNameSchema = z.union([
  z.enum(["overview", "flagged", "changed"]),
  z.string().regex(/^(level|front|interior):\S+$/),
]);

/** The same with tools-1.14.0's close-ups: close:<placement id> and design:<assembly id>. */
const ShotNameWithCloseUpsSchema = z.union([
  z.enum(["overview", "flagged", "changed"]),
  z.string().regex(/^(level|front|interior|close|design):\S+$/),
]);

const VIEW_BUILD_3D_FIELDS = {
  shots: z.array(ShotNameSchema).min(1).max(4).optional(),
  max: z.int().min(1).max(4).optional(),
};

/** view_build_3d as tools-1.12.0 and older offer it: no colour (a conversation on those is held to it, `offersColour`). */
const ViewBuild3dBeforeColourSchema = z.strictObject(VIEW_BUILD_3D_FIELDS);

/** view_build_3d as tools-1.13.0 offers it: colour, no close-ups (a conversation on it is held to it, `offersCloseUps`). */
const ViewBuild3dBeforeCloseUpsSchema = z.strictObject({
  ...VIEW_BUILD_3D_FIELDS,
  colour: z.enum(RENDER3D_COLOURS).optional(),
});

const ViewBuild3dSchema = z.strictObject({
  ...VIEW_BUILD_3D_FIELDS,
  shots: z.array(ShotNameWithCloseUpsSchema).min(1).max(4).optional(),
  colour: z.enum(RENDER3D_COLOURS).optional(),
});

const CompilePreviewSchema = z.strictObject({ levels: z.array(z.string()).max(8).optional() });

const ListCatalogSchema = z.strictObject({
  what: z.enum(["themes", "features", "materials", "wall_styles", "presets"]),
  theme: z.string().optional(),
});

/** Three sides in tiles (x, y, z), none below 0. */
const pieceSides = z.array(z.number().min(0)).min(3).max(3);

const FindPiecesSchema = z.strictObject({
  words: z.string().max(80).optional(),
  shape: z.enum(PIECE_SHAPES).optional(),
  size: z
    .strictObject({ about: pieceSides.optional(), min: pieceSides.optional(), max: pieceSides.optional() })
    .optional(),
  kind: z.enum(["tile", "prop"]).optional(),
  colour: z.enum(PIECE_COLOURS).optional(),
  use: z.string().max(80).optional(),
  like: z.string().optional(),
  theme: z.string().optional(),
  page: z.int().min(1).max(20).optional(),
  show: z.array(z.string()).min(1).max(4).optional(),
});

/**
 * write_assembly (tools-1.14.0 on): the tool's loose JSON part is checked here by the plan's own part schema
 * (each operator's fields and limits), naming the part's path; edits by the ops' edit schema, without the piece-table
 * form (pieces are written as `pieces`).
 */
const WriteAssemblySchema = z.strictObject({
  baseVersion: z.int().min(0),
  id: IdSchema,
  name: z.string().min(1).max(60).optional(),
  meant: AssemblySchema.shape.meant.unwrap().optional(),
  pieces: z
    .array(z.strictObject({ key: z.string().regex(PIECE_KEY), id: z.string().max(64) }))
    .max(64)
    .optional(),
  parts: z.array(AssemblyPartSchema).min(1).max(160).optional(),
  edits: z
    .array(AssemblyEditSchema.options[0].or(AssemblyEditSchema.options[1]).or(AssemblyEditSchema.options[2]))
    .min(1)
    .max(40)
    .optional(),
  decks: AssemblySchema.shape.decks.unwrap().optional(),
  ways: AssemblySchema.shape.ways.unwrap().optional(),
  notes: z.string().max(1000).optional(),
});

/** technique_cards (tools-1.14.0 on; 02-contract-text §3.4). Core's own: the contract names the tool, not its input. */
export interface TechniqueCardsInput {
  need?: string;
  ids?: string[];
}

const TechniqueCardsSchema = z.strictObject({
  need: z.string().max(120).optional(),
  ids: z.array(z.string()).min(1).max(3).optional(),
});

export interface CreatePlanEnvelope {
  replace: boolean;
  summary: string;
  changes?: string[];
  plan: Record<string, unknown>;
}

export interface EditPlanValidated {
  baseVersion: number;
  summary: string;
  changes: string[];
  ops: PlanOp[];
}

export interface ToolInputs {
  update_brief: UpdateBriefInput;
  ask_questions: AskQuestionsInput;
  create_plan: CreatePlanEnvelope;
  edit_plan: EditPlanValidated;
  view_plan: ViewPlanInput;
  view_map_image: ViewMapImageInput;
  view_build_3d: Render3dRequest;
  compile_preview: CompilePreviewInput;
  list_catalog: ListCatalogInput;
  find_pieces: FindPiecesInput;
  write_assembly: WriteAssemblyInput;
  technique_cards: TechniqueCardsInput;
}

/** Each tool's input schema (what the executor holds a call to; test/unit/agent/toolSchemas.test.ts ties it to the
 * JSON Schema the model is shown). */
export const TOOL_INPUT_SCHEMAS: { readonly [K in ToolName]: z.ZodType } = {
  update_brief: UpdateBriefSchema,
  ask_questions: AskQuestionsSchema,
  create_plan: CreatePlanEnvelopeSchema,
  edit_plan: EditPlanSchema,
  view_plan: ViewPlanSchema,
  view_map_image: ViewMapImageSchema,
  view_build_3d: ViewBuild3dSchema,
  compile_preview: CompilePreviewSchema,
  list_catalog: ListCatalogSchema,
  find_pieces: FindPiecesSchema,
  write_assembly: WriteAssemblySchema,
  technique_cards: TechniqueCardsSchema,
};

export type ValidatedInput<K extends ToolName> =
  { ok: true; value: ToolInputs[K] } | { ok: false; errors: ReportError[] };

/** Validates `input` for tool `name`. Never throws. Errors carry JSON-pointer paths and hints. */
export function validateToolInput<K extends ToolName>(name: K, input: unknown): ValidatedInput<K> {
  return validateWith(name, TOOL_INPUT_SCHEMAS[name], input);
}

/**
 * view_build_3d held to the schema a conversation on tools-1.12.0 or older was shown (no `colour`): such a call with a
 * colour is refused exactly as it was before the option existed, so it never reaches the renderer.
 */
export function validateViewBuild3dBeforeColour(input: unknown): ValidatedInput<"view_build_3d"> {
  return validateWith("view_build_3d", ViewBuild3dBeforeColourSchema, input);
}

/**
 * view_build_3d held to the schema a conversation on tools-1.13.0 was shown (colour, no close:/design: views): such a
 * call naming a close-up is refused exactly as it was before tools-1.14.0 offered them.
 */
export function validateViewBuild3dBeforeCloseUps(input: unknown): ValidatedInput<"view_build_3d"> {
  return validateWith("view_build_3d", ViewBuild3dBeforeCloseUpsSchema, input);
}

function validateWith<K extends ToolName>(name: K, schema: z.ZodType, sent: unknown): ValidatedInput<K> {
  const raw = invalidJsonRaw(sent);
  if (raw !== null) {
    return {
      ok: false,
      errors: [
        {
          code: "invalid_json",
          msg: "the tool input was not valid JSON (it may have been cut off)",
          hint: "send the complete input again as valid JSON; split very large changes into several calls",
        },
      ],
    };
  }
  if (nestsDeeperThan(sent))
    return {
      ok: false,
      errors: [
        {
          code: "invalid_input",
          msg: `the tool input nests more than ${JSON_DEPTH_MAX} levels deep`,
          hint: "nest parts fewer levels deep: put repeated parts side by side in one operator",
        },
      ],
    };
  const input = withDefaults(name, sent);
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, value: parsed.data as ToolInputs[K] };
  const errors: ReportError[] = parsed.error.issues.map((issue) => {
    const pi = zodIssueToPlanIssue(issue, input, schema);
    const e: ReportError = { code: pi.code === "schema" ? "invalid_input" : pi.code, msg: pi.message };
    if (pi.path !== undefined && pi.path !== "") e.path = pi.path;
    if (pi.hint !== undefined) e.hint = pi.hint;
    const m = name === "edit_plan" ? /^\/ops\/(\d+)/.exec(pi.path ?? "") : null;
    if (m?.[1] !== undefined) e.op = Number(m[1]);
    if (name === "list_catalog" || name === "view_plan") addEnumHint(e, issue);
    if (name === "view_build_3d" && schema === ViewBuild3dSchema && /^\/shots(\/\d+)?$/.test(e.path ?? "")) {
      // tools-1.14.0 on (new working text): the name itself said, and every kind of view, close-ups too; an error on
      // the list itself (too many views, none, not a list) gets the same list of views
      const shot = e.path === "/shots" ? null : shotAt(input, issue.path[1]);
      if (shot !== null) e.msg = `"${shot}" is not a view`;
      e.hint =
        "a view is overview, flagged, changed, level:<level id>, front:<element id>, interior:<element id>, close:<placement id> or design:<assembly id>";
    } else if (name === "view_build_3d" && (e.path ?? "").startsWith("/shots/"))
      e.hint =
        "a view is overview, flagged, changed, level:<level id>, front:<element id> or interior:<element id>";
    if (name === "view_build_3d" && e.path === "/colour" && issue.code === "invalid_value")
      e.hint = 'colour is a string: "kind" (the default), "true" or "both"';
    return e;
  });
  return { ok: false, errors };
}

/** The view name at `index` of an input's shots, when it is a string. */
function shotAt(input: unknown, index: PropertyKey | undefined): string | null {
  const shots = (input as { shots?: unknown } | null)?.shots;
  if (!Array.isArray(shots) || typeof index !== "number") return null;
  const s: unknown = shots[index];
  return typeof s === "string" ? s : null;
}

function addEnumHint(e: ReportError, issue: z.core.$ZodIssue): void {
  if (e.hint !== undefined || issue.code !== "invalid_value") return;
  e.hint = `use one of: ${issue.values.map(String).join(", ")}`;
}

/** Feature types accepted in plans (for list_catalog). */
export const FEATURE_TYPE_LIST: readonly string[] = FEATURE_TYPES;
