/** compile_preview: the build's size and its build-level checks, with the substitution note when the generator reviews. */
import type { CompileDiagnostic, CompileEstimate, CustomPieceReport } from "../../contracts/compiler";
import { generatorProfile } from "../../plan/generator";
import { estimateInPlanWords } from "../../resolve";
import { planGate } from "../../plan/gate";
import { designReviewText, substitutionNotes } from "../../review";
import { isClean, summariseInfo, type CheckResults } from "../checks";
import { validateToolInput } from "../inputs";
import { offersTool } from "../serialize";
import type { ToolOutcome } from "../tools";
import type { ToolRunCtx } from "./context";
import type { AgentToolContext } from "./ports";
import { fail, noPlan, textResult, unavailable, unknownLevel } from "./results";

export async function runCompilePreview(
  r: ToolRunCtx,
  ctx: AgentToolContext,
  input: unknown,
): Promise<ToolOutcome> {
  const v = validateToolInput("compile_preview", input);
  if (!v.ok) return fail("compile_preview", ctx.head, v.errors);
  const plan = ctx.plan;
  if (plan === null) return noPlan("compile_preview");
  const unknown = (v.value.levels ?? []).filter((l) => !plan.levels.some((pl) => pl.id === l));
  if (unknown.length > 0)
    return unknownLevel(
      "compile_preview",
      ctx.head,
      plan,
      "/levels",
      `no level ${unknown.map((u) => `"${u}"`).join(", ")}`,
    );
  const raw = await ctx.estimate(plan, v.value.levels);
  // a composed object's site-made decks, rooms and levels are reported as the object's (resolve/objects.ts)
  const est = raw === null ? null : estimateInPlanWords(plan, raw);
  if (est === null)
    return unavailable(
      "compile_preview",
      ctx.head,
      "the build estimate is not available right now",
      "try again later",
    );
  // the build's substituted and unresolved pieces as one design note (review/), with the elements named
  const sub = generatorProfile(plan).designReview ? designReviewText(substitutionNotes(est.diagnostics)) : "";
  // the other route beside the custom lines: only where assemblies are built and this conversation can write one
  const piecesRoute = generatorProfile(plan).assemblies && offersTool("write_assembly", ctx.toolsVersion);
  // (what edit_plan calls "NOT CLEAN" is not clean here either)
  const { checks } = planGate(r.issuesOf(plan, ctx), "edit");
  return textResult(compilePreviewText(ctx.head, est, { piecesRoute, checks }) + (sub ? `\n${sub}` : ""));
}

const counted = (errors: number, warnings: number): string => `${errors} error(s), ${warnings} warning(s)`;

/** Is the build clean, and the plan it is built from? The plan's own open findings are named, with where they are. */
function previewChecks(errors: number, warnings: number, plan: CheckResults | undefined): string {
  const open = plan === undefined || isClean(plan) ? null : plan;
  const built = errors + warnings > 0;
  if (!built && open === null) return "clean: no build errors or warnings";
  const fix = "fix them with edit_plan (or tell the GM why one is intended)";
  return [
    `NOT CLEAN: ${built ? counted(errors, warnings) : "no build errors or warnings"}`,
    ...(open !== null
      ? [
          `, ${built ? "and" : "but"} the plan has ${counted(open.errors.length, open.warnings.length)} open: ${summariseInfo([...open.errors, ...open.warnings])}`,
        ]
      : []),
    `; ${fix}, then run compile_preview again`,
  ].join("");
}

/** compile_preview's line after the custom-piece lines when the conversation can build from pieces (`piecesRoute`). */
export const CUSTOM_PIECES_NOTE =
  "A custom feature is one stock asset found by its name. When a line above did not give the thing the GM asked for, and one other hint did not either, build it from pieces (find_pieces, then write_assembly) instead of keeping a stand-in.";

/** Caps for compile_preview problems: every error up to 40, warnings up to 25; info is summarised. */
export const PREVIEW_CAPS = { error: 40, warning: 25, repaired: 10 } as const;

/**
 * compile_preview result: build size plus the build-level checks (verify stage), errors first, each with the
 * fields the model needs to act (hint, cell, side, elementIds, assets). Info notes and automatic repairs are
 * summarised. A "checks" line says whether the build is clean, and the plan (`checks`: its open findings).
 */
