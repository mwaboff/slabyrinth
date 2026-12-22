/** Composer (UX §5.7) with reference chips and the model & effort pill + popover (§5.8). */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { useDismiss } from "../../ui/dismiss";
import { useChat } from "../../stores/chat";
import { DRAFT, QUEUE_LIMIT, unsentText } from "../../stores/queue";
import { phaseOf, useProject } from "../../stores/project";
import { EFFORT_LABEL, shortModelName, useSettings } from "../../stores/settings";
import { useApp } from "../../stores/app";
import { call, errorMessage } from "../../bridge/client";
import { EffortControl, ModelList, capsOf, snapEffort } from "./ModelControls";
import { findRoomByKey } from "../stage/selectRoom";
import { KEPT, QueueAnnouncer, QueueTray, SENDING } from "./QueueTray";
import { MeasuringLine } from "./MeasuringLine";
import { StopButton } from "./WorkingCard";
import { useRunPhase } from "./activity";
import type { EffortLevel } from "../../../main/agent/provider/types";

function ModelPopover({
  onClose,
  anchor,
}: {
  onClose: () => void;
  anchor: React.RefObject<HTMLButtonElement | null>;
}) {
  const models = useSettings((s) => s.models);
  const providers = useSettings((s) => s.providers);
  const smart = useSettings((s) => s.settings?.smartEffort ?? true);
  const sel = useChat((s) => s.selection);
  const changeSelection = useChat((s) => s.changeSelection);
  const changeEffort = useChat((s) => s.changeEffort);
  const busy = useChat((s) => s.live !== null);
  const [snapped, setSnapped] = useState<EffortLevel | null>(null);
  /** What the switch just made means for the conversation, every point of it. */
  const [switchNotes, setSwitchNotes] = useState<readonly string[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(true, [ref, anchor], onClose, anchor);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('.mrow[aria-checked="true"]')?.focus();
  }, []);
  if (!sel) return null;
  const provider = providers.find((p) => p.id === sel.providerId);
  const caps = capsOf(provider);
  const model = models.find((m) => m.modelId === sel.modelId);
  const pick = async (m: (typeof models)[number]): Promise<void> => {
    if (busy) return;
    const s = snapEffort(m, sel.effort);
    setSnapped(s.snapped ? sel.effort : null);
    const next = { providerId: m.providerId, modelId: m.modelId, effort: s.effort };
    try {
      // (before the first reply there is nothing a switch could lose)
      const matters =
        m.modelId !== sel.modelId && useChat.getState().items.some((i) => i.type === "assistant");
      const impact = matters ? await call("chat:previewSwitch", { selection: next }) : null;
      setSwitchNotes(impact?.messages ?? []);
      await changeSelection(next);
    } catch (e) {
      useApp.getState().toast({ lead: "Couldn't switch model.", body: errorMessage(e), tone: "error" });
    }
  };
  return (
    <div
      ref={ref}
      className="popover modelpop"
      role="dialog"
      aria-label="Model and effort for your next message"
    >
      <h4 className="eyebrow modelpop__h">Model</h4>
      <ModelList models={models} value={sel.modelId} caps={caps} onPick={(m) => void pick(m)} />
      {switchNotes.map((note) => (
        <p key={note} className="modelpop__note">
          {note}
        </p>
      ))}
      {model?.effort.supported === true && (
        <div className="modelpop__effort">
          <div className="modelpop__effh">
            <h4 className="eyebrow">Effort</h4>
            <span>How hard Claude thinks before answering</span>
          </div>
          <EffortControl
            model={model}
            value={sel.effort}
            snappedFrom={snapped}
            onChange={(e) => {
              setSnapped(null);
              if (!busy) void changeEffort(e);
            }}
          />
        </div>
      )}
      {smart && model?.effort.supported === true && (
        <p className="modelpop__smart">
          Smart effort is on: chat-only replies use {EFFORT_LABEL.medium} to save cost.{" "}
          <button
            className="btn btn--link"
            onClick={() => {
              onClose();
              useApp.getState().openSettings("ai");
            }}
          >
            Defaults in Settings
          </button>
        </p>
      )}
      {busy && <p className="modelpop__note">Changes apply once the current reply finishes.</p>}
    </div>
  );
}

