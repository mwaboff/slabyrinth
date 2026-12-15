/**
 * 3D pictures of a scene (design §5.1, §5.2): the shots a request names (or the ranked rules' choice), rendered by the
 * software renderer into one numbered sheet of 1024 × 768 (four views of 512 × 384 by default), with one plain caption
 * per view and the views worth a look next. For the model, the text also lists the scene checks' findings on the
 * pieces each view draws (its id buffer), so the model gets measured facts with places, not only pixels.
 * Pure and deterministic: main's scene worker serves the model's pictures
 * and the 3D view's still pictures with it; the fake bridge too.
 */
import {
  CLOSE_UP,
  boxesNear,
  chooseShots,
  closeUpOf,
  drawText,
  encodePng,
  numberedSheet,
  renderScene,
  sheetGrid,
  shown,
  shotsByName,
  type CheckCode,
  type CloseUp,
  type Finding,
  type Picture,
  type Rgb,
  type Scene,
  type SceneInstance,
  type ShotContext,
  type ShotName,
  type ShotSpec,
} from "@slabyrinth/scene3d";
import type { ElementKind } from "@slabyrinth/core/plan";
import type { ResolvedPlan } from "@slabyrinth/core/contracts/resolved";
import { storeyNames, storeyWords } from "@slabyrinth/core/objects";
import { LevelGrid } from "@slabyrinth/core/resolve";

/** The sheet the model gets (design §5.2: about 1,050 input tokens). */
export const SHEET_SIZE = { width: 1024, height: 768 } as const;
/** Views on one sheet at most. */
export const MAX_VIEWS = 4;

export interface ScenePictures {
  png: Uint8Array;
  /** "1. …" per view, in the sheet's order. */
  captions: string[];
  suggestions: string;
  views: number;
}

/** Pieces drawn as boxes of their real size (no game shape) among those the shot shows. */
function boxesShown(scene: Scene, spec: ShotSpec): number {
  let n = 0;
  for (const i of scene.instances) if (i.stand === "box" && shown(i, spec.cutaway)) n++;
  return n;
}

const captionOf = (scene: Scene, spec: ShotSpec): string => {
  const boxes = boxesShown(scene, spec);
  return boxes > 0 ? `${spec.caption} (boxes: ${String(boxes)})` : spec.caption;
};

/** The picture of one view by name, at the size asked (null when the name shows nothing in this scene). */
export function onePicture(
  scene: Scene,
  name: ShotName,
  width: number,
  height: number,
  ctx: ShotContext = {},
): { png: Uint8Array; caption: string } | null {
  const spec = shotsByName(scene, name, { width, height }, ctx)[0];
  if (!spec) return null;
  return { png: encodePng(renderScene(scene, spec)), caption: captionOf(scene, spec) };
}

/** Measured findings listed under one sheet at most (the rest are counted). */
export const MAX_FINDING_LINES = 10;

/** Side of a square of the drawn-piece index, in tiles. */
const BUCKET = 4;
/** A drawn piece "touches" a pieceless fault within this many tiles. */
const TOUCH = 0.25;
const bucketKey = (bx: number, bz: number): number => (bx + 32768) * 65536 + (bz + 32768);

/** One view's drawn pieces, and (built when first needed) those pieces by square of the plan. */
class DrawnView {
  private index: Map<number, number[]> | null = null;
  constructor(
    private readonly scene: Scene,
    readonly ids: ReadonlySet<number>,
    private readonly stats?: { boxTests: number },
  ) {}

  private buckets(): Map<number, number[]> {
    if (this.index) return this.index;
    const index = new Map<number, number[]>();
    for (const i of this.ids) {
      const b = this.scene.instances[i]?.aabb;
      if (!b) continue;
      for (let bx = Math.floor(b.min.x / BUCKET); bx <= Math.floor(b.max.x / BUCKET); bx++)
        for (let bz = Math.floor(b.min.z / BUCKET); bz <= Math.floor(b.max.z / BUCKET); bz++) {
          const k = bucketKey(bx, bz);
          const list = index.get(k);
          if (list) list.push(i);
          else index.set(k, [i]);
        }
    }
    this.index = index;
    return index;
  }