export function compilePreviewText(
  version: number,
  est: CompileEstimate,
  opts: { piecesRoute?: boolean; checks?: CheckResults } = {},
): string {
  const rank = { error: 0, warning: 1, info: 2 } as const;
  const diags = [...est.diagnostics].sort((a, b) => rank[a.severity] - rank[b.severity]);
  const toProblem = (d: CompileDiagnostic): Record<string, unknown> => {
    const p: Record<string, unknown> = { severity: d.severity, code: d.code, msg: d.message };
    if (d.hint !== undefined) p["hint"] = d.hint;
    if (d.levelId !== undefined) p["level"] = d.levelId;
    const ids = d.elementIds ?? (d.elementId !== undefined ? [d.elementId] : undefined);
    if (ids !== undefined && ids.length > 0) p["ids"] = ids;
    if (d.cell !== undefined) p["cell"] = d.cell;
    if (d.side !== undefined) p["side"] = d.side;
    if (d.assets !== undefined && d.assets.length > 0) p["assets"] = d.assets;
    if (d.count !== undefined) p["count"] = d.count;
    return p;
  };
  const errors = diags.filter((d) => d.severity === "error");
  const warnings = diags.filter((d) => d.severity === "warning");
  const info = diags.filter((d) => d.severity === "info");
  const repaired = info.filter((d) => d.repaired !== undefined);
  const notes = info.filter((d) => d.repaired === undefined);
  const noteCounts = new Map<string, number>();
  for (const n of notes) noteCounts.set(n.code, (noteCounts.get(n.code) ?? 0) + (n.count ?? 1));
  const out: Record<string, unknown> = {
    version,
    checks: previewChecks(errors.length, warnings.length, opts.checks),
    build:
      est.estimatedChunks <= 1
        ? "one slab for the whole map (every level), pasted once"
        : `too large for one slab: split into about ${est.estimatedChunks} chunks`,
    totalAssets: est.totalAssets,
    estimatedChunks: est.estimatedChunks,
    perLevel: est.perLevel,
    errors: errors.slice(0, PREVIEW_CAPS.error).map(toProblem),
    warnings: warnings.slice(0, PREVIEW_CAPS.warning).map(toProblem),
  };
  if (errors.length > PREVIEW_CAPS.error) out["moreErrors"] = errors.length - PREVIEW_CAPS.error;
  if (warnings.length > PREVIEW_CAPS.warning) out["moreWarnings"] = warnings.length - PREVIEW_CAPS.warning;
  if (repaired.length > 0) {
    out["repairedAutomatically"] = repaired.slice(0, PREVIEW_CAPS.repaired).map((d) => d.repaired);
    if (repaired.length > PREVIEW_CAPS.repaired)
      out["moreRepaired"] = repaired.length - PREVIEW_CAPS.repaired;
  }
  const custom = customPieceLines(est.customPieces ?? []);
  if (custom.lines.length > 0) {
    out["customPieces"] = custom.lines;
    if (custom.cut > 0) out["moreCustomPieces"] = custom.cut;
    if (opts.piecesRoute === true) out["customPiecesNote"] = CUSTOM_PIECES_NOTE;
  }
  if (noteCounts.size > 0) out["notes"] = Object.fromEntries([...noteCounts.entries()].sort());
  return JSON.stringify(out);
}

/** Caps for the custom-piece lines: groups shown, and ids named per group. */
export const CUSTOM_PIECE_CAPS = { groups: 12, ids: 6 } as const;

/**
 * One line per group of custom features that became the same thing (hint, asset, cells, facing), the ones that matched
 * nothing first: what the model needs to judge the piece without placing probes (name, size as placed, cells, the side
 * its front faces). `cut`: the groups past the cap.
 */
export function customPieceLines(reports: readonly CustomPieceReport[]): { lines: string[]; cut: number } {
  const groups = new Map<string, { r: CustomPieceReport; ids: string[] }>();
  for (const r of reports) {
    const a = r.asset;
    const key = a
      ? `${r.hint}|${a.name}|${a.covers.join("x")}|${a.faces}`
      : `${r.hint}|-|${r.nearestWrongSize ?? ""}`;
    const g = groups.get(key) ?? { r, ids: [] };
    g.ids.push(r.elementId);
    groups.set(key, g);
  }
  const ordered = [...groups.values()].sort(
    (p, q) => Number(p.r.asset !== undefined) - Number(q.r.asset !== undefined),
  );
  const lines = ordered.slice(0, CUSTOM_PIECE_CAPS.groups).map(({ r, ids }) => {
    const shown = ids.slice(0, CUSTOM_PIECE_CAPS.ids).join(", ");
    const more = ids.length > CUSTOM_PIECE_CAPS.ids ? ` +${ids.length - CUSTOM_PIECE_CAPS.ids}` : "";
    const head = `"${r.hint}"${ids.length > 1 ? ` ×${ids.length}` : ""} (${shown}${more})`;
    const a = r.asset;
    if (!a)
      return `${head}: matched nothing, so nothing was placed${r.nearestWrongSize !== undefined ? ` (the nearest name, "${r.nearestWrongSize}", is the wrong size for the feature's size)` : ""}; try another hint or a feature type`;
    const front = a.frontMeasured
      ? `its front faces ${a.faces}`
      : `its +z side faces ${a.faces} (its real front is not measured: check it in 3D if it matters)`;
    return `${head} → "${a.name}": ${a.size.we} W-E × ${a.size.ns} N-S × ${a.size.tall} tall as placed, covering ${a.covers[0]}×${a.covers[1]} cells; ${front}`;
  });
  return { lines, cut: Math.max(0, ordered.length - CUSTOM_PIECE_CAPS.groups) };
}
