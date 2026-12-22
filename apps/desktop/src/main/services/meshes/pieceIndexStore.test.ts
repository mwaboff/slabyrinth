/**
 * The piece index find_pieces reads in the app: the catalog with the facts the mesh reader keeps in the data folder,
 * only readings taken on the catalog's own collider, and the whole-catalog pass started once when kit folders are not
 * measured yet. Temp dirs and a synthetic install only.
 */
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { buildCatalogFromInstall } from "@slabyrinth/core/catalog";
import type { AssetCatalog } from "@slabyrinth/core/contracts/compiler";
import { afterEach, describe, expect, it } from "vitest";
import { memoryLogger } from "../../logger";
import { createMeshHandler } from "../../workers/meshHandler";
import type { MeshWorkerRequest, MeshWorkerResponse } from "../../workers/meshProtocol";
import { SYNTH_INSTALL, inProcessPort, syntheticInstall, tempDir } from "../testing/view3dRig";
import { decodeFactsFile, decodeKitsFile, type BundleExtractor } from "@slabyrinth/scene3d";
import { cacheStats } from "./diskCache";
import {
  FACTS_FILE,
  KITS_FILE,
  PROBES_FILE,
  SOURCES_FILE,
  cleanStaleTemp,
  decodeSources,
} from "./factsStore";
import { MESH_CACHE_LIMIT_BYTES, MeshService, familyUnits } from "./meshService";
import { PieceIndexStore, RETRY_MS, catalogFamilies } from "./pieceIndexStore";

const uuid = (i: number): string => `cccccccc-0000-4000-8000-${String(i).padStart(12, "0")}`;
const dirs: string[] = [];
/** Each rig's store: a pass a test started and didn't wait for still writes into its folder. */
const stores: PieceIndexStore[] = [];
afterEach(async () => {
  // let every pass end before its folder goes (else the rm races its writes: ENOTEMPTY on Linux)
  for (const s of stores.splice(0)) await s.settled();
  for (const d of dirs.splice(0)) await fsp.rm(d, { recursive: true, force: true });
});

