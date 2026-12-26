/** Settings (UX §8.2–8.8): AI provider · Spending · TaleSpire & assets · Projects & storage · Appearance · About. */
import { useEffect, useRef, useState } from "react";
import "./settings.css";
import "../setup/setup.css";
import "../chat/chat.css";
import { Icon } from "../../ui/Icon";
import { useApp, type SettingsSection } from "../../stores/app";
import { EFFORT_LABEL, useSettings } from "../../stores/settings";
import { usePieces } from "../../stores/pieces";
import { useProject } from "../../stores/project";
import { call, errorMessage } from "../../bridge/client";
import { run } from "../../app/actions";
import {
  GAME_SYSTEM_IDS,
  GAME_SYSTEM_LABEL,
  GAME_SYSTEM_NAMED,
  type GameSystemId,
} from "@slabyrinth/core/plan";
import { ApiKeyField, KeyStorageNote, UnreadableKeyNote } from "../setup/Setup";

/** Re-reads the key status after a change; a failure is shown, not lost. */
const refreshSecrets = (): Promise<void> =>
  useSettings
    .getState()
    .refreshSecrets()
    .catch((e: unknown) => {
      useApp
        .getState()
        .toast({ lead: "Couldn't read the key status.", body: errorMessage(e), tone: "error" });
    });
import { UpdateCheckRow } from "../updates/UpdateChip";
import { AddonSettings } from "../talespire/AddonSettings";
import { MapSizeSetting } from "./MapSizeSetting";
import { RevisionLimitSetting } from "./RevisionLimitSetting";
import { TURN_LIMIT_ROWS, TurnLimitSetting } from "./TurnLimitSettings";
import { View3dDetailSetting } from "./View3dDetailSetting";
import { View3dSetting } from "./View3dSetting";
import { useTaleSpireLink } from "../../stores/talespireLink";

/** Same wording in Settings and Setup. */
export const UPDATE_CHECK_HELP =
  "Once a day Slabyrinth asks GitHub whether a newer version exists. The request is anonymous: no key, no maps, no identifiers. Nothing is downloaded or installed for you.";
import { pickProjectsFolder, pickTaleSpireFolder } from "../../app/folders";
import { EffortControl, ModelList, capsOf, snapEffort } from "../chat/ModelControls";
import { SPENDING_NOTE, relativeTime, spentText } from "../../lib/format";
import type { AppSettings } from "../../../shared/project";
import type { IpcRequests } from "../../../shared/ipc";

/** v1 main lists only Anthropic; LM Studio is a static "Later" card so users know it is coming (UX §8.4). */
const LATER_LMSTUDIO = {
  id: "lmstudio",
  displayName: "LM Studio (local)",
  nature: "Runs on this PC · no key · no API cost",
  available: false,
};

const NAV: Array<[SettingsSection, string]> = [
  ["ai", "AI provider"],
  ["spending", "Spending"],
  ["talespire", "TaleSpire & assets"],
  ["projects", "Maps & storage"],
  ["appearance", "Appearance"],
  ["experimental", "Experimental"],
  ["about", "About"],
];

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="srow">
      <span className="srow__label">{label}</span>
      <div className="srow__body">{children}</div>
    </div>
  );
}

export function Check({
  on,
  onChange,
  label,
  help,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  help?: string;
}) {
  return (
    <label className="checkrow">
      <input
        type="checkbox"
        className="sr-only"
        checked={on}
        onChange={(e) => {
          onChange(e.target.checked);
        }}
      />
      <span className={`box${on ? " box--on" : ""}`} aria-hidden="true">
        {on && <Icon name="check" />}
      </span>
      <span>
        <span className="checkrow__label">{label}</span>
        {help !== undefined && <small>{help}</small>}
      </span>
    </label>
  );
}

