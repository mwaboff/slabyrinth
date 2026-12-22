import { describe, expect, it } from "vitest";
import { freePart } from "./freePart";

describe("the part of the map a popover leaves free", () => {
  it("is the side with the most room", () => {
    // the approve popover, over the map's lower right corner
    expect(freePart(1000, 680, { x: 590, y: 150, w: 440, h: 530 })).toEqual({ x: 0, y: 0, w: 590, h: 680 });
    // a low and wide one leaves more above it
    expect(freePart(600, 500, { x: 100, y: 300, w: 500, h: 200 })).toEqual({ x: 0, y: 0, w: 600, h: 300 });
    // the same on the other sides
    expect(freePart(1000, 600, { x: 0, y: 0, w: 400, h: 600 })).toEqual({ x: 400, y: 0, w: 600, h: 600 });
    expect(freePart(600, 600, { x: 0, y: -20, w: 600, h: 220 })).toEqual({ x: 0, y: 200, w: 600, h: 400 });
  });

  it("is the whole map when the popover does not reach over it", () => {
    expect(freePart(800, 600, { x: 820, y: 0, w: 300, h: 600 })).toEqual({ x: 0, y: 0, w: 800, h: 600 });
    expect(freePart(800, 600, { x: 0, y: 600, w: 300, h: 40 })).toEqual({ x: 0, y: 0, w: 800, h: 600 });
  });
});
