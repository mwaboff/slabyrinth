/**
 * The overlap report: what each overlapping piece is doing, combining visibility (visibility.ts) and overlap
 * (pairs.ts), and a short ranked list of places worth a look.
 *
 * Verdicts:
 *   - waste: a piece no view shows, or one barely shown (spend nobody sees); counted whether or not it overlaps, and
 *     split by whether it overlaps another piece;
 *   - working: an overlapping pair whose pieces both show (a hull's tuck, a curved bow: the overlap makes a shape),
 *     deliberate (one element or object) or sunk (a piece set into another element's ground, floor or mass: pairs.ts
 *     `setInto`);
 *   - flicker: a pair sharing a face plane where at least one shows (the game flickers between them);
 *   - collision: two different plan elements claiming the same space where neither is the mass the other is set into
 *     (furniture through a wall, two buildings' roofs crossing), ranked by `collisionSeverity`.
 *
 * Hotspots: the findings grouped by level and owning element (its object), an owner wider than one and a half
 * HOTSPOT.bin split into squares of HOTSPOT.bin tiles (a pair goes with its less seen piece), ranked by
 * HOTSPOT weights (wasted pieces and collisions first). The summary text is bounded by construction: two total lines
 * and at most `SUMMARY.hotspots` hotspot lines, each cut to `SUMMARY.lineChars` characters, so its size does not grow
 * with the map (about 300 tokens at most).
 */
import { maxOf, minOf } from "@slabyrinth/core";
import { objectOf } from "@slabyrinth/core/objects";
import { boxShot } from "../../shots/request";
import type { ShotSize } from "../../shots/presets";
import { emptyBox, growBox } from "../../geom/box";
import type { Box3, Scene, SceneInstance, ShotSpec, Vec3 } from "../../types/index";
import type { PlanFacts } from "../plan";
import { SceneSpace } from "../space";
import { boxOnly, findOverlaps, interpenetrates, type OverlapPair, type PairRelation } from "./pairs";
import { counted, measureVisibility, type VisibilityOptions, type VisibilityReport } from "./visibility";

export const HOTSPOT = {
  /** Side of the plan square findings are grouped in (tiles): a place one framed picture still reads at 512 pixels. */
  bin: 16,
  /**
   * Rank weights: a wasted piece 1; a collision by its severity (0..1: depth into the smaller piece times how well it
   * is seen), so one seen crossing through half a piece weighs 2.5 and a shallow or hidden touch next to nothing;
   * flicker pairs come many to a seam, so each weighs a quarter.
   */
  waste: 1,
  collision: 5,
  flicker: 0.25,
} as const;

export const SUMMARY = {
  hotspots: 5,
  lineChars: 200,
  /** Kinds named on the waste line. */
  kinds: 3,
} as const;

/** The kind of a piece for the totals: its placement role, its class, and whether it is an object's own body. */
export function pieceKind(inst: SceneInstance, bodies?: ReadonlySet<string>): string {
  const body = inst.elementId !== null && (bodies?.has(inst.elementId) ?? false);
  return `${inst.role ?? "-"}:${inst.colourClass}${body ? ":body" : ""}`;
}

export interface KindTotal {
  kind: string;
  pieces: number;
  never: number;
  barely: number;
}

export interface Hotspot {
  rank: number;
  score: number;
  level: string;
  levelIndex: number;
  /** The owning object or element (the plan's own id) and its most common part (element id). */
  element: string;
  part: string;
  /** Plan cells the findings' pieces came from (min and max x, y), or null when none carries a cell. */
  tiles: { x0: number; x1: number; y0: number; y1: number } | null;
  /** World box of the findings. */
  box: Box3;
  counts: { waste: number; overlappedWaste: number; collision: number; flicker: number };
  /** The kinds most wasted here. */
  kinds: Array<{ kind: string; never: number }>;
  /** Pieces of the findings (scene indexes): the wasted ones and those of the bad pairs. */
  waste: number[];
  marked: number[];
  /** A camera that frames it (set for the ranked ones asked for). */
  camera?: { eye: Vec3; target: Vec3; shot: ShotSpec };
}

