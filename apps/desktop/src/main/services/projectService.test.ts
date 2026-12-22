import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FIXTURE_PLAN } from "../fixturePlan";
import { corePort, projectRig, type ProjectRig } from "./testing/helpers";

let rig: ProjectRig | null = null;
afterEach(async () => {
  if (rig) {
    await rig.projects.close({}).catch(() => undefined);
    await fsp.rm(rig.dir, { recursive: true, force: true });
  }
  rig = null;
});

const read = async (f: string): Promise<Record<string, unknown>> =>
  JSON.parse(await fsp.readFile(f, "utf8")) as Record<string, unknown>;

/** The start of a PNG (base64): all of it that says how large it is. */
const pngHead = (width: number, height: number): string => {
  const b = Buffer.alloc(33);
  b.write("\x89PNG\r\n\x1a\n\0\0\0\rIHDR", "latin1");
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b.toString("base64");
};

describe("ProjectService: files", () => {
  it("creates a project file in the projects folder, locks it, and lists it as recent", async () => {
    rig = await projectRig();
    const snap = await rig.projects.create({ name: "The Drowned Abbey" });
    expect(snap.filePath).toBe(path.join(rig.dir, "Projects", "The Drowned Abbey.slabyrinth"));
    expect(snap.conversation.phase).toBe("brief");
    expect(snap.dirty).toBe(false);
    expect(fs.existsSync(`${snap.filePath as string}.lock`)).toBe(true);
    const file = await read(snap.filePath as string);
    expect(file["format"]).toBe("slabyrinth/project@1");
    expect(JSON.stringify(file)).not.toMatch(/apiKey|sk-ant/);
    expect(rig.settings.get().projects.recent[0]).toBe(snap.filePath);
    // A second project with the same name gets a free one, and the file has it too.
    const second = await rig.projects.create({ name: "The Drowned Abbey" });
    expect(second.name).toBe("The Drowned Abbey 2");
    expect(second.filePath).toBe(path.join(rig.dir, "Projects", "The Drowned Abbey 2.slabyrinth"));
    expect(fs.existsSync(`${snap.filePath as string}.lock`)).toBe(false); // first one was closed
  });

  it("boot → create → change → close → reopen restores the same state", async () => {
    rig = await projectRig();
    const snap = await rig.projects.create({ name: "Resume me" });
    rig.projects.commitVersion({
      plan: FIXTURE_PLAN,
      author: "ai",
      summary: "First draft",
      cause: { type: "create" },
    });
    rig.projects.updateBrief({ tone: "grim" });
    const png = {
      scope: "all" as const,
      style: "print",
      pxPerSquare: 70,
      grid: true,
      numbers: true,
      names: false,
      gmLayer: false,
      keyPanel: true,
    };
    rig.projects.setUiState({
      ui: { tab: "build", levelId: "l1", zoom: 2 },
      pasteGuide: { buildId: "b1", currentStep: 2 },
      pngExport: png,
    });
    const conv = snap.conversation.id;
    rig.projects.appendItems(conv, [
      { type: "user", id: "u1", text: "hello", createdAt: new Date().toISOString() },
    ]);
    await rig.projects.close({});
    const reopened = await rig.projects.open({ path: snap.filePath as string });
    expect(reopened?.head).toBe(1);
    expect(reopened?.plan?.title).toBe("The Fake Crypt");
    expect(reopened?.brief.tone).toEqual({ value: "grim", source: "user" });
    expect(reopened?.conversation.items.map((i) => i.id)).toEqual(["u1"]);
    expect(rig.projects.getProject()?.ui).toMatchObject({ tab: "build", levelId: "l1", zoom: 2 });
    // Resume state comes back in the snapshot.
    expect(reopened?.ui).toMatchObject({ tab: "build", levelId: "l1", zoom: 2 });
    expect(reopened?.pasteGuide).toEqual({ buildId: "b1", currentStep: 2 });
    expect(reopened?.pngExport).toEqual(png);
  });

  it("view state from the renderer lands only in the project the renderer was handed", async () => {
    rig = await projectRig();
    const a = rig.projects.handedToRenderer(await rig.projects.create({ name: "A" }));
    rig.projects.setUiStateFromRenderer({ ui: { zoom: 2 } });
    expect(rig.projects.getProject()?.ui.zoom).toBe(2);
    // main opens B on its own (a file opened from the OS): the renderer still shows A, its save is dropped
    const b = await rig.projects.create({ name: "B" });
    rig.projects.setUiStateFromRenderer({ ui: { zoom: 5 } });
    expect(rig.projects.getProject()?.ui.zoom).not.toBe(5);
    // once the renderer has B's snapshot, its saves are B's
    rig.projects.handedToRenderer(rig.projects.snapshot());
    rig.projects.setUiStateFromRenderer({ ui: { zoom: 3 } });
    expect(rig.projects.getProject()?.ui.zoom).toBe(3);
    await rig.projects.close({});
    const reopenedA = await rig.projects.open({ path: a.filePath as string });
    expect(reopenedA?.ui).toMatchObject({ zoom: 2 });
    expect(b.projectId).not.toBe(a.projectId);
  });

  it("starts a new project's brief with the default game system from settings", async () => {
    rig = await projectRig();
    expect((await rig.projects.create({ name: "No system" })).brief.system).toBeUndefined();
    await rig.settings.update({ defaultSystem: { system: "other", otherName: "Pathfinder 2e" } });
    await rig.settings.update({ defaultSystem: { system: "dnd5e" } });
    expect(rig.settings.get().defaultSystem).toEqual({ system: "dnd5e" }); // replaced whole, not merged
    expect((await rig.projects.create({ name: "5e" })).brief.system).toEqual({
      value: "dnd5e",
      source: "user",
    });
  });

  it("autosaves after the debounce and reports dirty → clean", async () => {
    rig = await projectRig({ autosaveDelayMs: 30 });
    const snap = await rig.projects.create({ name: "Autosave" });
    rig.projects.updateBrief({ tone: "eerie" });
    expect(rig.projects.snapshot().dirty).toBe(true);
    // the debounced autosave cleans the project on its own (no flush): wait for that, not for a fixed time
    await vi.waitFor(() => {
      expect(rig?.projects.snapshot().dirty).toBe(false);
    });
    const file = await read(snap.filePath as string);
    expect((file["brief"] as Record<string, unknown>)["tone"]).toEqual({ value: "eerie", source: "user" });
    const changes = rig.emit.events
      .filter((e) => e.channel === "project:changed")
      .map((e) => (e.payload as { dirty: boolean }).dirty);
    expect(changes).toContain(true);
    expect(changes[changes.length - 1]).toBe(false);
  });

  it("refuses a newer format and non-project files", async () => {
    rig = await projectRig();
    const newer = path.join(rig.dir, "newer.slabyrinth");
    await fsp.writeFile(newer, JSON.stringify({ format: "slabyrinth/project@1", formatVersion: 99 }));
    rig.dialogs.next.openFile = newer; // picked in the native open dialog
    await expect(rig.projects.open({})).rejects.toMatchObject({
      code: "validation",
      message: expect.stringContaining("newer version") as unknown,
    });
    const junk = path.join(rig.dir, "junk.slabyrinth");
    await fsp.writeFile(junk, JSON.stringify({ hello: 1 }));
    rig.dialogs.next.openFile = junk;
    await expect(rig.projects.open({})).rejects.toMatchObject({
      message: "That file isn't a Slabyrinth project.",
    });
  });

  it("refuses a map from a newer app version with a plain message and leaves the file untouched", async () => {
    rig = await projectRig();
    const current = await rig.projects.create({ name: "Still open" });
    const sub = path.join(rig.dir, "from-the-future");
    await fsp.mkdir(sub);
    // A complete-looking file from a future format (fields this build doesn't know), plain and gzipped.
    const future = {
      ...(await read(current.filePath as string)),
      formatVersion: 2,
      name: "Future map",
      "x-new": { stamps: [1, 2, 3] },
    };
    const plain = path.join(sub, "future.slabyrinth");
    const zipped = path.join(sub, "future-gz.slabyrinth");
    await fsp.writeFile(plain, JSON.stringify(future));
    await fsp.writeFile(zipped, gzipSync(Buffer.from(JSON.stringify(future))));
    const before = new Map<string, Buffer>();
    for (const f of [plain, zipped]) before.set(f, await fsp.readFile(f));
    const stats = new Map<string, number>();
    for (const f of [plain, zipped]) stats.set(f, (await fsp.stat(f)).mtimeMs);

    for (const f of [plain, zipped]) {
      rig.dialogs.next.openFile = f; // picked in the native open dialog
      await expect(rig.projects.open({})).rejects.toMatchObject({
        code: "validation",
        message: "This map was made with a newer version of Slabyrinth. Update to open it.",
      });
    }
    await rig.projects.flush();
    // Byte-for-byte unchanged, never rewritten, and no lock, backup or migration copy next to it.
    for (const f of [plain, zipped]) {
      expect((await fsp.readFile(f)).equals(before.get(f) as Buffer)).toBe(true);
      expect((await fsp.stat(f)).mtimeMs).toBe(stats.get(f));
    }
    expect((await fsp.readdir(sub)).sort()).toEqual(["future-gz.slabyrinth", "future.slabyrinth"]);
    // The map that was open stays open.
    expect(rig.projects.snapshot().name).toBe("Still open");
  });

  it("reads gzip project files and preserves unknown x-* keys", async () => {
    rig = await projectRig();
    const snap = await rig.projects.create({ name: "Zipped" });
    const file = snap.filePath as string;
    await rig.projects.close({});
    const json = await read(file);
    json["x-future"] = { keep: true };
    await fsp.writeFile(file, gzipSync(Buffer.from(JSON.stringify(json))));
    await rig.projects.open({ path: file });
    rig.projects.updateBrief({ tone: "x" });
    await rig.projects.flush();
    expect((await read(file))["x-future"]).toEqual({ keep: true });
  });

  it("runs core's migration hook for older formats and keeps a pre-migration copy", async () => {
    const migrated: unknown[] = [];
    rig = await projectRig({
      core: corePort({
        migrate: (j) => {
          migrated.push(j);
          return { ...(j as object), formatVersion: 1 };
        },
      }),
    });
    const snap = await rig.projects.create({ name: "Old" });
    const file = snap.filePath as string;
    await rig.projects.close({});
    const json = await read(file);
    json["formatVersion"] = 0;
    await fsp.writeFile(file, JSON.stringify(json));
    await rig.projects.open({ path: file });
    expect(migrated).toHaveLength(1);
    expect(fs.existsSync(`${file}.v0.bak`)).toBe(true);
    await rig.projects.flush();
    expect((await read(file))["formatVersion"]).toBe(1);
  });

  it("offers the .bak when the file is damaged", async () => {
    rig = await projectRig();
    const snap = await rig.projects.create({ name: "Damaged" });
    const file = snap.filePath as string;
    rig.projects.updateBrief({ tone: "first" });
    await rig.projects.flush();
    rig.projects.updateBrief({ tone: "second" });
    await rig.projects.flush(); // .bak now holds "first"
    await rig.projects.close({});
    await fsp.writeFile(file, '{"format":"slabyrinth/project@1","formatVers'); // torn by an outside tool
    rig.dialogs.next.confirm = true;
    const opened = await rig.projects.open({ path: file });
    expect(rig.dialogs.asked).toContain("confirm:Damaged map file");
    expect(opened?.brief.tone).toEqual({ value: "first", source: "user" });
    expect(fs.existsSync(`${file}.damaged`)).toBe(true);
  });

  it("single-writer lock: a live lock from another process asks; a stale one is taken over", async () => {
    rig = await projectRig({ lockEnv: { pid: 100, host: "pc", isPidAlive: (pid) => pid === 200 } });
    const snap = await rig.projects.create({ name: "Locked" });
    const file = snap.filePath as string;
    await rig.projects.close({});
    await fsp.writeFile(`${file}.lock`, JSON.stringify({ app: "slabyrinth", pid: 200, host: "pc", at: "" }));
    rig.dialogs.next.confirm = false;
    await expect(rig.projects.open({ path: file })).rejects.toMatchObject({ code: "busy" });
    await fsp.writeFile(`${file}.lock`, JSON.stringify({ app: "slabyrinth", pid: 300, host: "pc", at: "" }));
    await expect(rig.projects.open({ path: file })).resolves.toMatchObject({ name: "Locked" });
    expect(JSON.parse(await fsp.readFile(`${file}.lock`, "utf8"))).toMatchObject({ pid: 100 });
  });

  it("renames the project and its file, duplicates, trashes and lists", async () => {
    rig = await projectRig();
    const snap = await rig.projects.create({ name: "Alpha" });
    rig.projects.commitVersion({
      plan: FIXTURE_PLAN,
      author: "ai",
      summary: "v1",
      cause: { type: "create" },
    });
    await rig.projects.rename("Beta: the sequel?");
    const renamed = rig.projects.filePath as string;
    expect(path.basename(renamed)).toBe("Beta- the sequel-.slabyrinth");
    expect(fs.existsSync(snap.filePath as string)).toBe(false);
    expect(fs.existsSync(`${renamed}.lock`)).toBe(true);
    const dup = await rig.projects.duplicate(renamed);
    const dupJson = await read(dup.path);
    expect(dupJson["name"]).toBe("Beta: the sequel? (copy)");
    expect(dupJson["id"]).not.toBe(rig.projects.getProject()?.id);
    const list = await rig.projects.list();
    expect(list.map((e) => e.name).sort()).toEqual(["Beta: the sequel?", "Beta: the sequel? (copy)"]);
    expect(list.find((e) => e.name === "Beta: the sequel?")).toMatchObject({
      levels: 1,
      rooms: 2,
      phase: "plan",
      exists: true,
    });
    await rig.projects.trash(dup.path);
    expect(rig.trashed).toEqual([dup.path]);
    expect((await rig.projects.list()).map((e) => e.name)).toEqual(["Beta: the sequel?"]);
  });

  it("lists a map with the picture of the map alone: the legend an older version kept under it is cut off", async () => {
    rig = await projectRig();
    const { projects } = rig;
    await projects.create({ name: "Pictured" });
    projects.commitVersion({
      plan: FIXTURE_PLAN,
      author: "ai",
      summary: "v1",
      cause: { type: "create" },
    });
    const level = FIXTURE_PLAN.levels[0];
    if (!level) throw new Error("the fixture has no level");
    const listed = async (width: number, height: number, version = 1) => {
      const png = pngHead(width, height);
      projects.setThumbnail(level.id, version, png);
      return [png, (await projects.list())[0]?.thumbnailPng] as const;
    };
    // 10 px a square, with half a square around the level
    const [w, h] = [(level.bounds.w + 1) * 10, (level.bounds.h + 1) * 10];
    const [alone, shown] = await listed(w, h);
    expect(shown).toBe(alone);
    const [withLegend, cut] = await listed(w, h + 324);
    expect(cut).toBe(`${withLegend}@${String(w)}x${String(h)}`);
    // a picture of another version may be of a level that had another size
    const [older, asIs] = await listed(w, h + 324, 7);
    expect(asIs).toBe(older);
    // not a PNG at all
    projects.setThumbnail(level.id, 1, "AAAA");
    expect((await projects.list())[0]?.thumbnailPng).toBe("AAAA");
  });

  it("saveCopyAs / exportPlan / importPlan go through the dialogs", async () => {
    rig = await projectRig();
    await rig.projects.create({ name: "Copy source" });
    expect(await rig.projects.saveCopyAs()).toBeNull(); // cancelled
    rig.dialogs.next.saveFile = path.join(rig.dir, "copy.slabyrinth");
    expect(await rig.projects.saveCopyAs()).toEqual({ path: path.join(rig.dir, "copy.slabyrinth") });
    rig.projects.commitVersion({
      plan: FIXTURE_PLAN,
      author: "ai",
      summary: "v1",
      cause: { type: "create" },
    });
    const out = path.join(rig.dir, "plan.json");
    rig.dialogs.next.saveFile = null;
    expect(await rig.projects.exportPlan()).toBeNull(); // cancelled → nothing written
    rig.dialogs.next.saveFile = out;
    expect(await rig.projects.exportPlan()).toEqual({ path: out });
    expect(rig.dialogs.asked).toContain("save:Export map plan");
    rig.dialogs.next.openFile = out;
    const imported = await rig.projects.importPlan();
    expect(rig.dialogs.asked).toContain("open:Import map plan");
    expect(imported?.head).toBe(1);
    expect(imported?.plan?.title).toBe("The Fake Crypt");
    expect(imported?.name).toBe("The Fake Crypt");
  });
});

