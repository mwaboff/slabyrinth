/**
 * The cards that show a run while it goes on (at the end of the chat, and on the stage while there is no map yet), its
 * Stop button, and the polite announcer for run start and end. The words are activity.ts's.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { Mark } from "../../ui/Icon";
import { useChat } from "../../stores/chat";
import { useProject } from "../../stores/project";
import { runAnnouncement, runView, useRunPhase, type RunView } from "./activity";

/** The run as it stands, once a second and whenever what it shows changes; null when nothing runs. */
function useRunView(): RunView | null {
  const running = useRunPhase() !== "idle";
  const head = useProject((s) => s.snap?.head ?? 0);
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      setTick(Date.now());
    }, 1000);
    return () => {
      clearInterval(t);
    };
  }, [running]);
  return useChat(useShallow((s) => runView(s, head, Math.max(tick, s.heardAt))));
}

/** Stops the run, wherever it is shown. Pressed, it is off until the turn has ended; the line says "Stopping…". */
export function StopButton({
  className,
  label,
  children = "Stop",
}: {
  className: string;
  label?: string;
  children?: ReactNode;
}) {
  const stop = useChat((s) => s.stop);
  const stopping = useChat((s) => s.stopping);
  return (
    <button
      className={className}
      aria-label={label}
      title="Stop (Esc)"
      disabled={stopping}
      onClick={() => void stop()}
    >
      {children}
    </button>
  );
}

export function WorkingCard() {
  const run = useRunView();
  if (run === null) return null;
  return (
    <div className="working">
      <Mark size={22} className="working__mark" />
      <div className="working__body">
        <div className="working__title">{run.title}</div>
        <div className="working__step" title={run.line}>
          {run.line}
        </div>
        {run.quiet !== null && <div className="working__quiet">{run.quiet}</div>}
      </div>
      <span className="working__time" aria-label={`Running for ${run.elapsed}`}>
        {run.elapsed}
      </span>
      <StopButton className="btn btn--sm" />
      <span className="working__bar runbar" aria-hidden="true" />
    </div>
  );
}

/** The same on the stage, where the first map will be. */
export function WorkingStage() {
  const run = useRunView();
  if (run === null) return null;
  return (
    <>
      <Mark size={44} className="working__mark" />
      <h2>{run.title}</h2>
      <p className="empty__p empty__now" title={run.line}>
        {run.line}
      </p>
      {run.quiet !== null && <p className="empty__quiet">{run.quiet}</p>}
      <div className="empty__bar runbar" aria-hidden="true" />
      <div className="empty__run">
        <span className="working__time" aria-label={`Running for ${run.elapsed}`}>
          {run.elapsed}
        </span>
        <StopButton className="btn" />
      </div>
    </>
  );
}

/** Says "working" when a run starts and how it ended when it stops. Always mounted, so the region exists first. */
export function RunAnnouncer() {
  const phase = useRunPhase();
  const status = useChat((s) => s.last?.status ?? null);
  const head = useProject((s) => s.snap?.head ?? 0);
  const [text, setText] = useState("");
  const wasBusy = useRef(false);
  useEffect(() => {
    const busy = phase !== "idle";
    if (busy && !wasBusy.current) setText(runAnnouncement(phase, null, head, true));
    else if (!busy && wasBusy.current)
      setText(runAnnouncement("idle", status === null ? null : { status }, head, true));
    wasBusy.current = busy;
  }, [phase, status, head]);
  return (
    <span className="sr-only" role="status" aria-live="polite">
      {text}
    </span>
  );
}
