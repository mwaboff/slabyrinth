/**
 * The record a golden run is reduced to, shared by the newest generator's golden (newest/: runs.ts, the test and the
 * update script) and the released generators' frozen goldens from generator 4 on (frozen.ts, which only reads). A run
 * is a stored plan at one generator; its record is one hash line and the readable detail lines. See the header of
 * newest/newest.test.ts.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { compileResolved, realize, type RealizedSet } from "../../src/compile";
import type { CompileDiagnostic, PlacementSet } from "../../src/contracts/compiler";
import type { GeneratorVersion, MapPlan } from "../../src/contracts/plan";
import type { ResolvedPlan } from "../../src/contracts/resolved";
import { loadPalettes } from "../../src/palette";
import { resolvePlan } from "../../src/resolve/index";
import {
  designReviewText,
  qualityLines,
  qualityOfBuild,
  reviewDesign,
  type DesignNote,
} from "../../src/review";
import { slabCodec } from "../../src/slab";
import { GENERATOR_TEST_PLANS, loadPlan, STORED_PLANS, type StoredPlan } from "../fixtures";

/** The stored plans, by the short name of their directory, which a run is called after. */
const STORED: ReadonlyArray<readonly [string, readonly StoredPlan[]]> = [
  ["plans", STORED_PLANS],
  ["gen", GENERATOR_TEST_PLANS],
];

export interface Run {
  /** `<dir>/<file>` at the plan's own generator, `<dir>/<file>@<n>` for a plan of an older generator forced to n. */
  name: string;
  plan: MapPlan;
}

/** Where a generator's golden files are, from generator 4 on (generator 4 has no quality baseline). */
export function goldenFiles(generator: GeneratorVersion): { golden: URL; detail: URL; quality: URL } {
  const base = `generator${String(generator)}`;
  const file = (ext: string): URL => new URL(`${base}/__golden__/${base}.${ext}`, import.meta.url);
  return { golden: file("txt"), detail: file("detail.txt"), quality: file("quality.txt") };
}

/**
 * Every stored plan at its own generator, and every plan of another generator forced to `generator` too (so that
 * generator's switches are exercised on terrain, caves and towns, not only on the plans written for it).
 */
export function storedRuns(generator: GeneratorVersion): Run[] {
  const runs: Run[] = [];
  for (const [dirName, names] of STORED)
    for (const stored of [...names].sort()) {
      const plan = loadPlan(stored);
      const name = `${dirName}/${stored}`;
      runs.push({ name, plan });
      if (plan.generator !== generator)
        runs.push({ name: `${name}@${String(generator)}`, plan: loadPlan(stored, { generator }) });
    }
  return runs;
}

/**
 * Fields of a record that are part of a released generator's frozen output (the same things the generator-2 and
 * generator-3 goldens pin). The design review and the diagnostic wording are advice, not the build, and may change
 * on any generator (src/plan/generator.ts, "Review policy").
 */
export const FROZEN_FIELDS = ["resolved", "assets", "diag", "slab"] as const;

const sha = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 16);

let palettes: ReturnType<typeof loadPalettes> | undefined;

/** What one run is reduced to: the hash line, and the readable detail lines (each starting with the run's name). */
export interface GoldenRecord {
  line: string;
  detail: string[];
  /** The build's quality meter as baseline lines (src/review/qualityMap.ts qualityLines), when asked for. */
  quality?: string[];
}

/**
 * One run through the pipeline the CLI's `build` and `review` commands use (src/cli/index.ts): resolve against the
 * palettes the plan is compiled with, compile (realize, verify, chunk, encode), then the design review with the build
 * and without it. The line is the run's name, then `key=value` fields; the detail says what was built (runDetail).
 */
