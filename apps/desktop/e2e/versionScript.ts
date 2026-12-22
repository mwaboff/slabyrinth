/**
 * Scripted replies of runs that make several versions (e2e/versions.spec.ts and its camera, versions.shots.ts): the
 * crypt of uiScript.ts, its changes, and designs built from pieces, which are versions of their own.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { UI_PLAN } from "./uiScript";

export const say = (text: string) => ({ type: "text", text });
const call = (callId: string, name: string, input: unknown) => ({ type: "tool_call", callId, name, input });
const usage = { inputTokens: 1200, outputTokens: 2400, cacheReadTokens: 9000, cacheWriteTokens: 300 };

/** One step of Claude's: a thought of `thinkMs` first, under `title`; what it says is streamed. */
export const step = (parts: unknown[], thinkMs = 0, title = "Deciding how the levels connect") => ({
  kind: "reply",
  usage,
  stream: [{ type: "thinking" }, { type: "thinking", title }, { waitMs: thinkMs }],
  streamText: parts.flatMap((p) =>
    (p as { type: string }).type === "text" ? [(p as { text: string }).text] : [],
  ),
  parts,
});

export const draft = call("v1", "create_plan", {
  replace: false,
  summary: "First draft of the drowned crypt",
  changes: ["Two levels under the abbey", "A flooded cistern below the upper crypts"],
  plan: UI_PLAN,
});

/** Version `n`: new notes for the guardroom, with a list of two changes. */
export const edit = (n: number, summary: string, changes: string[]) =>
  call(`v${String(n)}`, "edit_plan", {
    baseVersion: n - 1,
    summary,
    changes,
    ops: [{ op: "update", id: "guard", set: { notes: `${summary}.` } }],
  });

const shelter = (
  JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL("../../../packages/core/test/fixtures/plans/assembly-ground.json", import.meta.url),
      ),
      "utf8",
    ),
  ) as { assemblies: Array<{ meant: unknown; pieces: Record<string, string>; parts: unknown }> }
).assemblies[0];

/** Version `n`: a design built from pieces. */
export const design = (n: number, name: string) =>
  call(`v${String(n)}`, "write_assembly", {
    baseVersion: n - 1,
    id: `design_${String(n)}`,
    name,
    meant: shelter?.meant,
    pieces: Object.entries(shelter?.pieces ?? {}).map(([key, id]) => ({ key, id: id.slice(0, 8) })),
    parts: shelter?.parts,
  });