export interface OverlapReport {
  pieces: number;
  counted: number;
  visibility: VisibilityReport;
  never: number;
  barely: number;
  neverShare: number;
  /** Never or barely visible and overlapping another piece. */
  overlappedWaste: number;
  pairs: {
    total: number;
    candidates: number;
    byRelation: Record<PairRelation, number>;
    coplanar: number;
    /** Box pairs the meshes do not bear out (meshDepth below OVERLAP.meshMin), of those measured. */
    boxOnly: number;
    measured: number;
  };
  /**
   * Interpenetrating pairs by what they are (deliberate: one element or object; sunk: set into another element's
   * ground or mass; collision: neither), each with how many of them show (both pieces, or for a collision either);
   * `working`: every pair that is not a collision with both pieces seen. Waste: pieces never or barely seen. Flicker:
   * coplanar pairs where one shows.
   */
  verdicts: {
    deliberate: number;
    deliberateSeen: number;
    sunk: number;
    sunkSeen: number;
    working: number;
    collision: number;
    collisionSeen: number;
    waste: number;
    flicker: number;
  };
  byKind: KindTotal[];
  byElement: Array<{ element: string; pieces: number; never: number }>;
  hotspots: Hotspot[];
  /** The bad pairs (collision or flicker), worst first, at most 200 (the counts above are of all). */
  worstPairs: OverlapPair[];
  ms: { visibility: number; pairs: number; total: number };
}

export interface OverlapOptions extends VisibilityOptions {
  /** Object body element ids (default: the plan's): their pieces' kind says so. */
  bodies?: ReadonlySet<string>;
  /** What the build planned (null for a bare slab): which pieces are organic dressing, mounted, an object's body. */
  plan?: PlanFacts | null;
  /** Measure overlapping pairs on the meshes (default true). */
  meshes?: boolean;
  /** The space to read meshes in (default: one built here). */
  space?: SceneSpace;
}

/**
 * Two solid things of different plan elements claiming the same space where neither is the ground or mass the other
 * is set into (pairs.ts `setInto`): furniture through a wall, two buildings' roofs crossing.
 */
const isCollision = (p: OverlapPair): boolean =>
  p.relation === "cross-element" && p.support === null && interpenetrates(p);

/** Is the pair one piece set into the ground, floor or mass of another element (sinking by design)? */
const isSunk = (p: OverlapPair): boolean =>
  p.relation === "cross-element" && p.support !== null && interpenetrates(p);

/**
 * How bad a collision is, 0..1: how deep it goes (the share of the smaller piece's box inside the other) times how well
 * it is seen (the better seen piece's best share), so one seen, deep crossing outweighs many shallow or hidden touches.
 */
export function collisionSeverity(p: OverlapPair, vis: VisibilityReport): number {
  const seen = Math.max(vis.pieces[p.a]?.bestShare ?? 0, vis.pieces[p.b]?.bestShare ?? 0);
  return p.share * seen;
}

