/**
 * The chat's measuring line, driven by the fake bridge as main drives the window: it appears while a measuring pass
 * runs, follows its parts, goes at the end and when a read fails, reads `meshes:info` once per burst of pushes, and
 * tells screen readers only that the pass started and ended.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import type { SlabyrinthApi } from "../../../shared/ipc";
import { setBridge } from "../../bridge/client";
import { createFakeBridge } from "../../bridge/fake/fakeBridge";
import { measuringMessage } from "../../bridge/fake/handlers/view3d";
import { MEASURING_COALESCE_MS, MeasuringLine } from "./MeasuringLine";
import { measuringLine } from "./measuring";

let fake: ReturnType<typeof createFakeBridge>;
let infoReads: number;
/** When set, meshes:info fails as main's handler would on an error. */
let failInfo: boolean;

beforeEach(() => {
  vi.useFakeTimers();
  fake = createFakeBridge({ speed: 0 });
  infoReads = 0;
  failInfo = false;
  const api: SlabyrinthApi = {
    ...fake,
    invoke: (channel, req) => {
      if (channel === "meshes:info") {
        infoReads++;
        if (failInfo) return Promise.resolve({ ok: false, error: { code: "internal", message: "no" } });
      }
      return fake.invoke(channel, req);
    },
  };
  setBridge(api);
});
afterEach(() => {
  vi.useRealTimers();
});

/** Lets the coalescing timer fire and the fake's replies arrive. */
async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(MEASURING_COALESCE_MS + 50);
  });
}

const lineEl = (): HTMLElement | null => screen.queryByTestId("measuring-line");

describe("the chat's measuring line", () => {
  it("shortens main's sentence: what and how far first, why and how to stop after", () => {
    const l = measuringLine({
      state: "reading",
      message: measuringMessage({ phase: "reading", unit: 3, units: 40 }),
    });
    expect(l?.lead).toBe("Measuring TaleSpire's pieces: reading, part 3 of 40.");
    expect(l?.rest).toEqual(["Turning 3D off in Settings stops it.", "Once per game update."]);
    // a scene's own reading belongs to the 3D tab; other states show nothing
    expect(
      measuringLine({
        state: "reading",
        message: "Reading TaleSpire's pieces (once after each game update).",
      }),
    ).toBeNull();
    expect(measuringLine({ state: "ready", message: "TaleSpire's pieces are read." })).toBeNull();
    expect(measuringLine(null)).toBeNull();
    // a measuring sentence it can't shorten is shown whole
    expect(measuringLine({ state: "reading", message: "Measuring TaleSpire's pieces now." })?.lead).toBe(
      "Measuring TaleSpire's pieces now.",
    );
  });

  it("appears on a running pass, follows its parts and goes when it ends", async () => {
    render(<MeasuringLine />);
    await settle();
    expect(lineEl()).toBeNull();
    const announcer = screen.getByRole("status");
    expect(announcer).toHaveTextContent("");

    fake.measure({ phase: "reading", unit: 0, units: 0 });
    await settle();
    expect(lineEl()).toHaveTextContent("Measuring TaleSpire's pieces: starting.");
    expect(lineEl()).toHaveAttribute("title", measuringMessage({ phase: "reading", unit: 0, units: 0 }));
    expect(announcer).toHaveTextContent(/^Measuring TaleSpire's pieces for Claude's piece search\./);

    fake.measure({ phase: "reading", unit: 2, units: 12 });
    await settle();
    expect(lineEl()).toHaveTextContent("reading, part 2 of 12.");
    fake.measure({ phase: "measuring", unit: 1, units: 6 });
    await settle();
    expect(lineEl()).toHaveTextContent("Measuring TaleSpire's pieces: measuring, part 1 of 6.");
    expect(lineEl()).toHaveTextContent("Turning 3D off in Settings stops it.");
    // the steps are not announced, only the start
    expect(announcer).toHaveTextContent(/^Measuring TaleSpire's pieces for Claude's piece search\./);
    // it never takes focus
    expect(document.activeElement).toBe(document.body);

    fake.measure(null);
    await settle();
    expect(lineEl()).toBeNull();
    expect(announcer).toHaveTextContent("Measuring TaleSpire's pieces ended.");
  });

  it("goes when the read fails (the pass failed or main can't say)", async () => {
    render(<MeasuringLine />);
    fake.measure({ phase: "reading", unit: 1, units: 4 });
    await settle();
    expect(lineEl()).not.toBeNull();
    failInfo = true;
    fake.emit("meshes:status", { read: 0, boxes: 0, extracting: false, bytes: 0 });
    await settle();
    expect(lineEl()).toBeNull();
  });

  it("reads meshes:info once per burst of pushes, never more often than they arrive", async () => {
    render(<MeasuringLine />);
    await settle();
    expect(infoReads).toBe(1); // the state when the chat opens
    for (let i = 1; i <= 20; i++) fake.measure({ phase: "reading", unit: i, units: 20 });
    await settle();
    expect(infoReads).toBe(2);
    expect(lineEl()).toHaveTextContent("reading, part 20 of 20.");
    // pushes spread out: one read each at most
    for (let i = 1; i <= 3; i++) {
      fake.measure({ phase: "measuring", unit: i, units: 3 });
      await settle();
    }
    expect(infoReads).toBe(5);
    // no pushes, no reads
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(infoReads).toBe(5);
  });

  it("in the collapsed rail: announced, not shown", async () => {
    render(<MeasuringLine quiet />);
    await settle();
    fake.measure({ phase: "reading", unit: 1, units: 4 });
    await settle();
    expect(lineEl()).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/^Measuring TaleSpire's pieces/);
  });
});
