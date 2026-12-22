/** chatStore (architecture §6.3): transcript + live stream (chatReducer), composer, question answers. */
import { create } from "zustand";
import type { MapSelection } from "@slabyrinth/core";
import type { ChatEvent } from "../../shared/ipc";
import type { ChatMessageMeta } from "../../shared/project";
import type { ChatItem, Cost, EffortLevel, ModelSelection } from "../../main/agent/provider/types";
import { BridgeError, call, errorMessage, tryCall } from "../bridge/client";
import { changeCounts } from "./changeCounts";
import { addCosts, chatReducer, emptyChat, pendingQuestions, type ChatState } from "./chatReducer";
import { useApp } from "./app";
import { onProjectSwitch, useProject } from "./project";
import { useSettings } from "./settings";
import { money } from "../lib/format";
import {
  DRAFT,
  editQueued,
  enqueue,
  moveQueued,
  removeQueued,
  turnEnd,
  type ComposerRef,
  type OutgoingMessage,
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
  focusTick: number;
  /**
   * A chat:send / retry / continue is on its way and no turn_started has arrived yet. Guards against double
   * clicks and Enter key-repeat starting two turns (the live turn only exists once turn_started lands).
   */
  inFlight: boolean;
  /** The GM pressed Stop and the turn has not ended yet (pressed before turn_started, it is passed on then). */
  stopping: boolean;
  /** User-facing reason a Retry was refused (e.g. the map changed after that reply). */
  retryError: string | null;
  /**
   * After "Keep going" at a limit: the map changes, the changes to built pieces and the money spent by the earlier
   * turns of the same GM message, so the next limit card counts from that message. Cleared when the GM sends a new
   * message.
   */
  carried: { changes: number; assemblyChanges: number; cost: Cost | null } | null;
  /**
   * The current request has passed the per-request warning (AppSettings.spending.perActionWarnUsd): that amount, and
   * what the request has cost by now. A request is one message of the GM with its "Keep going"s; it warns once and is
   * never stopped. Cleared when the next request is sent.
   */
  spendWarning: { limit: number; cost: number } | null;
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
  /**
   * The project the queue was made in (set with its first message). A queued message is sent only while main's open
   * project is this one: the queue belongs to its map, whatever the renderer believes is open at that moment.
   */
  queueProjectId: string | null;
  /**
   * The queued message open for editing, with the text and references as edited so far. It is not sent while open.
   * One at a time: opening another saves this one first, and so does collapsing the chat (the edit box goes away).
   */
  queueEdit: { id: string; text: string; refs: ComposerRef[] } | null;
  /**
   * The message of "Send now" (id DRAFT: the composer's), from the press until main has taken it: it goes as soon as
   * nothing runs. Until then it also stays where it was, in the box or in its place in the queue, so a stop or a send
   * that fails loses nothing.
   */
  urgent: OutgoingMessage | null;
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
  /**
   * Opens a queued message for editing. An edit already open on another message is saved first. Whenever the edited
   * message changes the queue looks again at what may be sent.
   */
  openQueueEdit: (id: string) => void;
  /** The open edit's text or references as the GM changes them. */
  changeQueueEdit: (patch: { text?: string; refs?: ComposerRef[] }) => void;
  /** Ends the open edit: saved (an empty text removes the message) or dropped. Then the queue may move on. */
  closeQueueEdit: (save: boolean) => void;
  /**
   * The GM's "Resume queue": the only way a paused queue moves again. With nothing running the first message goes now;
   * during a reply it goes when that reply finishes cleanly.
   */
  resumeQueue: () => Promise<void>;
  /**
   * Stops the running reply and sends this queued message, or without an id the composer's, as soon as the stop is
   * through. The other queued messages keep their order and their pause. One at a time: until it is sent, nothing else.
   */
  sendNow: (id?: string) => Promise<void>;
  stop: () => Promise<void>;
  retry: (selection?: ModelSelection) => Promise<void>;
  /** Continue; allowance = the new turn's limit of `budget` ("Keep going" on a limit card). */
  continueTurn: (allowance?: number, budget?: "map" | "assembly") => Promise<void>;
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

/** A turn runs, or the message that starts one is on its way. */
const running = (s: Pick<ChatStore, "live" | "inFlight">): boolean => s.live !== null || s.inFlight;

/** The same for the GM: between the reply "Send now" stopped and the one it starts, the work goes on. */
export const isBusy = (s: Pick<ChatStore, "live" | "inFlight" | "urgent">): boolean =>
  running(s) || s.urgent !== null;

/** The queue's side state when nothing is left in it. */
const EMPTY_QUEUE = {
  queueWait: null,
  queueWaitDetail: null,
  queueEdit: null,
  queueProjectId: null,
} as const;

const LOST_START = "The message before these didn't start.";
const STILL_BUSY = "Slabyrinth is still finishing the last reply.";
const OTHER_MAP = "These messages were written in a map that is not the open one.";
/** How often, and how far apart, a queued send that main answered "busy" is tried again before the queue waits. */
const BUSY_RETRIES = 5;
const BUSY_RETRY_MS = 300;

function holdQueue(
  wait: QueueWait,
  detail: string | null = null,
): Pick<ChatStore, "queueWait" | "queueWaitDetail"> {
  return { queueWait: wait, queueWaitDetail: detail };
}

const planHead = (): number => useProject.getState().snap?.head ?? 0;

/** A message is on its way to main from now on; the clock the GM sees starts here. */
const sending = (): Pick<ChatStore, "inFlight" | "sentAt"> => ({ inFlight: true, sentAt: Date.now() });
/** It started no turn. */
const NOT_SENT = { inFlight: false, sentAt: null, stopping: false } as const;

let inFlightTimer: ReturnType<typeof setTimeout> | null = null;
/** If turn_started never arrives (lost event), release the guard so the user is not stuck. */
function armInFlightTimeout(): void {
  if (inFlightTimer !== null) clearTimeout(inFlightTimer);
  inFlightTimer = setTimeout(() => {
    const st = useChat.getState();
    if (!st.inFlight || st.live !== null) return;
    useChat.setState({
      ...NOT_SENT,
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

/** The request's warning now that it has cost `cost`: says so in a toast the first time it passes the amount. */
function warnOfSpend(warned: ChatStore["spendWarning"], cost: number): ChatStore["spendWarning"] {
  if (warned !== null) return { limit: warned.limit, cost };
  const limit = useSettings.getState().settings?.spending.perActionWarnUsd ?? null;
  if (limit === null || cost <= limit) return null;
  useApp.getState().toast({
    lead: `This request has passed your ${money(limit)} warning.`,
    body: `${money(cost)} so far.`,
    tone: "warn",
    ms: 8000,
  });
  return { limit, cost };
}

/** Says why a "Send now" didn't go, and where its message is. */
function toastNotSent(m: OutgoingMessage, reason: string): void {
  const where = m.id === DRAFT ? "box" : "queue";
  useApp.getState().toast({
    lead: "Couldn't send it now.",
    body: `${reason} Your message is still in the ${where}.`,
    tone: "error",
    ms: 6000,
  });
}

/** Says that the reply ended because its map was left (Home, another map, a map file opened from outside). */
function toastStoppedByLeaving(versions: number): void {
  const { snap, saveState } = useProject.getState();
  useApp.getState().toast({
    lead: `Claude's reply on "${snap?.name ?? "the last map"}" was stopped, because you left that map.`,
    body:
      versions > 0
        ? saveState === "failed"
          ? "Its last changes may not be saved."
          : "The versions it had saved are kept."
        : "It hadn't changed the map yet. Go back and send your message again.",
    tone: "warn",
    ms: 8000,
  });
}

/** Asks main to stop the turn. "Stopping…" stays on screen until the turn's own end event. */
async function cancelTurn(turnId: string): Promise<void> {
  const r = await tryCall("chat:cancel", { turnId });
  if (r.ok) return;
  const { urgent } = useChat.getState();
  useChat.setState({ stopping: false, urgent: null });
  if (urgent) toastNotSent(urgent, r.error.message);
  else useApp.getState().toast({ lead: "Couldn't stop.", body: r.error.message, tone: "error" });
}

function clearBusyRetry(): void {
  if (busyTimer !== null) clearTimeout(busyTimer);
  busyTimer = null;
  busyTries = 0;
}

/** The message that may go now, as far as this window knows: that of "Send now", else the first queued one. */
function readyToSend(): OutgoingMessage | null {
  const st = useChat.getState();
  if (running(st) || switching > 0) return null;
  if (st.urgent !== null) return st.urgent;
  const head = st.queue[0];
  if (head === undefined || head.id === st.queueEdit?.id || st.queueWait !== null) return null;
  return { ...head, projectId: st.queueProjectId };
}

/** `m` could not go: it is where it was, the queue waits for the GM, and the GM is told why. */
function notSent(m: OutgoingMessage, reason: string): void {
  const { queue, urgent } = useChat.getState();
  useChat.setState({
    ...(urgent?.id === m.id ? { urgent: null } : {}),
    ...(queue.length > 0 ? holdQueue("send_failed", m.id === DRAFT ? LOST_START : reason) : {}),
  });
  // (the paused queue says it for a queued message)
  if (m.id === DRAFT) toastNotSent(m, reason);
}

/** The box once main has the words that were in it: something else the GM put into it meanwhile stays. */
function boxWithout(m: Pick<QueuedMessage, "text" | "refs">): Partial<ChatStore> {
  const { draft, refs } = useChat.getState();
  return draft.trim() === m.text ? { draft: "", refs: refs.filter((r) => !m.refs.includes(r)) } : {};
}

/**
 * Main has `m`: it leaves the place it was in. (Asked when its turn starts and when main's answer comes, whichever is
 * first; the second time nothing is left to do.)
 */
function taken(m: OutgoingMessage): Partial<ChatStore> {
  const st = useChat.getState();
  const queue = removeQueued(st.queue, m.id);
  return {
    queue,
    ...(queue.length === 0 ? EMPTY_QUEUE : {}),
    ...(st.urgent?.id === m.id ? { urgent: null } : {}),
    ...(m.id === DRAFT ? boxWithout(m) : {}),
  };
}

/** A queued send is asking main which project is open (one at a time). */
let confirming = false;
/** The message `sendQueued` is handing to main. */
let handing: OutgoingMessage | null = null;
/** The box's own words while `send` hands them to main (which can take seconds): they stay in the box until then. */
let fromBox: string | null = null;

/**
 * Sends the next message, when it may go: nothing is running, the open project is not changing, and the project main
 * holds is the one the message was written in; and for a queued one that is not "Send now", the queue is not paused and
 * the message not open for editing. Every send but the composer's own goes through here (after a clean reply, when an
 * edit ends or changes, on Resume, after a switch that came to nothing, "Send now"), so the check of the project covers
 * them all: a switch of project that this window has not caught up with yet (the Open dialog closed on another map a
 * moment ago) can never get this map's messages.
 */
async function sendQueued(): Promise<void> {
  if (confirming || readyToSend() === null) return;
  const gen = generation;
  confirming = true;
  let open: string | null;
  try {
    const snap = await tryCall("project:snapshot", undefined);
    open = snap.ok ? snap.value.projectId : null;
  } finally {
    confirming = false;
  }
  // another project was hydrated meanwhile: its state is not this queue's to touch
  if (gen !== generation) return;
  // the wait was a round trip: look again at what may go (the GM may have paused, edited, reordered or sent meanwhile)
  const head = readyToSend();
  if (head === null) return;
  if (head.projectId === null || open !== head.projectId) {
    notSent(head, OTHER_MAP);
    return;
  }
  let sent: boolean;
  handing = head;
  try {
    sent = await useChat.getState().send({ text: head.text, refs: head.refs });
  } catch (e) {
    if (gen === generation) notSent(head, errorMessage(e));
    return;
  } finally {
    // (a turn that was over before main's answer came may have sent the next one off already)
    if (handing === head) handing = null;
  }
  if (gen !== generation) return;
  if (sent) {
    busyTries = 0;
    useChat.setState(taken(head));
    return;
  }
  // "busy": main has not let go of the turn that just ended. Try again shortly, then give the GM the control.
  if (busyTries >= BUSY_RETRIES) {
    busyTries = 0;
    notSent(head, STILL_BUSY);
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
  focusTick: 0,
  inFlight: false,
  stopping: false,
  retryError: null,
  carried: null,
  spendWarning: null,
  queue: [],
  ...EMPTY_QUEUE,
  urgent: null,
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
      inFlight: false,
      stopping: false,
      retryError: null,
      carried: null,
      spendWarning: null,
      queue: [],
      ...EMPTY_QUEUE,
      urgent: null,
    });
    if (busyTurn !== null) {
      const { live, heardAt } = chatReducer(
        base,
        { type: "turn_started", turnId: busyTurn, selection },
        Date.now(),
        planHead(),
      );
      set({ live, heardAt });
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
    const next = chatReducer(before, e, Date.now(), planHead());
    if (next !== before) {
      const { items, live, last, sentAt, heardAt } = next;
      set({ items, live, last, sentAt, heardAt });
    }
    // Stop was pressed while the message was still on its way: the turn it became is stopped now
    if (e.type === "turn_started" && before.stopping) void cancelTurn(e.turnId);
    if (before.live !== null && next.live === null) {
      // stopped, and not by the GM: main stops the reply of a map it closes
      if (e.type === "turn_finished" && e.stopReason === "cancelled" && !before.stopping)
        toastStoppedByLeaving(before.live.newVersions.length);
      set({ stopping: false });
    }
    // main reports what each step cost as it ends: the warning comes while the request runs
    if (e.type === "usage" && next !== before && next.live !== null) {
      const cost = addCosts(before.carried?.cost, next.live.turnCost);
      if (cost !== null) set({ spendWarning: warnOfSpend(before.spendWarning, cost.amount) });
    }
    // a paused queue stays paused through new turns: only Resume (or emptying it) lifts the pause
    if (e.type === "turn_started")
      set({
        selection: e.selection,
        inFlight: false,
        retryError: null,
        ...(handing ? taken(handing) : {}),
      });
    // The running turn just ended: a clean end sends the next queued message (unless the queue is paused), any other
    // end pauses the queue with its reason. With "Send now" on its way the end means nothing to the queue: that
    // message goes, and the queue follows its reply.
    if (
      (e.type === "turn_finished" || e.type === "turn_failed") &&
      before.live !== null &&
      next.live === null &&
      get().queue.length > 0 &&
      get().urgent === null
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
    set({ ...sending(), spendWarning: null });
    // a prepared text leaves the box alone
    const own = opts.text === undefined ? { text, refs: st.refs } : null;
    const gen = generation;
    if (own) fromBox = text;
    const r = await tryCall("chat:send", req);
    if (own) fromBox = null;
    if (!r.ok) {
      // the words are in the box still, or again if the GM has emptied it meanwhile
      const back = own !== null && gen === generation && get().draft.trim() === "";
      set({ ...NOT_SENT, ...(back ? { draft: own.text, refs: own.refs } : {}) });
      if (r.error.code === "busy") return false; // a turn is already running: quiet
      // messages queued behind this one while it was on its way have no turn to follow: they wait for the GM
      if (opts.refs === undefined && get().queue.length > 0) set(holdQueue("send_failed", LOST_START));
      throw new BridgeError(r.error);
    }
    armInFlightTimeout();
    set({ ...(own ? boxWithout(own) : {}), answers: {}, carried: null });
    return true;
  },
  enqueueDraft: () => {
    const st = get();
    if (st.urgent?.id === DRAFT || st.draft.trim() === fromBox) return false; // it is going already
    const queue = enqueue(st.queue, st.draft, st.refs);
    if (queue === null) return false;
    // the queue is this project's from its first message on
    const queueProjectId =
      st.queue.length === 0 ? (useProject.getState().snap?.projectId ?? null) : st.queueProjectId;
    set({ queue, queueProjectId, draft: "", refs: [] });
    return true;
  },
  editQueued: (id, text, refs) => {
    const queue = editQueued(get().queue, id, text, refs);
    set(queue.length === 0 ? { queue, ...EMPTY_QUEUE } : { queue });
  },
  removeQueued: (id) => {
    const queue = removeQueued(get().queue, id);
    if (queue.length === 0) set({ queue, ...EMPTY_QUEUE });
    else if (get().queueEdit?.id === id) {
      // its edit goes with it, and the message behind it may be free to go
      set({ queue, queueEdit: null });
      void sendQueued();
    } else set({ queue });
  },
  moveQueued: (id, delta) => {
    set({ queue: moveQueued(get().queue, id, delta) });
    // a new first message may be free to go (the old first one was open for editing)
    void sendQueued();
  },
  clearQueue: () => {
    clearBusyRetry();
    set({ queue: [], ...EMPTY_QUEUE, urgent: null });
  },
  openQueueEdit: (id) => {
    const open = get().queueEdit;
    if (open?.id === id || get().urgent?.id === id) return;
    // one edit at a time: the one already open is saved, not thrown away
    let queue = get().queue;
    if (open) queue = editQueued(queue, open.id, open.text, open.refs);
    const m = queue.find((x) => x.id === id);
    const queueEdit = m ? { id: m.id, text: m.text, refs: [...m.refs] } : null;
    set(queue.length === 0 ? { queue, ...EMPTY_QUEUE } : { queue, queueEdit });
    // the message that was open may be the first one, free to go now
    void sendQueued();
  },
  changeQueueEdit: (patch) => {
    const open = get().queueEdit;
    if (open) set({ queueEdit: { ...open, ...patch } });
  },
  closeQueueEdit: (save) => {
    const open = get().queueEdit;
    if (!open) return;
    const queue = save ? editQueued(get().queue, open.id, open.text, open.refs) : get().queue;
    set(queue.length === 0 ? { queue, ...EMPTY_QUEUE } : { queue, queueEdit: null });
    // a clean reply may have ended while the first message was open: it goes now
    void sendQueued();
  },
  resumeQueue: () => {
    clearBusyRetry();
    set({ queueWait: null, queueWaitDetail: null });
    return sendQueued();
  },
  sendNow: async (id = DRAFT) => {
    const st = get();
    const draft = { id: DRAFT, text: st.draft.trim(), refs: st.refs };
    const m = id === DRAFT ? draft : st.queue.find((x) => x.id === id);
    if (st.urgent !== null || m === undefined || m.text === "") return;
    // it is on its way to main already: stopping now would stop its own reply, or send it twice
    if (id === DRAFT ? m.text === fromBox : handing?.id === id) return;
    const openProject = useProject.getState().snap?.projectId ?? null;
    // the GM had pressed Stop itself already: that pauses the others, as ever
    const stopped = st.stopping && st.queue.length > 0 && st.queueWait === null;
    set({
      urgent: { ...m, projectId: id === DRAFT ? openProject : st.queueProjectId },
      ...(stopped ? holdQueue("stopped") : {}),
    });
    clearBusyRetry();
    await (running(st) ? get().stop() : sendQueued());
  },
  stop: async () => {
    const { live, inFlight, stopping } = get();
    if (stopping || (live === null && !inFlight)) return;
    set({ stopping: true });
    if (live) await cancelTurn(live.turnId);
  },
  retry: async (selection) => {
    if (isBusy(get())) return;
    set({ ...sending(), retryError: null, spendWarning: null });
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
    set(NOT_SENT);
    if (r.error.code === "busy") return;
    // e.g. "You changed the map after this reply" — shown inline under the reply
    set({ retryError: r.error.message });
  },
  continueTurn: async (allowance, budget) => {
    const st = get();
    if (isBusy(st)) return;
    const last = st.last;
    const atLimit = last?.stopReason === "revision_limit" || last?.stopReason === "assembly_limit";
    set(sending());
    const counts = atLimit ? await changeCounts(last.newVersions) : null;
    const carried =
      counts && last
        ? {
            changes: (st.carried?.changes ?? 0) + counts.map,
            assemblyChanges: (st.carried?.assemblyChanges ?? 0) + counts.assembly,
            cost: addCosts(st.carried?.cost, last.turnCost),
          }
        : null;
    const req =
      allowance === undefined && budget === undefined
        ? undefined
        : { ...(allowance !== undefined ? { allowance } : {}), ...(budget !== undefined ? { budget } : {}) };
    const r = await tryCall("chat:continue", req);
    if (r.ok) {
      armInFlightTimeout();
      set({ carried });
    } else set(NOT_SENT);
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

// "Send now" goes the moment nothing runs, however that came about: the reply stopped, ended by itself just then, or
// never began. (Not when its own send ran into a busy main: that is tried again in a moment.)
useChat.subscribe((s, prev) => {
  if (s.urgent !== null && s.urgent !== handing && running(prev) && !running(s)) void sendQueued();
});

// The edit box lives in the chat pane. When the pane collapses to its rail the box is gone, so the open edit is saved:
// the first message must never stay held by an edit nobody can see.
useApp.subscribe((s, prev) => {
  if (s.chatCollapsed && !prev.chatCollapsed) useChat.getState().closeQueueEdit(true);
});
