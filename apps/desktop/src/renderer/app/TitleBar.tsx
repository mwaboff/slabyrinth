/** App header under the native window frame (UX §4; native frame per lead ruling): menu · mark/wordmark · project name · save state · stepper · cost · settings. */
import { useRef, useState } from "react";
import { Icon, Mark } from "../ui/Icon";
import { useDismiss } from "../ui/dismiss";
import { useApp } from "../stores/app";
import { useProject, phaseOf, latestBuild } from "../stores/project";
import { useSettings, shortModelName, EFFORT_LABEL } from "../stores/settings";
import { useMap } from "../stores/map";
import { useChat } from "../stores/chat";
import { useRunPhase, verb } from "../features/chat/activity";
import { goHome, renameProject } from "./actions";
import { AppMenu } from "./AppMenu";
import { SPENDING_NOTE, allTokens, money, relativeTime, spentText, tokens } from "../lib/format";
import { lastReplies } from "../stores/replies";
import { UpdateChip } from "../features/updates/UpdateChip";

export function ProjectName() {
  const name = useProject((s) => s.snap?.name ?? "");
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  // Set once Enter or Escape has ended the edit, so the blur that follows cannot save a second time.
  const ended = useRef(false);
  // Saves a changed, non-empty name (renameProject trims and caps it) and leaves edit mode.
  const finish = (save: boolean) => {
    ended.current = true;
    setEditing(false);
    if (!save) return;
    const clean = value.trim();
    if (clean === "" || clean === name) return;
    void renameProject(value);
  };
  if (editing)
    return (
      <input
        className="input projname__input"
        aria-label="Map name"
        value={value}
        maxLength={60}
        autoFocus
        onChange={(e) => {
          setValue(e.target.value);
        }}
        onBlur={() => {
          if (!ended.current) finish(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish(true);
          else if (e.key === "Escape") finish(false);
        }}
      />
    );
  return (
    <button
      className="projname__btn"
      title="Rename this map"
      onClick={() => {
        ended.current = false;
        setValue(name);
        setEditing(true);
      }}
    >
      {name}
    </button>
  );
}

function Stepper() {
  const snap = useProject((s) => s.snap);
  const setTab = useMap((s) => s.setTab);
  const setBriefOpen = useApp((s) => s.setBriefOpen);
  const focus = useChat((s) => s.focusComposer);
  const runPhaseNow = useRunPhase();
  const newVersions = useChat((s) => s.live?.newVersions.length ?? 0);
  if (!snap) return null;
  const working = runPhaseNow !== "idle";
  const workingText = verb(runPhaseNow, snap.head, newVersions).toLowerCase();
  const phase = phaseOf(snap);
  const build = latestBuild(snap);
  const briefDone = snap.head > 0;
  const planDone = snap.approvedVersion !== null && snap.approvedVersion === snap.head;
  const buildDone = build !== null && build.versionNumber === snap.approvedVersion;
  const planLabel = snap.head > 0 ? `Plan v${snap.head}` : "Plan";
  const steps = [
    {
      n: 1,
      label: "Brief",
      done: briefDone,
      current: phase === "brief",
      disabled: false,
      run: () => {
        setBriefOpen(true);
        focus();
      },
    },
    {
      n: 2,
      label: planLabel,
      done: planDone,
      current: phase === "plan",
      disabled: snap.head === 0,
      run: () => {
        setTab("map");
      },
      title: snap.head === 0 ? "Draw a plan first" : undefined,
    },
    {
      n: 3,
      label: "Build",
      done: buildDone,
      current: phase === "build",
      disabled: snap.approvedVersion === null,
      run: () => {
        setTab("build");
      },
      title: snap.approvedVersion === null ? "Approve a plan version first" : undefined,
    },
  ];
  return (
    <nav className="stepper" aria-label="Project progress">
      {steps.map((s, i) => (
        <span key={s.n} style={{ display: "contents" }}>
          {i > 0 && (
            <span className="step__chev" aria-hidden="true">
              ›
            </span>
          )}
          <button
            className={`step${s.done && !s.current ? " step--done" : ""}${s.current ? " step--current" : ""}${s.current && working ? " step--busy" : ""}`}
            disabled={s.disabled}
            title={s.title}
            aria-current={s.current ? "step" : undefined}
            onClick={s.run}
          >
            <span className="step__dot">
              {s.current && working ? (
                <span className="spinner spinner--on-accent" aria-hidden="true" />
              ) : s.done && !s.current ? (
                <Icon name="check" size="xs" />
              ) : (
                s.n
              )}
            </span>
            <span>
              {s.label}
              {s.current && working && <span className="step__live"> · {workingText}</span>}
            </span>
            {s.done && <span className="sr-only">(done)</span>}
          </button>
        </span>
      ))}
    </nav>
  );
}

export function CostMeter() {
  const snap = useProject((s) => s.snap);
  const route = useApp((s) => s.route);
  const settings = useSettings((s) => s.settings);
  const models = useSettings((s) => s.models);
  const providers = useSettings((s) => s.providers);
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useDismiss(
    open,
    [btn, pop],
    () => {
      setOpen(false);
    },
    btn,
  );
  const providerId =
    snap?.conversation.selection.providerId ?? settings?.defaultSelection.providerId ?? "anthropic";
  const hasCost = providers.find((p) => p.id === providerId)?.hasCost ?? true;
  if (!hasCost) return <span className="tag">Local · no API cost</span>;
  // the all-time total as kept: main has already added the open map's replies to it (wiring/engine.ts addSpend)
  const allTime = settings?.spending.allTime;
  const allTimeText = allTime ? spentText(allTime.cost, allTime.usage) : money(0);
  if (route !== "workspace" || !snap)
    return <span className="cost">{allTime?.cost ? `${allTimeText} all time` : allTimeText}</span>;
  const totals = snap.conversation.totals;
  const amount = totals.cost?.amount ?? null;
  const limit = settings?.spending.perProjectWarnUsd ?? null;
  const over = limit !== null && amount !== null && amount > limit;
  const replies = lastReplies(snap.conversation, 5);
  const warnAt = (v: number | null | undefined): string => (typeof v === "number" ? money(v) : "off");
  return (
    <div style={{ position: "relative" }}>
      <button
        ref={btn}
        className={`cost${over ? " cost--warn" : ""}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Spent on this map"
        onClick={() => {
          setOpen(!open);
        }}
      >
        {amount === null && allTokens(totals.usage) > 0
          ? spentText(null, totals.usage)
          : `${money(amount ?? 0)} · ${
              over ? `over ${money(limit, Number.isInteger(limit) ? 0 : 2)}` : tokens(allTokens(totals.usage))
            }`}
      </button>
      {open && (
        <div ref={pop} className="popover costpop" role="dialog" aria-label="Spending">
          <span className="eyebrow">Spending</span>
          <div className="costpop__totals">
            <span>This map</span>
            <b>{spentText(totals.cost, totals.usage)}</b>
            <span>All time</span>
            <b>{allTimeText}</b>
          </div>
          {replies.length > 0 && (
            <>
              <span className="eyebrow">
                {replies.length === 1 ? "Last reply" : `Last ${String(replies.length)} replies`}
              </span>
              <ul className="costpop__calls">
                {replies.map(({ id, at, meta, usage }) => (
                  <li key={id}>
                    <span>
                      {shortModelName(meta.servedBy.modelId, models)}
                      {meta.effortUsed ? ` · ${EFFORT_LABEL[meta.effortUsed] ?? meta.effortUsed}` : ""} ·{" "}
                      {relativeTime(at)}
                    </span>
                    <span>
                      {meta.cost
                        ? `${tokens(allTokens(usage))} · ${money(meta.cost.amount)}`
                        : allTokens(usage) > 0
                          ? spentText(null, usage)
                          : "cost not counted"}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <span className="costpop__note">{SPENDING_NOTE}</span>
          <span className="costpop__note">
            Warnings: {warnAt(settings?.spending.perActionWarnUsd)} per request,{" "}
            {warnAt(settings?.spending.perProjectWarnUsd)} per map.
          </span>
          <button
            className="btn btn--link"
            onClick={() => {
              useApp.getState().openSettings("spending");
            }}
          >
            Change limits in Settings
          </button>
        </div>
      )}
    </div>
  );
}

export function TitleBar() {
  const route = useApp((s) => s.route);
  const menuOpen = useApp((s) => s.menuOpen);
  const setMenu = useApp((s) => s.setMenu);
  const offline = useApp((s) => s.banners.offline);
  const saveState = useProject((s) => s.saveState);
  const hasProject = useProject((s) => s.snap !== null);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const inWorkspace = route === "workspace" && hasProject;
  return (
    <header className="titlebar">
      <button
        ref={menuBtn}
        className="iconbtn"
        aria-label="App menu (Alt)"
        title="Menu (Alt)"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => {
          setMenu(!menuOpen);
        }}
      >
        <Icon name="menu" />
      </button>
      {menuOpen && <AppMenu anchor={menuBtn} />}
      <button
        className="brand"
        title="Home (Ctrl+Shift+H)"
        onClick={() => void goHome()}
        disabled={route === "setup"}
      >
        <Mark />
        Slabyrinth
      </button>
      {inWorkspace && (
        <>
          <span className="crumb" aria-hidden="true">
            /
          </span>
          <div className="projname">
            <ProjectName />
          </div>
          <span className={`saved${saveState === "failed" ? " saved--failed" : ""}`} role="status">
            {saveState === "saving" ? "Saving…" : saveState === "failed" ? "Couldn't save" : "Saved"}
          </span>
        </>
      )}
      <div className="titlebar__center">{inWorkspace && <Stepper />}</div>
      {route !== "setup" && <UpdateChip />}
      {route !== "setup" && <CostMeter />}
      {offline && <span className="statusdot" title="You're offline" role="img" aria-label="Offline" />}
      <button
        className="iconbtn"
        aria-label="Settings (Ctrl+,)"
        title="Settings (Ctrl+,)"
        onClick={() => {
          useApp.getState().openSettings();
        }}
      >
        <Icon name="gear" />
      </button>
    </header>
  );
}
