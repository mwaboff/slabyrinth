/**
 * One render of the `render 3d` command (an input at a seed): build it, frame and draw its shots, and with `--check`
 * and `--compare` measure it and set it beside its other version. A runner holds what every render shares (meshes,
 * catalog, palettes) so a worker thread opens them once.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { buildPaletteCatalog, loadPalettes, type AssetCatalog } from "@slabyrinth/core";
import {
  SHOT_RULES,
  clusterFindings,
  clusterShot,
  compareFindings,
  contactSheet,
  downscale,
  encodePng,
  frameBox,
  markedPicture,
  pieceLookup,
  planShots,
  renderScene,
  sceneFromBuild,
  sceneFromSlab,
  shownBounds,
  topShot,
  type Camera,
  type ColourMode,
  type Cutaway,
  type Fallback,
  type ObjectPlan,
  type Picture,
  type RenderedImage,
  type Scene,
  type ShotSpec,
  type TrueColourReport,
  trueColourReport,
} from "@slabyrinth/scene3d";
import { UsageError, flag, has, numbers, type Args } from "./args";
import { checkScene, findingRecord, type ChecksRecord, type FindingRecord } from "./checks";
import { readIntentFile, rolesOfBuild } from "./intent";
import { buildPlan, loadPlanFile, variant, type Built, type Input } from "./inputs";
import { openMeshes, type Meshes } from "./meshes";
import { overlapOptions, overlapScene, type OverlapRecord } from "./overlaps";
import type { Io, RenderEnv } from "./render3d";

export interface Job {
  /** Order in the run. */
  n: number;
  input: Input;
  seed: number | undefined;
}

export interface ShotRecord {
  id: string;
  file: string;
  rule: string;
  caption: string;
  targets: string[];
  camera: Camera;
  cutaway: Cutaway;
  width: number;
  height: number;
  instancesDrawn: number;
  boxesDrawn: number;
  trianglesDrawn: number;
  ms: number;
}

export interface CompareRecord {
  against: string;
  pieces: { before: number; after: number };
  pictures: string[];
  /** With --check: findings only the second build has, only the first has, and how many both have. */
  findings?: { added: FindingRecord[]; fixed: FindingRecord[]; unchanged: number };
}

export interface RenderRecord {
  input: string;
  kind: Input["kind"];
  plan?: { id: string; title: string; generator: number; seed: number };
  folder: string;
  instances: number;
  meshes: number;
  boxes: number;
  fallbacks: Fallback[];
  buildProblems?: Array<{ severity: string; code: string; message: string }>;
  ms: { build: number; scene: number; shots: number; checks?: number; overlaps?: number };
  shots: ShotRecord[];
  checks?: ChecksRecord;
  /** With --overlaps: the overlap report (scene3d checks/overlap/). */
  overlaps?: OverlapRecord;
  compare?: CompareRecord;
  /** With --colour true: what in the pictures is drawn in by-kind colour, not true colour (what not to trust). */
  colour?: TrueColourReport;
}

export interface JobOutput {
  n: number;
  record: RenderRecord;
  /** The render's first picture, small, for the run sheet. */
  overview: { picture: Picture; caption: string } | null;
}

/** What `--compare` builds the second version as. */
export interface CompareSpec {
  label: string;
  generator?: number;
  seed?: number;
  plan?: Extract<Input, { kind: "plan" }>;
}

export function sizeOf(a: Args): { width: number; height: number } {
  const s = flag(a, "size") ?? "1024x768";
  const m = /^(\d+)x(\d+)$/.exec(s);
  const width = Number(m?.[1]);
  const height = Number(m?.[2]);
  if (!m || width < 16 || height < 16 || width > 8192 || height > 8192)
    throw new UsageError(`--size ${s}: <width>x<height>, 16 to 8192 each`);
  return { width, height };
}

/** `--colour kind | true` (default kind: one plain colour per class of piece, as before). */
export function colourModeOf(a: Args): ColourMode {
  const c = flag(a, "colour") ?? "kind";
  if (c !== "kind" && c !== "true") throw new UsageError(`--colour ${c}: kind or true`);
  return c;
}

