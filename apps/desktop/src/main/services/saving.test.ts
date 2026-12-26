/**
 * A map whose file can't be written (projectService.ts): it is tried again, the window is told once it lasts, and
 * nothing is lost without the GM's answer. Every write goes through a disk that fails as the test says.
 */
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IpcEvents } from "../../shared/ipc";
import { FIXTURE_PLAN } from "../fixturePlan";
import { projectRig, type ProjectRig } from "./testing/helpers";

const RETRY = 40;
/** The time limit of a file step where the drive hangs. The steps that do answer have it too, on CI's slow disks. */
const STEP = 500;
const rigs: ProjectRig[] = [];
afterEach(async () => {
  for (const r of rigs.splice(0)) {
    await r.projects.close({ discardUnsaved: true }).catch(() => undefined);
    await fsp.rm(r.dir, { recursive: true, force: true });
  }
});

const trouble = (code: string): Error => Object.assign(new Error(`${code}: made by the test`), { code });

/**
 * A disk that refuses writes (and moves) under `bad` while `code` is set; `times` of them only, when given. With
 * "hangs" they don't answer, and are done late: when the drive is `back`.
 */
function badDisk() {
  let answerAll = (): void => undefined;
  const answers = new Promise<void>((r) => (answerAll = r));
  const guard = async (file: string): Promise<void> => {
    if (disk.code === null || !file.startsWith(disk.bad) || disk.times <= 0) return;
    disk.times -= 1;
    disk.tried.push(Date.now());
    if (disk.code !== "hangs") throw trouble(disk.code);
    await answers;
  };
  const disk = {
    code: null as string | null,
    times: Infinity,
    bad: "",
    tried: [] as number[],
    back: (): void => {
      disk.code = null;
      answerAll();
    },
    write: async (file: string, data: string): Promise<void> => {
      await guard(file);
      await fsp.writeFile(file, data);
    },
    move: async (from: string, to: string): Promise<void> => {
      await guard(from);
      await fsp.rename(from, to);
    },
  };
  return disk;
}

/** An open map with a version drawn since the disk went bad. */
async function drawnOn(code: string, opts: { times?: number; retryMs?: number; stepLimitMs?: number } = {}) {
  const disk = badDisk();
  const rig = await projectRig({
    writeFile: disk.write,
    moveFile: disk.move,
    retryMs: opts.retryMs ?? RETRY,
    ...(opts.stepLimitMs === undefined ? {} : { stepLimitMs: opts.stepLimitMs }),
    autosaveDelayMs: 5,
  });
  rigs.push(rig);
  const file = (await rig.projects.create({ name: "Abbey" })).filePath as string;
  disk.bad = path.dirname(file);
  disk.code = code;
  disk.times = opts.times ?? Infinity;
  rig.emit.events.length = 0;
  rig.projects.commitVersion({
    plan: FIXTURE_PLAN,
    author: "ai",
    summary: "First draft",
    cause: { type: "create" },
  });
  /** What the window hears about the file. */
  const heard = (): boolean[] =>
    rig.emit.events
      .filter((e) => e.channel === "project:changed")
      .map((e) => (e.payload as IpcEvents["project:changed"]).dirty);
  const asks = (): string[] => rig.dialogs.asked;
  return { rig, disk, file, heard, asks, elsewhere: path.join(rig.dir, "Elsewhere.slabyrinth") };
}

const headIn = async (file: string): Promise<number> =>
  (JSON.parse(await fsp.readFile(file, "utf8")) as { history: { head: number } }).history.head;

