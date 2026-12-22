/**
 * The mesh source over a TaleSpire install (design §2.4): for any asset id the install's pack indexes list, its
 * parts' prefabs are read from the game's bundles and assembled; the result is kept in a mesh cache keyed by a source
 * key (the extractor version, the asset's part list and each bundle file's size and modified time), so a game update
 * re-reads only the pieces whose bundles changed. A piece that cannot be read is a box with its reason, and that
 * failure is cached under the same key (source/meshFile.ts): it is not read again until its bundle changes.
 *
 * Pure: the host gives the install's files (core's ReadonlyFs, read-only) and the cache (`MeshCache`). Cold reading is
 * slow (LZMA unpacks a whole bundle, textures included, to reach its meshes: seconds per bundle), so bundles are read
 * one at a time and each is released before the next.
 */
import { h64hex, joinPath, type ReadonlyFs } from "@slabyrinth/core";
import { linearToRgb, toLinear } from "../geom/colourSpace";
import type { FallbackReason, MeshColours, MeshData, MeshLookup, MeshSource } from "../types/index";
import { UnsupportedFormat } from "../unity/errors";
import { LoadedBundle, applyAll, findPrefabRoot, prefabGeometry, trs } from "../unity/prefab";
import { prefabColour } from "../unity/surface";
import { colourKey, decodeColourFile, encodeColourFile } from "./colourFile";
import {
  MESH_FILE_VERSION,
  decodeCacheFile,
  encodeFailureFile,
  encodeMeshFile,
  quantised,
  recordedFailure,
  type MeshFailure,
} from "./meshFile";
import { readPackIndex, type PackAsset, type PackIndex } from "./packIndex";

/** Bumped when extraction changes what a mesh holds: every cached mesh is then read again. */
export const EXTRACTOR_VERSION = 1;

/** The record of a piece whose colours could not be read: grey, no area (read back as "no colours"). */
function noColours(m: MeshData): MeshColours {
  const n = m.positions.length / 3;
  const grey = new Uint8Array(n * 3).fill(128);
  return {
    vertex: grey,
    submesh: grey,
    alpha: new Uint8Array(n).fill(255),
    fallback: new Uint8Array(n).fill(1),
    rgb: [128, 128, 128],
    area: 0,
    fallbackArea: 0,
  };
}

/** The mesh with its colours, unless none were read (a recorded "no colours" has no area at all). */
function withColours(m: MeshData, c: MeshColours | null): MeshData {
  return c && c.area + c.fallbackArea > 0 ? { ...m, colours: c } : m;
}

/** A piece's colour side file, beside its mesh file. */
const colourPath = (meshPath: string): string => meshPath.replace(/\.mesh$/, ".colour");

/** Where meshes are cached between runs (CLI: .cache/meshes; app: userData/meshes). Paths are relative, "/"-separated. */
export interface MeshCache {
  read(path: string): Promise<Uint8Array | null>;
  write(path: string, bytes: Uint8Array): Promise<void>;
}

/**
 * Reads the named prefabs out of one bundle file: a mesh each, or why not. Throws when the bundle is unreadable. With
 * `colour`, each mesh also carries its true colours when they could be read (a mesh without them is still a mesh).
 */
export type BundleExtractor = (
  bundle: Uint8Array,
  assetNames: readonly string[],
  opts?: { colour?: boolean },
) => Map<string, MeshData | Error>;

/** The Unity readers (unity/): the default extractor. */
export const unityExtractor: BundleExtractor = (bytes, names, opts = {}) => {
  const lb = new LoadedBundle(bytes);
  const out = new Map<string, MeshData | Error>();
  for (const name of names) {
    try {
      const root = findPrefabRoot(lb, name);
      if (root === undefined) {
        out.set(name, new Error(`no prefab ${name}`));
        continue;
      }
      const mesh = prefabGeometry(lb, root);
      if (opts.colour) {
        try {
          const c = prefabColour(lb, root);
          if (c.vertexRgb.length === mesh.positions.length)
            mesh.colours = {
              vertex: c.vertexRgb,
              submesh: c.submeshRgb,
              alpha: c.alpha,
              fallback: c.fallback,
              rgb: c.rgb,
              area: c.area,
              fallbackArea: c.fallbackArea,
            };
        } catch {
          // its colours could not be read: the mesh stands without them (its by-kind colour, counted)
        }
      }
      out.set(name, mesh);
    } catch (e) {
      out.set(name, e instanceof Error ? e : new Error(String(e)));
    }
  }
  return out;
};