function AiSection({ s }: { s: AppSettings }) {
  const providers = useSettings((x) => x.providers);
  const models = useSettings((x) => x.models);
  const secrets = useSettings((x) => x.secrets);
  const update = useSettings((x) => x.update);
  const [replacing, setReplacing] = useState(false);
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null);
  const active = providers.find((p) => p.id === s.defaultSelection.providerId) ?? providers[0];
  const caps = capsOf(active);
  const sec = secrets[s.defaultSelection.providerId];
  const model = models.find((m) => m.modelId === s.defaultSelection.modelId);
  const [snapped, setSnapped] = useState<null | NonNullable<AppSettings["defaultSelection"]["effort"]>>(null);
  useEffect(() => {
    if (sec?.hasKey !== true) return;
    // (an answer that comes after the key was removed or Settings closed is about nothing on the screen)
    let alive = true;
    void run(
      "providers:check",
      { providerId: s.defaultSelection.providerId },
      "Couldn't check the key.",
      (r) => {
        if (!alive) return;
        setCheck(
          r.ok ? { ok: true, text: "Key works · checked just now" } : { ok: false, text: r.error.message },
        );
      },
    );
    return () => {
      alive = false;
    };
  }, [sec?.hasKey, s.defaultSelection.providerId]);
  const askRemoveKey = (providerId: string): void => {
    useApp.getState().askConfirm({
      title: "Remove your key from this computer?",
      body: "You'll need to paste it again to keep mapping.",
      confirm: "Remove key",
      cancel: "Keep it",
      danger: true,
      onConfirm: () => {
        void run("secrets:clearApiKey", { providerId }, "Couldn't remove the key.", () => {
          void refreshSecrets();
          setCheck(null);
        });
      },
    });
  };
  return (
    <>
      <h3>AI provider</h3>
      <p className="lead">Who Slabyrinth talks to when it drafts and edits your maps.</p>
      <div className="providers" role="radiogroup" aria-label="Provider">
        {[...providers.filter((p) => p.available), LATER_LMSTUDIO].map((p) => {
          const on = p.id === active?.id;
          const later = !p.available;
          return (
            <div
              key={p.id}
              role="radio"
              aria-checked={on}
              aria-disabled={later}
              tabIndex={later ? -1 : 0}
              title={
                later ? `${p.displayName.replace(/ \(.*\)/, "")} is planned for a later update.` : undefined
              }
              className={`prov${on ? " prov--on" : ""}${later ? " prov--later" : ""}`}
            >
              <span className={`radio${on ? " radio--on" : ""}`} aria-hidden="true" />
              <b>
                {p.displayName}
                {later && <span className="later-tag">Later</span>}
              </b>
              <span className="prov__d">{p.nature}</span>
              <span className={`prov__st${on && sec?.hasKey === true ? " prov__st--ok" : ""}`}>
                {later ? (
                  "Coming in a later update"
                ) : sec?.hasKey === true ? (
                  <>
                    <Icon name="check" size="sm" /> Connected
                  </>
                ) : (
                  "Not set up"
                )}
              </span>
            </div>
          );
        })}
      </div>
      {active?.needsKey === true && (
        <Row label="API key">
          {sec?.hasKey === true && !replacing ? (
            <>
              <div className="keyfield">
                <span className="keyinput keyinput--static" aria-label="Stored key">
                  <span className="keyinput__field">{sec.hint ?? "sk-ant-…"}</span>
                </span>
                <button
                  className="btn btn--sm"
                  onClick={() => {
                    setReplacing(true);
                  }}
                >
                  Replace
                </button>
                <button
                  className="btn btn--sm btn--ghost"
                  onClick={() => {
                    askRemoveKey(active.id);
                  }}
                >
                  Remove
                </button>
              </div>
              {check && (
                <div
                  className={`keystate keystate__row ${check.ok ? "keystate--ok" : "keystate--err"}`}
                  role="status"
                >
                  <Icon name={check.ok ? "check" : "error"} size="sm" /> {check.text}
                </div>
              )}
            </>
          ) : (
            <>
              <UnreadableKeyNote providerId={active.id} />
              {sec?.unreadable === true && (
                <button
                  className="btn btn--sm btn--ghost"
                  onClick={() => {
                    askRemoveKey(active.id);
                  }}
                >
                  Remove saved key
                </button>
              )}
              <ApiKeyField
                compact
                onValid={() => {
                  setReplacing(false);
                }}
              />
            </>
          )}
          <KeyStorageNote providerId={active.id} className="trust" />
        </Row>
      )}
      <Row label="Default model">
        <ModelList
          models={models}
          value={s.defaultSelection.modelId}
          caps={caps}
          ariaLabel="Default model"
          onPick={(m) => {
            const snap = snapEffort(m, s.defaultSelection.effort);
            setSnapped(snap.snapped ? s.defaultSelection.effort : null);
            void update({
              defaultSelection: { providerId: m.providerId, modelId: m.modelId, effort: snap.effort },
            });
          }}
        />
      </Row>
      {model?.effort.supported === true && (
        <Row label="Default effort">
          <div className="srow__effort">
            <EffortControl
              model={model}
              value={s.defaultSelection.effort}
              snappedFrom={snapped}
              onChange={(effort) => {
                setSnapped(null);
                void update({ defaultSelection: { ...s.defaultSelection, effort } });
              }}
            />
            <Check
              on={s.smartEffort}
              onChange={(v) => void update({ smartEffort: v })}
              label="Smart effort"
              help={`Use ${String(EFFORT_LABEL.medium)} for chat-only replies, and your chosen effort when the plan changes.`}
            />
          </div>
        </Row>
      )}
      <Row label="Map changes per message">
        <RevisionLimitSetting s={s} />
      </Row>
      {TURN_LIMIT_ROWS.filter((r) => r.field === "maxAssemblyRevisionsPerTurn").map((r) => (
        <Row key={r.field} label={r.label}>
          <TurnLimitSetting s={s} row={r} />
        </Row>
      ))}
      <Row label="3D view">
        <View3dSetting s={s} />
      </Row>
      <Row label="3D detail">
        <View3dDetailSetting s={s} />
      </Row>
      {/* nobody needs these to make a map: how Claude works inside one message */}
      <details className="sadv">
        <summary>Advanced</summary>
        {TURN_LIMIT_ROWS.filter((r) => r.field !== "maxAssemblyRevisionsPerTurn").map((r) => (
          <Row key={r.field} label={r.label}>
            <TurnLimitSetting s={s} row={r} />
          </Row>
        ))}
        <Row label="Reasoning">
          <Check
            on={s.showReasoning}
            onChange={(v) => void update({ showReasoning: v })}
            label="Show Claude's reasoning"
            help="From the next message on, each reply has a summary of what Claude was thinking, closed until you open it."
          />
        </Row>
      </details>
    </>
  );
}

