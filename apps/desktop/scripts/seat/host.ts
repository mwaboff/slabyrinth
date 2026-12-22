/**
 * The seat's EngineHost: the repository's in-memory host (MemoryHost: history commits with core's own functions) with
 * what the app's host gives the engine instead of test stand-ins:
 *  - the palettes builds compile with, from the user's catalog index (core buildPaletteCatalog, as BuildPalettes does);
 *  - the asset catalog itself (the session-start "Asset library" line, the scanned-assets coverage);
 *  - the real compile estimate (the compile worker's backend, createCoreCompileBackend, with BuildService's inputs);
 *  - the model's 3D pictures from the app's own View3dService, MeshService and scene keeper (createSceneHandler), run
 *    in this process instead of worker threads, reading the TaleSpire install read-only;
 *  - the app's default settings (settingsStore.defaultSettings), with the GM's AI settings of the session.
 * The 2D map image (view_map_image) has no renderer here: requestImage fails, and the engine answers the model as it
 * does when the app's renderer fails (CONTRIBUTING.md "Testing generation from the model's seat").
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  parseJsonText,
  type AssetCatalog,
  type CompileEstimate,
  type LevelId,
  type MapPlan,
} from "@slabyrinth/core";
import { parseAssetCatalog } from "@slabyrinth/core/catalog";
import { buildPaletteCatalog, loadOrientation } from "@slabyrinth/core/palette";
import type { PieceIndex, Render3dRequest, Render3dResult } from "@slabyrinth/core/agent";
import type { DesignBrief } from "@slabyrinth/core/contracts/plan";
import type { ChatEvent } from "../../src/shared/ipc";
import type { AppSettings, ChatMessageMeta, Conversation, ProjectFile } from "../../src/shared/project";
import { agentSettings } from "../../src/shared/agentSettings";
import { activeSizeTier } from "../../src/shared/sizeTier";
import { memoryLogger } from "../../src/main/logger";
import { createCoreCompileBackend, type CompileInput } from "../../src/main/ports/compile";
import type { CommitVersionInput, EngineHost } from "../../src/main/ports/engine";
import { defaultSettings as appDefaultSettings } from "../../src/main/services/settingsStore";
import { MeshService, type FactsProgress } from "../../src/main/services/meshes/meshService";
import { PieceIndexStore, catalogFamilies } from "../../src/main/services/meshes/pieceIndexStore";
import { View3dService } from "../../src/main/services/view3d/view3dService";
import { inProcessPort } from "../../src/main/services/testing/view3dRig";
import { nodeReadonlyFs } from "../../src/main/services/talespire/steamLocator";
import { createMeshHandler } from "../../src/main/workers/meshHandler";
import type { MeshWorkerRequest, MeshWorkerResponse } from "../../src/main/workers/meshProtocol";
import { createSceneHandler } from "../../src/main/workers/sceneHandler";
import { sceneWorkerLoop } from "../../src/main/workers/sceneLoop";
import type { SceneWorkerMessage, SceneWorkerResponse } from "../../src/main/workers/sceneProtocol";
import { MemoryHost } from "../../src/main/agent/testing/memoryHost";
import type { ChatItem, Cost, Usage } from "../../src/main/agent/provider/types";
import { readJson, sha, type Session, type SessionConfig } from "./session";

/** The 2D map is painted by the app's renderer (a browser canvas); the seat has none. */
export const NO_MAP_IMAGE =
  "view_map_image is not available in the seat: the 2D map is painted on the app renderer's canvas, and Node has no canvas without a new dependency.";

/** Reads the user's catalog index (the app's cache file `{ catalog, lastReport }`, or a bare catalog), read-only. */
export function readCatalog(path: string): AssetCatalog {
  const raw: unknown = parseJsonText(readFileSync(path, "utf8"));
  const doc = typeof raw === "object" && raw !== null && "catalog" in raw ? raw.catalog : raw;
  const r = parseAssetCatalog(doc);
  if (!r.ok) throw new Error(`${path} is not a Slabyrinth asset catalog: ${r.message}`);
  return r.catalog;
}