/** `--compare generator:<n> | seed:<n> | <plan file>`. */
export function compareSpec(a: Args, cwd: string, inputs: readonly Input[]): CompareSpec | null {
  const c = flag(a, "compare");
  if (c === undefined) return null;
  if (inputs.some((i) => i.kind !== "plan")) throw new UsageError("--compare: plans only (not a slab)");
  const m = /^(generator|seed):(\d+)$/.exec(c.trim());
  if (m)
    return m[1] === "generator" ? { label: c, generator: Number(m[2]) } : { label: c, seed: Number(m[2]) };
  if (!existsSync(resolve(cwd, c)))
    throw new UsageError(`--compare ${c}: generator:<n>, seed:<n> or a plan file`);
  if (inputs.length !== 1) throw new UsageError("--compare <plan file>: one input only");
  const plan = loadPlanFile(c, cwd);
  if (plan.kind !== "plan") throw new UsageError(`--compare ${c}: not a plan`);
  return { label: c, plan };
}

/** The options that do not depend on the scene, checked before anything is read or built. */
export interface ShotOptions {
  size: { width: number; height: number; projection: "persp" | "ortho" };
  wanted: ReadonlySet<string>;
  max: number | undefined;
  cameras: Array<[bearingDeg: number, elevationDeg: number]>;
  eye: { eye: [number, number, number]; target: [number, number, number]; fovDeg: number } | null;
  pictures: number;
}

