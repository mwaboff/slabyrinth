/**
 * A map's name and its file: no two maps get one name, the names the app makes are free ones, and a rename never loses
 * a map, writes it twice or brings it back under its old name. (Renaming in the middle of a run: security.test.ts and
 * e2e/rename.spec.ts.)
 */
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { moveFile } from "../util/atomicWrite";
import { projectRig, type ProjectRig } from "./testing/helpers";

let rig: ProjectRig;
afterEach(async () => {
  await rig.projects.close({}).catch(() => undefined);
  await fsp.rm(rig.dir, { recursive: true, force: true });
});

const folder = (): string => path.join(rig.dir, "Projects");
const mapFile = (name: string): string => path.join(folder(), `${name}.slabyrinth`);
/** Every file in the projects folder. */
const files = async (): Promise<string[]> => (await fsp.readdir(folder())).sort();
const nameIn = async (file: string): Promise<unknown> =>
  (JSON.parse(await fsp.readFile(file, "utf8")) as { name: unknown }).name;
const taken = (name: string) => ({
  code: "validation",
  message: `You already have a map called "${name}". Try another name.`,
});

describe("a name that is taken", () => {
  it("is refused whatever its case, spaces and characters a file can't hold, and nothing changes", async () => {
    rig = await projectRig();
    await rig.projects.create({ name: "The  Drowned Abbey?" });
    await rig.projects.create({ name: "Mine" });
    for (const name of [
      "The Drowned Abbey?",
      "  the drowned   ABBEY? ",
      "The Drowned Abbey*",
      "The Drowned Abbey-",
    ])
      await expect(rig.projects.rename(name), name).rejects.toMatchObject(taken("The Drowned Abbey?"));
    await expect(rig.projects.rename("   ")).rejects.toMatchObject({ message: "A map needs a name." });
    expect(rig.projects.snapshot()).toMatchObject({ name: "Mine", filePath: mapFile("Mine"), dirty: false });
    await rig.projects.rename("The Drowned Abbey 2");
    expect(rig.projects.filePath).toBe(mapFile("The Drowned Abbey 2"));
  });

  it("is not the map's own name in another case, nor that of a map that is gone", async () => {
    rig = await projectRig();
    const gone = (await rig.projects.create({ name: "Gone" })).filePath as string;
    await rig.projects.create({ name: "Crypt" });
    await rig.projects.rename("CRYPT");
    expect(rig.projects.snapshot().name).toBe("CRYPT");
    expect((await rig.projects.list()).filter((m) => m.exists)).toHaveLength(2);
    // deleted outside the app: still among the recent ones, but no longer a map
    await fsp.rm(gone);
    expect(rig.settings.get().projects.recent).toContain(gone);
    await rig.projects.rename("Gone");
    expect(rig.projects.filePath).toBe(gone);
    expect(rig.settings.get().projects.recent).toEqual([gone]);
  });

  it("counts maps outside the projects folder, whose files keep their own names", async () => {
    rig = await projectRig();
    const away = path.join(rig.dir, "stick", "Backup of March.slabyrinth");
    await fsp.mkdir(path.dirname(away));
    await fsp.rename((await rig.projects.create({ name: "Old" })).filePath as string, away);
    await rig.projects.close({ discardUnsaved: true });
    rig.dialogs.next.openFile = away;
    await rig.projects.open({});
    await rig.projects.rename("Saltmarsh");
    expect(rig.projects.filePath).toBe(away);
    await rig.projects.create({});
    await expect(rig.projects.rename("saltmarsh")).rejects.toMatchObject(taken("Saltmarsh"));
  });

  it("is looked up in the list's cache: a file that has not changed is not read again", async () => {
    rig = await projectRig();
    await rig.projects.create({ name: "Other" });
    await rig.projects.create({ name: "Mine" });
    const at = new Date("2026-12-01T12:00:00Z");
    await fsp.utimes(mapFile("Other"), at, at);
    await rig.projects.list();
    // a name only a new read could find: the file has the size and the time it had
    const text = await fsp.readFile(mapFile("Other"), "utf8");
    await fsp.writeFile(mapFile("Other"), text.replace('"Other"', '"Ether"'));
    await fsp.utimes(mapFile("Other"), at, at);
    await expect(rig.projects.rename("other")).rejects.toMatchObject(taken("Other"));
  });

  it("leaves maps that already share a name alone", async () => {
    rig = await projectRig();
    await rig.projects.create({ name: "Twin" });
    await rig.projects.close({});
    await fsp.copyFile(mapFile("Twin"), mapFile("Twin 2"));
    expect((await rig.projects.list()).map((m) => m.name)).toEqual(["Twin", "Twin"]);
    await rig.projects.open({ path: mapFile("Twin 2") });
    await rig.projects.rename("Single");
    expect((await rig.projects.list()).map((m) => m.name).sort()).toEqual(["Single", "Twin"]);
  });
});

