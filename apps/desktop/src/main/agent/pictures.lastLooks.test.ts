/**
 * lastLooks (pictures.ts): the version each assembly was last seen at in a close-up of the conversation, read from the
 * transcript: a view_build_3d call naming close:<placement> or design:<assembly> whose result carries a picture; a
 * refused call, a map view and a picture dropped since are read as the transcript says.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DROPPED_PICTURE_TEXT, PICTURES_HEADER } from "@slabyrinth/core/agent";
import type { MapPlan } from "@slabyrinth/core/contracts/plan";
import { lastLooks } from "./pictures";
import type { ChatItem } from "./provider/types";

const PLAN = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL("../../../../../packages/core/test/fixtures/plans/assembly-ground.json", import.meta.url),
    ),
    "utf8",
  ),
) as MapPlan;

const at = "2026-12-14T10:00:00.000Z";
let n = 0;
/** A view_build_3d call and its result: a picture of `version`, a refusal, or a picture dropped since. */
function look(shot: string, version: number, how: "picture" | "refused" | "dropped" = "picture"): ChatItem[] {
  const callId = `c${String(++n)}`;
  const header = { type: "text" as const, text: `${PICTURES_HEADER}${String(version)} (by kind).` };
  const content =
    how === "refused"
      ? [{ type: "text" as const, text: "REJECTED" }]
      : how === "dropped"
        ? [header, { type: "text" as const, text: DROPPED_PICTURE_TEXT }]
        : [header, { type: "image" as const, mediaType: "image/png" as const, dataBase64: "AA==" }];
  return [
    {
      type: "assistant",
      id: `a${String(n)}`,
      turnId: "t",
      parts: [{ type: "tool_call", callId, name: "view_build_3d", input: { shots: [shot] } }],
      stopReason: "tool_use",
      servedBy: { providerId: "anthropic", modelId: "m" },
      createdAt: at,
    } as ChatItem,
    {
      type: "tool_results",
      id: `r${String(n)}`,
      turnId: "t",
      results: [{ callId, name: "view_build_3d", isError: how === "refused", content }],
      createdAt: at,
    } as ChatItem,
  ];
}

describe("the last look at each assembly", () => {
  it("a placement's close-up and the design's own count for the assembly; the latest version wins", () => {
    const items = [
      ...look("close:shelter_west", 2),
      ...look("design:shelter", 5),
      ...look("close:shelter_east", 4),
    ];
    expect(lastLooks(items, PLAN)).toEqual(new Map([["shelter", 5]]));
  });

  it("a refused call and a map view are no look; a picture dropped since still is", () => {
    expect(lastLooks([...look("design:shelter", 3, "refused"), ...look("overview", 4)], PLAN)).toEqual(
      new Map(),
    );
    expect(lastLooks(look("design:shelter", 3, "dropped"), PLAN)).toEqual(new Map([["shelter", 3]]));
  });
});
