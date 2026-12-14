/**
 * The tool executor (contract `ExecuteTool`): pure core code that turns one validated tool call into a
 * ToolOutcome. It never commits anything itself; the engine commits `newPlan` / `newBrief`.
 *
 * Every input is validated first (inputs.ts). Every rejection uses the §3.4 format and leaves the plan unchanged.
 * Geometry, text views and compile estimates come through injected ports so tests can use fakes; the defaults
 * (`defaultExecutorPorts`) are the real WP1/WP2 functions.
 *
 * One function per tool in agent/toolRun/ (planTools, viewTools, briefTools, catalogTool, compilePreview), each
 * taking the executor's ToolRunCtx (ports, the last design review per plan) when it needs it; results.ts builds the
 * rejections they share, applied.ts the content of an applied create/edit.
 */
import { planWords } from "../resolve";
import { invalidJsonRaw } from "./inputs";
import { conversationHasTool, isToolName } from "./serialize";
import type { ToolName, ToolOutcome } from "./tools";
import { runAskQuestions, runUpdateBrief } from "./toolRun/briefTools";
import { runListCatalog } from "./toolRun/catalogTool";
import { runCompilePreview } from "./toolRun/compilePreview";
import { ToolRunCtx } from "./toolRun/context";
import { runFindPieces } from "./toolRun/findPieces";
import { runWriteAssembly } from "./toolRun/writeAssembly";
import { runCreatePlan, runEditPlan } from "./toolRun/planTools";
import type { AgentExecuteTool, AgentToolContext, ExecutorPorts } from "./toolRun/ports";
import { defaultExecutorPorts } from "./toolRun/ports";
import { fail } from "./toolRun/results";
import { runViewBuild3d } from "./toolRun/view3dTool";
import { runViewMapImage, runViewPlan } from "./toolRun/viewTools";

export { compilePreviewText, PREVIEW_CAPS } from "./toolRun/compilePreview";
export { completeAuthoredPlan } from "./toolRun/planTools";
export {
  DROPPED_PICTURE_TEXT,
  NO_LOOK_HEADER,
  PICTURE_BUDGET_CODE,
  PICTURES_HEADER,
  noLookContent,
  isCloseUp,
  offersCloseUps,
  offersColour,
  pictureVersionOf,
  picturesContent,
  saysWhenNoLook,
  withoutPicture,
  type NoLookReason,
  type PictureCause,
} from "./toolRun/view3dTool";
export {
  defaultExecutorPorts,
  type AgentExecuteTool,
  type AgentToolContext,
  type ExecutorPorts,
} from "./toolRun/ports";

type ToolRun = (r: ToolRunCtx, ctx: AgentToolContext, input: unknown) => ToolOutcome | Promise<ToolOutcome>;

/** The run of each tool. */
const TOOL_RUNS: Record<ToolName, ToolRun> = {
  update_brief: (_r, ctx, input) => runUpdateBrief(ctx, input),
  ask_questions: (_r, ctx, input) => runAskQuestions(ctx, input),
  create_plan: runCreatePlan,
  edit_plan: runEditPlan,
  view_plan: runViewPlan,
  view_map_image: (_r, ctx, input) => runViewMapImage(ctx, input),
  view_build_3d: (_r, ctx, input) => runViewBuild3d(ctx, input),
  compile_preview: (_r, ctx, input) => runCompilePreview(ctx, input),
  list_catalog: (_r, ctx, input) => runListCatalog(ctx, input),
  find_pieces: runFindPieces,
  write_assembly: runWriteAssembly,
};

/**
 * Tools added after the released tool lists (tools-1.14.0 on): run only for a conversation whose own frozen tool list
 * shows them (`toolsVersion`; absent: a version before them), so one on a released list is answered as for any tool it
 * was never given.
 */
const LATER_TOOLS: ReadonlySet<ToolName> = new Set<ToolName>(["find_pieces", "write_assembly"]);

/** Whether the executor runs `name` for a conversation on `toolsVersion` (the engine asks before it prepares a run). */
export function offersTool(name: string, toolsVersion: string | undefined): boolean {
  if (!isToolName(name)) return false;
  if (!LATER_TOOLS.has(name)) return true;
  return toolsVersion !== undefined && conversationHasTool(name, true, toolsVersion);
}

/** `onError`: told of failures a tool run falls back from (ToolRunCtx), for the host's log. */
export function createToolExecutor(
  ports: ExecutorPorts = defaultExecutorPorts,
  onError?: (what: string, err: unknown) => void,
): AgentExecuteTool {
  const r = new ToolRunCtx(ports, onError);
  return async (ctx, name, input) => {
    if (!isToolName(name) || !offersTool(name, ctx.toolsVersion)) return unknownTool(ctx, name);
    const raw = invalidJsonRaw(input);
    if (raw !== null) return invalidJson(raw);
    return inPlanWords(ctx, await TOOL_RUNS[name](r, ctx, input));
  };
}

/**
 * The boundary where the model reads the app: every text of a tool result in its plan's own words (resolve/objects.ts
 * `planWords`): an element or level a composed object's site made reads as its object and a named place, a path names
 * only what the plan has. A plan with no objects is unchanged.
 */
function inPlanWords(ctx: AgentToolContext, out: ToolOutcome): ToolOutcome {
  const plan = (out.ok ? out.newPlan?.plan : undefined) ?? ctx.plan;
  if (!plan) return out;
  const words = planWords(plan);
  if (words === null) return out;
  return {
    ...out,
    content: out.content.map((c) => (c.type === "text" ? { ...c, text: words(c.text) } : c)),
  };
}

function unknownTool(ctx: AgentToolContext, name: string): ToolOutcome {
  return fail(name, ctx.head, [
    {
      code: "invalid_input",
      msg: `there is no tool "${name}"`,
      hint: "use one of the tools you were given",
    },
  ]);
}

/** The skill's error result for unparseable tool input (eager input streaming). */
function invalidJson(raw: unknown): ToolOutcome {
  return {
    ok: false,
    content: [{ type: "text", text: JSON.stringify({ INVALID_JSON: raw }) }],
    errors: [
      {
        code: "invalid_input",
        message: "tool input was not valid JSON",
        hint: "send the complete input again",
      },
    ],
  };
}

/** Default executor wired to the real core functions. */
export const executeTool: AgentExecuteTool = createToolExecutor();