describe("names the app makes", () => {
  it("new maps and copies are numbered, and the file has the same name", async () => {
    rig = await projectRig();
    const made: string[] = [];
    for (let i = 0; i < 3; i++) made.push((await rig.projects.create({})).name);
    expect(made).toEqual(["Untitled map", "Untitled map 2", "Untitled map 3"]);
    // the first free number, and never one a map took by being renamed to it
    await rig.projects.rename("Crypt");
    await rig.projects.rename("untitled map 3");
    expect((await rig.projects.create({})).name).toBe("Untitled map 4");
    for (const copy of ["Untitled map (copy)", "Untitled map (copy) 2"]) {
      const { path: file } = await rig.projects.duplicate(mapFile("Untitled map"));
      expect(file).toBe(mapFile(copy));
      expect(await nameIn(file)).toBe(copy);
    }
  });

  it("a long name keeps its number in the file name too", async () => {
    rig = await projectRig();
    const long = "The endless stair ".repeat(6).trim();
    const names = [];
    for (let i = 0; i < 3; i++) names.push((await rig.projects.create({ name: long })).name);
    expect(new Set(names).size).toBe(3);
    expect(names[2]).toMatch(/ 3$/);
    expect(path.basename(rig.projects.filePath as string)).toBe(`${names[2] ?? ""}.slabyrinth`);
  });

  it("maps asked for at the same moment get different names", async () => {
    rig = await projectRig();
    const made = await Promise.all([
      rig.projects.create({}),
      rig.projects.create({}),
      rig.projects.create({}),
    ]);
    expect(made.map((m) => m.name)).toEqual(["Untitled map", "Untitled map 2", "Untitled map 3"]);
  });

  it("Save a copy as: the copy is called what its file is called, and the first suggestion is free", async () => {
    rig = await projectRig();
    await rig.projects.create({ name: "Crypt copy" });
    await rig.projects.create({ name: "Crypt" });
    const suggested: Array<string | undefined> = [];
    rig.dialogs.saveFile = (o) => {
      suggested.push(o.defaultPath);
      return Promise.resolve(mapFile("Crypt, flooded"));
    };
    const copy = await rig.projects.saveCopyAs();
    expect(suggested).toEqual([mapFile("Crypt copy 2")]);
    expect(await nameIn(copy?.path ?? "")).toBe("Crypt, flooded");
    expect(rig.projects.snapshot().name).toBe("Crypt");
  });
});

