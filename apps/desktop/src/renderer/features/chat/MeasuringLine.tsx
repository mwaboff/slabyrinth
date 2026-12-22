/**
 * The chat's quiet line while the app measures TaleSpire's pieces in the background (after a game update, or once on a
 * new PC). It sits on the composer's top rule, over space that is padding on both sides, so nothing in the chat moves
 * when it comes and goes; it takes no focus, and screen readers hear only that the pass started and ended, not each
 * step.
 */
import { useEffect, useRef, useState } from "react";
import { usePieces } from "../../stores/pieces";
import { measuringLine } from "./measuring";

const STARTED =
  "Measuring TaleSpire's pieces for Claude's piece search. This happens once after each game update; turning 3D off in Settings stops it.";
const ENDED = "Measuring TaleSpire's pieces ended.";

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
  const line = measuringLine(usePieces((s) => s.info));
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