  /** A drawn piece within TOUCH of `box`: only the pieces in the squares around it are tested. */
  touches(box: Finding["where"]["box"]): boolean {
    const index = this.buckets();
    for (
      let bx = Math.floor((box.min.x - TOUCH) / BUCKET);
      bx <= Math.floor((box.max.x + TOUCH) / BUCKET);
      bx++
    )
      for (
        let bz = Math.floor((box.min.z - TOUCH) / BUCKET);
        bz <= Math.floor((box.max.z + TOUCH) / BUCKET);
        bz++
      )
        for (const i of index.get(bucketKey(bx, bz)) ?? []) {
          const inst = this.scene.instances[i];
          if (this.stats) this.stats.boxTests++;
          if (inst && boxesNear(inst.aabb, box, TOUCH)) return true;
        }
    return false;
  }
}

/**
 * Whether a finding is in a view: one of its pieces is drawn there, or, for a fault with no piece of its own (a hole,
 * an open roof), a drawn piece touches its box.
 */
function inView(f: Finding, view: DrawnView): boolean {
  if (f.pieces.length > 0) return f.pieces.some((p) => view.ids.has(p.index));
  return view.touches(f.where.box);
}

/**
 * Where a place on a level the plan does not have (a building's storey level) is, in the plan's own words: "level
 * Millford Cross (street), storey 1 of building bank". Null: a plan level, said as it is.
 */
export type StoreyPlace = (levelId: string, cell: readonly [number, number] | undefined) => string | null;

/**
 * What kind of plan element an id is; null when the plan has no such element (a piece the generator made). It may
 * also say where a storey level's places are (`storeyPlace`), so no generated id reaches the words.
 */
export type PlannedKind = ((id: string) => ElementKind | null) & { readonly storeyPlace?: StoreyPlace };

/**
 * Where places on a build's storey levels are, in core's storey words (objects/siteIds.ts storeyWords): the plan level,
 * and the storey of the building whose generated room holds the cell, read from the resolved data, never an id's shape.
 */
export function storeyPlaceOf(resolved: ResolvedPlan): StoreyPlace {
  const names = storeyNames(resolved);
  return (levelId, cell) => {
    const at = names.get(levelId);
    if (at?.kind !== "level") return null;
    const L = resolved.levels.find((l) => l.id === levelId);
    const area = L !== undefined && cell !== undefined ? new LevelGrid(L).cell(cell[0], cell[1]).area : 0;
    const room = area > 0 ? L?.areaIds[area - 1] : undefined;
    const words =
      room !== undefined && names.has(room) ? storeyWords(room, names) : `storey ${String(at.storey)}`;
    const name = resolved.levels.find((l) => l.id === at.planLevel)?.name;
    return `level ${name !== undefined && name !== at.planLevel ? `${name} (${at.planLevel})` : at.planLevel}, ${words}`;
  };
}

/**
 * The plan elements the plan itself positions, best first, and the change that moves them: a fault on one of their
 * pieces is something an edit_plan can fix. Everything else in a build (an area's floors and walls, a structure's
 * shell, what dress, scatter and room dressing place) is laid by the generator, so an edit does not move the piece.
 */
const PLAN_PLACED: ReadonlyArray<readonly [ElementKind, string]> = [
  // (a placement of a model-written assembly: its pieces are the model's design, never "the app placed this")
  ["stamp", "move the placement or change its lift, or change its design with write_assembly"],
  ["opening", "change the opening (move it along the wall, or another width or kind)"],
  ["link", "move the stairs or ladder, or give them a clear way on and off"],
  ["feature", "move it or give it room"],
  ["wall_run", "move or shorten the wall run"],
];
/** Findings about what a piece stands on: a feature's fix is to stand it elsewhere. */
const SUPPORT_CODES: ReadonlySet<CheckCode> = new Set<CheckCode>(["floating", "sunk"]);

export const APP_PLACED_WORDS =
  "The app placed this: a plan change will not fix it; tell the GM only if it matters.";

/** The change that fixes a finding through the plan, or null when only the app's own placement is involved. */
export function planFix(f: Finding, kindOf: PlannedKind): string | null {
  const ids = new Set<string>();
  if (f.where.elementId !== null) ids.add(f.where.elementId);
  for (const p of f.pieces) if (p.elementId !== null) ids.add(p.elementId);
  const kinds = new Set([...ids].map(kindOf));
  for (const [kind, words] of PLAN_PLACED)
    if (kinds.has(kind))
      return kind === "feature" && SUPPORT_CODES.has(f.code)
        ? "move it or pick another support for it"
        : words;
  return null;
}