async function rig(n: number, o: { unreadable?: number; available?: boolean } = {}) {
  const root = await tempDir("slab-pieces-");
  dirs.push(root);
  const ids = Array.from({ length: n }, (_, i) => uuid(i + 1));
  const synth = syntheticInstall(ids);
  // piece `unreadable` (its prefab is p<k>) cannot be read from its bundle
  const extract: BundleExtractor = (bytes, names, opts) => {
    const got = synth.extract(bytes, names, opts);
    if (o.unreadable !== undefined) got.set(`p${String(o.unreadable)}`, new Error("cannot decode"));
    return got;
  };
  const { catalog } = await buildCatalogFromInstall(synth.fs, SYNTH_INSTALL);
  const factsDir = path.join(root, "pieces");
  const cacheDir = path.join(root, "meshes");
  /** Every request a reader was given, in order. */
  const posted: MeshWorkerRequest[] = [];
  let onPost: (m: MeshWorkerRequest) => void = () => undefined;
  let enabled = true;
  const meshes = new MeshService({
    cacheDir,
    factsDir,
    installPath: () => Promise.resolve(SYNTH_INSTALL),
    enabled: () => enabled,
    spawn: () => {
      const handle = createMeshHandler({ fs: synth.fs, extract });
      return inProcessPort<MeshWorkerRequest, MeshWorkerResponse>((msg, post) => {
        posted.push(msg);
        onPost(msg);
        return handle(msg, post);
      });
    },
    emit: () => undefined,
    logger: memoryLogger(),
  });
  const asked: Array<Record<string, string[]>> = [];
  let cat: AssetCatalog | null = catalog;
  let clock = 0;
  const palettes: [] = [];
  const store = new PieceIndexStore({
    factsDir,
    catalog: () => cat,
    palettes: () => palettes,
    measure: (families) => {
      asked.push(families);
      return meshes.measureFamilies(families);
    },
    logger: memoryLogger(),
    now: () => clock,
    ...(o.available !== undefined ? { available: () => Promise.resolve(o.available ?? true) } : {}),
  });
  stores.push(store);
  return {
    ids,
    catalog,
    store,
    asked,
    meshes,
    posted,
    reads: synth.reads,
    bump: synth.bump,
    factsDir,
    cacheDir,
    onPost: (fn: (m: MeshWorkerRequest) => void) => {
      onPost = fn;
    },
    setCatalog: (c: AssetCatalog | null) => {
      cat = c;
    },
    setEnabled: (on: boolean) => {
      enabled = on;
    },
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

/** The asset ids of a family map, in a different family each. */
const split = (ids: readonly string[]): Record<string, string[]> =>
  Object.fromEntries(ids.map((id, i) => [`Kit ${String(i)}`, [id]]));

/** What kind of job a reader was given. */
const kindOf = (m: MeshWorkerRequest): string =>
  m.plan
    ? "plan"
    : m.families
      ? `measure ${String(Object.keys(m.families).length)} kits`
      : m.factsDir === undefined
        ? `read ${String(m.uuids.length)}`
        : `warm ${String(m.uuids.length)}`;

describe("the facts pass, in small units", () => {
  it("reads a bundle per unit (each unpacked once), then measures whole folders, and a 3D read waits one unit at most", async () => {
    // 61 pieces: the synthetic install puts 50 in bundle b0 and the rest in b1; the last is the 3D tab's
    const r = await rig(61);
    const tab: { view?: Promise<void> } = {};
    // the 3D tab asks while the first bundle's unit is being read
    r.onPost((m) => {
      if (tab.view === undefined && kindOf(m) === "read 50") tab.view = r.meshes.warm([r.ids[60] ?? ""]);
    });
    expect(await r.meshes.measureFamilies(split(r.ids.slice(0, 60)))).toBe("done");
    await tab.view;
    expect(r.posted.map(kindOf)).toEqual(["plan", "read 50", "warm 1", "read 10", "measure 60 kits"]);
    // the pass opened each bundle once (b1 once more for the 3D tab's own piece)
    const opened = (b: string): number => r.reads.filter((p) => p.endsWith(`/Assets/${b}`)).length;
    expect([opened("b0"), opened("b1")]).toEqual([1, 2]);
  });

  it("after a game update reads and measures exactly the new and changed pieces, and drops the removed one's facts", async () => {
    // i0..i49 are in bundle b0, i50 alone in b1
    const r = await rig(51);
    const i = (k: number): string => r.ids[k] ?? "";
    expect(await r.meshes.measureFamilies({ K: [i(0), i(1), i(2)], M: [i(50)] })).toBe("done");
    const facts1 = decodeFactsFile(await fsp.readFile(path.join(r.factsDir, FACTS_FILE), "utf8"));
    expect(Object.keys(facts1).sort()).toEqual([i(0), i(1), i(2), i(50)].sort());
    // the update: i3 added to K, i2 removed from it, i50's bundle rewritten
    r.bump(1);
    r.posted.length = 0;
    r.reads.length = 0;
    expect(await r.meshes.measureFamilies({ K: [i(0), i(1), i(3)], M: [i(50)] })).toBe("done");
    // read: i3 (bundle b0) and i50 (bundle b1), each bundle opened once; then both families' kits from the cache
    expect(r.posted.map((m) => `${kindOf(m)}${m.plan ? "" : ` ${[...m.uuids].sort().join(",")}`}`)).toEqual([
      "plan",
      `read 1 ${i(3)}`,
      `read 1 ${i(50)}`,
      `measure 2 kits ${[i(0), i(1), i(3), i(50)].sort().join(",")}`,
    ]);
    expect(r.reads.filter((p) => /\/Assets\/b\d+$/.test(p)).map((p) => p.slice(-2))).toEqual(["b0", "b1"]);
    const facts2 = decodeFactsFile(await fsp.readFile(path.join(r.factsDir, FACTS_FILE), "utf8"));
    expect(Object.keys(facts2).sort()).toEqual([i(0), i(1), i(3), i(50)].sort());
    const kits = decodeKitsFile(await fsp.readFile(path.join(r.factsDir, KITS_FILE), "utf8"));
    expect(Object.keys(kits).sort()).toEqual(["K", "M"]);
    // nothing changed since: the plan alone, nothing read
    r.posted.length = 0;
    expect(await r.meshes.measureFamilies({ K: [i(0), i(1), i(3)], M: [i(50)] })).toBe("unchanged");
    expect(r.posted.map(kindOf)).toEqual(["plan"]);
  });

  it("remembers a piece it cannot measure for its source, so it does not read it again until its bundle changes", async () => {
    const r = await rig(3, { unreadable: 1 });
    const families = { K: [r.ids[0] ?? "", r.ids[1] ?? "", r.ids[2] ?? ""] };
    expect(await r.meshes.measureFamilies(families)).toBe("done");
    const sources = decodeSources(await fsp.readFile(path.join(r.factsDir, SOURCES_FILE), "utf8"));
    expect(sources[r.ids[1] ?? ""]?.cannot).toBe(true);
    r.posted.length = 0;
    expect(await r.meshes.measureFamilies(families)).toBe("unchanged");
    expect(r.posted.map(kindOf)).toEqual(["plan"]);
    r.bump(0);
    expect(await r.meshes.measureFamilies(families)).toBe("done");
  });

  it("keeps the 3D view's pieces in the mesh cache: the whole pass fits far inside its limit", async () => {
    const r = await rig(61);
    // the 3D tab read a piece the pass does not need, and reads it again while the pass runs
    await r.meshes.warm([r.ids[60] ?? ""]);
    r.onPost((m) => {
      if (kindOf(m) === "read 50") void r.meshes.warm([r.ids[60] ?? ""]);
    });
    expect(await r.meshes.measureFamilies(split(r.ids.slice(0, 60)))).toBe("done");
    const files = await fsp.readdir(r.cacheDir, { recursive: true });
    expect(files.filter((f) => f.endsWith(`${r.ids[60] ?? ""}.mesh`))).toHaveLength(1);
    expect((await cacheStats(r.cacheDir)).bytes).toBeLessThan(MESH_CACHE_LIMIT_BYTES / 10);
  });

  it("packs whole folders into measuring units of at most MEASURE_UNIT pieces, a larger folder alone", () => {
    const ids = (n: number, p: string) => Array.from({ length: n }, (_, i) => `${p}${String(i)}`);
    const units = familyUnits({ A: ids(300, "a"), B: ids(150, "b"), C: ids(500, "c"), D: ids(10, "d") }, 400);
    expect(units.map((u) => Object.keys(u))).toEqual([["A"], ["B"], ["C"], ["D"]]);
    expect(
      familyUnits({ A: ids(100, "a"), B: ids(100, "b"), C: ids(250, "c") }, 400).map(Object.keys),
    ).toEqual([["A", "B"], ["C"]]);
  });

  it("stops at Clear (reading cancelled) and when 3D is turned off, and says it stopped", async () => {
    const r = await rig(3);
    const pass = r.meshes.measureFamilies(split(r.ids));
    r.meshes.cancel();
    expect(await pass).toBe("stopped");
    expect(r.posted.length).toBeLessThanOrEqual(1);
    r.setEnabled(false);
    expect(await r.meshes.measureFamilies(split(r.ids))).toBe("stopped");
  });

  it("counts as reading while it runs, for the status the 3D settings show", async () => {
    const r = await rig(2);
    const pass = r.meshes.measureFamilies(split(r.ids));
    expect(r.meshes.extracting).toBe(true);
    expect((await r.meshes.info()).message).toMatch(
      /^Measuring TaleSpire's pieces .*: (starting|reading, part 1 of 1|measuring, part 1 of 1)\. Turning 3D off in Settings stops it\.$/,
    );
    await pass;
    expect(r.meshes.extracting).toBe(false);
  });

  it("tries a pass that left folders unmeasured again only after a wait that grows", async () => {
    const r = await rig(2);
    r.setEnabled(false); // every pass stops at once: the folders stay unmeasured
    await r.store.index();
    await r.store.settled();
    await r.store.index();
    expect(r.asked).toHaveLength(1);
    r.advance(RETRY_MS);
    await r.store.index();
    expect(r.asked).toHaveLength(2);
    await r.store.settled();
    r.advance(RETRY_MS);
    await r.store.index();
    expect(r.asked).toHaveLength(2);
    r.advance(RETRY_MS);
    await r.store.index();
    expect(r.asked).toHaveLength(3);
  });

  it("starts no pass while nothing can be read (no install, or 3D off)", async () => {
    const r = await rig(2, { available: false });
    await r.store.index();
    await r.store.index();
    expect(r.asked).toEqual([]);
  });

  it("plans a finished catalog again only when the catalog changes (a game update), then at once", async () => {
    const r = await rig(2);
    r.setEnabled(false);
    await r.store.index();
    await r.store.settled(); // stopped: a back-off is set
    r.advance(RETRY_MS);
    r.setEnabled(true);
    await r.store.index();
    await r.store.settled(); // done: the back-off is gone, and this catalog needs nothing more
    await r.store.index();
    expect(r.asked).toHaveLength(2);
    const updated: AssetCatalog = {
      ...r.catalog,
      assets: r.catalog.assets.map((a, i) => (i === 0 ? { ...a, folder: "A New Kit" } : a)),
    };
    r.setCatalog(updated);
    await r.store.index();
    expect(r.asked).toHaveLength(3);
    expect(r.asked[2]).toEqual(catalogFamilies(updated));
  });

  it("removes the temp files a killed write left in its folder, never this process's or anything else", async () => {
    const r = await rig(1);
    await fsp.mkdir(r.factsDir, { recursive: true });
    const names = [
      "facts.json.tmp-1234",
      "kits.json.tmp-99",
      `shapes.bin.tmp-${String(process.pid)}`,
      "notes.tmp-1",
      "facts.json",
    ];
    for (const n of names) await fsp.writeFile(path.join(r.factsDir, n), "x");
    expect(await cleanStaleTemp(r.factsDir)).toBe(2);
    expect((await fsp.readdir(r.factsDir)).sort()).toEqual([
      "facts.json",
      "notes.tmp-1",
      `shapes.bin.tmp-${String(process.pid)}`,
    ]);
  });
});

describe("the app's piece index", () => {
  it("is null without a catalog", async () => {
    const r = await rig(2);
    r.setCatalog(null);
    expect(await r.store.index()).toBeNull();
    expect(r.asked).toEqual([]);
  });

  it("starts the whole-catalog pass once, answers at once, and reads the measured facts when they are there", async () => {
    const r = await rig(3);
    const first = await r.store.index();
    // nothing measured yet: the catalog's pieces by words and size only
    expect(first?.search({ shape: "block" }).total).toBe(0);
    expect(r.asked).toEqual([catalogFamilies(r.catalog)]);
    await r.store.settled();
    const after = await r.store.index();
    expect(after).not.toBe(first);
    // the synthetic pieces are brick-red unit cubes, measured from their meshes
    expect(after?.search({ shape: "block", colour: "red" }).total).toBe(3);
    expect(after?.snapshot(r.ids[0] ?? "")?.visible).toEqual({
      min: { x: -0.5, y: 0, z: -0.5 },
      max: { x: 0.5, y: 1, z: 0.5 },
    });
    // every kit folder measured: asked again, nothing more is started, and the same index is kept
    expect(await r.store.index()).toBe(after);
    expect(r.asked).toHaveLength(1);
  });

  it("reads what a piece's faces leave open from the kept depth maps, and does without them", async () => {
    const r = await rig(2);
    await r.store.index();
    await r.store.settled();
    const lines = async (): Promise<string[]> =>
      (await r.store.index())?.search({ use: "a plain block" }).lines ?? [];
    // the synthetic pieces are whole cubes: nothing open, nothing unmeasured
    const whole = await lines();
    expect(whole.slice(1).map((l) => l.split(" | ").at(-1))).toEqual(
      Array.from({ length: 2 }, () => "a box, side by side both ways"),
    );
    // a damaged or missing file of maps: the same pieces, said to be without them
    for (const damage of [
      () => fsp.writeFile(path.join(r.factsDir, PROBES_FILE), "damaged"),
      () => fsp.rm(path.join(r.factsDir, PROBES_FILE)),
    ]) {
      await damage();
      const got = await lines();
      expect(got).toHaveLength(whole.length);
      expect(got[1]).toMatch(/; openings not measured$/);
    }
  });

  it("uses a reading only on the collider the catalog gives", async () => {
    const r = await rig(2);
    await r.store.index();
    await r.store.settled();
    const id = r.ids[0] ?? "";
    const reshaped: AssetCatalog = {
      ...r.catalog,
      assets: r.catalog.assets.map((a) =>
        a.uuid === id ? { ...a, size: { ...a.size, y: a.size.y + 1 } } : a,
      ),
    };
    r.setCatalog(reshaped);
    const index = await r.store.index();
    expect(index?.snapshot(id)?.visible).toBeUndefined();
    expect(index?.snapshot(r.ids[1] ?? "")?.visible).toBeDefined();
  });
});