export function goldenRecord(run: Run, opts: { quality?: boolean } = {}): GoldenRecord {
  palettes ??= loadPalettes();
  const { plan } = run;
  const fields: Array<[string, string | number]> = [["gen", plan.generator]];
  let detail: string[];
  let quality: string[] | undefined;
  try {
    const resolved = resolvePlan(plan, palettes);
    const bundle = compileResolved(resolved, palettes, slabCodec, { createdAt: "t", plan });
    const placements = realize(resolved, palettes, {});
    const withBuild = reviewDesign(plan, resolved, palettes, { diagnostics: bundle.diagnostics, placements });
    const noBuild = reviewDesign(plan, resolved, palettes);
    const count = (s: string): number => bundle.diagnostics.filter((d) => d.severity === s).length;
    fields.push(
      ["resolved", resolved.hash],
      ["assets", bundle.chunks.reduce((n, c) => n + c.assetCount, 0)],
      ["diag", `${String(count("error"))}e/${String(count("warning"))}w/${String(count("info"))}i`],
      ["slab", sha(bundle.chunks.map((c) => c.slab).join("\n"))],
      ["diagnostics", sha(JSON.stringify(bundle.diagnostics))],
      ["review", sha(JSON.stringify(withBuild) + "\n" + designReviewText(withBuild))],
      ["reviewNoBuild", sha(JSON.stringify(noBuild) + "\n" + designReviewText(noBuild))],
    );
    detail = runDetail(run.name, resolved, placements, bundle.diagnostics, withBuild);
    // last: the meter verifies the realized set in place (as the paste is built), so it reuses this one
    if (opts.quality)
      quality = qualityLines(run.name, qualityOfBuild(plan, resolved, palettes, { realized: placements }));
  } catch (e) {
    // a plan that stops resolving or compiling is a change too; keep the message on one line
    fields.push(["error", JSON.stringify(e instanceof Error ? e.message : String(e))]);
    detail = [`${run.name} error`];
    if (opts.quality) quality = [`${run.name} error`];
  }
  return {
    line: [run.name, ...fields.map(([k, v]) => `${k}=${String(v)}`)].join(" "),
    detail,
    ...(quality ? { quality } : {}),
  };
}

/** The hash line of a run (goldenRecord's line). */
export const goldenLine = (run: Run): string => goldenRecord(run).line;

