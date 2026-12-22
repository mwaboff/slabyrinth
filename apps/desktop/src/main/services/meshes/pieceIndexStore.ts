import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { createPieceIndex, type PieceFacts, type PieceIndex } from "@slabyrinth/core/agent";
import { geomOf } from "@slabyrinth/core/catalog";
import type { AssetCatalog, Palette } from "@slabyrinth/core/contracts/compiler";
import {
  decodeFactsFile,
  decodeKitsFile,
  decodeProbes,
  faceFacts,
  factsKey,
  relativesOf,
  type KitFactsEntry,
  type PieceShape,
} from "@slabyrinth/scene3d";
import { FACTS_FILE, KITS_FILE, PROBES_FILE } from "./factsStore";

/**
 * The piece index find_pieces reads (core agent/pieceIndex.ts): the user's catalog with the facts the facts pass keeps
 * in the app's data folder (factsStore.ts: facts.json, kits.json, shapes.bin), read-only. A reading is used only while
 * its key is the one the catalog's collider gives (the mesh it was read from, that collider, the recipe): a piece the
 * game reshaped, or one read by an older recipe, counts as not measured until it is read again. What a piece's faces
 * leave open is worked out here from its stored depth maps; without them (an older or damaged file, another reading's
 * maps) the piece is known by its other facts, and the search says that openings are not measured. The index is built
 * again when the catalog, the palettes or one of the files changes.
 *
 * When the index is asked for, it starts the facts pass over the catalog in the background (MeshService.measureFamilies:
 * it plans from the index and the facts folder which pieces are new, unmeasured or changed by a game update, and reads
 * only those, each bundle unpacked once, 3D reads going first); the index answers at once with what is measured so far
 * (the digest says how much), and later asks see the rest. One pass at a time, none while nothing can be read (3D off,
 * no install). A pass that ends "done" or "unchanged" is not run again for that catalog; one that was stopped or failed
 * is tried again by a later ask, no sooner than RETRY_MS after it ended, the wait doubling each time up to
 * RETRY_MAX_MS; a new app start begins afresh. A game update or a new scan gives a new catalog, planned with no wait.
 * Nothing here writes a file.
 *
 * The same pass starts by itself after a catalogue check (`measureNew`), so new pieces are measured before anyone asks;
 * an update found while a pass runs is measured when that pass has ended. While nobody has asked it runs in the
 * background (it gives way to everything else the app does); an ask makes it go at full speed. One the user stopped (3D
 * off, Clear) does not start by itself again for that catalog; the next update, with 3D on, does.
 */
export interface PieceIndexStoreDeps {
  /** The facts folder (userData/pieces). */
  factsDir: string;
  catalog: () => AssetCatalog | null;
  /** The palettes the app builds with (bundled and the user's), for the `theme` filter. */
  palettes: () => readonly Palette[];
  /**
   * Runs the facts pass over the catalog's families (kit folder to asset ids): "done" or "unchanged" (nothing more
   * until the catalog changes), or "stopped" / "failed" (tried again after the back-off). `background`: nobody waits
   * for it at this moment. Absent: never from here.
   */
  measure?: (
    families: Record<string, string[]>,
    background: () => boolean,
  ) => Promise<"done" | "unchanged" | "stopped" | "failed">;
  /** Whether anything can be read now (3D on and TaleSpire found); absent: always. No pass starts when not. */
  available?: () => Promise<boolean>;
  logger: { warn(msg: string, data?: Record<string, unknown>): void };
  now?: () => number;
}

