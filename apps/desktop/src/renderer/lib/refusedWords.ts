/**
 * What to say when a request is turned down for the account or the key, and no retry helps: what it is and what to do,
 * without amounts. Main keeps the cases apart by the HTTP status (provider/anthropic/errors.ts names the pages of
 * Anthropic's docs they come from). A case not known here is said in Anthropic's own words, never guessed; without a
 * status the words may be ours (an answer that gave none), and are not called Anthropic's.
 */
import type { ProviderErrorInfo } from "../../main/agent/provider/types";

export interface RefusedWords {
  title: string;
  body: string;
}

const LONGEST = 300;
const short = (message: string): string => {
  const s = message.trim();
  return s.length > LONGEST ? `${s.slice(0, LONGEST)}…` : s;
};
const anthropicSays = (message: string): string => `Anthropic says: "${short(message)}"`;

/** Null when `e` is another kind of failure. */
export function refusedWords(e: ProviderErrorInfo): RefusedWords | null {
  if (e.kind !== "permission" && e.kind !== "invalid_request") return null;
  if (e.httpStatus === undefined) return { title: "The request was refused.", body: short(e.message) };
  const unknown = { title: "Anthropic refused the request.", body: anthropicSays(e.message) };
  if (e.kind === "invalid_request") return unknown;
  // (both limits say when they end: "You will regain access on 2026-09-01 at 00:00 UTC.")
  const until = /regain access on (\d{4}-\d{2}-\d{2} at \d{2}:\d{2} UTC)/.exec(e.message)?.[1];
  const again = `Requests work again ${until === undefined ? "when the limit starts anew" : `on ${until}`}.`;
  switch (e.httpStatus) {
    case 400:
      return {
        title: "You've reached the spending limit set in your Anthropic account.",
        body: `${again} To go on sooner, raise or remove the limit in the Anthropic Console.`,
      };
    case 429:
      return {
        title: "Your Anthropic account has reached its monthly spending cap.",
        body: `${again} To go on sooner, ask for a higher limit in the Anthropic Console.`,
      };
    case 402:
      return {
        title: "There's a billing problem with your Anthropic account.",
        body: "Check your payment details and credit in the Anthropic Console.",
      };
    case 403:
      return {
        title: "Your API key doesn't have permission for this request.",
        body: `${anthropicSays(e.message)} Switch model, or check the key's access in the Anthropic Console.`,
      };
    default:
      return unknown;
  }
}
