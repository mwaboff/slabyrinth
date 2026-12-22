/** Chat pane (UX §5): pinned brief card, thread, composer. Collapses to a 56px rail (Ctrl+\). */
import "./chat.css";
import { Icon, Mark } from "../../ui/Icon";
import { useApp } from "../../stores/app";
import { useChat } from "../../stores/chat";
import { useRunPhase } from "./activity";
import { BriefCard } from "./BriefCard";
import { Thread } from "./Thread";
import { Composer, useSaveUnsent } from "./Composer";
import { QueueAnnouncer, queuedCount } from "./QueueTray";
import { RunAnnouncer } from "./WorkingCard";
import { MeasuringLine } from "./MeasuringLine";

export function ChatPane() {
  const collapsed = useApp((s) => s.chatCollapsed);
  const toggle = useApp((s) => s.toggleChat);
  const busy = useRunPhase() !== "idle";
  const queued = useChat((s) => s.queue.length);
  const paused = useChat((s) => s.queueWait !== null);
  useSaveUnsent();
  if (collapsed)
    return (
      <aside className="chat chat--rail" aria-label="Chat (collapsed)">
        <button
          className="iconbtn"
          aria-label="Show chat (/ or Ctrl+\)"
          title="Show chat (/)"
          onClick={() => {
            toggle(true);
          }}
        >
          <Icon name="right" />
        </button>
        <Mark size={22} />
        {busy && <span className="spinner" aria-label="Slabyrinth is working" />}
        {queued > 0 && (
          <button
            className={`railq${paused ? " railq--paused" : ""}`}
            aria-label={`${queuedCount(queued)}${paused ? ", paused" : ""}. Show chat`}
            title={`${queuedCount(queued)}${paused ? " (paused)" : ""}`}
            onClick={() => {
              toggle(true);
            }}
          >
            {queued}
          </button>
        )}
        <RunAnnouncer />
        <QueueAnnouncer />
        <MeasuringLine quiet />
      </aside>
    );
  return (
    <aside className="chat" aria-label="Chat">
      <RunAnnouncer />
      <BriefCard />
      <Thread />
      <Composer />
    </aside>
  );
}
