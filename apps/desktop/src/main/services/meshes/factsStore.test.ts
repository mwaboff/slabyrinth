/**
 * The piece facts kept in the app's data folder (userData/pieces): the mesh reader measures each piece it reads once
 * per mesh, keyed by asset id and mesh identity, and in the whole-catalog pass each family's kit table, in the facts
 * folder it is given and nowhere else. Temp dirs and a synthetic install only.
 */
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { decodeFactsFile, decodeKitsFile, decodeProbes } from "@slabyrinth/scene3d";
import { afterEach, describe, expect, it } from "vitest";
import { memoryLogger } from "../../logger";
import { makeAppPaths } from "../../paths";
import { createMeshHandler } from "../../workers/meshHandler";
import type { MeshWorkerRequest, MeshWorkerResponse } from "../../workers/meshProtocol";
import { SYNTH_INSTALL, inProcessPort, syntheticInstall, tempDir } from "../testing/view3dRig";
import { FACTS_FILE, KITS_FILE, PROBES_FILE } from "./factsStore";
import { MeshService } from "./meshService";

const uuid = (i: number): string => `bbbbbbbb-0000-4000-8000-${String(i).padStart(12, "0")}`;
const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await fsp.rm(d, { recursive: true, force: true });
});

async function rig(ids: string[], factsDir: string | undefined) {
  const root = await tempDir("slab-facts-");
  dirs.push(root);
  const cacheDir = path.join(root, "meshes");
  const synth = syntheticInstall(ids);
  const handler = createMeshHandler({ fs: synth.fs, extract: synth.extract });
  const log = memoryLogger();
  const svc = new MeshService({
    cacheDir,
    ...(factsDir !== undefined ? { factsDir: path.join(root, factsDir) } : {}),
    installPath: () => Promise.resolve(SYNTH_INSTALL),
    enabled: () => true,
    spawn: () => inProcessPort<MeshWorkerRequest, MeshWorkerResponse>(handler),
    emit: () => undefined,
    logger: log,
  });
  return { root, cacheDir, svc, log };
}

