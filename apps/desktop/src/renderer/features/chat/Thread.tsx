/** Chat thread (UX §5.2–5.6): messages, question cards, plan update cards, build card, system lines, live stream, errors. */
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import type { DesignBrief } from "@slabyrinth/core";
import type { AppError, OutstandingIssues, ProjectSnapshot } from "../../../shared/ipc";
import type { ChatMessageMeta } from "../../../shared/project";
import type { ChatItem, ModelSelection, Usage } from "../../../main/agent/provider/types";
import { Icon, Mark } from "../../ui/Icon";
import { useDismiss } from "../../ui/dismiss";
import { isBusy, useChat } from "../../stores/chat";
import { answersFor, pendingQuestions, type Question, type TurnState } from "../../stores/chatReducer";
import { useProject, latestBuild, type VersionRow } from "../../stores/project";
import { EFFORT_LABEL, shortModelName, useSettings } from "../../stores/settings";
import { useMap } from "../../stores/map";
import { useApp } from "../../stores/app";
import { allTokens, duration, money, relativeTime, spentText } from "../../lib/format";
import { lastReplies } from "../../stores/replies";
import { countsText, planCheck } from "../../lib/planCheck";
import { refusedWords } from "../../lib/refusedWords";
import { openApprove, run } from "../../app/actions";
import { RichText, withRefs } from "./RichText";
import { STARTERS } from "./starters";
import { Look3dRow, look3dOf } from "./Look3dRow";
import { RevisionLimitCard } from "./RevisionLimitCard";
import { VersionCard } from "./VersionCard";
import { unsavedVersions, versionsTook, type VersionTook } from "./versions";
import { WorkingCard } from "./WorkingCard";
import { useRunPhase } from "./activity";
import { RebuildButton } from "../stage/ApprovePopover";
import { issueWords } from "../stage/issueWords";
import { selectRoom } from "../stage/selectRoom";
import {
  IssueList,
  SeverityMark,
  askToFix,
  issueWhere,
  showIssue,
  type ListItem,
  type Locatable,
} from "../stage/Issues";

// ───────────── helpers ─────────────

function metaLine(
  m: ChatMessageMeta | undefined,
  models: Parameters<typeof shortModelName>[1],
  /** The whole reply's tokens, all its steps. */
  usage: Usage | undefined,
): string | null {
  if (!m) return null;
  const parts = [shortModelName(m.servedBy.modelId, models)];
  if (m.effortUsed) parts.push(EFFORT_LABEL[m.effortUsed] ?? m.effortUsed);
  parts.push(duration(m.durationMs));
  if (m.cost) parts.push(money(m.cost.amount));
  else if (usage && allTokens(usage) > 0) parts.push(spentText(null, usage));
  return parts.join(" · ");
}

// ───────────── cards ─────────────

/**
 * End-of-turn summary (ChatEvent turn_finished/turn_failed .outstandingIssues): what the plan check still finds
 * after a turn that changed the plan. Hidden once the head moves past that version or the current head is clean.
 * Shown in the app's own words (stage/issueWords.ts); core's messages and hints travel inside the pre-filled "Ask Claude
 * to fix" request.
 */
