import type { ReadonlyFs } from "@slabyrinth/core";
import { installMeshSource, type BundleExtractor, type PackAsset } from "@slabyrinth/scene3d";
import { DiskMeshCache } from "../services/meshes/diskCache";
import {
  staleFacts,
  updateCatalogFacts,
  updatePieceFacts,
  type FactsOptions,
} from "../services/meshes/factsStore";
import { nodeReadonlyFs } from "../services/talespire/steamLocator";
import type { MeshWorkerRequest, MeshWorkerResponse } from "./meshProtocol";

/**
 * Worker-side reader of pieces' shapes (pure of worker plumbing: mesh.worker wires it to parentPort; tests call it
 * directly with a synthetic install). Reads the install read-only, one bundle at a time (scene3d releases each before
 * the next), and writes the decoded shapes to the app's own cache folder, and, given a facts folder, each read piece's
 * measured facts there (and the kit table of each family it is given).
 */
/**
 * Asset ids grouped by the bundle file their first part is in (a piece of several bundles is read with the first, and
 * its others opened then too), bundles in path order, ids in order; ids the index lacks form one last group.
 */
export function byBundle(assets: ReadonlyMap<string, PackAsset>, uuids: readonly string[]): string[][] {
  const groups = new Map<string, string[]>();
  for (const uuid of [...new Set(uuids)].sort()) {
    const a = assets.get(uuid.toLowerCase());
    const first = a?.parts[0];
    const key = a && first ? `${a.packPath}/Assets/${first.bundleId}` : "￿";
    const g = groups.get(key);
    if (g) g.push(uuid);
    else groups.set(key, [uuid]);
  }
  return [...groups.keys()].sort().map((k) => groups.get(k) ?? []);
}

export function createMeshHandler(
  o: { fs?: ReadonlyFs; extract?: BundleExtractor } = {},
): (msg: MeshWorkerRequest, post: (r: MeshWorkerResponse) => void) => Promise<void> {
  return async (msg, post) => {
    try {
      const cache = new DiskMeshCache(msg.cacheDir, msg.limitBytes);
      const source = installMeshSource({
        fs: o.fs ?? nodeReadonlyFs,
        installPath: msg.installPath,
        cache,
        ...(o.extract ? { extract: o.extract } : {}),
        // shapes and colours in the one pass (one bundle open, ~1% more work): a scene by kind and one in real
        // colours share the read, and switching never reads the game again (the by-kind scene never opens them)
        colour: true,
        onProgress: (done, total) => {
          post({ type: "progress", id: msg.id, done, total });
        },
      });
      if (msg.plan) {
        const idx = await source.index();
        const stale = msg.factsDir
          ? await staleFacts(
              msg.factsDir,
              msg.families ?? {},
              await source.sourceKeys(msg.uuids),
              (u) => idx.assets.get(u.toLowerCase())?.geom,
            )
          : { pieces: [], families: [] };
        post({
          type: "plan",
          id: msg.id,
          groups: byBundle(idx.assets, stale.pieces),
          families: stale.families,
        });
        return;
      }
      const got = await source.load(msg.uuids);
      let read = 0;
      for (const v of got.values()) if (v.kind === "mesh") read++;
      // the shapes first, so the 3D view goes on; then each read piece's facts, once per mesh and collider (and, given
      // the families, each family's kits, family by family)
      post({ type: "read", id: msg.id, read, failed: got.size - read, bytes: cache.bytes });
      if (msg.factsDir) {
        const progress = (done: number, total: number): void => {
          post({ type: "measuring", id: msg.id, done, total });
        };
        // each piece's source key, so the next pass knows which ones a game update changed
        const o: FactsOptions = {
          sources: await source.sourceKeys(msg.uuids),
          ...(msg.keep ? { keep: { ids: new Set(msg.keep.ids), families: new Set(msg.keep.families) } } : {}),
        };
        const facts = msg.families
          ? await updateCatalogFacts(msg.factsDir, msg.families, got, progress, o)
          : await updatePieceFacts(msg.factsDir, got, progress, o);
        post({
          type: "measured",
          id: msg.id,
          measured: facts.measured,
          ...(facts.kits !== undefined ? { kits: facts.kits } : {}),
          known: facts.known,
          cannot: facts.cannot,
        });
      }
    } catch (err) {
      post({ type: "error", id: msg.id, message: err instanceof Error ? err.message : String(err) });
    }
  };
}
