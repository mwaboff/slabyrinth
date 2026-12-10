/**
 * find_pieces (generator 8, tools-1.14.0): the piece index over a small made-up catalog (no names or ids from the
 * game) and the tool through the real executor. Zero hits say so, ids are short and unique, the filters work, the
 * digest stays under its ceiling, the tool exists only for conversations shown it, and no input makes it throw.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NO_PIECE_LIST } from "../../../src/agent/toolRun/findPieces";
import {
  ABOUT_SIZE,
  LIKE_SIZE,
  DIGEST_MAX_CHARS,
  PIECE_COLOURS,
  PIECE_PAGE,
  PIECE_SHAPES,
  TOOLS_VERSION,
  conversationHasTool,
  createPieceIndex,
  createToolExecutor,
  toolsForConversation,
  type AgentToolContext,
  type PieceFacts,
  type PieceIndex,
} from "../../../src/agent";
import { PIECE_COLOUR_FAMILIES, PIECE_SHAPE_CLASSES } from "../../../src/catalog";
import type { CatalogAsset, Palette } from "../../../src/contracts/compiler";
import { bundledPalettes } from "../../../src/palette";
import { MEASURED_SHAPES } from "../../../src/palette/pieceShapes";

let n = 0;
const uuid = (hex8: string, rest = ""): string => {
  const tail = (rest + String(++n).padStart(12, "0")).slice(-12);
  return `${hex8}-0000-4000-8000-${tail}`;
};

function asset(o: Partial<CatalogAsset> & { uuid: string; name: string }): CatalogAsset {
  return {
    kind: "prop",
    pack: "Setting One",
    packId: "p1",
    folder: "Kit Alpha",
    groupTag: "",
    tags: [],
    deprecated: false,
    interactable: false,
    size: { x: 1, y: 1, z: 1 },
    footprintCells: { x: 1, z: 1 },
    boundsCenter: { x: 0, y: 0.5, z: 0 },
    boundsMin: { x: -0.5, y: 0, z: -0.5 },
    originAt: "center",
    ...o,
  };
}

/** Facts of a box of `size` (x, y, z) on its collider, of a shape and colour. */
function facts(
  size: readonly [number, number, number],
  shape: PieceFacts["shape"],
  colour?: PieceFacts["colour"],
  front?: PieceFacts["front"],
): PieceFacts {
  const [x, y, z] = size;
  const end = (across: number) => ({ lo: 0, hi: y, across: [-across / 2, across / 2] as const });
  return {
    visible: { min: [-x / 2, 0, -z / 2], max: [x / 2, y, z / 2] },
    ends: { N: end(x), S: end(x), E: end(z), W: end(z) },
    shape,
    ...(colour ? { colour } : {}),
    ...(front ? { front } : {}),
  };
}

const A = {
  wheel: asset({ uuid: uuid("a1000001"), name: "Spoked Wheel 01", tags: ["wood"] }),
  disc: asset({ uuid: uuid("a1000002"), name: "Bronze Disc", folder: "Kit Beta" }),
  pole: asset({ uuid: uuid("a1000003"), name: "Tall Pole", kind: "tile", size: { x: 0.25, y: 3, z: 0.25 } }),
  plank: asset({ uuid: uuid("a1000004"), name: "Long Plank", size: { x: 3, y: 0.2, z: 0.5 } }),
  lamp: asset({ uuid: uuid("a1000005"), name: "Hanging Lamp" }),
  slab: asset({ uuid: uuid("a1000006"), name: "Grey Slab", kind: "tile", size: { x: 2, y: 0.25, z: 2 } }),
  cap: asset({ uuid: uuid("a1000007"), name: "Trim Piece", kind: "tile", folder: "Kit Gamma" }),
  old: asset({ uuid: uuid("a1000008"), name: "Old Wheel", deprecated: true }),
  // two ids sharing their first 9 hex digits
  twinA: asset({ uuid: "b2b2b2b2-c000-4000-8000-000000000001", name: "Twin A" }),
  twinB: asset({ uuid: "b2b2b2b2-c100-4000-8000-000000000002", name: "Twin B", pack: "Setting Two" }),
};

