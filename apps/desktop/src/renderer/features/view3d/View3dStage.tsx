/**
 * The 3D tab (design 4.1–4.2): the map version shown on the Map tab, piece for piece as TaleSpire will get it, in
 * the pieces' real colours from the game (the default) or plain colours by kind (ColoursSwitch, for the session).
 * Around the canvas: a toolbar (frame all, top-down, roofs, cut height once roofs are off, the colours, the version
 * it shows, Controls), the stage bar's level tabs as the one "show up to" control (LevelCutTabs), the colour key on
 * the right (it hides kinds of piece), the clicked piece's card, a first-use hint, move buttons, and every state in
 * plain words with what to do. It is never a step: Build and pasting do not wait on it, and the status bar's
 * Approve / Build button stays where it is.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { MapPlan } from "@slabyrinth/core";
import type { ColourClass } from "@slabyrinth/scene3d";
import type { View3dShot } from "../../../shared/ipc";
import { VIEW3D_LIMITS } from "../../../shared/schemas/ipc";
import { view3dDetail } from "../../../shared/view3dDetail";
import { call, errorMessage, tryCall } from "../../bridge/client";
import { useApp } from "../../stores/app";
import { useMap } from "../../stores/map";
import { levelShort, useProject } from "../../stores/project";
import { useSettings } from "../../stores/settings";
import { useView3d } from "../../stores/view3d";
import { Icon, type IconName } from "../../ui/Icon";
import { useTsBannerShown } from "../../app/Banners";
import { MOVE_SUMMARY } from "./controls";
import type { PickInfo, View3dApi, View3dEvents, View3dState } from "./engine/engine";
import { ipcSceneSource } from "./ipcSceneSource";
import { levelsAbove } from "./LevelCutTabs";
import type { SceneHeader, SceneSource, SceneTarget } from "./sceneSource";
import { View3dCanvas, type View3dCanvasProps } from "./View3dCanvas";
import { LoadingCard, NextStrip, ProblemCard } from "./View3dLoading";
import {
  ColourKey,
  ControlsButton,
  CutHeight,
  HintCard,
  NavCluster,
  Readout,
  cutRange,
} from "./View3dPanels";
import "./view3dStage.css";

/** A status line over the canvas and, when there is one, what to do about it. */
export interface Note {
  id: string;
  text: string;
  busy?: boolean;
  icon?: IconName;
  action?: { label: string; run: () => void };
}

/** Nothing of this scene can be in the game's own colours: it is boxes only, or none of its colours could be read. */
export const onlyByKind = (h: SceneHeader): boolean =>
  h.pendingDetail === 0 &&
  (h.boxes.pieces >= h.counts.instances || (h.trueColour?.fallbackPieces ?? 0) >= h.counts.instances);

/**
 * Why pieces are boxes, in plain words with what to do (from the scene's own reasons). When the app's banner already
 * says TaleSpire wasn't found, the note only says what that means here, with no second "locate" button.
 */
export function boxesNote(
  h: SceneHeader,
  openSettings: (s: "ai" | "talespire") => void,
  bannerShown: boolean,
): Note | null {
  if (h.boxes.pieces === 0) return null;
  const reasons = new Set(h.boxes.reasons.map((r) => r.reason));
  if (reasons.has("boxes-requested"))
    return {
      id: "off",
      text: "Every piece is a plain box because 3D pieces are turned off.",
      action: {
        label: "Turn on in Settings",
        run: () => {
          openSettings("ai");
        },
      },
    };
  if (reasons.has("no-install"))
    return bannerShown
      ? {
          id: "no-install",
          text: "Every piece is a plain box of its real size, coloured by kind, until TaleSpire is found.",
        }
      : {
          id: "no-install",
          text: "TaleSpire wasn't found, so every piece is a plain box of its real size, coloured by kind.",
          action: {
            label: "Locate TaleSpire…",
            run: () => {
              openSettings("talespire");
            },
          },
        };
  // "reading" only while main is reading them: pieces it already tried and could not read stay boxes for good
  if (h.pendingDetail > 0)
    return {
      id: "reading",
      busy: true,
      text: "Reading TaleSpire's pieces (once after each game update). Plain boxes until then; the real shapes appear by themselves.",
    };
  return { id: "boxes", text: h.boxes.note };
}