describe("piece facts in the app's data folder", () => {
  it("live in userData/pieces", () => {
    expect(makeAppPaths({ userData: "/u", documents: "/d" }).piecesDir).toBe(path.join("/u", "pieces"));
  });

  it("measures each read piece once per mesh, keyed by asset id and mesh identity", async () => {
    const ids = [uuid(1), uuid(2), uuid(3)];
    const { root, svc, log } = await rig(ids, "pieces");
    await svc.warm(ids);
    // the shapes are read first; the facts after them (warm of nothing waits for the queue)
    await svc.warm([]);
    const facts = decodeFactsFile(await fsp.readFile(path.join(root, "pieces", FACTS_FILE), "utf8"));
    expect(Object.keys(facts).sort()).toEqual(ids);
    const one = facts[uuid(1)];
    expect(one?.mesh).toMatch(/^[0-9a-f]{8}$/);
    // the synthetic piece is a unit cube on its collider: its drawn box and every end are the cube's
    expect(one?.shape.visible).toEqual({ min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] });
    expect(one?.shape.ends.N).toEqual({ lo: 0, hi: 1, across: [-0.5, 0.5] });
    expect(one?.shape.slope).toBeUndefined();
    const probes = decodeProbes(new Uint8Array(await fsp.readFile(path.join(root, "pieces", PROBES_FILE))));
    expect([...probes.keys()].sort()).toEqual(ids);
    expect(probes.get(uuid(1))?.key).toBe(one?.key);
    // read again: nothing new to measure, the files as they were
    const before = await fsp.readFile(path.join(root, "pieces", FACTS_FILE), "utf8");
    await svc.rebuild();
    await svc.warm(ids);
    await svc.warm([]);
    expect(await fsp.readFile(path.join(root, "pieces", FACTS_FILE), "utf8")).toBe(before);
    const measured = log.records
      .filter((e) => e.msg === "pieces' facts measured")
      .map((e) => (e.data as { measured?: number } | undefined)?.measured);
    expect(measured).toEqual([3, 0]);
    // keyed by mesh and collider: the same mesh read against another collider is another reading
    expect(one?.key).toMatch(/^[0-9a-f]{16}$/);
  });

  it("says the shapes are read before it measures their facts, and keeps saying it is working while it does", async () => {
    const ids = Array.from({ length: 45 }, (_, i) => uuid(100 + i));
    const root = await tempDir("slab-facts-");
    dirs.push(root);
    const synth = syntheticInstall(ids);
    const said: string[] = [];
    await createMeshHandler({ fs: synth.fs, extract: synth.extract })(
      {
        type: "read",
        id: 1,
        installPath: SYNTH_INSTALL,
        cacheDir: path.join(root, "meshes"),
        limitBytes: 1e9,
        uuids: ids,
        factsDir: path.join(root, "pieces"),
      },
      (r) => said.push(r.type),
    );
    const read = said.indexOf("read");
    expect(read).toBeGreaterThanOrEqual(0);
    expect(said.slice(read + 1)).toEqual(["measuring", "measuring", "measured"]);
  });

  it("measures each family once in the whole-catalog pass, each piece once, while its members are unchanged", async () => {
    const ids = [uuid(5), uuid(6), uuid(7)];
    const { root, svc, log } = await rig(ids, "pieces");
    await svc.measureCatalog({ "Kit A": [uuid(5), uuid(6)], "Kit B": [uuid(7)] });
    const kits = decodeKitsFile(await fsp.readFile(path.join(root, "pieces", KITS_FILE), "utf8"));
    expect(Object.keys(kits).sort()).toEqual(["Kit A", "Kit B"]);
    // unit cubes: no run, corner or curve among them, so no surfaces and no kit
    expect(kits["Kit A"]?.kits).toEqual([]);
    // the pieces' own facts are kept as by any read
    const facts = decodeFactsFile(await fsp.readFile(path.join(root, "pieces", FACTS_FILE), "utf8"));
    expect(Object.keys(facts).sort()).toEqual(ids);
    await svc.measureCatalog({ "Kit A": [uuid(5), uuid(6)], "Kit B": [uuid(7)] });
    const done = log.records
      .filter((e) => e.msg === "pieces' facts measured")
      .map((e) => e.data as { measured?: number; kits?: number } | undefined);
    // each piece measured once (its facts and its kit samples in one reading); nothing again while unchanged
    expect(done).toEqual([
      { measured: 3, kits: 2 },
      { measured: 0, kits: 0 },
    ]);
  });

  it("says how far the whole-catalog pass is after each family", async () => {
    const ids = [uuid(8), uuid(9), uuid(10)];
    const root = await tempDir("slab-facts-");
    dirs.push(root);
    const synth = syntheticInstall(ids);
    const said: string[] = [];
    await createMeshHandler({ fs: synth.fs, extract: synth.extract })(
      {
        type: "read",
        id: 1,
        installPath: SYNTH_INSTALL,
        cacheDir: path.join(root, "meshes"),
        limitBytes: 1e9,
        uuids: ids,
        factsDir: path.join(root, "pieces"),
        families: { A: [uuid(8)], B: [uuid(9)], C: [uuid(10)] },
      },
      (r) => said.push(r.type === "measuring" ? `measuring ${String(r.done)}/${String(r.total)}` : r.type),
    );
    expect(said.slice(said.indexOf("read"))).toEqual([
      "read",
      "measuring 1/3",
      "measuring 2/3",
      "measuring 3/3",
      "measured",
    ]);
  });

  it("writes nothing about facts without a facts folder, and nothing of them into the mesh cache", async () => {
    const ids = [uuid(4)];
    const without = await rig(ids, undefined);
    await without.svc.warm(ids);
    expect((await fsp.readdir(without.root)).sort()).toEqual(["meshes"]);
    const kept = await rig(ids, "pieces");
    await kept.svc.warm(ids);
    await kept.svc.warm([]);
    const all = await fsp.readdir(kept.cacheDir, { recursive: true });
    expect(all.filter((f) => f.endsWith(FACTS_FILE) || f.endsWith(PROBES_FILE))).toEqual([]);
  });
});
