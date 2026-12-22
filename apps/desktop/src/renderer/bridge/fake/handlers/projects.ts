/** The fake main's project channels: new, open, rename, copy, trash, close, list (with thumbnails), UI state. */
import { firstFreeName, nameProblem, tidyName } from "../../../../shared/mapName";
import { fakePath, newUntitledProject, type FakeProject } from "../fixtures";
import type { FakeState, HandlerGroup } from "../state";
import { fail } from "../state";
import { thumbnail } from "../thumbs";

type ProjectChannels =
  | "project:new"
  | "project:open"
  | "project:saveCopyAs"
  | "project:rename"
  | "project:duplicate"
  | "project:trash"
  | "project:revealInFolder"
  | "project:close"
  | "project:snapshot"
  | "project:list"
  | "project:setUiState"
  | "project:importPlan"
  | "project:exportPlan";

export function projectHandlers(s: FakeState): HandlerGroup<ProjectChannels> {
  const byPath = (path: string | undefined): FakeProject | undefined =>
    [...s.projects.values()].find((x) => x.path === path);
  const names = (except?: FakeProject): string[] =>
    [...s.projects.values()].filter((p) => p !== except).map((p) => p.name);
  const freeName = (wanted: string): Promise<string> =>
    firstFreeName(wanted, (name) => nameProblem(name, names()) === null);
  const addCopy = async (src: FakeProject, wanted: string): Promise<FakeProject> => {
    const copy: FakeProject = structuredClone(src);
    copy.id = `${src.id}-copy-${crypto.randomUUID()}`;
    copy.name = await freeName(wanted);
    copy.path = fakePath(copy.name);
    s.projects.set(copy.id, copy);
    return copy;
  };
  return {
    "project:new": async ({ name }) => {
      const p = newUntitledProject(
        `untitled-${crypto.randomUUID()}`,
        await freeName(tidyName(name ?? "") || "Untitled map"),
      );
      p.conversation.selection = { ...s.settings.defaultSelection };
      s.projects.set(p.id, p);
      s.openId = p.id;
      s.touch(p);
      s.emit("project:changed", { dirty: false, filePath: p.path, name: p.name });
      return s.snapshot(p);
    },
    "project:open": ({ path }) => {
      let file = path;
      while (file !== undefined && !byPath(file) && s.movedTo.has(file)) file = s.movedTo.get(file);
      const p = byPath(file);
      if (!p) {
        if (path === undefined) return null; // dialog cancelled
        return fail("not_found", "That file isn't a Slabyrinth project.");
      }
      s.openId = p.id;
      s.emit("project:changed", { dirty: false, filePath: p.path, name: p.name });
      return s.snapshot(p);
    },
    // (the save dialog's answer is the file name it suggests)
    "project:saveCopyAs": async () => ({ path: (await addCopy(s.open(), `${s.open().name} copy`)).path }),
    "project:rename": ({ name }) => {
      const p = s.open();
      const clean = tidyName(name);
      const problem = nameProblem(clean, names(p));
      if (problem !== null) return fail("validation", problem);
      const oldPath = p.path;
      p.name = clean;
      p.path = fakePath(clean);
      s.movedTo.delete(p.path);
      if (p.path !== oldPath) s.movedTo.set(oldPath, p.path);
      s.recent = s.recent.map((x) => (x === oldPath ? p.path : x));
      s.emit("project:changed", { dirty: false, filePath: p.path, name: clean });
    },
    "project:duplicate": async ({ path }) => {
      const src = byPath(path);
      if (!src) return fail("not_found", "Project not found.");
      const copy = await addCopy(src, `${src.name} (copy)`);
      s.touch(copy);
      return { path: copy.path };
    },
    "project:trash": ({ path }) => {
      const p = byPath(path);
      if (p) s.projects.delete(p.id);
      s.recent = s.recent.filter((x) => x !== path);
    },
    "project:revealInFolder": () => undefined,
    "project:close": () => {
      s.openId = null;
      return { closed: true };
    },
    "project:snapshot": () => s.snapshot(s.open()),
    "project:list": async () => {
      const rows = [...s.projects.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return Promise.all(
        rows.map(async (p) => {
          const e = s.listEntry(p);
          const plan = s.planAt(p, p.history.head);
          const png = plan ? await thumbnail(plan, `${p.id}@${p.history.head}`) : undefined;
          return png !== undefined ? { ...e, thumbnailPng: png } : e;
        }),
      );
    },
    "project:setUiState": ({ ui, pasteGuide, pngExport }) => {
      const p = s.open();
      const cur = s.uiState.get(p.id) ?? { ui: { tab: "map" }, pasteGuide: null, pngExport: null };
      if (pngExport !== undefined) cur.pngExport = structuredClone(pngExport);
      if (ui !== undefined) cur.ui = { ...cur.ui, ...ui };
      if (pasteGuide !== undefined) cur.pasteGuide = pasteGuide;
      s.uiState.set(p.id, cur);
    },
    "project:importPlan": () => null,
    "project:exportPlan": () => ({ path: `${s.open().path.replace(/\.slabyrinth$/, "")}.plan.json` }),
  };
}
