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
};

export type MeshWorkerResponse =
  | { type: "progress"; id: number; done: number; total: number }
  /**
   * `measured`: pieces whose facts were measured in this read; `kits`: families whose kit tables were (each absent when
   * not asked for).
   */
  | {
      type: "read";
      id: number;
      read: number;
      failed: number;
      bytes: number;
      measured?: number;
      kits?: number;
    }
  | { type: "error"; id: number; message: string };