function OutstandingSummary({ o }: { o: OutstandingIssues }) {
  const snap = useProject((s) => s.snap);
  const headIssues = useMap((s) => s.issues);
  const checked = useMap((s) => s.issuesOf === o.version);
  if (!snap?.plan || snap.head !== o.version || !checked) return null;
  // the counts are the plan check's, as everywhere; the turn's own list adds the hints for Claude
  const now = planCheck(headIssues);
  const counts = countsText(now);
  if (counts === "") return null;
  const plan = snap.plan;
  const listed = planCheck(o.items);
  const locs = o.items.map((i) => {
    const l: Locatable = { message: i.message };
    if (i.levelId !== undefined) l.levelId = i.levelId;
    if (i.elementId !== undefined) l.elementId = i.elementId;
    if (i.cell) l.cell = i.cell;
    if (i.hint !== undefined) l.hint = i.hint;
    return l;
  });
  const words = issueWords(plan);
  const items: ListItem[] = o.items.map((i, k) => {
    const loc = locs[k] as Locatable;
    const it: ListItem = {
      key: `${i.code}-${k}`,
      severity: listed.problems.includes(i) ? "error" : i.severity,
      message: words(i),
      where: issueWhere(plan, loc),
    };
    if (i.levelId !== undefined || i.cell)
      it.onShow = () => {
        showIssue(plan, loc);
      };
    it.onFix = () => {
      askToFix(plan, [loc]);
    };
    return it;
  });
  return (
    <div className="msg-ai">
      <span aria-hidden="true" />
      <div className="card outstanding" role="status">
        <div className="upd__h">
          <SeverityMark s={now.problems.length > 0 ? "error" : "warning"} />
          <span className="upd__t">
            Still in v{o.version}: {counts}
          </span>
        </div>
        <IssueList items={items} />
        <div className="card-actions">
          <button
            className="btn btn--sm"
            onClick={() => {
              askToFix(plan, locs);
            }}
          >
            <Icon name="at" size="sm" />
            Ask Claude to fix {items.length === 1 ? "it" : "these"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** "a", "a and b", "a, b and c". */
export function namesWord(names: readonly string[]): string {
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1] ?? ""}`;
}

/**
 * The end of a turn that changed things Claude builds from pieces after its last look at them (ChatEvent
 * turn_finished.unseen; signed, 02-contract-text §6).
 */
function UnseenNote({ names }: { names: readonly string[] }) {
  return (
    <div className="sys" role="status">
      Claude did not look at the last change to {namesWord(names)}.
    </div>
  );
}

/** A reply that reached the longest one reply can be (stop reason max_tokens): Continue asks for the rest of it. */
function CutOffCard() {
  const inFlight = useChat((s) => s.inFlight);
  return (
    <div className="msg-ai">
      <span aria-hidden="true" />
      <div className="card limitcard" role="status" aria-label="Claude's reply was cut off">
        <div className="upd__h">
          <Icon name="info" className="limitcard__icon" />
          <span className="upd__t">Claude's reply got too long and was cut off.</span>
        </div>
        <div className="card-actions">
          <button
            className="btn btn--sm"
            disabled={inFlight}
            onClick={() => void useChat.getState().continueTurn()}
          >
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}

function QuestionCard({ callId, questions, live }: { callId: string; questions: Question[]; live: boolean }) {
  const items = useChat((s) => s.items);
  const answers = useChat((s) => s.answers);
  const pick = useChat((s) => s.pickAnswer);
  const send = useChat((s) => s.send);
  const busy = useChat(isBusy);
  const given = answersFor(items, callId);
  if (given !== null) {
    const text = questions.map((q) => {
      const a = given.find((x) => x.id === q.id)?.answer ?? null;
      return a === null || a === "you_decide" ? `You decide (${q.text.replace(/\?$/, "").toLowerCase()})` : a;
    });
    return (
      <div className="answered">
        <Icon name="check" size="sm" /> Answered: {text.join(" · ")}
      </div>
    );
  }
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) void send();
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const chips = [...e.currentTarget.querySelectorAll<HTMLButtonElement>(".chip")];
      const i = chips.indexOf(document.activeElement as HTMLButtonElement);
      if (i < 0) return;
      e.preventDefault();
      chips[(i + (e.key === "ArrowRight" ? 1 : chips.length - 1)) % chips.length]?.focus();
    }
  };
  return (
    <div className="card qcard" role="group" aria-label="Clarifying questions" onKeyDown={onKey}>
      {questions.map((q) => (
        <div key={q.id} className="q">
          <div className="q__t" id={`q-${callId}-${q.id}`}>
            {q.text} <span>I'll assume {q.default}.</span>
          </div>
          <div className="chips" role="group" aria-labelledby={`q-${callId}-${q.id}`}>
            {[...q.options, null].map((o) => {
              const on = q.id in answers && answers[q.id] === o;
              return (
                <button
                  key={o ?? "_you"}
                  className={`chip${o === null ? " chip--ghost" : ""}`}
                  aria-pressed={on}
                  onClick={() => {
                    pick(q.id, o);
                  }}
                >
                  {on && <Icon name="check" size="sm" />}
                  {o ?? "You decide"}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <div className="card-actions">
        <button className="btn btn--primary btn--sm" disabled={busy || live} onClick={() => void send()}>
          Send answers
        </button>
        <button
          className="btn btn--ghost btn--sm"
          disabled={busy || live}
          onClick={() => void send({ text: "Skip the questions — draw it now.", intent: "plan" })}
        >
          Skip — draw it now
        </button>
      </div>
    </div>
  );
}

function BuildCard({ version, slabs, at }: { version: number; slabs: number; at: string }) {
  return (
    <div className="msg-ai">
      <Mark size={24} className="avatar" />
      <div className="card buildcard">
        <div className="upd__h">
          <span className="okpill">
            <Icon name="check" size="xs" />
            Built
          </span>
          <span className="upd__t">
            v{version} · {slabs === 1 ? "one slab" : `${slabs} slabs`}
          </span>
          <span className="upd__m">{relativeTime(at)} · no API cost</span>
        </div>
        <p className="buildcard__p">
          Ready for TaleSpire.{" "}
          {slabs === 1
            ? "Copy the slab and paste it with Ctrl+V."
            : "The paste checklist copies each slab in order."}
        </p>
        <div className="card-actions">
          <button
            className="btn btn--sm"
            onClick={() => {
              useMap.getState().setTab("build");
            }}
          >
            Open build
          </button>
        </div>
      </div>
    </div>
  );
}

/** `keptAt`: the version the map is at, when the failed run saved some. */
function errorCopy(
  err: AppError,
  keptAt: number | null,
): {
  title: string;
  body: string;
  actions: Array<"retry" | "settings" | "switch" | "console" | "repair">;
} {
  const k = err.provider?.kind;
  const kept = keptAt === null ? null : `The map is at v${keptAt}: every version above is kept.`;
  if (err.code === "no_api_key")
    return {
      title: "Add your Anthropic API key to start.",
      body: "Slabyrinth uses your own key; it stays on this computer.",
      actions: ["settings"],
    };
  if (k === "auth")
    return {
      title: "Your API key was rejected.",
      body: "It may have been revoked or mistyped. Your message is kept — fix the key and press Retry.",
      actions: ["settings", "retry"],
    };
  if (k === "rate_limit" || k === "overloaded")
    return {
      title:
        k === "overloaded"
          ? "Anthropic is busy."
          : "Your Anthropic account sent too many requests in a short time.",
      body: "Try again in a minute, or switch model.",
      actions: ["retry", "switch"],
    };
  const refused = err.provider ? refusedWords(err.provider) : null;
  if (refused)
    return {
      title: refused.title,
      body: kept === null ? refused.body : `${refused.body} ${kept}`,
      actions: k === "permission" ? ["console", "switch", "retry"] : ["retry"],
    };
  if (k === "network" || k === "timeout")
    return {
      title: "Connection lost while drafting.",
      body: kept ?? "Nothing was changed.",
      actions: ["retry"],
    };
  if (k === "malformed_output")
    return {
      title: "That plan came back incomplete, so I didn't apply it.",
      body: `${kept ?? "Your map is unchanged."} Very large maps cause this — try again, or ask for one level at a time.`,
      actions: ["retry", "repair"],
    };
  if (k === "not_found")
    return {
      title: "That model is no longer available on your key.",
      body: "Pick another model to continue; your map is unchanged.",
      actions: ["switch"],
    };
  return {
    title: "Something went wrong with that reply.",
    // (a provider's failure says what it was: a server error, a conversation too long for the model)
    body: [err.provider?.message, kept ?? "Nothing was changed."].filter(Boolean).join(" "),
    actions: ["retry"],
  };
}

function ErrorCard({ turn }: { turn: TurnState }) {
  const [details, setDetails] = useState(false);
  const retry = useChat((s) => s.retry);
  const head = useProject((s) => s.snap?.head ?? 0);
  if (!turn.error) return null;
  const c = errorCopy(turn.error, head > turn.startHead ? head : null);
  const p = turn.error.provider;
  return (
    <div className="card errcard" role="alert">
      <div className="upd__h">
        <Icon name="error" className="errcard__icon" />
        <span className="upd__t">{c.title}</span>
      </div>
      <p className="errcard__body">{c.body}</p>
      {details && (
        <pre className="errcard__details">
          {[
            p?.httpStatus !== undefined ? `HTTP ${p.httpStatus}` : null,
            p?.requestId !== undefined ? `Request ${p.requestId}` : null,
            turn.error.message,
          ]
            .filter(Boolean)
            .join("\n")}
        </pre>
      )}
      <div className="card-actions">
        {c.actions.includes("retry") && turn.canRetry && (
          <button className="btn btn--sm" onClick={() => void retry()}>
            <Icon name="retry" size="sm" />
            Retry
          </button>
        )}
        {c.actions.includes("settings") && (
          <button
            className="btn btn--sm"
            onClick={() => {
              useApp.getState().openSettings("ai");
            }}
          >
            Open settings
          </button>
        )}
        {c.actions.includes("switch") && (
          <button className="btn btn--sm" onClick={() => window.dispatchEvent(new CustomEvent("slab:model"))}>
            Switch model
          </button>
        )}
        {c.actions.includes("console") && (
          <button
            className="btn btn--sm"
            onClick={() =>
              void run(
                "shell:openExternal",
                { url: "https://console.anthropic.com" },
                "Couldn't open the page.",
              )
            }
          >
            Open Anthropic Console
          </button>
        )}
        <button
          className="btn btn--sm btn--ghost"
          aria-expanded={details}
          onClick={() => {
            setDetails(!details);
          }}
        >
          Details {details ? "▾" : "▸"}
        </button>
        {details && (
          <button
            className="btn btn--sm btn--ghost"
            onClick={() =>
              void run(
                "clipboard:writeText",
                { text: `${turn.error?.message ?? ""} ${p?.requestId ?? ""}` },
                "Couldn't copy.",
              )
            }
          >
            Copy details
          </button>
        )}
      </div>
    </div>
  );
}

/** `offered`: always in view, not only under the pointer (a reply that was stopped). */
function RetryMenu({ itemText, offered }: { itemText: string; offered: boolean }) {
  const [open, setOpen] = useState(false);
  const models = useSettings((s) => s.models);
  const sel = useChat((s) => s.selection);
  const retry = useChat((s) => s.retry);
  const busy = useChat(isBusy);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useDismiss(
    open,
    [btn, menu],
    () => {
      setOpen(false);
    },
    btn,
  );
  const options: ModelSelection[] = models.flatMap((m) =>
    (m.effort.supported
      ? (["medium", "high", "xhigh"] as const).filter(
          (e) => m.effort.supported && m.effort.levels.includes(e),
        )
      : [null]
    ).map((effort) => ({ providerId: m.providerId, modelId: m.modelId, effort })),
  );
  return (
    <span className={`msgtools${offered ? " msgtools--offered" : ""}`}>
      <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void retry()}>
        <Icon name="retry" size="sm" />
        Retry
      </button>
      <button
        ref={btn}
        className="iconbtn iconbtn--sm"
        aria-label="Retry with another model or effort"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <Icon name="down" size="sm" />
      </button>
      {itemText !== "" && (
        <button
          className="btn btn--ghost btn--sm"
          onClick={() =>
            void run("clipboard:writeText", { text: itemText }, "Couldn't copy.", () => {
              useApp.getState().toast({ lead: "Copied the reply." });
            })
          }
        >
          <Icon name="copy" size="sm" />
          Copy text
        </button>
      )}
      {open && (
        <div ref={menu} className="menu msgtools__menu" role="menu">
          <div className="menu__head eyebrow">Retry with…</div>
          {options.map((o) => (
            <button
              key={`${o.modelId}-${o.effort ?? "x"}`}
              role="menuitem"
              className="menu__item"
              onClick={() => {
                setOpen(false);
                void retry(o);
              }}
            >
              {shortModelName(o.modelId, models)}
              {o.effort ? ` · ${EFFORT_LABEL[o.effort] ?? ""}` : ""}
              {sel?.modelId === o.modelId && sel.effort === o.effort && (
                <span className="menu__accel">current</span>
              )}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

// ───────────── thread model ─────────────

type AssistantItem = Extract<ChatItem, { type: "assistant" }>;

type Entry =
  | { kind: "user"; item: Extract<ChatItem, { type: "user" }> }
  /** One reply: its saved messages, and versions it made whose message is not saved (yet). */
  | { kind: "ai"; id: string; turnId: string; items: AssistantItem[]; unsaved: VersionRow[] }
  | { kind: "sys"; id: string; text: ReactNode }
  | { kind: "build"; id: string; version: number; slabs: number; at: string }
  | { kind: "recap"; id: string };

/** `turnId` of the run while its message is still on its way (it has no turn yet). */
const SENDING = "sending";

/** `run`: the turn that goes on now, and when it began. Its reply has an entry from the start. */
export function buildEntries(
  items: readonly ChatItem[],
  versions: readonly VersionRow[],
  builds: ProjectSnapshot["builds"],
  models: Parameters<typeof shortModelName>[1],
  undone: readonly number[] = [],
  run: { turnId: string; at: string } | null = null,
): Entry[] {
  type Timed = { at: string; order: number; e: Entry };
  const out: Timed[] = [];
  let order = 0;
  const entries = new Map<string, number>();
  const reply = (turnId: string, at: string): Timed & { e: Extract<Entry, { kind: "ai" }> } => {
    const n = entries.get(turnId) ?? 0;
    entries.set(turnId, n + 1);
    // (a turn is one entry; should anything stand between two parts of it, the parts have names of their own)
    const id = n === 0 ? turnId : `${turnId}-${n}`;
    return { at, order: order++, e: { kind: "ai", id, turnId, items: [], unsaved: [] } };
  };
  const replyAtEnd = (turnId: string, at: string): Extract<Entry, { kind: "ai" }> => {
    const prev = out.at(-1);
    if (prev?.e.kind === "ai" && prev.e.turnId === turnId) return prev.e;
    const next = reply(turnId, at);
    out.push(next);
    return next.e;
  };
  for (const it of items) {
    if (it.type === "user" && it.text.trim() === "" && (it.selection?.areaIds.length ?? 0) === 0) continue; // answers-only turn: the Question card shows them
    if (it.type === "user") out.push({ at: it.createdAt, order: order++, e: { kind: "user", item: it } });
    else if (it.type === "assistant") replyAtEnd(it.turnId, it.createdAt).items.push(it);
    else if (it.type === "marker") {
      const sel = it.selection;
      out.push({
        at: it.createdAt,
        order: order++,
        e: {
          kind: "sys",
          id: it.id,
          text: `Now using ${shortModelName(sel.modelId, models)}${sel.effort ? ` · ${EFFORT_LABEL[sel.effort] ?? ""}` : ""}`,
        },
      });
    }
  }
  if (run && run.turnId !== SENDING) replyAtEnd(run.turnId, run.at);
  for (const v of unsavedVersions(items, versions, undone)) {
    // in the reply to the message before it
    const next = out.findIndex((t) => t.e.kind === "user" && t.at > v.createdAt);
    const at = next < 0 ? out.length : next;
    const prev = out[at - 1]?.e;
    if (prev?.kind === "ai") prev.unsaved.push(v);
    else {
      const lost = reply(`unsaved-${v.messageId ?? ""}`, v.createdAt);
      lost.e.unsaved.push(v);
      out.splice(at, 0, lost);
    }
  }
  if (run?.turnId === SENDING) replyAtEnd(SENDING, run.at);
  // The transcript keeps its own order (timestamps of items in one turn can tie or interleave); system lines for
  // user edits/restores and build cards are slotted in by time.
  const extras: Timed[] = [];
  for (const v of versions) {
    if (v.author === "ai") continue;
    const text = v.causeType === "restore" ? `${v.summary} as v${v.number}` : `${v.summary} · v${v.number}`;
    extras.push({
      at: v.createdAt,
      order: order++,
      e: { kind: "sys", id: `v${v.number}`, text: withRefs(text, `sv${v.number}`) },
    });
  }
  for (const b of builds) {
    const slabs = new Set(b.levels.flatMap((l) => l.chunks.map((c) => c.id))).size;
    extras.push({
      at: b.createdAt,
      order: order++,
      e: { kind: "build", id: b.id, version: b.versionNumber, slabs, at: b.createdAt },
    });
  }
  extras.sort((a, b) => a.at.localeCompare(b.at) || a.order - b.order);
  const merged: Entry[] = [];
  let k = 0;
  for (const t of out) {
    while (k < extras.length && (extras[k] as Timed).at < t.at) merged.push((extras[k++] as Timed).e);
    merged.push(t.e);
  }
  while (k < extras.length) merged.push((extras[k++] as Timed).e);
  return merged;
}

/** The tool result answering a call, from the transcript. */
function resultFor(
  items: readonly ChatItem[],
  callId: string,
): Extract<ChatItem, { type: "tool_results" }>["results"][number] | undefined {
  for (const it of items)
    if (it.type === "tool_results") for (const r of it.results) if (r.callId === callId) return r;
  return undefined;
}

const NO_VERSIONS: readonly VersionRow[] = [];

/** Calls whose result may hold a 3D picture (the app's one look after a first draft rides on the plan's result). */
const LOOKS = new Set(["create_plan", "edit_plan", "view_build_3d"]);

const BRIEF_FIELD: Partial<Record<string, string>> = {
  mapType: "Map type",
  system: "Game",
  party: "Party",
  footprint: "Footprint",
  levels: "Levels",
  tone: "Tone",
  mustInclude: "Must include",
  avoid: "Avoid",
  theme: "Theme",
} satisfies Record<keyof DesignBrief, string>;

/**
 * One reply of Claude's, while it is being made and ever after: the steps that are saved, then the step that goes on
 * (`run`) with the versions it has made so far, then the run's card. A step is the same blocks before and after its
 * message is saved: their keys count the steps, so each stays the element it was, and what only comes with the message
 * (the brief's note, the 3D look) goes below the versions, which nothing pushes away.
 */
function AiTurn({
  items,
  unsaved,
  took,
  isLastTurn,
  run,
  ref,
}: {
  items: AssistantItem[];
  unsaved: VersionRow[];
  took: ReadonlyMap<number, VersionTook>;
  isLastTurn: boolean;
  /** This reply is being made: its turn, or null while the message is still on its way. Undefined: it is done. */
  run: TurnState | null | undefined;
  ref: Ref<HTMLDivElement> | undefined;
}) {
  const versions = useProject((s) => s.snap?.versions) ?? NO_VERSIONS;
  const meta = useChat((s) => s.meta);
  const models = useSettings((s) => s.models);
  const allItems = useChat((s) => s.items);
  const live = useChat((s) => s.live);
  const lastTurn = useChat((s) => s.last);
  const last = items.at(-1);
  const m = last ? meta[last.id] : undefined;
  const stopped = items.some((i) => i.stopReason === "cancelled") || m?.status === "stopped";
  const canRetry = isLastTurn && items.length > 0 && live === null && lastTurn?.canRetry !== false;
  const pq = pendingQuestions(allItems);
  const blocks: ReactNode[] = [];
  const texts: string[] = [];

  // (the n-th text and the n-th thought of a step: the one that streams becomes the first saved one)
  const text = (step: number, n: number, words: string, streaming = false): void => {
    blocks.push(
      <div key={`s${step}-t${n}`} className={`msg-ai__text${streaming ? " msg-ai__text--live" : ""}`}>
        <RichText text={words} />
      </div>,
    );
  };
  const reasoning = (step: number, n: number, words: string): void => {
    blocks.push(<Reasoning key={`s${step}-r${n}`} text={words} />);
  };
  const question = (callId: string, questions: Question[], waits: boolean): void => {
    blocks.push(<QuestionCard key={`q-${callId}`} callId={callId} questions={questions} live={waits} />);
  };
  const cards = (made: readonly VersionRow[], arriving: boolean): void => {
    for (const v of [...made].sort((a, b) => a.number - b.number))
      blocks.push(
        <VersionCard key={`v${v.number}`} v={v} took={took.get(v.number) ?? {}} arriving={arriving} />,
      );
  };
  /** What a message holds besides words: its calls and notices, as far as the GM is shown them. */
  const other = (p: AssistantItem["parts"][number], key: string): void => {
    if (p.type === "notice")
      blocks.push(
        <div key={key} className="notice">
          {p.text}
        </div>,
      );
    if (p.type !== "tool_call") return;
    if (p.name === "ask_questions") {
      const qs = (p.input as { questions?: Question[] } | null)?.questions ?? [];
      question(p.callId, qs, live !== null && pq?.callId !== p.callId);
    } else if (LOOKS.has(p.name)) {
      const look = look3dOf(resultFor(allItems, p.callId));
      if (look) blocks.push(<Look3dRow key={key} look={look} />);
    } else if (p.name === "update_brief") {
      const set = (p.input as { set?: Record<string, unknown> } | null)?.set ?? {};
      const names = Object.keys(set).flatMap((k) => BRIEF_FIELD[k] ?? []);
      if (names.length > 0)
        blocks.push(
          <div key={key} className="briefnote">
            Brief updated: {names.join(", ")}
          </div>,
        );
    }
  };

  items.forEach((it, step) => {
    const made = versions.filter((v) => v.messageId === it.id);
    let t = 0;
    let r = 0;
    it.parts.forEach((p, i) => {
      if (p.type === "text") {
        // the same intro text is repeated in the step's final item; show each distinct block once
        if (p.text.trim() === "" || texts.includes(p.text)) return;
        texts.push(p.text);
        text(step, t++, p.text);
      } else if (p.type === "reasoning") reasoning(step, r++, p.text);
      else if (made.length === 0) other(p, `s${step}-${i}`);
    });
    if (made.length === 0) return;
    cards(made, false);
    it.parts.forEach((p, i) => {
      other(p, `s${step}-${i}`);
    });
  });
  // the step that goes on, and the versions it has made so far
  if (run && run.reasoning !== "") reasoning(items.length, 0, run.reasoning);
  if (run && run.text !== "") text(items.length, 0, run.text, true);
  cards(unsaved, run !== undefined);
  const asks = run?.questions ?? null;
  if (asks && !items.some((it) => it.parts.some((p) => p.type === "tool_call" && p.callId === asks.callId)))
    question(asks.callId, asks.questions, true);

  const line = run === undefined ? metaLine(m, models, lastReplies({ items, meta }, 1)[0]?.usage) : null;
  return (
    <div ref={ref} className="msg-ai" aria-busy={run !== undefined || undefined}>
      <Mark size={24} className="avatar" />
      <div className="msg-ai__body">
        {blocks}
        {run !== undefined && asks === null && <WorkingCard />}
        {run?.notices.map((n, i) => (
          <div key={`n${i}`} className="notice">
            {n.text}
          </div>
        ))}
        {(line !== null || stopped) && (
          <div className="meta">
            {stopped && <span className="meta__stopped">Stopped</span>}
            {stopped && canRetry && ". A partial plan is never applied."}
            {stopped && line !== null && (canRetry ? " " : " · ")}
            {line}
          </div>
        )}
        {canRetry && <RetryMenu itemText={texts.join("\n\n")} offered={stopped} />}
      </div>
    </div>
  );
}

function RecapCard() {
  const snap = useProject((s) => s.snap);
  const draft = useChat((s) => s.draft);
  if (!snap) return null;
  const build = latestBuild(snap);
  const lastVersion = snap.versions.find((v) => v.number === snap.head);
  const lastAt = [
    ...snap.conversation.items.map((i) => i.createdAt),
    ...snap.versions.map((v) => v.createdAt),
  ]
    .sort()
    .at(-1);
  const levels = snap.plan?.levels.length ?? 0;
  let text: ReactNode;
  let actions: ReactNode;
  if (snap.head === 0) {
    text = "We were settling the brief. Next step: draw the first plan.";
    actions = null;
  } else if (
    build &&
    snap.approvedVersion !== null &&
    build.versionNumber === snap.approvedVersion &&
    snap.head === build.versionNumber
  ) {
    const slabs = new Set(build.levels.flatMap((l) => l.chunks.map((c) => c.id)));
    const pasted = new Set(build.levels.flatMap((l) => l.chunks.filter((c) => c.pasted).map((c) => c.id)));
    text =
      slabs.size === 1
        ? `Build of v${build.versionNumber} · one slab, ${pasted.size === 1 ? "pasted" : "not pasted yet"}.`
        : `Build of v${build.versionNumber} · ${pasted.size} of ${slabs.size} slabs pasted.`;
    actions = (
      <button
        className="btn btn--sm"
        onClick={() => {
          useMap.getState().setTab("build");
        }}
      >
        {slabs.size === 1 ? "Open build" : "Resume paste checklist"}
      </button>
    );
  } else if (build && snap.head !== build.versionNumber) {
    text = `Plan changed after the last build (v${build.versionNumber} → v${snap.head}).`;
    actions = <RebuildButton snap={snap} />;
  } else {
    text = (
      <>
        Plan v{snap.head} of {levels} level{levels === 1 ? "" : "s"},{" "}
        {snap.approvedVersion === snap.head ? "approved" : "not yet approved"}. Last change:{" "}
        {withRefs(lastVersion?.summary ?? "", "rc")}.
        {draft.trim() !== "" && " Your unsent message is still in the box below."}
      </>
    );
    actions = (
      <>
        <button
          className="btn btn--sm"
          onClick={() => {
            useMap.getState().setTab("map");
          }}
        >
          Show the map
        </button>
        {snap.approvedVersion !== snap.head && (
          <button className="btn btn--sm" onClick={openApprove}>
            Approve v{snap.head}
          </button>
        )}
      </>
    );
  }
  return (
    <div className="card recap" role="note" aria-label="Where we left off">
      <div className="upd__h">
        <Icon name="history" className="recap__icon" />
        <span className="upd__t">
          Where we left off{lastAt !== undefined ? ` · ${relativeTime(lastAt)}` : ""}
        </span>
      </div>
      <p className="recap__p">{text}</p>
      {actions !== null && <div className="card-actions">{actions}</div>}
    </div>
  );
}

/** What Claude shows of its reasoning, for a GM who asked to read it (closed until opened). */
function Reasoning({ text }: { text: string }) {
  const show = useSettings((s) => s.settings?.showReasoning ?? false);
  if (!show || text.trim() === "") return null;
  return (
    <details className="reasoning">
      <summary>Claude's reasoning</summary>
      <p>{text}</p>
    </details>
  );
}

export function Thread() {
  const retryError = useChat((s) => s.retryError);
  const spendWarning = useChat((s) => s.spendWarning);
  const snap = useProject((s) => s.snap);
  const items = useChat((s) => s.items);
  const live = useChat((s) => s.live);
  const working = useRunPhase() !== "idle";
  // how the last turn ended, until the next message is on its way
  const last = useChat((s) => (isBusy(s) ? null : s.last));
  const models = useSettings((s) => s.models);
  const setDraft = useChat((s) => s.setDraft);
  const focus = useChat((s) => s.focusComposer);
  const ref = useRef<HTMLDivElement>(null);
  const liveEl = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  // The recap sits at the session boundary: after the items that existed when the project was opened.
  // (Thread mounts once per opened project, so this is computed at open time.)
  const [recap] = useState<{ id: string | null; show: boolean } | null>(() => {
    if (!snap) return null;
    const lastAt = [
      ...snap.conversation.items.map((i) => i.createdAt),
      ...snap.versions.map((v) => v.createdAt),
    ]
      .sort()
      .at(-1);
    const show =
      lastAt !== undefined &&
      Date.now() - new Date(lastAt).getTime() > 6 * 3600_000 &&
      snap.conversation.items.some((i) => i.type === "user");
    return { id: snap.conversation.items.at(-1)?.id ?? null, show };
  });
  const sentAt = useChat((s) => s.sentAt);
  const runTurn = working ? (live?.turnId ?? SENDING) : null;
  const runAt = live?.startedAt ?? sentAt ?? 0;
  const entries = useMemo(
    () =>
      buildEntries(
        items,
        snap?.versions ?? [],
        snap?.builds ?? [],
        models,
        snap?.undone,
        runTurn === null ? null : { turnId: runTurn, at: new Date(runAt).toISOString() },
      ),
    [items, snap?.versions, snap?.builds, snap?.undone, models, runTurn, runAt],
  );
  const meta = useChat((s) => s.meta);
  const clock = useChat((s) => s.live ?? s.last);
  const clockTurn = clock?.turnId;
  const clockAt = clock?.begunAt ?? 0;
  const took = useMemo(
    () =>
      versionsTook(
        snap?.versions ?? [],
        items,
        meta,
        clockTurn === undefined ? null : { turnId: clockTurn, begunAt: clockAt },
      ),
    [snap?.versions, items, meta, clockTurn, clockAt],
  );
  const hasUser = items.some((i) => i.type === "user");
  const lastAiTurn = [...entries].reverse().find((e) => e.kind === "ai");

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });
  // The run's reply grows by itself (a longer title, the quiet line) and the pane changes with the window: whoever was
  // at the end stays there.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    if (runTurn !== null && liveEl.current) ro.observe(liveEl.current);
    return () => {
      ro.disconnect();
    };
  }, [runTurn]);
  const onScroll = (): void => {
    const el = ref.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };
  const recapIndex =
    recap?.show === true
      ? entries.findIndex(
          (e) => (e.kind === "user" ? e.item.id : e.kind === "ai" ? e.items.at(-1)?.id : null) === recap.id,
        )
      : -2;

  return (
    <div
      ref={ref}
      className="thread"
      role="log"
      aria-label="Conversation"
      aria-live="off"
      onScroll={onScroll}
    >
      {!hasUser && !working && (
        <>
          <div className="msg-ai">
            <Mark size={24} className="avatar" />
            <div className="msg-ai__body">
              <div className="msg-ai__text">
                <RichText text="**Let's build a map.** Tell me what you're running — a dungeon, a tower, a town, a stretch of forest — and anything you already know: the game, the party, the mood. I'll sketch a plan you can poke at before anything goes into TaleSpire." />
              </div>
            </div>
          </div>
          {/* Somewhere to start: a starter fills the composer, it is not sent until the GM presses Enter. */}
          <div className="starters" role="group" aria-label="Starting points">
            {STARTERS.map((s) => (
              <button
                key={s.title}
                className="starter"
                title={s.prompt}
                onClick={() => {
                  setDraft(s.prompt);
                  focus();
                }}
              >
                <b>{s.title}</b>
                {s.short}
              </button>
            ))}
          </div>
        </>
      )}
      {entries.map((e, i) => (
        <Fragment key={e.kind === "user" ? e.item.id : `${e.kind}-${e.id}`}>
          {e.kind === "user" && (
            <div className="msg-user">
              {e.item.selection && e.item.selection.areaIds.length > 0 && (
                <span className="msg-user__refs">
                  {e.item.selection.areaIds.map((id) => {
                    const a = snap?.plan?.levels.flatMap((l) => l.areas).find((x) => x.id === id);
                    return (
                      <button
                        key={id}
                        className="ref"
                        onClick={() => {
                          if (e.item.selection) selectRoom(e.item.selection.levelId, id);
                        }}
                      >
                        {a?.key !== undefined && <span className="badge">{a.key}</span>}
                        {a?.name ?? id}
                      </button>
                    );
                  })}{" "}
                </span>
              )}
              <RichText text={e.item.text} />
            </div>
          )}
          {e.kind === "ai" && (
            <AiTurn
              ref={e.turnId === runTurn ? liveEl : undefined}
              items={e.items}
              unsaved={e.unsaved}
              took={took}
              isLastTurn={e === lastAiTurn && hasUser}
              run={e.turnId === runTurn ? live : undefined}
            />
          )}
          {e.kind === "sys" && <div className="sys">{e.text}</div>}
          {e.kind === "build" && <BuildCard version={e.version} slabs={e.slabs} at={e.at} />}
          {i === recapIndex && (
            <>
              <div className="sys">Today</div>
              <RecapCard />
            </>
          )}
        </Fragment>
      ))}
      {last?.outstanding && <OutstandingSummary o={last.outstanding} />}
      {last?.status === "failed" && <ErrorCard turn={last} />}
      {last?.unseen && <UnseenNote names={last.unseen} />}
      {last?.stopReason === "max_tokens" && last.canContinue && <CutOffCard />}
      {(last?.stopReason === "revision_limit" || last?.stopReason === "assembly_limit") && (
        <RevisionLimitCard key={last.turnId} turn={last} />
      )}
      {spendWarning !== null && (
        <p className="notice">
          This request has cost {money(spendWarning.cost)}
          {live ? " so far" : ""}, over your {money(spendWarning.limit)} warning.
          {live ? " Claude is still working; Stop ends it." : ""}
        </p>
      )}
      {retryError !== null && live === null && (
        <p className="notice retrynote" role="status">
          {retryError}
        </p>
      )}
    </div>
  );
}