const FACTS: Record<string, PieceFacts> = {
  [A.wheel.uuid]: facts(
    [1, 1, 0.2],
    "upright_round",
    { family: "brown", value: "mid" },
    { side: "S", confidence: 0.6 },
  ),
  [A.disc.uuid]: facts([1.1, 1.1, 0.25], "upright_round", { family: "orange", value: "dark" }),
  [A.pole.uuid]: facts([0.25, 3, 0.25], "post", { family: "grey", value: "dark" }),
  [A.plank.uuid]: facts(
    [3, 0.2, 0.5],
    "long",
    { family: "brown", value: "light" },
    { side: "N", confidence: 0.1 },
  ),
  [A.slab.uuid]: facts([2, 0.25, 2], "flat", { family: "grey", value: "mid" }),
  [A.cap.uuid]: facts([1, 0.3, 1], "block", { family: "grey", value: "mid" }),
};

const KITS = {
  "Kit Gamma": {
    kits: [
      {
        height: 2,
        surfaces: { straight: [A.slab.uuid], inner: [], outer: [], curve: [], end: [] },
        joints: { straight: [], inner: [], outer: [], curve: [], end: [{ piece: A.cap.uuid }] },
      },
    ],
  },
};

const index = (): PieceIndex =>
  createPieceIndex({ assets: Object.values(A), facts: FACTS, kits: KITS, palettes: {} });

/** The hit lines of an answer (its header and "no piece" lines left out). */
const hitLines = (lines: readonly string[]): string[] => lines.filter((l) => l.includes(" | "));
const ids = (lines: readonly string[]): string[] => hitLines(lines).map((l) => l.split(" | ")[0] ?? "");
const names = (lines: readonly string[]): string[] => hitLines(lines).map((l) => l.split(" | ")[1] ?? "");
/** The clause an answer carries while some pieces are unmeasured (6 of the 9 searchable pieces here are measured). */
const SO_FAR = "(shape and colour known for 6 of 9 pieces so far)";