export function shotOptions(a: Args): ShotOptions {
  const size = { ...sizeOf(a), projection: has(a, "persp") ? ("persp" as const) : ("ortho" as const) };
  const wanted = new Set(
    (flag(a, "shots") ?? "overview,levels")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const known = new Set<string>([...SHOT_RULES, "top", "all"]);
  for (const w of wanted)
    if (!known.has(w)) throw new UsageError(`--shots ${w}: one of ${[...known].join(", ")}`);
  const maxFlag = flag(a, "max-shots");
  const max = maxFlag === undefined ? undefined : Number(maxFlag);
  if (max !== undefined && !(Number.isInteger(max) && max >= 0))
    throw new UsageError("--max-shots: a whole number");
  const cam = flag(a, "camera");
  const cameras = (cam === undefined ? [] : cam.split(";")).map((c): [number, number] => {
    const [bearingDeg = 0, elevationDeg = 0] = numbers(c, 2, "--camera");
    return [bearingDeg, elevationDeg];
  });
  const eyeFlag = flag(a, "eye");
  const targetFlag = flag(a, "target");
  if ((eyeFlag === undefined) !== (targetFlag === undefined))
    throw new UsageError("--eye and --target go together");
  let eye: ShotOptions["eye"] = null;
  if (eyeFlag !== undefined && targetFlag !== undefined) {
    const [ex = 0, ey = 0, ez = 0] = numbers(eyeFlag, 3, "--eye");
    const [tx = 0, ty = 0, tz = 0] = numbers(targetFlag, 3, "--target");
    const fovDeg = Number(flag(a, "fov") ?? 45);
    if (!(fovDeg > 1 && fovDeg < 170)) throw new UsageError("--fov: degrees between 1 and 170");
    eye = { eye: [ex, ey, ez], target: [tx, ty, tz], fovDeg };
  }
  const picturesFlag = flag(a, "check-pictures");
  const pictures = picturesFlag === undefined ? 12 : Number(picturesFlag);
  if (!Number.isInteger(pictures) || pictures < 0) throw new UsageError("--check-pictures: a whole number");
  return { size, wanted, max, cameras, eye, pictures };
}

/** The shots asked for, framed on the scene. */
function shotsFor(scene: Scene, a: Args, o: ShotOptions): ShotSpec[] {
  const { size, wanted, max } = o;
  const rules = SHOT_RULES.filter((r) => wanted.has(r) || wanted.has("all"));
  const out: ShotSpec[] = planShots(scene, { size, rules, ...(max !== undefined ? { max } : {}) });
  if (wanted.has("top") || wanted.has("all")) out.push(topShot(scene, size));
  const cut: Cutaway = {};
  const level = flag(a, "cutaway");
  if (level !== undefined) {
    const l = scene.levels.find((x) => x.id === level || String(x.index) === level);
    if (!l) throw new UsageError(`--cutaway ${level}: one of ${scene.levels.map((x) => x.id).join(", ")}`);
    cut.maxLevelIndex = l.index;
  }
  if (has(a, "no-roofs")) cut.hideLayers = ["roof"];
  o.cameras.forEach(([bearingDeg, elevationDeg], i) => {
    const camera = frameBox(shownBounds(scene, cut), { bearingDeg, elevationDeg, ...size });
    out.push({
      id: `camera-${String(i + 1)}`,
      rule: "camera",
      caption: `From bearing ${String(bearingDeg)}°, ${String(elevationDeg)}° up`,
      camera,
      cutaway: cut,
      width: size.width,
      height: size.height,
      targets: [],
    });
  });
  if (o.eye) {
    const [ex, ey, ez] = o.eye.eye;
    const [tx, ty, tz] = o.eye.target;
    const fovDeg = o.eye.fovDeg;
    const ortho = has(a, "ortho");
    out.push({
      id: "eye",
      rule: "camera",
      caption: `From (${String(ex)}, ${String(ey)}, ${String(ez)}) toward (${String(tx)}, ${String(ty)}, ${String(tz)})`,
      camera: {
        projection: ortho ? "ortho" : "persp",
        eye: { x: ex, y: ey, z: ez },
        target: { x: tx, y: ty, z: tz },
        fovDeg,
        halfHeight: ortho ? 10 : 1,
      },
      cutaway: cut,
      width: size.width,
      height: size.height,
      targets: [],
    });
  }
  return out;
}

export interface Runner {
  run(job: Job): Promise<JobOutput>;
  /**
   * Reads every piece the jobs (and their --compare builds) use into the mesh cache, each bundle once, in this thread:
   * a --jobs run warms the cache here so its workers read the cache only, never the same bundles side by side.
   */
  warm(jobs: readonly Job[]): Promise<void>;
  meta(): { meshSource: string; note: string; install: string | null; meshStats: unknown };
}

const slash = (p: string): string => p.split("\\").join("/");

export async function openRunner(
  a: Args,
  io: Io,
  env: RenderEnv,
  out: string,
  compare: CompareSpec | null,
): Promise<Runner> {
  const installFlag = flag(a, "install");
  const colour = colourModeOf(a);
  const sceneOpts = {
    ...(colour === "true" ? { colour } : {}),
    ...(has(a, "as-stored") ? { asStored: true } : {}),
  };
  const meshes: Meshes = await openMeshes({
    boxes: has(a, "boxes"),
    ...(colour === "true" ? { colour: true } : {}),
    installFlag: installFlag === undefined ? undefined : resolve(env.cwd, installFlag),
    appData: env.appData,
    ...(env.locate ? { locate: env.locate } : {}),
    ...(env.coldRead === false ? { coldRead: false } : {}),
    log: io.err,
  });
  io.err(meshes.note);
  const catalog: AssetCatalog | null = meshes.catalog;
  const palettes = buildPaletteCatalog([], null);
  const lookup = pieceLookup(loadPalettes().palettes, catalog);
  const generatorFlag = flag(a, "generator");
  const generator = generatorFlag !== undefined ? Number(generatorFlag) : undefined;
  const check = has(a, "check");
  const intentFlag = flag(a, "intent");
  const roles = intentFlag !== undefined ? readIntentFile(intentFlag, env.cwd) : null;
  const overlaps = overlapOptions(a);
  const shotOpts = shotOptions(a);
  const { pictures } = shotOpts;
  const sheets = has(a, "sheet");
  const size = sizeOf(a);

  /** Build a plan (as given, or as the compare spec says) into its scene. */
  const build = async (
    input: Extract<Input, { kind: "plan" }>,
    o: { generator?: number; seed?: number },
  ): Promise<{ built: Built; scene: Scene; plan: ReturnType<typeof variant> }> => {
    const plan = variant(input.plan, o);
    const built = buildPlan(plan, palettes, input.objects);
    // (a plan that remembers pieces no palette names: this PC's catalog may not have them)
    const pieces = built.palettes === palettes ? lookup : pieceLookup(built.palettes.palettes, catalog);
    const scene = await sceneFromBuild(built.resolved, built.set, pieces, meshes.source, sceneOpts);
    return { built, scene, plan };
  };

  /** The options a job builds its plan with (its seed, the run's generator). */
  const buildOptions = (job: Job): { generator?: number; seed?: number } => ({
    ...(generator !== undefined ? { generator } : {}),
    ...(job.seed !== undefined ? { seed: job.seed } : {}),
  });
  /** The options a job's --compare version builds with (the spec's generator or seed, else the job's own). */
  const compareOptions = (job: Job): { generator?: number; seed?: number } => {
    const own = buildOptions(job);
    return {
      ...(compare?.generator !== undefined ? { generator: compare.generator } : own),
      ...(compare?.seed !== undefined
        ? { seed: compare.seed }
        : own.seed !== undefined
          ? { seed: own.seed }
          : {}),
    };
  };

  return {
    meta: () => ({
      meshSource: meshes.source.label,
      note: meshes.note,
      install: meshes.installPath,
      meshStats: meshes.install?.stats ?? null,
    }),
    async warm(jobs) {
      if (!meshes.install) return;
      const uuids = new Set<string>();
      for (const job of jobs) {
        const { input } = job;
        if (input.kind !== "plan") {
          for (const a of input.assets) uuids.add(a.uuid.toLowerCase());
          continue;
        }
        const versions: Array<[Extract<Input, { kind: "plan" }>, { generator?: number; seed?: number }]> = [
          [input, buildOptions(job)],
        ];
        if (compare) versions.push([compare.plan ?? input, compareOptions(job)]);
        for (const [plan, o] of versions) {
          const built = buildPlan(variant(plan.plan, o), palettes, plan.objects);
          for (const lv of built.set.levels) for (const p of lv.placements) uuids.add(p.asset.toLowerCase());
        }
      }
      await meshes.install.load([...uuids].sort());
    },
    async run(job) {
      const { input } = job;
      const tb = performance.now();
      let scene: Scene;
      let built: Built | null = null;
      let base: Pick<RenderRecord, "input" | "kind" | "plan" | "buildProblems">;
      let buildMs = 0;
      if (input.kind === "plan") {
        const r = await build(input, buildOptions(job));
        built = r.built;
        scene = r.scene;
        buildMs = performance.now() - tb;
        base = {
          input: input.name,
          kind: "plan",
          plan: { id: r.plan.id, title: r.plan.title, generator: r.plan.generator, seed: r.plan.seed },
          buildProblems: built.problems.map((d) => ({
            severity: d.severity,
            code: d.code,
            message: d.message,
          })),
        };
      } else {
        scene = await sceneFromSlab(input.assets, lookup, meshes.source, sceneOpts);
        base = { input: input.name, kind: "slab" };
      }
      const sceneMs = performance.now() - tb - buildMs;
      const folder = join(out, input.name, ...(base.plan ? [`s${String(base.plan.seed)}`] : []));
      const rel = slash(relative(out, folder));
      mkdirSync(folder, { recursive: true });
      const shots: ShotRecord[] = [];
      const tiles: Array<{ picture: Picture; caption: string }> = [];
      const drawn: Array<{ spec: ShotSpec; img: RenderedImage }> = [];
      let overview: JobOutput["overview"] = null;
      const ts = performance.now();
      const specs = shotsFor(scene, a, shotOpts);
      for (const spec of specs) {
        const t = performance.now();
        const img = renderScene(scene, spec);
        const file = join(folder, `${spec.id}.png`);
        writeFileSync(file, encodePng(img));
        if (compare) drawn.push({ spec, img });
        if (sheets) {
          tiles.push({
            picture: downscale(img, Math.ceil(img.width / 512)),
            caption: `${spec.id}: ${spec.caption}`,
          });
          if (!overview)
            overview = {
              picture: downscale(img, Math.ceil(img.width / 384)),
              caption: `${input.name}${base.plan ? ` s${String(base.plan.seed)}` : ""}`,
            };
        }
        shots.push({
          id: spec.id,
          file: slash(relative(out, file)),
          rule: spec.rule,
          caption: spec.caption,
          targets: spec.targets,
          camera: spec.camera,
          cutaway: spec.cutaway,
          width: img.width,
          height: img.height,
          ...img.stats,
          ms: Math.round(performance.now() - t),
        });
      }
      if (sheets && tiles.length > 0)
        writeFileSync(join(folder, "sheet.png"), encodePng(contactSheet(tiles)));
      const shotsMs = performance.now() - ts;
      const boxes = scene.instances.filter((i) => i.stand === "box").length;
      const record: RenderRecord = {
        ...base,
        folder: rel,
        instances: scene.instances.length,
        meshes: scene.instances.length - boxes,
        boxes,
        fallbacks: scene.fallbacks,
        ms: { build: Math.round(buildMs), scene: Math.round(sceneMs), shots: Math.round(shotsMs) },
        shots,
      };
      const colourReport = trueColourReport(scene);
      if (colourReport) record.colour = colourReport;
      const objects: ObjectPlan[] = built?.objects ?? [];
      let findings: ReturnType<typeof checkScene>["findings"] = [];
      if (check) {
        const tc = performance.now();
        // no intent file: what the build itself declares its pieces to be (generator 8's groups), if anything
        const declared = roles ?? (built ? rolesOfBuild(built.set) : null);
        const c = checkScene(scene, built?.resolved ?? null, objects, {
          folder,
          rel,
          pictures,
          size,
          roles: declared,
        });
        record.checks = c.record;
        findings = c.findings;
        record.ms.checks = Math.round(performance.now() - tc);
      }
      if (overlaps) {
        const to = performance.now();
        const o = { ...overlaps, folder, rel, size };
        record.overlaps = overlapScene(scene, built?.resolved ?? null, objects, o).record;
        record.ms.overlaps = Math.round(performance.now() - to);
      }
      if (compare && input.kind === "plan" && base.plan) {
        const r = await build(compare.plan ?? input, compareOptions(job));
        const pics: string[] = [];
        for (const { spec, img } of drawn) {
          const after = renderScene(r.scene, spec);
          const sheet = contactSheet([
            // (each half named by what it is, the build asked for on the left, the compared one on the right)
            {
              picture: downscale(img, Math.ceil(img.width / 512)),
              caption: `${generator !== undefined ? `generator ${String(generator)}` : "as asked"}: ${spec.id}`,
            },
            {
              picture: downscale(after, Math.ceil(after.width / 512)),
              caption: `${compare.generator !== undefined ? `generator ${String(compare.generator)}` : compare.label}: ${spec.id}`,
            },
          ]);
          const file = join(folder, `compare-${spec.id}.png`);
          writeFileSync(file, encodePng(sheet));
          pics.push(slash(relative(out, file)));
        }
        record.compare = {
          against: compare.label,
          pieces: { before: scene.instances.length, after: r.scene.instances.length },
          pictures: pics,
        };
        if (check) {
          const c = checkScene(r.scene, r.built.resolved, r.built.objects, {
            folder,
            rel,
            pictures: 0,
            size,
          });
          const d = compareFindings(findings, c.findings);
          const added = d.added.map(findingRecord);
          clusterFindings(d.added, pictures).forEach((cl, k) => {
            const spec = { ...clusterShot(r.scene, d.added, cl, k + 1, size) };
            spec.id = `after-finding-${String(k + 1)}`;
            writeFileSync(
              join(folder, `${spec.id}.png`),
              encodePng(markedPicture(r.scene, d.added, cl, spec)),
            );
            for (const i of cl.findings) {
              const f = added[i];
              if (f) f.picture = `${rel}/${spec.id}.png`;
            }
          });
          record.compare.findings = { added, fixed: d.fixed.map(findingRecord), unchanged: d.unchanged };
        }
      }
      const seedText = base.plan ? ` seed ${String(base.plan.seed)}` : "";
      io.err(
        `${input.name}${seedText}: ${String(scene.instances.length)} pieces, ${String(boxes)} as boxes (${String(scene.fallbacks.length)} kinds); ${String(shots.length)} picture(s)${record.checks ? `, ${String(record.checks.findings.length)} finding(s)` : ""}${colourReport ? `; true colour: ${String(colourReport.fallbackPieces)} piece(s) partly or wholly in by-kind colour (${String(colourReport.wholeFallbackPieces)} wholly), ${String(colourReport.waterSheets)} water sheet(s)` : ""} in ${String(Math.round(performance.now() - tb))} ms`,
      );
      return { n: job.n, record, overview };
    },
  };
}
