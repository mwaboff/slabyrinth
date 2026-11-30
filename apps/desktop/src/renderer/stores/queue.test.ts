/** The queue's pure rules: what may be added, how it is edited and reordered, and what each end of a turn means. */
import { describe, expect, it } from "vitest";
import {
  QUEUE_LIMIT,
  editQueued,
  enqueue,
  moveQueued,
  SAVED_DRAFT_LIMIT,
  removeQueued,
  turnEnd,
  unsentText,
  type ComposerRef,
  type QueuedMessage,
} from "./queue";

const hall: ComposerRef = { type: "room", id: "hall", levelId: "l1", label: "Hall", key: "2" };
const altar: ComposerRef = { type: "feature", id: "altar", levelId: "l1", label: "Altar" };

function queueOf(...texts: string[]): QueuedMessage[] {
  let q: QueuedMessage[] = [];
  for (const t of texts) q = enqueue(q, t, []) ?? q;
  return q;
}
const texts = (q: readonly QueuedMessage[]): string[] => q.map((m) => m.text);

const finished = (stopReason: string, canContinue = false) =>
  ({ type: "turn_finished", turnId: "t", stopReason, canContinue, canRetry: true }) as Parameters<
    typeof turnEnd
  >[0];

describe("turnEnd", () => {
  it("only a reply that finished by itself is a clean end", () => {
    expect(turnEnd(finished("end_turn"), false)).toBe("clean");
  });

  it("names every other way a turn can end", () => {
    expect(turnEnd(finished("cancelled"), false)).toBe("stopped");
    expect(turnEnd(finished("revision_limit", true), false)).toBe("limit");
    expect(turnEnd(finished("tool_use"), true)).toBe("question");
    expect(turnEnd(finished("max_tokens", true), false)).toBe("cut_short");
    expect(turnEnd(finished("pause"), false)).toBe("cut_short");
    expect(turnEnd(finished("refusal"), false)).toBe("declined");
    expect(
      turnEnd(
        { type: "turn_failed", turnId: "t", error: { code: "provider", message: "x" }, canRetry: true },
        false,
      ),
    ).toBe("failed");
  });

  it("an unanswered question card is never a clean end, whatever the stop reason", () => {
    expect(turnEnd(finished("end_turn"), true)).toBe("question");
  });

  it("a reply the app offers to continue is not a clean end", () => {
    expect(turnEnd(finished("end_turn", true), false)).toBe("cut_short");
  });
});

describe("queue edits", () => {
  it("adds at the end, trimmed, each message keeping its own references", () => {
    let q = enqueue([], "  Make the hall bigger \n", [hall]);
    q = enqueue(q ?? [], "Add a balcony", [altar]);
    expect(texts(q ?? [])).toEqual(["Make the hall bigger", "Add a balcony"]);
    expect(q?.[0]?.refs).toEqual([hall]);
    expect(q?.[1]?.refs).toEqual([altar]);
    expect(new Set(q?.map((m) => m.id)).size).toBe(2);
  });

  it("refuses an empty message and a full queue", () => {
    expect(enqueue([], "   ", [hall])).toBeNull();
    const full = queueOf(...Array.from({ length: QUEUE_LIMIT }, (_, i) => `m${String(i)}`));
    expect(full).toHaveLength(QUEUE_LIMIT);
    expect(enqueue(full, "one more", [])).toBeNull();
  });

  it("does not share the composer's reference list", () => {
    const refs = [hall];
    const q = enqueue([], "About the hall", refs) ?? [];
    refs.push(altar);
    expect(q[0]?.refs).toEqual([hall]);
  });

  it("edits one message's text and leaves its references and the others alone", () => {
    const q = enqueue(queueOf("first"), "second", [hall]) ?? [];
    const id = q[1]?.id ?? "";
    const next = editQueued(q, id, " second, but damp ");
    expect(texts(next)).toEqual(["first", "second, but damp"]);
    expect(next[1]?.refs).toEqual([hall]);
    expect(next[1]?.id).toBe(id);
  });

  it("saving an empty text removes the message", () => {
    const q = queueOf("first", "second");
    expect(texts(editQueued(q, q[0]?.id ?? "", "  "))).toEqual(["second"]);
  });

  it("removes a message", () => {
    const q = enqueue(queueOf("first"), "second", [hall, altar]) ?? [];
    expect(texts(removeQueued(q, q[0]?.id ?? ""))).toEqual(["second"]);
  });

  it("an edit can change a message's references along with its text", () => {
    const q = enqueue(queueOf("first"), "second", [hall, altar]) ?? [];
    const id = q[1]?.id ?? "";
    const next = editQueued(q, id, "second, without the hall", [altar]);
    expect(next[1]).toMatchObject({ id, text: "second, without the hall", refs: [altar] });
    // the caller's list is not kept
    const mine = [hall];
    const again = editQueued(q, id, "second", mine);
    mine.push(altar);
    expect(again[1]?.refs).toEqual([hall]);
  });

  it("cuts the saved text to what the saved draft can hold", () => {
    const long = "x".repeat(SAVED_DRAFT_LIMIT);
    expect(unsentText(queueOf(long), "and more")).toHaveLength(SAVED_DRAFT_LIMIT);
  });

  it("moves a message earlier or later; the ends stay put", () => {
    const q = queueOf("a", "b", "c");
    const [a, b, c] = q.map((m) => m.id) as [string, string, string];
    expect(texts(moveQueued(q, c, -1))).toEqual(["a", "c", "b"]);
    expect(texts(moveQueued(q, a, 1))).toEqual(["b", "a", "c"]);
    expect(texts(moveQueued(q, a, -1))).toEqual(["a", "b", "c"]);
    expect(texts(moveQueued(q, c, 1))).toEqual(["a", "b", "c"]);
    expect(texts(moveQueued(q, "nope", 1))).toEqual(["a", "b", "c"]);
    expect(texts(moveQueued(q, b, -1))).toEqual(["b", "a", "c"]);
  });
});

describe("unsentText", () => {
  it("is the queued messages in order, then the draft", () => {
    expect(unsentText(queueOf("first", "second"), " and a draft ")).toBe("first\n\nsecond\n\nand a draft");
  });

  it("is the draft exactly as typed when nothing is queued", () => {
    expect(unsentText([], "just this \n")).toBe("just this \n");
    expect(unsentText([], "")).toBe("");
  });

  it("leaves out an empty draft", () => {
    expect(unsentText(queueOf("first"), "  ")).toBe("first");
  });
});