function MoneyField({
  value,
  onChange,
  label,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  label: string;
}) {
  const [text, setText] = useState(value === null ? "" : value.toFixed(2));
  return (
    <label className="moneyfield">
      <span className="moneyfield__sign">$</span>
      <input
        className="input"
        inputMode="decimal"
        aria-label={label}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
        onBlur={() => {
          const n = Number(text);
          onChange(text.trim() === "" || !Number.isFinite(n) || n <= 0 ? null : n);
        }}
      />
    </label>
  );
}

function SpendingSection({ s }: { s: AppSettings }) {
  const update = useSettings((x) => x.update);
  const project = useProject((x) => x.snap);
  return (
    <>
      <h3>Spending</h3>
      <p className="lead">{SPENDING_NOTE}</p>
      <Row label="Totals">
        <div className="totals">
          <span>This map</span>
          <b>
            {project ? spentText(project.conversation.totals.cost, project.conversation.totals.usage) : "—"}
          </b>
          <span>All time</span>
          <b>{spentText(s.spending.allTime.cost, s.spending.allTime.usage)}</b>
        </div>
      </Row>
      <Row label="Per request">
        <div className="inline">
          Warn me when one request passes
          <MoneyField
            label="Per-request limit"
            value={s.spending.perActionWarnUsd}
            onChange={(v) => void update({ spending: { perActionWarnUsd: v } })}
          />
        </div>
        <span className="trust">A request is one message to Claude. The warning doesn't stop it.</span>
      </Row>
      <Row label="Per map">
        <div className="inline">
          Warn me when a map passes
          <MoneyField
            label="Per-map limit"
            value={s.spending.perProjectWarnUsd}
            onChange={(v) => void update({ spending: { perProjectWarnUsd: v } })}
          />
        </div>
      </Row>
    </>
  );
}

type Palette = IpcRequests["palettes:list"]["res"][number];

