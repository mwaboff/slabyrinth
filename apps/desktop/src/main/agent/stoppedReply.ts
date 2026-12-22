/**
 * A reply the GM stopped (Stop, or "Send now"): what is kept of it, and the app's note that tells Claude about it before
 * the GM's next message. The reply itself is never sent back (excludedFromContext), so without the note Claude would
 * read "yes, but smaller" with nothing before it that says what of.
 */
import type { AssistantPart, ChatItem } from "./provider/types";

/** What Claude was writing when the stop came: a thought, a call (its tool's name), or null (words, or nothing). */
export type Writing = { kind: "thought" } | { kind: "call"; name: string } | null;

const PLAN_CALLS: Record<string, string> = {
  create_plan: "the plan",
  edit_plan: "a plan change",
  write_assembly: "a design built from pieces",
};

/** What was cut off, for the GM and for Claude, where the words written so far don't show it. */
function cutOff(writing: Writing): string | null {
  if (writing === null) return null;
  if (writing.kind === "thought") return "Cut off while thinking.";
  const plan = PLAN_CALLS[writing.name];
  return plan === undefined ? null : `Cut off while writing ${plan}. It was not saved.`;
}

/** The parts of the stopped reply as the conversation keeps them, for the screen only. */
export function stoppedParts(text: string, writing: Writing): AssistantPart[] {
  const cut = cutOff(writing);
  return [
    ...(text === "" ? [] : [{ type: "text" as const, text }]),
    ...(cut === null ? [] : [{ type: "notice" as const, kind: "truncated" as const, text: cut }]),
  ];
}

/** The most of the stopped reply's words the note quotes: its end, which the GM read last. */
export const QUOTE_LIMIT = 2000;

/**
 * The note that goes before the GM's next message when the reply before it was stopped, or null. It reads the
 * conversation only: the message that follows a stopped reply gets it, once, also after the app was closed; a Retry has
 * cut the stopped reply out, and a finished one never had the mark.
 */
export function stoppedReplyNote(items: readonly ChatItem[], head: number): string | null {
  const last = items.findLast((i) => i.type !== "context" && i.type !== "marker");
  if (last?.type !== "assistant" || last.stopReason !== "cancelled") return null;
  const words = last.parts
    .flatMap((p) => (p.type === "text" ? [p.text] : []))
    .join("\n")
    .trim();
  const cut = last.parts.flatMap((p) => (p.type === "notice" ? [p.text] : []));
  // (a cut through an emoji would leave its second half in front)
  const quote =
    words.length > QUOTE_LIMIT ? `…${words.slice(-QUOTE_LIMIT).replace(/^[\uDC00-\uDFFF]/, "")}` : words;
  return [
    "The GM stopped your last reply before it was finished, then sent their newest message.",
    ...(words === "" ? [] : ["What you had written of it, which the GM saw:", `"""\n${quote}\n"""`]),
    ...cut,
    head > 0 ? `The plan is at v${String(head)}.` : "There is no plan.",
    "Go by the newest message: it may add to, change, replace or carry on what you were doing. If it leaves that open, do only what it asks and say in a line what is not done yet.",
  ].join("\n");
}