/** The app's settings for a new install, with the scan date of the catalog and the session's AI settings. */
export function seatSettings(config: SessionConfig, catalog: AssetCatalog | null): AppSettings {
  const s = appDefaultSettings("");
  s.setupCompleted = true;
  s.talespire.lastScanAt = catalog?.generatedAt ?? null;
  s.agent = { ...agentSettings(s), ...config.agent };
  return s;
}

/** Where pictures and their cache come from; a test passes its own scene (boxes) and no cache. */
export interface SeatWorld {
  config: SessionConfig;
  catalog: AssetCatalog | null;
  /** The session (its picture cache), or null: every picture is made afresh. */
  session: Session | null;
  /** How the piece reader opens the install (a test's synthetic one); absent: the real install, read-only. */
  reader?: Parameters<typeof createMeshHandler>[0];
}

/**
 * The seat's own piece facts folder (git-ignored): beside its mesh cache, `.cache/seat/pieces` for a real install. It
 * never reads the app's data folder: the seat measures the catalog itself, once (`SeatHost.measurePieces`).
 */
export function piecesDirOf(config: SessionConfig): string {
  return join(dirname(config.meshCacheDir), "pieces");
}

const noop = (): void => undefined;

export class SeatHost implements EngineHost {
  readonly inner: MemoryHost;
  readonly logger = memoryLogger();
  private readonly settings: AppSettings;
  private view3d: { svc: View3dService } | null = null;
  /** Successful 3D pictures since the current turn started (for the lead's counters; the engine keeps its own). */
  picturesThisTurn = 0;
  /** Every event the engine emitted. */
  readonly events: ChatEvent[] = [];

  constructor(private readonly world: SeatWorld) {
    this.settings = seatSettings(world.config, world.catalog);
    const buildPalettes = buildPaletteCatalog([], world.catalog);
    this.inner = new MemoryHost(null, {
      settings: this.settings,
      buildPalettes,
      estimate: (plan, levels) => this.estimate(plan, levels),
    });
  }

  set project(p: ProjectFile) {
    this.inner.project = p;
  }

  conv(): Conversation {
    return this.inner.conv();
  }

  // ───────────── the compile estimate: the compile worker's backend with BuildService's inputs ─────────────

  private estimate(plan: MapPlan, levels: LevelId[] | undefined): CompileEstimate {
    return createCoreCompileBackend().estimate(this.compileInput(plan), levels);
  }

  /** What BuildService gives the compile worker for a plan (no user palette or orientation files: see the README). */
  compileInput(plan: MapPlan): CompileInput {
    const ts = this.settings.talespire;
    return {
      plan,
      options: { levelLayout: ts.levelLayout, alignment: ts.alignmentMarkers ? "always" : "multi-chunk" },
      palettes: this.inner.getPalettes(),
      userPalettes: [],
      orientation: loadOrientation(undefined).orientation,
      orientationOverride: null,
      availability: this.world.catalog ? this.world.catalog.assets : null,
      sizeTier: activeSizeTier(this.settings.mapSize, plan),
    };
  }

  // ───────────── the piece index (find_pieces) ─────────────

  private pieces: PieceIndexStore | null = null;
  private measured = false;

  /**
   * Brings the seat's own facts folder (piecesDirOf) up to date with the catalog: the app's facts pass
   * (MeshService.measureFamilies over the app's mesh reader: it reads only pieces that are new, unmeasured or changed
   * by a game update), run in this process, reading the install read-only. Waited for, so every answer of a session is
   * given over the same facts and a replay gives it again. Nothing without a catalog or an install.
   */
  async measurePieces(
    onProgress?: (p: FactsProgress) => void,
  ): Promise<"done" | "unchanged" | "stopped" | "failed" | "none"> {
    const { config, catalog } = this.world;
    if (catalog === null || config.installPath === null) return "none";
    const dir = piecesDirOf(config);
    const meshes = new MeshService({
      cacheDir: config.meshCacheDir,
      factsDir: dir,
      installPath: () => Promise.resolve(config.installPath),
      enabled: () => true,
      spawn: () =>
        inProcessPort<MeshWorkerRequest, MeshWorkerResponse>(
          createMeshHandler(this.world.reader ?? { fs: nodeReadonlyFs }),
        ),
      emit: noop,
      logger: this.logger.child("pieces"),
    });
    return meshes.measureFamilies(catalogFamilies(catalog), onProgress);
  }