describe("the piece index", () => {
  it("names the contract's shapes and colours after the measured classes and families", () => {
    expect([...PIECE_SHAPES]).toEqual([...PIECE_SHAPE_CLASSES, "glow"]);
    expect([...PIECE_COLOURS]).toEqual(["dark", "light", ...PIECE_COLOUR_FAMILIES, "metal", "wood", "stone"]);
  });

  it("says plainly when nothing matches, with the nearest by the other filters", () => {
    const one = index().search({ words: "zeppelinoid" });
    expect(one.total).toBe(0);
    expect(one.lines[0]).toBe("No piece matches all of that.");
    const two = index().search({ words: "zeppelinoid", shape: "upright_round" });
    expect(two.total).toBe(0);
    expect(two.lines[0]).toBe(`No piece matches all of that. ${SO_FAR} Nearest by shape:`);
    expect(names(two.lines.slice(1)).sort()).toEqual(["Bronze Disc", "Spoked Wheel 01"]);
    const three = index().search({ shape: "post", colour: "red", kind: "tile" });
    expect(three.lines[0]).toBe(`No piece matches all of that. ${SO_FAR} Nearest by shape and kind:`);
    expect(names(three.lines.slice(1))).toEqual(["Tall Pole"]);
    // one loose filter: a near word is offered
    // words or a use with no word in them, or a size with no side, are filters that match nothing: never the digest
    for (const q of [{ words: "a of the" }, { words: "" }, { use: "x y" }, { size: {} }]) {
      const r = index().search(q);
      expect(r.digest, JSON.stringify(q)).toBeUndefined();
      expect(r.lines, JSON.stringify(q)).toEqual(["No piece matches all of that."]);
    }
    expect(index().search({ words: "the", shape: "post" }).lines[0]).toBe(
      `No piece matches all of that. ${SO_FAR} Nearest by shape:`,
    );
    const loose = index().search({ words: "wheelz" });
    expect(loose.lines[0]).toBe("No piece matches all of that. Nearest by parts of your words:");
    // the other loosened answers say what was loosened, in the code's own numbers
    expect(index().search({ size: { about: [2.9, 0.35, 2.9] } }).lines[0]).toBe(
      `No piece matches all of that. Nearest within ${String(Math.round(200 * ABOUT_SIZE))} % of your size:`,
    );
  });

  it("never lets a two-letter word of a name match inside a longer search word", () => {
    const p = createPieceIndex({
      assets: [asset({ uuid: "f1000001-0000-4000-8000-000000000001", name: "Hook On Wall" })],
    });
    // "button" holds "on": no near answer may come of that alone
    expect(p.search({ words: "button" }).lines).toEqual(["No piece matches all of that."]);
    // a word of three letters or more still counts loosely
    expect(names(p.search({ words: "hooks" }).lines)).toEqual(["Hook On Wall"]);
    expect(p.search({ words: "wallpaper" }).lines[0]).toBe(
      "No piece matches all of that. Nearest by parts of your words:",
    );
  });

  it("says how many pieces are measured when a measured filter passed over the rest, and only then", () => {
    const p = index();
    expect(p.search({ shape: "post" }).lines[0]).toBe(`1 piece matches ${SO_FAR}:`);
    expect(p.search({ colour: "brown" }).lines[0]).toBe(`2 pieces match ${SO_FAR}:`);
    // glow and the material colours are told by words, kind and size by the catalog: nothing passed over
    expect(p.search({ shape: "glow" }).lines[0]).toBe("1 piece matches:");
    expect(p.search({ colour: "wood" }).lines[0]).toBe("2 pieces match:");
    expect(p.search({ kind: "tile" }).lines[0]).toBe("3 pieces match:");
    // everything measured: no clause
    const all = createPieceIndex({ assets: [A.wheel, A.disc], facts: FACTS });
    expect(all.search({ shape: "upright_round" }).lines[0]).toBe("2 pieces match:");
  });

  it("says when `like` names a piece not measured yet, which is then compared by size only", () => {
    const p = index();
    const r = p.search({ like: "a1000005" });
    expect(r.lines[0]).toBe("2 pieces match (a1000005 is not measured yet, so it is compared by size only):");
    expect(names(r.lines)).toEqual(["Twin A", "Twin B"]);
    const taller = asset({
      uuid: "f2000001-0000-4000-8000-000000000001",
      name: "Tall Box",
      size: { x: 1, y: 1.7, z: 1 },
    });
    const none = createPieceIndex({ assets: [A.lamp, taller], facts: FACTS }).search({ like: "a1000005" });
    expect(none.lines[0]).toBe(
      "No piece matches all of that. (a1000005 is not measured yet, so it is compared by size only) Nearest within 80 % of its size:",
    );
  });

  it("shows each piece by the shortest unique prefix of 8 or more hex digits, and takes it back", () => {
    const pieces = index();
    const twins = pieces.search({ words: "twin" });
    expect(ids(twins.lines).sort()).toEqual(["b2b2b2b2c0", "b2b2b2b2c1"]);
    const all = Object.values(A).filter((a) => !a.deprecated);
    const shown = all.flatMap((a) => ids(pieces.search({ words: a.name }).lines));
    for (const id of shown) {
      expect(id).toMatch(/^[0-9a-f]{8,32}$/);
      expect(pieces.snapshot(id)?.id).toBeDefined();
    }
    expect(pieces.snapshot("a1000001")?.name).toBe("Spoked Wheel 01");
    expect(pieces.snapshot(A.wheel.uuid.toUpperCase())?.id).toBe(A.wheel.uuid);
    // ambiguous, too short, not hex: no piece
    expect(pieces.snapshot("b2b2b2b2")).toBeNull();
    expect(pieces.snapshot("a100000")).toBeNull();
    expect(pieces.snapshot("zzzzzzzz")).toBeNull();
    // a deprecated piece is never offered, but its id stays one piece
    expect(names(pieces.search({ words: "wheel" }).lines)).not.toContain("Old Wheel");
    expect(pieces.snapshot("a1000008")?.name).toBe("Old Wheel");
  });

  it("filters by measured shape, glow by name, kind and colour (family, value, material words)", () => {
    const p = index();
    expect(names(p.search({ shape: "upright_round" }).lines)).toEqual(["Bronze Disc", "Spoked Wheel 01"]);
    expect(names(p.search({ shape: "glow" }).lines)).toEqual(["Hanging Lamp"]);
    expect(names(p.search({ kind: "tile", shape: "flat" }).lines)).toEqual(["Grey Slab"]);
    expect(names(p.search({ colour: "brown" }).lines)).toEqual(["Long Plank", "Spoked Wheel 01"]);
    expect(names(p.search({ colour: "dark" }).lines)).toEqual(["Bronze Disc", "Tall Pole"]);
    expect(names(p.search({ colour: "light" }).lines)).toEqual(["Long Plank"]);
    expect(names(p.search({ colour: "metal" }).lines)).toEqual(["Bronze Disc"]);
    expect(names(p.search({ colour: "wood" }).lines)).toEqual(["Long Plank", "Spoked Wheel 01"]);
  });

  it("filters by size within 30 % either way round, and by min and max", () => {
    const p = index();
    expect(names(p.search({ size: { about: [0.2, 1, 1] } }).lines)).toEqual([
      "Spoked Wheel 01",
      "Bronze Disc",
    ]);
    expect(names(p.search({ size: { about: [0.5, 0.2, 3] } }).lines)).toEqual(["Long Plank"]);
    expect(p.search({ size: { about: [0.5, 0.2, 4.5] } }).total).toBe(0);
    expect(names(p.search({ size: { min: [0, 2, 0] } }).lines)).toEqual(["Tall Pole"]);
    expect(names(p.search({ size: { max: [1, 0.3, 1] }, kind: "tile" }).lines)).toEqual(["Trim Piece"]);
  });

  it("matches words through stems and synonyms, use through words, measured shapes and kit joints", () => {
    const p = index();
    // "wheels" is a plural, "disc" a synonym of wheel: both round pieces, the named one first
    expect(names(p.search({ words: "wheels" }).lines)).toEqual(["Spoked Wheel 01", "Bronze Disc"]);
    expect(names(p.search({ words: "beam" }).lines)).toEqual(["Long Plank"]);
    // kit words count too
    expect(names(p.search({ words: "beta" }).lines)).toEqual(["Bronze Disc"]);
    // a support: the pole is a post; a cap: the kit table lists the trim piece closing an end joint
    expect(names(p.search({ use: "a support" }).lines)).toContain("Tall Pole");
    expect(names(p.search({ use: "a cap" }).lines)[0]).toBe("Trim Piece");
    expect(p.snapshot(A.slab.uuid)?.kit).toBe("Kit Gamma 2.00");
  });

  it("finds pieces like one: same shape class and colour family, size within 40 %", () => {
    const p = index();
    expect(p.search({ like: "a1000002" }).total).toBe(0);
    // the wheel is the same class and size but another colour: only the nearest
    expect(p.search({ like: "a1000002" }).lines[0]).toBe(
      `No piece matches all of that. ${SO_FAR} Nearest of the same shape, any colour, size within ${String(Math.round(200 * LIKE_SIZE))} %:`,
    );
    expect(names(p.search({ like: "a1000002" }).lines.slice(1))).toEqual(["Spoked Wheel 01"]);
    const same = createPieceIndex({
      assets: [...Object.values(A), asset({ uuid: "a100000a-0000-4000-8000-000000000001", name: "Cog" })],
      facts: {
        ...FACTS,
        "a100000a-0000-4000-8000-000000000001": facts([1.2, 1.2, 0.3], "upright_round", {
          family: "orange",
          value: "mid",
        }),
      },
    });
    expect(names(same.search({ like: "a1000002" }).lines)).toEqual(["Cog"]);
  });

  it("lists the pieces a theme's palettes name", () => {
    const palette = {
      schema: "slabyrinth/palette@1",
      id: "mine",
      name: "Mine",
      defaults: { floor: "stone", wallStyle: "stone" },
      roles: {
        "feature.x": {
          variants: [
            {
              asset: A.pole.uuid,
              geom: { size: A.pole.size, originAt: "center", boundsCenter: A.pole.boundsCenter },
            },
          ],
        },
      },
    } as unknown as Palette;
    const p = createPieceIndex({ assets: Object.values(A), palettes: { mine: palette } });
    expect(names(p.search({ theme: "mine" }).lines)).toEqual(["Tall Pole"]);
  });

  it("writes one line per hit: id | name | kind | size | shape, colour, front", () => {
    const [header, line] = index().search({ words: "spoked" }).lines;
    expect(header).toBe("1 piece matches:");
    expect(line).toBe(
      "a1000001 | Spoked Wheel 01 | prop | 1 × 1 × 0.2 | upright_round, brown, wood, front S",
    );
    expect(index().search({ words: "plank" }).lines[1]).toMatch(/\| long, light brown, wood, front unsure$/);
    expect(index().search({ words: "lamp" }).lines[1]).toMatch(/\| 1 × 1 × 1 \| not measured, glow$/);
  });

  it("pages 12 hits at a time", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      asset({
        uuid: `c${String(i).padStart(7, "0")}-0000-4000-8000-000000000000`,
        name: `Crate ${String(i)}`,
      }),
    );
    const p = createPieceIndex({ assets: many });
    const one = p.search({ words: "crate" });
    const three = p.search({ words: "crate", page: 3 });
    expect(one.total).toBe(30);
    expect(one.lines[0]).toBe("30 pieces match; page 1 of 3, 12 a page:");
    expect(hitLines(one.lines)).toHaveLength(PIECE_PAGE);
    expect(hitLines(three.lines)).toHaveLength(6);
    const all = [...one.lines, ...p.search({ words: "crate", page: 2 }).lines, ...three.lines];
    expect(new Set(hitLines(all)).size).toBe(30);
    expect(p.search({ words: "crate", page: 4 }).lines).toEqual([]);
  });

  it("snapshots a piece: the catalog's collider, the measured box and ends, its kit and a descriptor", () => {
    const s = index().snapshot("a1000001");
    expect(s).toEqual({
      id: A.wheel.uuid,
      name: "Spoked Wheel 01",
      kind: "prop",
      size: { x: 1, y: 1, z: 1 },
      originAt: "center",
      boundsCenter: { x: 0, y: 0.5, z: 0 },
      visible: { min: { x: -0.5, y: 0, z: -0.1 }, max: { x: 0.5, y: 1, z: 0.1 } },
      ends: {
        N: { lo: 0, hi: 1, across: [-0.5, 0.5] },
        S: { lo: 0, hi: 1, across: [-0.5, 0.5] },
        E: { lo: 0, hi: 1, across: [-0.1, 0.1] },
        W: { lo: 0, hi: 1, across: [-0.1, 0.1] },
      },
      like: ["upright_round", "brown", "wood", "spoked", "wheel"],
    });
    // unmeasured: the catalog's facts only
    expect(index().snapshot("a1000005")).toEqual({
      id: A.lamp.uuid,
      name: "Hanging Lamp",
      kind: "prop",
      size: { x: 1, y: 1, z: 1 },
      originAt: "center",
      boundsCenter: { x: 0, y: 0.5, z: 0 },
      like: ["hanging", "lamp"],
    });
  });

  it("reads a bundled palette piece's committed measurement when the user has none, on its own collider only", () => {
    const [id, m] = Object.entries(MEASURED_SHAPES)[0] ?? [];
    if (!id || !m) throw new Error("no committed shapes");
    const size = { x: m.size[0], y: m.size[1], z: m.size[2] };
    const on = createPieceIndex({ assets: [asset({ uuid: id, name: "Measured One", size })] });
    expect(on.snapshot(id)?.visible?.max.y).toBe(m.visible[4]);
    expect(on.search({ shape: m.shape }).total).toBe(1);
    const off = createPieceIndex({
      assets: [asset({ uuid: id, name: "Measured One", size: { ...size, y: size.y + 1 } })],
    });
    expect(off.snapshot(id)?.visible).toBeUndefined();
  });
});

