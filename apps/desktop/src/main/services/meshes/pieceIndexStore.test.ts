/**
 * The piece index find_pieces reads in the app: the catalog with the facts the mesh reader keeps in the data folder,
 * only readings taken on the catalog's own collider, and the whole-catalog pass started once when kit folders are not
 * measured yet. Temp dirs and a synthetic install only.
 */
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { buildCatalogFromInstall } from "@slabyrinth/core/catalog";
import type { AssetCatalog } from "@slabyrinth/core/contracts/compiler";
import { bundledPalettes } from "@slabyrinth/core/palette";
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

/**
 * `breaks`: the kind of job (kindOf) the reader fails; `corrupt`: the bundle (b<k>) no reader can unpack; `first`: the
 * first piece's id (a palette's own piece, so that the others are its relatives).
 */
async function rig(
  n: number,
  o: { unreadable?: number; available?: boolean; breaks?: string; corrupt?: number; first?: string } = {},
) {
  const root = await tempDir("slab-pieces-");
  dirs.push(root);
  const ids = Array.from({ length: n }, (_, i) => (i === 0 ? o.first : undefined) ?? uuid(i + 1));
  const synth = syntheticInstall(ids);
  /** Bundles another program holds open now (their names). */
  const locked = new Set<string>();
  const fs: typeof synth.fs = {
    ...synth.fs,
    readFile: (p) =>
      locked.has(path.basename(p)) ? Promise.reject(new Error(`EBUSY ${p}`)) : synth.fs.readFile(p),
  };
  // piece `unreadable` (its prefab is p<k>) cannot be read from its bundle
  const extract: BundleExtractor = (bytes, names, opts) => {
    if (o.corrupt !== undefined && bytes[0] === o.corrupt) throw new Error("not a bundle");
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
  let busy = false;
  let installed = true;
  /** Every "meshes:status" the window got: was the service reading or measuring? */
  const pushed: boolean[] = [];
  const meshes: MeshService = new MeshService({
    cacheDir,
    factsDir,
    installPath: () => Promise.resolve(installed ? SYNTH_INSTALL : null),
    enabled: () => enabled,
    spawn: () => {
      const handle = createMeshHandler({ fs, extract });
      return inProcessPort<MeshWorkerRequest, MeshWorkerResponse>((msg, post) => {
        posted.push(msg);
        onPost(msg);
        if (o.breaks === kindOf(msg)) {
          post({ type: "error", id: msg.id, message: "the reader broke" });
          return;
        }
        return handle(msg, post);
      });
    },
    busy: () => busy,
    joined: (measured) => store.joined(measured),
    emit: (channel, payload) => {
      if (channel === "meshes:status") pushed.push((payload as { extracting: boolean }).extracting);
    },
    logger: memoryLogger(),
  });
  const asked: Array<Record<string, string[]>> = [];
  let cat: AssetCatalog | null = catalog;
  let clock = 0;
  const palettes: [] = [];
  const store: PieceIndexStore = new PieceIndexStore({
    factsDir,
    catalog: () => cat,
    palettes: () => palettes,
    measure: (families, background) => {
      asked.push(families);
      return meshes.measureFamilies(families, undefined, background);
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
    setBusy: (on: boolean) => {
      busy = on;
    },
    setInstalled: (on: boolean) => {
      installed = on;
    },
    locked,
    /** The pieces that have facts on disk now. */
    measured: async () =>
      Object.keys(
        decodeFactsFile(await fsp.readFile(path.join(factsDir, FACTS_FILE), "utf8").catch(() => "")),
      ),
    pushed,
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
    const during: { message?: string } = {};
    r.onPost((m) => {
      if (kindOf(m) === "read 2") void r.meshes.info().then((i) => Object.assign(during, i));
    });
    await r.meshes.measureFamilies(split(r.ids));
    expect(during).toMatchObject({ state: "reading", extracting: true });
    expect(during.message).toMatch(
      /^Measuring TaleSpire's pieces .*: (reading|measuring), part 1 of 1\. Turning 3D off in Settings stops it\.$/,
    );
    expect(r.meshes.extracting).toBe(false);
    // and says afterwards what it did
    expect((await r.meshes.info()).message).toBe(
      "Measured 2 new or changed pieces. Claude can now find them by their shape and colour. 2 pieces read from TaleSpire. Kept on this PC only.",
    );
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

describe("measuring by itself after a catalogue check", () => {
  /** Lets a waiting pass look several times whether it may go on. */
  const aWhile = (): Promise<void> => new Promise((done) => setTimeout(done, 350));

  it("measures what is new without anyone asking; with nothing changed it reads nothing and says nothing", async () => {
    const r = await rig(3);
    await r.store.measureNew();
    await r.store.settled();
    expect(r.posted.map(kindOf)).toEqual(["plan", "read 3", "measure 1 kits"]);
    expect((await r.store.index())?.search({ shape: "block" }).total).toBe(3);

    // the next start of the app, over the same folders and the same game
    const next = new PieceIndexStore({
      factsDir: r.factsDir,
      catalog: () => r.catalog,
      palettes: () => [],
      measure: (families, background) => r.meshes.measureFamilies(families, undefined, background),
      logger: memoryLogger(),
    });
    stores.push(next);
    r.posted.length = 0;
    r.pushed.length = 0;
    await next.measureNew();
    await next.settled();
    expect(r.posted.map(kindOf)).toEqual(["plan"]);
    expect(r.pushed).not.toContain(true);
  });

  it("does nothing without a catalogue, and nothing while nothing can be read", async () => {
    const none = await rig(1);
    none.setCatalog(null);
    await none.store.measureNew();
    const off = await rig(1, { available: false });
    await off.store.measureNew();
    expect([none.asked, off.asked]).toEqual([[], []]);
  });

  it("starts no unit while the app builds or lays out a scene, until someone asks for the pieces", async () => {
    const r = await rig(3);
    r.setBusy(true);
    await r.store.measureNew();
    await aWhile();
    expect(r.posted.map(kindOf)).toEqual(["plan"]);
    r.setBusy(false);
    await aWhile();
    expect(r.posted.map(kindOf)).toContain("read 3");
    await r.store.settled();

    const asked = await rig(3);
    asked.setBusy(true);
    await asked.store.measureNew();
    await asked.store.index(); // Claude's piece search: the pass that waits goes on
    await asked.store.settled();
    expect(asked.posted.map(kindOf)).toEqual(["plan", "read 3", "measure 1 kits"]);
  });

  it("rests after each unit as long as the unit took", async () => {
    const r = await rig(51); // two bundles: two reading units
    const at: number[] = [];
    r.onPost((m) => {
      if (!kindOf(m).startsWith("read")) return;
      at.push(Date.now());
      // the first bundle takes a while to unpack
      if (at.length === 1) for (const until = Date.now() + 300; Date.now() < until;);
    });
    await r.store.measureNew();
    await r.store.settled();
    expect(at).toHaveLength(2);
    expect((at[1] ?? 0) - (at[0] ?? 0)).toBeGreaterThanOrEqual(590);
  });

  it("once stopped it does not start by itself again for that catalogue; an ask and the next update do", async () => {
    for (const next of ["ask", "update"] as const) {
      const r = await rig(2);
      r.setBusy(true);
      await r.store.measureNew();
      await aWhile();
      r.setEnabled(false); // 3D turned off while it waits
      await r.store.settled();
      expect(r.posted.map(kindOf)).toEqual(["plan"]);
      r.setEnabled(true);
      r.setBusy(false);
      r.advance(RETRY_MS);
      await r.store.measureNew();
      expect(r.asked).toHaveLength(1);
      if (next === "ask") await r.store.index();
      else {
        // the window says these are being measured: 3D is on
        r.setCatalog({ ...r.catalog });
        await r.store.measureNew();
      }
      await r.store.settled();
      expect(await r.measured(), next).toHaveLength(2);
    }
  });

  /** The catalogue without its last pieces: the game before an update that added them. */
  const before = (c: AssetCatalog, n: number): AssetCatalog => ({ ...c, assets: c.assets.slice(0, n) });

  it("measures an update found while a pass runs as soon as that pass has ended", async () => {
    const r = await rig(120);
    r.setCatalog(before(r.catalog, 50));
    r.onPost((m) => {
      if (kindOf(m) !== "read 50" || r.asked.length > 1) return;
      r.setCatalog(r.catalog);
      void r.store.measureNew();
    });
    await r.store.measureNew();
    await r.store.settled();
    expect(r.asked).toHaveLength(2);
    expect(await r.measured()).toHaveLength(120);
  });

  it("measures an update at once after a pass that failed: the wait is the failed catalogue's", async () => {
    const r = await rig(120, { breaks: "read 50" });
    r.setCatalog(before(r.catalog, 50));
    await r.store.measureNew();
    await r.store.settled();
    await r.store.measureNew(); // the same catalogue: too soon
    expect(r.asked).toHaveLength(1);
    r.setCatalog(r.catalog);
    await r.store.measureNew();
    expect(r.asked).toHaveLength(2);
  });

  it("does not follow a stopped pass with another, whatever was found meanwhile (the app may be quitting)", async () => {
    const r = await rig(120);
    r.setCatalog(before(r.catalog, 50));
    r.onPost((m) => {
      if (kindOf(m) !== "read 50") return;
      r.setCatalog(r.catalog);
      r.meshes.cancel();
    });
    await r.store.measureNew();
    await r.store.settled();
    expect(r.asked).toHaveLength(1);
  });

  it("counts what was measured, says what cannot be, and does not try that again", async () => {
    const r = await rig(100, { corrupt: 1 });
    await r.store.measureNew();
    await r.store.settled();
    expect(await r.measured()).toHaveLength(50);
    expect((await r.meshes.info()).message).toMatch(
      /^Measured 50 new or changed pieces\. Claude can now find them by their shape and colour; 50 more could not be read\. /,
    );
    r.setCatalog({ ...r.catalog });
    await r.store.measureNew();
    await r.store.settled();
    expect(r.posted.filter((m) => kindOf(m).startsWith("read"))).toHaveLength(2);
  });

  it("an install that goes away during a pass is a failed pass, tried again", async () => {
    const r = await rig(150);
    r.onPost((m) => {
      if (kindOf(m) === "plan") r.setInstalled(false);
    });
    await r.store.measureNew();
    await r.store.settled();
    r.onPost(() => undefined);
    r.setInstalled(true);
    expect(await r.measured()).toEqual([]);
    expect((await r.meshes.info()).message).toMatch(/^Couldn't measure all of TaleSpire's pieces\. /);
    r.advance(RETRY_MS);
    await r.store.index();
    await r.store.settled();
    expect(await r.measured()).toHaveLength(150);
  });

  it("reads a bundle that was only locked again, and says until then that not all is measured", async () => {
    const r = await rig(100);
    r.locked.add("b1");
    await r.store.measureNew();
    await r.store.settled();
    expect(await r.measured()).toHaveLength(50);
    expect((await r.meshes.info()).message).toMatch(/^Couldn't measure all of TaleSpire's pieces\. /);
    r.locked.clear();
    r.advance(RETRY_MS);
    await r.store.index();
    await r.store.settled();
    expect(await r.measured()).toHaveLength(100);
    // only what was missing
    expect((await r.meshes.info()).message).toMatch(/^Measured 50 new or changed pieces\. /);
  });

  it("says in plain words when it could not measure, and that maps still build", async () => {
    const r = await rig(2, { breaks: "read 2" });
    await r.store.measureNew();
    await r.store.settled();
    expect((await r.meshes.info()).message).toMatch(
      /^Couldn't measure all of TaleSpire's pieces\. Maps still build with the built-in set, and Slabyrinth will try again\. /,
    );
  });
});

describe("the pieces a new plan remembers", () => {
  /** A palette's own prop: the synthetic pieces are alike in all but their number, so the others are its relatives. */
  const crate = bundledPalettes().palettes["generic"]?.roles["feature.crate"]?.variants[0]?.asset ?? "";

  it("are the measured pieces that stand beside a palette piece, and the pass says how many joined", async () => {
    const o = { first: crate, available: true };
    const r = await rig(3, o);
    expect(await r.store.relatives()).toEqual({}); // nothing is measured yet, and asking starts nothing
    expect(r.asked).toEqual([]);
    await r.store.measureNew();
    await r.store.settled();
    const found = await r.store.relatives();
    expect(Object.entries(found).map(([id, p]) => [id, p.of])).toEqual([
      [r.ids[1], crate],
      [r.ids[2], crate],
    ]);
    expect((await r.meshes.info()).message).toMatch(
      /^Measured 3 new or changed pieces\. Claude can now find them by their shape and colour, and 2 of them join the themes of new maps\. /,
    );
    // 3D off or no install: a new plan remembers none; no catalog: neither
    o.available = false;
    expect(await r.store.relatives()).toEqual({});
    o.available = true;
    r.setCatalog(null);
    expect(await r.store.relatives()).toEqual({});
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