describe("the file of a renamed map", () => {
  it("two quick renames: the last name wins and one file is left", async () => {
    rig = await projectRig();
    await rig.projects.create({ name: "One" });
    await Promise.all([rig.projects.rename("Two"), rig.projects.rename("Three")]);
    expect(rig.projects.snapshot().name).toBe("Three");
    await rig.projects.flush();
    expect(await files()).toEqual(["Three.slabyrinth", "Three.slabyrinth.bak", "Three.slabyrinth.lock"]);
    expect(await nameIn(mapFile("Three"))).toBe("Three");
    expect(rig.settings.get().projects.recent).toEqual([mapFile("Three")]);
  });

  it("closing or opening another map right after a rename waits for it: no lock or old file stays", async () => {
    rig = await projectRig();
    await rig.projects.create({ name: "Other" });
    await rig.projects.create({ name: "Before" });
    const renaming = rig.projects.rename("After");
    const opening = rig.projects.open({ path: mapFile("Other") });
    // (named while "Before" was open, but asked for once "Other" is on its way: it is not for "Other")
    const late = rig.projects.rename("Too late");
    await Promise.all([renaming, opening, expect(late).rejects.toMatchObject({ code: "no_project" })]);
    expect(rig.projects.snapshot().name).toBe("Other");
    expect((await files()).filter((f) => !f.endsWith(".bak"))).toEqual([
      "After.slabyrinth",
      "Other.slabyrinth",
      "Other.slabyrinth.lock",
    ]);
    expect(await nameIn(mapFile("After"))).toBe("After");
  });

  it("that can't be moved keeps its name; the map has the new one and goes on being saved there", async () => {
    let stuck = true;
    rig = await projectRig({
      moveFile: (from, to) =>
        stuck ? Promise.reject(Object.assign(new Error("in use"), { code: "EBUSY" })) : fsp.rename(from, to),
    });
    await rig.projects.create({ name: "Held" });
    await rig.projects.rename("Free");
    expect(rig.projects.snapshot()).toMatchObject({ name: "Free", filePath: mapFile("Held") });
    rig.projects.updateBrief({ tone: "grim" });
    await rig.projects.flush();
    expect(await files()).toEqual(["Held.slabyrinth", "Held.slabyrinth.bak", "Held.slabyrinth.lock"]);
    await rig.projects.close({});
    expect(await rig.projects.open({ path: mapFile("Held") })).toMatchObject({
      name: "Free",
      brief: { tone: { value: "grim" } },
    });
    // the name that only the file still has is nobody's; a new map given it gets a file of its own
    expect((await rig.projects.create({ name: "Held" })).name).toBe("Held 2");
    await rig.projects.open({ path: mapFile("Held") });
    stuck = false;
    await rig.projects.rename("Moved");
    expect(rig.projects.filePath).toBe(mapFile("Moved"));
    expect(fs.existsSync(mapFile("Held"))).toBe(false);
  });

  it("never replaces another map's file", async () => {
    rig = await projectRig({
      moveFile: (from, to) =>
        from.includes("Held")
          ? Promise.reject(Object.assign(new Error("in use"), { code: "EPERM" }))
          : moveFile(from, to),
    });
    await rig.projects.create({ name: "Held" });
    await rig.projects.rename("Free");
    await rig.projects.create({ name: "Mine" });
    await rig.projects.rename("Held"); // free as a name, but the other map's file still has it
    expect(rig.projects.snapshot()).toMatchObject({ name: "Held", filePath: mapFile("Mine") });
    expect((await rig.projects.list()).map((m) => m.name).sort()).toEqual(["Free", "Held"]);
  });

  it("is found by its old path too, for a list drawn before the rename, until another map has that name", async () => {
    rig = await projectRig();
    await rig.projects.create({ name: "One" });
    await rig.projects.rename("Two");
    await rig.projects.rename("Three");
    await rig.projects.close({});
    expect(await rig.projects.open({ path: mapFile("One") })).toMatchObject({
      name: "Three",
      filePath: mapFile("Three"),
    });
    await rig.projects.create({ name: "One" });
    await rig.projects.close({});
    expect((await rig.projects.open({ path: mapFile("One") }))?.name).toBe("One");
    // that map's file is deleted: its card opens nothing, least of all the map that had the name before it
    await rig.projects.close({});
    await fsp.rm(mapFile("One"));
    await expect(rig.projects.open({ path: mapFile("One") })).rejects.toMatchObject({ code: "not_found" });
    // back and forth: the old path is the map's own again
    await rig.projects.open({ path: mapFile("Three") });
    await rig.projects.rename("Two");
    await rig.projects.close({});
    expect((await rig.projects.open({ path: mapFile("Three") }))?.filePath).toBe(mapFile("Two"));
  });
});
