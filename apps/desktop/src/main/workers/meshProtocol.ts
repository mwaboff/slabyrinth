/** Messages between MeshService (main thread) and mesh.worker, which reads pieces' shapes from TaleSpire cold. */
export type MeshWorkerRequest = {
  type: "read";
  id: number;
  installPath: string;
  cacheDir: string;
  limitBytes: number;
  uuids: string[];
  /** Where each read piece's measured facts are kept (userData/pieces), when they are kept at all. */
  factsDir?: string;
  /** Families (name to asset ids, all among `uuids`) whose kit tables to measure into `factsDir` too. */
  families?: Record<string, string[]>;
  /**
   * Read nothing: answer `uuids` grouped by the game bundle their first part is in (one "groups" response), from the
   * install's pack indexes only, so a pass can read one bundle's pieces at a time and unpack each bundle once.
   */
  groupByBundle?: true;
};

export type MeshWorkerResponse =
  | { type: "progress"; id: number; done: number; total: number }
  /** The shapes are in the cache. With a facts folder, "measuring" (progress) and "measured" (the end) follow. */
  | { type: "read"; id: number; read: number; failed: number; bytes: number }
  | { type: "measuring"; id: number; done: number; total: number }
  /**
   * `measured`: pieces whose facts were measured in this read (the others' were there for their mesh); `kits`: families
   * whose kits were (absent when no families were given).
   */
  | { type: "measured"; id: number; measured: number; kits?: number }
  /** groupByBundle: the asset ids by bundle, bundles in path order (ids the index lacks in one last group). */
  | { type: "groups"; id: number; groups: string[][] }
  | { type: "error"; id: number; message: string };
