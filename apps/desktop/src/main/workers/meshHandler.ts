import type { ReadonlyFs } from "@slabyrinth/core";
import { installMeshSource, type BundleExtractor } from "@slabyrinth/scene3d";
import { DiskMeshCache } from "../services/meshes/diskCache";
import { updateCatalogFacts, updatePieceFacts } from "../services/meshes/factsStore";
import { nodeReadonlyFs } from "../services/talespire/steamLocator";
import type { MeshWorkerRequest, MeshWorkerResponse } from "./meshProtocol";

/**
 * Worker-side reader of pieces' shapes (pure of worker plumbing: mesh.worker wires it to parentPort; tests call it
 * directly with a synthetic install). Reads the install read-only, one bundle at a time (scene3d releases each before
 * the next), and writes the decoded shapes to the app's own cache folder, and, given a facts folder, each read piece's
 * measured facts there (and the kit table of each family it is given).
 */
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
        const facts = msg.families
          ? await updateCatalogFacts(msg.factsDir, msg.families, got, progress)
          : await updatePieceFacts(msg.factsDir, got, progress);
        post({
          type: "measured",
          id: msg.id,
          measured: facts.measured,
          ...(facts.kits !== undefined ? { kits: facts.kits } : {}),
        });
      }
    } catch (err) {
      post({ type: "error", id: msg.id, message: err instanceof Error ? err.message : String(err) });
    }
  };
}