/** "level Cellar (l1), hall, square 12,4 (+3 more)": where a finding is, in the plan's own words. */
function whereOf(scene: Scene, f: Finding, kindOf?: PlannedKind): string {
  const level = scene.levels.find((l) => l.id === f.where.levelId);
  const [first, ...rest] = f.where.cells;
  // (a storey level's place in the plan's words: its plan level, the storey and the building; no generated id)
  const storey = kindOf?.storeyPlace?.(f.where.levelId, first) ?? null;
  const parts = [
    storey ??
      (level && level.name !== level.id ? `level ${level.name} (${level.id})` : `level ${f.where.levelId}`),
  ];
  const element = f.where.elementId ?? f.pieces.find((p) => p.elementId !== null)?.elementId ?? null;
  if (element !== null && (storey === null || kindOf?.(element) != null)) parts.push(element);
  if (first)
    parts.push(
      `square ${String(first[0])},${String(first[1])}${rest.length > 0 ? ` (+${String(rest.length)} more)` : ""}`,
    );
  return parts.join(", ");
}

/**
 * The measured findings for the parts in view, in plain words with the place the model can act on, faults first,
 * each marked with the plan change that fixes it or as the app's own placement (`kindOf`: the plan's elements; absent,
 * no mark); then how many were measured elsewhere on the map. `findings` null: the checks could not run (nothing is
 * said). `stats` counts the box tests (the large-scene test holds the index to it).
 */
export function findingsText(
  scene: Scene,
  findings: readonly Finding[] | null,
  drawnPerView: ReadonlyArray<ReadonlySet<number>>,
  kindOf?: PlannedKind,
  stats?: { boxTests: number },
): string {
  if (findings === null) return "";
  const views = drawnPerView.map((ids) => new DrawnView(scene, ids, stats));
  const lines: string[] = [];
  let elsewhere = 0;
  const ordered = [...findings].sort((a, b) =>
    a.severity === b.severity ? 0 : a.severity === "fault" ? -1 : 1,
  );
  for (const f of ordered) {
    const shown = views.flatMap((v, i) => (inView(f, v) ? [i + 1] : []));
    if (shown.length === 0) {
      elsewhere++;
      continue;
    }
    const worth = f.severity === "warn" ? " (worth a look; often fine)" : "";
    const fix = kindOf ? planFix(f, kindOf) : undefined;
    const mark = fix === undefined ? "" : fix === null ? ` ${APP_PLACED_WORDS}` : ` Plan fix: ${fix}.`;
    lines.push(`- view ${shown.join(", ")}, ${whereOf(scene, f, kindOf)}: ${f.message}${worth}.${mark}`);
  }
  const out: string[] = [];
  if (lines.length === 0)
    out.push(
      "Measured on the pieces in view: no gaps, holes, floating, sunk or clashing pieces, wrong facing or blocked ways.",
    );
  else {
    out.push("Measured on the pieces in view (faults first):", ...lines.slice(0, MAX_FINDING_LINES));
    if (lines.length > MAX_FINDING_LINES)
      out.push(`- and ${String(lines.length - MAX_FINDING_LINES)} more in view`);
  }
  if (elsewhere > 0)
    out.push(
      `${String(elsewhere)} more measured elsewhere on the map (ask for "flagged" or a view of that place).`,
    );
  return out.join("\n");
}

/** The sheet for a request: views by name (in order) or by the ranked rules, at most `max` (1..4). */
/** How the model's pictures are coloured (core's Render3dRequest.colour). */
export type PictureColour = "kind" | "true" | "both";

/** A true-colour scene drawn by kind: every piece in its class colour, the meshes' colours unread. */
export function kindView(scene: Scene): Scene {
  if (scene.colourMode !== "true") return scene;
  const out: Scene = {
    ...scene,
    instances: scene.instances.map((i) => ({ ...i, colour: i.kindColour ?? i.colour })),
  };
  delete out.colourMode;
  delete out.surfaceDetail;
  return out;
}

/**
 * The grid of a "both" sheet: each view a pair, by kind on the left and in the game's colours on the right. One view:
 * the pair side by side over the whole sheet; two: one pair per row; three or four: two pairs per row, in two rows.
 */