  /** The piece index over the user's catalog and the seat's facts, as the app's host gives it (PieceIndexStore). */
  getPieceIndex = async (): Promise<PieceIndex | null> => (await this.pieceStore())?.index() ?? null;

  /** What a new plan remembers of the install, as the app's host gives it; none with 3D off or without an install. */
  getRelatives = async (): Promise<NonNullable<MapPlan["relatives"]>> =>
    this.world.config.installPath === null || !agentSettings(this.settings).view3d
      ? {}
      : ((await (await this.pieceStore())?.relatives()) ?? {});

  /** The store over the seat's facts, brought up to date first; null without a catalog. */
  private async pieceStore(): Promise<PieceIndexStore | null> {
    if (this.world.catalog === null) return null;
    if (!this.measured) {
      await this.measurePieces();
      this.measured = true;
    }
    if (this.pieces === null) {
      const palettes = this.inner.getPalettes();
      this.pieces = new PieceIndexStore({
        factsDir: piecesDirOf(this.world.config),
        catalog: () => this.world.catalog,
        palettes: () => palettes,
        logger: this.logger.child("pieces"),
      });
    }
    return this.pieces;
  }

  // ───────────── the model's 3D pictures ─────────────

  /** The app's View3dService over in-process workers (the scene keeper and the piece reader the app's workers run). */
  private service(): View3dService {
    if (this.view3d) return this.view3d.svc;
    const { config } = this.world;
    const logger = this.logger;
    const meshes = new MeshService({
      cacheDir: config.meshCacheDir,
      installPath: () => Promise.resolve(config.installPath),
      enabled: () => agentSettings(this.settings).view3d,
      spawn: () =>
        inProcessPort<MeshWorkerRequest, MeshWorkerResponse>(
          createMeshHandler(this.world.reader ?? { fs: nodeReadonlyFs }),
        ),
      emit: noop,
      logger: logger.child("meshes"),
    });
    const svc = new View3dService({
      spawn: () =>
        inProcessPort<SceneWorkerMessage, SceneWorkerResponse>(
          sceneWorkerLoop(createSceneHandler({ fs: nodeReadonlyFs })),
        ),
      projects: {
        isOpen: true,
        getProject: () => this.inner.getProject(),
        getPlan: (v) => this.inner.getPlan(v),
      },
      inputs: () => ({ userPalettes: [], orientationOverride: null, catalog: this.world.catalog }),
      meshes,
      emit: noop,
      logger: logger.child("view3d"),
    });
    this.view3d = { svc };
    return svc;
  }

  /** How many times each picture was asked for in the session (the conversation replays in order, so this does too). */
  private readonly asked = new Map<string, number>();

  /**
   * The key of a picture: the head plan, the one before it (the "changed" view), the request, the piece source, and
   * which ask of that same picture this is. A picture asked again is drawn again, as the app's View3dService lays a
   * scene out again when pieces were still being read for the last one (its `pending`); a replay serves each ask what
   * it was shown.
   */
  private pictureKey(req: Render3dRequest): string {
    const p = this.inner.getProject();
    const head = p?.history.head ?? 0;
    const v = p?.history.versions.find((x) => x.number === head);
    const parent = v?.parentNumber ?? head - 1;
    const base = sha(
      JSON.stringify({
        plan: this.inner.getPlan(),
        previous: parent > 0 ? this.inner.getPlan(parent) : null,
        req,
        pieces: this.world.config.installPath ?? "boxes",
        view3d: agentSettings(this.settings).view3d,
      }),
    );
    const n = (this.asked.get(base) ?? 0) + 1;
    this.asked.set(base, n);
    return sha(`${base}:${String(n)}`);
  }