function TaleSpireSection({ s }: { s: AppSettings }) {
  const catalog = useSettings((x) => x.catalog);
  const pieces = usePieces((x) => x.info);
  const busy = useSettings((x) => x.catalogBusy);
  const update = useSettings((x) => x.update);
  const [report, setReport] = useState<string | null>(null);
  const [palettes, setPalettes] = useState<Palette[]>([]);
  const [pathMsg, setPathMsg] = useState<string | null>(null);
  useEffect(() => {
    void run("palettes:list", undefined, "Couldn't list the palettes.", setPalettes);
  }, []);
  const refresh = async (): Promise<void> => {
    useSettings.getState().setCatalogBusy(true);
    setReport(null);
    try {
      const r = await call("catalog:refresh", {});
      setReport(
        r.added === 0 && r.removed.length === 0
          ? "Already up to date."
          : `Asset library refreshed — ${r.added} new assets, ${r.removed.length} removed.`,
      );
      await useSettings.getState().refreshCatalog();
    } catch (e) {
      setReport(errorMessage(e));
    } finally {
      useSettings.getState().setCatalogBusy(false);
    }
  };
  const builtin = catalog?.usingBuiltInOnly === true;
  return (
    <>
      <h3>TaleSpire & assets</h3>
      <p className="lead">
        Slabyrinth builds from the asset catalog in your own TaleSpire install. It never changes the install.
      </p>
      <Row label="Asset library">
        <dl className="facts">
          <dt>Source</dt>
          <dd>
            <span className={`dot${builtin ? " dot--warn" : " dot--ok"}`} aria-hidden="true" />
            {builtin ? "Built-in asset set (TaleSpire not found)" : "Your TaleSpire install"}
          </dd>
          <dt>Folder</dt>
          <dd>
            {s.talespire.installPath !== null ? (
              <code className="setup__path">{s.talespire.installPath}</code>
            ) : (
              <span className="muted">Not set</span>
            )}
            <button
              className="btn btn--sm"
              onClick={() =>
                void pickTaleSpireFolder().then((r) => {
                  if (r) setPathMsg(r.ok ? "Folder set. Reading its asset library…" : r.message);
                })
              }
            >
              <Icon name="folder" size="sm" />
              {s.talespire.installPath === null ? "Locate TaleSpire folder…" : "Change folder…"}
            </button>
            {pathMsg !== null && <span className="muted">{pathMsg}</span>}
          </dd>
          <dt>Assets</dt>
          <dd>
            {/* with no install read there is no count to show: "0 tiles and props" beside "built-in set" read as broken */}
            {builtin
              ? "The built-in set of common tiles and props"
              : `${(catalog?.assets ?? 0).toLocaleString()} tiles and props`}
            {!builtin && catalog?.generatedAt !== null && catalog?.generatedAt !== undefined
              ? ` · scanned ${relativeTime(catalog.generatedAt)}`
              : ""}
          </dd>
          {pieces !== null && (
            <>
              <dt>Pieces</dt>
              <dd data-testid="pieces-status">{pieces.message}</dd>
            </>
          )}
          <dt />
          <dd>
            <button className="btn btn--sm" disabled={busy || builtin} onClick={() => void refresh()}>
              {busy ? <span className="spinner" /> : <Icon name="retry" size="sm" />}
              {busy ? "Refreshing…" : "Refresh asset library"}
            </button>
            {report !== null && (
              <span className="muted" role="status">
                {report}
              </span>
            )}
          </dd>
        </dl>
      </Row>
      <Row label="Themes & roles">
        <ul className="palettes">
          {palettes.map((p) => (
            <li key={p.id}>
              <span>{p.name}</span>
              <span className="muted">
                {p.source === "bundled" ? "built in" : "yours"}
                {p.issues > 0 ? ` · ${p.issues} missing assets — substitutes in use` : ""}
              </span>
            </li>
          ))}
        </ul>
        <span className="muted">Editing roles (assigning assets to themes) comes in a later update.</span>
      </Row>
      <Row label="Levels in TaleSpire">
        <div className="segctl segctl--fit" role="radiogroup" aria-label="Levels in TaleSpire">
          {(
            [
              ["stacked", "Stacked · 2.5 tiles per storey"],
              ["side_by_side", "Side by side"],
            ] as const
          ).map(([v, l]) => (
            <button
              key={v}
              role="radio"
              aria-checked={s.talespire.levelLayout === v}
              onClick={() => void update({ talespire: { levelLayout: v } })}
            >
              {l}
            </button>
          ))}
        </div>
        <span className="muted">Either way the whole map is one slab when it fits.</span>
      </Row>
      <Row label="Alignment pillars">
        <Check
          on={s.talespire.alignmentMarkers}
          onChange={(v) => void update({ talespire: { alignmentMarkers: v } })}
          label="Add alignment pillars to single-slab builds"
          help="Builds split into several slabs always get two alignment pillars so the slabs line up."
        />
      </Row>
      <Row label="Export method">
        <span>Copy and paste, or send to the TaleSpire add-on</span>
        <button
          className="btn btn--link"
          onClick={() => {
            useTaleSpireLink.getState().openDialog();
          }}
        >
          TaleSpire add-on…
        </button>
      </Row>
    </>
  );
}