export function pairGrid(views: number): { columns: number; rows: number } {
  if (views <= 1) return { columns: 2, rows: 1 };
  if (views === 2) return { columns: 2, rows: 2 };
  return { columns: 4, rows: 2 };
}

/**
 * What a true-colour view does not show in the game's colours, in words for its caption: pieces drawn partly or
 * wholly by kind (colours not known or not read, boxes) and water cells shown as a by-kind water sheet. When no piece
 * in the view has any colour of its own, the view is by kind and the words say so plainly.
 */
export function trueColourWords(
  scene: Scene,
  spec: ShotSpec,
  /** Asset ids whose shapes or colours are still being read (not "could not be read": not read yet). */
  pending: ReadonlySet<string> = new Set(),
): string {
  let pieces = 0;
  let partly = 0;
  let wholly = 0;
  let waiting = 0;
  let water = 0;
  for (const i of scene.instances) {
    if (!shown(i, spec.cutaway)) continue;
    pieces++;
    if (i.colourClass === "water") water++;
    const s = i.fallbackShare ?? 1;
    if (s >= 1 && pending.has(i.uuid)) waiting++;
    else if (s >= 1) wholly++;
    else if (s > 0) partly++;
  }
  if (pieces > 0 && waiting === pieces)
    return "the game's colours are not read yet for these pieces (being read now), so this view is by kind of piece: ask again in a moment";
  if (pieces > 0 && wholly === pieces)
    return "no game colours could be read for these pieces, so this view is by kind of piece";
  const parts: string[] = [];
  if (waiting > 0)
    parts.push(
      `${String(waiting)} of ${String(pieces)} pieces by kind for now, their colours not read yet (ask again in a moment)`,
    );
  if (wholly + partly > 0)
    parts.push(
      `${String(wholly + partly)} of ${String(pieces)} pieces by kind${partly > 0 ? ` (${String(partly)} only partly)` : ""}, their game colours not known`,
    );
  if (water > 0) parts.push(`${String(water)} water cells shown as a blue sheet (water is a board setting)`);
  return parts.length > 0 ? parts.join("; ") : "every piece in its game colours";
}

export function scenePictures(
  scene: Scene,
  req: {
    shots?: readonly ShotName[];
    max?: number;
    colour?: PictureColour;
    /** Asset ids whose shapes or colours are still being read (the captions say "not read yet", not "could not"). */
    pending?: ReadonlySet<string>;
  },
  ctx: ShotContext = {},
  /** The scene checks' findings (null: they could not run; absent: none were asked for). */
  findings?: readonly Finding[] | null,
  /** The plan's elements, to mark each finding as plan-fixable or the app's own. */
  kindOf?: PlannedKind,
): ScenePictures {
  const colour: PictureColour = scene.colourMode === "true" ? (req.colour ?? "kind") : "kind";
  // asked in colour of a scene laid out without colours: by kind, and said
  const noColours = (req.colour ?? "kind") !== "kind" && scene.colourMode !== "true";
  if (colour === "both") return bothPictures(scene, req, ctx, findings, kindOf);
  const drawnScene = colour === "true" ? scene : kindView(scene);
  const r = kindOrTrue(drawnScene, req, ctx, findings, kindOf, colour === "true");
  if (!noColours) return r;
  return {
    ...r,
    captions: r.captions.map((c) => `${c} (by kind of piece: no game colours here)`),
  };
}

/**
 * "both": each view twice, by kind on the left and in the game's colours on the right, the same camera, in the one
 * sheet (pairGrid); each pair's tiles labelled "n BY KIND" and "n GAME COLOURS", one caption per view.
 */
