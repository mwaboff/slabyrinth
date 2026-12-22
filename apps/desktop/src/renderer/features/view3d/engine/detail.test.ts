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

describe("automatic detail", () => {
  it("starts at 3 million triangles; a fast card goes up to 8, once", () => {
    expect(new AutoDetail().budgets.maxTriangles).toBe(3_000_000);
    const auto = new AutoDetail();
    expect(run(0.5, 500, Infinity, auto)).toEqual([2, 3]);
    expect(auto.budgets.maxTriangles).toBe(8_000_000);
  });

  it("a slow card steps down until its frames are quick, and stays", () => {
    const auto = new AutoDetail();
    // 30 ms at 3 million, 10 at one
    expect(run(10, 2000, Infinity, auto)).toEqual([2, 1]);
    expect(auto.budgets.maxTriangles).toBe(1_000_000);
    // one that is slower still ends at the least there is
    const slower = new AutoDetail();
    expect(run(40, 2000, Infinity, slower)).toEqual([2, 1, 0]);
    // at both, what is near keeps its shape: the far pieces become blocks first
    for (const b of [auto.budgets, slower.budgets]) expect(b.maxErrorPx).toBeLessThanOrEqual(4);
    expect(new AutoDetail().budgets.maxErrorPx).toBeGreaterThan(4);
  });

  it("a very slow card is helped after a few frames, not after sixteen", () => {
    expect(run(100, 3)).toEqual([2, 1]);
  });

  it("a good card that was idle is not taken for a weak one: its first frames are slow, and mean nothing", () => {
    const auto = new AutoDetail();
    // measured: 30 ms a frame until the card's clock is up, then 7
    for (let i = 0; i < 200; i++) auto.measured(auto.step, i % 100 < 11 ? 30 : 7, 3e6);
    expect(auto.step).toBe(2);
  });

  it("a card that is slow from the pixels keeps its shapes: a step down that does not help is taken back, once", () => {
    const auto = new AutoDetail();
    expect(run(1, 5000, Infinity, auto, 30)).toEqual([2, 1, 2]);
    // where the first step helps and the second does not, the first stays
    expect(run(20, 5000, Infinity, new AutoDetail(), 60)).toEqual([2, 1, 0, 1]);
  });

  it("a step down that had next to nothing to leave out says nothing about the card: it goes on", () => {
    // 1.1 million in view, 27 ms: 25 at one million, 12 at half a million
    expect(run(25, 5000, 1.1)).toEqual([2, 1, 0]);
  });

  it("a view turned from full parts to empty ones is not taken for fewer triangles that did not help", () => {
    // 20 ms a million; after the first step down, the last frame before each decision looks past the map
    const auto = new AutoDetail();
    for (let i = 1; i <= 2000; i++) {
      const drawn = Math.min(i > 16 && i % 16 === 0 ? 0.2 : 1.2, auto.budgets.maxTriangles / 1e6);
      auto.measured(auto.step, drawn * 20, drawn * 1e6);
    }
    expect(auto.step).toBe(0);
  });

  it("fewer triangles that did not help a light view are tried again for one with far more, and only then", () => {
    const auto = new AutoDetail();
    expect(run(5, 2000, 2, auto, 25)).toEqual([2, 1, 2]);
    expect(run(5, 2000, 2.2, auto, 25)).toEqual([2]);
    expect(run(20, 2000, 3, auto, 5)).toEqual([2, 1]);
  });

  it("does not swing: a detail that was too slow is not gone back to, however quick the frames get", () => {
    const auto = new AutoDetail();
    // a light view, so up it goes; then a heavy one, too slow at 8 million; then a light one again
    run(2.5, 200, 1, auto);
    expect(auto.step).toBe(3);
    run(2.5, 200, Infinity, auto);
    expect(auto.step).toBe(2);
    expect(run(2.5, 2000, 0.1, auto)).toEqual([2]);
  });

  it("one slow frame among quick ones changes nothing, nor does a late time from another step", () => {
    const auto = new AutoDetail();
    for (let i = 0; i < 160; i++) auto.measured(2, i % 16 === 0 ? 90 : 5, 3e6);
    expect(auto.step).toBe(2);
    for (let i = 0; i < 50; i++) auto.measured(3, 500, 3e6);
    expect(auto.step).toBe(2);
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
