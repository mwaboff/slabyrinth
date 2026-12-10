/**
 * `render 3d`: pictures of a build from its 3D scene. Writes `<out>/<input>/s<seed>/<shot>.png` (a slab:
 * `<out>/<input>/<shot>.png`) and one `index.json` for the run saying what each picture shows and which pieces are
 * boxes and why. `--check` adds the scene checks' findings and a marked picture per cluster of them; `--compare` builds
 * a second version of each input and puts both side by side from the same cameras; `--jobs` runs renders in worker
 * threads. The run's records are in job order whatever the threads do, so the output does not depend on them.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { contactSheet, encodePng } from "@slabyrinth/scene3d";
import { UsageError, flag, has, seedList, type Args } from "./args";
import { findingsTable, summaryTable } from "./checks";
import { readIntentFile } from "./intent";
import { runJobsInWorkers, type SpawnWorker } from "./batch";
import { overlapOptions, overlapTable } from "./overlaps";
import { REPO_ROOT, fixtureNames, loadFixture, loadPlanFile, loadSlabFile, type Input } from "./inputs";
import {
  colourModeOf,
  compareSpec,
  openRunner,
  shotOptions,
  type Job,
  type JobOutput,
  type RenderRecord,
} from "./job";

export interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
}

export const USAGE_3D = `usage: npm run render -- 3d <input> [options]
input (one of):
  --fixture <name>[,<name>…] | all   stored plans (packages/core/test/fixtures/plans, test/unit/gen/fixtures,
                                     and scenes core's tests build in code: harbour)
  --plan <file.json>                 a plan, an exported { format, plan } document, or { plan, objects }
  --slab <file.txt>                  slab text, one chunk per line, all pasted at one origin
options:
  --seed <n> | --seeds 1..4|1,5,9    re-seed the plan (default: its own seed)
  --generator <n>                    build the plan at another generator
  --shots <rules>                    overview, interiors, fronts, levels (the shot rules), top, or all
                                     (default overview,levels); --max-shots <n> keeps the best ranked n
  --sheet                            also a sheet.png per render and a run-sheet.png of every overview
  --camera <bearing>,<elevation>     one more shot from that compass bearing and height angle (repeatable as a;b)
  --eye x,y,z --target x,y,z [--fov 45]   one more shot from an explicit camera (perspective)
  --persp | --ortho                  projection of the preset shots (default ortho)
  --cutaway <level id or index>      for --camera/--eye shots: hide the levels above
  --no-roofs                         for --camera/--eye shots: hide roofs
  --size <w>x<h>                     picture size (default 1024x768)
  --check                            run the scene checks: findings in index.json, a table per render, a summary
                                     for a batch, and finding-<n>.png (each cluster of findings marked);
                                     --check-pictures <n> draws at most n per render (default 12)
  --intent <file>                    with --check, one input: what the pieces are (groups of surface, member,
                                     part, rests or apart pieces by scene index; CONTRIBUTING.md); the joint checks
                                     are then driven by those roles
  --overlaps                         the overlap report: pieces no view shows (a fixed view set, also with the
                                     upper floors cut away one height at a time), pieces that interpenetrate (one
                                     element, one object, or a collision), coplanar faces (flicker), and ranked
                                     hotspots with a camera each: in index.json and a short summary per render
  --hotspots <n>                     also hotspot-<k>.png for the top n (at most 6): the place as seen | its
                                     unseen pieces alone (implies --overlaps); --overlap-density 2 doubles the
                                     views, --overlap-ppt <n> sets their pixels per tile (default 8)
  --compare <what>                  also build each input as generator:<n>, seed:<n> or <plan file.json> and write
                                     compare-<shot>.png (before | after, the same cameras) and, with the checks,
                                     the findings that are new, fixed and unchanged
  --jobs <n>                         renders in n worker threads (default 1)
  --colour kind|true                 kind (default): one plain colour per class of piece; true: each piece's own
                                     colours from the game's textures (read once, cached beside its mesh), lit the
                                     same way; dark colours are lifted to stay legible, unread pieces are grey
  --as-stored                        draw tiles where the build or slab stores them (fractions, in-between turns),
                                     not where the game draws them (default: on the game's grid, as in the app)
  --boxes                            draw every piece as a box (no install needed)
  --install <folder>                 the TaleSpire folder (default: found as the catalog finds it)
  --out <folder>                     default docs/internal/renders/<input>-<time> (git-ignored)
  --json                             print the run's index.json`;

async function inputsOf(a: Args, cwd: string): Promise<Input[]> {
  const given = ["fixture", "plan", "slab"].filter((k) => has(a, k));
  if (given.length !== 1) throw new UsageError("give exactly one of --fixture, --plan or --slab");
  const fixture = flag(a, "fixture");
  if (fixture !== undefined) {
    const names = fixture === "all" ? fixtureNames() : fixture.split(",").map((s) => s.trim());
    const out: Input[] = [];
    for (const n of names) out.push(await loadFixture(n));
    return out;
  }
  const plan = flag(a, "plan");
  if (plan !== undefined) return [loadPlanFile(plan, cwd)];
  const slab = flag(a, "slab");
  if (slab !== undefined) return [loadSlabFile(slab, cwd)];
  throw new UsageError("give an input");
}

const stamp = (): string => {
  const d = new Date();
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

/** Where the command runs: relative paths are read from `cwd`; the app's catalog is looked for under `appData`. */
export interface RenderEnv {
  cwd: string;
  appData: string | null;
  /** Finds TaleSpire when no --install is given (default: meshes.locateInstall; tests pass one that finds none). */
  locate?: () => Promise<string | null>;
  /** false: meshes from the cache only, never a bundle (a --jobs worker: its parent read them). Default true. */
  coldRead?: boolean;
  /** Starts a --jobs render thread (default: a Node worker thread; tests run the worker in this thread). */
  spawnWorker?: SpawnWorker;
}