function bothPictures(
  scene: Scene,
  req: { shots?: readonly ShotName[]; max?: number; pending?: ReadonlySet<string> },
  ctx: ShotContext,
  findings: readonly Finding[] | null | undefined,
  kindOf: PlannedKind | undefined,
): ScenePictures {
  const max = Math.min(MAX_VIEWS, Math.max(1, Math.floor(req.max ?? MAX_VIEWS)));
  const cell = (n: number): { width: number; height: number } => {
    const g = pairGrid(n);
    return {
      width: Math.floor(SHEET_SIZE.width / g.columns),
      height: Math.floor(SHEET_SIZE.height / g.rows),
    };
  };
  const ask = { ...(req.shots ? { shots: req.shots } : {}), max };
  let chosen = chooseShots(scene, ask, cell(max), ctx);
  const n = chosen.shots.length;
  if (n > 0 && n < max) {
    const a = pairGrid(n);
    const b = pairGrid(max);
    if (a.columns !== b.columns || a.rows !== b.rows)
      chosen = chooseShots(scene, { ...ask, max: n }, cell(n), ctx);
  }
  const byKind = kindView(scene);
  const pictures: Picture[] = [];
  const labels: string[] = [];
  const captions: string[] = [];
  const drawn: Array<Set<number>> = [];
  chosen.shots.forEach((s, i) => {
    const k = renderScene(byKind, s.spec);
    const t = renderScene(scene, s.spec);
    pictures.push({ width: k.width, height: k.height, rgba: k.rgba });
    pictures.push({ width: t.width, height: t.height, rgba: t.rgba });
    labels.push(`${String(i + 1)} by kind`, `${String(i + 1)} game colours`);
    captions.push(
      `${String(i + 1)}. ${captionOf(scene, s.spec)} (left by kind; right in the game's colours: ${trueColourWords(scene, s.spec, req.pending)})`,
    );
    if (findings !== undefined) {
      const seen = new Set<number>();
      for (const id of k.idAt) if (id >= 0) seen.add(id);
      drawn.push(seen);
    }
  });
  const empty = chosen.empty.length > 0 ? ` Nothing to show for: ${chosen.empty.join(", ")}.` : "";
  const next =
    chosen.suggestions.length > 0
      ? `Other views: ${chosen.suggestions.slice(0, 8).join(", ")}.${empty}`
      : `No other views suggested.${empty}`;
  const measured = findings !== undefined ? findingsText(scene, findings, drawn, kindOf) : "";
  const grid = pairGrid(chosen.shots.length);
  return {
    png: encodePng(numberedSheet(pictures, SHEET_SIZE.width, SHEET_SIZE.height, { ...grid, labels })),
    captions,
    suggestions: measured !== "" ? `${measured}\n${next}` : next,
    views: chosen.shots.length,
  };
}

/** A close-up's name (close:<placement id> or design:<assembly id>): drawn on a sheet of its own. */
export const isCloseUpShot = (s: string): boolean => s.startsWith("close:") || s.startsWith("design:");

/** What a close-up's panel says that the drawn scene does not: from the plan (core's expansion of the design). */
export interface CloseUpFacts {
  /** The assembly's name. */
  name: string;
  pieces: number;
  tiles: number;
  props: number;
  /** Tiles the expansion moved to the game's grid. */
  moved: number;
  /** Its size, as write_assembly's header and the checks give it (the design's frame: west-east, north-south, tall). */
  size: { we: number; ns: number; tall: number };
  /** Its lowest and highest point in its own frame. */
  low: number;
  high: number;
}

const FEET_PER_TILE = 5;
const PANEL_TEXT: Rgb = [235, 235, 240];
const r2 = (v: number): string => String(Math.round(v * 100) / 100 + 0);

