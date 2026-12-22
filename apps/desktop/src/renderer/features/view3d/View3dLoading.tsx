/**
 * How the 3D tab says that a scene is on its way, or is not to be had: a card in the middle while nothing is drawn yet
 * (LoadingCard, ProblemCard), and a strip over the map drawn while another version replaces it (NextStrip): that map
 * stays and can be used meanwhile. Both show the same four steps, never a count of pieces: the count is not known
 * before the pieces are placed.
 */
import type { ReactNode } from "react";
import { Icon } from "../../ui/Icon";
import { MazeLoader } from "../../ui/MazeLoader";
import type { NextScene, SceneFailure } from "./engine/engine";
import type { SceneProgress } from "./sceneSource";
import { errorText } from "./View3dCanvas";

/** What a load does, in order: the layout's three steps (shared/view3dScene.ts), then the first picture. */
const STEPS = [
  "Working out the rooms and walls…",
  "Placing the pieces…",
  "Fetching their shapes…",
  "Drawing it…",
] as const;

/** The step a load is at (its layout says how many of its steps are done). */
export function stepOf(p: SceneProgress | null): number {
  if (p === null) return 0;
  // (detail is the game's shapes being read for a scene already laid out)
  if (p.stage === "detail") return STEPS.length - 1;
  return p.total <= 0 ? 0 : Math.min(STEPS.length - 1, Math.floor((p.done / p.total) * (STEPS.length - 1)));
}

function LoadSteps({ progress }: { progress: SceneProgress | null }) {
  const at = stepOf(progress);
  return (
    <>
      <span className="muted">{STEPS[at]}</span>
      <span
        className="v3steps"
        role="progressbar"
        aria-label="Building the 3D view"
        aria-valuemin={0}
        aria-valuemax={STEPS.length}
        aria-valuenow={at}
        aria-valuetext={STEPS[at]}
      >
        {STEPS.map((s, i) => (
          <i key={s} className={i < at ? "v3steps__done" : i === at ? "v3steps__now" : undefined} />
        ))}
      </span>
    </>
  );
}

function CentreCard({ wait, children }: { wait?: boolean; children: ReactNode }) {
  return (
    <div className={`v3centre${wait === true ? " v3centre--wait" : ""}`}>
      <div className="v3centre__card" role={wait === true ? "status" : "alert"}>
        {children}
      </div>
    </div>
  );
}

/** The first scene is on its way: nothing to look at yet. */
export function LoadingCard({
  version,
  progress,
  onStop,
}: {
  version: number;
  progress: SceneProgress | null;
  onStop: () => void;
}) {
  return (
    <CentreCard wait>
      <MazeLoader size={64} />
      <span className="v3centre__t">Building the 3D view of v{version}</span>
      <LoadSteps progress={progress} />
      <button className="btn btn--sm" onClick={onStop}>
        Stop
      </button>
    </CentreCard>
  );
}

/** What the program itself said about a failure ("worker exited with code 1"): for a report, not for the first read. */
function Details({ message }: { message: string }) {
  return (
    <details className="v3details">
      <summary>Details</summary>
      {message}
    </details>
  );
}

/** There is nothing to look at, and why. */
export function ProblemCard({ error, onRetry }: { error: SceneFailure; onRetry: () => void }) {
  const stopped = error.sourceCode === "cancelled";
  const failed = error.sourceCode === "failed";
  return (
    <CentreCard>
      {stopped ? (
        <span className="v3centre__t">3D view stopped</span>
      ) : failed ? (
        <>
          <span className="v3centre__t">The 3D view couldn&apos;t be loaded</span>
          <span>Your map is fine, and you can still build it.</span>
        </>
      ) : (
        <span>{errorText(error)}</span>
      )}
      {error.sourceCode !== "no-plan" && (
        <button className="btn btn--sm" onClick={onRetry}>
          <Icon name="retry" size="sm" />
          {stopped ? "Load it again" : "Try again"}
        </button>
      )}
      {failed && <Details message={error.message} />}
    </CentreCard>
  );
}

/** Another version (or, `version` being the one shown, its other colours) asked for while `shown` is on screen. */
export function NextStrip({
  next,
  version,
  shown,
  onStop,
  onRetry,
}: {
  next: NextScene;
  version: number;
  shown: number;
  onStop: () => void;
  onRetry: () => void;
}) {
  if (next.kind === "loading")
    return (
      <li className="v3notes__item v3next v3next--wait">
        <MazeLoader size={36} />
        <span className="v3next__txt">
          <span className="v3next__t">Building the 3D view of v{version}</span>
          <LoadSteps progress={next.progress} />
        </span>
        <button className="btn btn--sm" onClick={onStop}>
          Stop
        </button>
      </li>
    );
  const stopped = next.error.sourceCode === "cancelled";
  const colours = version === shown;
  const title = colours
    ? stopped
      ? "Stopped changing the colours"
      : "The colours couldn't be changed"
    : stopped
      ? `Stopped loading v${String(version)}`
      : `v${String(version)} couldn't be loaded in 3D`;
  return (
    <li className="v3notes__item v3next">
      <Icon name={stopped ? "info" : "warn"} size="sm" className="v3notes__icon" />
      <span className="v3next__txt">
        <span className="v3next__t">{title}</span>
        {!colours && <span>This is still v{shown}.</span>}
        {!stopped && <Details message={next.error.message} />}
      </span>
      <button className="btn btn--sm" onClick={onRetry}>
        {stopped && !colours ? `Load v${String(version)}` : "Try again"}
      </button>
    </li>
  );
}