/** `key n` counts of a list, sorted by key. */
function counted(keys: Iterable<string>): Array<[string, number]> {
  const n = new Map<string, number>();
  for (const k of keys) n.set(k, (n.get(k) ?? 0) + 1);
  return [...n].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * The readable record of a run, one fact per line so a diff names what moved ("market-street-v3 g part apothecary~chimney
 * 15" gone means the apothecary lost its chimney):
 * - per level: placed pieces by placement role (`pieces`), by paste layer (`layer`), and by the structure part or
 *   floor role that made them (`part`: the element ids with a `~` or a `floor:` prefix; other pieces are counted by
 *   role only, since generated dressing ids are many);
 * - per level: resolved features by type (`feature`);
 * - the build's diagnostics by severity and code (`diag`), and the review's notes (with the build) by code (`review`).
 */
export function runDetail(
  name: string,
  resolved: ResolvedPlan,
  placements: PlacementSet,
  diagnostics: readonly CompileDiagnostic[],
  notes: readonly DesignNote[],
): string[] {
  const out: string[] = [];
  for (const L of placements.levels) {
    const at = `${name} ${L.levelId}`;
    for (const [k, n] of counted(L.placements.map((p) => p.role))) out.push(`${at} pieces ${k} ${String(n)}`);
    for (const [k, n] of counted(L.placements.map((p) => p.layer ?? "site")))
      out.push(`${at} layer ${k} ${String(n)}`);
    const parts = L.placements
      .map((p) => p.source.elementId ?? "")
      .filter((id) => id.includes("~") || id.startsWith("floor:"));
    for (const [k, n] of counted(parts)) out.push(`${at} part ${k} ${String(n)}`);
  }
  for (const L of resolved.levels)
    for (const [k, n] of counted(L.features.map((f) => f.type)))
      out.push(`${name} ${L.id} feature ${k} ${String(n)}`);
  // generator 8 (`tilesOnGrid`): what the grid net behind every stage moved (none at older generators: no line)
  const moves = (placements as Partial<Pick<RealizedSet, "gridMoves">>).gridMoves;
  if (moves && Object.values(moves).some((n) => n > 0))
    out.push(
      `${name} grid net ${Object.entries(moves)
        .map(([k, n]) => `${k} ${String(n)}`)
        .join(", ")}`,
    );
  // and the tiles it moved, by the stage that laid them (test/unit/compile/tilesByConstruction.test.ts reads these)
  const stages = (placements as Partial<Pick<RealizedSet, "gridStages">>).gridStages;
  for (const [stage, n] of [...(stages ?? [])].sort((a, b) => a[0].localeCompare(b[0])))
    out.push(`${name} grid net stage ${stage}: ${String(n)}`);
  for (const [k, n] of counted(diagnostics.map((d) => `${d.severity} ${d.code}`)))
    out.push(`${name} diag ${k} ${String(n)}`);
  for (const [k, n] of counted(notes.map((d) => d.code))) out.push(`${name} review ${k} ${String(n)}`);
  return out;
}

/** A golden line split into its name and fields. Field values never contain a space except a quoted error. */
export function parseLine(line: string): { name: string; fields: Map<string, string> } {
  const [name = "", ...rest] = line.split(" ");
  const fields = new Map<string, string>();
  let last = "";
  for (const part of rest) {
    const eq = part.indexOf("=");
    if (eq > 0 && last !== "error") {
      last = part.slice(0, eq);
      fields.set(last, part.slice(eq + 1));
    } else fields.set(last, `${fields.get(last) ?? ""} ${part}`);
  }
  return { name, fields };
}

const fileLines = (file: URL): string[] =>
  existsSync(file) ? readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean) : [];

/** A committed golden file's lines, by run name (empty when the file does not exist yet). */
export function readGoldenFile(file: URL): Map<string, string> {
  return new Map(fileLines(file).map((l) => [parseLine(l).name, l]));
}

/** A committed detail file's lines, by run name (every line starts with its run's name). */
export function readDetailFile(file: URL): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const l of fileLines(file)) {
    const name = l.slice(0, l.indexOf(" "));
    out.set(name, [...(out.get(name) ?? []), l]);
  }
  return out;
}

/** Field-by-field differences between two lines of the same run (`field: was -> now`). */
export function lineDiff(was: string | undefined, now: string | undefined): string[] {
  const a = was ? parseLine(was).fields : new Map<string, string>();
  const b = now ? parseLine(now).fields : new Map<string, string>();
  const keys = [...new Set([...a.keys(), ...b.keys()])];
  return keys
    .filter((k) => a.get(k) !== b.get(k))
    .map((k) => `${k}: ${a.get(k) ?? "(none)"} -> ${b.get(k) ?? "(none)"}`);
}

/**
 * The detail lines that differ between two records of a run: `- line` for one that went, `+ line` for one that came
 * (a changed count shows as both), the run's name dropped. In file order, went before came.
 */
export function detailDiff(was: readonly string[] = [], now: readonly string[] = []): string[] {
  const a = new Set(was);
  const b = new Set(now);
  const strip = (l: string): string => l.slice(l.indexOf(" ") + 1);
  return [
    ...was.filter((l) => !b.has(l)).map((l) => `- ${strip(l)}`),
    ...now.filter((l) => !a.has(l)).map((l) => `+ ${strip(l)}`),
  ];
}

/** True when a field of the build (FROZEN_FIELDS, or the error) differs between two lines of a run. */
export function changesBuild(was: string, now: string): boolean {
  const a = parseLine(was).fields;
  const b = parseLine(now).fields;
  return a.get("error") !== b.get("error") || FROZEN_FIELDS.some((k) => a.get(k) !== b.get(k));
}

/** A run's generator, as its line records it. */
export const lineGenerator = (line: string): number => Number(parseLine(line).fields.get("gen"));