/**
 * What the real colours could not show, in one line (null when there is nothing to say). `realColours` is the GM's
 * choice; the header says which colours the scene drawn is in (they differ while the other scene is on its way).
 */
export function coloursNote(h: SceneHeader, realColours: boolean): Note | null {
  const pieces = h.counts.instances;
  // every piece a box: the boxes note says why, and a box has no colours to change
  if (h.boxes.pieces >= pieces) return null;
  const drawnReal = h.trueColour !== undefined && h.trueColour !== null;
  if (drawnReal !== realColours)
    return {
      id: "colours",
      busy: true,
      text: realColours ? "Switching to real colours…" : "Switching to colours by kind…",
    };
  const tc = h.trueColour;
  if (!tc || tc.fallbackPieces === 0) return null;
  if (h.pendingDetail > 0)
    return {
      id: "colours",
      busy: true,
      text: "Reading the pieces' real colours from TaleSpire (once). Colours by kind until then; they fill in by themselves.",
    };
  if (tc.fallbackPieces >= pieces)
    return {
      id: "colours",
      text: "The game's colours couldn't be read for these pieces, so every piece shows its colour by kind.",
    };
  return { id: "colours", text: tc.note };
}

/**
 * The colours the pieces are drawn in: two choices side by side (a radio group, as the app's other segmented choices:
 * Tab reaches the chosen one, the arrow keys move between them, Home and End to the first and last). No letter key: C
 * is the Map's Compare.
 *
 * `none`: the map on screen has no real colours to show (onlyByKind). The switch then shows what is drawn, by kind, and
 * the other choice is off; the GM's own choice is kept for the next map that has them.
 */
