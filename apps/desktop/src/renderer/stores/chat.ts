/** chatStore (architecture §6.3): transcript + live stream (chatReducer), composer, question answers, estimate. */
import { create } from "zustand";
import type { MapSelection } from "@slabyrinth/core";
import type { ChatEvent } from "../../shared/ipc";
import type { ChatMessageMeta } from "../../shared/project";
import type { ChatItem, Cost, EffortLevel, ModelSelection } from "../../main/agent/provider/types";
import { BridgeError, call, errorMessage, tryCall } from "../bridge/client";
import { addCosts, chatReducer, emptyChat, pendingQuestions, type ChatState } from "./chatReducer";
import { onProjectSwitch } from "./project";
import {
  editQueued,
  enqueue,
  moveQueued,
  removeQueued,
  turnEnd,
  type ComposerRef,
  type QueueWait,
  type QueuedMessage,
} from "./queue";

export type { ComposerRef } from "./queue";

interface ChatStore extends ChatState {
  meta: Record<string, ChatMessageMeta>;
  selection: ModelSelection | null;
  draft: string;
  refs: ComposerRef[];
  /** Chips picked on the open Question card: question id → answer (null = "You decide"). */
  answers: Record<string, string | null>;
  estimate: { costUsd: number | null; seconds: number | null } | null;
  focusTick: number;
  /**
   * A chat:send / retry / continue is on its way and no turn_started has arrived yet. Guards against double
   * clicks and Enter key-repeat starting two turns (the live turn only exists once turn_started lands).
   */
  inFlight: boolean;
  /** User-facing reason a Retry was refused (e.g. the map changed after that reply). */
  retryError: string | null;
  /**
   * After "Keep going" at the revision limit: the changes made and the money spent by the earlier turns of the same
   * GM message, so the next limit card counts from that message. Cleared when the GM sends a new message.
   */
  carried: { changes: number; cost: Cost | null } | null;
  /**
   * Messages the GM sent while a turn was running, in the order they will go (stores/queue.ts). In memory only: a
   * project that closes takes none of them with it, and none is sent after it closed.
   */
  queue: QueuedMessage[];
  /**
   * Why the queue is paused (null: it is not). Set when a turn ends any way but cleanly with messages waiting, or when
   * one could not be sent; it stays through later turns until the GM resumes the queue or empties it.
   */
  queueWait: QueueWait | null;
  /** The error behind queueWait "send_failed", in the GM's words. */
  queueWaitDetail: string | null;
  /** The queued message open for editing: it is not sent until the edit is saved or cancelled. */
  queueEditing: string | null;
  hydrate: (
    items: ChatItem[],
    meta: Record<string, ChatMessageMeta>,
    selection: ModelSelection,
    busyTurn: string | null,
  ) => void;
  setMeta: (meta: Record<string, ChatMessageMeta>, items: ChatItem[]) => void;
  dispatch: (e: ChatEvent) => void;
  setDraft: (t: string) => void;
  addRef: (r: ComposerRef) => void;
  removeRef: (id: string) => void;
  clearRefs: () => void;
  pickAnswer: (qid: string, answer: string | null) => void;
  focusComposer: () => void;
  setSelectionLocal: (s: ModelSelection) => void;
  setEstimate: (e: ChatStore["estimate"]) => void;
  /**
   * Sends the composer (and any picked answers), or a prepared `text` with its own `refs`. Returns false when
   * nothing was sent.
   */
  send: (opts?: {
    text?: string;
    refs?: readonly ComposerRef[];
    intent?: "chat" | "plan" | "auto";
  }) => Promise<boolean>;
  /** Moves the composer's text and references to the end of the queue. False when there was nothing or no room. */
  enqueueDraft: () => boolean;
  /** A new text for a queued message, and its references when the edit changed them (an empty text removes it). */
  editQueued: (id: string, text: string, refs?: readonly ComposerRef[]) => void;
  removeQueued: (id: string) => void;
  moveQueued: (id: string, delta: -1 | 1) => void;
  clearQueue: () => void;
  /** Opens a queued message for editing (null: the edit ended). An edit that ends lets a waiting queue move on. */
  setQueueEditing: (id: string | null) => void;
  /**
   * The GM's "Resume queue": the only way a paused queue moves again. With nothing running the first message goes now;
   * during a reply it goes when that reply finishes cleanly.
   */
  resumeQueue: () => Promise<void>;
  stop: () => Promise<void>;
  retry: (selection?: ModelSelection) => Promise<void>;
  /** Continue; allowance = the new turn's revision limit ("Keep going" on the limit card). */
  continueTurn: (allowance?: number) => Promise<void>;
  changeSelection: (s: ModelSelection) => Promise<void>;
  changeEffort: (effort: EffortLevel | null) => Promise<void>;
}

