/**
 * Deterministic serialization of the tool list. The serialized bytes are part of the prompt-cache key and of the
 * prefix that preserved thinking is bound to, so they must never change within a conversation: schemas are
 * rendered with sorted keys (canonical JSON) and the tool order is the contract order.
 */
import { canonicalJson } from "../util/canonical";
import { TOOLS_1_7_0 } from "./tools.frozen";
import { TOOLS_1_8_0 } from "./tools.frozen.v1_8_0";
import { TOOLS_1_9_0 } from "./tools.frozen.v1_9_0";
import { TOOLS_1_10_0 } from "./tools.frozen.v1_10_0";
import { TOOLS_1_11_0 } from "./tools.frozen.v1_11_0";
import { TOOLS_1_12_0 } from "./tools.frozen.v1_12_0";
import { TOOLS_1_13_0 } from "./tools.frozen.v1_13_0";
import { TOOLS_1_14_0 } from "./tools.frozen.v1_14_0";
import { TOOLS_1_15_0 } from "./tools.frozen.v1_15_0";
import { TOOL_DEFINITIONS, type JsonSchema, type ToolDefinition, type ToolName } from "./tools";

/** Published tool lists by version (tools.frozen*.ts). A version not listed here uses the working list. */
export const FROZEN_TOOLS: Readonly<Record<string, readonly ToolDefinition[]>> = {
  "tools-1.7.0": TOOLS_1_7_0,
  "tools-1.8.0": TOOLS_1_8_0,
  "tools-1.9.0": TOOLS_1_9_0,
  "tools-1.10.0": TOOLS_1_10_0,
  "tools-1.11.0": TOOLS_1_11_0,
  "tools-1.12.0": TOOLS_1_12_0,
  "tools-1.13.0": TOOLS_1_13_0,
  "tools-1.14.0": TOOLS_1_14_0,
  "tools-1.15.0": TOOLS_1_15_0,
};

/** The tools whose results are pictures: offered only to a conversation on a model with image input. */
const PICTURE_TOOLS: ReadonlySet<string> = new Set<ToolName>(["view_map_image", "view_build_3d"]);

/**
 * The frozen tool list for a conversation. The picture tools (`view_map_image`, and `view_build_3d` from
 * tools-1.11.0) are offered only when the conversation started on a model with image input (architecture §3.3
 * item 4); the decision is frozen with the conversation. A conversation on a published tools version
 * (`toolsVersion`) gets that version's frozen definitions; otherwise (new conversations, versions before
 * tools-1.7.0) the working TOOL_DEFINITIONS.
 */
export function toolsForConversation(imageToolEnabled: boolean, toolsVersion?: string): ToolDefinition[] {
  const defs = (toolsVersion !== undefined ? FROZEN_TOOLS[toolsVersion] : undefined) ?? TOOL_DEFINITIONS;
  return defs
    .filter((t) => imageToolEnabled || !PICTURE_TOOLS.has(t.name))
    .map((t) => ({
      ...t,
      inputSchema: canonicalSchema(t.inputSchema),
    }));
}

/**
 * Whether a conversation's frozen tool list offers `name` (a conversation on a released tools version never sees a
 * tool added later, and the app never acts as if it had one).
 */
export function conversationHasTool(
  name: ToolName,
  imageToolEnabled: boolean,
  toolsVersion?: string,
): boolean {
  return toolsForConversation(imageToolEnabled, toolsVersion).some((t) => t.name === name);
}

/** A deep copy of `schema` whose object keys are in canonical (sorted) order. */
export function canonicalSchema(schema: JsonSchema): JsonSchema {
  return JSON.parse(canonicalJson(schema)) as JsonSchema;
}

/** The exact bytes of the neutral tool list (name, description, schema), used for snapshots and cache checks. */
export function serializeTools(tools: readonly ToolDefinition[]): string {
  return tools
    .map((t) => canonicalJson({ name: t.name, description: t.description, input_schema: t.inputSchema }))
    .join("\n");
}

export function isToolName(name: string): name is ToolName {
  return TOOL_DEFINITIONS.some((t) => t.name === name);
}

/**
 * Tools added after the released tool lists (tools-1.14.0 on): run only for a conversation whose own frozen tool list
 * shows them (`toolsVersion`; absent: a version before them), so one on a released list is answered as for any tool it
 * was never given.
 */
const LATER_TOOLS: ReadonlySet<ToolName> = new Set<ToolName>([
  "find_pieces",
  "write_assembly",
  "technique_cards",
]);

/**
 * Whether the executor runs `name` for a conversation on `toolsVersion` (the engine asks before it prepares a run; a
 * tool result asks before it names a tool).
 */
export function offersTool(name: string, toolsVersion: string | undefined): boolean {
  if (!isToolName(name)) return false;
  if (!LATER_TOOLS.has(name)) return true;
  return toolsVersion !== undefined && conversationHasTool(name, true, toolsVersion);
}
