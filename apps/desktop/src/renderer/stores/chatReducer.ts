/**
 * Pure reducer for "chat:event" streams (architecture §3.9, §6.3). Keeps the committed transcript plus one
 * live turn (stream buffers, tool calls, what it is doing now, questions, notices). Events for other turns are
 * ignored (the renderer must drop stale turns, §6.2).
 */
import type { AppError, ChatEvent, OutstandingIssues } from "../../shared/ipc";
import { readRetryNotice } from "../../shared/retryNotice";
import type { ChatItem, Cost, ModelSelection, Usage } from "../../main/agent/provider/types";

export type Question = Extract<ChatEvent, { type: "questions" }>["questions"][number];
/** How a turn ended: a provider stop reason, or the app's own revision limit. */
export type TurnStopReason = Extract<ChatEvent, { type: "turn_finished" }>["stopReason"];

export interface LiveTool {
  callId: string;
  name: string;
  bytes: number;
  done: boolean;
  ok?: boolean;
  summary?: string;
  newVersion?: number;
}

/**
 * What the run is doing now: always what the newest event says, never a guess from older ones.
 * features/chat/activity.ts puts it in words for every place that shows it.
 */
export type Doing =
  /** A request is with Claude and nothing has come back yet. */
  | { kind: "waiting" }
  /** title: the latest line on what it is working on, once the model gave one for this thought. */
  | { kind: "thinking"; title: string | null }
  /** Claude writes a tool call, or the app carries it out. label: main's own words for the moment, if any. */
  | { kind: "tool"; name: string; by: "claude" | "app"; label: string | null }
  | { kind: "reply" }
  /** The app asks Claude again at `until` (ms). */
  | { kind: "retrying"; why: string; until: number };

export interface TurnState {
  turnId: string;
  selection: ModelSelection | null;
  /** When the GM sent the message (or, for a turn joined late, when it was joined). */
  startedAt: number;
  /** When main began it (or when it was joined): what a version took counts from there, as a saved reply's time does. */
  begunAt: number;
  /** The plan version it started from (0: no plan yet). Nobody else changes the plan while a turn runs. */
  startHead: number;
  step: number;
  servedBy: { providerId: string; modelId: string } | null;
  /** Text of the step being streamed (cleared when the step's assistant item lands). */
  text: string;
  reasoning: string;
  tools: LiveTool[];
  doing: Doing;
  questions: { callId: string; questions: Question[] } | null;
  notices: Array<{ kind: string; text: string }>;
  newVersions: number[];
  status: "running" | "finished" | "stopped" | "failed";
  stopReason?: TurnStopReason;
  error?: AppError;
  canRetry: boolean;
  canContinue: boolean;
  /** The last step's usage and cost (each "usage" event is one step's). */
  usage?: Usage;
  cost?: Cost | null;
  /** What the whole turn has cost so far (every step's cost added up); null while no step has a price. */
  turnCost: Cost | null;
  /** End-of-turn summary: playability issues left after a turn that changed the plan. */
  outstanding?: OutstandingIssues;
  /** Generator 8: what Claude built from pieces and changed after its last look at it (turn_finished.unseen). */
  unseen?: string[];
}

export interface ChatState {
  items: ChatItem[];
  live: TurnState | null;
  /** The last finished turn (for Stopped/error cards, Retry, Continue). Cleared when a new turn starts. */
  last: TurnState | null;
  /** When a message went to main that has no turn yet (null: none is on its way). The turn's clock starts there. */
  sentAt: number | null;
  /**
   * When the live turn last sent anything. Beside `live`, not in it: a sign of life that changes nothing on screen
   * must not re-render what shows the turn.
   */
  heardAt: number;
}

export const emptyChat = (items: ChatItem[] = []): ChatState => ({
  items,
  live: null,
  last: null,
  sentAt: null,
  heardAt: 0,
});

const WAITING: Doing = { kind: "waiting" };
const REPLY: Doing = { kind: "reply" };

