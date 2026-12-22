/**
 * The queue above the composer: the messages the GM sent while Claude was working, in the order they will go. Each
 * can be edited, moved and removed until it is sent. When a reply did not end cleanly the queue pauses: the tray says
 * why and stays that way, through later replies too, until the GM resumes the queue or clears it.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { errorMessage } from "../../bridge/client";
import { useApp } from "../../stores/app";
import { isBusy, useChat } from "../../stores/chat";
import { QUEUE_LIMIT, type ComposerRef, type QueueWait, type QueuedMessage } from "../../stores/queue";

/** What "Send now" does to the reply that runs, said on its buttons (nothing is asked first). */
export const KEPT = "Saved versions stay. A change Claude is still writing is not saved.";
/** On the button and the row of the message that is going. */
export const SENDING = "Sending…";

/**
 * Why the queue paused. The pause outlasts the reply that caused it, so each reason says what happened then
 * ("a reply"), not what the last reply did.
 */
const WAIT_REASON: Record<QueueWait, string> = {
  stopped: "You stopped a reply.",
  failed: "A reply failed.",
  limit: "Claude reached the changes-per-message limit.",
  question: "Claude asked you a question.",
  cut_short: "A reply was cut short.",
  declined: "Claude declined a message.",
  send_failed: "The next message couldn't be sent.",
};

/** The paused queue's sentence: why, and that only Resume moves it on. */
export function pausedText(wait: QueueWait, detail: string | null = null): string {
  if (wait === "send_failed")
    return `${WAIT_REASON[wait]}${detail !== null ? ` ${detail}` : ""} Resume to try again.`;
  if (wait === "question")
    return `${WAIT_REASON[wait]} Nothing more is sent until you resume; if you resume before answering, Claude uses its defaults.`;
  return `${WAIT_REASON[wait]} Nothing more is sent until you resume.`;
}

export function queuedCount(n: number): string {
  return n === 1 ? "1 message queued" : `${String(n)} messages queued`;
}

export interface QueueStatus {
  /** The queue will not move by itself: the GM has to act. */
  paused: boolean;
  title: string;
  text: string;
}

/** The tray's heading and the sentence under it, for every state the queue can be in. */
export function queueStatus(a: {
  count: number;
  running: boolean;
  wait: QueueWait | null;
  detail: string | null;
  editingFirst: boolean;
}): QueueStatus {
  // paused comes first: it holds while a reply is running too
  if (a.wait !== null)
    return {
      paused: true,
      title: "Queue paused",
      text: pausedText(a.wait, a.detail),
    };
  if (a.running)
    return {
      paused: false,
      title: queuedCount(a.count),
      text: a.count === 1 ? "It sends when this reply finishes." : "One sends after each reply finishes.",
    };
  if (a.editingFirst)
    return {
      paused: false,
      title: queuedCount(a.count),
      text: "The first one sends when you finish editing it.",
    };
  return { paused: false, title: queuedCount(a.count), text: "Sending the next one…" };
}

type Tool = "up" | "down" | "edit" | "remove";

/**
 * The edit box of one queued message. What is typed and which references are kept live in the chat store
 * (`queueEdit`), which holds the rules: one edit at a time, opening another saves this one, and so does collapsing the
 * chat. Text and references are applied together on Save and dropped together on Cancel.
 */
