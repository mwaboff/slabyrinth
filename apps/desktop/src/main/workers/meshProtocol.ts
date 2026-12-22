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
   * Read nothing: from the install's pack indexes and the facts folder only, answer which of `uuids` (with `families`,
   * the whole catalog) must be read and measured, grouped by the game bundle their first part is in, and which
   * families' kit tables are out of date (one "plan" response; factsStore.ts staleFacts).
   */
  plan?: true;
  /** The whole catalog now: facts of other pieces and kits of other families are dropped when the files are written. */
  keep?: { ids: string[]; families: string[] };
};

export type MeshWorkerResponse =
  | { type: "progress"; id: number; done: number; total: number }
  /** The shapes are in the cache. With a facts folder, "measuring" (progress) and "measured" (the end) follow. */
  | { type: "read"; id: number; read: number; failed: number; bytes: number }
  | { type: "measuring"; id: number; done: number; total: number }
  /**
   * `measured`: pieces whose facts were measured in this read (the others' were there for their mesh); `kits`: families
   * whose kits were (absent when no families were given); `known`, `cannot`: the asked pieces that have facts now, and
   * those that cannot have any (factsStore.ts FactsUpdate; the rest could not be tried).
   */
  | { type: "measured"; id: number; measured: number; kits?: number; known: string[]; cannot: string[] }
  /** plan: the pieces to read, by bundle in path order, and the families whose kits to measure again. */
  | { type: "plan"; id: number; groups: string[][]; families: string[] }
  | { type: "error"; id: number; message: string };