/** Default game system (AppSettings.defaultSystem; replaced whole by settings:update). Shared with Setup. */
export function SystemPicker({
  value,
  onChange,
}: {
  value: AppSettings["defaultSystem"];
  onChange: (v: AppSettings["defaultSystem"]) => void;
}) {
  const [other, setOther] = useState(value?.otherName ?? "");
  // a system whose name is the GM's own ("other") takes a free-text name
  const ownName = (id: GameSystemId): boolean => !GAME_SYSTEM_NAMED[id];
  const chosen = value?.system;
  return (
    <div className="inline">
      <div className="segctl" role="radiogroup" aria-label="Game system">
        {GAME_SYSTEM_IDS.map((id) => [id, ownName(id) ? "Other / none" : GAME_SYSTEM_LABEL[id]] as const).map(
          ([v, l]) => (
            <button
              key={v}
              role="radio"
              aria-checked={chosen === v}
              onClick={() => {
                onChange(
                  ownName(v) && other.trim() !== "" ? { system: v, otherName: other.trim() } : { system: v },
                );
              }}
            >
              {l}
            </button>
          ),
        )}
      </div>
      {chosen !== undefined && ownName(chosen) && (
        <input
          className="input sys-other"
          aria-label="Which system"
          placeholder="Which system? (optional)"
          value={other}
          maxLength={40}
          onChange={(e) => {
            setOther(e.target.value);
          }}
          onBlur={() => {
            onChange(other.trim() === "" ? { system: chosen } : { system: chosen, otherName: other.trim() });
          }}
        />
      )}
    </div>
  );
}

function ProjectsSection({ s }: { s: AppSettings }) {
  const update = useSettings((x) => x.update);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <>
      <h3>Maps & storage</h3>
      <p className="lead">Each map is one .slabyrinth file. Maps save automatically on every change.</p>
      <Row label="Maps folder">
        <div className="inline">
          <code className="setup__path">{s.projects.folder}</code>
          <button
            className="btn btn--sm"
            onClick={() =>
              void pickProjectsFolder().then((r) => {
                if (r) setMsg(r.ok ? "New maps are saved here." : r.message);
              })
            }
          >
            <Icon name="folder" size="sm" />
            Change folder…
          </button>
        </div>
        {msg !== null && <span className="muted">{msg}</span>}
      </Row>
      <Row label="Game system">
        <SystemPicker value={s.defaultSystem} onChange={(v) => void update({ defaultSystem: v })} />
        <span className="muted">New maps start with this in the brief.</span>
      </Row>
      <Row label="On launch">
        <div className="segctl segctl--fit" role="radiogroup" aria-label="On launch">
          {(
            [
              ["home", "Show Home"],
              ["last_project", "Reopen last map"],
            ] as const
          ).map(([v, l]) => (
            <button
              key={v}
              role="radio"
              aria-checked={s.ui.onLaunch === v}
              onClick={() => void update({ ui: { onLaunch: v } })}
            >
              {l}
            </button>
          ))}
        </div>
      </Row>
    </>
  );
}

function AppearanceSection({ s }: { s: AppSettings }) {
  const update = useSettings((x) => x.update);
  return (
    <>
      <h3>Appearance</h3>
      <p className="lead">
        The theme follows your system unless you pick one. The PNG export has its own print style.
      </p>
      <Row label="Theme">
        <div className="segctl segctl--fit" role="radiogroup" aria-label="Theme">
          {(
            [
              ["dark", "Dark"],
              ["light", "Light"],
              ["system", "Match system"],
            ] as const
          ).map(([v, l]) => (
            <button
              key={v}
              role="radio"
              aria-checked={s.ui.theme === v}
              onClick={() => void update({ ui: { theme: v } })}
            >
              {l}
            </button>
          ))}
        </div>
      </Row>
      <Row label="Map style">
        <span>Follows the app theme</span>
        <span className="muted">
          Ink-on-white (higher contrast) <span className="later-tag">Later</span>
        </span>
      </Row>
    </>
  );
}

