/**
 * write_assembly (generator 8; tools-1.14.0 on): write a new assembly whole, or change one (parts replaced, edits by part
 * id), and commit a plan version, as edit_plan does (the same gate: structural errors refuse, findings are reported).
 *
 * Pieces: each key's id (or an 8+ hex prefix) is looked up in the user's piece index (ToolContext.pieces); without one,
 * among the pieces the bundled palettes name (their committed measures). The snapshot is stored once in MapPlan.pieces;
 * the kit facts of every committed kit a used piece belongs to go into MapPlan.kits (only the fits and surfaces of the
 * pieces the plan's assemblies use), with the snapshots of their joint pieces; pieces nothing needs any more are dropped.
 *
 * The result's first block (02-contract-text §3.7): the ASSEMBLY header (pieces, tiles and props, measured size in
 * tiles and feet), meant, the changes the expansion made (spans fitted to a module, steps), the tiles moved to the
 * game's grid and the placements whose origin moved, up to 8 findings of the build at the assembly's placements, and
 * "Not placed yet" when nothing places it; then edit_plan's applied content.
 */
import type { PaletteCatalog } from "../../contracts/compiler";
import type { Assembly, AssemblyPart, AssemblyPiece, KitSnapshot, MapPlan } from "../../contracts/plan";
import { expandAssembly, libraryOf, placementOrigin, expansionHoldsTile, type Placed } from "../../arrange";
import { editAssembly } from "../../ops/assemblies";
import { gateApplied } from "../../ops/gate";
import { kitOf, measuredKit } from "../../palette/kits";
import { JOINT_SHAPES } from "../../palette/measured";
import { measuredShape } from "../../palette/pieceShape";
import { generatorProfile } from "../../plan/generator";
import { planGate } from "../../plan/gate";
import { cloneJson } from "../../util/canonical";
import { turnedHalfExtents } from "../../util/turn";
import { checkAssemblyOnProbes, SCALE_SHARE, STOPPED_CODE } from "../assemblyCheck";
import { validateToolInput, type ReportError } from "../inputs";
import { fromOpError, fromPlanIssue } from "../report";
import type { PlanChangeReport, ToolOutcome, ToolResultContent } from "../tools";
import { appliedContent, dedupeIssues } from "./applied";
import type { ToolRunCtx } from "./context";
import type { AgentToolContext } from "./ports";
import { fail, noPlan } from "./results";

const TOOL = "write_assembly";

/** At most this many findings follow the header (§3.7). */
const FINDINGS_SHOWN = 8;

/** Tiles to feet (1 tile = 5 ft). */
const FEET = 5;

/** A measured size off `meant` by more than this share is "off" (the scale check's, agent/assemblyCheck.ts). */
const MEANT_SHARE = SCALE_SHARE;

const ID_HINT = "use an id as find_pieces shows it (its first column: 8 or more hex digits)";