describe("a save that fails", () => {
  it("goes on being tried, with a growing pause, and is told by the same event again, still unsaved", async () => {
    const { disk, heard, rig, file } = await drawnOn("EPERM");
    await vi.waitFor(() => {
      expect(disk.tried.length).toBeGreaterThanOrEqual(4);
    });
    const pauses = disk.tried.slice(1).map((t, i) => t - (disk.tried[i] ?? 0));
    expect(pauses[0]).toBeGreaterThanOrEqual(RETRY - 5);
    expect(pauses[2]).toBeGreaterThanOrEqual(4 * RETRY - 5);
    // once for the change, and then once for each failure after the first
    expect(heard().slice(0, 3)).toEqual([true, true, true]);
    expect(heard()).not.toContain(false);
    expect(rig.projects.snapshot().dirty).toBe(true);
    // the disk is well again: the next try saves by itself, and says so
    disk.code = null;
    await vi.waitFor(() => {
      expect(heard().at(-1)).toBe(false);
    });
    expect(await headIn(file)).toBe(1);
  });

  it("the first failure alone is not told: the file was held for a moment", async () => {
    const { heard, file } = await drawnOn("EBUSY", { times: 1 });
    await vi.waitFor(() => {
      expect(heard().at(-1)).toBe(false);
    });
    expect(heard()).toEqual([true, false]);
    expect(await headIn(file)).toBe(1);
  });

  it("the next change tries at once, however long the pause has grown", async () => {
    const { disk, rig, heard } = await drawnOn("ENOSPC", { retryMs: 60_000 });
    await vi.waitFor(() => {
      expect(disk.tried).toHaveLength(1);
    });
    disk.code = null;
    rig.projects.updateBrief({ tone: "grim" });
    await vi.waitFor(() => {
      expect(heard().at(-1)).toBe(false);
    });
  });
});