function ExperimentalSection({ s }: { s: AppSettings }) {
  return (
    <>
      <h3>Experimental</h3>
      <p className="lead">Options still being tried out. They may change or go away.</p>
      <Row label="Maximum map size">
        <MapSizeSetting s={s} />
      </Row>
    </>
  );
}

function AboutSection({ s }: { s: AppSettings }) {
  const version = useApp((x) => x.version);
  const update = useSettings((x) => x.update);
  const [dataPath, setDataPath] = useState("");
  useEffect(() => {
    void run("app:getInfo", undefined, "Couldn't read the app's details.", (i) => {
      setDataPath(i.userDataPath);
    });
  }, []);
  return (
    <>
      <h3>About Slabyrinth</h3>
      <p className="lead">Design maps with Claude. Build them in TaleSpire.</p>
      <Row label="Version">{version}</Row>
      <Row label="Updates">
        <UpdateCheckRow />
        <Check
          on={s.updates.autoCheck}
          onChange={(v) => void update({ updates: { autoCheck: v } })}
          label="Check for updates automatically"
          help={UPDATE_CHECK_HELP}
        />
      </Row>
      <Row label="TaleSpire add-on">
        <AddonSettings />
      </Row>
      <Row label="Data folder">
        <code className="setup__path">{dataPath}</code>
        <span className="muted">
          Settings and logs live here. Your API key is kept in the system's secure storage, not in this
          folder.
        </span>
      </Row>
      <Row label="Fonts">Cinzel, Lora and Source Sans 3, under the SIL Open Font Licence.</Row>
      <Row label="Licences">
        <span className="muted">
          Slabyrinth is released under the MIT licence. The licences of its fonts and the open-source
          libraries it includes are in THIRD-PARTY-NOTICES.txt in the app's folder.
        </span>
        <button
          className="btn btn--sm"
          onClick={() =>
            void run("shell:openExternal", { url: THIRD_PARTY_NOTICES_URL }, "Couldn't open the page.")
          }
        >
          Third-party notices
        </button>
      </Row>
    </>
  );
}

/** The notices on GitHub (allowed by shell:openExternal's repository rule); the same file ships with the app. */
export const THIRD_PARTY_NOTICES_URL =
  "https://github.com/mwaboff/slabyrinth/blob/main/apps/desktop/third-party/THIRD-PARTY-NOTICES.txt";

export function SettingsModal() {
  const section = useApp((x) => x.settingsOpen) ?? "ai";
  const open = useApp((x) => x.openSettings);
  const close = useApp((x) => x.closeSettings);
  const s = useSettings((x) => x.settings);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLElement>(".snav__item[aria-current='page']")?.focus();
    return () => prev?.focus();
  }, []);
  if (!s) return null;
  const foot =
    section === "ai"
      ? "New maps start with these. Each map remembers its own model and effort."
      : section === "spending"
        ? "Limits apply to every map."
        : "Changes save as you make them.";
  return (
    <div
      className="scrim"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
    >
      <div ref={dialog} className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <nav className="snav" aria-label="Settings sections">
          <h2 id="settings-title">Settings</h2>
          {NAV.map(([id, label]) => (
            <button
              key={id}
              className="snav__item"
              aria-current={section === id ? "page" : undefined}
              onClick={() => {
                open(id);
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="sbody">
          <div className="sscroll">
            {section === "ai" && <AiSection s={s} />}
            {section === "spending" && <SpendingSection s={s} />}
            {section === "talespire" && <TaleSpireSection s={s} />}
            {section === "projects" && <ProjectsSection s={s} />}
            {section === "appearance" && <AppearanceSection s={s} />}
            {section === "experimental" && <ExperimentalSection s={s} />}
            {section === "about" && <AboutSection s={s} />}
          </div>
          <div className="sfoot">
            <span>{foot}</span>
            <button className="btn btn--primary" onClick={close}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