export async function runWriteAssembly(
  r: ToolRunCtx,
  ctx: AgentToolContext,
  input: unknown,
): Promise<ToolOutcome> {
  const v = validateToolInput(TOOL, input);
  if (!v.ok) return fail(TOOL, ctx.head, v.errors);
  if (ctx.plan === null) return noPlan(TOOL, "call create_plan first; assemblies are placed on its levels");
  const q = v.value;
  if (q.baseVersion !== ctx.head)
    return fail(TOOL, ctx.head, [
      {
        code: "stale_version",
        msg: `baseVersion is ${q.baseVersion} but the current plan is v${ctx.head}`,
        hint: `use baseVersion ${ctx.head}`,
      },
    ]);
  const plan = ctx.plan;
  if (!generatorProfile(plan).assemblies)
    return fail(TOOL, ctx.head, [
      {
        code: "not_applicable",
        msg: `this plan is generator ${plan.generator}; assemblies are built from generator 8`,
        hint: "build with the plan's words, or start a new plan",
      },
    ]);
  const existing = (plan.assemblies ?? []).find((a) => a.id === q.id);
  const errors: ReportError[] = [];

  // the piece table: keys to full ids, snapshots looked up once
  const keys = new Map(Object.entries(existing?.pieces ?? {}));
  const found: Record<string, AssemblyPiece> = {};
  const removed: string[] = [];
  (q.pieces ?? []).forEach((p, i) => {
    if (p.id === "") {
      keys.delete(p.key);
      removed.push(p.key);
      return;
    }
    const snap = snapshotOf(ctx, p.id);
    if (snap === null) {
      errors.push({
        code: "piece_unknown",
        path: `/pieces/${i}/id`,
        msg: `no one piece has the id "${p.id}"`,
        hint: ID_HINT,
      });
      return;
    }
    keys.set(p.key, snap.id);
    found[snap.id] = snap;
  });

  let parts: AssemblyPart[] | undefined = q.parts ?? existing?.parts;
  const name = q.name ?? existing?.name;
  if (parts === undefined)
    errors.push({
      code: "invalid_value",
      path: "/parts",
      msg: `assembly "${q.id}" is new: give its parts`,
      hint: "write the whole design in parts",
    });
  if (name === undefined)
    errors.push({
      code: "invalid_value",
      path: "/name",
      msg: `assembly "${q.id}" is new: give its name`,
      hint: "a name of 60 characters or fewer",
    });
  if (errors.length > 0 || parts === undefined || name === undefined) return fail(TOOL, ctx.head, errors);
  const table: Record<string, string> = Object.fromEntries(keys);

  // edits on a copy (ops/assemblies.ts, as edit_plan's edit_assembly)
  if (q.edits !== undefined) {
    const scratch: MapPlan = {
      ...plan,
      assemblies: [{ id: q.id, name, pieces: table, parts: cloneJson(parts) }],
    };
    editAssembly(scratch, q.id, q.edits, {
      err: (code, path, message, hint) => {
        const e: ReportError = { code, path, msg: message };
        if (hint !== undefined) e.hint = hint;
        errors.push(e);
      },
      changed: () => undefined,
    });
    if (errors.length > 0) return fail(TOOL, ctx.head, errors);
    parts = scratch.assemblies?.[0]?.parts ?? parts;
  }
  const named = keysNamed(parts);
  for (const key of removed)
    if (named.has(key))
      errors.push({
        code: "invalid_value",
        path: "/pieces",
        msg: `piece key "${key}" is still named by a part`,
        hint: "remove it from the parts first",
      });
  if (errors.length > 0) return fail(TOOL, ctx.head, errors);

  const assembly: Assembly = {
    id: q.id,
    name,
    pieces: table,
    parts,
    ...((q.meant ?? existing?.meant) ? { meant: q.meant ?? existing?.meant ?? {} } : {}),
    ...((q.decks ?? existing?.decks) ? { decks: q.decks ?? existing?.decks ?? [] } : {}),
    ...((q.ways ?? existing?.ways) ? { ways: q.ways ?? existing?.ways ?? [] } : {}),
    ...((q.notes ?? existing?.notes) ? { notes: q.notes ?? existing?.notes ?? "" } : {}),
  };
  const designs = [...(plan.assemblies ?? []).filter((a) => a.id !== q.id), assembly];
  const stored = storedPieces(ctx, plan, designs, found);
  const draft: MapPlan = { ...plan, pieces: stored.pieces };
  if (Object.keys(stored.kits).length > 0) draft.kits = stored.kits;
  else delete draft.kits;

  const result = gateApplied(
    r.ports.applyOps(draft, [{ op: "set_assembly", value: assembly }], ctx.palettes),
    (p) => r.issuesOf(p, ctx),
  );
  if (!result.ok) {
    const out = [
      ...result.opErrors.map(fromOpError),
      ...result.issues.filter((i) => i.severity === "error").map((i) => fromPlanIssue(i)),
    ];
    if (out.length === 0) out.push({ code: "invalid_value", msg: "the assembly was rejected" });
    return fail(TOOL, ctx.head, out);
  }
  const version = ctx.nextVersion ?? ctx.head + 1;
  const head = await header(ctx, result.plan, assembly, version);
  const split = planGate(result.issues, "edit");
  const report: PlanChangeReport = {
    status: "applied",
    version,
    added: result.changed.added,
    updated: result.changed.updated,
    removed: result.changed.removed,
  };
  const content: ToolResultContent[] = [
    { type: "text", text: head },
    ...appliedContent(r, {
      palettes: ctx.palettes,
      report,
      checks: dedupeIssues(split.checks),
      before: plan,
      after: result.plan,
      dirtyLevels: result.dirtyLevels,
      brief: ctx.brief,
    }),
  ];
  const summary = `${existing ? "Changed" : "Built"} ${name}`.slice(0, 80);
  return {
    ok: true,
    content,
    newPlan: {
      plan: result.plan,
      summary,
      changes: [summary],
      cause: "ops",
      ops: [{ op: "set_assembly", value: assembly }],
    },
  };
}