export function refsToSelection(refs: readonly ComposerRef[]): MapSelection | undefined {
  if (refs.length === 0) return undefined;
  const sel: MapSelection = {
    levelId: refs[0]?.levelId ?? "",
    areaIds: [],
    featureIds: [],
    openingIds: [],
    linkIds: [],
  };
  for (const r of refs) {
    if (r.type === "room") sel.areaIds.push(r.id);
    else if (r.type === "feature") sel.featureIds.push(r.id);
    else if (r.type === "opening") sel.openingIds.push(r.id);
    else if (r.type === "link") sel.linkIds.push(r.id);
  }
  return sel;
}

/** The queue's side state when nothing is left in it. */
const EMPTY_QUEUE = { queueWait: null, queueWaitDetail: null, queueEditing: null } as const;

const LOST_START = "The message before these didn't start.";
const STILL_BUSY = "Slabyrinth is still finishing the last reply.";
/** How often, and how far apart, a queued send that main answered "busy" is tried again before the queue waits. */
const BUSY_RETRIES = 5;
const BUSY_RETRY_MS = 300;

function holdQueue(
  wait: QueueWait,
  detail: string | null = null,
): Pick<ChatStore, "queueWait" | "queueWaitDetail"> {
  return { queueWait: wait, queueWaitDetail: detail };
}

let inFlightTimer: ReturnType<typeof setTimeout> | null = null;
/** If turn_started never arrives (lost event), release the guard so the user is not stuck. */
function armInFlightTimeout(): void {
  if (inFlightTimer !== null) clearTimeout(inFlightTimer);
  inFlightTimer = setTimeout(() => {
    const st = useChat.getState();
    if (!st.inFlight || st.live !== null) return;
    useChat.setState({
      inFlight: false,
      ...(st.queue.length > 0 ? holdQueue("send_failed", LOST_START) : {}),
    });
  }, 15_000);
}

/** hydrate() count: a queued send that comes back after another project opened changes nothing. */
let generation = 0;
/** Project switches in flight: the queue sends nothing by itself while the open project is changing. */
let switching = 0;
onProjectSwitch((phase) => {
  switching += phase === "begin" ? 1 : -1;
  // a reply that ended cleanly during a switch that came to nothing (a cancelled Open dialog): the queue moves on now
  if (switching === 0) void sendQueued();
});
let busyTimer: ReturnType<typeof setTimeout> | null = null;
let busyTries = 0;

function clearBusyRetry(): void {
  if (busyTimer !== null) clearTimeout(busyTimer);
  busyTimer = null;
  busyTries = 0;
}

/**
 * Sends the first queued message, when it may go: nothing is running, the queue is not paused, the message is not
 * open for editing and the open project is not changing. Called after a clean reply, when an edit ends and on Resume.
 */
