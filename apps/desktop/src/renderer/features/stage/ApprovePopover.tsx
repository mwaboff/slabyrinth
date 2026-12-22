/**
 * The approve popover (UX §7.5): what the plan check found, and the ways on. A plan with problems can be fixed first
 * or approved as it is; one that can't be built can only be fixed. What is a problem is core's answer (`planCheck`),
 * the same main gives, and main has the last word: what it refuses is listed here, in its own words where the check
 * here did not find it.
 */
import { useEffect, useRef, useState } from "react";
import type { ProjectSnapshot } from "../../../shared/ipc";
import { useDismiss } from "../../ui/dismiss";
import { useBuild } from "../../stores/build";
import { useMap } from "../../stores/map";
import { roomCount, useProject } from "../../stores/project";
import { tryCall } from "../../bridge/client";
import { slabEstimate } from "../../lib/format";
import { counted, planCheck } from "../../lib/planCheck";
import { approve, openApprove } from "../../app/actions";
import { useRunPhase } from "../chat/activity";
import { IssueRows, askToFix, issueItems, type ListItem } from "./Issues";
import { issueWords } from "./issueWords";

export function ApprovePopover({
  version,
  anchor,
}: {
  version: number;
  anchor: React.RefObject<HTMLButtonElement | null>;
}) {
  const snap = useProject((s) => s.snap);
  const issues = useMap((s) => s.issues);
  const checked = useMap((s) => s.issuesOf === version);
  const ref = useRef<HTMLDivElement>(null);
  const [est, setEst] = useState<number | null>(null);
  const [refused, setRefused] = useState<{ messages: string[]; buildable: boolean } | null>(null);
  const close = (): void => {
    useMap.getState().setApprove(false);
  };
  useDismiss(true, [ref, anchor], close, anchor);
  useEffect(() => {
    void tryCall("compile:estimate", {}).then((r) => {
      if (r.ok) setEst(r.value.estimatedChunks);
    });
  }, []);
  const known = checked || refused !== null;
  // Enter takes the way the popover recommends
  useEffect(() => {
    const el = ref.current;
    (el?.querySelector<HTMLButtonElement>(".btn--primary") ?? el)?.focus();
  }, [known, refused]);
  if (!snap?.plan) return null;
  const plan = snap.plan;
  const check = planCheck(issues);
  const words = issueWords(plan);
  const problems: ListItem[] =
    refused !== null
      ? refused.messages.map((message, n) => ({
          key: `main-${String(n)}`,
          severity: "error",
          message: words(issues.find((i) => i.message === message) ?? { message }),
        }))
      : issueItems(plan, check.problems, "error", false);
  const warnings = issueItems(plan, check.warnings, "warning", false);
  const buildable = refused?.buildable ?? check.buildable;
  const blocked = known && problems.length > 0;
  const go = async (build: boolean, acceptProblems: boolean): Promise<void> => {
    const messages = await approve(version, build, acceptProblems);
    // (refused although the problems were accepted: it can't be built)
    if (messages !== null) setRefused({ messages, buildable: !acceptProblems });
  };
  const summary = (
    <p>
      {counted(plan.levels.length, "level")} · {counted(roomCount(plan), "room")} ·{" "}
      {est === null ? "estimating the slab size…" : slabEstimate(est)}.
    </p>
  );
  return (
    <div
      ref={ref}
      className="popover approvepop"
      data-over-map=""
      role="dialog"
      tabIndex={-1}
      aria-label={`Approve v${String(version)}`}
    >
      {!known ? (
        <>
          <h3>Approve v{version} for building?</h3>
          <p role="status">
            <span className="spinner" aria-hidden="true" /> Checking the plan…
          </p>
        </>
      ) : blocked ? (
        <>
          <h3>
            v{version} has {counted(problems.length, "problem")}
          </h3>
          <p>
            {buildable
              ? "The party can't get everywhere as drawn. Fix this first, or build it anyway if you meant it that way."
              : "This can't be built until it's fixed."}
          </p>
          <div className="approvepop__rows">
            <IssueRows items={problems} />
          </div>
          {warnings.length > 0 && (
            <details className="approvepop__more">
              <summary>{counted(warnings.length, "smaller note")}</summary>
              <div className="approvepop__rows approvepop__rows--more">
                <IssueRows items={warnings} />
              </div>
            </details>
          )}
        </>
      ) : (
        <>
          <h3>
            {warnings.length === 0
              ? `Approve v${String(version)} for building?`
              : `v${String(version)} is ready. ${counted(warnings.length, "thing")} to know.`}
          </h3>
          {summary}
          <p className="muted">You can still change the plan afterwards; you'll just approve and rebuild.</p>
          {warnings.length > 0 && (
            <div className="approvepop__rows">
              <IssueRows items={warnings} />
            </div>
          )}
        </>
      )}
      <div className="card-actions approvepop__acts">
        {blocked ? (
          <>
            <button
              className="btn btn--primary btn--sm"
              title="Put a message for Claude in the composer"
              onClick={() => {
                close();
                askToFix(plan, refused?.messages.map((message) => ({ message })) ?? check.problems);
              }}
            >
              Ask Claude to fix {problems.length === 1 ? "it" : "these"}
            </button>
            {buildable && (
              <button className="btn btn--warn btn--sm" onClick={() => void go(true, true)}>
                Approve anyway and build
              </button>
            )}
          </>
        ) : (
          <>
            <button
              className="btn btn--primary btn--sm"
              disabled={!known}
              onClick={() => void go(true, false)}
            >
              Approve & build
            </button>
            <button className="btn btn--sm" disabled={!known} onClick={() => void go(false, false)}>
              Approve only
            </button>
          </>
        )}
        <button className="btn btn--sm btn--ghost" onClick={close}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** "Approve vN & rebuild", for a plan that has moved on from its build: the same popover, unless vN is approved already. */
export function RebuildButton({ snap, primary = false }: { snap: ProjectSnapshot; primary?: boolean }) {
  const working = useRunPhase() !== "idle";
  const approved = snap.approvedVersion === snap.head;
  return (
    <button
      className={`btn btn--sm${primary ? " btn--primary" : ""}`}
      disabled={working}
      title={working ? "Available when the revision finishes" : undefined}
      onClick={() => {
        if (!approved) {
          openApprove();
          return;
        }
        useMap.getState().setTab("build");
        void useBuild.getState().run(snap.head);
      }}
    >
      {approved ? `Build v${String(snap.head)}` : `Approve v${String(snap.head)} & rebuild`}
    </button>
  );
}