/** The overlap report of a scene. */
export function overlapReport(scene: Scene, o: OverlapOptions = {}): OverlapReport {
  const now = o.now ?? (() => 0);
  const t0 = now();
  const vis = measureVisibility(scene, o);
  const space = o.space ?? new SceneSpace(scene);
  const found = findOverlaps(scene, space, {
    ...(o.meshes === false ? { meshes: false } : {}),
    plan: o.plan ?? null,
    now,
  });
  const bodies = o.bodies ?? o.plan?.bodies;
  const pairs = found.pairs;
  const cls = (i: number): string => vis.pieces[i]?.cls ?? "visible";
  const shows = (i: number): boolean => cls(i) === "visible";
  const overlapped = new Uint8Array(scene.instances.length);
  const byRelation: Record<PairRelation, number> = {
    "same-element": 0,
    "same-object": 0,
    "cross-element": 0,
    unplanned: 0,
  };
  let coplanar = 0;
  let boxes = 0;
  let measured = 0;
  const verdicts: OverlapReport["verdicts"] = {
    deliberate: 0,
    deliberateSeen: 0,
    sunk: 0,
    sunkSeen: 0,
    working: 0,
    collision: 0,
    collisionSeen: 0,
    waste: 0,
    flicker: 0,
  };
  for (const p of pairs) {
    if (p.meshDepth !== undefined) measured++;
    if (boxOnly(p)) boxes++;
    if (interpenetrates(p)) {
      overlapped[p.a] = 1;
      overlapped[p.b] = 1;
      byRelation[p.relation]++;
      const both = shows(p.a) && shows(p.b);
      if (isCollision(p)) {
        verdicts.collision++;
        if (shows(p.a) || shows(p.b)) verdicts.collisionSeen++;
      } else {
        if (both) verdicts.working++;
        if (isSunk(p)) {
          verdicts.sunk++;
          if (both) verdicts.sunkSeen++;
        } else {
          verdicts.deliberate++;
          if (both) verdicts.deliberateSeen++;
        }
      }
    }
    if (p.coplanar !== null) {
      coplanar++;
      if (shows(p.a) || shows(p.b)) verdicts.flicker++;
    }
  }
  let overlappedWaste = 0;
  const kinds = new Map<string, KindTotal>();
  const elements = new Map<string, { element: string; pieces: number; never: number }>();
  scene.instances.forEach((inst, i) => {
    if (!counted(inst)) return;
    const c = cls(i);
    const k = pieceKind(inst, bodies);
    let kt = kinds.get(k);
    if (!kt) kinds.set(k, (kt = { kind: k, pieces: 0, never: 0, barely: 0 }));
    kt.pieces++;
    const el = objectOf(inst.elementId ?? undefined) ?? "(none)";
    let et = elements.get(el);
    if (!et) elements.set(el, (et = { element: el, pieces: 0, never: 0 }));
    et.pieces++;
    if (c === "never") {
      kt.never++;
      et.never++;
    }
    if (c === "barely") kt.barely++;
    if (c !== "visible" && overlapped[i] === 1) overlappedWaste++;
  });
  verdicts.waste = vis.counts.never + vis.counts.barely;
  const sev = (p: OverlapPair): number => (isCollision(p) ? collisionSeverity(p, vis) : 0);
  const worst = pairs
    .filter((p) => isCollision(p) || (p.coplanar !== null && (shows(p.a) || shows(p.b))))
    .sort(
      (p, q) =>
        Number(isCollision(q)) - Number(isCollision(p)) ||
        sev(q) - sev(p) ||
        q.depth - p.depth ||
        p.a - q.a ||
        p.b - q.b,
    );
  const report: OverlapReport = {
    pieces: scene.instances.length,
    counted: vis.counted,
    visibility: vis,
    never: vis.counts.never,
    barely: vis.counts.barely,
    neverShare: vis.counted > 0 ? vis.counts.never / vis.counted : 0,
    overlappedWaste,
    pairs: {
      total: pairs.length,
      candidates: found.candidates,
      byRelation,
      coplanar,
      boxOnly: boxes,
      measured,
    },
    verdicts,
    byKind: [...kinds.values()].sort(
      (a, b) => b.never - a.never || b.barely - a.barely || a.kind.localeCompare(b.kind),
    ),
    byElement: [...elements.values()].sort((a, b) => b.never - a.never || a.element.localeCompare(b.element)),
    hotspots: hotspotsOf(scene, vis, pairs, overlapped, bodies),
    worstPairs: worst.slice(0, 200),
    ms: { visibility: vis.ms, pairs: found.ms, total: 0 },
  };
  report.ms.total = Math.round(now() - t0);
  return report;
}

