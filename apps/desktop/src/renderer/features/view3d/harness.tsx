/**
 * Test builds only (main.tsx loads it when import.meta.env.MODE is "test"): mounts the bare viewer over the app on the
 * synthetic town (≥ 300,000 pieces over 1024 × 1024 tiles) through the in-memory source, and exposes the viewer API
 * and a few measurements on `window.__view3d` for the e2e spec.
 */
import { createRoot } from "react-dom/client";
import { createRef } from "react";
import { View3dCanvas } from "./View3dCanvas";
import { memorySceneSource, type MemoryBuild } from "./memorySceneSource";
import { syntheticTown } from "./synthetic";
import type { View3dApi, View3dState } from "./engine/engine";
import type { RenderBackend } from "./engine/backend";

export interface View3dHarness {
  api: View3dApi | null;
  pieces: number;
  sceneBuildMs: number;
  /** JS heap (Chromium's performance.memory) before the scene, after it was built, and after the viewer loaded it. */
  heap: { before: number; scene: number; loaded: number };
  states: View3dState["kind"][];
  /** Each header's pieces waiting for detail, in order (boxes first, then 0 once handed over to detail). */
  headers: number[];
  /** Resolves when the viewer drew pieces, or failed. */
  settled: Promise<View3dState["kind"]>;
}