/** The first wait before a pass that left kit folders unmeasured is tried again, and the longest. */
export const RETRY_MS = 60_000;
export const RETRY_MAX_MS = 30 * 60_000;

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
  probes: ReturnType<typeof decodeProbes>,
): Record<string, PieceShape & Pick<PieceFacts, "faces">> {
  const out: ReturnType<typeof currentFacts> = {};
  for (const a of catalog.assets) {
    const id = a.uuid.toLowerCase();
    const e = Object.hasOwn(entries, id) ? entries[id] : undefined;
    if (!e || factsKey(e.mesh, geomOf(a)) !== e.key) continue;
    const maps = probes.get(id);
    out[id] = maps?.key === e.key ? { ...e.shape, faces: faceFacts(maps.probe, e.shape.visible) } : e.shape;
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
    facts: ReturnType<typeof currentFacts>;
    index: PieceIndex;
  } | null = null;
  /** A pass is running. */
  private measuring = false;
  /** The catalog the last finished pass left nothing to do for. */
  private upToDate: AssetCatalog | null = null;
  /** The catalog the last pass left unfinished: no new pass for it before this time (ms), and the next wait. */
  private unfinished: AssetCatalog | null = null;
  private notBefore = 0;
  private wait = RETRY_MS;
  /** The index was asked for: the pass that runs, or the next one, has someone waiting for it. */
  private asked = false;
  /** The catalog a pass was stopped for: none starts by itself for it any more. */
  private stopped: AssetCatalog | null = null;
  /** The last pass started (settled when it has ended and its outcome is recorded). */
  private pass: Promise<void> = Promise.resolve();

  /** Resolves when the pass running now, if any, has ended (and one an update found meanwhile started after it). */
  async settled(): Promise<void> {
    for (let last: Promise<void> | null = null; last !== this.pass;) {
      last = this.pass;
      await last;
    }
  }

  constructor(private readonly deps: PieceIndexStoreDeps) {}

  /** The index for the current catalog, or null without one. */
  async index(): Promise<PieceIndex | null> {
    const catalog = this.deps.catalog();
    if (catalog === null) return null;
    const { index } = await this.read(catalog);
    this.asked = true;
    await this.startMeasuring(catalog);
    return index;
  }

  /**
   * The install's pieces no palette names that stand beside one they do (scene3d geom/relatives.ts), of what is
   * measured now: what a plan made now remembers (MapPlan.relatives). None without a catalog or while nothing can be
   * read (3D off, no install). Starts no measuring.
   */
  async relatives(): Promise<ReturnType<typeof relativesOf>> {
    const catalog = this.deps.catalog();
    if (catalog === null || (this.deps.available && !(await this.deps.available()))) return {};
    const { facts, palettes } = await this.read(catalog);
    return relativesOf({ assets: catalog.assets, shapeOf: (id) => facts[id], palettes });
  }

  /** How many of these pieces new maps use by themselves (what the end of a facts pass tells the GM). */
  async joined(measured: ReadonlySet<string>): Promise<number> {
    return Object.keys(await this.relatives()).filter((id) => measured.has(id)).length;
  }

  /** The files as they are now, with the catalog and the palettes (built again only when one of them changed). */
  private async read(catalog: AssetCatalog): Promise<NonNullable<PieceIndexStore["built"]>> {
    const palettes = this.deps.palettes();
    const factsFile = path.join(this.deps.factsDir, FACTS_FILE);
    const kitsFile = path.join(this.deps.factsDir, KITS_FILE);
    const probesFile = path.join(this.deps.factsDir, PROBES_FILE);
    const files = `${await stamp(factsFile)}|${await stamp(kitsFile)}|${await stamp(probesFile)}`;
    let b = this.built;
    if (b?.catalog !== catalog || b.palettes !== palettes || b.files !== files) {
      const facts = currentFacts(
        catalog,
        decodeFactsFile(await fsp.readFile(factsFile, "utf8").catch(() => "")),
        decodeProbes(await fsp.readFile(probesFile).catch(() => new Uint8Array())),
      );
      const kits: Record<string, KitFactsEntry> = decodeKitsFile(
        await fsp.readFile(kitsFile, "utf8").catch(() => ""),
      );
      const index = createPieceIndex({
        assets: catalog.assets,
        facts,
        kits,
        palettes: Object.fromEntries(palettes.map((p) => [p.id, p])),
      });
      b = this.built = { catalog, palettes, files, facts, index };
    }
    return b;
  }

  /**
   * After a catalogue check: measures what is new or changed by itself, unless a pass for this catalog was stopped (one
   * that runs now looks again when it ends).
   */
  async measureNew(): Promise<void> {
    const catalog = this.deps.catalog();
    if (catalog === null || this.stopped === catalog || this.measuring) return;
    this.asked = false;
    await this.startMeasuring(catalog);
  }

  /**
   * Starts a pass over the catalog (the pass itself finds what is unmeasured or changed, piece by piece), unless one
   * runs, nothing can be read (3D off, no install), the last unfinished one for this catalog is too recent, or a pass
   * already finished for it (a game update or a new scan gives a new one).
   */
  private async startMeasuring(catalog: AssetCatalog): Promise<void> {
    const measure = this.deps.measure;
    const now = this.deps.now ?? Date.now;
    if (!measure || this.measuring || this.upToDate === catalog) return;
    if (this.unfinished === catalog && now() < this.notBefore) return;
    // claimed before the wait, so two asks at once never start two passes
    this.measuring = true;
    if (this.deps.available && !(await this.deps.available())) {
      this.measuring = false;
      return;
    }
    this.pass = measure(catalogFamilies(catalog), () => !this.asked)
      .catch((err: unknown): "failed" => {
        this.deps.logger.warn("measuring the catalog's pieces failed", {
          error: err instanceof Error ? err.message : String(err),
        });
        return "failed";
      })
      .then(async (result) => {
        this.measuring = false;
        if (result === "done" || result === "unchanged") {
          this.upToDate = catalog;
          this.wait = RETRY_MS;
        } else {
          this.unfinished = catalog;
          this.notBefore = now() + this.wait;
          this.wait = Math.min(this.wait * 2, RETRY_MAX_MS);
        }
        // (a stopped pass starts nothing: 3D was turned off, the pieces cleared, or the app is quitting)
        if (result === "stopped") this.stopped = catalog;
        else if (this.deps.catalog() !== catalog) await this.measureNew();
      });
  }
}