describe("the digest", () => {
  it("answers a search with no filter: shape classes, colour families and kits by setting", () => {
    const d = index().search({});
    expect(d.total).toBe(9);
    expect(d.lines).toEqual([]);
    const text = d.digest ?? "";
    expect(text).toMatch(
      /^PIECE DIGEST: 9 pieces in your catalog \(6 props, 3 tiles\); shape and colour measured on 6/,
    );
    expect(text).toContain("- upright_round 2: Bronze Disc; Spoked Wheel 01");
    expect(text).toContain("- glow 1 (by name): Hanging Lamp");
    expect(text).toContain("- metal 1 (by name): Bronze Disc");
    expect(text).toContain("- Setting One (3 kits): Kit Alpha 6, Kit Beta 1, Kit Gamma 1");
    expect(text).toContain("- Setting Two (1 kit): Kit Alpha 1");
    // a page alone is no filter
    expect(index().search({ page: 2 }).digest).toBe(text);
  });

  it(`stays under ${String(DIGEST_MAX_CHARS)} characters (about 1,500 tokens) on a catalog far larger than the game's`, () => {
    const shapes = PIECE_SHAPE_CLASSES;
    const assets: CatalogAsset[] = [];
    const f: Record<string, PieceFacts> = {};
    for (let i = 0; i < 8000; i++) {
      const id = `${i.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`;
      assets.push(
        asset({
          uuid: id,
          name: `A rather long made-up piece name number ${String(i)} with words`,
          folder: `Made-up kit folder number ${String(i % 400)}`,
          pack: `Setting ${String(i % 5)} with a long name`,
          tags: ["metal", "wood", "stone", "lamp"],
        }),
      );
      f[id] = facts([1, 1, 1], shapes[i % shapes.length] ?? "block", {
        family: PIECE_COLOUR_FAMILIES[i % PIECE_COLOUR_FAMILIES.length] ?? "grey",
        value: i % 3 === 0 ? "dark" : i % 3 === 1 ? "light" : "mid",
      });
    }
    const text = createPieceIndex({ assets, facts: f }).search({}).digest ?? "";
    expect(text.length).toBeGreaterThan(1000);
    expect(text.length).toBeLessThanOrEqual(DIGEST_MAX_CHARS);
    expect(Math.ceil(text.length / 4)).toBeLessThanOrEqual(1500);
  });
});

