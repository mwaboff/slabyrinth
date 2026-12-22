/**
 * The quiet line in the chat when Claude looked at the map in 3D (its view_build_3d call, or the app's one look after
 * the first draft): "Claude looked at the Old ferris wheel up close, from three sides", and "Show picture" opens the
 * very picture Claude got, from the tool result the chat already holds (no IPC). Once a newer version is built the
 * picture is no longer kept in the conversation; the line stays and says so.
 *
 * It reads the result as core's view3dTool writes it: a text block starting "3D PICTURE of plan vN" whose next lines
 * are the numbered captions (lookWords.ts says them), and the image after it (Look3dRow.test.tsx holds the two together).
 */
import { useMemo, useState } from "react";
import type { ChatItem } from "../../../main/agent/provider/types";
import { useProject } from "../../stores/project";
import { lookWords } from "./lookWords";

type ToolResult = Extract<ChatItem, { type: "tool_results" }>["results"][number];

export interface Look3d {
  version: number;
  /** Core's caption per view, without its number, in the sheet's order: written for the model, never shown as it is. */
  captions: string[];
  /** The picture (base64 PNG), or null when it is no longer kept. */
  png: string | null;
  /** Set when the app's look could not be made: why, in plain words (core view3dTool's no-look line). */
  missing?: string;
}

const HEADER = /^3D PICTURE of plan v(\d+)\b/;
const NO_LOOK = /^NO 3D PICTURE of plan v(\d+): (.*?)\.?$/;

/** The 3D look in a tool result, or null when it has none. */
export function look3dOf(result: ToolResult | undefined): Look3d | null {
  if (!result) return null;
  const at = result.content.findIndex((c) => c.type === "text" && HEADER.test(c.text));
  const head = result.content[at];
  if (at < 0 || head?.type !== "text") {
    for (const c of result.content) {
      const m = c.type === "text" ? NO_LOOK.exec(c.text.split("\n")[0] ?? "") : null;
      if (m) return { version: Number(m[1]), captions: [], png: null, missing: m[2] ?? "" };
    }
    return null;
  }
  const [first = "", ...lines] = head.text.split("\n");
  const version = Number(HEADER.exec(first)?.[1] ?? 0);
  const image = result.content.slice(at + 1).find((c) => c.type === "image");
  return {
    version,
    captions: lines.flatMap((c) => /^\d+\.\s*(.+)$/.exec(c)?.[1] ?? []),
    png: image?.type === "image" ? image.dataBase64 : null,
  };
}

export function Look3dRow({ look }: { look: Look3d }) {
  const [open, setOpen] = useState(false);
  const plan = useProject((s) => s.snap?.plan ?? null);
  // (the thread reads the result anew each time it draws: the same captions are the same sentence)
  const captions = look.captions.join("\n");
  const said = useMemo(() => lookWords(captions.split("\n"), plan), [captions, plan]);
  if (look.missing !== undefined)
    return (
      <div className="look3d">
        <p className="look3d__line">
          No 3D look at v{look.version}: {look.missing}.
        </p>
      </div>
    );
  return (
    <div className="look3d">
      <p className="look3d__line">
        {said}.{" "}
        {look.png !== null ? (
          <button
            className="btn btn--link"
            aria-expanded={open}
            onClick={() => {
              setOpen((v) => !v);
            }}
          >
            {open ? "Hide picture" : "Show picture"}
          </button>
        ) : (
          <span>(The picture of v{look.version} is no longer kept.)</span>
        )}
      </p>
      {open && look.png !== null && (
        <img
          className="look3d__img"
          src={`data:image/png;base64,${look.png}`}
          alt={`The picture Claude got of v${String(look.version)}. ${said}.`}
        />
      )}
    </div>
  );
}