/** The measured panel: its lines in the picture (capitals) and the same in words for the caption. */
export function closeUpPanel(
  c: CloseUp,
  scene: Scene,
  facts: CloseUpFacts | null,
  /** Findings in view; null when the scene checks failed (not measured). */
  inView: number | null,
  heightsInFrame: boolean,
): { lines: string[]; words: string } {
  const b = c.box;
  // one measure of one thing: the size the checks and write_assembly give (drawn, when the plan has no such design)
  const we = facts?.size.we ?? b.max.x - b.min.x;
  const ns = facts?.size.ns ?? b.max.z - b.min.z;
  const tall = facts?.size.tall ?? b.max.y - b.min.y;
  // its heights: in the design's frame for a design alone, else where it stands in the map
  const low = heightsInFrame && facts ? facts.low : b.min.y;
  const high = heightsInFrame && facts ? facts.high : b.max.y;
  const boxes = c.instances.filter((i) => scene.instances[i]?.stand === "box").length;
  const pieces = facts?.pieces ?? c.instances.length;
  const kinds = facts ? ` (${String(facts.tiles)} tiles, ${String(facts.props)} props)` : "";
  // (the caption says the real sign; the picture's font has none, so the picture says x)
  const size = (by: string): string => `${r2(we)} ${by} ${r2(ns)} ${by} ${r2(tall)} tiles`;
  const feet = (by: string): string =>
    `${r2(we * FEET_PER_TILE)} ${by} ${r2(ns * FEET_PER_TILE)} ${by} ${r2(tall * FEET_PER_TILE)} ft`;
  const found = `findings in view: ${inView === null ? "not measured" : String(inView)}`;
  const heights = `lowest ${r2(low)}, highest ${r2(high)}`;
  const lines = [
    facts?.name ?? "",
    `${String(pieces)} pieces${kinds}`,
    `size ${size("x")}`,
    `(${feet("x")})`,
    `${heights} (${heightsInFrame ? "own frame" : "in the map"})`,
    `figure ${String(CLOSE_UP.figure.height)} tall, door 1 x 2`,
    ...(facts ? [`tiles moved to the game's grid: ${String(facts.moved)}`] : []),
    `pieces drawn as boxes: ${String(boxes)}`,
    found,
  ].filter((l) => l !== "");
  const words = [
    `${facts ? `${facts.name}: ` : ""}${String(pieces)} pieces${kinds}`,
    `${size("×")} (${feet("×")})`,
    `${heights} tiles ${heightsInFrame ? "in its own frame" : "in the map"}`,
    `a ${String(CLOSE_UP.figure.height)}-tile figure and a 1 × 2 door beside it`,
    ...(facts ? [`tiles moved to the game's grid: ${String(facts.moved)}`] : []),
    `pieces drawn as boxes: ${String(boxes)}`,
    found,
  ].join("; ");
  return { lines, words };
}

const PANEL_SCALE = 2;
/** How many characters of a panel line fit a panel `width` pixels wide (a longer line is cut). */
export const panelFits = (width: number): number => Math.floor((width - 24) / (6 * PANEL_SCALE));

/** The panel drawn: dark, its lines in the sheet's small capitals. */
function panelPicture(lines: readonly string[], width: number, height: number): Picture {
  const rgba = new Uint8Array(width * height * 4);
  for (let k = 0; k < width * height; k++) rgba.set([28, 30, 36, 255], k * 4);
  const img: Picture = { width, height, rgba };
  const fits = panelFits(width);
  lines.forEach((l, i) => {
    const text = l.length > fits ? `${l.slice(0, Math.max(0, fits - 1))}.` : l;
    drawText(img, text, 12, 40 + i * 11 * PANEL_SCALE, PANEL_SCALE, PANEL_TEXT);
  });
  return img;
}

/**
 * A close-up on a sheet of its own (design §5.1): its three views and the measured panel, two by two, in the game's
 * colours by default (by kind when asked, or when the scene has none). `belongs` picks the thing's pieces; `others`:
 * names asked after it (they are offered as other views, not drawn). Null when it picks no piece.
 */
