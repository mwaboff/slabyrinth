/** Automatic 3D detail: what it draws follows how long the graphics card takes, and never swings to and fro. */
import { describe, expect, it } from "vitest";
import { AutoDetail, budgetsFor } from "./detail";

/**
 * A card that needs `msPerMillion` for a million triangles, and `pixels` ms for any frame, drawing `scene` millions
 * where the budget allows.
 */
function run(
  msPerMillion: number,
  frames: number,
  scene = Infinity,
  auto = new AutoDetail(),
  pixels = 0,
): number[] {
  const steps = [auto.step];
  for (let i = 0; i < frames; i++) {
    const drawn = Math.min(scene, auto.budgets.maxTriangles / 1e6);
    auto.measured(auto.step, pixels + drawn * msPerMillion, drawn * 1e6);
    if (auto.step !== steps.at(-1)) steps.push(auto.step);
  }
  return steps;
}

/** Automatic on a card that had no trouble with a light view: at the most detail. */
function atItsBest(): AutoDetail {
  const auto = new AutoDetail();
  run(1, 32, 0.1, auto);
  expect(auto.step).toBe(3);
  return auto;
}

describe("automatic detail: finding out what a card can draw", () => {
  it("starts with little, and a fast card is at 8 million triangles within half a second", () => {
    const auto = new AutoDetail();
    // blocks from where a tile is small, and no lighter copies, which would have to be made first
    expect(auto.budgets).toMatchObject({ maxTriangles: 500_000, maxDrawCalls: 1_500, maxErrorPx: 0 });
    expect(run(0.5, 24, Infinity, auto)).toEqual([0, 1, 2, 3]);
    expect(auto.budgets.maxTriangles).toBe(8_000_000);
    expect(auto.settled).toBe(false);
    run(0.5, 8, Infinity, auto);
    expect(auto.settled).toBe(true);
  });

  it("goes up as far as its frames stay quick, then back one and no further", () => {
    const auto = new AutoDetail();
    // 10 ms at one million, 30 at three
    expect(run(10, 2000, Infinity, auto)).toEqual([0, 1, 2, 1]);
    expect(auto.budgets.maxTriangles).toBe(1_000_000);
    expect(auto.settled).toBe(true);
    // what is near keeps its shape there: the far pieces become blocks first
    expect(auto.budgets.maxErrorPx).toBe(4);
  });

  it("a card far too slow (drawing in software) is known after three frames, and never gets a heavier one", () => {
    const auto = new AutoDetail();
    expect(run(600, 3, Infinity, auto)).toEqual([0]);
    expect(auto.settled).toBe(true);
    expect(run(600, 2000, Infinity, auto)).toEqual([0]);
  });

  it("a card that was asleep is not taken for a weak one: its first frames are slow, and mean nothing", () => {
    const auto = new AutoDetail();
    // measured: 30 ms a frame until the card's clock is up, then 7
    for (let i = 0; i < 100; i++) auto.measured(auto.step, i < 11 ? 30 : 7, 5e5);
    expect(auto.step).toBe(3);
  });

  it("a card whose time goes on the pixels gets its shapes: more triangles make its frames no slower", () => {
    const auto = new AutoDetail();
    expect(run(0.5, 5000, Infinity, auto, 30)).toEqual([0, 1, 2, 3]);
    expect(auto.settled).toBe(true);
  });
});

describe("automatic detail: a view heavier than the ones before", () => {
  it("goes down until the frames are quick, and stays", () => {
    // 20 ms at eight million, 7.5 at three
    expect(run(2.5, 2000, Infinity, atItsBest())).toEqual([3, 2]);
    expect(run(25, 2000, Infinity, atItsBest())).toEqual([3, 2, 1, 0]);
  });

  it("helps a very slow card after a few frames, not after sixteen", () => {
    expect(run(100, 3, Infinity, atItsBest())).toEqual([3, 2]);
  });

  it("takes a step down that does not help back, once: the pixels take the time", () => {
    expect(run(1, 5000, Infinity, atItsBest(), 60)).toEqual([3, 2, 3]);
    // where the first steps help and the last does not, only that one is taken back
    expect(run(10, 5000, Infinity, atItsBest(), 60)).toEqual([3, 2, 1, 0, 1]);
  });

  it("a step down that had next to nothing to leave out says nothing about the card: it goes on", () => {
    // 1.1 million in view, 27 ms: 25 at one million, 12 at half a million
    expect(run(25, 5000, 1.1, atItsBest())).toEqual([3, 2, 1, 0]);
  });

  it("a view turned from full parts to empty ones is not taken for fewer triangles that did not help", () => {
    // 20 ms a million; after the first step down, the last frame before each decision looks past the map
    const auto = atItsBest();
    for (let i = 1; i <= 2000; i++) {
      const drawn = Math.min(i > 16 && i % 16 === 0 ? 0.2 : 1.2, auto.budgets.maxTriangles / 1e6);
      auto.measured(auto.step, drawn * 20, drawn * 1e6);
    }
    expect(auto.step).toBe(0);
  });

  it("fewer triangles that did not help a light view are tried again for one with far more, and only then", () => {
    const auto = atItsBest();
    expect(run(5, 2000, 2, auto, 25)).toEqual([3, 2, 1, 2]);
    expect(run(5, 2000, 2.2, auto, 25)).toEqual([2]);
    expect(run(20, 2000, 3, auto, 5)).toEqual([2, 1]);
  });

  it("does not swing: a detail that was too slow is not gone back to, however quick the frames get", () => {
    const auto = atItsBest();
    run(2.5, 200, Infinity, auto);
    expect(auto.step).toBe(2);
    expect(run(2.5, 2000, 0.1, auto)).toEqual([2]);
  });

  it("one slow frame among quick ones changes nothing, nor does a late time from another step", () => {
    const auto = atItsBest();
    for (let i = 0; i < 160; i++) auto.measured(3, i % 8 === 0 ? 90 : 5, 3e6);
    expect(auto.step).toBe(3);
    for (let i = 0; i < 50; i++) auto.measured(2, 500, 3e6);
    expect(auto.step).toBe(3);
  });
});

describe("the chosen details", () => {
  it("do not follow the card", () => {
    const auto = new AutoDetail();
    run(100, 500, Infinity, auto);
    expect(budgetsFor("auto", auto).maxTriangles).toBe(500_000);
    expect(budgetsFor("high", auto)).toMatchObject({ errorPx: 0, shapesWithin: Infinity });
    expect(budgetsFor("medium", auto)).toMatchObject({ maxTriangles: 8_000_000, shapesWithin: Infinity });
    expect(budgetsFor("low", auto)).toMatchObject({ shapesWithin: 64, maxErrorPx: 2 });
  });
});
