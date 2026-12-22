/** Cross-store user actions (each one IPC call + store updates). Components call these, never IPC directly. */
import type { IpcRequests, ProjectSnapshot } from "../../shared/ipc";
import { call, errorMessage, tryCall, type Req, type Res } from "../bridge/client";
import { useApp } from "../stores/app";
import { useBuild } from "../stores/build";
import { useChat } from "../stores/chat";
import { useMap } from "../stores/map";
import { orderedLevels, phaseOf, projectSwitching, switchProject, useProject } from "../stores/project";
import { unsentText } from "../stores/queue";
import { useView3d } from "../stores/view3d";

function fail(lead: string, e: unknown): void {
  useApp.getState().toast({ lead, body: errorMessage(e), tone: "error", ms: 6000 });
}

/**
 * An IPC call fired from a click or an effect: `then` gets the value; a failure is shown to the GM as a toast led by
 * `failLead` and never becomes an unhandled rejection. The renderer lint refuses `void call(...)`: use this (or
 * `tryCall`, which returns a Result) instead.
 */
export function run<C extends keyof IpcRequests>(
  channel: C,
  req: Req<C>,
  failLead: string,
  then?: (value: Res<C>) => void,
): Promise<void> {
  return call(channel, req).then(
    (value) => {
      then?.(value);
    },
    (e: unknown) => {
      fail(failLead, e);
    },
  );
}

/** Whatever rejects without a handler is logged and shown, never silent (installed once by app/boot.ts). */
export function reportUnhandled(e: unknown): void {
  console.error("[slabyrinth] unhandled failure", e);
  fail("Something didn't work.", e);
}

/**
 * Queued messages never follow the GM out of a project: none is sent, and their words are already in that project's
 * saved draft (the composer saves the queue with it). This says so, once, when a queue is left behind.
 */
function noteUnsentQueue(): void {
  const n = useChat.getState().queue.length;
  if (n === 0) return;
  useApp.getState().toast({
    lead: n === 1 ? "1 queued message wasn't sent." : `${n} queued messages weren't sent.`,
    body: "They're in that map's message box, ready when you go back.",
    ms: 6000,
  });
}

export function openSnapshot(snap: ProjectSnapshot): void {
  if (useProject.getState().snap?.projectId !== snap.projectId) noteUnsentQueue();
  useMap.getState().reset();
  useView3d.getState().resetView();
  useBuild.getState().reset();
  useProject.getState().setSnapshot(snap);
  useChat
    .getState()
    .hydrate(
      snap.conversation.items,
      snap.conversation.meta,
      snap.conversation.selection,
      snap.busy?.turnId ?? null,
    );
  const resume = useProject.getState().resume.ui;
  const levels = orderedLevels(snap.plan);
  const levelId =
    resume?.levelId !== undefined && levels.some((l) => l.id === resume.levelId)
      ? resume.levelId
      : levels[0]?.id;
  if (levelId !== undefined) useMap.getState().setLevel(levelId);
  const phase = phaseOf(snap);
  useMap
    .getState()
    .setTab(
      resume?.tab ??
        (phase === "build" && snap.builds.length > 0 && snap.approvedVersion === snap.head ? "build" : "map"),
    );
  if (resume?.composerDraft) useChat.getState().setDraft(resume.composerDraft.text);
  useBuild.getState().syncFromSnapshot();
  useApp.getState().setRoute("workspace");
}

/**
 * Main speaks of the map at `filePath` as the open one. When that is not the map on the screen, main opened it on its
 * own: the GM double-clicked its file. The screen, whatever it shows, gives way to it.
 */
export async function showOpenedFile(filePath: string | null): Promise<void> {
  if (useApp.getState().route === "setup" || projectSwitching()) return;
  if (filePath === null || filePath === useProject.getState().snap?.filePath) return;
  const r = await switchProject(() => tryCall("project:snapshot", undefined));
  // (the same map under another path: it was renamed)
  if (r.ok && r.value.projectId !== useProject.getState().snap?.projectId) openSnapshot(r.value);
}

export async function openProject(path?: string): Promise<void> {
  try {
    const snap = await switchProject(() => call("project:open", path !== undefined ? { path } : {}));
    if (snap) openSnapshot(snap);
  } catch (e) {
    fail("Couldn't open that project.", e);
  }
}

