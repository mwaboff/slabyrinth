/**
 * The game's tile grid (util/tileGrid.ts), as the paste tests measured it: x and z drawn on the nearest half tile, an
 * exact quarter going to the even half (+0.25 to 0, +0.75 to 1); heights on the nearest quarter tile, by the same rule.
 */
import { describe, expect, it } from "vitest";
import {
  TILE_GRID_ASSUMED,
  TILE_STEP_ACROSS,
  TILE_STEP_UP,
  snapTile,
  snapTilePoint,
  tileGridNeighbours,
  tileTurn,
} from "../../../src/util";

describe("the tile grid", () => {
  it("draws x and z on the nearest half tile, a quarter to the even half", () => {
    expect(
      [0, 0.25, 0.5, 0.75, 1.1, 1.25, -0.25, -0.75, 0.2499999].map((v) => snapTile(v, TILE_STEP_ACROSS)),
    ).toEqual([0, 0, 0.5, 1, 1, 1, 0, -1, 0]);
  });

  it("draws heights on the nearest quarter tile, an eighth to the even quarter", () => {
    expect([0.1, 0.125, 0.375, 1.9, 2.06].map((v) => snapTile(v, TILE_STEP_UP))).toEqual([0, 0, 0.5, 2, 2]);
    expect(snapTilePoint(0.3, 1.13, -0.74)).toEqual([0.5, 1.25, -0.5]);
  });

  it("names the grid points either side of a coordinate, one when it is on the grid", () => {
    expect(tileGridNeighbours(1.3, TILE_STEP_ACROSS)).toEqual([1, 1.5]);
    expect(tileGridNeighbours(1.925, TILE_STEP_UP)).toEqual([1.75, 2]);
    expect(tileGridNeighbours(-0.25, TILE_STEP_ACROSS)).toEqual([-0.5, 0]);
    expect(tileGridNeighbours(2, TILE_STEP_UP)).toEqual([2]);
  });

  it("draws a tile's turn at the quarter turn at or below it", () => {
    expect([0, 15, 45, 89, 90, 135, 270, 359, 360, -45].map((d) => tileTurn(d))).toEqual([
      0, 0, 0, 0, 90, 90, 270, 270, 0, 270,
    ]);
  });

  it("draws 60° and 75° past a quarter at the quarter below, as measured (calibration 3)", () => {
    expect([60, 75, 150, 165, 345, -30].map((d) => tileTurn(d))).toEqual([0, 0, 90, 90, 270, 270]);
  });

  it("keeps the unmeasured rules (a height exactly on an eighth, same tiles overlapped) in one place, a flip away", () => {
    // what is assumed until a paste settles it (a slab's hundredths never hold an exact eighth; two same tiles
    // overlapped in one plane taken to flicker, so the joint closer steps none over another; two sections of one joined
    // part overlapped along their line taken not to, so the flicker check does not report them)
    expect(TILE_GRID_ASSUMED).toEqual({
      tieUp: "even",
      sameOverlapFlickers: true,
      sharedPlaneFlickers: true,
      sectionOverlapFlickers: false,
    });
    expect(snapTilePoint(0, 1.125, 0)).toEqual([0, 1, 0]);
    expect(snapTilePoint(0, 1.375, 0)).toEqual([0, 1.5, 0]);
    // the other answers, as the flip would draw them
    expect([1.125, 1.375, -0.125].map((v) => snapTile(v, TILE_STEP_UP, "down"))).toEqual([1, 1.25, -0.25]);
    expect([1.125, 1.375, -0.125].map((v) => snapTile(v, TILE_STEP_UP, "up"))).toEqual([1.25, 1.5, 0]);
    expect(snapTilePoint(0.25, 1.125, 0.75, "up")).toEqual([0, 1.25, 1]);
  });
});