/** The colours of a piece of several parts: joined in vertex order, the whole an area-weighted mean (linear light). */
function joinColours(parts: ReadonlyArray<MeshColours | undefined>): MeshColours | undefined {
  if (parts.length === 0 || parts.some((p) => p === undefined)) return undefined;
  const ps = parts as readonly MeshColours[];
  if (ps.length === 1) return ps[0];
  const n = ps.reduce((s, p) => s + p.alpha.length, 0);
  const vertex = new Uint8Array(n * 3);
  const submesh = new Uint8Array(n * 3);
  const alpha = new Uint8Array(n);
  const fallback = new Uint8Array(n);
  let at = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  let area = 0;
  let fallbackArea = 0;
  for (const p of ps) {
    vertex.set(p.vertex, at * 3);
    submesh.set(p.submesh, at * 3);
    alpha.set(p.alpha, at);
    fallback.set(p.fallback, at);
    at += p.alpha.length;
    r += toLinear(p.rgb[0]) * p.area;
    g += toLinear(p.rgb[1]) * p.area;
    b += toLinear(p.rgb[2]) * p.area;
    area += p.area;
    fallbackArea += p.fallbackArea;
  }
  const rgb = area > 0 ? linearToRgb(r / area, g / area, b / area) : (ps[0]?.rgb ?? [128, 128, 128]);
  return { vertex, submesh, alpha, fallback, rgb, area, fallbackArea };
}

export interface InstallSourceOptions {
  fs: ReadonlyFs;
  installPath: string;
  cache: MeshCache | null;
  extract?: BundleExtractor;
  /** After each bundle read cold: how many of how many. */
  onProgress?: (done: number, total: number, bundleId: string) => void;
  /**
   * false: answer from the cache only; a piece not in it is a box with reason "not-read-yet" and no game file is
   * opened beyond the pack indexes and the bundles' sizes (a host reads the rest in the background). Default true.
   */
  coldRead?: boolean;
  /**
   * true: also read each piece's true colours (the colour view), cached in a `.colour` side file beside its mesh
   * (source/colourFile.ts); a piece whose mesh is cached but whose colours are not is read again once. Default false:
   * nothing about colour is read, written or returned.
   */
  colour?: boolean;
}

export interface InstallStats {
  /** Pieces answered from the cache. */
  cacheHits: number;
  /** Pieces read from the game's bundles this run. */
  extracted: number;
  bundlesRead: number;
  /** Pieces that fell back to boxes. */
  failed: number;
}

export interface InstallMeshSource extends MeshSource {
  readonly stats: InstallStats;
  /** The install's pack indexes (read once). */
  index(): Promise<PackIndex>;
  /**
   * Each listed piece's source key (the key its mesh is cached under: the extractor version, its part list and each of
   * its bundles' size and modified time), from the pack indexes and the bundles' sizes only: a changed key means the
   * game changed a bundle the piece is in. Pieces the index lacks, or whose bundle is missing, are left out.
   */
  sourceKeys(uuids: readonly string[]): Promise<Map<string, string>>;
}