function newTurn(
  turnId: string,
  selection: ModelSelection | null,
  sentAt: number | null,
  now: number,
  head: number,
): TurnState {
  return {
    turnId,
    selection,
    startedAt: sentAt ?? now,
    begunAt: now,
    startHead: head,
    step: 0,
    servedBy: null,
    text: "",
    reasoning: "",
    tools: [],
    doing: WAITING,
    questions: null,
    notices: [],
    newVersions: [],
    status: "running",
    canRetry: false,
    canContinue: false,
    turnCost: null,
  };
}

/** Two costs added up (null = no price known). */
export function addCosts(a: Cost | null | undefined, b: Cost | null | undefined): Cost | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return { currency: "USD", amount: a.amount + b.amount, estimated: a.estimated || b.estimated };
}

function upsert(items: ChatItem[], item: ChatItem): ChatItem[] {
  const i = items.findIndex((x) => x.id === item.id);
  if (i < 0) return [...items, item];
  const next = items.slice();
  next[i] = item;
  return next;
}

/** The tool call the app carries out next (they run in the order Claude wrote them), or the wait for Claude's next step. */
function appRuns(tools: readonly LiveTool[]): Doing {
  const next = tools.find((t) => !t.done);
  return next ? { kind: "tool", name: next.name, by: "app", label: null } : WAITING;
}

/** `head`: the plan version the window is at, which a turn that starts now starts from. */
export function chatReducer(state: ChatState, e: ChatEvent, now: number = Date.now(), head = 0): ChatState {
  if (e.type === "turn_started") {
    const live = newTurn(e.turnId, e.selection, state.sentAt, now, head);
    return { ...state, live, last: null, sentAt: null, heardAt: now };
  }
  const live = state.live;
  // Items can arrive for a turn we joined late (resume while busy): accept them, but never touch a different live turn.
  if (live === null) {
    if (e.type === "item_appended") return { ...state, items: upsert(state.items, e.item) };
    return state;
  }
  if (e.turnId !== live.turnId) return state;
  return { ...liveReducer(state, live, e, now), heardAt: now };
}

