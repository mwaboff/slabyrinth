/**
 * technique_cards (generator 8; tools-1.14.0 on, 02-contract-text §3.4): up to 3 technique cards by ids or by need
 * (agent/cards/select.ts). It reads, never changes the plan. A card the conversation was already sent
 * (AgentToolContext.cardsSent, which the engine reads from the conversation's earlier results) is named, not sent
 * again. An unknown id, or neither need nor ids, is a rejection, which sends no card.
 */
import { cardText } from "../cards/card";
import { cardsFor } from "../cards/cardSets";
import { pickCards } from "../cards/select";
import { validateToolInput } from "../inputs";
import type { ToolOutcome } from "../tools";
import type { AgentToolContext } from "./ports";
import { fail, textResult } from "./results";

const TOOL = "technique_cards";
const INDEX_HINT = "use an id from the index in this tool's description";

export function runTechniqueCards(ctx: AgentToolContext, input: unknown): ToolOutcome {
  const v = validateToolInput(TOOL, input);
  if (!v.ok) return fail(TOOL, ctx.head, v.errors);
  const { need, ids } = v.value;
  if ((need === undefined || need.trim() === "") && ids === undefined)
    return fail(TOOL, ctx.head, [
      { code: "invalid_input", msg: "give need (a few words) or ids from the index", hint: INDEX_HINT },
    ]);
  const pick = pickCards(cardsFor(ctx.toolsVersion), { need, ids }, ctx.cardsSent ?? new Set());
  if (pick.unknown.length > 0)
    return fail(
      TOOL,
      ctx.head,
      pick.unknown.map((id) => ({
        code: "card_unknown",
        path: `/ids/${String((ids ?? []).indexOf(id))}`,
        msg: `no card has the id "${id}"`,
        hint: INDEX_HINT,
      })),
    );
  const parts = pick.cards.map(cardText);
  if (pick.given.length > 0) parts.push(`Given above, not sent again: ${pick.given.join(", ")}.`);
  if (parts.length === 0)
    parts.push(`No card matches "${need ?? ""}". Ask by ids from the index in this tool's description.`);
  return textResult(parts.join("\n\n"));
}
