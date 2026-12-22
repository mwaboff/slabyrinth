/**
 * The app in one process: main's real engine and project service (a temp folder, a scripted model) and the window's
 * real stores and event wiring, joined where the preload bridge joins them. For tests of what a GM sees while a run
 * goes on: the events come from main in main's own order, so a test cannot get that order wrong.
 */
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { flushSync } from "react-dom";
import type { IpcEvents, SlabyrinthApi } from "../shared/ipc";
import { requestSchemas } from "../shared/schemas/ipc";
import { SlabyrinthConversationEngine, type EngineOptions } from "../main/agent/engine";
import { DefaultProviderRegistry } from "../main/agent/provider/registry";
import type { StepRequest } from "../main/agent/provider/types";
import { ScriptedProvider, type ScriptedStep } from "../main/agent/testing/scriptedProvider";
import { createHandlers, type HandlerServices } from "../main/ipc/handlers";
import { createDispatcher } from "../main/ipc/router";
import type { EngineHost } from "../main/ports/engine";
import { BuildPalettes } from "../main/services/buildPalettes";
import { PaletteService } from "../main/services/paletteService";
import { projectRig, type ScriptedDialogs } from "../main/services/testing/helpers";
import { engineHost, type EngineDeps } from "../main/wiring/engine";
import { openSnapshot } from "../renderer/app/actions";
import { subscribeEvents } from "../renderer/app/boot";
import { setBridge } from "../renderer/bridge/client";
import { useChat } from "../renderer/stores/chat";
import { useProject } from "../renderer/stores/project";

type Sent = { [C in keyof IpcEvents]: { channel: C; payload: IpcEvents[C] } }[keyof IpcEvents];

export interface LiveApp {
  /** Called after the window has drawn an event: what is on screen at that moment. What it throws, `run` throws. */
  watch: (seen: (e: Sent) => void) => void;
  /** Sends a message from the composer and waits until the run is over. */
  run: (text: string) => Promise<void>;
  /** Waits until the run that goes on is over, for a message sent another way. */
  over: () => Promise<void>;
  /** What main's own dialogs answer. */
  dialogs: ScriptedDialogs;
  /** The test's own folder. */
  dir: string;
  /** What the model was asked so far, a request a step. */
  requests: readonly StepRequest[];
  /** The open map as another start of the window would find it. */
  reopen: () => void;
  close: () => Promise<void>;
}

/**
 * `look`: the app's 3D picture of a first draft, as slow as the test makes it. `sleep`: the wait before a request is
 * sent again (none at all, unless the test wants to see it). `disk`: how maps are written, for a disk that fails.
 */
export async function liveApp(
  steps: ScriptedStep[],
  look: NonNullable<EngineHost["render3d"]> = () => Promise.reject(new Error("no pictures in this test")),
  sleep: NonNullable<EngineOptions["sleep"]> = () => Promise.resolve(),
  disk: Pick<NonNullable<Parameters<typeof projectRig>[0]>, "writeFile" | "retryMs"> = {},
): Promise<LiveApp> {
  // The run draws at its own pace, as in the app: no act() around it, which would hold every drawing to the end.
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  env.IS_REACT_ACT_ENVIRONMENT = false;
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  let watcher: (e: Sent) => void = () => undefined;
  let wrong: { found: unknown } | null = null;
  const rig = await projectRig({
    ...disk,
    window: (channel, payload) => {
      // as over IPC: the window gets a copy
      const copy: unknown = structuredClone(payload);
      flushSync(() => {
        for (const l of listeners.get(channel) ?? []) l(copy);
      });
      // what the test finds wrong is the test's, not main's: main would take it for a failure of its own and go on
      try {
        watcher({ channel, payload } as Sent);
      } catch (e) {
        wrong ??= { found: e };
      }
    },
  });
  const palettes = new PaletteService({
    userDir: path.join(rig.dir, "palettes"),
    orientationOverride: path.join(rig.dir, "o.json"),
    logger: rig.logger,
    openPath: () => Promise.resolve(""),
  });
  await palettes.load();
  const catalog = { current: () => null };
  const host = engineHost({
    projects: rig.projects,
    settings: rig.settings,
    emit: rig.emit,
    logger: rig.logger,
    palettes,
    buildPalettes: new BuildPalettes({ palettes, catalog }),
    catalog,
    secrets: { getApiKey: () => Promise.resolve("sk-test") },
    view3d: { render3d: look },
  } as unknown as EngineDeps);
  let n = 0;
  const provider = new ScriptedProvider(steps);
  const engine = new SlabyrinthConversationEngine(host, {
    registry: new DefaultProviderRegistry([provider]),
    newId: () => `id${String(++n)}`,
    sleep,
    random32: () => 42,
  });
  rig.projects.setEngineHooks({
    onClosing: () => engine.onProjectClosing(),
    onOpened: () => {
      engine.onProjectOpened();
    },
    conversationDefaults: (sel) => engine.conversationDefaults(sel),
  });
  const services = {
    projects: rig.projects,
    settings: rig.settings,
    logger: rig.logger,
    engine: () => engine,
    // (the chat asks whether pieces are being measured: they are not)
    meshes: { info: () => ({ state: "off", message: "" }) },
  } as unknown as HandlerServices;
  const dispatch = createDispatcher(createHandlers(services), requestSchemas, () => true, {
    ...rig.logger,
    // an error inside main is a fault of this file or of main: say it where the test fails
    error: (msg, data) => {
      console.error(msg, data);
    },
  });
  setBridge({
    invoke: async (channel: string, req: unknown) => {
      // as over IPC: main hears of it once it has done what it was at (an answer to its own event, say)
      await Promise.resolve();
      return structuredClone(await dispatch(channel, "app://x", req));
    },
    on: (channel: string, l: (payload: unknown) => void) => {
      const set = listeners.get(channel) ?? new Set();
      listeners.set(channel, set.add(l));
      return () => set.delete(l);
    },
    send: () => undefined,
  } as unknown as SlabyrinthApi);
  subscribeEvents();
  const open = (): void => {
    const snap = structuredClone(rig.projects.handedToRenderer(rig.projects.snapshot()));
    flushSync(() => {
      openSnapshot(snap);
    });
  };
  await rig.projects.create({ name: "Live" });
  open();
  const over = async (): Promise<void> => {
    await engine.whenIdle();
    // the window reads the snapshot once more when a run ends
    await useProject.getState().refresh();
    flushSync(() => undefined);
    if (wrong) throw wrong.found;
  };
  return {
    watch: (seen) => {
      watcher = seen;
    },
    run: async (text) => {
      await useChat.getState().send({ text, intent: "auto" });
      await over();
    },
    over,
    dialogs: rig.dialogs,
    dir: rig.dir,
    requests: provider.requests,
    reopen: open,
    close: async () => {
      listeners.clear();
      await engine.dispose();
      await rig.projects.close({}).catch(() => undefined);
      env.IS_REACT_ACT_ENVIRONMENT = true;
      useChat.getState().hydrate([], {}, { providerId: "anthropic", modelId: "m", effort: null }, null);
      useProject.setState({ snap: null });
      // main may still be saving its settings into the folder
      await fsp.rm(rig.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    },
  };
}