function liveReducer(
  state: ChatState,
  live: TurnState,
  e: Exclude<ChatEvent, { type: "turn_started" }>,
  now: number,
): ChatState {
  const set = (patch: Partial<TurnState>): ChatState => ({ ...state, live: { ...live, ...patch } });

  switch (e.type) {
    case "item_appended": {
      const items = upsert(state.items, e.item);
      if (e.item.type === "assistant") return { ...state, items, live: { ...live, text: "", reasoning: "" } };
      // the app told Claude something and asks it to go on
      if (e.item.type === "context") return { ...state, items, live: { ...live, doing: WAITING } };
      return { ...state, items };
    }
    case "step_started":
      return set({
        step: e.step,
        servedBy: e.servedBy,
        text: "",
        reasoning: "",
        doing: WAITING,
        // a call still open now belongs to an attempt that broke off: it never runs
        tools: live.tools.filter((t) => t.done),
      });
    case "thinking":
      // without a title: the same thought goes on (nothing new to show), or a new one starts
      if (e.title === undefined && live.doing.kind === "thinking") return state;
      return set({ doing: { kind: "thinking", title: e.title ?? null } });
    case "text_delta":
      return set({ text: live.text + e.text, doing: REPLY });
    case "reasoning_delta":
      return set({
        reasoning: live.reasoning + e.text,
        doing: live.doing.kind === "thinking" ? live.doing : { kind: "thinking", title: null },
      });
    case "tool_call_started":
      return set({
        tools: [
          ...live.tools.filter((t) => t.callId !== e.callId),
          { callId: e.callId, name: e.name, bytes: 0, done: false },
        ],
        doing: { kind: "tool", name: e.name, by: "claude", label: null },
      });
    case "tool_call_progress":
      return set({ tools: live.tools.map((t) => (t.callId === e.callId ? { ...t, bytes: e.bytes } : t)) });
    case "progress":
      return set({
        doing: {
          kind: "tool",
          name: live.doing.kind === "tool" ? live.doing.name : (live.tools.find((t) => !t.done)?.name ?? ""),
          by: e.step === "checking" ? "app" : "claude",
          label: e.label,
        },
      });
    case "brief_updated":
      return state; // routed to the project store by the caller
    case "questions":
      return set({ questions: { callId: e.callId, questions: e.questions } });
    case "tool_call_finished": {
      const tools = live.tools.map((t) => {
        if (t.callId !== e.callId) return t;
        const done: LiveTool = { ...t, done: true, ok: e.ok, summary: e.summary };
        if (e.newVersion !== undefined) done.newVersion = e.newVersion;
        return done;
      });
      const newVersions = e.newVersion !== undefined ? [...live.newVersions, e.newVersion] : live.newVersions;
      return set({ tools, newVersions, doing: appRuns(tools) });
    }
    case "notice": {
      const wait = e.kind === "retrying" ? readRetryNotice(e.text) : null;
      // the wait is counted down where the run is shown; kept as a line it would go on saying "retrying in 12s"
      if (wait) return set({ doing: { kind: "retrying", why: wait.why, until: now + wait.seconds * 1000 } });
      const notices = [...live.notices, { kind: e.kind, text: e.text }];
      return set(e.kind === "retrying" ? { notices, doing: WAITING } : { notices });
    }
    case "usage":
      // the step is over: the calls that are open now, the app carries out
      return set({
        usage: e.usage,
        cost: e.cost,
        turnCost: addCosts(live.turnCost, e.cost),
        doing: live.tools.some((t) => !t.done) ? appRuns(live.tools) : live.doing,
      });
    case "turn_finished": {
      const done: TurnState = {
        ...live,
        status: e.stopReason === "cancelled" ? "stopped" : "finished",
        stopReason: e.stopReason,
        canRetry: e.canRetry,
        canContinue: e.canContinue,
        text: "",
        reasoning: "",
      };
      if (e.outstandingIssues) done.outstanding = e.outstandingIssues;
      if (e.unseen && e.unseen.length > 0) done.unseen = e.unseen;
      return { ...state, live: null, last: done };
    }
    case "turn_failed": {
      const done: TurnState = {
        ...live,
        status: "failed",
        error: e.error,
        canRetry: e.canRetry,
        text: "",
        reasoning: "",
      };
      if (e.outstandingIssues) done.outstanding = e.outstandingIssues;
      return { ...state, live: null, last: done };
    }
    default:
      return state;
  }
}

/** ask_questions calls in the transcript that have no tool_result yet (the open Question card). */
export function pendingQuestions(
  items: readonly ChatItem[],
): { callId: string; itemId: string; questions: Question[] } | null {
  const answered = new Set<string>();
  for (const it of items) if (it.type === "tool_results") for (const r of it.results) answered.add(r.callId);
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it?.type === "user") return null;
    if (it?.type !== "assistant") continue;
    for (const p of it.parts) {
      if (p.type === "tool_call" && p.name === "ask_questions" && !answered.has(p.callId)) {
        const input = p.input as { questions?: Question[] } | null;
        return { callId: p.callId, itemId: it.id, questions: input?.questions ?? [] };
      }
    }
  }
  return null;
}

/** Answers previously given to an ask_questions call (from its tool_result JSON). */
export function answersFor(
  items: readonly ChatItem[],
  callId: string,
): Array<{ id: string; answer: string | null }> | null {
  for (const it of items) {
    if (it.type !== "tool_results") continue;
    for (const r of it.results) {
      if (r.callId !== callId) continue;
      const t = r.content.find((c) => c.type === "text");
      if (!t) return [];
      try {
        const parsed: unknown = JSON.parse(t.text);
        const answers =
          typeof parsed === "object" && parsed !== null
            ? (parsed as { answers?: unknown }).answers
            : undefined;
        return Array.isArray(answers)
          ? answers.filter(
              (a): a is { id: string; answer: string | null } =>
                typeof a === "object" &&
                a !== null &&
                typeof (a as { id?: unknown }).id === "string" &&
                ["string", "object"].includes(typeof (a as { answer?: unknown }).answer),
            )
          : [];
      } catch {
        return [];
      }
    }
  }
  return null;
}