export async function newProject(prompt?: string): Promise<void> {
  try {
    const snap = await switchProject(() => call("project:new", {}));
    openSnapshot(snap);
    if (prompt !== undefined) {
      useChat.getState().setDraft(prompt);
      useChat.getState().focusComposer();
    }
  } catch (e) {
    fail("Couldn't create a project.", e);
  }
}

export async function goHome(): Promise<void> {
  if (useProject.getState().snap) {
    const chat = useChat.getState();
    useProject
      .getState()
      .saveUi({ composerDraft: { text: unsentText(chat.queue, chat.draft), references: [] } });
    noteUnsentQueue();
    // nothing queued here may be sent once the project is closed
    chat.clearQueue();
    await switchProject(() => tryCall("project:close", {}));
  }
  useProject.getState().setSnapshot(null);
  useApp.getState().setRoute("home");
  await useProject.getState().loadList();
}

export async function undo(): Promise<void> {
  const r = await tryCall("plan:undo", undefined);
  if (r.ok) useApp.getState().toast({ lead: `Undid that change · back to v${r.value.head}` });
}

export async function redo(): Promise<void> {
  const r = await tryCall("plan:redo", undefined);
  if (r.ok) useApp.getState().toast({ lead: `Redid · now v${r.value.head}` });
}

export async function restoreVersion(v: number): Promise<void> {
  try {
    const r = await call("plan:restore", { version: v });
    useMap.getState().preview(null);
    useApp.getState().toast({ lead: `Restored v${v} as v${r.head}.` });
  } catch (e) {
    fail("Couldn't restore that version.", e);
  }
}

/** Opens the approve popover. It speaks of what is on the map, so the map comes with it. */
export function openApprove(): void {
  useMap.getState().setTab("map");
  useMap.getState().setApprove(true);
}

/**
 * Approves (and builds) a version. `acceptProblems`: the GM has seen its problems and goes on. Resolves to what main
 * refused it for, or null when there is nothing to say.
 */
export async function approve(
  version: number,
  andBuild: boolean,
  acceptProblems: boolean,
): Promise<string[] | null> {
  try {
    const r = await call("plan:approve", { version, ...(acceptProblems ? { acceptProblems } : {}) });
    if (!r.approved) return r.blocking;
    await useProject.getState().refresh();
    useMap.getState().setApprove(false);
    if (andBuild) {
      useMap.getState().setTab("build");
      await useBuild.getState().run(version);
    } else
      useApp.getState().toast({ lead: `Approved v${version}.`, body: "Build it whenever you're ready." });
    return null;
  } catch (e) {
    fail("Couldn't approve.", e);
    return null;
  }
}

export async function editRoomText(id: string, set: Record<string, string | null>): Promise<boolean> {
  try {
    await call("plan:editText", { id, set });
    return true;
  } catch (e) {
    fail("Couldn't save that edit.", e);
    return false;
  }
}

/**
 * Renames the open map (its new name arrives with project:changed). Resolves to what stands in the way, for the name
 * field to say, or null once the map has the name.
 */
export async function renameProject(name: string): Promise<string | null> {
  const r = await tryCall("project:rename", { name });
  return r.ok ? null : r.error.message;
}

/** The same for a map that isn't open: main renames the open map, so this one is opened for as long as it takes. */
export async function renameClosedProject(path: string, name: string): Promise<string | null> {
  try {
    return await switchProject(async () => {
      // the name was left for the Open dialog, and the GM picked a map there: that one stays open
      if ((await tryCall("project:snapshot", undefined)).ok)
        return "Another map was opened first. Rename this one from the home screen.";
      // (null: its file is damaged and the GM turned the backup down)
      if ((await call("project:open", { path })) === null) return null;
      try {
        return await renameProject(name);
      } finally {
        await call("project:close", {});
      }
    });
  } catch (e) {
    return errorMessage(e);
  }
}

export async function copyRoomKey(): Promise<void> {
  try {
    await call("export:roomKeyMarkdown", { copyToClipboard: true });
    useApp
      .getState()
      .toast({ lead: "Room key copied.", body: "Markdown for every level is on your clipboard." });
  } catch (e) {
    fail("Couldn't copy the room key.", e);
  }
}

/** Sends a prepared message (e.g. "Ask Slabyrinth to fix"), bypassing the composer draft. */
export async function sendPrepared(text: string, intent: "chat" | "plan" | "auto" = "plan"): Promise<void> {
  try {
    await useChat.getState().send({ text, intent });
  } catch (e) {
    fail("Couldn't send that.", e);
  }
}