/**
 * The piece keys the parts name (a piece part's piece, an along's piece and slope, a sweep's piece and floors, a
 * revolve's piece, cap and band, a loft's piece, corner, top and band), at any depth.
 */
function keysNamed(parts: readonly AssemblyPart[]): Set<string> {
  const out = new Set<string>();
  const walk = (ps: readonly AssemblyPart[]): void => {
    for (const p of ps) {
      if ("piece" in p) for (const k of [p.piece].flat()) out.add(k);
      if ("op" in p && p.op === "along" && p.slope !== undefined) out.add(p.slope);
      if ("op" in p && p.op === "sweep") for (const f of p.floors ?? []) out.add(f.piece);
      if ("op" in p && p.op === "revolve") for (const k of [p.cap, p.band]) if (k !== undefined) out.add(k);
      if ("op" in p && p.op === "loft")
        for (const k of [p.corner, p.top, p.band]) if (k !== undefined) out.add(k);
      if ("parts" in p) walk(p.parts);
    }
  };
  walk(parts);
  return out;
}

/** A piece by id or prefix: the user's piece index, else the pieces the bundled palettes name. */
function snapshotOf(ctx: AgentToolContext, idOrPrefix: string): AssemblyPiece | null {
  const id = idOrPrefix.toLowerCase();
  if (ctx.pieces) return ctx.pieces.snapshot(id);
  return paletteSnapshot(ctx.palettes, id);
}

/**
 * A piece the palettes name, by its id or an 8+ hex prefix unique among them, as a snapshot: its collider from the
 * palette, its measured visible box, ends and kit from the committed tables when measured.
 */
export function paletteSnapshot(palettes: PaletteCatalog, idOrPrefix: string): AssemblyPiece | null {
  const id = idOrPrefix.toLowerCase();
  if (id.length < 8) return null;
  const hits = new Map<
    string,
    {
      name: string;
      geom: {
        size: { x: number; y: number; z: number };
        originAt: "minCorner" | "center" | "other";
        boundsCenter: { x: number; y: number; z: number };
      };
    }
  >();
  for (const p of Object.values(palettes.palettes))
    for (const role of Object.values(p.roles))
      for (const v of role.variants) {
        const asset = v.asset.toLowerCase();
        if (asset.startsWith(id) && !hits.has(asset))
          hits.set(asset, { name: v.name ?? asset, geom: v.geom });
      }
  if (hits.size !== 1) return null;
  const [[asset, v] = ["", undefined]] = [...hits.entries()];
  if (v === undefined) return null;
  const g = v.geom;
  const m = measuredShape(asset, g);
  const kit = kitOf(asset);
  return {
    id: asset,
    name: v.name,
    kind: g.originAt === "minCorner" ? "tile" : "prop",
    size: { ...g.size },
    originAt: g.originAt,
    boundsCenter: { ...g.boundsCenter },
    ...(m
      ? {
          visible: {
            min: { x: m.visible[0], y: m.visible[1], z: m.visible[2] },
            max: { x: m.visible[3], y: m.visible[4], z: m.visible[5] },
          },
          ends: {
            N: { lo: m.ends.N[0], hi: m.ends.N[1], across: [m.ends.N[2], m.ends.N[3]] },
            E: { lo: m.ends.E[0], hi: m.ends.E[1], across: [m.ends.E[2], m.ends.E[3]] },
            S: { lo: m.ends.S[0], hi: m.ends.S[1], across: [m.ends.S[2], m.ends.S[3]] },
            W: { lo: m.ends.W[0], hi: m.ends.W[1], across: [m.ends.W[2], m.ends.W[3]] },
            ...(m.slope !== undefined ? { slope: m.slope } : {}),
          },
        }
      : {}),
    ...(kit !== undefined ? { kit } : {}),
    ...(m ? { like: [m.shape, ...(m.colour ? [m.colour.split("/")[0] ?? ""] : [])] } : {}),
  };
}