export function installMeshSource(o: InstallSourceOptions): InstallMeshSource {
  const extract = o.extract ?? unityExtractor;
  const stats: InstallStats = { cacheHits: 0, extracted: 0, bundlesRead: 0, failed: 0 };
  let indexP: Promise<PackIndex> | null = null;
  const index = (): Promise<PackIndex> => (indexP ??= readPackIndex(o.fs, o.installPath));
  const bundlePath = (a: PackAsset, bundleId: string): string => joinPath(a.packPath, "Assets", bundleId);

  /** A piece's source key from its bundles' stats, or the first bundle it lacks. One stat per bundle per `stat`. */
  const keyer = (): ((asset: PackAsset) => Promise<{ key: string } | { missing: string }>) => {
    const statCache = new Map<string, { size: number; mtimeMs: number } | null>();
    const bundleStat = async (path: string): Promise<{ size: number; mtimeMs: number } | null> => {
      if (!statCache.has(path)) {
        const s = await o.fs.stat(path);
        statCache.set(path, s && !s.isDirectory ? { size: s.size, mtimeMs: s.mtimeMs } : null);
      }
      return statCache.get(path) ?? null;
    };
    return async (asset) => {
      const files: Array<[string, number, number]> = [];
      for (const id of [...new Set(asset.parts.map((p) => p.bundleId))].sort()) {
        const s = await bundleStat(bundlePath(asset, id));
        if (!s) return { missing: id };
        files.push([id, s.size, s.mtimeMs]);
      }
      return {
        key: h64hex(
          JSON.stringify({ x: EXTRACTOR_VERSION, f: MESH_FILE_VERSION, parts: asset.parts, files }),
        ),
      };
    };
  };

  async function sourceKeys(uuids: readonly string[]): Promise<Map<string, string>> {
    const idx = await index();
    const keyOf = keyer();
    const out = new Map<string, string>();
    for (const uuid of uuids) {
      const asset = idx.assets.get(uuid.toLowerCase());
      if (!asset || asset.parts.length === 0) continue;
      const k = await keyOf(asset);
      if ("key" in k) out.set(uuid, k.key);
    }
    return out;
  }

  async function load(uuids: readonly string[]): Promise<ReadonlyMap<string, MeshLookup>> {
    const idx = await index();
    const out = new Map<string, MeshLookup>();
    const box = (uuid: string, reason: FallbackReason, detail?: string, passing = false): void => {
      stats.failed++;
      out.set(uuid, {
        kind: "box",
        reason,
        ...(detail !== undefined ? { detail } : {}),
        ...(passing ? { passing: true } : {}),
      });
    };
    const keyOf = keyer();
    // 1. index, bundles present, source key, cache
    /** A piece to read; `cached` when only its colours are missing (its cached mesh answers if the read fails). */
    const todo: Array<{ uuid: string; asset: PackAsset; key: string; path: string; cached?: MeshData }> = [];
    for (const uuid of uuids) {
      const asset = idx.assets.get(uuid.toLowerCase());
      if (!asset) {
        box(uuid, "not-in-index");
        continue;
      }
      if (asset.parts.length === 0) {
        box(uuid, "no-parts");
        continue;
      }
      const k = await keyOf(asset);
      if ("missing" in k) {
        box(uuid, "bundle-missing", k.missing);
        continue;
      }
      const key = k.key;
      const path = `v${EXTRACTOR_VERSION}/${asset.packId}/${uuid.toLowerCase()}.mesh`;
      const cached = o.cache ? await o.cache.read(path) : null;
      const entry = cached ? decodeCacheFile(cached, key) : null;
      let colours: MeshColours | null = null;
      if (entry?.kind === "mesh" && o.colour && o.cache) {
        const bytes = await o.cache.read(colourPath(path));
        colours = bytes ? decodeColourFile(bytes, colourKey(key), entry.mesh.positions.length / 3) : null;
      }
      if (entry?.kind === "mesh" && (!o.colour || colours)) {
        stats.cacheHits++;
        out.set(uuid, { kind: "mesh", mesh: withColours(entry.mesh, colours), geom: asset.geom });
      } else if (entry?.kind === "failed") {
        // read before and found unreadable: a box with its reason until the bundle changes (the key with it)
        stats.cacheHits++;
        box(uuid, entry.reason, entry.detail);
      } else if (entry?.kind === "mesh") todo.push({ uuid, asset, key, path, cached: entry.mesh });
      else todo.push({ uuid, asset, key, path });
    }
    if (todo.length === 0) return out;
    /** A piece whose colours could not be read now: its cached mesh without them (by-kind colour), else a box. */
    const uncoloured = (t: (typeof todo)[number], reason: FallbackReason, detail?: string): void => {
      if (t.cached) {
        stats.cacheHits++;
        out.set(t.uuid, {
          kind: "mesh",
          mesh: t.cached,
          geom: t.asset.geom,
          // cache only: its colours are still to be read (a cold read that failed is not pending)
          ...(reason === "not-read-yet" ? { coloursPending: true as const } : {}),
        });
      } else box(t.uuid, reason, detail);
    };
    if (o.coldRead === false) {
      for (const t of todo) uncoloured(t, "not-read-yet");
      return out;
    }

    // 2. read each needed bundle once, one at a time, keeping only the prefabs asked of it
    const wanted = new Map<string, { path: string; names: Set<string> }>();
    for (const t of todo)
      for (const p of t.asset.parts) {
        const path = bundlePath(t.asset, p.bundleId);
        let w = wanted.get(path);
        if (!w) wanted.set(path, (w = { path, names: new Set() }));
        w.names.add(p.assetName);
      }
    /** Why a prefab could not be read; `lasting` when the bundle's bytes decided it (recorded until they change). */
    type PrefabFailure = MeshFailure & { lasting: boolean };
    const prefabs = new Map<string, MeshData | PrefabFailure>();
    const paths = [...wanted.keys()].sort();
    let done = 0;
    const failureOf = (e: unknown, detail: string): PrefabFailure => ({
      reason: e instanceof UnsupportedFormat ? "unsupported-format" : "decode-failed",
      detail,
      lasting: true,
    });
    for (const path of paths) {
      const w = wanted.get(path);
      if (!w) continue;
      const bundleId = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
      let bytes: Uint8Array | null = null;
      try {
        bytes = await o.fs.readFile(path);
      } catch (e) {
        // the file could not be read this time (locked, mid-update): a box now, read again next time
        const detail = `${bundleId}: ${e instanceof Error ? e.message : String(e)}`;
        for (const name of w.names)
          prefabs.set(`${path}\n${name}`, { reason: "decode-failed", detail, lasting: false });
      }
      if (bytes) {
        try {
          const got = o.colour
            ? extract(bytes, [...w.names].sort(), { colour: true })
            : extract(bytes, [...w.names].sort());
          stats.bundlesRead++;
          for (const name of w.names) {
            const g = got.get(name);
            prefabs.set(
              `${path}\n${name}`,
              g === undefined || g instanceof Error ? failureOf(g, g?.message ?? `no prefab ${name}`) : g,
            );
          }
        } catch (e) {
          const detail = `${bundleId}: ${e instanceof Error ? e.message : String(e)}`;
          for (const name of w.names) prefabs.set(`${path}\n${name}`, failureOf(e, detail));
        }
      }
      o.onProgress?.(++done, paths.length, bundleId);
    }

    // 3. assemble each piece from its parts (prefab × the index's part transform), cache it, or its failure
    for (const t of todo) {
      const positions: number[] = [];
      const indices: number[] = [];
      const partColours: Array<MeshColours | undefined> = [];
      let failure: PrefabFailure | null = null;
      for (const p of t.asset.parts) {
        const g = prefabs.get(`${bundlePath(t.asset, p.bundleId)}\n${p.assetName}`);
        if (!g || !("positions" in g)) {
          failure = g ?? { reason: "decode-failed", detail: `${p.bundleId}/${p.assetName}`, lasting: false };
          break;
        }
        partColours.push(g.colours);
        const base = positions.length / 3;
        const m = trs(
          [p.position.x, p.position.y, p.position.z],
          [p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w],
          [p.scale.x, p.scale.y, p.scale.z],
        );
        applyAll(m, g.positions, positions);
        for (const i of g.indices) indices.push(i + base);
      }
      if (failure) {
        // a piece re-read only for its colours keeps its cached mesh (its good mesh file stays as it is)
        if (t.cached) {
          uncoloured(t, failure.reason, failure.detail);
          continue;
        }
        // recorded under the key a mesh would have had: the next run, cache-only or not, answers it without the bundle
        if (o.cache && failure.lasting && recordedFailure(failure.reason))
          await o.cache.write(t.path, encodeFailureFile(failure, t.key));
        box(t.uuid, failure.reason, failure.detail, !failure.lasting);
        continue;
      }
      const mesh: MeshData = { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
      if (o.cache && !t.cached) await o.cache.write(t.path, encodeMeshFile(mesh, t.key));
      stats.extracted++;
      const drawn = t.cached ?? quantised(mesh);
      if (o.colour) {
        const joined = joinColours(partColours);
        const colours =
          joined &&
          joined.alpha.length * 3 === drawn.positions.length &&
          joined.area + joined.fallbackArea > 0
            ? joined
            : undefined;
        // recorded either way (none read: area 0), so a piece is not read again for colours it does not have
        if (o.cache)
          await o.cache.write(
            colourPath(t.path),
            encodeColourFile(colours ?? noColours(drawn), colourKey(t.key)),
          );
        out.set(t.uuid, { kind: "mesh", mesh: withColours(drawn, colours ?? null), geom: t.asset.geom });
        continue;
      }
      out.set(t.uuid, { kind: "mesh", mesh: drawn, geom: t.asset.geom });
    }
    return out;
  }

  return { label: `TaleSpire at ${o.installPath}`, stats, index, load, sourceKeys };
}
