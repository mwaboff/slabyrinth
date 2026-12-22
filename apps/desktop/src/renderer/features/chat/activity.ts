/**
 * What a run is doing right now, in words. Every place that shows a run (the chat's working card, the first map's card,
 * the stepper, the map badge, the status bar, the announcer) takes them from here, so they always agree: `describe`
 * turns the newest event (chatReducer `doing`) into one short word and one line. The hooks return primitives, so a
 * streamed token or a sign of life never re-renders their callers.
 */
import { h64hex } from "@slabyrinth/core";
import { duration } from "../../lib/format";
import { isBusy, useChat } from "../../stores/chat";
import type { Doing, TurnState } from "../../stores/chatReducer";
import { useProject } from "../../stores/project";
import { THINKING_LINES } from "./thinkingLines";

/** "idle": no run. "working": one is going and has not started writing a plan. "writing": it has. */
export type RunPhase = "idle" | "working" | "writing";

/** The calls that make a plan version. */
const PLAN_TOOLS: ReadonlySet<string> = new Set(["create_plan", "edit_plan", "write_assembly"]);

type ChatNow = Pick<
  ReturnType<typeof useChat.getState>,
  "live" | "inFlight" | "urgent" | "sentAt" | "stopping" | "heardAt"
>;

/** `sent`: a message is on its way to main and has no turn yet (isBusy without a live turn); that is a run too. */
export function runPhase(live: TurnState | null, sent = false): RunPhase {
  if (live === null) return sent ? "working" : "idle";
  return live.tools.some((t) => PLAN_TOOLS.has(t.name)) ? "writing" : "working";
}

export function useRunPhase(): RunPhase {
  return useChat((s) => runPhase(s.live, isBusy(s)));
}

/**
 * What the run is for, e.g. "Revising plan v3 → v4": the title above the line that says what happens now. `from` is the
 * version it started from; each version it makes moves `head` on, before the call that made it has ended.
 */
export function headline(phase: RunPhase, from: number, head: number): string {
  if (phase === "writing")
    return from === 0
      ? "Drawing the first plan"
      : `Revising plan v${from} → v${head > from ? head : from + 1}`;
  return head > 0 ? `Working on plan v${head}` : "Working on your request";
}

/** Claude's calls that change nothing on the map: the word, and the line while it is written and carried out. */
const TOOL_WORDS: Record<string, readonly [word: string, line: string]> = {
  update_brief: ["Writing", "Updating the brief"],
  ask_questions: ["Asking", "Writing a question for you"],
  view_plan: ["Looking", "Reading the plan"],
  view_map_image: ["Looking", "Looking at the map"],
  view_build_3d: ["Looking", "Looking at the map in 3D"],
  compile_preview: ["Checking", "Checking how it will build"],
  list_catalog: ["Looking", "Browsing the asset library"],
  find_pieces: ["Looking", "Looking for pieces that fit"],
  technique_cards: ["Looking", "Reading building tips"],
};

const PLAN_LINE: Record<string, string> = {
  create_plan: "Drawing the plan",
  edit_plan: "Writing the changes to the plan",
  write_assembly: "Putting pieces together",
};

export interface RunWords {
  /** For the small places: the map badge, the status bar and the stepper. */
  word: string;
  /** For the stepper, which has room for one word, where `word` is longer. */
  short?: string;
  /** For the cards. */
  line: string;
}

/** What is happening now. `first`: there was no plan when the run started. */
export function describe(doing: Doing, first: boolean, now: number, stopping = false): RunWords {
  if (stopping) return { word: "Stopping", line: "Stopping…" };
  switch (doing.kind) {
    case "waiting":
      // (never just "Waiting": it would read as waiting for the GM)
      return { word: "Waiting for Claude", short: "Working", line: "Waiting for Claude" };
    case "thinking":
      return { word: "Thinking", line: doing.title ?? "Thinking" };
    case "reply":
      return { word: "Replying", line: "Claude is writing a reply" };
    case "retrying": {
      const seconds = Math.ceil((doing.until - now) / 1000);
      // (a number and its unit stay on one line)
      const when = seconds > 0 ? `in ${duration(seconds * 1000).replace(" ", "\u00a0")}` : "now";
      return { word: "Retrying", line: `${doing.why}. Trying again ${when}` };
    }
    case "tool": {
      const plan = PLAN_LINE[doing.name];
      if (plan !== undefined)
        return doing.by === "app"
          ? { word: "Checking", line: doing.label ?? "Checking the plan" }
          : { word: first ? "Drawing" : "Revising", line: doing.label ?? plan };
      const [word, line] = TOOL_WORDS[doing.name] ?? ["Working", "Working"];
      return { word, line: doing.label ?? line };
    }
  }
}

/**
 * No event at all for this long is said out loud. While Claude thinks, the API sends events without text that keep the
 * connection open: about one a second on Opus 5.6, at no stated rate on other models, and its docs warn that a pause
 * is not a stall. 45 s is well past any of that and still soon enough for somebody watching a clock.
 */
