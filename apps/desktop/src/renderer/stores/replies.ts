/**
 * The conversation's replies as the spending menu lists them: one per turn, however many steps it took. Each step's
 * assistant item has meta of its own, with that step's tokens and the turn's cost so far (main/agent/engine.ts), so
 * the reply's cost is the last step's and its tokens are all of them.
 */
import type { ChatMessageMeta, Conversation } from "../../shared/project";
import type { Usage } from "../../main/agent/provider/types";

export interface Reply {
  id: string;
  at: string;
  meta: ChatMessageMeta;
  usage: Usage;
}

/** The last `n` replies, newest first. */
export function lastReplies(conv: Pick<Conversation, "items" | "meta">, n: number): Reply[] {
  const byTurn = new Map<string, Reply>();
  for (const it of conv.items) {
    if (it.type !== "assistant") continue;
    const meta = conv.meta[it.id];
    if (!meta) continue;
    const u = byTurn.get(it.turnId)?.usage;
    const usage: Usage = {
      inputTokens: (u?.inputTokens ?? 0) + meta.usage.inputTokens,
      outputTokens: (u?.outputTokens ?? 0) + meta.usage.outputTokens,
      cacheReadTokens: (u?.cacheReadTokens ?? 0) + meta.usage.cacheReadTokens,
      cacheWriteTokens: (u?.cacheWriteTokens ?? 0) + meta.usage.cacheWriteTokens,
    };
    byTurn.set(it.turnId, { id: it.id, at: it.createdAt, meta, usage });
  }
  return [...byTurn.values()].slice(-n).reverse();
}