// ───────────────────────────── the tool ─────────────────────────────

const exec = createToolExecutor();

function ctx(over: Partial<AgentToolContext> = {}): AgentToolContext {
  return {
    plan: null,
    head: 0,
    brief: {},
    renderImage: null,
    estimate: () => null,
    catalog: { themes: [{ id: "stone_dungeon", name: "Stone dungeon" }], featureCoverage: () => ({}) },
    newSeed: () => 1,
    newPlanId: () => "00000000-0000-4000-8000-000000000001",
    palettes: bundledPalettes(),
    toolsVersion: TOOLS_VERSION,
    pieces: index(),
    ...over,
  };
}

const text = (o: { content: Array<{ type: string; text?: string }> }): string =>
  o.content.flatMap((c) => (c.type === "text" ? [c.text ?? ""] : [])).join("\n");

describe("find_pieces, the tool", () => {
  it("is offered from tools-1.14.0 (generator 8's texts), never on the released lists of generator 7", () => {
    expect(TOOLS_VERSION).toBe("tools-1.14.0");
    expect(toolsForConversation(true).at(-1)?.name).toBe("find_pieces");
    expect(conversationHasTool("find_pieces", true, "tools-1.14.0")).toBe(true);
    expect(conversationHasTool("find_pieces", false, "tools-1.14.0")).toBe(true);
    for (const v of ["tools-1.13.0", "tools-1.12.0", "tools-1.7.0"])
      expect(conversationHasTool("find_pieces", true, v), v).toBe(false);
  });

  it("answers a conversation on a released tool list as for a tool it was never given", async () => {
    for (const toolsVersion of ["tools-1.13.0", "tools-1.12.0", undefined]) {
      const c = ctx();
      if (toolsVersion === undefined) delete c.toolsVersion;
      else c.toolsVersion = toolsVersion;
      const o = await exec(c, "find_pieces", {});
      expect(o.ok, String(toolsVersion)).toBe(false);
      expect(text(o)).toContain('there is no tool \\"find_pieces\\"');
    }
  });

  it("gives the digest first, then pages of hits, and says when a page is past the end", async () => {
    expect(text(await exec(ctx(), "find_pieces", {}))).toMatch(/^PIECE DIGEST: /);
    const hits = await exec(ctx(), "find_pieces", { shape: "upright_round" });
    expect(hits.ok).toBe(true);
    expect(text(hits).split("\n")[0]).toBe(`2 pieces match ${SO_FAR}:`);
    expect(text(await exec(ctx(), "find_pieces", { shape: "upright_round", page: 2 }))).toBe(
      "Page 2 is past the last page (1): 2 pieces match.",
    );
    expect(text(await exec(ctx(), "find_pieces", { words: "nothing like it" }))).toBe(
      "No piece matches all of that.",
    );
  });

  it("refuses an unknown theme, an id that is no one piece, and bad input, in the rejection format", async () => {
    const theme = await exec(ctx(), "find_pieces", { theme: "nowhere" });
    expect(theme.ok).toBe(false);
    expect(text(theme)).toContain('"code":"theme_unknown"');
    const like = await exec(ctx(), "find_pieces", { like: "b2b2b2b2" });
    expect(text(like)).toContain('"code":"piece_unknown","path":"/like"');
    const shape = await exec(ctx(), "find_pieces", { shape: "triangular" });
    expect(text(shape)).toContain("valid: round, curved");
    expect(text(shape)).toContain(
      "REJECTED: nothing was applied; there is still no plan. Fix all errors and call find_pieces again.",
    );
    const size = await exec(ctx(), "find_pieces", { size: { about: [1, 2] } });
    expect(size.ok).toBe(false);
  });

  it("says so without a piece list (one plain answer, absent or null alike), and when the index fails inside the app", async () => {
    const none = await exec(ctx({ pieces: null }), "find_pieces", { shape: "round" });
    expect(none.ok).toBe(true);
    expect(text(none)).toBe(NO_PIECE_LIST);
    const absent = ctx();
    delete absent.pieces;
    expect(text(await exec(absent, "find_pieces", {}))).toBe(NO_PIECE_LIST);
    expect(NO_PIECE_LIST).toBe(
      "Piece search is not available now: the app has no list of TaleSpire's pieces on this computer (TaleSpire was not found, or its asset library could not be read or is still being read). Build with what the plan's words make and do not call find_pieces again this turn. If the GM wants pieces searched, tell them to check Settings › TaleSpire & assets.",
    );
    const errors: string[] = [];
    const broken: PieceIndex = {
      search: () => {
        throw new Error("boom");
      },
      snapshot: () => null,
    };
    const o = await createToolExecutor(undefined, (what) => errors.push(what))(
      ctx({ pieces: broken }),
      "find_pieces",
      { words: "x" },
    );
    expect(text(o)).toContain("the piece search failed inside the app");
    expect(errors).toEqual(["find_pieces failed"]);
  });

  it("shows pieces alone when the app draws them, and says what is known when it cannot", async () => {
    const plain = await exec(ctx(), "find_pieces", { show: ["a1000001"] });
    expect(text(plain)).toBe(
      "No picture: pictures of single pieces are not available here. What is known of them:\n" +
        "a1000001 | Spoked Wheel 01 | prop | 1 × 1 × 0.2 | upright_round, brown, wood, spoked, wheel",
    );
    const asked: string[][] = [];
    const drawn = await exec(
      ctx({
        pieces: { ...index(), sheet: (ids) => (asked.push(ids), Promise.resolve(new Uint8Array([1, 2, 3]))) },
      }),
      "find_pieces",
      { show: ["a1000001"], shape: "flat" },
    );
    expect(asked).toEqual([[A.wheel.uuid]]);
    expect(drawn.content.map((c) => c.type)).toEqual(["text", "text", "image"]);
  });

  it("never throws, whatever the input", async () => {
    await fc.assert(
      fc.asyncProperty(fc.anything(), async (input) => {
        const o = await exec(ctx(), "find_pieces", input);
        expect(o.content.length).toBeGreaterThan(0);
      }),
      { numRuns: 200 },
    );
    await fc.assert(
      fc.asyncProperty(
        fc.record(
          {
            words: fc.string({ maxLength: 80 }),
            shape: fc.constantFrom(...PIECE_SHAPES),
            colour: fc.constantFrom(...PIECE_COLOURS),
            kind: fc.constantFrom("tile" as const, "prop" as const),
            use: fc.string({ maxLength: 80 }),
            size: fc.record(
              {
                about: fc.tuple(
                  fc.double({ min: 0, max: 50, noNaN: true }),
                  fc.double({ min: 0, max: 50, noNaN: true }),
                  fc.double({ min: 0, max: 50, noNaN: true }),
                ),
              },
              { requiredKeys: [] },
            ),
            page: fc.integer({ min: 1, max: 20 }),
          },
          { requiredKeys: [] },
        ),
        async (input) => {
          const o = await exec(ctx(), "find_pieces", input);
          expect(o.ok).toBe(true);
          expect(text(o).length).toBeGreaterThan(0);
        },
      ),
      { numRuns: 200 },
    );
  });
});