/** The findings grouped by level, owner and plan square, ranked (see the header). */
function hotspotsOf(
  scene: Scene,
  vis: VisibilityReport,
  pairs: readonly OverlapPair[],
  overlapped: Uint8Array,
  bodies?: ReadonlySet<string>,
): Hotspot[] {
  interface Acc {
    key: string;
    levelIndex: number;
    element: string;
    parts: Map<string, number>;
    box: Box3;
    cells: Array<readonly [number, number]>;
    waste: number[];
    marked: Set<number>;
    overlappedWaste: number;
    collision: number;
    /** The collisions' summed severity (collisionSeverity). */
    severity: number;
    flicker: number;
    kinds: Map<string, number>;
  }
  const accs = new Map<string, Acc>();
  // an owner no wider than a bin and a half on a level is one place whatever squares it straddles
  const ownerOf = (inst: SceneInstance): string =>
    `${String(inst.levelIndex)}|${objectOf(inst.elementId ?? undefined) ?? "(none)"}`;
  const extent = new Map<string, Box3>();
  for (const inst of scene.instances) {
    if (!counted(inst)) continue;
    const k = ownerOf(inst);
    let b = extent.get(k);
    if (!b) extent.set(k, (b = emptyBox()));
    growBox(b, inst.aabb);
  }
  const whole = (k: string): boolean => {
    const b = extent.get(k);
    return b !== undefined && Math.max(b.max.x - b.min.x, b.max.z - b.min.z) <= HOTSPOT.bin * 1.5;
  };
  const accOf = (inst: SceneInstance): Acc => {
    const cx = (inst.aabb.min.x + inst.aabb.max.x) / 2;
    const cz = (inst.aabb.min.z + inst.aabb.max.z) / 2;
    const element = objectOf(inst.elementId ?? undefined) ?? "(none)";
    const owner = ownerOf(inst);
    const key = whole(owner)
      ? owner
      : `${owner}|${String(Math.floor(cx / HOTSPOT.bin))},${String(Math.floor(cz / HOTSPOT.bin))}`;
    let a = accs.get(key);
    if (!a)
      accs.set(
        key,
        (a = {
          key,
          levelIndex: inst.levelIndex,
          element,
          parts: new Map(),
          box: emptyBox(),
          cells: [],
          waste: [],
          marked: new Set(),
          overlappedWaste: 0,
          collision: 0,
          severity: 0,
          flicker: 0,
          kinds: new Map(),
        }),
      );
    return a;
  };
  const touch = (a: Acc, inst: SceneInstance): void => {
    growBox(a.box, inst.aabb);
    if (inst.cell) a.cells.push(inst.cell);
    if (inst.elementId !== null) a.parts.set(inst.elementId, (a.parts.get(inst.elementId) ?? 0) + 1);
  };
  scene.instances.forEach((inst, i) => {
    if (!counted(inst)) return;
    const c = vis.pieces[i]?.cls;
    if (c !== "never" && c !== "barely") return;
    const a = accOf(inst);
    touch(a, inst);
    a.waste.push(i);
    if (overlapped[i] === 1) a.overlappedWaste++;
    if (c === "never") {
      const k = pieceKind(inst, bodies);
      a.kinds.set(k, (a.kinds.get(k) ?? 0) + 1);
    }
  });
  const shows = (i: number): boolean => vis.pieces[i]?.cls === "visible";
  for (const p of pairs) {
    const collision = isCollision(p);
    const flicker = p.coplanar !== null && (shows(p.a) || shows(p.b));
    if (!collision && !flicker) continue;
    const ia = scene.instances[p.a];
    const ib = scene.instances[p.b];
    if (!ia || !ib) continue;
    // the place of the pair is that of its less seen piece (a hidden plug goes with its own owner's waste)
    const a = accOf((vis.pieces[p.b]?.bestShare ?? 1) < (vis.pieces[p.a]?.bestShare ?? 1) ? ib : ia);
    touch(a, ia);
    touch(a, ib);
    a.marked.add(p.a);
    a.marked.add(p.b);
    if (collision) {
      a.collision++;
      a.severity += collisionSeverity(p, vis);
    }
    if (flicker) a.flicker++;
  }
  const score = (a: Acc): number =>
    HOTSPOT.waste * a.waste.length + HOTSPOT.collision * a.severity + HOTSPOT.flicker * a.flicker;
  return [...accs.values()]
    .filter((a) => score(a) > 0)
    .sort((p, q) => score(q) - score(p) || p.key.localeCompare(q.key))
    .map((a, k): Hotspot => {
      const part =
        [...a.parts.entries()].sort((p, q) => q[1] - p[1] || p[0].localeCompare(q[0]))[0]?.[0] ?? a.element;
      const xs = a.cells.map((c) => c[0]);
      const ys = a.cells.map((c) => c[1]);
      return {
        rank: k + 1,
        score: score(a),
        level: scene.levels[a.levelIndex]?.name ?? String(a.levelIndex),
        levelIndex: a.levelIndex,
        element: a.element,
        part,
        tiles: a.cells.length > 0 ? { x0: minOf(xs), x1: maxOf(xs), y0: minOf(ys), y1: maxOf(ys) } : null,
        box: a.box,
        counts: {
          waste: a.waste.length,
          overlappedWaste: a.overlappedWaste,
          collision: a.collision,
          flicker: a.flicker,
        },
        kinds: [...a.kinds.entries()]
          .sort((p, q) => q[1] - p[1] || p[0].localeCompare(q[0]))
          .slice(0, 3)
          .map(([kind, never]) => ({ kind, never })),
        waste: a.waste,
        marked: [...a.marked].sort((p, q) => p - q),
      };
    });
}

