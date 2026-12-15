import {
  LevelGrid,
  type MapPlan,
  type OrientationCalibration,
  type PaletteCatalog,
  type ReadonlyFs,
  type ResolvedPlan,
} from "@slabyrinth/core";
import { diffPlans } from "@slabyrinth/core/ops";
import { buildPaletteCatalog, loadOrientation } from "@slabyrinth/core/palette";
import { reviewDesign } from "@slabyrinth/core/review";
import {
  boxMeshSource,
  budgetedSource,
  installMeshSource,
  planFacts,
  runChecks,
  type Finding,
  type InstallMeshSource,
  type MeshSource,
  type Scene,
  type ShotContext,
  type ShotName,
} from "@slabyrinth/scene3d";
import { indexElements } from "@slabyrinth/core/plan";
import { assemblyCounts, assemblyOfPlacement, designAlone } from "@slabyrinth/core/agent";
import { assemblyMeshCheck } from "../../shared/assemblyMeshCheck";
import {
  closeUpPictures,
  isCloseUpShot,
  onePicture,
  scenePictures,
  storeyPlaceOf,
  type PictureColour,
  type PlannedKind,
  type ScenePictures,
} from "../../shared/view3dPictures";
import { sceneOfPlan } from "../../shared/view3dScene";
import { packScene, takeWithin, type PackedScene } from "../../shared/view3dWire";
import { DiskMeshCache } from "../services/meshes/diskCache";
import { nodeReadonlyFs } from "../services/talespire/steamLocator";
import type { SceneJob, SceneWorkerRequest, SceneWorkerResponse } from "./sceneProtocol";

/**
 * Worker-side scene keeper (scene.worker wires it to parentPort; tests call it in-process). Lays out a plan's scene
 * from the piece cache only (never reading the game cold: pieces not read yet are boxes), holds it by id, and serves
 * its chunks, meshes and pictures. Scenes stay until released; main keeps one per window and one for the model.
 */
export const LIMITED_WORDS = "Detail limited to keep Slabyrinth responsive: some pieces show as boxes.";

/** A close-up that shows no piece (any other view that shows nothing keeps its own words). */
export const closeUpEmptyWords = (shot: string): string =>
  `Nothing to show for ${shot}: none of its pieces is in the build.`;

/** An assembly's front faces south (-z) in its design's frame; a placement turns it its rot clockwise seen from above. */
const SOUTH = 180;
function placementRot(plan: MapPlan, id: string): number {
  for (const l of plan.levels) for (const s of l.stamps ?? []) if (s.id === id) return s.rot;
  return 0;
}

interface Held {
  scene: Scene;
  /** Asset ids whose shapes or colours were not read yet when it was laid out. */
  pending: ReadonlySet<string>;
  packed: PackedScene;
  plan: MapPlan;
  previous: MapPlan | null;
  resolved: ResolvedPlan;
  palettes: PaletteCatalog;
  orientation: OrientationCalibration;
  ctx: ShotContext | null;
  /** The scene checks' findings, measured when a picture for the model first needs them (null: they failed). */
  findings?: Finding[] | null;
  /** The job it was laid out by (a design: close-up lays the design alone out with the same pieces). */
  job: SceneJob;
  /** Designs laid out alone for design: close-ups, by assembly id (a miss is not kept). */
  designs: Map<string, DesignScene>;
}

/** A design laid out alone (core designAlone), its placement's id, and its scene checks' findings. */
interface DesignScene {
  scene: Scene;
  placement: string;
  findings: Finding[] | null;
}

/**
 * What each plan element id of a held scene is (a generated piece's id is not the plan's: null), and where a place on
 * a building's storey level is in the plan's words (core's storey words: the plan level, "storey 1 of building bank").
 */
function kindsOf(h: Held): PlannedKind {
  const index = indexElements(h.plan);
  return Object.assign((id: string) => index.get(id)?.kind ?? null, {
    storeyPlace: storeyPlaceOf(h.resolved),
  });
}

/** The scene checks over a held scene, once (a check that throws costs the picture its findings, never the picture). */
function findingsOf(h: Held): Finding[] | null {
  if (h.findings !== undefined) return h.findings;
  try {
    h.findings = runChecks(h.scene, planFacts(h.resolved, h.scene, { orientation: h.orientation })).findings;
  } catch {
    h.findings = null;
  }
  return h.findings;
}

/** Each area's plan cells, by area id (the level grid's own cell owner). */
function footprintsOf(resolved: ResolvedPlan): Map<string, Array<readonly [string, number, number]>> {
  const out = new Map<string, Array<readonly [string, number, number]>>();
  for (const level of resolved.levels) {
    const grid = new LevelGrid(level);
    for (let y = grid.y0; y < grid.y0 + grid.h; y++)
      for (let x = grid.x0; x < grid.x0 + grid.w; x++) {
        const a = grid.cell(x, y).area;
        const id = a > 0 ? level.areaIds[a - 1] : undefined;
        if (id === undefined) continue;
        let list = out.get(id);
        if (!list) out.set(id, (list = []));
        list.push([level.id, x, y]);
      }
  }
  return out;
}