describe("leaving a map that can't be saved", () => {
  const TRY = 0;
  const ELSEWHERE = 1;
  const DROP = 2;
  const WHY = 'Your last changes to "Abbey" aren\'t saved.';
  /** Answers the questions in turn; each may do something first. Any question more fails the test. */
  const answer = (rig: ProjectRig, ...answers: Array<() => number>) => {
    const seen: Array<{ message: string; detail: string; buttons: string[] }> = [];
    rig.dialogs.choose = (o) => {
      seen.push(o);
      const next = answers.shift();
      return next ? Promise.resolve(next()) : Promise.reject(new Error("asked once too often"));
    };
    return seen;
  };
  /** The answer "Save somewhere else", and `place` picked then (null: cancelled). */
  const to = (rig: ProjectRig, place: string | null) => () => {
    rig.dialogs.next.saveFile = place;
    return ELSEWHERE;
  };
  const inUse = (name: string): string =>
    `"${name}" is open in Slabyrinth, here or on another computer. Choose another file.`;

  it("the map that is about to be opened is never written over: another file has to be picked", async () => {
    const { rig, disk, file, elsewhere } = await drawnOn("EPERM");
    const coming = path.join(path.dirname(file), "Coming.slabyrinth");
    await fsp.copyFile(file, coming);
    disk.bad = file; // only the open map's own file fails
    const seen = answer(rig, to(rig, coming), to(rig, elsewhere));
    const opened = await rig.projects.open({ path: coming }, true);
    expect(seen).toHaveLength(2);
    expect(seen[1]?.detail).toContain(inUse("Coming"));
    expect(opened).toMatchObject({ filePath: coming, head: 0 });
    // the opened map's next save leaves the rescued changes alone
    rig.projects.updateBrief({ tone: "grim" });
    await rig.projects.flush();
    expect(await headIn(elsewhere)).toBe(1);
    expect(fs.existsSync(`${coming}.lock`)).toBe(true);
  });

  it("nor is the map that is about to be made, nor the open one", async () => {
    const { rig, disk, file, elsewhere } = await drawnOn("EPERM");
    const crypt = path.join(path.dirname(file), "Crypt.slabyrinth");
    disk.bad = file;
    const seen = answer(rig, to(rig, crypt), to(rig, file), to(rig, elsewhere));
    const made = await rig.projects.create({ name: "Crypt" });
    expect(seen.map((q) => q.detail).slice(1)).toEqual([
      expect.stringContaining(inUse("Crypt")),
      expect.stringContaining(inUse("Abbey")),
    ]);
    expect(made).toMatchObject({ filePath: crypt, head: 0 });
    expect(await headIn(crypt)).toBe(0);
    expect(await headIn(elsewhere)).toBe(1);
  });

  it("a map open on another computer is not written over, whichever way it is picked", async () => {
    const { rig, disk, file, elsewhere, heard } = await drawnOn("EPERM");
    const theirs = path.join(rig.dir, "Theirs.slabyrinth");
    const lock = JSON.stringify({ app: "slabyrinth", pid: 1, host: "another-computer", at: "" });
    await fsp.writeFile(theirs, "their map");
    await fsp.writeFile(`${theirs}.lock`, lock);
    // the banner's button
    await vi.waitFor(() => {
      expect(heard().length).toBeGreaterThan(1);
    });
    rig.dialogs.next.saveFile = theirs;
    await expect(rig.projects.saveCopyAs()).rejects.toThrow(inUse("Theirs"));
    expect(rig.projects.snapshot()).toMatchObject({ filePath: file, dirty: true });
    // the question before the map is left
    const seen = answer(rig, to(rig, theirs), to(rig, elsewhere));
    await rig.projects.close({});
    expect(seen[1]?.detail).toContain(inUse("Theirs"));
    // a plain copy of a map that is saved
    disk.code = null;
    await rig.projects.open({ path: elsewhere }, true);
    rig.dialogs.next.saveFile = theirs;
    await expect(rig.projects.saveCopyAs()).rejects.toThrow(inUse("Theirs"));
    rig.dialogs.next.saveFile = elsewhere;
    await expect(rig.projects.saveCopyAs()).rejects.toThrow(inUse("Elsewhere"));
    expect(await fsp.readFile(theirs, "utf8")).toBe("their map");
    expect(await fsp.readFile(`${theirs}.lock`, "utf8")).toBe(lock);
  });

  it("when the other place fails too, it is that one that is named", async () => {
    const { rig, disk, file } = await drawnOn("EPERM");
    const other = path.join(rig.dir, "Other");
    await fsp.mkdir(other);
    disk.bad = rig.dir;
    const there = to(rig, path.join(other, "Abbey.slabyrinth"));
    const again = () => TRY;
    const seen = answer(rig, there, again, () => DROP);
    await rig.projects.close({});
    const named = seen.map((q) => /write to (.+?): it isn't/.exec(q.detail)?.[1]);
    expect(named).toEqual([path.dirname(file), other, path.dirname(file)]);
    expect(fs.readdirSync(other)).toEqual([]); // no lock is left there
  });

  it("asks, saying why; 'Try again' saves once the disk is well", async () => {
    const { rig, disk, file } = await drawnOn("EPERM");
    const seen = answer(
      rig,
      () => TRY, // still bad: asked again
      () => {
        disk.code = null;
        return TRY;
      },
    );
    expect(await rig.projects.close({})).toEqual({ closed: true });
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({
      message: WHY,
      detail: `Slabyrinth can't write to ${path.dirname(file)}: it isn't allowed to, or another program is using the file. If you close the map without saving, those changes are lost.`,
      buttons: ["Try again", "Save somewhere else…", "Close without saving"],
    });
    expect(await headIn(file)).toBe(1);
    expect(rig.projects.isOpen).toBe(false);
  });

  it("'Save somewhere else' writes all of it there; a cancelled choice and a place as bad ask again", async () => {
    const { rig, file, elsewhere } = await drawnOn("ENOSPC");
    const sameFolder = path.join(path.dirname(file), "Same folder.slabyrinth");
    const seen = answer(rig, to(rig, null), to(rig, sameFolder), to(rig, elsewhere));
    await rig.projects.close({});
    expect(seen).toHaveLength(3);
    expect(seen[0]?.detail).toContain("The disk is full.");
    expect(await headIn(elsewhere)).toBe(1);
    expect(await headIn(file)).toBe(0); // as it was last saved
    expect(rig.settings.get().projects.recent[0]).toBe(elsewhere);
    // no lock is left behind on either
    expect(fs.existsSync(`${file}.lock`) || fs.existsSync(`${elsewhere}.lock`)).toBe(false);
    const again = await rig.projects.open({ path: elsewhere }, true);
    expect(again).toMatchObject({ head: 1, name: "Elsewhere", dirty: false });
  });

  it("'Close without saving' ends it, and says so in the log", async () => {
    const { rig, file } = await drawnOn("EPERM");
    const seen = answer(rig, () => DROP);
    expect(await rig.projects.close({})).toEqual({ closed: true });
    expect(seen).toHaveLength(1);
    expect(await headIn(file)).toBe(0);
    expect(fs.existsSync(`${file}.lock`)).toBe(false);
  });

  it("opening another map asks too; nobody is asked when the file was only held for a moment", async () => {
    const { rig, disk, asks, elsewhere } = await drawnOn("EPERM");
    await fsp.copyFile(rig.projects.snapshot().filePath as string, elsewhere);
    const seen = answer(rig, () => {
      disk.code = null;
      return TRY;
    });
    await rig.projects.open({ path: elsewhere }, true);
    expect(seen).toHaveLength(1);

    disk.code = "EBUSY";
    disk.times = 1;
    disk.bad = rig.dir;
    rig.projects.updateBrief({ tone: "grim" });
    await rig.projects.close({});
    expect(asks()).toEqual([]);
    expect(rig.projects.isOpen).toBe(false);
  });

  it("a drive that never answers is asked about as well, and can be left", async () => {
    const { rig } = await drawnOn("hangs", { stepLimitMs: STEP });
    const seen = answer(rig, () => DROP);
    await rig.projects.close({});
    expect(seen[0]?.detail).toContain("Slabyrinth can't reach");
  });

  it("New map on a drive that hangs ends, and so does the quit behind it: it asks, and the changes are rescued", async () => {
    const { rig, disk, file, elsewhere } = await drawnOn("hangs", { stepLimitMs: STEP });
    const begun = Date.now();
    const making = rig.projects.create({ name: "Crypt" }).catch((e: unknown) => (e as Error).message);
    const seen = answer(rig, to(rig, elsewhere));
    expect(await rig.projects.close({})).toEqual({ closed: true });
    expect(await making).toMatch(/^Slabyrinth can't reach your maps folder\. /);
    expect(seen).toHaveLength(1);
    expect(await headIn(elsewhere)).toBe(1);
    // one time limit for the drive, not one for each step
    expect(Date.now() - begun).toBeLessThan(3 * STEP);
    expect(disk.tried).toHaveLength(1);
    expect(await headIn(file)).toBe(0);
  });

  it("asks nothing once the system is shutting down, and the quit's time limit knows of a question", async () => {
    const { rig, asks } = await drawnOn("EPERM");
    expect(rig.projects.askedAt).toBe(0);
    let during = 0;
    answer(rig, () => {
      during = rig.projects.askedAt;
      rig.projects.stopAsking(); // the session ends while the question is on screen
      return TRY;
    });
    await rig.projects.close({});
    expect(during).toBeGreaterThan(Date.now() - 10_000);
    expect(rig.projects.askedAt).toBeGreaterThanOrEqual(during);
    expect(asks()).toEqual([]);
    expect(rig.projects.isOpen).toBe(false);
  });
});

describe("file commands on a folder that can't be written", () => {
  const plain = (what: Promise<unknown>): Promise<string> =>
    what.then(
      () => "no error",
      (e: unknown) => (e as Error).message,
    );

  it("New map says so in plain words, and the open map stays open", async () => {
    const { rig, file } = await drawnOn("EPERM");
    expect(await plain(rig.projects.create({ name: "Crypt" }))).toBe(
      "Slabyrinth can't write to your maps folder: it isn't allowed to, or another program is using the file. You can choose another folder in Settings › Maps & storage.",
    );
    expect(rig.projects.snapshot()).toMatchObject({ name: "Abbey", filePath: file, head: 1 });
    expect(fs.readdirSync(path.dirname(file)).filter((f) => f.startsWith("Crypt"))).toEqual([]);
  });

  it("a rename is refused and undone; a map that was saved is still saved", async () => {
    const { rig, disk, file, heard } = await drawnOn("ENOSPC", { times: 0 });
    await rig.projects.flush();
    disk.times = Infinity;
    expect(await plain(rig.projects.rename("Crypt"))).toBe(
      "The new name couldn't be saved. The disk is full. Free some space, then try again.",
    );
    expect(rig.projects.snapshot()).toMatchObject({ name: "Abbey", filePath: file, dirty: false });
    expect(heard().at(-1)).toBe(false);
    expect(await headIn(file)).toBe(1);
    disk.code = null;
    await rig.projects.rename("Crypt");
    expect(rig.projects.snapshot()).toMatchObject({ name: "Crypt", dirty: false });
  });

  it("while saves fail, 'Save somewhere else' takes the map there, and it is saved from then on", async () => {
    const { rig, elsewhere, heard, asks } = await drawnOn("EPERM");
    await vi.waitFor(() => {
      expect(heard().length).toBeGreaterThan(1);
    });
    rig.dialogs.next.saveFile = elsewhere;
    expect(await rig.projects.saveCopyAs()).toEqual({ path: elsewhere });
    expect(asks()).toEqual(["save:Save the map somewhere else"]);
    expect(rig.projects.snapshot()).toMatchObject({ filePath: elsewhere, name: "Elsewhere", dirty: false });
    expect(heard().at(-1)).toBe(false);
    rig.projects.updateBrief({ tone: "grim" });
    await rig.projects.flush();
    expect(await fsp.readFile(elsewhere, "utf8")).toContain("grim");
  });

  it("a copy on a drive that hangs fails after its time, and the queue goes on", async () => {
    const { rig, disk, elsewhere, file } = await drawnOn("hangs", { times: 0, stepLimitMs: STEP });
    await rig.projects.flush();
    disk.bad = path.join(rig.dir, "Gone");
    disk.times = Infinity;
    await fsp.mkdir(disk.bad);
    rig.dialogs.next.saveFile = path.join(disk.bad, "Copy.slabyrinth");
    expect(await plain(rig.projects.saveCopyAs())).toMatch(/^Not written within/);
    rig.dialogs.next.saveFile = elsewhere;
    expect(await rig.projects.saveCopyAs()).toEqual({ path: elsewhere });
    await rig.projects.close({});
    expect(await rig.projects.open({ path: file }, true)).toMatchObject({ head: 1 });
  });

  it("a write that comes back late never lands on a newer one, nor where the map has moved to", async () => {
    const { rig, disk, file, heard, elsewhere } = await drawnOn("hangs", { stepLimitMs: STEP });
    await vi.waitFor(
      () => {
        expect(heard().length).toBeGreaterThan(1); // told, though the write never answered
      },
      { timeout: 6 * STEP },
    );
    rig.projects.updateBrief({ tone: "newer" });
    await rig.projects.flush().catch(() => undefined);
    expect(disk.tried).toHaveLength(1); // no second write is begun beside the one that hangs
    disk.back();
    await vi.waitFor(() => {
      expect(heard().at(-1)).toBe(false);
    });
    expect(await fsp.readFile(file, "utf8")).toContain("newer");

    // again, and the map goes on somewhere else while the write hangs
    const second = await drawnOn("hangs", { stepLimitMs: STEP });
    await vi.waitFor(
      () => {
        expect(second.heard().length).toBeGreaterThan(1);
      },
      { timeout: 6 * STEP },
    );
    second.rig.dialogs.next.saveFile = second.elsewhere;
    await second.rig.projects.saveCopyAs();
    second.rig.projects.updateBrief({ tone: "newest" });
    await second.rig.projects.flush();
    second.disk.back();
    await vi.waitFor(async () => {
      expect(await headIn(second.file)).toBe(1); // the late one, in the old place
    });
    expect(await fsp.readFile(second.elsewhere, "utf8")).toContain("newest");
    expect(second.rig.projects.snapshot()).toMatchObject({ filePath: second.elsewhere, dirty: false });
    expect(elsewhere).not.toBe(second.elsewhere);
  });

  it("a rename whose move comes back late is undone: the map and its file keep their name", async () => {
    const { rig, disk, file } = await drawnOn("hangs", { times: 0, stepLimitMs: STEP });
    await rig.projects.flush();
    disk.times = 1;
    expect(await plain(rig.projects.rename("Crypt"))).toMatch(
      /^The new name couldn't be saved\. Slabyrinth can't reach /,
    );
    disk.back();
    rig.projects.updateBrief({ tone: "grim" });
    await vi.waitFor(() => rig.projects.flush());
    expect(rig.projects.snapshot()).toMatchObject({ name: "Abbey", filePath: file, dirty: false });
    expect(fs.readdirSync(path.dirname(file)).filter((f) => f.endsWith(".slabyrinth"))).toEqual([
      "Abbey.slabyrinth",
    ]);
    expect(await fsp.readFile(file, "utf8")).toContain("grim");
  });

  it("a map saved under another extension gets the map's added, so it opens again", async () => {
    const { rig } = await drawnOn("EPERM", { times: 0 });
    const typed = path.join(rig.dir, "Rescue.txt");
    const real = `${typed}.slabyrinth`;
    rig.dialogs.next.saveFile = typed;
    expect(await rig.projects.saveCopyAs()).toEqual({ path: real });
    expect(await rig.projects.open({ path: real })).toMatchObject({ filePath: real, head: 1 });
    await rig.projects.close({});

    // it is there now: the question is about the real name, which the save dialog didn't know
    await rig.projects.create({ name: "Other" });
    expect(await rig.projects.saveCopyAs()).toBeNull();
    expect(rig.dialogs.asked.at(-1)).toBe("confirm:Save a copy as");
    expect(await headIn(real)).toBe(1);
    // and so is the check whether that map is in use
    rig.dialogs.next.confirm = true;
    await fsp.writeFile(`${real}.lock`, JSON.stringify({ app: "slabyrinth", pid: 1, host: "other", at: "" }));
    expect(await plain(rig.projects.saveCopyAs())).toContain('"Rescue.txt" is open in Slabyrinth');
    expect(await headIn(real)).toBe(1);
  });

  it("a lock file of our own that couldn't be removed is no map in use", async () => {
    const { rig, elsewhere } = await drawnOn("EPERM", { times: 0 });
    const left = { app: "slabyrinth", pid: process.pid, host: os.hostname(), at: "2026-12-22T10:00:00.000Z" };
    await fsp.writeFile(`${elsewhere}.lock`, JSON.stringify(left));
    rig.dialogs.next.saveFile = elsewhere;
    expect(await rig.projects.saveCopyAs()).toEqual({ path: elsewhere });
    expect(await headIn(elsewhere)).toBe(1);
  });

  it("the list and a copy of the open map don't fail with its save", async () => {
    const { rig, file } = await drawnOn("EPERM");
    expect((await rig.projects.list()).map((e) => e.name)).toEqual(["Abbey"]);
    const copy = await rig.projects.duplicate(file);
    expect(await headIn(copy.path)).toBe(1);
  });
});
