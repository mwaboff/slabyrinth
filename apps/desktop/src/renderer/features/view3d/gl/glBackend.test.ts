/** How the WebGL2 backend learns that the card has finished a frame, and how long it took, on a stand-in for WebGL2. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FRAMES_AHEAD, type FrameUniforms, type RenderBackend } from "../engine/backend";
import { DrawList } from "../engine/plan";
import { createGlBackend } from "./glBackend";

/** Something the card is to answer: a fence, or a timer's query. */
interface Asked {
  /** The commands up to it were sent off: before that no driver gets to it. */
  sent: boolean;
}

/** A WebGL2 context that does nothing; what was sent off is done once `card.done` says so, or only the `first` few. */
function standIn({ timer = false } = {}) {
  const card = { done: true, first: Infinity, tookMs: 5, disjoint: false };
  const asked: Asked[] = [];
  const done = (a: Asked): boolean => a.sent && card.done && asked.indexOf(a) < card.first;
  const ask = (): Asked => {
    const a = { sent: false };
    asked.push(a);
    return a;
  };
  const known: Record<string, unknown> = {
    getExtension: (name: string) =>
      timer && name === "EXT_disjoint_timer_query_webgl2"
        ? { TIME_ELAPSED_EXT: "TIME_ELAPSED_EXT", GPU_DISJOINT_EXT: "GPU_DISJOINT_EXT" }
        : null,
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    checkFramebufferStatus: () => "FRAMEBUFFER_COMPLETE",
    isContextLost: () => false,
    getParameter: () => card.disjoint,
    fenceSync: ask,
    createQuery: ask,
    flush: () => {
      for (const a of asked) a.sent = true;
    },
    getSyncParameter: (a: Asked) => (done(a) ? "SIGNALED" : "UNSIGNALED"),
    getQueryParameter: (a: Asked, what: string) => (what === "QUERY_RESULT" ? card.tookMs * 1e6 : done(a)),
  };
  // the constants are their own names; every other call makes an empty object
  const gl = new Proxy(known, {
    get: (t, k: string) => t[k] ?? (/^[A-Z][A-Z0-9_]*$/.test(k) ? k : () => ({})),
  });
  const canvas = { getContext: () => gl, addEventListener: () => undefined };
  const backend = createGlBackend(canvas as unknown as HTMLCanvasElement, {
    onLost: () => undefined,
    onRestored: () => undefined,
  });
  return { backend, card, asked };
}

let now = 0;
beforeEach(() => {
  now = 1000;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  return () => {
    clock.mockRestore();
  };
});

function draw(backend: RenderBackend, step: number): void {
  const nothing = {
    step,
    show: true,
    background: [0, 0, 0],
    grid: { show: false },
    masks: {},
    eye: {},
    target: {},
  };
  backend.draw(nothing as unknown as FrameUniforms, new DrawList());
}
/** What the backend tells of finished frames now, and how many are not. */
function look(backend: RenderBackend): { told: [step: number, ms: number | null][]; unfinished: number } {
  const told: [number, number | null][] = [];
  const unfinished = backend.frameTimes((step, ms) => told.push([step, ms]));
  return { told, unfinished };
}

describe("a driver without a timer (Chromium has none where it draws without a graphics card)", () => {
  it("tells by a fence when a frame is done, without another frame to push it along", () => {
    const { backend, card } = standIn();
    expect(backend.timedBy()).toBe("fence");
    card.done = false;
    draw(backend, 2);
    now += 30;
    expect(look(backend)).toEqual({ told: [], unfinished: 1 });
    card.done = true;
    now += 30;
    // seen unfinished after 30 ms and done after 60: never told as less than it may have taken
    expect(look(backend)).toEqual({ told: [[2, 60]], unfinished: 0 });
  });

  it("shares the time of frames done together, from when the one before them was", () => {
    const { backend, card } = standIn();
    draw(backend, 0);
    now += 20;
    draw(backend, 0);
    expect(look(backend).told).toEqual([
      [0, 10],
      [0, 10],
    ]);
    card.done = false;
    draw(backend, 0);
    draw(backend, 0);
    for (let i = 0; i < 9; i++) {
      now += 20;
      look(backend);
    }
    card.done = true;
    now += 20;
    expect(look(backend).told).toEqual([
      [0, 100],
      [0, 100],
    ]);
  });

  it("does not take the wait for the frame before it for the time a frame took", () => {
    const { backend, card } = standIn();
    draw(backend, 0);
    draw(backend, 1);
    card.first = 1;
    now += 40;
    expect(look(backend)).toEqual({ told: [[0, 40]], unfinished: 1 });
    card.first = 2;
    now += 15;
    expect(look(backend)).toEqual({ told: [[1, 15]], unfinished: 0 });
  });

  it("does not take the rest after a frame for the time it took", () => {
    const { backend } = standIn();
    draw(backend, 1);
    now += 10_000;
    expect(look(backend)).toEqual({ told: [[1, null]], unfinished: 0 });
  });

  it("that never answers is asked about a few frames only, however many are drawn", () => {
    const { backend, card, asked } = standIn();
    card.done = false;
    for (let i = 0; i < 100; i++) {
      draw(backend, 0);
      now += 16;
      expect(look(backend).told).toEqual([]);
    }
    expect(look(backend).unfinished).toBe(FRAMES_AHEAD);
    expect(asked).toHaveLength(FRAMES_AHEAD);
  });
});

describe("a driver with a timer", () => {
  it("tells what the card says a frame took, whatever passed since, without another frame to push it along", () => {
    const { backend, card } = standIn({ timer: true });
    expect(backend.timedBy()).toBe("timer");
    draw(backend, 3);
    now += 10_000;
    expect(look(backend)).toEqual({ told: [[3, 5]], unfinished: 0 });
    // a card that was interrupted has no time to tell, but the frame is done
    card.disjoint = true;
    draw(backend, 3);
    expect(look(backend)).toEqual({ told: [[3, null]], unfinished: 0 });
  });
});