/**
 * The plan's pieces and kits after a write: the snapshot of every piece an assembly names (kept from the plan, or new),
 * and for each committed kit a used piece belongs to, its module, its surfaces and fits among the used pieces, and the
 * snapshots of those fits' joint pieces. Nothing else is kept.
 */
function storedPieces(
  ctx: AgentToolContext,
  plan: MapPlan,
  designs: readonly Assembly[],
  found: Readonly<Record<string, AssemblyPiece>>,
): { pieces: Record<string, AssemblyPiece>; kits: Record<string, KitSnapshot> } {
  const known = { ...(plan.pieces ?? {}), ...found };
  const used = new Set(designs.flatMap((a) => Object.values(a.pieces)));
  const pieces: Record<string, AssemblyPiece> = {};
  for (const id of used) {
    const s = known[id];
    if (s) pieces[id] = s;
  }
  const kits: Record<string, KitSnapshot> = {};
  for (const id of used) {
    const name = pieces[id]?.kit;
    if (name === undefined || kits[name] !== undefined) continue;
    const k = measuredKit(name);
    if (!k) continue;
    const surfaces: KitSnapshot["surfaces"] = {};
    const joints: KitSnapshot["joints"] = {};
    for (const shape of JOINT_SHAPES) {
      const own = k.surfaces[shape].filter((s) => used.has(s));
      if (own.length > 0) surfaces[shape] = own;
      const fits = k.joints[shape]
        .filter((f) => used.has(f.on))
        .map((f) => ({
          piece: f.piece,
          on: f.on,
          turn: f.turn,
          offset: f.offset,
          gap: f.gap,
          sunk: f.sunk,
          ...(f.end !== undefined ? { end: f.end } : {}),
          ...(f.meets !== undefined
            ? { meets: Object.fromEntries(Object.entries(f.meets).map(([s, ids]) => [s, [...ids]])) }
            : {}),
        }));
      if (fits.length > 0) joints[shape] = fits;
    }
    if (Object.keys(surfaces).length === 0) continue;
    kits[name] = {
      module: {
        heights: [...k.module.heights],
        widths: [...k.module.widths],
        ...(k.module.rises.length > 0 ? { rises: [...k.module.rises] } : {}),
      },
      ...(k.low ? { low: true } : {}),
      ...(k.leaf ? { leaf: true } : {}),
      surfaces,
      joints,
    };
    for (const fits of Object.values(joints))
      for (const f of fits) {
        if (pieces[f.piece]) continue;
        const s = known[f.piece] ?? snapshotOf(ctx, f.piece);
        if (s) pieces[f.piece] = s;
      }
  }
  return { pieces, kits };
}

const n2 = (v: number): string => String(Math.round(v * 100) / 100);

/** The box round pieces' colliders, tiles: west-east, north-south, tall. */
function sizeOf(pieces: readonly Placed[]): { we: number; ns: number; tall: number } {
  if (pieces.length === 0) return { we: 0, ns: 0, tall: 0 };
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of pieces) {
    const s = p.piece.variant.geom.size;
    const h = turnedHalfExtents(s.x, s.z, p.yaw);
    const box: Array<[number, number]> = [
      [p.x - h.x, p.x + h.x],
      [p.y, p.y + s.y],
      [p.z - h.z, p.z + h.z],
    ];
    box.forEach(([a, b], k) => {
      lo[k] = Math.min(lo[k] ?? a, a);
      hi[k] = Math.max(hi[k] ?? b, b);
    });
  }
  const span = (k: number): number => Math.round(((hi[k] ?? 0) - (lo[k] ?? 0)) * 100) / 100;
  return { we: span(0), ns: span(2), tall: span(1) };
}