/** The review notes and the last change, worked out once per scene when a picture first needs them. */
function contextOf(h: Held): ShotContext {
  if (h.ctx) return h.ctx;
  const notes = reviewDesign(h.plan, h.resolved, h.palettes).map((n) => ({
    levelId: n.levelId,
    ...(n.cell ? { cell: [n.cell[0], n.cell[1]] as const } : {}),
    ...(n.elementIds ? { elementIds: n.elementIds } : {}),
    label: n.code.replace(/_/g, " "),
    score: n.score,
  }));
  const ctx: ShotContext = { notes, footprints: footprintsOf(h.resolved) };
  if (h.previous) {
    const d = diffPlans(h.previous, h.plan);
    ctx.changed = {
      ids: [
        ...new Set([...d.added.map((x) => x.id), ...d.changed.map((x) => x.id), ...d.areas.changed]),
      ].sort(),
      removed: d.removed.length,
    };
  }
  h.ctx = ctx;
  return ctx;
}

export function createSceneHandler(o: { fs?: ReadonlyFs } = {}) {
  const held = new Map<string, Held>();
  const installs = new Map<string, InstallMeshSource>();
  const fs = o.fs ?? nodeReadonlyFs;

  const sourceFor = (
    job: SceneJob,
  ): { source: MeshSource; cut: () => number; coloursPending: () => string[] } => {
    const m = job.meshes;
    if (m.mode === "boxes")
      return {
        source: boxMeshSource(
          m.reason,
          m.reason === "no-install" ? "boxes: TaleSpire not found" : "boxes: 3D off",
        ),
        cut: () => 0,
        coloursPending: () => [],
      };
    const colour = job.colour === true;
    // a colour source reads the `.colour` side files too: one per mode, so the by-kind view never opens them
    const key = `${m.installPath}\n${m.cacheDir}\n${colour ? "colour" : "kind"}`;
    let install = installs.get(key);
    if (!install) {
      install = installMeshSource({
        fs,
        installPath: m.installPath,
        cache: new DiskMeshCache(m.cacheDir, m.limitBytes, false),
        coldRead: false,
        ...(colour ? { colour: true } : {}),
      });
      installs.set(key, install);
    }
    // pieces whose shape is cached but whose colours are not: read in the background like a shape not read yet
    const pending: string[] = [];
    const inner = install;
    const watched: MeshSource = {
      label: inner.label,
      async load(uuids) {
        const got = await inner.load(uuids);
        pending.length = 0;
        for (const [uuid, hit] of got) if (hit.kind === "mesh" && hit.coloursPending) pending.push(uuid);
        return got;
      },
    };
    const b = budgetedSource(watched, job.meshBudgetBytes);
    return { source: b, cut: () => b.last.cut, coloursPending: () => [...pending] };
  };

  const get = (sceneId: string): Held | undefined => held.get(sceneId);

  /** The design laid out alone for a held scene's design: close-up, once. */
  const designOf = async (h: Held, id: string): Promise<DesignScene | null> => {
    const had = h.designs.get(id);
    if (had !== undefined) return had;
    const alone = designAlone(h.plan, id);
    if (!alone) return null;
    const { scene, resolved } = await sceneOfPlan(
      alone.plan,
      h.palettes,
      h.job.catalog,
      sourceFor(h.job).source,
      h.orientation,
      undefined,
      h.job.colour === true,
    );
    let findings: Finding[] | null;
    try {
      findings = runChecks(scene, planFacts(resolved, scene, { orientation: h.orientation })).findings;
    } catch {
      findings = null;
    }
    const made: DesignScene = { scene, placement: alone.placement, findings };
    h.designs.set(id, made);
    return made;
  };

  /**
   * A close-up of a held scene (close:<placement id> on the scene itself, design:<assembly id> on the design laid out
   * alone), on a sheet of `size`; null when it shows nothing.
   */
  const closeUp = async (
    h: Held,
    name: ShotName,
    req: { colour?: PictureColour },
    others: readonly ShotName[],
    size?: { width: number; height: number },
  ): Promise<ScenePictures | null> => {
    const colon = name.indexOf(":");
    const id = name.slice(colon + 1);
    const ask = { ...req, pending: h.pending };
    if (name.startsWith("close:")) {
      const assembly = assemblyOfPlacement(h.plan, id);
      const facts = assembly === null ? null : assemblyCounts(h.plan, assembly);
      return closeUpPictures(
        h.scene,
        name,
        (i) => i.elementId === id,
        facts,
        ask,
        others,
        findingsOf(h),
        kindsOf(h),
        size,
        false,
        SOUTH + placementRot(h.plan, id),
      );
    }
    const d = await designOf(h, id);
    if (!d) return null;
    const placement = d.placement;
    return closeUpPictures(
      d.scene,
      name,
      (i) => i.elementId === placement,
      assemblyCounts(h.plan, id),
      ask,
      others,
      d.findings,
      undefined,
      size,
      // (a design alone: its heights in its own frame, as write_assembly gives them; laid unturned, its front south)
      true,
      SOUTH,
    );
  };

  return async (msg: SceneWorkerRequest, post: (r: SceneWorkerResponse) => void): Promise<void> => {
    const notFound = (): void => {
      post({ type: "error", id: msg.id, message: "That 3D view was closed.", code: "not_found" });
    };
    try {
      switch (msg.type) {
        case "build": {
          const t0 = performance.now();
          const job = msg.job;
          const palettes = buildPaletteCatalog(job.userPalettes, job.catalog ? job.catalog.assets : null);
          const orientation = loadOrientation(job.orientationOverride ?? undefined).orientation;
          const { source, cut, coloursPending } = sourceFor(job);
          const { scene, resolved } = await sceneOfPlan(
            job.plan,
            palettes,
            job.catalog,
            source,
            orientation,
            (done, total) => {
              post({ type: "progress", id: msg.id, done, total });
            },
            job.colour === true,
          );
          // shapes not read yet, and in a colour scene colours not read yet: read in the background
          const pending = [
            ...new Set([
              ...scene.fallbacks.filter((f) => f.reason === "not-read-yet").map((f) => f.uuid),
              ...coloursPending(),
            ]),
          ];
          const packed = packScene(scene, new Set(pending));
          held.set(job.sceneId, {
            scene,
            pending: new Set(pending),
            packed,
            plan: job.plan,
            previous: job.previous,
            resolved,
            palettes,
            orientation,
            ctx: null,
            job,
            designs: new Map(),
          });
          post({
            type: "built",
            id: msg.id,
            scene: {
              header: packed.header,
              pending,
              uuids: [...new Set(scene.instances.map((i) => i.uuid))].sort(),
              limited: cut() > 0 ? LIMITED_WORDS : null,
              ms: Math.round(performance.now() - t0),
            },
          });
          return;
        }
        case "chunks": {
          const h = get(msg.sceneId);
          if (!h) {
            notFound();
            return;
          }
          const r = takeWithin(msg.ids, (id) => h.packed.chunks.get(id), msg.capBytes);
          post({ type: "chunks", id: msg.id, chunks: r.items, more: r.more });
          return;
        }
        case "meshes": {
          const h = get(msg.sceneId);
          if (!h) {
            notFound();
            return;
          }
          const r = takeWithin(msg.keys, (k) => h.packed.meshes.get(k), msg.capBytes);
          post({ type: "meshes", id: msg.id, meshes: r.items, more: r.more });
          return;
        }
        case "pictures": {
          const h = get(msg.sceneId);
          if (!h) {
            notFound();
            return;
          }
          // a close-up named: the first one named is the sheet, the other names are offered as other views
          const close = msg.shots?.find(isCloseUpShot);
          if (close !== undefined) {
            const others = (msg.shots ?? []).filter((s) => s !== close);
            const p = await closeUp(h, close, msg.colour !== undefined ? { colour: msg.colour } : {}, others);
            if (!p) {
              post({
                type: "error",
                id: msg.id,
                message: closeUpEmptyWords(close),
                code: "not_found",
              });
              return;
            }
            post({ type: "pictures", id: msg.id, ...p });
            return;
          }
          const req = {
            ...(msg.shots ? { shots: msg.shots } : {}),
            ...(msg.max !== undefined ? { max: msg.max } : {}),
            ...(msg.colour !== undefined ? { colour: msg.colour } : {}),
            pending: h.pending,
          };
          // the model's pictures carry the measured findings for the pieces in view
          const p = scenePictures(h.scene, req, contextOf(h), findingsOf(h), kindsOf(h));
          post({ type: "pictures", id: msg.id, ...p });
          return;
        }
        case "shot": {
          const h = get(msg.sceneId);
          if (!h) {
            notFound();
            return;
          }
          // the 3D view's close-ups: the same sheet, at the size it asks
          const sheet = isCloseUpShot(msg.shot)
            ? await closeUp(h, msg.shot, {}, [], { width: msg.width, height: msg.height })
            : null;
          const p = sheet
            ? { png: sheet.png, caption: sheet.captions.join(" ") }
            : isCloseUpShot(msg.shot)
              ? null
              : onePicture(h.scene, msg.shot, msg.width, msg.height, contextOf(h));
          if (!p) {
            post({
              type: "error",
              id: msg.id,
              message: isCloseUpShot(msg.shot)
                ? closeUpEmptyWords(msg.shot)
                : `Nothing to show for ${msg.shot}.`,
              code: "not_found",
            });
            return;
          }
          post({ type: "shot", id: msg.id, ...p });
          return;
        }
        case "checkAssembly": {
          const job = msg.job;
          const palettes = buildPaletteCatalog(job.userPalettes, job.catalog ? job.catalog.assets : null);
          const orientation = loadOrientation(job.orientationOverride ?? undefined).orientation;
          const report = await assemblyMeshCheck(
            job.plan,
            msg.assembly,
            palettes,
            job.catalog,
            sourceFor(job).source,
            orientation,
          );
          post({ type: "checked", id: msg.id, report });
          return;
        }
        case "release":
          held.delete(msg.sceneId);
          post({ type: "released", id: msg.id });
          return;
      }
    } catch (err) {
      post({ type: "error", id: msg.id, message: err instanceof Error ? err.message : String(err) });
    }
  };
}
