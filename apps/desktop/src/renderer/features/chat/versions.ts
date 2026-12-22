/** What the chat needs to know of the versions Claude made: which have no message yet, and what each one took. */
import type { ChatItem } from "../../../main/agent/provider/types";
import type { ChatMessageMeta } from "../../../shared/project";
import type { TurnState } from "../../stores/chatReducer";
import { versionCosts, type VersionRow } from "../../stores/project";

/**
 * Claude's versions of this conversation whose message is not in the chat: a step's message is saved when all its calls
 * have run, its versions one by one before that. (Also those of a step the app never finished: it was closed.) Versions
 * from before the first message belong to an earlier conversation, undone ones to a reply that was retried.
 */
export function unsavedVersions(
  items: readonly ChatItem[],
  versions: readonly VersionRow[],
  undone: readonly number[],
): VersionRow[] {
  const first = items.find((i) => i.type === "user");
  if (!first) return [];
  const messages = new Set(items.flatMap((i) => (i.type === "assistant" ? [i.id] : [])));
  return versions.filter(
    (v) =>
      v.author === "ai" &&
      v.messageId !== undefined &&
      !messages.has(v.messageId) &&
      !undone.includes(v.number) &&
      v.createdAt >= first.createdAt,
  );
}

export interface VersionTook {
  /** Since the run began, or since the version before it in the same run. */
  ms?: number;
  usd?: number;
}

/**
 * What each version took, by number: known the moment it is saved. `run`: the run that goes on, or the last one of this
 * window. A version made in the same step as the one before it took nothing of its own.
 */
export function versionsTook(
  versions: readonly VersionRow[],
  items: readonly ChatItem[],
  meta: Readonly<Record<string, ChatMessageMeta>>,
  run: Pick<TurnState, "turnId" | "begunAt"> | null,
): Map<number, VersionTook> {
  const turnOf = new Map<string, string>();
  /** When each turn began. */
  const since = new Map<string, number>();
  if (run) since.set(run.turnId, run.begunAt);
  items.forEach((it, i) => {
    if (it.type !== "assistant") return;
    turnOf.set(it.id, it.turnId);
    // a step's results are saved together with its message, whose meta says how long the turn had run by then (the
    // GM's answer to a question is a result too, but of the next turn, and comes when the GM likes)
    const saved = items[i + 1];
    const m = meta[it.id];
    if (m && saved?.type === "tool_results" && saved.turnId === it.turnId)
      since.set(it.turnId, Date.parse(saved.createdAt) - m.durationMs);
  });
  if (run)
    for (const v of versions)
      if (v.messageId !== undefined && !turnOf.has(v.messageId) && Date.parse(v.createdAt) >= run.begunAt)
        turnOf.set(v.messageId, run.turnId);
  const costs = versionCosts(
    versions,
    [...turnOf].map(([id, turnId]) => ({ type: "assistant", id, turnId })),
  );
  const out = new Map<number, VersionTook>();
  for (const v of [...versions].sort((a, b) => a.number - b.number)) {
    const took: VersionTook = {};
    const turn = v.messageId === undefined ? undefined : turnOf.get(v.messageId);
    const from = turn === undefined ? undefined : since.get(turn);
    const at = Date.parse(v.createdAt);
    if (turn !== undefined && from !== undefined && at >= from) {
      if (at - from >= 1000) took.ms = at - from;
      since.set(turn, at);
    }
    const usd = costs.get(v.number);
    if (usd !== undefined && usd > 0) took.usd = usd;
    out.set(v.number, took);
  }
  return out;
}

/** What a version's list says beyond its title (a design's one change is its title again). */
export function changesBeyondTitle(v: Pick<VersionRow, "summary" | "changeSummary">): string[] {
  const words = (s: string): string =>
    s
      .trim()
      .replace(/[.…]+$/, "")
      .toLowerCase();
  return v.changeSummary.filter((c) => words(c) !== words(v.summary));
}
