/**
 * Which new pieces stand beside a palette piece in new maps (geom/relatives.ts), on an invented catalog: a palette's
 * own tile and prop under made-up names, sizes and shapes, and a twin of each that differs in one thing at a time.
 */
import { describe, expect, it } from "vitest";
import {
  bundledPalettes,
  pieceFacts,
  takesRelatives,
  type CatalogAsset,
  type Palette,
  type PaletteVariant,
} from "@slabyrinth/core";
import { RELATIVE, SHAPE_CLASSES, nameStem, relativesOf, type PieceShape } from "../src";

type Rgb = readonly [number, number, number];
const OTHER_SHAPE = SHAPE_CLASSES.find((c) => c !== "block") ?? "block";
interface Piece {
  asset: CatalogAsset;
  shape: PieceShape;
}

const ALL = Object.values(bundledPalettes().palettes).flatMap((p) =>
  Object.entries(p.roles).flatMap(([role, d]) => d.variants.map((v) => ({ role, v }))),
);
const rolesOf = (id: string): string[] => ALL.filter(({ v }) => v.asset === id).map(({ role }) => role);
/** The first bundled piece that passes: the rule asks the bundled palettes which pieces may have relatives. */
function paletteId(want: (v: PaletteVariant, roles: string[]) => boolean): string {
  const found = ALL.find(({ v }) => want(v, rolesOf(v.asset)));
  if (!found) throw new Error("no such palette piece");
  return found.v.asset;
}
const plain = (v: PaletteVariant): boolean =>
  Object.keys(pieceFacts(v.name)).length === 0 && (v.parts ?? []).length === 0;

const NEW = "11111111-0000-4000-8000-000000000001";
const RED: Rgb = [150, 60, 50];

/** The ends of a box: each side reached along its whole width and height. */
const whole = (x: number, y: number, z: number): PieceShape["ends"] => ({
  N: { lo: 0, hi: y, across: [0, x] },
  E: { lo: 0, hi: y, across: [0, z] },
  S: { lo: 0, hi: y, across: [0, x] },
  W: { lo: 0, hi: y, across: [0, z] },
});

function piece(
  uuid: string,
  name: string,
  o: {
    tile?: boolean;
    size?: [number, number, number];
    drawn?: [number, number, number];
    rgb?: Rgb | null;
    asset?: Partial<CatalogAsset>;
    shape?: Partial<PieceShape>;
  } = {},
): Piece {
  const tile = o.tile ?? true;
  const [x, y, z] = o.size ?? [1, 0.5, 1];
  const [dx, dy, dz] = o.drawn ?? [x, y, z];
  const colour =
    o.rgb === null ? {} : { colour: { family: "red", value: "mid", rgb: o.rgb ?? RED } as const };
  return {
    asset: {
      uuid,
      name,
      kind: tile ? "tile" : "prop",
      pack: "Test",
      packId: "test",
      folder: "Test kit",
      groupTag: "",
      tags: [],
      deprecated: false,
      interactable: false,
      size: { x, y, z },
      footprintCells: { x: Math.ceil(x), z: Math.ceil(z) },
      boundsCenter: tile ? { x: x / 2, y: y / 2, z: z / 2 } : { x: 0, y: y / 2, z: 0 },
      boundsMin: tile ? { x: 0, y: 0, z: 0 } : { x: -x / 2, y: 0, z: -z / 2 },
      originAt: tile ? "minCorner" : "center",
      ...o.asset,
    },
    shape: {
      visible: { min: [0, 0, 0], max: [dx, dy, dz] },
      long: null,
      ends: whole(dx, dy, dz),
      outline: "area",
      shape: "block",
      area: 4,
      ...colour,
      ...o.shape,
    },
  };
}

const TILE = paletteId((v, roles) => plain(v) && roles.every((r) => r.startsWith("floor.")));
const PROP = paletteId((v, roles) => plain(v) && roles.every((r) => r === "feature.crate"));
const tile = piece(TILE, "Test Floor 01");
const prop = piece(PROP, "test_box_01", { tile: false, size: [1, 1, 1] });