function QueueEdit({
  n,
  text,
  refs,
  onDone,
}: {
  n: number;
  text: string;
  refs: ComposerRef[];
  /** true: save; false: cancel, nothing changes. */
  onDone: (save: boolean) => void;
}) {
  const setText = (t: string): void => {
    useChat.getState().changeQueueEdit({ text: t });
  };
  const setRefs = (r: ComposerRef[]): void => {
    useChat.getState().changeQueueEdit({ refs: r });
  };
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  // the edit box grows with its text, up to six lines
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${String(Math.min(el.scrollHeight + 2, 22 * 6 + 18))}px`;
  }, [text]);
  return (
    <>
      {refs.length > 0 && (
        <div className="qitem__refs" aria-label={`References on queued message ${String(n)}`}>
          {refs.map((r) => (
            <span key={r.id} className="ref">
              {r.key !== undefined && <span className="badge">{r.key}</span>}
              {r.label}
              <button
                className="ref__x"
                aria-label={`Remove reference to ${r.label}`}
                onClick={() => {
                  setRefs(refs.filter((x) => x.id !== r.id));
                  box.current?.focus();
                }}
              >
                <Icon name="x" size="xs" />
              </button>
            </span>
          ))}
        </div>
      )}
      <textarea
        ref={box}
        className="textarea qitem__edit"
        aria-label={`Edit queued message ${String(n)}`}
        rows={1}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onDone(true);
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onDone(false);
          }
        }}
      />
      <div className="qitem__editacts">
        <button
          className="btn btn--sm"
          onClick={() => {
            onDone(true);
          }}
        >
          Save
        </button>
        <button
          className="btn btn--sm btn--ghost"
          onClick={() => {
            onDone(false);
          }}
        >
          Cancel
        </button>
        <span className="qitem__edithint">Enter saves · Esc cancels</span>
      </div>
    </>
  );
}

function QueueRow({
  m,
  index,
  count,
  onFocusAfter,
}: {
  m: QueuedMessage;
  index: number;
  count: number;
  onFocusAfter: (id: string | null, tool: Tool) => void;
}) {
  const edit = useChat((s) => (s.queueEdit?.id === m.id ? s.queueEdit : null));
  const editing = edit !== null;
  const busy = useChat(isBusy);
  /** The id of the message that goes now, if one does. */
  const urgent = useChat((s) => s.urgent?.id ?? null);
  const n = index + 1;
  const chat = useChat.getState;

  const open = (): void => {
    chat().openQueueEdit(m.id);
  };
  const close = (save: boolean): void => {
    const emptied = save && (edit?.text.trim() ?? "") === "";
    onFocusAfter(emptied ? null : m.id, "edit");
    chat().closeQueueEdit(save);
  };
  const move = (delta: -1 | 1): void => {
    const to = index + delta;
    if (to < 0 || to >= count) return;
    chat().moveQueued(m.id, delta);
    // the button under the finger may now be at an end and disabled: keep focus on one that still works
    onFocusAfter(m.id, delta === -1 ? (to === 0 ? "down" : "up") : to === count - 1 ? "up" : "down");
  };

  return (
    <li
      className={`qitem${index === 0 ? " qitem--next" : ""}`}
      data-queue-id={m.id}
      onKeyDown={(e) => {
        if (!e.altKey || editing) return;
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          move(e.key === "ArrowUp" ? -1 : 1);
        }
      }}
    >
      <span className="qitem__n" aria-hidden="true">
        {n}
      </span>
      <div className="qitem__body">
        {edit !== null ? (
          <QueueEdit n={n} text={edit.text} refs={edit.refs} onDone={close} />
        ) : (
          <>
            {m.refs.length > 0 && (
              <div className="qitem__refs" aria-label={`References on queued message ${String(n)}`}>
                {m.refs.map((r) => (
                  <span key={r.id} className="ref">
                    {r.key !== undefined && <span className="badge">{r.key}</span>}
                    {r.label}
                  </span>
                ))}
              </div>
            )}
            <p className="qitem__text" title={m.text}>
              {m.text}
            </p>
          </>
        )}
      </div>
      {urgent === m.id && <span className="qitem__sending">{SENDING}</span>}
      {!editing && urgent !== m.id && (
        <div className="qitem__tools">
          <button
            className="iconbtn iconbtn--sm"
            aria-label={`Send queued message ${String(n)} now`}
            title={busy ? `Stop this reply and send this message now. ${KEPT}` : "Send this message now"}
            disabled={urgent !== null}
            onClick={() => {
              void chat().sendNow(m.id);
              // (this row goes away with its message)
              chat().focusComposer();
            }}
          >
            <Icon name="send" size="sm" />
          </button>
          {count > 1 && (
            <>
              <button
                className="iconbtn iconbtn--sm"
                data-tool="up"
                aria-label={`Move queued message ${String(n)} earlier`}
                title="Move earlier (Alt+Up)"
                disabled={index === 0}
                onClick={() => {
                  move(-1);
                }}
              >
                <Icon name="chevUp" size="sm" />
              </button>
              <button
                className="iconbtn iconbtn--sm"
                data-tool="down"
                aria-label={`Move queued message ${String(n)} later`}
                title="Move later (Alt+Down)"
                disabled={index === count - 1}
                onClick={() => {
                  move(1);
                }}
              >
                <Icon name="down" size="sm" />
              </button>
            </>
          )}
          <button
            className="iconbtn iconbtn--sm"
            data-tool="edit"
            aria-label={`Edit queued message ${String(n)}`}
            title="Edit"
            onClick={open}
          >
            <Icon name="edit" size="sm" />
          </button>
          <button
            className="iconbtn iconbtn--sm"
            data-tool="remove"
            aria-label={`Remove queued message ${String(n)}`}
            title="Remove from the queue"
            onClick={() => {
              onFocusAfter(null, "remove");
              chat().removeQueued(m.id);
            }}
          >
            <Icon name="x" size="sm" />
          </button>
        </div>
      )}
    </li>
  );
}

export function QueueTray() {
  const queue = useChat((s) => s.queue);
  const running = useChat(isBusy);
  const urgent = useChat((s) => s.urgent !== null);
  const wait = useChat((s) => s.queueWait);
  const detail = useChat((s) => s.queueWaitDetail);
  const editing = useChat((s) => s.queueEdit?.id ?? null);
  const list = useRef<HTMLOListElement>(null);
  /** Where keyboard focus goes once the list has re-rendered after a move, an edit or a removal. */
  const focusAfter = useRef<{ id: string | null; tool: Tool; index: number } | null>(null);

  useLayoutEffect(() => {
    const want = focusAfter.current;
    focusAfter.current = null;
    if (!want) return;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>("li[data-queue-id]") ?? [])];
    const row =
      want.id !== null
        ? rows.find((r) => r.dataset["queueId"] === want.id)
        : (rows[want.index] ?? rows[want.index - 1]);
    const target = row?.querySelector<HTMLButtonElement>(`[data-tool="${want.tool}"]:not(:disabled)`);
    if (target) target.focus();
    else if (rows.length === 0) useChat.getState().focusComposer();
  });

  if (queue.length === 0) return null;
  const status = queueStatus({
    count: queue.length,
    running,
    wait,
    detail,
    editingFirst: queue[0]?.id === editing,
  });
  const resume = (): void => {
    useChat
      .getState()
      .resumeQueue()
      .catch((e: unknown) => {
        useApp.getState().toast({ lead: "Couldn't send.", body: errorMessage(e), tone: "error" });
      });
  };

  return (
    <section className={`queue${status.paused ? " queue--paused" : ""}`} aria-label="Queued messages">
      <div className="queue__h">
        <div className="queue__status">
          <span className="queue__title">
            {status.paused && <Icon name="warn" size="sm" />}
            {status.title}
          </span>
          {queue.length >= QUEUE_LIMIT && (
            <span className="queue__text queue__text--full">The queue is full.</span>
          )}
          <span className="queue__text">{status.text}</span>
        </div>
        <div className="queue__acts">
          {status.paused && (
            <button
              className="btn btn--sm"
              title={
                running
                  ? "Lift the pause: the first queued message goes when this reply finishes"
                  : "Lift the pause and send the first queued message now"
              }
              onClick={resume}
            >
              <Icon name="play" size="sm" />
              Resume queue
            </button>
          )}
          <button
            className="btn btn--sm btn--ghost"
            title="Remove every queued message"
            disabled={urgent}
            onClick={() => {
              useChat.getState().clearQueue();
              useChat.getState().focusComposer();
            }}
          >
            Clear queue
          </button>
        </div>
      </div>
      <ol ref={list} className="queue__list">
        {queue.map((m, i) => (
          <QueueRow
            key={m.id}
            m={m}
            index={i}
            count={queue.length}
            onFocusAfter={(id, tool) => {
              focusAfter.current = { id, tool, index: i };
            }}
          />
        ))}
      </ol>
    </section>
  );
}

/**
 * Says what happened to the queue to a screen reader: a message added, one sent or removed, the queue pausing and why,
 * and "Send now" on its way. Always mounted, so the live region exists before its first message.
 */
export function QueueAnnouncer() {
  const count = useChat((s) => s.queue.length);
  const wait = useChat((s) => s.queueWait);
  const urgent = useChat((s) => s.urgent !== null);
  const [text, setText] = useState("");
  const prev = useRef({ count, wait, urgent });
  useEffect(() => {
    const was = prev.current;
    prev.current = { count, wait, urgent };
    if (urgent && !was.urgent) setText("Sending your message now.");
    else if (wait !== null && wait !== was.wait && count > 0) setText(`Queue paused. ${pausedText(wait)}`);
    else if (wait === null && was.wait !== null && count > 0) setText("Queue resumed.");
    else if (count > was.count) setText(`Added to the queue. ${queuedCount(count)}.`);
    else if (count < was.count) setText(count === 0 ? "The queue is empty." : `${queuedCount(count)}.`);
  }, [count, wait, urgent]);
  return (
    <span className="sr-only" role="status" aria-live="polite">
      {text}
    </span>
  );
}
