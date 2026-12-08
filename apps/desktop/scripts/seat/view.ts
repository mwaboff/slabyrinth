/**
 * What the model in the seat is shown: the content blocks the app's request would add to the conversation since the
 * model last read it (tool results, the GM's message, the app's context messages), in the request's own order, its
 * text verbatim and its pictures written as PNG files whose paths are listed where the pictures stand.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DROPPED_PICTURE_TEXT } from "@slabyrinth/core/agent";
import type { WireBlock } from "./seatEngine";

/** Said to the model in the seat when the app ends its turn without a step (it is not told why, as in the app). */
export const TURN_ENDED =
  "[seat] The app has ended this turn here. Do not call anything more and do not reply: stop now. Your next input comes with the GM's next message.";
/** Said after the model's final reply. */
export const REPLY_TAKEN = "[seat] Your reply went to the GM. The turn is over: stop now.";

export interface ModelView {
  /** Exactly what the model reads, as text (pictures as `[picture: <path>]` lines). */
  text: string;
  /** The same as blocks: text, or a picture file. */
  blocks: Array<{ type: "text"; from: string; text: string } | { type: "image"; from: string; path: string }>;
  pictures: string[];
}

type Block = Record<string, unknown>;

/** The tool names of the calls in the request, by call id (a tool result names only its call). */
function toolNames(all: readonly WireBlock[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of all)
    if (b.role === "assistant" && b.block["type"] === "tool_use")
      out.set(String(b.block["id"]), String(b.block["name"]));
  return out;
}

function imageData(b: Block): string | null {
  const src = b["source"] as { type?: string; data?: string } | undefined;
  return src?.type === "base64" && typeof src.data === "string" ? src.data : null;
}

/**
 * The view of `all.slice(from)` for the model; pictures go to `dir`. `dropped`: indices of blocks the model was shown
 * before whose pictures the app has since replaced by their captions (said once, in the seat's words).
 */
export function modelView(
  all: readonly WireBlock[],
  from: number,
  dir: string,
  dropped: number[] = [],
): ModelView {
  const names = toolNames(all);
  const view: ModelView = { text: "", blocks: [], pictures: [] };
  const lines: string[] = [];
  const text = (src: string, t: string): void => {
    view.blocks.push({ type: "text", from: src, text: t });
    lines.push(t);
  };
  const picture = (src: string, data: string): void => {
    const path = join(dir, `picture-${String(view.pictures.length + 1)}.png`);
    writeFileSync(path, Buffer.from(data, "base64"));
    view.pictures.push(path);
    view.blocks.push({ type: "image", from: src, path });
    lines.push(`[picture: ${path}]`);
  };
  if (dropped.length > 0)
    lines.push(
      `[seat] The app has now replaced ${String(dropped.length)} earlier picture(s) of older plan versions in your conversation by this text, after their captions: "${DROPPED_PICTURE_TEXT}" Do not rely on those pictures any more.`,
      "",
    );
  for (const b of all.slice(from)) {
    if (b.role === "assistant") continue;
    const type = b.block["type"];
    if (b.role === "system") {
      if (type === "text") {
        lines.push("=== app context (a system message from the app) ===");
        text("context", String(b.block["text"]));
        lines.push("");
      }
      continue;
    }
    if (type === "tool_result") {
      const id = String(b.block["tool_use_id"]);
      const err = b.block["is_error"] === true ? ", is_error" : "";
      lines.push(`=== tool_result for ${names.get(id) ?? "?"} (call ${id}${err}) ===`);
      const content = b.block["content"];
      const parts: Block[] =
        typeof content === "string"
          ? [{ type: "text", text: content }]
          : ((content as Block[] | undefined) ?? []);
      for (const [k, p] of parts.entries()) {
        if (k > 0) lines.push("---");
        if (p["type"] === "text") text(`result ${id}`, String(p["text"]));
        else if (p["type"] === "image") {
          const data = imageData(p);
          if (data !== null) picture(`result ${id}`, data);
        }
      }
      lines.push("");
      continue;
    }
    if (type === "text") {
      lines.push("=== GM ===");
      text("gm", String(b.block["text"]));
      lines.push("");
    } else if (type === "image") {
      const data = imageData(b.block);
      if (data !== null) picture("gm", data);
    }
  }
  view.text = lines.join("\n").trimEnd();
  return view;
}