export function closeUpPictures(
  scene: Scene,
  name: ShotName,
  belongs: (inst: SceneInstance) => boolean,
  facts: CloseUpFacts | null,
  req: { colour?: PictureColour; pending?: ReadonlySet<string> },
  others: readonly ShotName[] = [],
  findings?: readonly Finding[] | null,
  kindOf?: PlannedKind,
  /** The sheet's size (default the model's sheet; the 3D view asks its own). */
  sheet: { width: number; height: number } = SHEET_SIZE,
  /** The panel's heights in the design's own frame (a design alone), else where the thing stands in the map. */
  heightsInFrame = false,
  /** The side its front faces (0 north, 90 east): an assembly's south turned by its placement; absent, the planner's. */
  frontBearing?: number,
): ScenePictures | null {
  const cell = { width: Math.floor(sheet.width / 2), height: Math.floor(sheet.height / 2) };
  const c = closeUpOf(scene, name, belongs, cell, frontBearing);
  if (!c) return null;
  // drawn as asked (core decides the colour for the model; the 3D view asks nothing and gets the scene's own), and a
  // colour asked of a scene laid out without colours is said, as on any sheet
  const asked = req.colour === undefined ? scene.colourMode === "true" : req.colour !== "kind";
  const trueColour = asked && scene.colourMode === "true";
  const noColours = asked && !trueColour ? " (by kind of piece: no game colours here)" : "";
  const drawn = trueColour ? c.scene : kindView(c.scene);
  const pictures: Picture[] = [];
  const captions: string[] = [];
  const seen: Array<Set<number>> = [];
  c.views.forEach((spec, i) => {
    const img = renderScene(drawn, spec);
    pictures.push({ width: img.width, height: img.height, rgba: img.rgba });
    const words = trueColour ? ` (game colours: ${trueColourWords(scene, spec, req.pending)})` : noColours;
    captions.push(`${String(i + 1)}. ${captionOf(c.scene, spec)}${words}`);
    const ids = new Set<number>();
    for (const id of img.idAt) if (id >= 0 && id < scene.instances.length) ids.add(id);
    seen.push(ids);
  });
  const measured = findings !== undefined ? findingsText(scene, findings, seen, kindOf) : "";
  // every finding in view, those listed and those counted after them
  const lines = measured.split("\n");
  const more = Number(
    /^- and (\d+) more in view$/.exec(lines.find((l) => l.startsWith("- and ")) ?? "")?.[1] ?? 0,
  );
  // (the checks failed: not measured, never none)
  const inView = findings === null ? null : lines.filter((l) => l.startsWith("- view")).length + more;
  const panel = closeUpPanel(c, scene, facts, inView, heightsInFrame);
  pictures.push(panelPicture(panel.lines, cell.width, cell.height));
  captions.push(`4. Measured: ${panel.words}`);
  const next =
    others.length > 0 ? `Other views: ${others.slice(0, 8).join(", ")}.` : "No other views suggested.";
  return {
    png: encodePng(numberedSheet(pictures, sheet.width, sheet.height)),
    captions,
    suggestions: measured !== "" ? `${measured}\n${next}` : next,
    views: pictures.length,
  };
}

/** One sheet of views, each its own cell (by kind or in the game's colours, as `scene` is). */
function kindOrTrue(
  scene: Scene,
  req: { shots?: readonly ShotName[]; max?: number; pending?: ReadonlySet<string> },
  ctx: ShotContext,
  findings: readonly Finding[] | null | undefined,
  kindOf: PlannedKind | undefined,
  trueColour: boolean,
): ScenePictures {
  const max = Math.min(MAX_VIEWS, Math.max(1, Math.floor(req.max ?? MAX_VIEWS)));
  const cell = (n: number): { width: number; height: number } => {
    const g = sheetGrid(n);
    return {
      width: Math.floor(SHEET_SIZE.width / g.columns),
      height: Math.floor(SHEET_SIZE.height / g.rows),
    };
  };
  const ask = { ...(req.shots ? { shots: req.shots } : {}), max };
  let chosen = chooseShots(scene, ask, cell(max), ctx);
  const n = chosen.shots.length;
  // fewer views than the budget: frame them again for their own cells (the grid differs)
  if (n > 0 && n < max) {
    const a = sheetGrid(n);
    const b = sheetGrid(max);
    if (a.columns !== b.columns || a.rows !== b.rows)
      chosen = chooseShots(scene, { ...ask, max: n }, cell(n), ctx);
  }
  const pictures: Picture[] = [];
  const captions: string[] = [];
  const drawn: Array<Set<number>> = [];
  chosen.shots.forEach((s, i) => {
    const img = renderScene(scene, s.spec);
    pictures.push({ width: img.width, height: img.height, rgba: img.rgba });
    const words = trueColour ? ` (game colours: ${trueColourWords(scene, s.spec, req.pending)})` : "";
    captions.push(`${String(i + 1)}. ${captionOf(scene, s.spec)}${words}`);
    if (findings !== undefined) {
      const seen = new Set<number>();
      for (const id of img.idAt) if (id >= 0) seen.add(id);
      drawn.push(seen);
    }
  });
  const empty = chosen.empty.length > 0 ? ` Nothing to show for: ${chosen.empty.join(", ")}.` : "";
  const next =
    chosen.suggestions.length > 0
      ? `Other views: ${chosen.suggestions.slice(0, 8).join(", ")}.${empty}`
      : `No other views suggested.${empty}`;
  const measured = findings !== undefined ? findingsText(scene, findings, drawn, kindOf) : "";
  return {
    png: encodePng(numberedSheet(pictures, SHEET_SIZE.width, SHEET_SIZE.height)),
    captions,
    suggestions: measured !== "" ? `${measured}\n${next}` : next,
    views: pictures.length,
  };
}
