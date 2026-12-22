/** projectStore (architecture §6.3): mirror of the open project's snapshot plus the Home project list. */
import { create } from "zustand";
import { countPlanRooms, levelTabOrder } from "@slabyrinth/core";
import type { DesignBrief, MapPlan } from "@slabyrinth/core";
import type { IpcEvents, IpcRequests, ProjectSnapshot } from "../../shared/ipc";
import type { ProjectFile } from "../../shared/project";
import { call } from "../bridge/client";

export type ProjectListEntry = IpcRequests["project:list"]["res"][number];
export type VersionRow = ProjectSnapshot["versions"][number];
export type UiResume = ProjectFile["ui"];
export type PasteGuideResume = NonNullable<ProjectFile["pasteGuide"]>;

interface ProjectState {
  snap: ProjectSnapshot | null;
  list: ProjectListEntry[] | null;
  /** "failed": main has tried more than once, and goes on trying. */
  saveState: "saved" | "saving" | "failed";
  /** What main said last about the open map's file. */
  heard: IpcEvents["project:changed"] | null;
  /** Resume state from the snapshot (ProjectFile.ui / pasteGuide). */
  resume: { ui: UiResume | null; pasteGuide: PasteGuideResume | null };
  /** The head before the last plan:changed (for "changed rooms pulse"). */
  prevHead: number;
  setSnapshot: (s: ProjectSnapshot | null) => void;
  refresh: () => Promise<void>;
  loadList: () => Promise<void>;
  applyPlanChanged: (e: IpcEvents["plan:changed"]) => void;
  applyProjectChanged: (e: IpcEvents["project:changed"]) => void;
  setBrief: (b: DesignBrief) => void;
  saveUi: (ui: Partial<Omit<UiResume, "lastActivityAt">>) => void;
  savePasteGuide: (p: PasteGuideResume) => void;
}

let uiTimer: ReturnType<typeof setTimeout> | null = null;
let pendingUi: Partial<Omit<UiResume, "lastActivityAt">> = {};
let pendingUiProject: string | null = null;
/** Project switches in flight (`switchProject`): no view state is sent meanwhile. */
let switching = 0;
/** This window is opening, making or closing a map itself. */
export const projectSwitching = (): boolean => switching > 0;

/**
 * Sends view state for the open project (project:setUiState names no project: main takes it for the project it last
 * handed the renderer and drops it otherwise). Nothing is sent while a project switch is in flight, so a save sent
 * before the switch is handled before it, never after.
 */
function sendUiState(req: IpcRequests["project:setUiState"]["req"]): void {
  if (switching > 0) return;
  call("project:setUiState", req).catch((e: unknown) => {
    console.warn("[slabyrinth] could not save the view state", e);
  });
}

/** Sends the pending view state now, if it is for the project still open. */
function flushUi(snapProjectId: string | null): void {
  if (uiTimer !== null) clearTimeout(uiTimer);
  uiTimer = null;
  const payload = { ...pendingUi };
  pendingUi = {};
  if (snapProjectId === null || snapProjectId !== pendingUiProject || Object.keys(payload).length === 0)
    return;
  sendUiState({ ui: payload });
}

/** The switch asked for last (settled when `switching` is 0). */
let lastSwitch: Promise<unknown> = Promise.resolve();

/**
 * Every call that opens, creates or closes a project goes through here: the pending view state of the project being
 * left is sent first (it is that project's), and no view state is sent until the switch is done. Switches take turns:
 * one may be several calls (a rename on the home screen opens its map, renames it and closes it), and the close must
 * not land on a map opened meanwhile.
 */
export async function switchProject<T>(go: () => Promise<T>): Promise<T> {
  flushUi(useProject.getState().snap?.projectId ?? null);
  const before = switching > 0 ? lastSwitch : null;
  switching++;
  for (const l of switchListeners) l("begin");
  try {
    // (with none in flight it starts at once: a request made right after it must not overtake it)
    const mine = before ? before.then(go, go) : go();
    lastSwitch = mine;
    return await mine;
  } finally {
    switching--;
    for (const l of switchListeners) l("end");
  }
}

const switchListeners: Array<(phase: "begin" | "end") => void> = [];

/**
 * Hears every project switch: "begin" before the request goes out, "end" once it settled (also when it was cancelled
 * or failed). The chat store listens so that no queued message is sent while the open project is changing.
 */
export function onProjectSwitch(listener: (phase: "begin" | "end") => void): void {
  switchListeners.push(listener);
}

/** Saves a resume value other than the view (the PNG export options) for the open project. */
export function saveProjectUiState(req: Omit<IpcRequests["project:setUiState"]["req"], "ui">): void {
  sendUiState(req);
}

/** The snapshot asked for last (`refresh`). */
let newestRefresh: Promise<void> = Promise.resolve();

