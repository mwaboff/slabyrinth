/**
 * `--overlaps` (and `--hotspots n`): the overlap report of a render (scene3d checks/overlap/): which pieces no view
 * shows, which overlap and how, and the ranked hotspots; its record for index.json, its short summary, and with
 * `--hotspots n` one framed two-panel picture per top-n hotspot (n at most MAX_HOTSPOT_PICTURES).
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  encodePng,
  frameHotspots,
  hotspotLine,
  hotspotPicture,
  overlapReport,
  overlapSummary,
  planFacts,
  type ObjectPlan,
  type OverlapReport,
  type Scene,
} from "@slabyrinth/scene3d";
import { maxOf, type ResolvedPlan } from "@slabyrinth/core";
import { UsageError, flag, has, type Args } from "./args";

/** At most this many hotspot pictures per render (the view tool sends at most 6 pictures a message). */
export const MAX_HOTSPOT_PICTURES = 6;
/** Hotspots kept in index.json per render. */
const RECORD_HOTSPOTS = 20;

export interface OverlapOptionsCli {
  pictures: number;
  density: number;
  pixelsPerTile: number | undefined;
}

/** `--overlaps`, `--hotspots n`, `--overlap-density 1|2`, `--overlap-ppt n` (null: no overlap report asked for). */
export function overlapOptions(a: Args): OverlapOptionsCli | null {
  const hs = flag(a, "hotspots");
  const den = flag(a, "overlap-density");
  const ppt = flag(a, "overlap-ppt");
  if (!has(a, "overlaps") && hs === undefined) {
    if (den !== undefined || ppt !== undefined)
      throw new UsageError("--overlap-density/--overlap-ppt go with --overlaps");
    return null;
  }
  const pictures = hs === undefined ? 0 : Number(hs);
  if (!Number.isInteger(pictures) || pictures < 0 || pictures > MAX_HOTSPOT_PICTURES)
    throw new UsageError(`--hotspots: a whole number from 0 to ${String(MAX_HOTSPOT_PICTURES)}`);
  const density = den === undefined ? 1 : Number(den);
  if (density !== 1 && density !== 2) throw new UsageError("--overlap-density: 1 or 2");
  const pixelsPerTile = ppt === undefined ? undefined : Number(ppt);
  if (pixelsPerTile !== undefined && !(pixelsPerTile >= 2 && pixelsPerTile <= 32))
    throw new UsageError("--overlap-ppt: 2 to 32 pixels per tile");
  return { pictures, density, pixelsPerTile };
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** The overlap report as index.json keeps it (pieces by name and element, not by scene index). */
export interface OverlapRecord {
  summary: string;
  pieces: number;
  counted: number;
  never: number;
  barely: number;
  neverShare: number;
  overlappedWaste: number;
  pairs: OverlapReport["pairs"];
  verdicts: OverlapReport["verdicts"];
  byKind: OverlapReport["byKind"];
  byElement: OverlapReport["byElement"];
  views: OverlapReport["visibility"]["views"];
  hotspots: Array<{
    rank: number;
    score: number;
    line: string;
    level: string;
    element: string;
    part: string;
    tiles: { x0: number; x1: number; y0: number; y1: number } | null;
    box: { min: [number, number, number]; max: [number, number, number] };
    counts: { waste: number; overlappedWaste: number; collision: number; flicker: number };
    kinds: Array<{ kind: string; never: number }>;
    camera?: { eye: [number, number, number]; target: [number, number, number] };
    picture?: string;
  }>;
  worstPairs: Array<{
    a: { name: string; element: string | null };
    b: { name: string; element: string | null };
    relation: string;
    depth: number;
    meshDepth?: number;
    coplanar: string | null;
  }>;
  ms: OverlapReport["ms"];
}

/** Runs the report over a render, draws the asked hotspot pictures into `folder`, and returns its record. */
export function overlapScene(
  scene: Scene,
  resolved: ResolvedPlan | null,
  objects: readonly ObjectPlan[],
  o: OverlapOptionsCli & {
    folder: string;
    rel: string;
    size: { width: number; height: number };
  },
): { record: OverlapRecord; report: OverlapReport } {
  const bodies = resolved ? planFacts(resolved, scene, { objects }).bodies : undefined;
  const report = overlapReport(scene, {
    now: () => performance.now(),
    density: o.density,
    ...(o.pixelsPerTile !== undefined ? { pixelsPerTile: o.pixelsPerTile } : {}),
    ...(bodies ? { bodies } : {}),
  });
  // every hotspot the summary names gets a camera; pictures for the first `pictures`
  const panel = {
    width: Math.round(o.size.width / 2),
    height: Math.round(o.size.height / 2),
    projection: "ortho" as const,
  };
  frameHotspots(scene, report, Math.max(5, o.pictures), panel);
  const pictureOf = new Map<number, string>();
  for (const h of report.hotspots.slice(0, o.pictures)) {
    const pic = hotspotPicture(scene, h);
    if (!pic) continue;
    const file = `hotspot-${String(h.rank)}.png`;
    writeFileSync(join(o.folder, file), encodePng(pic));
    pictureOf.set(h.rank, o.rel ? `${o.rel}/${file}` : file);
  }
  const v3 = (p: { x: number; y: number; z: number }): [number, number, number] => [
    r3(p.x),
    r3(p.y),
    r3(p.z),
  ];
  const inst = (i: number): { name: string; element: string | null } => {
    const s = scene.instances[i];
    return { name: s?.name ?? "?", element: s?.elementId ?? null };
  };
  const record: OverlapRecord = {
    summary: overlapSummary(report),
    pieces: report.pieces,
    counted: report.counted,
    never: report.never,
    barely: report.barely,
    neverShare: r3(report.neverShare),
    overlappedWaste: report.overlappedWaste,
    pairs: report.pairs,
    verdicts: report.verdicts,
    byKind: report.byKind,
    byElement: report.byElement.slice(0, 20),
    views: report.visibility.views,
    hotspots: report.hotspots.slice(0, RECORD_HOTSPOTS).map((h) => {
      const pic = pictureOf.get(h.rank);
      return {
        rank: h.rank,
        score: h.score,
        line: hotspotLine(h),
        level: h.level,
        element: h.element,
        part: h.part,
        tiles: h.tiles,
        box: { min: v3(h.box.min), max: v3(h.box.max) },
        counts: h.counts,
        kinds: h.kinds,
        ...(h.camera ? { camera: { eye: v3(h.camera.eye), target: v3(h.camera.target) } } : {}),
        ...(pic ? { picture: pic } : {}),
      };
    }),
    worstPairs: report.worstPairs.slice(0, 50).map((p) => ({
      a: inst(p.a),
      b: inst(p.b),
      relation: p.relation,
      depth: r3(p.depth),
      ...(p.meshDepth !== undefined ? { meshDepth: r3(p.meshDepth) } : {}),
      coplanar: p.coplanar,
    })),
    ms: report.ms,
  };
  return { record, report };
}

const pad = (s: string, n: number): string => (s.length >= n ? s : s + " ".repeat(n - s.length));

/** The batch table: one row per render. */
export function overlapTable(rows: ReadonlyArray<{ name: string; o: OverlapRecord }>): string {
  const w = Math.max(10, maxOf(rows.map((r) => r.name.length + 2)));
  const head = [
    "pieces",
    "never",
    "share",
    "barely",
    "same-el",
    "same-obj",
    "cross",
    "coplanar",
    "box-only",
    "ms",
  ];
  const out = [pad("render", w) + head.map((h) => pad(h, 10)).join("")];
  for (const { name, o } of rows) {
    const r = o.pairs.byRelation;
    out.push(
      pad(name, w) +
        [
          o.counted,
          o.never,
          `${(o.neverShare * 100).toFixed(1)}%`,
          o.barely,
          r["same-element"],
          r["same-object"],
          r["cross-element"],
          o.pairs.coplanar,
          `${String(o.pairs.boxOnly)}/${String(o.pairs.measured)}`,
          o.ms.total,
        ]
          .map((v) => pad(String(v), 10))
          .join(""),
    );
  }
  return out.join("\n");
}