export const QUIET_MS = 45_000;

/**
 * After this long it is no thought any more: the connection was probably lost (a computer that slept hears nothing of
 * that). 10 minutes is how long Anthropic's own client waits for an answer before it gives up.
 */
export const LOST_MS = 10 * 60_000;

/**
 * The calm second line when nothing has come from Claude since `heardAt` for a long time, or null. It goes with the next
 * event. While the app itself works, or waits to ask again, silence says nothing about Claude.
 */
export function quietLine(doing: Doing, heardAt: number, now: number): string | null {
  if (doing.kind === "tool" && doing.by === "app") return null;
  const silentMs = now - (doing.kind === "retrying" ? doing.until : heardAt);
  if (silentMs < QUIET_MS) return null;
  // in steps: the clock beside it counts the seconds, this line stays calm
  const seconds = Math.floor(silentMs / 5000) * 5;
  const minutes = Math.floor(seconds / 60);
  if (silentMs >= LOST_MS) {
    const hours = Math.floor(minutes / 60);
    const long =
      hours === 0 ? `over ${minutes} minutes` : hours === 1 ? "over an hour" : `over ${hours} hours`;
    return `Nothing from Claude for ${long}. The connection was probably lost: stop, then send your message again.`;
  }
  const time =
    minutes === 0 ? `${seconds}\u00a0s` : minutes === 1 ? "over a minute" : `over ${minutes} minutes`;
  const why = doing.kind === "thinking" ? "Long thoughts can do that" : "Claude may be busy";
  return `Quiet for ${time}. ${why}; you can keep waiting or stop.`;
}

/** While Claude thinks, a new playful line this often. */
export const PLAYFUL_MS = 5000;

/** The playful line of a run at its `turn`: every run has an order of its own and goes round in it. */
function playfulLine(run: number, turn: number): string {
  const shuffled = THINKING_LINES.map((line) => ({ line, at: h64hex(`${run}:${line}`) })).sort((a, b) =>
    a.at < b.at ? -1 : 1,
  );
  return shuffled[turn % shuffled.length]?.line ?? "Thinking…";
}

const SENT: Doing = { kind: "waiting" };

/** Everything a card shows of the run, as it stands at `now` (words only: unchanged words are no re-render). */
export interface RunView extends RunWords {
  /** The main line, over `line`: what the run is for, or a playful line while Claude thinks. */
  title: string;
  /** While `title` is a playful line, its number in the run (the mark turns with it); else null. */
  turn: number | null;
  quiet: string | null;
  /** Since the GM sent the message. */
  elapsed: string;
}

export function runView(s: ChatNow, head: number, now: number): RunView | null {
  const phase = runPhase(s.live, isBusy(s));
  if (phase === "idle") return null;
  const doing = s.live?.doing ?? SENT;
  const startedAt = s.live?.startedAt ?? s.sentAt ?? now;
  const heardAt = s.live ? s.heardAt : startedAt;
  const elapsedMs = Math.max(0, now - startedAt);
  const quiet = s.stopping ? null : quietLine(doing, heardAt, now);
  // From the clock, so no event restarts the cycle and both cards show the same line. It is play only while Claude is
  // heard from: next to "Quiet for 50 s" the main line is the plain one.
  const playful = doing.kind === "thinking" && !s.stopping && quiet === null;
  const turn = playful ? Math.floor(elapsedMs / PLAYFUL_MS) : null;
  const from = s.live?.startHead ?? head;
  return {
    ...describe(doing, from === 0, now, s.stopping),
    title: turn === null ? headline(phase, from, head) : playfulLine(startedAt, turn),
    turn,
    quiet,
    // whole seconds that have passed (duration() rounds)
    elapsed: duration(Math.floor(elapsedMs / 1000) * 1000),
  };
}

/** The word for the small places (`short`: for the stepper), or null when nothing runs. It never depends on the clock. */
export function useRunWord(short = false): string | null {
  const head = useProject((s) => s.snap?.head ?? 0);
  return useChat((s) => {
    const v = runView(s, head, 0);
    return (short ? v?.short : undefined) ?? v?.word ?? null;
  });
}

/** Text for the polite live region: said when a run starts and when it ends. */
export function runAnnouncement(
  phase: RunPhase,
  last: Pick<TurnState, "status" | "startHead"> | null,
  head: number,
  hadRun: boolean,
): string {
  if (phase !== "idle")
    return head > 0 ? `Slabyrinth is working on plan v${head}.` : "Slabyrinth is working.";
  if (!hadRun) return "";
  if (last?.status === "failed")
    return `The revision failed. ${head > last.startHead ? `The map is at plan v${head}.` : "Nothing was changed."}`;
  if (last?.status === "stopped") return "Stopped.";
  return head > 0 ? `Slabyrinth finished. The map is at plan v${head}.` : "Slabyrinth finished.";
}
