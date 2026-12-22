/**
 * The cards that show a run while it goes on (at the end of the chat, and on the stage while there is no map yet), its
 * Stop button, and the polite announcer for run start and end. The words are activity.ts's.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { Mark } from "../../ui/Icon";
import { useChat } from "../../stores/chat";
import { useProject, type VersionRow } from "../../stores/project";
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

/** A playful line that gives way softly to the next: the old one fades out, then the new one in, in the same place. */
function PlayfulLine({ line }: { line: string }) {
  const [shown, setShown] = useState<{ line: string; before: string | null }>({ line, before: null });
  if (shown.line !== line) setShown({ line, before: shown.line });
  return (
    <span className="playful" aria-hidden="true">
      {shown.before !== null && (
        <span key={shown.before} className="playful__out">
          {shown.before}
        </span>
      )}
      <span key={shown.line} className="playful__in">
        {shown.line}
      </span>
    </span>
  );
}

/** What the playful lines stand for: they are for the eye, a screen reader gets this instead. */
const THINKING = "Claude is thinking";

/** The card's main line. */
function RunTitle({ run }: { run: RunView }) {
  if (run.turn === null) return run.title;
  return (
    <>
      <span className="sr-only">{THINKING}</span>
      <PlayfulLine line={run.title} />
    </>
  );
}

/** The labyrinth: it breathes while something goes on, and while Claude thinks it rearranges itself line by line. */
function RunMark({ run, size }: { run: RunView; size: number }) {
  // (two marks, not one that changes: it would spin all its turns back when the thought ends)
  return run.turn === null ? (
    <Mark key="still" size={size} className="working__mark" />
  ) : (
    <Mark key="turning" size={size} turn={run.turn} />
  );
}

export function WorkingCard() {
  const run = useRunView();
  if (run === null) return null;
  return (
    <div className="working">
      <RunMark run={run} size={22} />
      <div className="working__title">
        <RunTitle run={run} />
      </div>
      <span className="working__time" aria-label={`Running for ${run.elapsed}`}>
        {run.elapsed}
      </span>
      <StopButton className="btn btn--sm" />
      <div className="working__step" title={run.line}>
        {run.line}
      </div>
      {run.quiet !== null && <div className="working__quiet">{run.quiet}</div>}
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
      <RunMark run={run} size={44} />
      <h2 className="empty__title">
        <RunTitle run={run} />
      </h2>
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

/**
 * Says "working" when a run starts, "Claude is thinking" at its first thought, and how it ended when it stops. Always
 * mounted, so the region exists first.
 */
export function RunAnnouncer() {
  const phase = useRunPhase();
  const thinking = useChat((s) => s.live?.doing.kind === "thinking");
  const last = useChat((s) => s.last);
  const head = useProject((s) => s.snap?.head ?? 0);
  const [text, setText] = useState("");
  const wasBusy = useRef(false);
  const saidThinking = useRef(false);
  useEffect(() => {
    const busy = phase !== "idle";
    if (busy && !wasBusy.current) {
      saidThinking.current = false;
      setText(runAnnouncement(phase, null, head, true));
    } else if (!busy && wasBusy.current) setText(runAnnouncement("idle", last, head, true));
    wasBusy.current = busy;
  }, [phase, last, head]);
  useEffect(() => {
    if (!thinking || saidThinking.current) return;
    saidThinking.current = true;
    setText(`${THINKING}.`);
  }, [thinking]);
  return (
    <>
      <span className="sr-only" role="status" aria-live="polite">
        {text}
      </span>
      <VersionAnnouncer />
    </>
  );
}

/** One short line for each version Claude makes, as it is made: a list that grows, so two at once are both heard. */
function VersionAnnouncer() {
  const [made, setMade] = useState<VersionRow[]>([]);
  useEffect(
    () =>
      useProject.subscribe(({ snap }, { snap: before }) => {
        if (snap === before) return;
        if (snap?.projectId !== before?.projectId) {
          // another map: its versions are not news
          setMade([]);
          return;
        }
        const last = Math.max(0, ...(before?.versions ?? []).map((v) => v.number));
        const fresh = (snap?.versions ?? []).filter((v) => v.author === "ai" && v.number > last);
        if (fresh.length > 0) setMade((said) => [...said, ...fresh].slice(-20));
      }),
    [],
  );
  return (
    <div className="sr-only" aria-live="polite" aria-relevant="additions">
      {made.map((v) => (
        <p key={v.number}>
          Version {v.number}: {v.summary}.
        </p>
      ))}
    </div>
  );
}