export async function render3d(a: Args, io: Io, env: RenderEnv): Promise<number> {
  const cwd = env.cwd;
  const inputs = await inputsOf(a, cwd);
  const seedsFlag = flag(a, "seeds") ?? flag(a, "seed");
  const seeds = seedsFlag !== undefined ? seedList(seedsFlag) : [undefined];
  // every option is checked before TaleSpire is looked for or a piece is read: a usage error costs nothing
  const jobsFlag = flag(a, "jobs");
  const threads = jobsFlag === undefined ? 1 : Number(jobsFlag);
  if (!Number.isInteger(threads) || threads < 1 || threads > 64) throw new UsageError("--jobs: 1 to 64");
  const compare = compareSpec(a, cwd, inputs);
  shotOptions(a);
  colourModeOf(a);
  const overlaps = overlapOptions(a);
  const outFlag = flag(a, "out");
  const label = inputs.length === 1 ? (inputs[0]?.name ?? "run") : "batch";
  const out = outFlag
    ? resolve(cwd, outFlag)
    : join(REPO_ROOT, "docs", "internal", "renders", `${label}-${stamp()}`);
  mkdirSync(out, { recursive: true });
  const t0 = performance.now();
  const jobs: Job[] = [];
  for (const input of inputs)
    for (const seed of input.kind === "plan" ? seeds : [undefined])
      jobs.push({ n: jobs.length, input, seed });
  const intentFlag = flag(a, "intent");
  if (intentFlag !== undefined) {
    // the roles name one scene's pieces by index: one input at one seed, checked
    if (!has(a, "check")) throw new UsageError("--intent goes with --check");
    if (jobs.length !== 1)
      throw new UsageError("--intent: one input at one seed (its pieces are named by index)");
    if (compare) throw new UsageError("--intent: not with --compare (the two builds' pieces differ)");
    const roles = readIntentFile(intentFlag, cwd);
    // a slab's pieces are known before anything is built (a plan's once it is: checked then)
    const only = jobs[0]?.input;
    if (only?.kind === "slab" && roles.maxIndex >= only.assets.length)
      throw new UsageError(
        `--intent names piece ${String(roles.maxIndex)}, but the slab has ${String(only.assets.length)} pieces (0 to ${String(only.assets.length - 1)})`,
      );
  }

  let outputs: JobOutput[];
  let meta: { meshSource: string; note: string; install: string | null; meshStats: unknown };
  if (threads > 1 && jobs.length > 1) {
    // this thread finds TaleSpire once and reads every piece the jobs use into the cache, one bundle at a time; the
    // workers get the install it found and read the cache only (never looking for TaleSpire, never a bundle)
    const parent = await openRunner(a, io, env, out, compare);
    await parent.warm(jobs);
    meta = parent.meta();
    const r = await runJobsInWorkers(
      jobs,
      Math.min(threads, jobs.length),
      {
        argv: argvOf(a),
        env: { cwd: env.cwd, appData: env.appData, coldRead: false },
        out,
        install: meta.install,
      },
      io,
      env.spawnWorker,
    );
    outputs = r.outputs;
  } else {
    const runner = await openRunner(a, io, env, out, compare);
    outputs = [];
    for (const job of jobs) outputs.push(await runner.run(job));
    meta = runner.meta();
  }
  outputs.sort((p, q) => p.n - q.n);
  const records: RenderRecord[] = outputs.map((o) => o.record);
  const runTiles = outputs.flatMap((o) => (o.overview ? [o.overview] : []));
  if (has(a, "sheet") && runTiles.length > 0)
    writeFileSync(join(out, "run-sheet.png"), encodePng(contactSheet(runTiles, { tileWidth: 384 })));
  const index = {
    tool: "render 3d",
    ...meta,
    tiles: has(a, "as-stored") ? "as stored" : "as the game draws",
    ...(compare ? { compare: compare.label } : {}),
    totalMs: Math.round(performance.now() - t0),
    renders: records,
  };
  writeFileSync(join(out, "index.json"), JSON.stringify(index, null, 2) + "\n");
  if (has(a, "check")) {
    for (const r of records)
      if (r.checks) {
        io.err(findingsTable(`${r.input}${r.plan ? ` s${String(r.plan.seed)}` : ""}`, r.checks.findings));
        const d = r.checks.declarations;
        if (d)
          io.err(
            [
              `declared: ${Object.entries(d.roles)
                .map(([role, n]) => `${role} ${String(n)}`)
                .join(", ")}`,
              ...d.openings.map(
                (o) =>
                  `  opening in "${o.group}" between pieces ${String(o.pieces[0])} and ${String(o.pieces[1])}: ${o.width === null ? "wide" : `${o.width.toFixed(2)} wide`}${o.wayThrough ? "" : " (narrower than a way through: read as a gap)"}`,
              ),
              ...d.notes.map((n) => `  ${n.role} "${n.group}": ${n.note}`),
            ].join("\n"),
          );
      }
    if (records.length > 1)
      io.err(
        "\n" +
          summaryTable(
            records.map((r) => ({
              name: `${r.input}${r.plan && seeds.length > 1 ? ` s${String(r.plan.seed)}` : ""}`,
              findings: r.checks?.findings ?? [],
            })),
          ),
      );
  }
  if (overlaps) {
    const name = (r: RenderRecord): string =>
      `${r.input}${r.plan && seeds.length > 1 ? ` s${String(r.plan.seed)}` : ""}`;
    for (const r of records) if (r.overlaps) io.err(`${name(r)}:\n${r.overlaps.summary}`);
    if (records.length > 1)
      io.err(
        "\n" + overlapTable(records.flatMap((r) => (r.overlaps ? [{ name: name(r), o: r.overlaps }] : []))),
      );
  }
  if (has(a, "json")) io.out(JSON.stringify(index, null, 2));
  else
    io.out(
      `wrote ${String(records.reduce((n, r) => n + r.shots.length, 0))} picture(s) and index.json to ${out}`,
    );
  return 0;
}

/** The command line again (for the worker threads), from the parsed flags. */
function argvOf(a: Args): string[] {
  const out = [...a._];
  for (const [k, v] of a.flags) {
    if (v === true) out.push(`--${k}`);
    else out.push(`--${k}=${v}`);
  }
  return out;
}