async function sendQueued(): Promise<void> {
  const st = useChat.getState();
  const head = st.queue[0];
  if (head === undefined || st.live !== null || st.inFlight) return;
  if (head.id === st.queueEditing || st.queueWait !== null || switching > 0) return;
  const gen = generation;
  let sent: boolean;
  try {
    sent = await st.send({ text: head.text, refs: head.refs });
  } catch (e) {
    if (gen === generation) useChat.setState(holdQueue("send_failed", errorMessage(e)));
    return;
  }
  if (gen !== generation) return;
  if (sent) {
    busyTries = 0;
    useChat.setState({ queue: removeQueued(useChat.getState().queue, head.id) });
    return;
  }
  // "busy": main has not let go of the turn that just ended. Try again shortly, then give the GM the control.
  if (busyTries >= BUSY_RETRIES) {
    busyTries = 0;
    useChat.setState(holdQueue("send_failed", STILL_BUSY));
    return;
  }
  busyTries += 1;
  if (busyTimer !== null) clearTimeout(busyTimer);
  busyTimer = setTimeout(() => {
    busyTimer = null;
    if (gen === generation) void sendQueued();
  }, BUSY_RETRY_MS);
}

export const useChat = create<ChatStore>((set, get) => ({
  ...emptyChat(),
  meta: {},
  selection: null,
  draft: "",
  refs: [],
  answers: {},
  estimate: null,
  focusTick: 0,
  inFlight: false,
  retryError: null,
  carried: null,
  queue: [],
  ...EMPTY_QUEUE,
  hydrate: (items, meta, selection, busyTurn) => {
    const base = emptyChat(items);
    generation += 1;
    clearBusyRetry();
    // Nothing from the previous project carries over (chips would go out as that project's <selection>).
    set({
      ...base,
      meta,
      selection,
      answers: {},
      refs: [],
      draft: "",
      estimate: null,
      inFlight: false,
      retryError: null,
      carried: null,
      queue: [],
      ...EMPTY_QUEUE,
    });
    if (busyTurn !== null) {
      set({ live: chatReducer(base, { type: "turn_started", turnId: busyTurn, selection }).live });
    }
  },
  setMeta: (meta, items) => {
    // keep live-only items that the snapshot may not have yet
    const ids = new Set(items.map((i) => i.id));
    const extra = get().items.filter((i) => !ids.has(i.id));
    set({ meta, items: [...items, ...extra] });
  },
  dispatch: (e) => {
    const before = get();
    const next = chatReducer(before, e);
    if (next !== before) set({ items: next.items, live: next.live, last: next.last });
    // a paused queue stays paused through new turns: only Resume (or emptying it) lifts the pause
    if (e.type === "turn_started") set({ selection: e.selection, inFlight: false, retryError: null });
    // The running turn just ended: a clean end sends the next queued message (unless the queue is paused), any other
    // end pauses the queue with its reason.
    if (
      (e.type === "turn_finished" || e.type === "turn_failed") &&
      before.live !== null &&
      next.live === null &&
      get().queue.length > 0
    ) {
      const end = turnEnd(e, pendingQuestions(next.items) !== null);
      if (end === "clean") void sendQueued();
      else set(holdQueue(end));
    }
  },
  setDraft: (draft) => {
    set({ draft });
  },
  addRef: (r) => {
    const refs = get().refs;
    if (refs.some((x) => x.id === r.id) || refs.length >= 8) return;
    set({ refs: [...refs, r] });
  },
  removeRef: (id) => {
    set({ refs: get().refs.filter((r) => r.id !== id) });
  },
  clearRefs: () => {
    set({ refs: [] });
  },
  pickAnswer: (qid, answer) => {
    const cur = get().answers;
    const same = qid in cur && cur[qid] === answer;
    set({
      answers: same
        ? Object.fromEntries(Object.entries(cur).filter(([k]) => k !== qid))
        : { ...cur, [qid]: answer },
    });
  },
  focusComposer: () => {
    set({ focusTick: get().focusTick + 1 });
  },
  setSelectionLocal: (selection) => {
    set({ selection });
  },
  setEstimate: (estimate) => {
    set({ estimate });
  },
  send: async (opts = {}) => {
    const st = get();
    if (st.live || st.inFlight) return false;
    const text = (opts.text ?? st.draft).trim();
    const pq = pendingQuestions(st.items);
    const picked = Object.keys(st.answers).length > 0;
    if (text === "" && !(pq && (picked || opts.text !== undefined))) return false;
    const req: Parameters<typeof call<"chat:send">>[1] = { text };
    const selection = refsToSelection(opts.refs ?? st.refs);
    if (selection) req.selection = selection;
    if (opts.intent) req.intent = opts.intent;
    if (pq)
      req.answers = {
        callId: pq.callId,
        answers: pq.questions.map((q) => ({
          id: q.id,
          answer: q.id in st.answers ? (st.answers[q.id] ?? null) : null,
        })),
      };
    set({ inFlight: true });
    const r = await tryCall("chat:send", req);
    if (!r.ok) {
      set({ inFlight: false });
      if (r.error.code === "busy") return false; // a turn is already running: quiet, the draft stays
      // messages queued behind this one while it was on its way have no turn to follow: they wait for the GM
      if (opts.refs === undefined && get().queue.length > 0) set(holdQueue("send_failed", LOST_START));
      throw new BridgeError(r.error);
    }
    armInFlightTimeout();
    set({
      draft: opts.text === undefined ? "" : st.draft,
      refs: opts.text === undefined ? [] : st.refs,
      answers: {},
      carried: null,
    });
    return true;
  },
  enqueueDraft: () => {
    const st = get();
    const queue = enqueue(st.queue, st.draft, st.refs);
    if (queue === null) return false;
    set({ queue, draft: "", refs: [] });
    return true;
  },
  editQueued: (id, text, refs) => {
    const queue = editQueued(get().queue, id, text, refs);
    set(queue.length === 0 ? { queue, ...EMPTY_QUEUE } : { queue });
  },
  removeQueued: (id) => {
    const queue = removeQueued(get().queue, id);
    set(queue.length === 0 ? { queue, ...EMPTY_QUEUE } : { queue });
  },
  moveQueued: (id, delta) => {
    set({ queue: moveQueued(get().queue, id, delta) });
  },
  clearQueue: () => {
    clearBusyRetry();
    set({ queue: [], ...EMPTY_QUEUE });
  },
  setQueueEditing: (id) => {
    set({ queueEditing: id });
    // a clean reply may have ended while the first message was open: it goes now
    if (id === null) void sendQueued();
  },
  resumeQueue: () => {
    clearBusyRetry();
    set({ queueWait: null, queueWaitDetail: null });
    return sendQueued();
  },
  stop: async () => {
    const live = get().live;
    if (live) await call("chat:cancel", { turnId: live.turnId });
  },
  retry: async (selection) => {
    if (get().live || get().inFlight) return;
    set({ inFlight: true, retryError: null });
    const r = await tryCall("chat:retry", selection ? { selection } : {});
    if (r.ok) {
      armInFlightTimeout();
      // Main has cut the retried turn's replies from the conversation: drop them here too, keeping anything
      // the new turn has already appended (setMeta at turn end would otherwise keep them as "live-only").
      const fresh = await tryCall("project:snapshot", undefined);
      if (fresh.ok) {
        const kept = new Set(fresh.value.conversation.items.map((i) => i.id));
        set({
          items: get().items.filter((i) => kept.has(i.id) || ("turnId" in i && i.turnId === r.value.turnId)),
        });
      }
      return;
    }
    set({ inFlight: false });
    if (r.error.code === "busy") return;
    // e.g. "You changed the map after this reply" — shown inline under the reply
    set({ retryError: r.error.message });
  },
  continueTurn: async (allowance) => {
    const st = get();
    if (st.live || st.inFlight) return;
    const last = st.last;
    const carried =
      last?.stopReason === "revision_limit"
        ? {
            changes: (st.carried?.changes ?? 0) + last.newVersions.length,
            cost: addCosts(st.carried?.cost, last.turnCost),
          }
        : null;
    set({ inFlight: true });
    const r = await tryCall("chat:continue", allowance === undefined ? undefined : { allowance });
    if (r.ok) {
      armInFlightTimeout();
      set({ carried });
    } else set({ inFlight: false });
  },
  changeSelection: async (s) => {
    const r = await call("chat:setSelection", { selection: s });
    set({ selection: r.selection });
  },
  changeEffort: async (effort) => {
    const r = await call("chat:setEffort", { effort });
    set({ selection: r.selection });
  },
}));
