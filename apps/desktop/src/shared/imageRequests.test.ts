import { describe, expect, it } from "vitest";
import type { DisplayList } from "@slabyrinth/core/contracts/resolved";
import { CARD_PX, answerImageRequest, cropToRegion, pxPerCellFor, type ImageResult } from "./imageRequests";

const list = (w: number, h: number): DisplayList => ({
  levelId: "l1",
  viewBox: { x: 0, y: 0, w, h },
  items: [],
});

describe("view_map_image responder", () => {
  it("fits the longer side into maxPx, between 8 and 48 px per square", () => {
    expect(pxPerCellFor(list(40, 30), 1024)).toBe(24);
    expect(pxPerCellFor(list(4, 3), 1024)).toBe(48);
    expect(pxPerCellFor(list(400, 10), 1024)).toBe(8);
  });

  it("crops to the requested region inside the level", () => {
    expect(cropToRegion(list(40, 30), { x: 30, y: -5, w: 20, h: 10 }).viewBox).toEqual({
      x: 30,
      y: 0,
      w: 10,
      h: 5,
    });
    expect(cropToRegion(list(40, 30), undefined).viewBox).toEqual({ x: 0, y: 0, w: 40, h: 30 });
  });

  it("draws the model's picture with the legend and the names, a map card's with the map alone", async () => {
    const drawn: Array<{ names: boolean | undefined; legend: boolean }> = [];
    let names: boolean | undefined;
    const ask = (maxPx: number): Promise<void> =>
      answerImageRequest(
        { requestId: "r", level: "l1", showIds: false, planVersion: 1, maxPx },
        {
          getPlan: () => Promise.resolve({} as never),
          resolve: (_plan, _version, options) => {
            names = options.roomNames;
            return Promise.resolve({ lists: { l1: list(30, 24) } });
          },
          render: (_list, _px, legend) => {
            drawn.push({ names, legend });
            return Promise.resolve("x");
          },
          send: () => undefined,
        },
      );
    await ask(1024);
    await ask(CARD_PX);
    expect(drawn).toEqual([
      { names: true, legend: true },
      { names: false, legend: false },
    ]);
  });

  it("replies with an error (never silence) when the level is missing or drawing fails", async () => {
    const sent: ImageResult[] = [];
    const base = {
      getPlan: () => Promise.reject(new Error("no such version")),
      resolve: () => Promise.resolve({ lists: {} }),
      render: () => Promise.resolve("x"),
      send: (r: ImageResult) => sent.push(r),
    };
    const req = { requestId: "r1", level: "l1", showIds: true, planVersion: 3, maxPx: 1024 };
    await answerImageRequest(req, base);
    await answerImageRequest(
      { ...req, requestId: "r2" },
      { ...base, getPlan: () => Promise.resolve({} as never) },
    );
    expect(sent).toEqual([
      { requestId: "r1", ok: false, error: "no such version" },
      { requestId: "r2", ok: false, error: 'no level "l1" in plan v3' },
    ]);
  });
});