const heapNow = (): number =>
  (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;

/** A frame scheduler that does not stall when the window is hidden (rAF is paused there): the first of both wins. */
function schedule(fn: (t: number) => void): number {
  let done = false;
  const run = (t: number): void => {
    if (done) return;
    done = true;
    fn(t);
  };
  requestAnimationFrame(run);
  setTimeout(() => {
    run(performance.now());
  }, 32);
  return 0;
}

/** What the colour probe measured on one square: the pixels of its id inside its middle, and their colours. */
export interface ProbeSquare {
  /** Share of the square's middle (its pixel box shrunk by a fifth on each side) showing the square, 0..1. */
  coverage: number;
  /** Pixels of the square found. */
  pixels: number;
  /** Mean colour of the square's pixels in its middle. */
  mean: [number, number, number];
  /** The pixel colours nearest to a target, per target asked: the smallest colour distance found. */
  nearest: number[];
}

export interface ColourProbe {
  /**
   * drawn: measured. no-webgl2: the window has no WebGL2 context (nothing to probe). error: anything else that stopped
   * the viewer (a shader that does not compile or link, a source error), with its message. timeout: never drew.
   */
  state: "drawn" | "no-webgl2" | "error" | "timeout";
  message: string;
  /** The real-colour flag of the scene drawn. */
  trueColour: boolean;
  squares: Record<"known" | "mixed" | "seeThrough" | "water" | "edgeLow" | "edgeHigh", ProbeSquare>;
  /** The lit colours the squares should show (the shader's light on a flat, upward face). */
  expect: Record<
    "known" | "mixedKnown" | "mixedFallback" | "mixedMean" | "seeThrough" | "water",
    [number, number, number]
  >;
}

/**
 * The real-colour pixel probe (e2e): the hand-made scene of colourProbe.ts through the in-memory source and the
 * real WebGL2 backend, looked at straight down, then the offscreen colour and id targets read back and measured per
 * square. Resolves with the measurements, or why there are none (no WebGL2 context, an error such as a shader that
 * does not compile, or a timeout).
 */
export async function mountColourProbe(): Promise<ColourProbe> {
  const { colourProbeScene, PROBE_COLOURS } = await import("./colourProbe");
  const { COLOUR_CLASSES } = await import("@slabyrinth/scene3d");
  const { createGlBackend } = await import("./gl/glBackend");
  const host = document.createElement("div");
  host.dataset["testid"] = "view3d-colour-probe";
  host.style.cssText = "position:fixed;left:0;top:0;width:800px;height:600px;z-index:10001;";
  document.body.append(host);
  const ref = createRef<View3dApi | null>();
  let backend: RenderBackend | null = null;
  let aimed = false;
  type Outcome = { state: ColourProbe["state"]; message: string };
  let drawn: (o: Outcome) => void = () => undefined;
  const settled = new Promise<Outcome>((r) => (drawn = r));
  const source = memorySceneSource(new Map([["probe", colourProbeScene()]]));
  createRoot(host).render(
    <View3dCanvas
      ref={ref}
      source={source}
      target={{ buildId: "probe", colour: true }}
      maxDpr={1}
      options={{ schedule }}
      createBackend={(c, handlers) => (backend = createGlBackend(c, handlers))}
      onState={(s) => {
        // only a missing WebGL2 context is "nothing to probe"; a shader that fails to compile or link is an error
        if (s.kind === "error")
          drawn({ state: s.error.code === "no-webgl2" ? "no-webgl2" : "error", message: s.error.message });
      }}
      onFrame={(st) => {
        // straight down over the squares, close enough that every mesh is drawn as itself. Not on a frame before the
        // scene is there: the engine frames the scene when it comes, over whatever camera was set
        if (!ref.current?.header) return;
        if (!aimed) {
          aimed = true;
          ref.current.setCamera(
            { target: { x: 15, y: 0.5, z: 10 }, distance: 30, bearing: 0, elevation: 90 },
            false,
          );
        } else if (st.drawCalls > 0 && st.meshesResident >= 7) drawn({ state: "drawn", message: "" });
      }}
    />,
  );
  const outcome = await Promise.race([
    settled,
    new Promise<Outcome>((r) => {
      setTimeout(() => {
        r({ state: "timeout", message: "the probe scene was not drawn within 20 s" });
      }, 20_000);
    }),
  ]);
  const ready = outcome.state;
  const empty: ProbeSquare = { coverage: 0, pixels: 0, mean: [0, 0, 0], nearest: [] };
  const L = (() => {
    const l = [-0.45, 0.8, -0.35];
    return Math.abs((l[1] ?? 0) / Math.hypot(...l));
  })();
  const lit = 0.34 + 0.66 * L;
  const shade = (c: readonly number[]): [number, number, number] => [
    Math.round((c[0] ?? 0) * lit),
    Math.round((c[1] ?? 0) * lit),
    Math.round((c[2] ?? 0) * lit),
  ];
  const waterRgb = COLOUR_CLASSES.water.rgb;
  const expect: ColourProbe["expect"] = {
    known: shade(PROBE_COLOURS.known),
    mixedKnown: shade(PROBE_COLOURS.mixed),
    mixedFallback: shade(COLOUR_CLASSES.prop.rgb),
    // over the whole square the fallback corner weighs 1/6 (a third of one of its two triangles), interpolated
    mixedMean: shade(PROBE_COLOURS.mixed.map((v, i) => (v * 5 + (COLOUR_CLASSES.prop.rgb[i] ?? 0)) / 6)),
    seeThrough: shade(PROBE_COLOURS.seeThrough),
    water: shade(PROBE_COLOURS.water.map((v, i) => v * 0.4 + (waterRgb[i] ?? 0) * 0.6)),
  };
  // a few frames for the camera and the meshes to settle
  await new Promise((r) => setTimeout(r, 600));
  const api = ref.current;
  const b = backend as RenderBackend | null;
  const frame = ready === "drawn" ? (b?.read?.() ?? null) : null;
  const measure = (index: number, targets: ReadonlyArray<readonly number[]>): ProbeSquare => {
    if (!frame) return empty;
    const { width: W, height: H, rgba, ids } = frame;
    const id = index + 1;
    let x0 = W;
    let y0 = H;
    let x1 = -1;
    let y1 = -1;
    let pixels = 0;
    const nearest = targets.map(() => Infinity);
    for (let k = 0; k < W * H; k++) {
      if (ids[k] !== id) continue;
      pixels++;
      // the colour nearest each target over all of the square (its corners included)
      targets.forEach((t, i) => {
        const d = Math.hypot(
          (rgba[k * 4] ?? 0) - (t[0] ?? 0),
          (rgba[k * 4 + 1] ?? 0) - (t[1] ?? 0),
          (rgba[k * 4 + 2] ?? 0) - (t[2] ?? 0),
        );
        if (d < (nearest[i] ?? Infinity)) nearest[i] = d;
      });
      const x = k % W;
      const y = Math.floor(k / W);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    if (pixels === 0) return empty;
    const mx = Math.round((x1 - x0) / 5);
    const my = Math.round((y1 - y0) / 5);
    let inside = 0;
    let mine = 0;
    const sum = [0, 0, 0];
    for (let y = y0 + my; y <= y1 - my; y++)
      for (let x = x0 + mx; x <= x1 - mx; x++) {
        const k = y * W + x;
        inside++;
        if (ids[k] !== id) continue;
        mine++;
        for (let ch = 0; ch < 3; ch++) sum[ch] = (sum[ch] ?? 0) + (rgba[k * 4 + ch] ?? 0);
      }
    return {
      coverage: inside > 0 ? mine / inside : 0,
      pixels,
      mean: [0, 1, 2].map((ch) => Math.round((sum[ch] ?? 0) / Math.max(1, mine))) as [number, number, number],
      nearest: nearest.map((d) => Math.round(d)),
    };
  };
  return {
    state: ready === "drawn" && !frame ? "error" : ready,
    message: ready === "drawn" && !frame ? "the frame could not be read back" : outcome.message,
    trueColour: api?.colour ?? false,
    squares: {
      known: measure(1, [expect.known]),
      mixed: measure(2, [expect.mixedKnown, expect.mixedFallback]),
      seeThrough: measure(3, []),
      water: measure(4, [expect.water]),
      edgeLow: measure(5, []),
      edgeHigh: measure(6, []),
    },
    expect,
  };
}

/**
 * `detail`: the town comes as boxes first and its detailed scene after (as main does while it reads the game's
 * shapes), so the viewer hands over from one to the other; `headers` records each header's pieces waiting for detail.
 */
export async function mountView3dHarness(side = 1024, o: { detail?: boolean } = {}): Promise<void> {
  const before = heapNow();
  const t0 = performance.now();
  const scene = await syntheticTown({ side });
  const build: MemoryBuild =
    o.detail === true ? { boxes: await syntheticTown({ side, boxes: true }), detail: scene } : scene;
  const sceneBuildMs = performance.now() - t0;
  const afterScene = heapNow();
  const host = document.createElement("div");
  host.dataset["testid"] = "view3d-harness";
  host.style.cssText = "position:fixed;inset:0;z-index:10000;";
  document.body.append(host);
  const ref = createRef<View3dApi | null>();
  let settle: (k: View3dState["kind"]) => void = () => undefined;
  const h: View3dHarness = {
    api: null,
    pieces: scene.instances.length,
    sceneBuildMs,
    heap: { before, scene: afterScene, loaded: 0 },
    states: [],
    headers: [],
    settled: new Promise((r) => (settle = r)),
  };
  (window as unknown as { __view3d: View3dHarness }).__view3d = h;
  const source = memorySceneSource(new Map([["synthetic", build]]));
  createRoot(host).render(
    <View3dCanvas
      ref={ref}
      source={source}
      target={{ buildId: "synthetic" }}
      options={{ schedule }}
      onHeader={(hd) => {
        h.headers.push(hd.pendingDetail);
      }}
      onState={(s) => {
        h.states.push(s.kind);
        h.api = ref.current;
        if (s.kind === "error") settle("error");
      }}
      onFrame={(st) => {
        h.api = ref.current;
        if (st.drawCalls > 0) {
          h.heap.loaded = heapNow();
          settle("ready");
        }
      }}
    />,
  );
}
