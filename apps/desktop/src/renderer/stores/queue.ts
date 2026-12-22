/**
 * The message queue, pure: what the GM lined up while Claude was working, and what the end of a turn means for it.
 * The chat store holds the list and does the sending; nothing here touches IPC or the saved project.
 *
 * The rule: a queued message is sent only when the reply before it finished cleanly. Any other end (stopped, failed,
 * the changes-per-message limit, a question card, a reply cut short or declined) pauses the queue, and it stays
 * paused until the GM resumes it or empties it. "Send now" is the exception: that one message goes past the others and
 * past a pause, and changes neither.
 */
import type { ChatEvent } from "../../shared/ipc";

export interface ComposerRef {
  type: "room" | "feature" | "opening" | "link" | "level";
  id: string;
  levelId: string;
  label: string;
  key?: string;
}

/** One message waiting its turn: the text and the references the GM attached to it. */
export interface QueuedMessage {
  id: string;
  text: string;
  refs: ComposerRef[];
}

/** A message about to be sent, and the project it was written in. */
export interface OutgoingMessage extends QueuedMessage {
  projectId: string | null;
}

/** The id an outgoing message has when it is the composer's own, not a queued one. */
export const DRAFT = "draft";

/** The most messages that can wait at once (a typing accident should not line up an afternoon of paid turns). */
export const QUEUE_LIMIT = 10;

/** How a turn ended, as far as the queue cares. */
export type TurnEnd = "clean" | "stopped" | "failed" | "limit" | "question" | "cut_short" | "declined";

/** Why the queue is not moving: the turn before it did not end cleanly, or the next message could not be sent. */
export type QueueWait = Exclude<TurnEnd, "clean"> | "send_failed";

type TurnEndEvent = Extract<ChatEvent, { type: "turn_finished" | "turn_failed" }>;

/**
 * Reads a turn's last event. `openQuestion`: the transcript ends with a question card the GM has not answered (a
 * queued message must not answer it by accident, whatever stop reason the turn carried).
 */
export function turnEnd(e: TurnEndEvent, openQuestion: boolean): TurnEnd {
  if (e.type === "turn_failed") return "failed";
  switch (e.stopReason) {
    case "cancelled":
      return "stopped";
    case "revision_limit":
    case "assembly_limit":
      return "limit";
    case "refusal":
      return "declined";
    case "max_tokens":
    case "pause":
      return "cut_short";
    case "tool_use":
      return "question";
    default:
      return openQuestion ? "question" : e.canContinue ? "cut_short" : "clean";
  }
}

let counter = 0;

/** The queue with one more message at the end, or null when there is nothing to add or no room left. */
export function enqueue(
  queue: readonly QueuedMessage[],
  text: string,
  refs: readonly ComposerRef[],
): QueuedMessage[] | null {
  const clean = text.trim();
  if (clean === "" || queue.length >= QUEUE_LIMIT) return null;
  counter += 1;
  return [...queue, { id: `q${String(counter)}`, text: clean, refs: [...refs] }];
}

/**
 * A new text for one message, and its references when the edit changed them (left out: they stay as they were).
 * Saving an empty text removes the message (there would be nothing to send).
 */
export function editQueued(
  queue: readonly QueuedMessage[],
  id: string,
  text: string,
  refs?: readonly ComposerRef[],
): QueuedMessage[] {
  const clean = text.trim();
  if (clean === "") return removeQueued(queue, id);
  return queue.map((m) => (m.id === id ? { ...m, text: clean, refs: refs ? [...refs] : m.refs } : m));
}

export function removeQueued(queue: readonly QueuedMessage[], id: string): QueuedMessage[] {
  return queue.filter((m) => m.id !== id);
}

/** Moves one message earlier (delta -1) or later (+1). The ends stay where they are. */
export function moveQueued(queue: readonly QueuedMessage[], id: string, delta: -1 | 1): QueuedMessage[] {
  const from = queue.findIndex((m) => m.id === id);
  const to = from + delta;
  const next = [...queue];
  const moved = next[from];
  const other = next[to];
  if (moved === undefined || other === undefined) return next;
  next[to] = moved;
  next[from] = other;
  return next;
}

/** The longest text project:setUiState takes for ui.composerDraft.text (shared/schemas/ipc.ts). */
export const SAVED_DRAFT_LIMIT = 100_000;

/**
 * Everything the GM wrote and has not sent, as one text: the queued messages in order, then the composer draft. This
 * is what is saved as the project's unsent draft, so closing the project or the app loses no words and sends none.
 */
export function unsentText(queue: readonly QueuedMessage[], draft: string): string {
  // nothing queued: the draft exactly as typed, as it has always been saved
  if (queue.length === 0) return draft;
  // main refuses a saved draft longer than this (the limit of the existing field): a cut text is kept, a refused one is not
  return [...queue.map((m) => m.text), draft.trim()]
    .filter((t) => t !== "")
    .join("\n\n")
    .slice(0, SAVED_DRAFT_LIMIT);
}