/** The first block of the result (02-contract-text §3.7). */
async function header(ctx: AgentToolContext, plan: MapPlan, a: Assembly, version: number): Promise<string> {
  const exp = expandAssembly(a.id, libraryOf(plan));
  const tiles = exp.pieces.filter((p) => p.piece.measures.kind === "tile").length;
  const props = exp.pieces.length - tiles;
  const placements = plan.levels.flatMap((l) => (l.stamps ?? []).filter((s) => s.assembly === a.id));
  // its checks: on the real meshes in the app's scene worker, else (none there, not every piece read from the game, or
  // it failed) on measured ends here; a Stop is not a failure: it ends the call
  const meshes = ctx.checkAssembly
    ? await ctx.checkAssembly(plan, a.id).catch((err: unknown) => {
        if ((err as { code?: unknown } | null)?.code === STOPPED_CODE) throw err;
        return null;
      })
    : null;
  const report = meshes ?? checkAssemblyOnProbes(plan, a.id);
  // (one measure of one thing: the size the checks and the close-up's panel give)
  const size = report?.size ?? sizeOf(exp.pieces);
  const on =
    report === null ? "." : `; checked on ${report.measuredOn === "meshes" ? "meshes" : "measured ends"}.`;
  const lines: string[] = [];
  lines.push(
    `ASSEMBLY ${a.id} "${a.name}" v${version}: ${exp.pieces.length} pieces (${tiles} tiles, ${props} props), ${n2(size.we)} × ${n2(size.ns)} × ${n2(size.tall)} tiles (${n2(size.we * FEET)} × ${n2(size.ns * FEET)} × ${n2(size.tall * FEET)} ft)${on}`,
  );
  if (a.meant) {
    const axes = (["we", "ns", "tall"] as const).filter((k) => a.meant?.[k] !== undefined);
    const off = axes.flatMap((k) => {
      const want = a.meant?.[k] ?? 0;
      const share = want > 0 ? size[k] / want - 1 : 0;
      return Math.abs(share) > MEANT_SHARE
        ? [`${k} ${share > 0 ? "+" : ""}${Math.round(share * 100)} %`]
        : [];
    });
    const meant = axes.map((k) => `${k} ${n2(a.meant?.[k] ?? 0)}`).join(", ");
    lines.push(`meant ${meant}: ${off.length === 0 ? "within" : `off by ${off.join(", ")}`}`);
  }
  for (const note of exp.notes) lines.push(note);
  const moved = exp.moves.reduce((s, m) => s + m.tiles, 0);
  const largest = exp.moves.reduce<{ d: number; part: string } | null>((best, m) => {
    const d = Math.hypot(m.by[0], m.by[1], m.by[2]);
    return !best || d > best.d ? { d, part: m.part } : best;
  }, null);
  const holds = expansionHoldsTile(exp);
  const origins = placements.flatMap((s) => {
    const [dx, dz] = s.shift ?? [0, 0];
    const o = placementOrigin([s.at[0] + 0.5 + dx, 0, -(s.at[1] + 0.5 - dz)], holds);
    return o.moved
      ? [`; placement ${s.id} moved ${n2(o.moved[0])}, ${n2(o.moved[1])}, ${n2(o.moved[2])} to the grid`]
      : [];
  });
  if (moved > 0 || origins.length > 0)
    lines.push(
      `Tiles moved to the game's grid: ${moved}${largest ? ` (largest ${n2(largest.d)} at ${largest.part})` : ""}${origins.join("")}.`,
    );
  for (const p of report?.people ?? []) lines.push(`People: ${p}`);
  // (a finding on the whole design, as scale is, is at the design)
  for (const f of (report?.findings ?? []).slice(0, FINDINGS_SHOWN))
    lines.push(
      `- ${f.code} at ${f.part === "" ? a.id : f.part} (${n2(f.at[0])}, ${n2(f.at[1])}, ${n2(f.at[2])}): ${f.text}`,
    );
  if (placements.length === 0)
    lines.push(`Not placed yet: add an element of kind "stamp" with assembly: "${a.id}".`);
  return lines.join("\n");
}
