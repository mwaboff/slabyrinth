/** The map stays whole in view while its space changes, until the GM moves the view by hand. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { MapPlan } from "@slabyrinth/core";
import exampleA from "../../../../../packages/core/test/fixtures/plans/example-a.json?raw";
import { setBridge } from "../bridge/client";
import { createFakeBridge } from "../bridge/fake/fakeBridge";
import { MapContent } from "../features/stage/Stage";
import { PX_PER_CELL, useMap } from "../stores/map";

const plan = JSON.parse(exampleA) as MapPlan;
const bounds = plan.levels.find((l) => l.id === "l1")?.bounds ?? { x: 0, y: 0, w: 1, h: 1 };

const space = { w: 1000, h: 700 };
let observed: Array<() => void> = [];

/** The space the map has, from now on. */
const resize = (w: number, h: number): void => {
  Object.assign(space, { w, h });
  act(() => {
    for (const tell of observed) tell();
  });
};

/** The level's box on the screen, in px of the map's own corner. */
const drawn = () => {
  const { zoom, pan } = useMap.getState();
  const s = zoom * PX_PER_CELL;
  const [x, y] = [pan[0] + bounds.x * s, pan[1] + bounds.y * s];
  return { x, y, right: x + bounds.w * s, bottom: y + bounds.h * s };
};
const whole = (): void => {
  const b = drawn();
  expect(b.x).toBeGreaterThan(0);
  expect(b.y).toBeGreaterThan(0);
  expect(b.right).toBeLessThan(space.w);
  expect(b.bottom).toBeLessThan(space.h);
  expect((b.x + b.right) / 2).toBeCloseTo(space.w / 2, 3);
  expect((b.y + b.bottom) / 2).toBeCloseTo(space.h / 2, 3);
};

beforeEach(async () => {
  setBridge(createFakeBridge({ speed: 0 }));
  observed = [];
  Object.assign(space, { w: 1000, h: 700 });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(tell: () => void) {
        observed.push(tell);
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => space.w);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => space.h);
  useMap.getState().reset();
  useMap.getState().setLevel("l1");
  render(<MapContent plan={plan} version={1} />);
  await screen.findByRole("application", {}, { timeout: 5000 });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the map's fit", () => {
  it("follows the space it has", () => {
    whole();
    resize(520, 380);
    whole();
    resize(1400, 800);
    whole();
  });

  it("leaves a view the GM chose by hand as it is, until a fit is asked for", () => {
    fireEvent.keyDown(screen.getByRole("application"), { key: "ArrowRight" });
    const { zoom, pan } = useMap.getState();
    resize(520, 380);
    expect(useMap.getState()).toMatchObject({ zoom, pan });
    act(() => {
      window.dispatchEvent(new CustomEvent("slab:fit"));
    });
    whole();
    resize(900, 600);
    whole();
  });

  it("centres a shown problem beside the popover that stands over the map", () => {
    const over = document.createElement("div");
    over.dataset["overMap"] = "";
    over.getBoundingClientRect = () => new DOMRect(560, 200, 440, 500);
    document.body.append(over);
    act(() => {
      window.dispatchEvent(new CustomEvent("slab:revealCell", { detail: [10, 6] }));
    });
    over.remove();
    const { zoom, pan } = useMap.getState();
    const s = zoom * PX_PER_CELL;
    expect(pan[0] + 10.5 * s).toBeCloseTo(280, 3);
    expect(pan[1] + 6.5 * s).toBeCloseTo(350, 3);
  });
});
