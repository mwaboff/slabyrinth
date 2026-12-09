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
};

export type MeshWorkerResponse =
  | { type: "progress"; id: number; done: number; total: number }
  /** `measured`: pieces whose facts were measured in this read (absent when no facts folder was given). */
  | { type: "read"; id: number; read: number; failed: number; bytes: number; measured?: number }
  | { type: "error"; id: number; message: string };
