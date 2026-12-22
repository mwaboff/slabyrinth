/**
 * Generator 8's `tilesOnGrid`: every tile stored on the game's grid (half a tile across, a quarter up, quarter turns),
 * by the net behind every stage (compile/realize/tileGrid.ts): a part's tiles by one common vector toward closure, its
 * props with them, a prop resting on a moved tile re-seated, every move counted; and the encoder's offset keeps the
 * grid (whole tiles across, quarter tiles up), so a tile on the grid in the world is on it in the slab.
 */
import { describe, expect, it } from "vitest";
import type { Box3, PaletteVariant, PlacedAsset, Placement } from "../../../src/contracts/compiler";
import { compileResolved, realize } from "../../../src/compile";
import { placementBox } from "../../../src/compile/geometry";
import { noGridMoves, snapPlacementsToGrid } from "../../../src/compile/realize/tileGrid";
import { GENERATOR_VERSION } from "../../../src/contracts/plan";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { decodeDetailed, slabCodec } from "../../../src/slab";
import { snapTilePoint } from "../../../src/util/tileGrid";
import { loadPlan, type StoredPlan } from "../../fixtures";

const pal = bundledPalettes();

const geom = (size: [number, number, number], tile: boolean): PaletteVariant["geom"] => ({
  size: { x: size[0], y: size[1], z: size[2] },
  originAt: tile ? "minCorner" : "center",
  boundsCenter: { x: 0, y: size[1] / 2, z: 0 },
});

const WALL = geom([0.5, 2, 0.25], true);
const FLOOR = geom([1, 0.25, 1], true);
const PROP = geom([0.2, 0.2, 0.2], false);

/** Placements with their boxes, as realize would record them, and the net run over them. */
function net(
  items: Array<{
    x: number;
    y: number;
    z: number;
    g: PaletteVariant["geom"];
    element: string;
    rot?: number;
    asset?: string;
  }>,
  isOpen?: (cell: string) => boolean,
  refuses?: (b: Box3) => boolean,
) {
  const placed = new Map<Placement, PlacedAsset>();
  const turns = new Map<Placement, number>();
  const placements = items.map((it, i) => {
    const p: Placement = {
      asset: it.asset ?? `a${String(i)}`,
      x: it.x,
      y: it.y,
      z: it.z,
      rot: it.rot ?? 0,
      role: "feature",
      levelId: "l",
      source: { elementId: it.element },
    };
    placed.set(p, { name: p.asset, geom: it.g, box: placementBox(it.g, p.x, p.y, p.z, p.rot) });
    turns.set(p, p.rot);
    return p;
  });
  const gridMoves = noGridMoves();
  snapPlacementsToGrid(placements, {
    placed,
    turns,
    orientation: { rotSense: 1 },
    gridMoves,
    groups: new Map(),
    rebox: () => undefined,
    ...(isOpen ? { isOpen } : {}),
    ...(refuses ? { refuses } : {}),
  });
  const box = (i: number): Box3 => {
    const p = placements[i];
    const b = p ? placed.get(p)?.box : undefined;
    if (!b) throw new Error(`no box ${String(i)}`);
    return b;
  };
  return { placements, gridMoves, box };
}

const onGrid = (p: Placement): boolean => {
  const [x, y, z] = snapTilePoint(p.x, p.y, p.z);
  return Math.abs(x - p.x) < 1e-9 && Math.abs(y - p.y) < 1e-9 && Math.abs(z - p.z) < 1e-9 && p.rot % 90 === 0;
};

