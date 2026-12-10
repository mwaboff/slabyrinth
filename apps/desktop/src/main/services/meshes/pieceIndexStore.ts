import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { createPieceIndex, type PieceFacts, type PieceIndex } from "@slabyrinth/core/agent";
import { geomOf } from "@slabyrinth/core/catalog";
import type { AssetCatalog, Palette } from "@slabyrinth/core/contracts/compiler";
import { decodeFactsFile, decodeKitsFile, factsKey, type KitFactsEntry } from "@slabyrinth/scene3d";
import { FACTS_FILE, KITS_FILE } from "./factsStore";

/**
 * The piece index find_pieces reads (core agent/pieceIndex.ts): the user's catalog with the facts the facts pass keeps
 * in the app's data folder (factsStore.ts: facts.json, kits.json), read-only. A reading is used only while its key is
 * the one the catalog's collider gives (the mesh it was read from, that collider, the recipe): a piece the game
 * reshaped, or one read by an older recipe, counts as not measured until it is read again. The index is built again
 * when the catalog, the palettes or either file changes.
 *
 * The first time the index is asked for with a catalog whose kit folders are not all measured, it starts the
 * whole-catalog facts pass (MeshService.measureCatalog) in the background, once per catalog; the index answers at once
 * with what is measured so far (the digest says how much), and later asks see the rest. Nothing here writes a file.
 */
export interface PieceIndexStoreDeps {
  /** The facts folder (userData/pieces). */
  factsDir: string;
  catalog: () => AssetCatalog | null;
  /** The palettes the app builds with (bundled and the user's), for the `theme` filter. */
  palettes: () => readonly Palette[];
  /** Starts the whole-catalog facts pass over these families (kit folder to asset ids); absent: never from here. */
  measure?: (families: Record<string, string[]>) => Promise<void>;
  logger: { warn(msg: string, data?: Record<string, unknown>): void };
}

/** The catalog's families: each kit folder's pieces (deprecated ones left out), by name, ids in order. */
export function catalogFamilies(catalog: AssetCatalog): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const a of catalog.assets) {
    if (a.deprecated) continue;
    (out[a.folder] ??= []).push(a.uuid.toLowerCase());
  }
  for (const ids of Object.values(out)) ids.sort();
  return out;
}

/** The facts readings of `catalog`'s pieces that were taken on the collider the catalog gives. */
export function currentFacts(
  catalog: AssetCatalog,
  entries: ReturnType<typeof decodeFactsFile>,
): Record<string, PieceFacts> {
  const out: Record<string, PieceFacts> = {};
  for (const a of catalog.assets) {
    const id = a.uuid.toLowerCase();
    const e = Object.hasOwn(entries, id) ? entries[id] : undefined;
    if (e && factsKey(e.mesh, geomOf(a)) === e.key) out[id] = e.shape;
  }
  return out;
}

async function stamp(file: string): Promise<string> {
  const s = await fsp.stat(file).catch(() => null);
  return s ? `${String(s.mtimeMs)}:${String(s.size)}` : "none";
}

export class PieceIndexStore {
  private built: {
    catalog: AssetCatalog;
    palettes: readonly Palette[];
    files: string;
    index: PieceIndex;
  } | null = null;
  private measuring: AssetCatalog | null = null;

  constructor(private readonly deps: PieceIndexStoreDeps) {}

  /** The index for the current catalog, or null without one. */
  async index(): Promise<PieceIndex | null> {
    const catalog = this.deps.catalog();
    if (catalog === null) return null;
    const palettes = this.deps.palettes();
    const factsFile = path.join(this.deps.factsDir, FACTS_FILE);
    const kitsFile = path.join(this.deps.factsDir, KITS_FILE);
    const files = `${await stamp(factsFile)}|${await stamp(kitsFile)}`;
    const b = this.built;
    if (b?.catalog === catalog && b.palettes === palettes && b.files === files) return b.index;
    const facts = decodeFactsFile(await fsp.readFile(factsFile, "utf8").catch(() => ""));
    const kits: Record<string, KitFactsEntry> = decodeKitsFile(
      await fsp.readFile(kitsFile, "utf8").catch(() => ""),
    );
    this.startMeasuring(catalog, kits);
    const index = createPieceIndex({
      assets: catalog.assets,
      facts: currentFacts(catalog, facts),
      kits,
      palettes: Object.fromEntries(palettes.map((p) => [p.id, p])),
    });
    this.built = { catalog, palettes, files, index };
    return index;
  }

  /** Starts the whole-catalog pass once per catalog when a kit folder of it is not measured yet. */
  private startMeasuring(catalog: AssetCatalog, kits: Readonly<Record<string, KitFactsEntry>>): void {
    const measure = this.deps.measure;
    if (!measure || this.measuring === catalog) return;
    const families = catalogFamilies(catalog);
    if (Object.keys(families).every((f) => Object.hasOwn(kits, f))) return;
    this.measuring = catalog;
    void measure(families).catch((err: unknown) => {
      this.deps.logger.warn("measuring the catalog's pieces failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }
}
