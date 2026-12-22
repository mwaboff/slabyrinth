/**
 * One version Claude made: what changed, what it took, and what to do with it. It is drawn the moment the version is
 * saved and stays the same card when the message it belongs to arrives (Thread.tsx), so whatever it shows is there from
 * the start or has its place kept.
 */
import { useEffect, useId, useState } from "react";
import type { PlanDiff } from "@slabyrinth/core";
import { tryCall } from "../../bridge/client";
import { duration, money } from "../../lib/format";
import { useChat } from "../../stores/chat";
import { useMap } from "../../stores/map";
import { useProject, type VersionRow } from "../../stores/project";
import { undo } from "../../app/actions";
import { Icon } from "../../ui/Icon";
import { withRefs } from "./RichText";
import { changesBeyondTitle, type VersionTook } from "./versions";

const diffCache = new Map<string, Promise<PlanDiff | null>>();
/** The changes between two versions; undefined while they are worked out, null when there is nothing to compare. */
function useDiff(from: number, to: number, projectId: string): PlanDiff | null | undefined {
  const key = `${projectId}:${from}:${to}`;
  const [d, setD] = useState<{ key: string; diff: PlanDiff | null } | null>(null);
  useEffect(() => {
    if (from <= 0) return;
    let p = diffCache.get(key);
    if (!p) {
      p = tryCall("plan:diff", { from, to }).then((r) => (r.ok ? r.value : null));
      diffCache.set(key, p);
    }
    let alive = true;
    void p.then((v) => {
      if (alive) setD({ key, diff: v });
    });
    return () => {
      alive = false;
    };
  }, [from, to, projectId, key]);
  if (from <= 0) return null;
  return d?.key === key ? d.diff : undefined;
}

function roomsText({ added, changed, removed }: PlanDiff["areas"]): string {
  if (added.length + changed.length + removed.length === 0) return "No rooms changed";
  return `${added.length} added · ${changed.length} changed · ${removed.length} removed`;
}

/** The rooms it touched, and what can be done with it. */
function VersionMore({ v }: { v: VersionRow }) {
  const snap = useProject((s) => s.snap);
  // (undo waits for Claude: main refuses it during a run)
  const busy = useChat((s) => s.live !== null || s.inFlight);
  const diff = useDiff(v.parentNumber, v.number, snap?.projectId ?? "");
  if (!snap) return null;
  const latest = snap.versions.at(-1)?.number === v.number && snap.head === v.number;
  const showOnMap = (): void => {
    const areaIds = diff ? [...diff.areas.added, ...diff.areas.changed] : [];
    const level = snap.plan?.levels.find((l) => l.areas.some((a) => areaIds.includes(a.id)));
    const m = useMap.getState();
    m.setTab("map");
    if (level) m.setLevel(level.id);
    m.pulseRooms(areaIds);
  };
  return (
    <>
      {diff !== null && (
        // (the line has its place before its numbers are there)
        <div className="upd__count">{diff ? roomsText(diff.areas) : "\u00a0"}</div>
      )}
      <div className="card-actions">
        <button className="btn btn--sm" onClick={showOnMap}>
          Show on map
        </button>
        {v.parentNumber > 0 && (
          <button
            className="btn btn--sm"
            onClick={() => {
              useMap.getState().setTab("map");
              useMap.getState().setCompare({ on: true, against: v.parentNumber });
            }}
          >
            <Icon name="compare" size="sm" />
            Compare with v{v.parentNumber}
          </button>
        )}
        {latest && !busy && v.parentNumber > 0 && (
          <button className="btn btn--sm btn--ghost" onClick={() => void undo()}>
            <Icon name="retry" size="sm" />
            Undo
          </button>
        )}
      </div>
    </>
  );
}

/** `arriving`: it was made just now (the card comes in softly, once). */
export function VersionCard({ v, took, arriving }: { v: VersionRow; took: VersionTook; arriving: boolean }) {
  const [fresh] = useState(arriving);
  const [open, setOpen] = useState(false);
  const more = useId();
  const changes = changesBeyondTitle(v);
  const line = changes.length === 0;
  const facts = [
    took.ms !== undefined ? duration(took.ms) : "",
    took.usd !== undefined ? money(took.usd) : "",
  ];
  return (
    <div className={`card upd${line ? " upd--line" : ""}${fresh ? " upd--new" : ""}`}>
      <div className="upd__h">
        <span className="vbadge">v{v.number}</span>
        <span className="upd__t">{withRefs(v.summary, `s${v.number}`)}</span>
        <span className="upd__m">{facts.filter(Boolean).join(" · ")}</span>
        {line && (
          <button
            className="iconbtn iconbtn--xs"
            aria-label={`More about v${v.number}`}
            aria-expanded={open}
            aria-controls={open ? more : undefined}
            onClick={() => {
              setOpen(!open);
            }}
          >
            <Icon name={open ? "chevUp" : "down"} size="sm" />
          </button>
        )}
      </div>
      {!line && (
        <ul>
          {changes.map((c, i) => (
            <li key={i}>{withRefs(c, `c${v.number}-${i}`)}</li>
          ))}
        </ul>
      )}
      {!line && <VersionMore v={v} />}
      {line && open && (
        <div id={more}>
          <VersionMore v={v} />
        </div>
      )}
    </div>
  );
}