const PLACEHOLDER = {
  brief: "Describe the map you want…",
  plan: "Ask for changes — click a room to point at it…",
  build: "Ask for changes (you'll re-approve and rebuild)…",
};
/** While Claude is working the composer stays open: what is sent now waits its turn in the queue. */
const PLACEHOLDER_BUSY = "Write the next message. Enter queues it…";

/**
 * Keeps the project's saved draft in step with everything written and not sent: the queued messages first, then the
 * composer text. Closing the project or the app keeps the words (they come back in the message box) and sends none.
 * Mounted with the chat pane, collapsed or not, so a queue that empties while the pane is a rail is saved too.
 */
export function useSaveUnsent(): void {
  const draft = useChat((s) => s.draft);
  const refs = useChat((s) => s.refs);
  const queue = useChat((s) => s.queue);
  const saveUi = useProject((s) => s.saveUi);
  useEffect(() => {
    saveUi({
      composerDraft: {
        text: unsentText(queue, draft),
        references: refs.map((r) => ({
          type: r.type === "room" ? "room" : r.type,
          id: r.id,
          levelId: r.levelId,
        })),
      },
    });
  }, [draft, refs, queue, saveUi]);
}

export function Composer() {
  const snap = useProject((s) => s.snap);
  const draft = useChat((s) => s.draft);
  const setDraft = useChat((s) => s.setDraft);
  const refs = useChat((s) => s.refs);
  const addRef = useChat((s) => s.addRef);
  const removeRef = useChat((s) => s.removeRef);
  // A turn is running (or one is on its way): what the GM sends now waits in the queue.
  const busy = useRunPhase() !== "idle";
  const sel = useChat((s) => s.selection);
  const answers = useChat((s) => s.answers);
  const focusTick = useChat((s) => s.focusTick);
  const focusComposer = useChat((s) => s.focusComposer);
  const send = useChat((s) => s.send);
  const stop = useChat((s) => s.stop);
  const queue = useChat((s) => s.queue);
  const models = useSettings((s) => s.models);
  const hasKey = useSettings((s) => s.secrets[sel?.providerId ?? "anthropic"]?.hasKey ?? true);
  const [popOpen, setPopOpen] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const pill = useRef<HTMLButtonElement>(null);
  const phase = phaseOf(snap);

  useEffect(() => {
    if (focusTick > 0) ta.current?.focus();
  }, [focusTick]);
  useEffect(() => {
    const open = (): void => {
      setPopOpen(true);
    };
    window.addEventListener("slab:model", open);
    return () => {
      window.removeEventListener("slab:model", open);
    };
  }, []);
  // grow to 8 lines, then scroll
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 23 * 8 + 4)}px`;
  }, [draft]);

  const model = models.find((m) => m.modelId === sel?.modelId);
  const effortShown = model?.effort.supported === true && sel?.effort !== null && sel?.effort !== undefined;
  const picked = Object.keys(answers).length > 0;
  const queueFull = queue.length >= QUEUE_LIMIT;
  const urgent = useChat((s) => s.urgent?.id ?? null);
  /** "Send now" was pressed: the box keeps the words until they are through. */
  const going = urgent === DRAFT;
  const canSendNow = busy && hasKey && draft.trim() !== "" && urgent === null;
  const canQueue = busy && hasKey && draft.trim() !== "" && !queueFull && !going;
  const canSend = !busy && hasKey && (draft.trim() !== "" || picked);

  const doSendNow = (): void => {
    if (canSendNow) void useChat.getState().sendNow();
  };

  const doSend = async (): Promise<void> => {
    if (busy ? !canQueue : !canSend) return;
    if (busy) {
      useChat.getState().enqueueDraft();
      return;
    }
    try {
      await send();
    } catch (e) {
      useApp.getState().toast({ lead: "Couldn't send.", body: errorMessage(e), tone: "error" });
    }
  };

  const onChange = (v: string): void => {
    // "#4 " becomes the chip for room 4 (UX §5.7)
    const m = /(^|\s)#([A-Za-z]?\d{1,3})\s$/.exec(v);
    if (m) {
      const r = findRoomByKey(m[2] ?? "");
      if (r) {
        addRef({ type: "room", id: r.areaId, levelId: r.levelId, label: r.name, key: m[2] ?? "" });
        setDraft(v.slice(0, v.length - (m[0].length - (m[1] ?? "").length)));
        return;
      }
    }
    setDraft(v);
  };

  return (
    <div className="composer">
      {popOpen && (
        <ModelPopover
          anchor={pill}
          onClose={() => {
            setPopOpen(false);
          }}
        />
      )}
      <MeasuringLine />
      <QueueAnnouncer />
      <QueueTray />
      <div className={`cbox${!hasKey ? " cbox--disabled" : ""}`}>
        {refs.length > 0 && (
          <div className="crefs" aria-label="References">
            {refs.map((r) => (
              <span key={r.id} className="ref">
                {r.key !== undefined && <span className="badge">{r.key}</span>}
                {r.label}
                <button
                  className="ref__x"
                  aria-label={`Remove reference to ${r.label}`}
                  onClick={() => {
                    removeRef(r.id);
                  }}
                >
                  <Icon name="x" size="xs" />
                </button>
              </span>
            ))}
          </div>
        )}
        <label className="sr-only" htmlFor="composer-text">
          Message Slabyrinth
        </label>
        <textarea
          id="composer-text"
          ref={ta}
          className="ctext"
          rows={2}
          value={draft}
          disabled={!hasKey}
          readOnly={going}
          placeholder={
            !hasKey ? "Add your API key to start chatting." : busy ? PLACEHOLDER_BUSY : PLACEHOLDER[phase]
          }
          onChange={(e) => {
            onChange(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (busy && (e.ctrlKey || e.metaKey)) doSendNow();
              else void doSend();
            } else if (e.key === "Escape" && busy) {
              e.preventDefault();
              void stop();
            } else if (e.key === "Backspace" && draft === "" && refs.length > 0) {
              const lastRef = refs.at(-1);
              if (lastRef) removeRef(lastRef.id);
            } else if (e.key === "ArrowUp" && draft === "" && queue.length > 0) {
              // Up in an empty box opens the last queued message, the one just written
              e.preventDefault();
              const lastQueued = queue.at(-1);
              if (lastQueued) useChat.getState().openQueueEdit(lastQueued.id);
            }
          }}
        />
        <div className="cfoot">
          {sel && (
            <button
              ref={pill}
              className={`pill${model === undefined ? " pill--warn" : ""}`}
              aria-haspopup="dialog"
              aria-expanded={popOpen}
              title="Model and effort for your next message (Ctrl+M)"
              onClick={() => {
                setPopOpen(!popOpen);
              }}
            >
              <span className="pill__diamond" aria-hidden="true" />
              {shortModelName(sel.modelId, models)}
              {effortShown && <span className="pill__eff">· {EFFORT_LABEL[sel.effort ?? ""]}</span>}
              <Icon name="down" size="xs" />
            </button>
          )}
          {busy && queueFull ? (
            <span className="hint hint--warn" title="Remove a queued message, or wait for one to be sent.">
              The queue is full.
            </span>
          ) : (
            <span className="hint" />
          )}
          {busy && (
            <StopButton className="send send--stop" label="Stop (Esc)">
              <Icon name="stop" />
              <span className="send__label">Stop</span>
            </StopButton>
          )}
          {busy && (
            <button
              className="send send--now"
              aria-label="Send now (Ctrl+Enter)"
              title={`Stop this reply and send your message now (Ctrl+Enter). ${KEPT}`}
              disabled={!canSendNow}
              onClick={() => {
                doSendNow();
                focusComposer();
              }}
            >
              <Icon name="send" />
              <span className="send__label">{going ? SENDING : "Send now"}</span>
            </button>
          )}
          {busy ? (
            <button
              className="send send--queue"
              aria-label="Add to queue (Enter)"
              title={
                queueFull
                  ? "The queue is full"
                  : "Add this message to the queue (Enter). It is sent when the reply finishes."
              }
              disabled={!canQueue}
              onClick={() => void doSend()}
            >
              <Icon name="plus" />
              <span className="send__label">Queue</span>
            </button>
          ) : (
            <button
              className="send"
              aria-label="Send (Enter)"
              title="Send (Enter)"
              disabled={!canSend}
              onClick={() => void doSend()}
            >
              <Icon name="send" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
