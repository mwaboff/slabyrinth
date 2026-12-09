/**
 * The facts pass's outputs: the whole-catalog cache goes to the git-ignored `.cache/pieces/` only, and without a game
 * nothing is written; the committed shape table is written as core reads it (with its hash); and the grown measuring
 * run's writer, given the committed readings of the five tables generators 1–7 read, writes them byte for byte as
 * committed. This guards the writer only: the readings themselves come from scene3d's rest, grid, cover and axis
 * readers, which the facts pass does not change (checked locally with a real run: the five files' md5 unchanged).
 * Never touches the install or the app's data.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkTableHash,
  coverPieces,
  hangPieces,
  linePieces,
  loadPalettes,
  parseRestGrid,
  restPieces,
  type RestPiece,
} from "@slabyrinth/core";
import { MEASURED_HOLES, UNREAD_HOLES } from "../../core/src/palette/coverHoles";
import { HANG_GRIDS, UNREAD_HANG_GRIDS } from "../../core/src/palette/hangGrids";
import { MEASURED_LINE_AXES, UNREAD_LINE_AXES } from "../../core/src/palette/lineAxes";
import type { Measured } from "../../core/src/palette/measured";
import { MEASURED_REST_GRIDS, UNREAD_REST_GRIDS } from "../../core/src/palette/restGrids";
import { MEASURED_RESTS, UNREAD_RESTS } from "../../core/src/palette/restHeights";
import { PIECES_CACHE_DIR, renderFacts } from "../src/facts";
import { REPO_ROOT } from "../src/inputs";
import { parseArgs } from "../src/args";
import {
  COVER_FILE,
  HANG_GRIDS_FILE,
  LINE_AXES_FILE,
  REST_GRIDS_FILE,
  RESTS_FILE,
  coverFileText,
  hangGridsFileText,
  lineAxesFileText,
  restGridsFileText,
  restsFileText,
  shapesFileText,
  type ReadAgainst,
} from "../src/rests";

const geom = {
  size: { x: 2, y: 2, z: 0.5 },
  originAt: "minCorner" as const,
  boundsCenter: { x: 0, y: 1, z: 0 },
};

describe("render facts", () => {
  it("keeps the whole catalog's facts in the git-ignored .cache/pieces only", () => {
    const rel = relative(REPO_ROOT, PIECES_CACHE_DIR).split("\\").join("/");
    expect(rel).toBe(".cache/pieces");
    const ignored = readFileSync(join(REPO_ROOT, ".gitignore"), "utf8").split(/\r?\n/);
    expect(ignored).toContain(".cache/");
  });

  it("without TaleSpire measures nothing and writes nothing", async () => {
    const dir = join(REPO_ROOT, ".cache", "test-facts-never-written");
    const err: string[] = [];
    const code = await renderFacts(
      parseArgs(["facts"]),
      { out: () => undefined, err: (s) => err.push(s) },
      { cwd: ".", appData: null, locate: () => Promise.resolve(null) },
      dir,
    );
    expect(code).toBe(1);
    expect(err.join("\n")).toMatch(/Nothing was measured/);
    expect(existsSync(dir)).toBe(false);
  });
});

describe("the piece shape table", () => {
  it("writes each shape by asset id, as core reads it, with its hash", () => {
    const against: ReadAgainst = { geom, mesh: "0a1b2c3d" };
    const end = (lo: number, hi: number, a: number) => ({ lo, hi, across: [-a, a] as const });
    const text = shapesFileText(
      [
        {
          piece: { asset: "aa", name: "Run", geom },
          against,
          kit: "Kit A",
          shape: {
            visible: { min: [-1.0004, -0.01, -0.25], max: [1, 2.01, 0.25] },
            long: "x",
            ends: { N: end(0, 2, 1), E: end(0.1, 1.9, 0.25), S: end(0, 2, 1), W: end(0, 2, 0.25) },
            slope: 0.1234,
            outline: "straight",
            shape: "panel",
            colour: { family: "grey", value: "mid", rgb: [128, 128, 128] },
            front: { side: "N", confidence: 0.25 },
            area: 9,
          },
        },
      ],
      [{ asset: "bb", name: "Unread", geom }],
    );
    expect(text).toContain(
      [
        `  "aa": {`,
        `    name: "Run",`,
        `    visible: [-1, -0.01, -0.25, 1, 2.01, 0.25],`,
        `    ends: {`,
        `      N: [0, 2, -1, 1],`,
        `      E: [0.1, 1.9, -0.25, 0.25],`,
        `      S: [0, 2, -1, 1],`,
        `      W: [0, 2, -0.25, 0.25],`,
        `    },`,
        `    slope: 0.123,`,
        `    outline: "straight",`,
        `    shape: "panel",`,
        `    colour: "grey/mid",`,
        `    front: ["N", 0.25],`,
        `    kit: "Kit A",`,
        `    size: [2, 2, 0.5],`,
        `    mesh: "0a1b2c3d",`,
        `  },`,
      ].join("\n"),
    );
    expect(text).toContain(`export const UNREAD_SHAPES: readonly string[] = [\n  "bb", // Unread\n];`);
    expect(checkTableHash(text).ok).toBe(true);
  });
});

describe("the grown measuring run's writer", () => {
  const palettes = loadPalettes().palettes;
  /** The committed table's own readings, as the measuring run gives them to the writer. */
  function readings<T extends Measured, R>(
    table: Readonly<Record<string, T>>,
    pieces: readonly RestPiece[],
    reading: (m: T) => R,
  ): Array<{ piece: RestPiece; against: ReadAgainst; value: R }> {
    const byId = new Map(pieces.map((p) => [p.asset, p]));
    return Object.entries(table).map(([id, m]) => {
      const p = byId.get(id);
      if (!p) throw new Error(`${id} is not a palette piece`);
      const [x, y, z] = m.size;
      return {
        piece: { ...p, name: m.name },
        against: { geom: { ...p.geom, size: { x, y, z } }, mesh: m.mesh },
        value: reading(m),
      };
    });
  }
  const unread = (ids: readonly string[], pieces: readonly RestPiece[]): RestPiece[] =>
    ids.map((id) => pieces.find((p) => p.asset === id) ?? { asset: id, name: id, geom });
  const grid = (g: string) => {
    const r = parseRestGrid(g);
    if (!r) throw new Error(`grid ${g}`);
    return { nx: r.nx, nz: r.nz, heights: [...r.heights] };
  };

  it("writes the five tables generators 1-7 read, from their committed readings, byte for byte as committed", () => {
    const rests = restPieces(palettes);
    const hangs = hangPieces(palettes);
    const floors = coverPieces(palettes);
    const lines = linePieces(palettes);
    const written: Array<[string, string]> = [
      [
        RESTS_FILE,
        restsFileText(
          readings(MEASURED_RESTS, rests, (m) => m.rest).map((r) => ({ ...r, rest: r.value })),
          unread(UNREAD_RESTS, rests),
        ),
      ],
      [
        REST_GRIDS_FILE,
        restGridsFileText(
          readings(MEASURED_REST_GRIDS, rests, (m) => grid(m.grid)).map((r) => ({ ...r, grid: r.value })),
          unread(UNREAD_REST_GRIDS, rests),
        ),
      ],
      [
        HANG_GRIDS_FILE,
        hangGridsFileText(
          readings(HANG_GRIDS, hangs, (m) => grid(m.grid)).map((r) => ({ ...r, grid: r.value })),
          unread(UNREAD_HANG_GRIDS, hangs),
        ),
      ],
      [
        COVER_FILE,
        coverFileText(
          readings(MEASURED_HOLES, floors, (m) => m.hole).map((r) => ({ ...r, hole: r.value })),
          unread(UNREAD_HOLES, floors),
        ),
      ],
      [
        LINE_AXES_FILE,
        lineAxesFileText(
          readings(MEASURED_LINE_AXES, lines, (m) => m).map((r) => ({
            ...r,
            axis: {
              lo: [r.value.axis[0], r.value.axis[1], r.value.axis[2]] as const,
              hi: [r.value.axis[3], r.value.axis[4], r.value.axis[5]] as const,
              thick: r.value.thick,
            },
          })),
          unread(UNREAD_LINE_AXES, lines),
        ),
      ],
    ];
    for (const [file, text] of written) expect(text, file).toBe(readFileSync(file, "utf8"));
  });
});
