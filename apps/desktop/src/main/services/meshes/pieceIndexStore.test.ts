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
import { MeshService } from "./meshService";
import { PieceIndexStore, RETRY_MS, catalogFamilies } from "./pieceIndexStore";

const uuid = (i: number): string => `cccccccc-0000-4000-8000-${String(i).padStart(12, "0")}`;
const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await fsp.rm(d, { recursive: true, force: true });
});

async function rig(n: number) {
  const root = await tempDir("slab-pieces-");
  dirs.push(root);
  const ids = Array.from({ length: n }, (_, i) => uuid(i + 1));
  const synth = syntheticInstall(ids);
  const { catalog } = await buildCatalogFromInstall(synth.fs, SYNTH_INSTALL);
  const factsDir = path.join(root, "pieces");
  /** Every request a reader was given, in order. */
  const posted: MeshWorkerRequest[] = [];
  let enabled = true;
  const meshes = new MeshService({
    cacheDir: path.join(root, "meshes"),
    factsDir,
    installPath: () => Promise.resolve(SYNTH_INSTALL),
    enabled: () => enabled,
    spawn: () => {
      const handle = createMeshHandler({ fs: synth.fs, extract: synth.extract });
      return inProcessPort<MeshWorkerRequest, MeshWorkerResponse>((msg, post) => {
        posted.push(msg);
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
  });
  return {
    ids,
    catalog,
    store,
    asked,
    meshes,
    posted,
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

describe("the facts pass, one kit folder at a time", () => {
  it("reads and measures each folder in its own job, and a 3D read asked meanwhile goes before the next folder", async () => {
    const r = await rig(4);
    const [a, b, c, d] = r.ids;
    const pass = r.meshes.measureFamilies(split([a ?? "", b ?? "", c ?? ""]));
    const view = r.meshes.warm([d ?? ""]);
    expect(await pass).toBe("done");
    await view;
    expect(
      r.posted.map((m) => (m.families ? Object.keys(m.families).join() : `warm ${m.uuids.join()}`)),
    ).toEqual(["Kit 0", `warm ${d ?? ""}`, "Kit 1", "Kit 2"]);
    // each job's reader is given one folder's pieces only
    expect(r.posted.map((m) => m.uuids.length)).toEqual([1, 1, 1, 1]);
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
      /^Measuring TaleSpire's pieces .*: kit [12] of 2\. Clear stops it\.$/,
    );
    await pass;
    expect(r.meshes.extracting).toBe(false);
  });

  it("tries a pass that left folders unmeasured again only after a wait that grows", async () => {
    const r = await rig(2);
    r.setEnabled(false); // every pass stops at once: the folders stay unmeasured
    await r.store.index();
    await r.meshes.measureFamilies({}); // let the stopped pass end
    await new Promise((res) => setTimeout(res, 0));
    await r.store.index();
    expect(r.asked).toHaveLength(1);
    r.advance(RETRY_MS);
    await r.store.index();
    expect(r.asked).toHaveLength(2);
    await new Promise((res) => setTimeout(res, 0));
    r.advance(RETRY_MS);
    await r.store.index();
    expect(r.asked).toHaveLength(2);
    r.advance(RETRY_MS);
    await r.store.index();
    expect(r.asked).toHaveLength(3);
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
    await r.meshes.measureCatalog({}); // waits for the queued pass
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

  it("uses a reading only on the collider the catalog gives", async () => {
    const r = await rig(2);
    await r.store.index();
    await r.meshes.measureCatalog({});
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