describe("ProjectService: plan history", () => {
  const setup = async (): Promise<ProjectRig> => {
    rig = await projectRig({ core: corePort() });
    await rig.projects.create({ name: "History" });
    rig.projects.commitVersion({
      plan: FIXTURE_PLAN,
      author: "ai",
      summary: "v1",
      cause: { type: "create" },
    });
    return rig;
  };

  it("applyOps → undo → redo → restore follow the contract pointer semantics", async () => {
    const r = await setup();
    const res = r.projects.applyOps({
      baseVersion: 1,
      label: "Add brazier",
      ops: [{ op: "add_features", level: "l1", features: [{ id: "b1", type: "brazier", at: [3, 5] }] }],
    });
    expect(res.ok && res.version).toBe(2);
    expect(r.projects.undo()).toEqual({ head: 1 });
    expect(r.projects.snapshot().undone).toEqual([2]);
    expect(r.projects.snapshot().plan?.levels[0]?.features.map((f) => f.id)).toEqual(["coffin"]);
    expect(r.projects.redo()).toEqual({ head: 2 });
    expect(r.projects.snapshot().plan?.levels[0]?.features.map((f) => f.id)).toEqual(["coffin", "b1"]);
    expect(r.projects.restore(1)).toEqual({ head: 3 });
    const v3 = r.projects.snapshot().versions.find((v) => v.number === 3);
    expect(v3).toMatchObject({
      author: "restore",
      parentNumber: 2,
      causeType: "restore",
      summary: "Restored v1",
    });
    // v2 is rebuilt by replaying its ops from the v1 keyframe.
    expect(r.projects.getVersion(2).levels[0]?.features).toHaveLength(2);
    expect(r.projects.diff(1, 2).added).toEqual([{ id: "b1", kind: "feature", levelId: "l1" }]);
    const planEvents = r.emit.events.filter((e) => e.channel === "plan:changed");
    expect(planEvents.length).toBeGreaterThanOrEqual(5);
  });

  it("moveHead back to 0 (Retry of the first draft) tells the renderer: plan:changed with plan null", async () => {
    const r = await setup();
    r.emit.events.length = 0;
    expect(r.projects.moveHead(0)).toEqual({ head: 0 });
    const ev = r.emit.events.filter((e) => e.channel === "plan:changed");
    expect(ev).toHaveLength(1);
    expect(ev[0]?.payload).toMatchObject({ head: 0, plan: null, version: { number: 1 } });
    expect(r.projects.snapshot().plan).toBeNull();
  });

  it("refuses stale base versions, UI edits while a turn runs, and undo past v1", async () => {
    const r = await setup();
    expect(() => r.projects.applyOps({ baseVersion: 7, label: "x", ops: [{ op: "renumber" }] })).toThrow(
      /changed/,
    );
    r.projects.setBusy({ turnId: "t1" });
    expect(() => r.projects.undo()).toThrow(expect.objectContaining({ code: "busy" }) as Error);
    r.projects.setBusy(null);
    expect(() => r.projects.undo()).toThrow(/first version/);
  });

  it("joins text edits of the same element within 2 minutes into one version, under a new number", async () => {
    const r = await setup();
    expect(r.projects.editText({ id: "entry", set: { notes: "A" } })).toEqual({ head: 2 });
    expect(r.projects.editText({ id: "entry", set: { name: "Hall" } })).toEqual({ head: 3 });
    expect(r.projects.editText({ id: "tomb", set: { notes: "B" } })).toEqual({ head: 4 });
    const entry = r.projects.getVersion(3).levels[0]?.areas.find((a) => a.id === "entry");
    expect(entry).toMatchObject({ notes: "A", name: "Hall" });
    expect(r.projects.snapshot().versions.map((v) => [v.number, v.parentNumber])).toEqual([
      [1, 0],
      [3, 1],
      [4, 3],
    ]);
    expect(() => r.projects.getVersion(2)).toThrow(/doesn't exist/);
    expect(() => r.projects.editText({ id: "entry", set: { shape: "x" } })).toThrow(/text field/);
    // every content change is announced under a number the renderer has not seen before
    const heads = r.emit.events
      .filter((e) => e.channel === "plan:changed")
      .map((e) => (e.payload as { head: number }).head);
    expect(new Set(heads).size).toBe(heads.length);
  });

  it("loads files saved before and after versions stopped being rewritten (contiguous numbers, and gaps)", async () => {
    const r = await setup();
    r.projects.editText({ id: "entry", set: { notes: "A" } });
    r.projects.editText({ id: "entry", set: { name: "Hall" } }); // joins: v3 in place of v2
    const file = r.projects.filePath as string;
    await r.projects.close({});
    // a file with a gap in its numbers (this version's shape) opens as it was saved
    const withGap = await r.projects.open({ path: file });
    expect(withGap?.head).toBe(3);
    expect(withGap?.versions.map((v) => v.number)).toEqual([1, 3]);
    expect(withGap?.plan?.levels[0]?.areas.find((a) => a.id === "entry")).toMatchObject({
      notes: "A",
      name: "Hall",
    });
    await r.projects.close({});
    // the older shape: the joined edit stored under the edited version's own number (v2, edited in place)
    const json = await read(file);
    const hist = json["history"] as { head: number; versions: Array<{ number: number; createdAt: string }> };
    for (const v of hist.versions) if (v.number === 3) v.number = 2;
    hist.head = 2;
    for (const v of hist.versions) v.createdAt = "2026-01-01T00:00:00.000Z";
    await fsp.writeFile(file, JSON.stringify(json));
    const old = await r.projects.open({ path: file });
    expect(old?.head).toBe(2);
    expect(r.projects.getVersion(2).levels[0]?.areas.find((a) => a.id === "entry")).toMatchObject({
      name: "Hall",
    });
    // the next edit gets the next number after the old ones
    expect(r.projects.editText({ id: "tomb", set: { notes: "B" } })).toEqual({ head: 3 });
  });

  it("never joins an edit into a version the model has seen or a build was made of", async () => {
    const r = await setup();
    expect(r.projects.editText({ id: "entry", set: { notes: "A" } })).toEqual({ head: 2 });
    const conv = r.projects.getProject()?.activeConversationId ?? "";
    r.projects.updateConversation(conv, (c) => {
      c.modelSeen.head = 2;
    });
    expect(r.projects.editText({ id: "entry", set: { notes: "B" } })).toEqual({ head: 3 });
    expect(r.projects.getVersion(2).levels[0]?.areas.find((a) => a.id === "entry")?.notes).toBe("A");
    expect(r.projects.snapshot().versions.find((v) => v.number === 3)?.parentNumber).toBe(2);
  });

  it("approval passes a plan whose only finding is an info note (a harbour's water nobody walks)", async () => {
    rig = await projectRig({
      core: corePort({
        validate: () => [
          { severity: "info", code: "unreachable", message: "Harbour basin is water nobody walks." },
        ],
      }),
    });
    await rig.projects.create({ name: "Harbour" });
    rig.projects.commitVersion({
      plan: FIXTURE_PLAN,
      author: "ai",
      summary: "v1",
      cause: { type: "create" },
    });
    expect(rig.projects.approve(1)).toEqual({ approved: true, blocking: [], warnings: [] });
  });

  it("approval blocks on errors and unreachable areas, and passes otherwise", async () => {
    rig = await projectRig({
      core: corePort({
        validate: (p) =>
          p.levels[0]?.areas.some((a) => a.notes === "bad")
            ? [{ severity: "warning", code: "unreachable", message: "Room 2 can't be reached" }]
            : [],
      }),
    });
    await rig.projects.create({ name: "Approve" });
    rig.projects.commitVersion({
      plan: FIXTURE_PLAN,
      author: "ai",
      summary: "v1",
      cause: { type: "create" },
    });
    expect(rig.projects.approve(1)).toEqual({ approved: true, blocking: [], warnings: [] });
    expect(rig.projects.snapshot().conversation.phase).toBe("build");
    rig.projects.editText({ id: "tomb", set: { notes: "bad" } });
    expect(rig.projects.approve(2)).toMatchObject({ approved: false, blocking: ["Room 2 can't be reached"] });
  });

  it("a GM who accepts the problems approves a plan the party can't walk through, never one that can't be built", async () => {
    const sealed = { severity: "error", code: "area_sealed", message: "The vault is walled in." } as const;
    const broken = { severity: "error", code: "ref_unknown", message: "A door leads to no room." } as const;
    rig = await projectRig({
      core: corePort({
        validate: (p) => (p.levels[0]?.areas.some((a) => a.notes === "broken") ? [sealed, broken] : [sealed]),
      }),
    });
    await rig.projects.create({ name: "Vault" });
    rig.projects.commitVersion({
      plan: FIXTURE_PLAN,
      author: "ai",
      summary: "v1",
      cause: { type: "create" },
    });
    expect(rig.projects.approve(1).approved).toBe(false);
    expect(rig.projects.approve(1, true)).toEqual({
      approved: true,
      blocking: [],
      warnings: [sealed.message],
    });
    const plan = structuredClone(FIXTURE_PLAN);
    const room = plan.levels[0]?.areas[0];
    if (room) room.notes = "broken";
    rig.projects.commitVersion({ plan, author: "ai", summary: "v2", cause: { type: "create" } });
    expect(rig.projects.approve(2, true)).toMatchObject({ approved: false, blocking: [broken.message] });
    expect(rig.projects.snapshot().approvedVersion).toBe(1);
  });
});