/** The relatives of a catalog of these pieces, as "new id: the palette piece's id". */
function joins(pieces: readonly Piece[], palettes: readonly Palette[] = []): Record<string, string> {
  const shapes = new Map(pieces.map((p) => [p.asset.uuid, p.shape]));
  const found = relativesOf({
    assets: pieces.map((p) => p.asset),
    shapeOf: (id) => shapes.get(id),
    palettes,
  });
  return Object.fromEntries(Object.entries(found).map(([id, r]) => [id, r.of]));
}

describe("a piece's name without its number", () => {
  it.each([
    ["Test Floor 01", "test floor"],
    ["TestFloor 1x1 02", "test floor"],
    ["test_wall_2x1_04", "test wall"],
    ["Test wall 1x2.5x1", "test wall"],
    ["test_cloth_06b", "test cloth"],
    ["Test Bone A", "test bone"],
    ["Test Floor Corner 01", "test floor corner"],
  ])("%s", (name, stem) => {
    expect(nameStem(name)).toBe(stem);
  });
});

describe("a new piece stands beside the palette piece it is a twin of", () => {
  it("tile and prop alike, with its own name, size and pivot", () => {
    const twin = piece(NEW, "Test Floor 02");
    expect(joins([tile, twin])).toEqual({ [NEW]: TILE });
    expect(joins([prop, piece(NEW, "test_box_02b", { tile: false, size: [1.2, 0.8, 1] })])).toEqual({
      [NEW]: PROP,
    });
    const found = relativesOf({
      assets: [tile.asset, twin.asset],
      shapeOf: () => tile.shape,
      palettes: [],
    });
    expect(found[NEW]).toEqual({
      of: TILE,
      name: "Test Floor 02",
      size: { x: 1, y: 0.5, z: 1 },
      originAt: "minCorner",
      boundsCenter: { x: 0.5, y: 0.25, z: 0.5 },
    });
  });

  it("the one nearest in colour, when several would do", () => {
    const other = paletteId(
      (v, roles) => plain(v) && v.asset !== TILE && roles.every((r) => /^floor\./.test(r)),
    );
    const near = piece(other, "Test Floor 03", { rgb: [156, 64, 54] });
    const twin = piece(NEW, "Test Floor 02", { rgb: [157, 65, 55] });
    expect(joins([tile, near, twin])).toEqual({ [NEW]: other });
    expect(joins([near, tile, piece(NEW, "Test Floor 02")])).toEqual({ [NEW]: TILE });
  });

  // each differs from a twin in one thing
  const nameless: Array<[string, Piece]> = [
    ["another thing's name", piece(NEW, "Test Floor Corner 02")],
    ["another kit", piece(NEW, "Test Floor 02", { asset: { folder: "Other kit" } })],
    ["another pack", piece(NEW, "Test Floor 02", { asset: { packId: "other" } })],
    ["another kind", piece(NEW, "Test Floor 02", { asset: { kind: "prop" } })],
    ["another pivot", piece(NEW, "Test Floor 02", { asset: { originAt: "other" } })],
    ["it opens or moves", piece(NEW, "Test Floor 02", { asset: { interactable: true } })],
    ["retired by the game", piece(NEW, "Test Floor 02", { asset: { deprecated: true } })],
    ["a tile a step taller", piece(NEW, "Test Floor 02", { size: [1, 0.55, 1], drawn: [1, 0.5, 1] })],
    ["a tile with a raised edge", piece(NEW, "Test Floor 02", { drawn: [1, 0.54, 1] })],
    ["another shape", piece(NEW, "Test Floor 02", { shape: { shape: OTHER_SHAPE } })],
    ["another front", piece(NEW, "Test Floor 02", { shape: { front: { side: "N", confidence: 1 } } })],
    ["no colour read", piece(NEW, "Test Floor 02", { rgb: null })],
    ["a tile of another shade", piece(NEW, "Test Floor 02", { rgb: [185, 85, 70] })],
    ["it gives light", piece(NEW, "Test Floor 02", { asset: { tags: ["stone", "Lights"] } })],
    ["it plays an effect", piece(NEW, "Test Floor 02", { asset: { tags: ["smoke_effect"] } })],
    ["it is a way through", piece(NEW, "Test Floor 02", { asset: { groupTag: "Hatch" } })],
    ["another outline", piece(NEW, "Test Floor 02", { shape: { outline: "straight" } })],
    ["a corner cut round", piece(NEW, "Test Floor 02", { shape: { rounded: "NE" } })],
    [
      "a corner cut straight",
      piece(NEW, "Test Floor 02", {
        shape: {
          ends: {
            ...whole(1, 0.5, 1),
            N: { lo: 0, hi: 0.5, across: [0, 0.8] },
            E: { lo: 0, hi: 0.5, across: [0.2, 1] },
          },
        },
      }),
    ],
  ];
  it.each(nameless)("not with %s", (_, other) => {
    expect(joins([tile, other])).toEqual({});
  });

  it("props may differ more than tiles, up to a quarter in size and the prop's colour bound", () => {
    const box = (size: [number, number, number], rgb: Rgb = RED): Piece =>
      piece(NEW, "test_box_02", { tile: false, size, rgb });
    expect(joins([prop, box([1.24, 1, 1], [185, 85, 70])])).toEqual({ [NEW]: PROP });
    expect(joins([prop, box([1.3, 1, 1])])).toEqual({});
    expect(joins([prop, box([1, 1, 1], [70, 70, 150])])).toEqual({});
    expect(RELATIVE.tile.colour).toBeLessThan(RELATIVE.prop.colour);
  });

  it("whatever else its tags say, and a prop whose outline is of no class", () => {
    const told = piece(NEW, "Test Floor 02", { asset: { tags: ["animation", "stone"] } });
    expect(joins([tile, told])).toEqual({ [NEW]: TILE });
    const box = (outline: PieceShape["outline"]): Piece =>
      piece(NEW, "test_box_02", { tile: false, size: [1, 1, 1], shape: { outline } });
    expect(joins([prop, box("other")])).toEqual({ [NEW]: PROP });
    expect(joins([prop, box("straight")])).toEqual({});
  });

  it("not when a plan could not hold it", () => {
    const thin = (uuid: string, name: string): Piece =>
      piece(uuid, name, { tile: false, size: [1, 0.001, 1] });
    expect(joins([thin(PROP, "test_box_01"), thin(NEW, "test_box_02")])).toEqual({});
  });

  it("not before it is measured", () => {
    const twin = piece(NEW, "Test Floor 02");
    const shapeOf = (id: string): PieceShape | undefined => (id === TILE ? tile.shape : undefined);
    expect(relativesOf({ assets: [tile.asset, twin.asset], shapeOf, palettes: [] })).toEqual({});
  });

  it("not when a palette names it already (the user's too, as a stand-in as well)", () => {
    const twin = piece(NEW, "Test Floor 02");
    const user = (v: Partial<PaletteVariant>): Palette =>
      ({ id: "mine", name: "Mine", roles: { "floor.stone_tile": { variants: [v] } } }) as unknown as Palette;
    expect(joins([tile, twin], [user({ asset: NEW })])).toEqual({});
    expect(joins([tile, twin], [user({ asset: TILE, alternates: [NEW] })])).toEqual({});
  });
});

describe("the pieces that never have relatives", () => {
  it("are those only in roles where a wrong one breaks a way, a light or a fit", () => {
    const never = new Set(
      ALL.filter(({ role }) => !takesRelatives(role)).map(({ role }) => role.split(".")[0]),
    );
    for (const family of "opening window stairs link light wall_light roof chimney joint marker ship stall".split(
      " ",
    ))
      expect(never).toContain(family);
    const door = paletteId((v, roles) => plain(v) && roles.every((r) => r.startsWith("opening.")));
    expect(joins([piece(door, "Test Door 01"), piece(NEW, "Test Door 02")])).toEqual({});
  });

  it("and those the code knows something about by sight, as a light or a front", () => {
    const known = paletteId(
      (v, roles) => !plain(v) && (v.parts ?? []).length === 0 && roles.some(takesRelatives),
    );
    expect(joins([piece(known, "Test Thing 01"), piece(NEW, "Test Thing 02")])).toEqual({});
  });
});