/** Frames the top `n` hotspots (the shot rules' framing of their box, levels above and roofs hidden). */
export function frameHotspots(scene: Scene, report: OverlapReport, n: number, size: ShotSize): void {
  report.hotspots.slice(0, n).forEach((h) => {
    const idx = h.marked.length > 0 ? [...h.marked, ...h.waste] : h.waste;
    // the levels above are hidden; roofs too, unless what the hotspot is about is on a roof (an attic deck)
    const onRoof = idx.some((i) => scene.instances[i]?.layer === "roof");
    const top = idx.reduce((m, i) => Math.max(m, scene.instances[i]?.levelIndex ?? 0), h.levelIndex);
    const shot = boxShot(
      scene,
      h.box,
      idx,
      {
        id: `hotspot-${String(h.rank)}`,
        rule: "hotspot",
        caption: hotspotLine(h),
        targets: [h.element],
        elevation: 45,
        minFrame: 6,
        maxLevelIndex: top,
        hideLayers: onRoof ? [] : ["roof"],
      },
      size,
    );
    h.camera = { eye: shot.camera.eye, target: shot.camera.target, shot };
  });
}

const r1 = (v: number): string => (Math.round(v * 10) / 10).toString();
const cut = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);

/** One hotspot in a line: where in the plan's words, what is there, and the camera. */
export function hotspotLine(h: Hotspot): string {
  const where = h.tiles
    ? `tiles ${String(h.tiles.x0)}-${String(h.tiles.x1)},${String(h.tiles.y0)}-${String(h.tiles.y1)}`
    : `at ${r1((h.box.min.x + h.box.max.x) / 2)},${r1((h.box.min.z + h.box.max.z) / 2)}`;
  const part = h.part !== h.element ? ` (${cut(h.part, 24)})` : "";
  const what = [
    h.counts.waste ? `${String(h.counts.waste)} unseen` : "",
    h.counts.collision ? `${String(h.counts.collision)} collide` : "",
    h.counts.flicker ? `${String(h.counts.flicker)} flicker` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const kind = h.kinds[0] ? ` mostly ${h.kinds[0].kind}` : "";
  const cam = h.camera
    ? `; eye ${r1(h.camera.eye.x)},${r1(h.camera.eye.y)},${r1(h.camera.eye.z)} at ${r1(h.camera.target.x)},${r1(h.camera.target.y)},${r1(h.camera.target.z)}`
    : "";
  return `#${String(h.rank)} ${cut(h.element, 24)}${part} on ${cut(h.level, 24)}, ${where}: ${what}${kind}${cam}`;
}

/** The short summary (bounded; see the header). */
export function overlapSummary(r: OverlapReport): string {
  const pct = (v: number): string => `${r1(v * 100)}%`;
  const v = r.verdicts;
  // each bracketed number counts a part of the number before it, from the same pairs
  const lines = [
    `overlaps: ${String(r.counted)} pieces, ${String(r.never)} never seen (${pct(r.neverShare)}), ${String(r.barely)} barely; ` +
      `pairs: ${String(v.deliberate)} deliberate (${String(v.deliberateSeen)} both seen), ` +
      `${String(v.sunk)} set into ground (${String(v.sunkSeen)} both seen), ` +
      `${String(v.collision)} collisions (${String(v.collisionSeen)} seen); ${String(v.flicker)} flicker`,
    `unseen by kind: ${
      r.byKind
        .filter((k) => k.never > 0)
        .slice(0, SUMMARY.kinds)
        .map((k) => `${k.kind} ${String(k.never)}/${String(k.pieces)}`)
        .join(", ") || "none"
    }`,
    ...r.hotspots.slice(0, SUMMARY.hotspots).map(hotspotLine),
  ];
  return lines.map((l) => cut(l, SUMMARY.lineChars)).join("\n");
}