function ColoursSwitch({ disabled, none }: { disabled: boolean; none: boolean }) {
  const real = useView3d((s) => s.realColours) && !none;
  const set = useView3d((s) => s.setRealColours);
  const choices = [
    {
      real: true,
      label: "Real colours",
      title: none ? "There are no real colours to show right now" : "The pieces' own colours from the game",
    },
    { real: false, label: "By kind", title: "One plain colour per kind of piece: walls, floors, doors…" },
  ] as const;
  return (
    <div
      className="segctl segctl--sm v3colours"
      role="radiogroup"
      aria-label="Piece colours"
      onKeyDown={(e) => {
        // a radio group's keys (WAI-ARIA): the arrows move to the other choice (two choices: they wrap), Home to the
        // first, End to the last
        if (none) return;
        let next: boolean;
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) next = !real;
        else if (e.key === "Home") next = true;
        else if (e.key === "End") next = false;
        else return;
        e.preventDefault();
        set(next);
        e.currentTarget.querySelector<HTMLElement>(`[data-real="${String(next)}"]`)?.focus();
      }}
    >
      {choices.map((c) => (
        <button
          key={c.label}
          role="radio"
          data-real={String(c.real)}
          aria-checked={real === c.real}
          tabIndex={real === c.real ? 0 : -1}
          disabled={disabled || (none && c.real)}
          title={c.title}
          onClick={() => {
            if (!none) set(c.real);
          }}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}

/**
 * A still picture of one view of a version, from main (view3d:shot): the picture, or why it failed, or null while it
 * is drawn. `box` sizes it.
 */
function useShot(
  target: SceneTarget,
  shot: View3dShot,
  box: React.RefObject<HTMLDivElement | null>,
): { img: { url: string; caption: string } | null; failed: string | null } {
  // what came back, for the picture asked (another version, colour or view is drawn afresh)
  const v = target.version;
  const colour = target.colour === true;
  const key = `${String(v)}:${String(colour)}:${shot}`;
  const [got, setGot] = useState<{
    key: string;
    img: { url: string; caption: string } | null;
    failed: string | null;
  } | null>(null);
  useEffect(() => {
    const live = { now: true };
    let url: string | null = null;
    const el = box.current;
    const clamp = (n: number): number =>
      Math.max(VIEW3D_LIMITS.shotMinPx, Math.min(1600, VIEW3D_LIMITS.shotMaxPx, Math.round(n)));
    const width = clamp(el?.clientWidth ?? 960);
    const height = clamp((el?.clientHeight ?? 640) - 48);
    void (async () => {
      try {
        const h = await call("view3d:open", {
          ...(v !== undefined ? { version: v } : {}),
          ...(colour ? { colour: true } : {}),
        });
        try {
          const s = await call("view3d:shot", { sceneId: h.sceneId, shot, width, height });
          if (!live.now) return;
          url = URL.createObjectURL(new Blob([s.png.slice()], { type: "image/png" }));
          setGot({ key, img: { url, caption: s.caption }, failed: null });
        } finally {
          // the picture is made: release the scene (a failure here only leaves it until the next open)
          const closed = await tryCall("view3d:close", { sceneId: h.sceneId });
          if (!closed.ok) console.warn(`view3d:close failed: ${closed.error.message}`);
        }
      } catch (e) {
        if (live.now) setGot({ key, img: null, failed: errorMessage(e) });
      }
    })();
    return () => {
      live.now = false;
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, [v, colour, shot, box, key]);
  return got?.key === key ? { img: got.img, failed: got.failed } : { img: null, failed: null };
}

/**
 * The things Claude built from pieces that a close-up can show (View3dShot close:/design:, the same sheet Claude gets):
 * each placement, and each design not placed yet.
 */
export function closeUpChoices(plan: MapPlan): Array<{ shot: View3dShot; label: string }> {
  const designs = plan.assemblies ?? [];
  const nameOf = (id: string): string => designs.find((a) => a.id === id)?.name ?? id;
  const placed = plan.levels.flatMap((l) => (l.stamps ?? []).filter((s) => s.assembly !== undefined));
  return [
    ...placed.map((s) => ({
      shot: `close:${s.id}` as View3dShot,
      label: `${nameOf(s.assembly ?? "")} (${s.id})`,
    })),
    ...designs
      .filter((a) => !placed.some((s) => s.assembly === a.id))
      .map((a) => ({ shot: `design:${a.id}` as View3dShot, label: `${a.name} (not placed)` })),
  ];
}

/** A close-up over the canvas: the sheet main draws for it, with a way back to the 3D view. */
function CloseUpPicture({
  target,
  shot,
  label,
  onClose,
}: {
  target: SceneTarget;
  shot: View3dShot;
  /** What the GM picked it as (the list's words), said in place of the view's name in a failure. */
  label: string;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const got = useShot(target, shot, box);
  const img = got.img;
  // main words a failure for the model, with the view's name ("close:cart_1"): the GM reads the thing's own name
  const failed = got.failed === null ? null : got.failed.split(shot).join(label);
  return (
    <div ref={box} className="v3still v3closeup" role="region" aria-label="Close-up">
      <button className="btn btn--sm v3closeup__close" onClick={onClose}>
        Back to the 3D view
      </button>
      {img ? (
        <img className="v3still__img" src={img.url} alt={img.caption} />
      ) : failed !== null ? (
        <p role="alert">The close-up couldn&apos;t be made: {failed}</p>
      ) : (
        <p role="status" className="v3still__wait">
          <span className="spinner" aria-hidden="true" />
          Drawing the close-up…
        </p>
      )}
    </div>
  );
}

/** Without a graphics card that can draw 3D: a still picture of the same version from main (view3d:shot). */
function StillPicture({
  target,
  levelId,
  version,
}: {
  target: SceneTarget;
  levelId: string | null;
  version: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const { img, failed } = useShot(target, levelId !== null ? `level:${levelId}` : "overview", box);
  return (
    <div ref={box} className="v3still">
      <p className="v3still__why">
        <Icon name="info" size="sm" />
        Your graphics card can't show the 3D view on this PC, so this is a still picture of v{version}. The
        level tabs still choose what it shows, and Claude's 3D pictures still work.
      </p>
      {img ? (
        <img className="v3still__img" src={img.url} alt={img.caption} />
      ) : failed !== null ? (
        <p role="alert">The picture couldn't be made: {failed}</p>
      ) : (
        <p role="status" className="v3still__wait">
          <span className="spinner" aria-hidden="true" />
          Drawing a picture of the map…
        </p>
      )}
    </div>
  );
}

export function View3dStage({
  plan,
  version,
  source: given,
  createBackend,
}: {
  plan: MapPlan;
  version: number;
  /** The scene source (default: main, through the bridge). */
  source?: SceneSource;
  /** Replaces the WebGL2 backend (tests). */
  createBackend?: View3dCanvasProps["createBackend"];
}) {
  const source = useMemo(() => given ?? ipcSceneSource(), [given]);
  const realColours = useView3d((s) => s.realColours);
  const target = useMemo<SceneTarget>(
    () => (realColours ? { version, colour: true } : { version }),
    [version, realColours],
  );
  const api = useRef<View3dApi | null>(null);
  const openSettings = useApp((s) => s.openSettings);
  const detailChosen = useSettings((s) => view3dDetail(s.settings));
  const bannerShown = useTsBannerShown();
  const head = useProject((s) => s.snap?.head ?? version);
  const keyCollapsed = useMap((s) => s.keyCollapsed);
  const toggleKey = useMap((s) => s.toggleKey);
  const cutLevelId = useView3d((s) => s.cutLevelId);
  const roofsHidden = useView3d((s) => s.roofsHidden);
  const hiddenClasses = useView3d((s) => s.hiddenClasses);
  const cutHeight = useView3d((s) => s.cutHeight);
  const hintDismissed = useView3d((s) => s.hintDismissed);
  const [state, setState] = useState<View3dState>({ kind: "idle" });
  const [header, setHeader] = useState<SceneHeader | null>(null);
  // the version on screen (null: none yet); another one asked for meanwhile is `state.next`
  const [shown, setShown] = useState<number | null>(null);
  const [detail, setDetail] = useState<View3dEvents["detail"] | null>(null);
  const [far, setFar] = useState(false);
  const [seen, setSeen] = useState(0);
  const [pick, setPick] = useState<PickInfo | null>(null);
  const [noGl, setNoGl] = useState(false);
  // a close-up of something Claude built from pieces, over the canvas (only while the plan still has it)
  const closeUps = useMemo(() => closeUpChoices(plan), [plan]);
  const [closeUpAsked, setCloseUp] = useState<View3dShot | null>(null);
  const closeUp = closeUps.some((c) => c.shot === closeUpAsked) ? closeUpAsked : null;

  // the scene's levels (lowest first); before a scene, or without one, the plan's in the same order
  const levelOptions =
    header?.levels ??
    plan.levels
      .map((l, i) => ({ l, i }))
      .sort((a, b) => a.l.elevation - b.l.elevation || a.i - b.i)
      .map(({ l }, index) => ({ id: l.id, name: l.name, index, bounds: null }));
  const cutIndex = cutLevelId === null ? null : levelOptions.findIndex((l) => l.id === cutLevelId);
  const cut = cutIndex === null || cutIndex < 0 ? null : cutIndex;
  const ready = state.kind === "ready" && !noGl;
  const next = state.kind === "ready" ? state.next : undefined;
  // a close-up is of what is on screen, and asks main for its own scene, which would stop one on its way
  const closeUpReady = noGl || (ready && next?.kind !== "loading");
  const closeUpTarget: SceneTarget =
    noGl || shown === null || header === null
      ? target
      : { version: shown, ...(header.trueColour != null ? { colour: true } : {}) };
  const range = ready ? cutRange(header, cut) : null;

  // the filters follow the tab's choices (and are applied again to a new scene)
  useEffect(() => {
    api.current?.setCutLevel(cut);
  }, [cut, header]);
  useEffect(() => {
    api.current?.setRoofsHidden(roofsHidden);
  }, [roofsHidden, header]);
  useEffect(() => {
    api.current?.setHiddenClasses(hiddenClasses);
  }, [hiddenClasses, header]);
  // the cut height applies while it is offered (roofs off, a level taller than a storey and its roof)
  const cutOffered = range !== null && roofsHidden;
  useEffect(() => {
    api.current?.setCutHeight(cutOffered ? cutHeight : null);
  }, [cutHeight, cutOffered, header]);
  // a level picked on the tabs is framed (the camera turns to look into it); "All levels" keeps the camera
  const lastCut = useRef(cutLevelId);
  useEffect(() => {
    if (lastCut.current === cutLevelId) return;
    lastCut.current = cutLevelId;
    if (cut !== null && ready) api.current?.frameLevel(cut);
  }, [cutLevelId, cut, ready]);

  // test builds only (`--mode test`): the e2e suite reads the tab's viewer (its last frame and its filters)
  useEffect(() => {
    if (import.meta.env.MODE !== "test") return;
    (window as unknown as { __slabyrinthView3dTab?: unknown }).__slabyrinthView3dTab = {
      api: api.current,
      state: state.kind,
      noGl,
    };
  });

  const notes: Note[] = [];
  if (state.kind === "lost")
    notes.push({
      id: "lost",
      busy: true,
      text: "Your graphics card was reset. The view comes back by itself.",
    });
  if (header && state.kind !== "error") {
    const b = boxesNote(header, openSettings, bannerShown);
    if (detail && detail.inFlight > 0 && b?.id !== "reading")
      notes.push({
        id: "detail",
        busy: true,
        text: `Loading 3D pieces: ${detail.resident.toLocaleString()} of ${detail.total.toLocaleString()}. Plain boxes until they arrive.`,
      });
    if (b) notes.push(b);
    // (colours that could not be changed are said by the strip)
    const switching = (header.trueColour != null) !== realColours;
    const c = switching && next?.kind === "failed" ? null : coloursNote(header, realColours);
    if (c) notes.push(c);
    if (header.limited !== null) notes.push({ id: "limited", text: header.limited });
    else if (far && detailChosen === "low")
      notes.push({
        id: "far",
        text: "3D detail is set to Low, so far parts are plain blocks.",
        action: {
          label: "Change in Settings",
          run: () => {
            openSettings("ai");
          },
        },
      });
    else if (far) notes.push({ id: "far", text: "Far parts are simplified to keep the 3D view smooth." });
  }

  // what is hidden right now, in one line with one way back
  const hiddenWords: string[] = [];
  if (cut !== null)
    for (const l of levelsAbove(plan, levelOptions[cut]?.id ?? ""))
      hiddenWords.push(`${levelShort(plan, l.id)} ${l.name}`);
  if (roofsHidden) hiddenWords.push("roofs");
  if (range && roofsHidden && cutHeight !== null)
    hiddenWords.push(`everything above ${String(Math.round((cutHeight - range.floor) * 5))} ft`);
  for (const c of header?.classes ?? [])
    if (hiddenClasses.includes(c.id as ColourClass) && c.id !== "roof")
      hiddenWords.push(c.label.toLowerCase());
  if (ready && hiddenWords.length > 0)
    notes.unshift({
      id: "hidden",
      icon: "eyeOff",
      text: `Hidden: ${hiddenWords.join(", ")}.`,
      action: {
        label: "Show everything",
        run: () => {
          const v = useView3d.getState();
          v.setCutLevel(null);
          v.setRoofsHidden(false);
          v.showAllClasses();
          v.setCutHeight(null);
        },
      },
    });

  const allBoxes = header !== null && header.boxes.pieces >= header.counts.instances;
  // what the tab describes: the version on screen, or the one asked for while there is none
  const onScreen = noGl ? version : (shown ?? version);
  const stop = (): void => {
    source.cancel();
  };
  const retry = (): void => {
    api.current?.show(target);
  };
  const roofSeen = header !== null && ((seen >>> header.classes.findIndex((c) => c.id === "roof")) & 1) === 1;
  const showKey = !noGl;
  // the panels describe the colours of the scene drawn, which follow the choice once its scene is here; a scene of
  // boxes only (no TaleSpire, 3D pieces off) has no real colours to show and is drawn by kind
  const none = header !== null && onlyByKind(header);
  const drawnReal = header !== null && header.trueColour != null && !allBoxes && !none;

  return (
    <>
      <div className="toolbar v3tools" role="toolbar" aria-label="3D view">
        <div className="tgroup">
          <button
            className="tool"
            disabled={!ready}
            title="Frame the whole map (0)"
            onClick={() => api.current?.frameAll()}
          >
            <Icon name="fit" />
            <span className="tool__label">Frame all</span>
          </button>
          <button
            className="tool"
            disabled={!ready}
            title="Look straight down (T)"
            onClick={() => api.current?.topDown()}
          >
            <Icon name="topDown" />
            <span className="tool__label">Top-down</span>
          </button>
        </div>
        <span className="tsep" aria-hidden="true" />
        <div className="tgroup">
          <button
            className={`tool${roofsHidden ? " tool--on" : ""}`}
            aria-pressed={roofsHidden}
            disabled={!ready || !roofSeen}
            title={
              !ready || roofSeen ? "Hide the roofs to look inside buildings (R)" : "This map has no roofs"
            }
            onClick={() => {
              useView3d.getState().setRoofsHidden(!roofsHidden);
            }}
          >
            <Icon name="roof" />
            <span className="tool__label">Hide roofs</span>
          </button>
          {range && roofsHidden && <CutHeight range={range} disabled={!ready} />}
        </div>
        <span className="tsep" aria-hidden="true" />
        <ColoursSwitch disabled={state.kind === "error" && !noGl} none={none} />
        {closeUps.length > 0 && (
          <>
            <span className="tsep" aria-hidden="true" />
            <select
              className="select"
              aria-label="Close-up"
              title="A close-up of something Claude built from pieces, as Claude sees it"
              value={closeUp ?? ""}
              disabled={!closeUpReady}
              onChange={(e) => {
                const v = e.target.value;
                setCloseUp(v === "" ? null : (v as View3dShot));
              }}
            >
              <option value="">No close-up</option>
              {closeUps.map((c) => (
                <option key={c.shot} value={c.shot}>
                  {c.label}
                </option>
              ))}
            </select>
          </>
        )}
        <span className="toolbar__sp" />
        <span className="toolbar__txt v3tools__what">
          {state.kind === "loading" && !noGl ? (
            <>Loading v{version}…</>
          ) : state.kind === "error" && shown === null && !noGl ? (
            <>v{version} isn&apos;t loaded</>
          ) : (
            <>
              <b>v{onScreen}</b>
              {onScreen !== head ? " (an older version)" : ""} as TaleSpire will get it
            </>
          )}
        </span>
        <span className="tsep" aria-hidden="true" />
        <ControlsButton />
      </div>
      <div
        className={`v3content${!showKey ? " v3content--nokey" : keyCollapsed ? " v3content--keyless" : ""}`}
      >
        <div
          className="v3stage"
          onKeyDown={(e) => {
            if (!(e.target instanceof HTMLCanvasElement) || !api.current) return;
            // Esc clears the engine's selection on the canvas; the card goes with it
            if (e.key === "Escape") setPick(null);
            // Enter on the focused view: what is in the middle of it (the keyboard's click)
            if (e.key !== "Enter") return;
            e.preventDefault();
            const r = e.target.getBoundingClientRect();
            const p = api.current.pickAt(r.left + r.width / 2, r.top + r.height / 2);
            api.current.select(p ? p.id : null);
            setPick(p);
          }}
        >
          <p id="v3-move" className="sr-only">
            {MOVE_SUMMARY}
          </p>
          {noGl ? (
            <StillPicture
              target={target}
              levelId={cut === null ? null : (levelOptions[cut]?.id ?? null)}
              version={version}
            />
          ) : (
            <View3dCanvas
              ref={api}
              {...(createBackend ? { createBackend } : {})}
              source={source}
              target={target}
              detail={detailChosen}
              label={`3D view of v${String(onScreen)}`}
              describedBy="v3-move"
              showError={false}
              onState={(s) => {
                setState(s);
                if (s.kind === "loading") setShown(null);
                if (s.kind === "error" && (s.error.code === "no-webgl2" || s.error.code === "init-failed"))
                  setNoGl(true);
              }}
              onHeader={(h) => {
                setHeader(h);
                setPick(null);
              }}
              onDetail={setDetail}
              onPick={setPick}
              onFrame={(st) => {
                // the version on screen is the one just drawn: a scene has its header before its first picture
                setShown(api.current?.header?.version ?? null);
                const f = st.limited || st.lodChunks[1] > 0 || st.lodChunks[2] > 0;
                setFar((x) => (x === f ? x : f));
                const s = api.current?.classesSeen() ?? 0;
                setSeen((x) => (x === s ? x : s));
              }}
            />
          )}

          {state.kind === "loading" && !noGl && (
            <LoadingCard version={version} progress={state.progress} onStop={stop} />
          )}
          {state.kind === "error" && state.error.code === "source" && (
            <ProblemCard
              error={state.error}
              onRetry={() => {
                setHeader(null);
                retry();
              }}
            />
          )}

          {closeUp !== null && (
            <CloseUpPicture
              target={closeUpTarget}
              shot={closeUp}
              label={closeUps.find((c) => c.shot === closeUp)?.label ?? closeUp}
              onClose={() => {
                setCloseUp(null);
              }}
            />
          )}
          {ready && !hintDismissed && (
            <HintCard version={onScreen} hasKey={showKey && !keyCollapsed} realColours={drawnReal} />
          )}
          {pick && (
            <Readout
              plan={plan}
              pick={pick}
              allBoxes={allBoxes}
              realColours={drawnReal}
              onClear={() => {
                api.current?.select(null);
                setPick(null);
              }}
            />
          )}
          <ul className="v3notes" role="status" aria-live="polite" aria-label="3D view status">
            {/* (the other colours of the same version are quick: a line below says so while they are on their way) */}
            {next && shown !== null && (next.kind === "failed" || version !== shown) && (
              <NextStrip next={next} version={version} shown={shown} onStop={stop} onRetry={retry} />
            )}
            {notes.map((n) => (
              <li key={n.id} className="v3notes__item">
                {n.busy === true ? (
                  <span className="spinner" aria-hidden="true" />
                ) : (
                  <Icon name={n.icon ?? "info"} size="sm" className="v3notes__icon" />
                )}
                <span>{n.text}</span>
                {n.action && (
                  <button className="btn btn--sm" onClick={n.action.run}>
                    {n.action.label}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!noGl && <NavCluster api={api} disabled={!ready} />}
        </div>
        {showKey &&
          (keyCollapsed ? (
            <button
              className="keyrail"
              aria-label="Show colour key (Ctrl+])"
              title="Show colour key (Ctrl+])"
              onClick={() => {
                toggleKey(true);
              }}
            >
              <Icon name="left" />
            </button>
          ) : (
            <ColourKey header={header} seen={seen} disabled={!ready} realColours={drawnReal} />
          ))}
      </div>
    </>
  );
}
