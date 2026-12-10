/**
 * The chat's quiet line while the app measures TaleSpire's pieces in the background (the pass a chat turn's piece
 * search starts). Main pushes `meshes:status` at each step; the line re-reads `meshes:info` for main's sentence, once
 * per burst of pushes (never more often than they arrive) and never two reads at once. It sits on the composer's top
 * rule, over space that is padding on both sides, so nothing in the chat moves when it comes and goes; it takes no
 * focus, and screen readers hear only that the pass started and ended, not each step.
 */
import { useEffect, useRef, useState } from "react";
import { on, tryCall } from "../../bridge/client";
import { measuringLine, sameLine, type MeasuringLine as Line } from "./measuring";

/** Pushes this close together are one read of `meshes:info`. */
export const MEASURING_COALESCE_MS = 250;

const STARTED =
  "Measuring TaleSpire's pieces for Claude's piece search. This happens once after each game update; turning 3D off in Settings stops it.";
const ENDED = "Measuring TaleSpire's pieces ended.";

/** Main's measuring line, kept up to date from `meshes:status` pushes (null when no pass runs). */
export function useMeasuringLine(): Line | null {
  const [line, setLine] = useState<Line | null>(null);
  useEffect(() => {
    let alive = true;
    let reading = false;
    let again = false;
    // read through a function: `again` changes while a read waits, which flow narrowing can't see
    const pending = (): boolean => again;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const read = async (): Promise<void> => {
      if (reading) {
        // a push during a read: one more read when it ends, for all of them
        again = true;
        return;
      }
      reading = true;
      try {
        do {
          again = false;
          let next: Line | null = null;
          try {
            const r = await tryCall("meshes:info", undefined);
            next = r.ok ? measuringLine(r.value) : null;
          } catch {
            next = null;
          }
          if (!alive) return;
          setLine((prev) => (sameLine(prev, next) ? prev : next));
        } while (pending());
      } finally {
        reading = false;
      }
    };
    const pushed = (): void => {
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        void read();
      }, MEASURING_COALESCE_MS);
    };
    const off = on("meshes:status", pushed);
    // a pass may already be running when the chat opens
    void read();
    return () => {
      alive = false;
      off();
      if (timer !== null) clearTimeout(timer);
    };
  }, []);
  return line;
}

/** The polite announcement: the pass's start and end only (nothing for the state found when the chat opens). */
function useAnnouncement(running: boolean): string {
  const [said, setSaid] = useState("");
  const was = useRef<boolean | null>(null);
  useEffect(() => {
    if (was.current !== null && was.current !== running) setSaid(running ? STARTED : ENDED);
    was.current = running;
  }, [running]);
  return said;
}

/**
 * The line on the composer's top rule and its announcer. `quiet`: the announcer only (the collapsed chat rail has no
 * room for words; the line shows again when the chat opens).
 */
export function MeasuringLine({ quiet = false }: { quiet?: boolean }) {
  const line = useMeasuringLine();
  const said = useAnnouncement(line !== null);
  return (
    <>
      <span className="sr-only" role="status" aria-live="polite">
        {said}
      </span>
      {line !== null && !quiet && (
        <div className="measuring" title={line.full} data-testid="measuring-line">
          <span className="measuring__dot" aria-hidden="true" />
          <span className="measuring__lead">{line.lead}</span>
          {line.rest.map((r) => (
            <span key={r} className="measuring__rest">
              {r}
            </span>
          ))}
        </div>
      )}
    </>
  );
}
