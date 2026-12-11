/**
 * `render rests`: measures the bundled palettes' pieces from the game's meshes and writes core's generated tables:
 *   - palette/restHeights.ts: where a thing set on each furniture and stall piece rests (its real top surface, scene3d
 *     `readRestSurface`);
 *   - palette/restGrids.ts: that rest height cell by cell over the piece's top (scene3d `readRestGrid`: a chest's lid
 *     holds things only along its crest, an anvil's face stands over its horn);
 *   - palette/hangGrids.ts: the underside of each piece things hang under, cell by cell (scene3d `readHangGrid`: a
 *     sloping canopy cloth's low side, a thick canopy's underside);
 *   - palette/coverHoles.ts: the largest open patch of each floor piece's top (scene3d `readTopCover`: a rounded-corner
 *     tile leaves a wedge of its cell open);
 *   - palette/lineAxes.ts: the long axis of each line piece, low end to high end (scene3d `readLineAxis`: a sloped
 *     rope's 63°, a shroud's net), so a sloping line is chained along its pieces' own slope.
 * Numbers only, by asset id, for pieces the palettes already name (core `restPieces`, `hangPieces`, `coverPieces`,
 * `linePieces`),
 * each with the collider it was read against and its mesh's identity (core palette/measured.ts applies an entry only
 * while the palette's collider is that one); nothing else read from the game is written. Each table's header states a
 * hash of its body, which a core test recomputes, so a hand edit fails the tests. Re-run it after the palette import
 * (the import runs it when TaleSpire is installed), so new and reshaped palette pieces get measured.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  JOINT_SHAPES,
  TABLE_HASH_PREFIX,
  coverPieces,
  hangPieces,
  linePieces,
  loadPalettes,
  palettePieces,
  pushAll,
  restPieces,
  silhouetteText,
  tableBodyHash,
  type CatalogAsset,
  type RestPiece,
  type Silhouette,
} from "@slabyrinth/core";
import {
  SHAPE_SIDES,
  measurePiece,
  meshIdentity,
  readHangGrid,
  readLineAxis,
  readRestGrid,
  readRestSurface,
  readTopCover,
  type KitFacts,
  type LineAxis,
  type MeshData,
  type PieceGeom,
  type PieceShape,
  type RestGrid,
} from "@slabyrinth/scene3d";
import { flag, type Args } from "./args";
import { REPO_ROOT } from "./inputs";
import { PIECES_CACHE_DIR } from "./facts";
import {
  JOINT_PIECES_FILE,
  familiesOf,
  jointAssetEntries,
  jointClosure,
  kitJointsFileText,
  kitName,
  measureFamily,
  paletteKit,
} from "./kits";
import { openMeshes } from "./meshes";
import type { Io, RenderEnv } from "./render3d";

export const USAGE_RESTS = `usage: npm run render -- rests [--install <folder>] [--dry]
  measures where things set on each piece of the bundled palettes' feature.* and stall.* roles rest (one height and a
  grid over its top), the underside of each stall canopy piece, how each floor piece covers its cells, each line
  piece's long axis, every palette piece's shape and silhouette (the facts pass) and the kit tables of the families the
  palettes use, from the TaleSpire install (read-only), and writes packages/core/src/palette/{restHeights,restGrids,
  hangGrids,coverHoles,lineAxes,pieceShapes,pieceSilhouettes,kitJoints}.ts
  (--dry: print the rest heights only)`;

const PALETTE_DIR = join(REPO_ROOT, "packages", "core", "src", "palette");
export const RESTS_FILE = join(PALETTE_DIR, "restHeights.ts");
export const REST_GRIDS_FILE = join(PALETTE_DIR, "restGrids.ts");
export const HANG_GRIDS_FILE = join(PALETTE_DIR, "hangGrids.ts");
export const COVER_FILE = join(PALETTE_DIR, "coverHoles.ts");
export const LINE_AXES_FILE = join(PALETTE_DIR, "lineAxes.ts");
export const PIECE_SHAPES_FILE = join(PALETTE_DIR, "pieceShapes.ts");
export const PIECE_SILHOUETTES_FILE = join(PALETTE_DIR, "pieceSilhouettes.ts");
export const KIT_JOINTS_FILE = join(PALETTE_DIR, "kitJoints.ts");

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
/** A piece's name as a table string: no line breaks, comment ends, quotes or backslashes. */
const clean = (name: string): string => name.replace(/[\r\n*/"\\]/g, " ").trim();

/** What a reading was taken against: the collider (the install's, the reading's frame) and the mesh's identity. */
export interface ReadAgainst {
  readonly geom: PieceGeom;
  readonly mesh: string;
}

/** One measured piece: the palette's piece, what it was read against, and the reading's fields as table text. */
export interface TableEntry {
  readonly piece: RestPiece;
  readonly against: ReadAgainst;
  /** The reading's own fields, in order (`rest: 0.75`, `grid: "2x2:…"`), as TypeScript source. */
  readonly fields: readonly string[];
}

/** One generated table's declaration: its constant, the entry type it is typed by and what it is. */
interface TableSpec {
  readonly constName: string;
  readonly type:
    | "MeasuredRest"
    | "MeasuredGrid"
    | "MeasuredHole"
    | "MeasuredAxis"
    | "MeasuredShape"
    | "MeasuredSilhouette";
  readonly unreadName: string;
  /** The header's description lines (each starting " * "). */
  readonly about: readonly string[];
  readonly unreadAbout: string;
}

/** A generated table's text: its header (with the body's hash), the entries and the unread list. */
export function tableFileText(
  spec: TableSpec,
  entries: readonly TableEntry[],
  unread: readonly RestPiece[],
): string {
  const body = [
    `import type { ${spec.type} } from "./measured";`,
    "",
    `export const ${spec.constName}: Readonly<Record<string, ${spec.type}>> = {`,
    ...entries.flatMap(({ piece, against, fields }) => [
      `  "${piece.asset}": {`,
      `    name: "${clean(piece.name)}",`,
      ...fields.map((f) => `    ${f},`),
      `    size: [${[against.geom.size.x, against.geom.size.y, against.geom.size.z].map((v) => String(r3(v))).join(", ")}],`,
      `    mesh: "${against.mesh}",`,
      "  },",
    ]),
    "};",
    "",
    `/** ${spec.unreadAbout} */`,
    ...(unread.length === 0
      ? [`export const ${spec.unreadName}: readonly string[] = [];`]
      : [
          `export const ${spec.unreadName}: readonly string[] = [`,
          ...unread.map((p) => `  "${p.asset}", // ${clean(p.name)}`),
          "];",
        ]),
    "",
  ].join("\n");
  return [
    "/**",
    " * GENERATED by `npm run render -- rests` (packages/render-cli/src/rests.ts) from the TaleSpire install's meshes; do",
    " * not edit by hand. Re-run it after the palette import (which runs it when TaleSpire is installed).",
    " *",
    ...spec.about,
    " * Each entry records the collider it was read against and its mesh's identity: palette/measured.ts applies it only",
    " * while the palette's collider is that one.",
    " *",
    `${TABLE_HASH_PREFIX}${tableBodyHash(body)} (palette/measured.ts checkTableHash: a core test recomputes it).`,
    " */",
    body,
  ].join("\n");
}

const RESTS: TableSpec = {
  constName: "MEASURED_RESTS",
  type: "MeasuredRest",
  unreadName: "UNREAD_RESTS",
  about: [
    " * Where a thing set on a piece rests: the height of the piece's real top surface above its collider's bottom, in",
    " * tiles (the frame of the palette's `geom.size.y`), for every piece of the bundled palettes' feature.* and stall.*",
    " * roles, by asset id. palette/restSurface.ts reads it; a piece not listed rests at its collider's top.",
  ],
  unreadAbout:
    "Pieces the measuring could not read (no mesh in the install): they rest at their collider's top.",
};

const REST_GRIDS: TableSpec = {
  constName: "MEASURED_REST_GRIDS",
  type: "MeasuredGrid",
  unreadName: "UNREAD_REST_GRIDS",
  about: [
    " * Where a thing set on a piece rests, cell by cell over its top: for every piece of the bundled palettes' feature.*",
    " * and stall.* roles, by asset id, \"<nx>x<nz>:\" and then each cell's rest height above the collider's bottom in",
    " * hundredths of a tile, row by row from the outline's min z, each from its min x, in the piece's own frame (unturned),",
    ' * "-" where the top cannot hold a thing (a slope, a rim, a carving, nothing there). palette/restGrid.ts reads it; a',
    " * piece not listed rests at its one measured height (palette/restHeights.ts) everywhere.",
  ],
  unreadAbout: "Pieces the measuring could not read (no mesh in the install).",
};

const HANG_GRIDS: TableSpec = {
  constName: "HANG_GRIDS",
  type: "MeasuredGrid",
  unreadName: "UNREAD_HANG_GRIDS",
  about: [
    " * Where a thing hung under a cover meets it, cell by cell over its outline: for every piece of the bundled palettes'",
    ' * roles things hang under (palette/restGrid.ts HANG_ROLE_PREFIXES), by asset id, "<nx>x<nz>:" and then each cell\'s',
    " * lowest point seen from below, above the collider's bottom in hundredths of a tile, in the grid order of",
    ' * palette/restGrids.ts, "-" where the cover does not reach over the cell. palette/restGrid.ts hangGridOf reads it; a',
    " * piece not listed hangs things from its box's underside.",
  ],
  unreadAbout: "Pieces the measuring could not read (no mesh in the install).",
};

const HOLES: TableSpec = {
  constName: "MEASURED_HOLES",
  type: "MeasuredHole",
  unreadName: "UNREAD_HOLES",
  about: [
    " * How each floor piece covers its cells seen from above: the largest open patch of its outline in tiles² (0 for a",
    " * whole tile), for every piece of the bundled palettes' floor.*, fill.*, step.* and bed.* roles, by asset id.",
    " * palette/topCover.ts reads it; a piece not listed counts as whole.",
  ],
  unreadAbout: "Pieces the measuring could not read (no mesh in the install): they count as whole.",
};

const LINE_AXES: TableSpec = {
  constName: "MEASURED_LINE_AXES",
  type: "MeasuredAxis",
  unreadName: "UNREAD_LINE_AXES",
  about: [
    " * The long axis of each line piece: for every piece of the bundled palettes' roles a line may be laid from",
    " * (palette/lineAxis.ts LINE_ROLE_PREFIXES), by asset id, its low end then its high end (x, y, z in tiles, from the",
    " * collider's footprint centre and above its bottom, in the piece's own frame, unturned) and its thickness across",
    " * the axis (scene3d `readLineAxis`). objects/makers/line.ts chains pieces end to end along their own slope.",
  ],
  unreadAbout: "Pieces the measuring could not read (no mesh in the install): a line reads their box.",
};

const SHAPES: TableSpec = {
  constName: "MEASURED_SHAPES",
  type: "MeasuredShape",
  unreadName: "UNREAD_SHAPES",
  about: [
    " * Each piece's measured shape (scene3d geom/pieceShape.ts, the facts pass): for every piece of the bundled palettes,",
    " * by asset id, its drawn box, where its shape really ends on each side and at what heights, its slope, its outline",
    " * and shape class, its colour family, its front and its family (kit). palette/pieceShape.ts reads it; a piece not",
    " * listed is known by its box only.",
  ],
  unreadAbout:
    "Pieces the measuring could not read (no mesh in the install): they are known by their box only.",
};

/** A shape reading as the table's fields (palette/measured.ts MeasuredShape), its family when known. */
export function shapeFields(s: PieceShape, kit: string | undefined): string[] {
  const nums = (v: readonly number[]): string => v.map((x) => String(r3(x))).join(", ");
  const ends = SHAPE_SIDES.map(
    (side) => `      ${side}: [${nums([s.ends[side].lo, s.ends[side].hi, ...s.ends[side].across])}],`,
  );
  return [
    `visible: [${nums([...s.visible.min, ...s.visible.max])}]`,
    // one side a line, as the formatter lays it out
    `ends: {\n${ends.join("\n")}\n    }`,
    ...(s.slope !== undefined ? [`slope: ${String(r3(s.slope))}`] : []),
    ...(s.slopeAxis !== undefined ? [`slopeAxis: "${s.slopeAxis}"`] : []),
    `outline: "${s.outline}"`,
    ...(s.inside ? [`inside: "${s.inside}"`] : []),
    // (a tile whose one corner a curve cuts away: its arc is about the corner opposite, read by core as a curve's)
    ...(s.rounded ? [`rounded: "${s.rounded}"`] : []),
    `shape: "${s.shape}"`,
    ...(s.colour ? [`colour: "${s.colour.family}/${s.colour.value}"`] : []),
    ...(s.front ? [`front: ["${s.front.side}", ${String(r3(s.front.confidence))}]`] : []),
    ...(kit !== undefined ? [`kit: "${clean(kit)}"`] : []),
  ];
}

/** The generated piece shape table's text. */
export const shapesFileText = (
  measured: ReadonlyArray<{ piece: RestPiece; against: ReadAgainst; shape: PieceShape; kit?: string }>,
  unread: readonly RestPiece[],
): string =>
  tableFileText(
    SHAPES,
    measured.map((m) => ({ ...m, fields: shapeFields(m.shape, m.kit) })),
    unread,
  );

const SILHOUETTES: TableSpec = {
  constName: "MEASURED_SILHOUETTES",
  type: "MeasuredSilhouette",
  unreadName: "UNREAD_SILHOUETTES",
  about: [
    " * Each piece's side silhouette (scene3d geom/pieceShape.ts readPieceFacts): for every piece of the bundled palettes,",
    " * by asset id, along its long axis (its slope's when it slopes) at stations about 0.05 apart, the top and bottom of",
    ' * its surface and its extent across, in hundredths of a tile ("-" where a station meets nothing). palette/silhouette.ts',
    " * reads it: the envelope core measures a pair's gap on where no mesh is at hand.",
  ],
  unreadAbout: "Pieces the measuring could not read (no mesh in the install): their gaps are not measured.",
};

/** The generated silhouette table's text. */
export const silhouettesFileText = (
  measured: ReadonlyArray<{ piece: RestPiece; against: ReadAgainst; silhouette: Silhouette }>,
  unread: readonly RestPiece[],
): string =>
  tableFileText(
    SILHOUETTES,
    measured.map((m) => {
      const text = `"${silhouetteText(m.silhouette)}"`;
      // as the formatter lays it out: a string too long for the line goes on the next one
      const one = `silhouette: ${text}`;
      return { ...m, fields: [`    ${one},`.length > 110 ? `silhouette:\n      ${text}` : one] };
    }),
    unread,
  );

/** The generated line axis table's text. */
export const lineAxesFileText = (
  measured: ReadonlyArray<{ piece: RestPiece; against: ReadAgainst; axis: LineAxis }>,
  unread: readonly RestPiece[],
): string =>
  tableFileText(
    LINE_AXES,
    measured.map((m) => ({
      ...m,
      fields: [
        `axis: [${[...m.axis.lo, ...m.axis.hi].map((v) => String(r3(v))).join(", ")}]`,
        `thick: ${String(r3(m.axis.thick))}`,
      ],
    })),
    unread,
  );

/** A rest grid as core's table spells it: "<nx>x<nz>:" then the heights in hundredths, row by row, "-" for none. */
export function restGridText(g: RestGrid): string {
  const h = g.heights.map((v) => (v === null ? "-" : String(Math.round(v * 100))));
  return `${String(g.nx)}x${String(g.nz)}:${h.join(" ")}`;
}

/** The generated rest height table's text. */
export const restsFileText = (
  measured: ReadonlyArray<{ piece: RestPiece; against: ReadAgainst; rest: number }>,
  unread: readonly RestPiece[],
): string =>
  tableFileText(
    RESTS,
    measured.map((m) => ({ ...m, fields: [`rest: ${String(r3(m.rest))}`] })),
    unread,
  );

/** The generated rest grid table's text. */
export const restGridsFileText = (
  measured: ReadonlyArray<{ piece: RestPiece; against: ReadAgainst; grid: RestGrid }>,
  unread: readonly RestPiece[],
): string =>
  tableFileText(
    REST_GRIDS,
    measured.map((m) => ({ ...m, fields: [`grid: "${restGridText(m.grid)}"`] })),
    unread,
  );

/** The generated underside grid table's text. */
export const hangGridsFileText = (
  measured: ReadonlyArray<{ piece: RestPiece; against: ReadAgainst; grid: RestGrid }>,
  unread: readonly RestPiece[],
): string =>
  tableFileText(
    HANG_GRIDS,
    measured.map((m) => ({ ...m, fields: [`grid: "${restGridText(m.grid)}"`] })),
    unread,
  );

/** The generated cover table's text. */
export const coverFileText = (
  measured: ReadonlyArray<{ piece: RestPiece; against: ReadAgainst; hole: number }>,
  unread: readonly RestPiece[],
): string =>
  tableFileText(
    HOLES,
    measured.map((m) => ({ ...m, fields: [`hole: ${String(r3(m.hole))}`] })),
    unread,
  );

export async function renderRests(a: Args, io: Io, env: RenderEnv): Promise<number> {
  const meshes = await openMeshes({
    boxes: false,
    installFlag: flag(a, "install"),
    appData: null,
    ...(env.locate ? { locate: env.locate } : {}),
    // the shapes' colour families (no other table reads colours)
    colour: true,
    log: (s) => {
      io.err(s);
    },
  });
  if (!meshes.install) {
    io.err(`rests: ${meshes.note} Nothing was measured; the tables are unchanged.`);
    return 1;
  }
  const { palettes } = loadPalettes();
  const pieces = restPieces(palettes);
  const covers = hangPieces(palettes);
  const floors = coverPieces(palettes);
  const lines = linePieces(palettes);
  const all = palettePieces(palettes);
  const looked = await meshes.source.load([
    ...new Set([...pieces, ...covers, ...floors, ...lines, ...all].map((p) => p.asset)),
  ]);
  // the install's collider is the frame each reading is in, so it is the one the entry records
  const meshOf = (p: RestPiece): { mesh: MeshData; against: ReadAgainst } | null => {
    const m = looked.get(p.asset);
    return m?.kind === "mesh"
      ? { mesh: m.mesh, against: { geom: m.geom ?? p.geom, mesh: meshIdentity(m.mesh) } }
      : null;
  };
  const measured: Array<{ piece: RestPiece; against: ReadAgainst; rest: number }> = [];
  const grids: Array<{ piece: RestPiece; against: ReadAgainst; grid: RestGrid }> = [];
  const unread: RestPiece[] = [];
  const dry = a.flags.has("dry");
  for (const piece of pieces) {
    const m = meshOf(piece);
    const reading = m ? readRestSurface(m.mesh, m.against.geom) : null;
    if (m && reading) {
      measured.push({ piece, against: m.against, rest: reading.rest });
      grids.push({ piece, against: m.against, grid: readRestGrid(m.mesh, m.against.geom) });
    } else unread.push(piece);
    if (dry)
      io.out(
        `${piece.name.padEnd(40)} box ${piece.geom.size.y.toFixed(3)} rest ${reading ? reading.rest.toFixed(3) : "-"} share ${reading ? reading.share.toFixed(2) : "-"}`,
      );
  }
  const hangs: Array<{ piece: RestPiece; against: ReadAgainst; grid: RestGrid }> = [];
  const hangUnread: RestPiece[] = [];
  for (const piece of covers) {
    const m = meshOf(piece);
    if (m) hangs.push({ piece, against: m.against, grid: readHangGrid(m.mesh, m.against.geom) });
    else hangUnread.push(piece);
  }
  const holes: Array<{ piece: RestPiece; against: ReadAgainst; hole: number }> = [];
  const coverUnread: RestPiece[] = [];
  for (const piece of floors) {
    const m = meshOf(piece);
    const cover = m ? readTopCover(m.mesh, m.against.geom) : null;
    if (m && cover) holes.push({ piece, against: m.against, hole: cover.hole });
    else coverUnread.push(piece);
  }
  const axes: Array<{ piece: RestPiece; against: ReadAgainst; axis: LineAxis }> = [];
  const axisUnread: RestPiece[] = [];
  for (const piece of lines) {
    const m = meshOf(piece);
    const axis = m ? readLineAxis(m.mesh, m.against.geom) : null;
    if (m && axis) axes.push({ piece, against: m.against, axis });
    else axisUnread.push(piece);
  }
  // every palette piece's shape, with its family (the catalog's kit folder) when the install's catalog says it
  const kitOf = new Map((meshes.catalog?.assets ?? []).map((c) => [c.uuid.toLowerCase(), c.folder] as const));
  const shapes: Array<{ piece: RestPiece; against: ReadAgainst; shape: PieceShape; kit?: string }> = [];
  const shapeUnread: RestPiece[] = [];
  const silhouettes: Array<{ piece: RestPiece; against: ReadAgainst; silhouette: Silhouette }> = [];
  for (const piece of all) {
    const m = meshOf(piece);
    const reading = m ? measurePiece(m.mesh, m.against.geom) : null;
    const kit = kitOf.get(piece.asset);
    if (m && reading) {
      shapes.push({ piece, against: m.against, shape: reading.shape, ...(kit !== undefined ? { kit } : {}) });
      silhouettes.push({ piece, against: m.against, silhouette: reading.silhouette });
    } else shapeUnread.push(piece);
  }
  // the kits of every family the palettes use, measured over all of each family's pieces: the fits of palette pieces
  // on palette surfaces are committed; the joint pieces the palettes need (from the pieces their other roles name) are
  // written as the palette import's entries only
  const paletteIds = new Set(all.map((p) => p.asset));
  const base = new Set(
    Object.values(palettes).flatMap((p) =>
      Object.entries(p.roles).flatMap(([role, def]) =>
        role.startsWith("joint.") ? [] : def.variants.map((v) => v.asset.toLowerCase()),
      ),
    ),
  );
  const families = familiesOf(meshes.catalog?.assets ?? []);
  const used = [...new Set(all.flatMap((p) => kitOf.get(p.asset) ?? []))].sort();
  const kits: Array<{ name: string; family: string; kit: ReturnType<typeof paletteKit> }> = [];
  const measuredKits: KitFacts[] = [];
  const members = new Map<string, { asset: CatalogAsset; family: string }>();
  for (const family of used) {
    const f = await measureFamily(family, families.get(family) ?? [], meshes.source);
    for (const m of f.members) members.set(m.asset.uuid, { asset: m.asset, family });
    pushAll(measuredKits, f.kits);
    for (const k of f.kits) {
      const kit = paletteKit(k, paletteIds);
      if (kit.shapes.length === 0) continue;
      kits.push({ name: kitName(family, k), family, kit });
    }
  }
  const jointPieces = new Map(
    jointClosure(measuredKits, base).flatMap((id) => {
      const m = members.get(id);
      return m ? [[id, m] as const] : [];
    }),
  );
  if (dry) return 0;
  writeFileSync(RESTS_FILE, restsFileText(measured, unread));
  writeFileSync(REST_GRIDS_FILE, restGridsFileText(grids, unread));
  writeFileSync(HANG_GRIDS_FILE, hangGridsFileText(hangs, hangUnread));
  writeFileSync(COVER_FILE, coverFileText(holes, coverUnread));
  writeFileSync(LINE_AXES_FILE, lineAxesFileText(axes, axisUnread));
  writeFileSync(PIECE_SHAPES_FILE, shapesFileText(shapes, shapeUnread));
  writeFileSync(PIECE_SILHOUETTES_FILE, silhouettesFileText(silhouettes, shapeUnread));
  writeFileSync(KIT_JOINTS_FILE, kitJointsFileText(kits));
  // the joint pieces the palettes need, as the palette import's entries (never committed from here: they replace
  // packages/core/scripts/palette-joint-assets.json, and the import brings them in as joint roles)
  mkdirSync(PIECES_CACHE_DIR, { recursive: true });
  const jointText = `${JSON.stringify(jointAssetEntries(jointPieces), null, 2)}\n`;
  writeFileSync(join(PIECES_CACHE_DIR, JOINT_PIECES_FILE), jointText);
  const fits = kits.reduce((n, k) => n + JOINT_SHAPES.reduce((m, s) => m + k.kit.joints[s].length, 0), 0);
  const none = kits.reduce((n, k) => n + k.kit.shapes.filter((s) => k.kit.joints[s].length === 0).length, 0);
  const drift = jointDrift(jointPieces, paletteIds, base);
  io.out(
    `rests: measured ${String(measured.length)} pieces (${String(unread.length)} unread), ${String(hangs.length)} cover undersides (${String(hangUnread.length)} unread), ${String(holes.length)} floor pieces (${String(coverUnread.length)} unread), ${String(axes.length)} line pieces (${String(axisUnread.length)} unread), ${String(shapes.length)} piece shapes and silhouettes (${String(shapeUnread.length)} unread) and ${String(kits.length)} kits (${String(fits)} fits, ${String(none)} joint shapes with none; ${String(jointPieces.size)} joint pieces, written to .cache/pieces/${JOINT_PIECES_FILE}); wrote ${RESTS_FILE}, ${REST_GRIDS_FILE}, ${HANG_GRIDS_FILE}, ${COVER_FILE}, ${LINE_AXES_FILE}, ${PIECE_SHAPES_FILE}, ${PIECE_SILHOUETTES_FILE} and ${KIT_JOINTS_FILE}`,
  );
  io.out(
    drift.add.length === 0 && drift.drop.length === 0
      ? "rests: the kit joint table is a fixed point (the palettes' joint pieces are the ones it needs)"
      : `rests: the kit joint table is NOT a fixed point: ${String(drift.add.length)} joint pieces to bring in, ${String(drift.drop.length)} to drop. Copy .cache/pieces/${JOINT_PIECES_FILE} over packages/core/scripts/${JOINT_PIECES_FILE} and run the palette import again (it runs rests).`,
  );
  return 0;
}

/**
 * How the palettes' joint pieces (those of `palette` no other role names: not in `base`) differ from the ones the kit
 * table needs (`need`): the pieces to bring in and the ones to drop, each in id order. Both empty: a fixed point.
 */
export function jointDrift(
  need: ReadonlyMap<string, unknown>,
  palette: ReadonlySet<string>,
  base: ReadonlySet<string>,
): { add: string[]; drop: string[] } {
  return {
    add: [...need.keys()].filter((id) => !palette.has(id)).sort(),
    drop: [...palette].filter((id) => !base.has(id) && !need.has(id)).sort(),
  };
}