describe("the grid net (generator 8, tilesOnGrid)", () => {
  it("moves a run at pitch 0.5 offset .25 by one vector, so it stays touching (the game's own snap splits it)", () => {
    const xs = [0.25, 0.75, 1.25, 1.75];
    const { placements, gridMoves } = net(xs.map((x) => ({ x, y: 0, z: 0, g: WALL, element: "run" })));
    expect(placements.every(onGrid)).toBe(true);
    const moved = placements.map((p) => p.x);
    for (let i = 1; i < moved.length; i++) expect((moved[i] ?? 0) - (moved[i - 1] ?? 0)).toBeCloseTo(0.5, 9);
    expect(gridMoves.tiles).toBe(4);
    expect(gridMoves.parts).toBe(1);
    // drawn by the game tile by tile (half to even) the run would open a half-tile slit
    const game = xs.map((x) => snapTilePoint(x, 0, 0)[0]);
    expect(game.slice(1).some((x, i) => x - (game[i] ?? 0) > 0.5 + 1e-9)).toBe(true);
  });

  it("keeps two parts that meet end to end touching, never overlapped with faces in one plane", () => {
    const LONG = geom([1, 2, 0.25], true);
    const FLOOR4 = geom([4, 0.25, 4], true);
    const { box } = net([
      { x: -2, y: 0, z: -2, g: FLOOR4, element: "floor" },
      { x: 0.25, y: 0.25, z: 0, g: LONG, element: "runA" },
      { x: 1.25, y: 0.25, z: 0, g: LONG, element: "runB" },
    ]);
    // the game's own snap keeps them touching at 0..1 and 1..2; the net must do no worse
    expect(box(1).max.x).toBeCloseTo(box(2).min.x, 9);
    expect(box(2).max.x - box(1).min.x).toBeCloseTo(2, 9);
  });

  it("never moves a tile into a cell the game's own snap keeps it out of, even to make a joint", () => {
    // a half wall a quarter off the grid across a cell line, a wall beside it in the next cell: closing on that wall
    // would stand it into cell 0, where the game draws it in cell 1 (a street, a door's landing)
    const { placements, box } = net([
      { x: 0, y: 0, z: 0, g: WALL, element: "neighbour" },
      { x: 0.75, y: 0, z: 0, g: WALL, element: "plinth" },
    ]);
    expect(placements[1]?.x).toBe(1);
    expect(box(1).min.x).toBeGreaterThanOrEqual(1);
  });

  it("never moves a tile into the half of an open cell (a street) its own place and the game's snap leave free", () => {
    // a half wall stored at 1.25 across in a street cell, 0.25 short of the building at 2.0: the game draws it at
    // 1.0..1.5, half a tile off the building (a slit); closing on the building stands it at 1.5..2.0, which takes no
    // part of the street it did not stand in as laid
    const items = [
      { x: 2, y: 0, z: 0, g: WALL, element: "building" },
      { x: 1.25, y: 0, z: 0, g: WALL, element: "trim" },
    ];
    const street = (c: string): boolean => c.startsWith("1,");
    expect(net(items).placements[1]?.x).toBe(1.5);
    expect(net(items, street).placements[1]?.x).toBe(1.5);
  });

  it("joins stacked courses of different parts the same whichever is listed first", () => {
    const LONG = geom([1, 2, 0.25], true);
    const FLOOR4 = geom([4, 0.25, 4], true);
    const floor = { x: 0, y: 0, z: 0, g: FLOOR4, element: "floor" };
    const lower = { x: 0, y: 0.35, z: 0, g: LONG, element: "lower" };
    const upper = { x: 0, y: 2.35, z: 0, g: LONG, element: "upper" };
    const a = net([floor, lower, upper]);
    const b = net([floor, upper, lower]);
    expect([a.box(1).min.y, a.box(2).min.y]).toEqual([b.box(2).min.y, b.box(1).min.y]);
    // each course on what holds it
    expect(a.box(1).min.y).toBeCloseTo(a.box(0).max.y, 9);
    expect(a.box(2).min.y).toBeCloseTo(a.box(1).max.y, 9);
  });

  it("goes toward closure: down onto the floor that holds it, not up off it to the nearest point", () => {
    const { placements, box } = net([
      { x: 0, y: 0, z: 0, g: FLOOR, element: "floor" },
      { x: 0, y: 0.4, z: 0, g: WALL, element: "wall" },
    ]);
    // the floor's top is 0.25; the wall stored at 0.4 (nearest grid point 0.5) goes down to 0.25, onto it
    expect(placements[1]?.y).toBe(0.25);
    expect(box(1).min.y).toBeCloseTo(box(0).max.y, 9);
  });

  it("moves a part's props with its tiles, and re-seats another part's prop resting on a moved tile", () => {
    const { placements, gridMoves } = net([
      { x: 0.25, y: 0, z: 0, g: FLOOR, element: "deck" },
      { x: 1.25, y: 0, z: 0, g: FLOOR, element: "deck" },
      { x: 0.75, y: 0.25, z: 0.5, g: PROP, element: "deck" },
      { x: 3, y: 0.1, z: 3, g: FLOOR, element: "plinth" },
      { x: 3.5, y: 0.35, z: 3.5, g: PROP, element: "jug" },
    ]);
    expect(placements.filter((_, i) => i !== 2 && i !== 4).every(onGrid)).toBe(true);
    const [a, , prop, plinth, jug] = placements;
    // the deck's prop kept its place on the deck
    expect((prop?.x ?? 0) - (a?.x ?? 0)).toBeCloseTo(0.5, 9);
    // the plinth went down to 0 and the jug on its top with it
    expect(plinth?.y).toBe(0);
    expect(jug?.y).toBeCloseTo(0.25, 9);
    expect(gridMoves.props).toBe(1);
    expect(gridMoves.reseated).toBe(1);
  });

  it("lays a fill block stored a quarter plus 0.04 up where it still fills the slit between two wall courses", () => {
    // two courses of walls with a half-tile slit between them (2.0 to 2.5), filled by a block stored 0.04 high
    const BLOCK = geom([0.5, 0.5, 0.25], true);
    const { placements, box } = net([
      { x: 0, y: 0, z: 0, g: WALL, element: "lower" },
      { x: 0, y: 2.5, z: 0, g: WALL, element: "upper" },
      { x: 0, y: 2.04, z: 0, g: BLOCK, element: "fill" },
    ]);
    expect(placements[2]?.y).toBe(2);
    expect(box(2).min.y).toBeCloseTo(box(0).max.y, 9);
    expect(box(2).max.y).toBeCloseTo(box(1).min.y, 9);
  });

  it("keeps a prop fastened to a wall's face on it when the wall moves to the grid", () => {
    const THIN = geom([0.25, 2, 1], true);
    const { placements, box, gridMoves } = net([
      { x: 0.25, y: 0, z: 0, g: THIN, element: "wall" },
      { x: 0.6, y: 1, z: 0.5, g: PROP, element: "sconce" },
    ]);
    expect(placements[0]?.x).toBe(0);
    expect(box(1).min.x).toBeCloseTo(box(0).max.x, 9);
    expect(gridMoves.reseated).toBe(1);
  });

  it("moves the touching pieces of an element as a part, not the whole element by one vector", () => {
    // one element's two pieces far apart, each a quarter off the grid beside a wall on the grid: one closes left, the
    // other right (one vector for the element would open one of them a whole half tile)
    const { box } = net([
      { x: -0.5, y: 0, z: 0, g: WALL, element: "west" },
      { x: 0.25, y: 0, z: 0, g: WALL, element: "rock" },
      { x: 10.25, y: 0, z: 0, g: WALL, element: "rock" },
      { x: 11, y: 0, z: 0, g: WALL, element: "east" },
    ]);
    expect(box(1).min.x).toBeCloseTo(box(0).max.x, 9);
    expect(box(2).max.x).toBeCloseTo(box(3).min.x, 9);
  });

  it("never moves a tile into space the plan keeps clear where the game's own snap leaves it free", () => {
    const items = [
      { x: 0.25, y: 0, z: 0, g: WALL, element: "trim" },
      { x: 1, y: 0, z: 0, g: WALL, element: "wall" },
    ];
    // toward closure it would reach the wall at 1.0; the game draws it at 0..0.5
    expect(net(items).box(0).max.x).toBeCloseTo(1, 9);
    // the plan keeps 0.9 to 1.0 clear (a lane, a door's apron): it goes where the game draws it
    const kept = (b: Box3): boolean => b.max.x > 0.9 && b.min.x < 1;
    expect(net(items, undefined, kept).box(0).max.x).toBeCloseTo(0.5, 9);
  });

  it("keeps a thing hung on a rough piece's real face with it, inside the piece's box", () => {
    // a Cavern kit wall (its long faces stand up to about 0.4 inside its collider: palette/pieceShape.ts
    // faceRoughness) and a torch hung 0.3 inside the box's face, where the rock really is
    const ROCK = { asset: "39f5b1a9-6316-4d13-90d6-12a0bac9c38e", g: geom([2, 2, 1], true) };
    const items = [
      { x: 0, y: 0, z: 0.25, ...ROCK, element: "rock" },
      { x: 0.9, y: 1, z: 1.25 - 0.3 + 0.1, g: PROP, element: "torch" },
    ];
    const rough = net(items);
    expect(rough.placements[0]?.z).toBe(0);
    expect(rough.placements[1]?.z).toBeCloseTo(1.05 - 0.25, 9);
    expect(rough.gridMoves.reseated).toBe(1);
    // the same box with no measured shape: its face is its box, and the torch 0.3 inside it is not on that face
    const smooth = net(items.map(({ x, y, z, g, element }) => ({ x, y, z, g, element })));
    expect(smooth.placements[1]?.z).toBeCloseTo(1.05, 9);
  });

  it("keeps a thing hung under a moved tile hanging from it", () => {
    const BEAM = geom([2, 0.25, 0.5], true);
    // a beam stored 0.1 over the grid, a lantern hung from its underside (its top at the beam's foot)
    const { placements, box, gridMoves } = net([
      { x: 0, y: 2.1, z: 0, g: BEAM, element: "beam" },
      { x: 1, y: 2.1 - 0.2, z: 0.25, g: PROP, element: "lantern" },
    ]);
    expect(placements[0]?.y).toBe(2);
    expect(box(1).max.y).toBeCloseTo(box(0).min.y, 9);
    expect(gridMoves.reseated).toBe(1);
  });

  it("stores a tile turned off a quarter turn at the quarter turn the game draws it at, and counts it", () => {
    const { placements, gridMoves } = net([{ x: 0, y: 0, z: 0, g: WALL, element: "w", rot: 45 }]);
    expect(placements[0]?.rot).toBe(0);
    expect(gridMoves.turned).toBe(1);
  });

  it("puts every tile of the newest generator's builds on the grid at a quarter turn, and the slab keeps it", () => {
    for (const name of ["keep-dungeon-v8", "tern-cove-landing-v1", "heartroot-rift-v7"] as StoredPlan[]) {
      const plan = loadPlan(name, { generator: GENERATOR_VERSION });
      const resolved = resolvePlan(plan, pal);
      const set = realize(resolved, pal);
      const tiles = set.levels
        .flatMap((l) => l.placements)
        .filter((p) => set.placed.get(p)?.geom.originAt === "minCorner");
      expect(tiles.length).toBeGreaterThan(0);
      expect(tiles.filter((p) => !onGrid(p)).length, name).toBe(0);
      // the encoder's offset is a multiple of the grid: every tile in the slab is on it too
      const tileAssets = new Set(tiles.map((p) => p.asset.toLowerCase()));
      const bundle = compileResolved(resolved, pal, slabCodec, { createdAt: "t", plan });
      for (const c of bundle.chunks)
        for (const a of decodeDetailed(c.slab).assets) {
          if (!tileAssets.has(a.uuid.toLowerCase())) continue;
          expect([a.sx % 50, a.sz % 50, a.sy % 25, a.rot % 6], `${name} ${a.uuid}`).toEqual([0, 0, 0, 0]);
        }
    }
  });

  it("moves nothing at generator 7", () => {
    const plan = loadPlan("keep-dungeon-v8", { generator: 7 });
    const set = realize(resolvePlan(plan, pal), pal);
    expect(Object.values(set.gridMoves).every((n) => n === 0)).toBe(true);
  });
});