export const useProject = create<ProjectState>((set, get) => ({
  snap: null,
  list: null,
  saveState: "saved",
  heard: null,
  resume: { ui: null, pasteGuide: null },
  prevHead: 0,
  setSnapshot: (snap) => {
    set({
      snap,
      saveState: snap?.dirty === true ? "saving" : "saved",
      heard: snap && { dirty: snap.dirty, filePath: snap.filePath, name: snap.name },
      prevHead: snap?.head ?? 0,
      resume: { ui: snap?.ui ?? null, pasteGuide: snap?.pasteGuide ?? null },
    });
  },
  refresh: () => {
    if (get().snap === null) return Promise.resolve();
    const mine: Promise<void> = call("project:snapshot", undefined).then(async (snap) => {
      // Asked again meanwhile, because something changed: this answer may be from before that (a version made since
      // would be gone for a moment). The newest one counts, for whoever waited for this one too.
      if (newestRefresh === mine) set({ snap });
      else await newestRefresh;
    });
    newestRefresh = mine;
    return mine;
  },
  loadList: async () => {
    set({ list: await call("project:list", undefined) });
  },
  applyPlanChanged: (e) => {
    const snap = get().snap;
    if (!snap) return;
    const versions = snap.versions.some((v) => v.number === e.version.number)
      ? snap.versions
      : [...snap.versions, e.version];
    set({ prevHead: snap.head, snap: { ...snap, head: e.head, plan: e.plan, versions } });
    // undone/approved pointers are not in the event: re-read the snapshot (cheap, local).
    void get().refresh();
  },
  applyProjectChanged: (e) => {
    const { snap, heard, saveState } = get();
    if (!snap) return;
    // Main says each thing once. The same again, still dirty, is its word for a save that goes on failing
    // (projectService.ts saveFailed); it stands until a save goes well.
    const again = heard?.dirty === true && heard.name === e.name && heard.filePath === e.filePath;
    set({
      heard: e,
      saveState: !e.dirty ? "saved" : again || saveState === "failed" ? "failed" : "saving",
      snap: { ...snap, name: e.name, filePath: e.filePath, dirty: e.dirty },
    });
  },
  setBrief: (brief) => {
    const snap = get().snap;
    if (snap) set({ snap: { ...snap, brief } });
  },
  saveUi: (ui) => {
    // pending view state belongs to the project it was made in: another project opening drops it
    const projectId = get().snap?.projectId ?? null;
    if (pendingUiProject !== projectId) pendingUi = {};
    pendingUiProject = projectId;
    pendingUi = { ...pendingUi, ...ui };
    if (uiTimer !== null) clearTimeout(uiTimer);
    // main stamps lastActivityAt itself and rejects it in requests
    uiTimer = setTimeout(() => {
      flushUi(get().snap?.projectId ?? null);
    }, 600);
  },
  savePasteGuide: (p) => {
    set({ resume: { ...get().resume, pasteGuide: p } });
    sendUiState({ pasteGuide: p });
  },
}));

// ───────────── derived helpers ─────────────

export function phaseOf(snap: ProjectSnapshot | null): "brief" | "plan" | "build" {
  if (!snap || snap.head === 0) return "brief";
  return snap.approvedVersion !== null ? "build" : "plan";
}

/** Rooms on a level (or the plan): room-like areas, keyed or not, plus anything explicitly numbered (core isRoomArea). */
export function roomCount(plan: MapPlan | null, levelId?: string): number {
  return countPlanRooms(plan, levelId);
}

/**
 * Cost attributable to each version (by number). PlanVersion.cost is stored as the running cost of the turn when
 * the version was committed, so it is differenced here: the turn's cost since the previous version in the same
 * turn (first version of a turn: since the turn started). Turns come from the version's assistant message in
 * `items`; for versions whose message is no longer in the conversation (archived), an immediately preceding AI
 * version with a running cost not above this one is taken to be the same turn. Versions without a cost are absent.
 */
export function versionCosts(
  versions: ReadonlyArray<Pick<VersionRow, "number" | "author" | "messageId" | "cost">>,
  items: ReadonlyArray<{ type: string; id: string; turnId?: string }>,
): Map<number, number> {
  const turnOf = new Map<string, string>();
  for (const it of items)
    if (it.type === "assistant" && it.turnId !== undefined) turnOf.set(it.id, it.turnId);
  const out = new Map<number, number>();
  const lastInTurn = new Map<string, number>();
  let prev: { turn: string | undefined; ai: boolean; cost: number | undefined } | null = null;
  for (const v of [...versions].sort((a, b) => a.number - b.number)) {
    const turn = v.messageId !== undefined ? turnOf.get(v.messageId) : undefined;
    const running = v.cost?.amount;
    if (running !== undefined) {
      let before = 0;
      if (turn !== undefined) before = lastInTurn.get(turn) ?? 0;
      else if (
        prev?.turn === undefined &&
        prev?.ai === true &&
        v.author === "ai" &&
        prev.cost !== undefined &&
        prev.cost <= running
      )
        before = prev.cost;
      out.set(v.number, Math.max(0, running - before));
      if (turn !== undefined) lastInTurn.set(turn, running);
    }
    prev = { turn, ai: v.author === "ai", cost: running };
  }
  return out;
}

/** The plan's levels in tab order (core levelTabOrder, the order of the "L1", "L2"… labels). */
export function orderedLevels(plan: MapPlan | null): MapPlan["levels"] {
  return plan ? levelTabOrder(plan.levels, plan.entryLevel) : [];
}

export function levelShort(plan: MapPlan | null, levelId: string): string {
  const i = orderedLevels(plan).findIndex((l) => l.id === levelId);
  return i < 0 ? levelId : `L${i + 1}`;
}

export function latestBuild(snap: ProjectSnapshot | null): ProjectSnapshot["builds"][number] | null {
  return snap?.builds.at(-1) ?? null;
}