  render3d = async (
    req: Render3dRequest,
    signal: AbortSignal,
    wait?: { ms: number; onProgress?: (done: number, total: number) => void },
  ): Promise<Render3dResult> => {
    const key = this.pictureKey(req);
    const file = this.world.session?.cacheFile("pictures", key);
    if (file !== undefined && existsSync(file)) {
      const c = readJson(file) as { png: string; captions: string[]; suggestions: string };
      this.picturesThisTurn++;
      return {
        png: new Uint8Array(Buffer.from(c.png, "base64")),
        captions: c.captions,
        suggestions: c.suggestions,
      };
    }
    // as the app's host passes it on (wiring/engine.ts renderWith)
    const r = await this.service().render3d(
      {
        ...(req.shots ? { shots: [...req.shots] } : {}),
        ...(req.max !== undefined ? { max: req.max } : {}),
        ...(req.colour !== undefined ? { colour: req.colour } : {}),
      },
      signal,
      wait,
    );
    if (file !== undefined)
      writeFileSync(
        file,
        JSON.stringify({
          png: Buffer.from(r.png).toString("base64"),
          captions: r.captions,
          suggestions: r.suggestions,
        }),
      );
    this.picturesThisTurn++;
    return r;
  };

  dispose(): void {
    this.view3d?.svc.dispose();
  }

  // ───────────── the rest is the in-memory host ─────────────

  getProject(): Readonly<ProjectFile> | null {
    return this.inner.getProject();
  }
  getPlan(version?: number): MapPlan | null {
    return this.inner.getPlan(version);
  }
  commitVersion(input: CommitVersionInput): { version: number; plan: MapPlan } {
    return this.inner.commitVersion(input);
  }
  moveHead(version: number): { head: number } {
    return this.inner.moveHead(version);
  }
  appendItems(conversationId: string, items: ChatItem[], meta?: Record<string, ChatMessageMeta>): void {
    this.inner.appendItems(conversationId, items, meta);
  }
  updateConversation(conversationId: string, mutate: (c: Conversation) => void): void {
    this.inner.updateConversation(conversationId, mutate);
  }
  setBrief(brief: DesignBrief): void {
    this.inner.setBrief(brief);
  }
  setBusy(turn: { turnId: string } | null): void {
    this.inner.setBusy(turn);
  }
  addSpend(usage: Usage, cost: Cost | null): void {
    this.inner.addSpend(usage, cost);
  }
  emit(event: ChatEvent): void {
    if (event.type === "turn_started") this.picturesThisTurn = 0;
    this.events.push(event);
  }
  /** view_map_image: no renderer canvas here (NO_MAP_IMAGE). */
  requestImage(): Promise<string> {
    return Promise.reject(new Error(NO_MAP_IMAGE));
  }
  getApiKey(): Promise<string | null> {
    // the seat's provider never uses it; the engine only checks that one is set
    return Promise.resolve("seat");
  }
  getSettings(): AppSettings {
    return this.settings;
  }
  estimateCompile(
    plan: MapPlan,
    levels: LevelId[] | undefined,
    signal: AbortSignal,
  ): Promise<CompileEstimate> {
    return this.inner.estimateCompile(plan, levels, signal);
  }
  getAssetCatalog(): AssetCatalog | null {
    return this.world.catalog;
  }
  getPalettes(): ReturnType<MemoryHost["getPalettes"]> {
    return this.inner.getPalettes();
  }
  getBuildPalettes(): ReturnType<MemoryHost["getBuildPalettes"]> {
    return this.inner.getBuildPalettes();
  }
  flush(): Promise<void> {
    return Promise.resolve();
  }
}
