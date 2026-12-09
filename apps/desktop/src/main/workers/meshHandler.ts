import type { ReadonlyFs } from "@slabyrinth/core";
import { installMeshSource, type BundleExtractor } from "@slabyrinth/scene3d";
import { DiskMeshCache } from "../services/meshes/diskCache";
import { updateKitFacts, updatePieceFacts } from "../services/meshes/factsStore";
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
      // each read piece's facts, measured once per mesh (services/meshes/factsStore.ts)
      const facts = msg.factsDir ? await updatePieceFacts(msg.factsDir, got) : null;
      const kits =
        msg.factsDir && msg.families ? await updateKitFacts(msg.factsDir, msg.families, got) : null;
      post({
        type: "read",
        id: msg.id,
        read,
        failed: got.size - read,
        bytes: cache.bytes,
        ...(facts ? { measured: facts.measured } : {}),
        ...(kits !== null ? { kits } : {}),
      });
    } catch (err) {
      post({ type: "error", id: msg.id, message: err instanceof Error ? err.message : String(err) });
    }
  };
}
