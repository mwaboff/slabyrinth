/**
 * The queue and a change of map, through the real actions (Open, New): a message queued in map A is never sent into
 * map B. The case that got through before: A's reply ends cleanly while the Open dialog is up (the send is held), the
 * GM picks B, and the held send went out the moment the switch ended, before this window had dropped A's queue.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectSnapshot, Result, SlabyrinthApi } from "../../shared/ipc";
import { setBridge } from "../bridge/client";
import { useApp } from "../stores/app";
import { useChat } from "../stores/chat";
import { useProject } from "../stores/project";
import { newProject, openProject, openSnapshot } from "./actions";

const sel = { providerId: "anthropic", modelId: "claude-opus-5-5", effort: "medium" as const };
const hall = { type: "room" as const, id: "hall", levelId: "l1", label: "Hall", key: "2" };

/** As much of a project as opening it reads. */
function snapshot(projectId: string): ProjectSnapshot {
  return {
    projectId,
    name: projectId,
    head: 0,
    plan: null,
    approvedVersion: null,
    versions: [],
    builds: [],
    brief: {},
    busy: null,
    ui: null,
    pasteGuide: null,
    conversation: { items: [], meta: {}, selection: sel },
  } as unknown as ProjectSnapshot;
}

let calls: Array<[string, unknown]>;
/** The project main holds. */
let mainProject: string;
/** Ends the Open dialog / the New call that is waiting: main switches to `id` and answers with its snapshot. */
let finishSwitch: (id: string | null) => void;

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  mainProject = "map-a";
  finishSwitch = () => undefined;
  setBridge({
    invoke: (channel: string, req: unknown) => {
      calls.push([channel, req]);
      if (channel === "project:snapshot") return Promise.resolve({ ok: true, value: snapshot(mainProject) });
      if (channel === "project:open" || channel === "project:new")
        return new Promise<Result<unknown>>((resolve) => {
          finishSwitch = (id) => {
            if (id !== null) mainProject = id;
            resolve({ ok: true, value: id === null ? null : snapshot(id) });
          };
        });
      if (channel === "chat:send") return Promise.resolve({ ok: true, value: { turnId: "sent" } });
      return Promise.resolve({ ok: true, value: undefined });
    },
    on: () => () => undefined,
    send: () => undefined,
  } as unknown as SlabyrinthApi);
  openSnapshot(snapshot("map-a"));
});
afterEach(() => {
  vi.useRealTimers();
  useProject.setState({ snap: null });
  useChat.getState().hydrate([], {}, sel, null);
  useApp.setState({ toasts: [] });
});

const chat = () => useChat.getState();
const sent = (): Array<{ text: string }> =>
  calls.filter((c) => c[0] === "chat:send").map((c) => c[1] as { text: string });

/** Map A: a reply is running and one message, with a room of map A on it, waits behind it. */
function queueInMapA(): void {
  chat().dispatch({ type: "turn_started", turnId: "t1", selection: sel });
  chat().setDraft("Make the hall bigger");
  chat().addRef(hall);
  expect(chat().enqueueDraft()).toBe(true);
}
function replyEndsCleanly(): void {
  chat().dispatch({
    type: "turn_finished",
    turnId: "t1",
    stopReason: "end_turn",
    canContinue: false,
    canRetry: true,
  });
}

describe("a message queued in one map", () => {
  for (const [name, go] of [
    ["Open", () => openProject()],
    ["New map", () => newProject()],
  ] as const)
    it(`is not sent into the map that ${name} switches to, when its reply ended while the switch was under way`, async () => {
      queueInMapA();
      const switching = go();
      await vi.advanceTimersByTimeAsync(0);
      replyEndsCleanly();
      await vi.advanceTimersByTimeAsync(1000);
      // held while the switch is in flight
      expect(sent()).toEqual([]);
      finishSwitch("map-b");
      await switching;
      await vi.advanceTimersByTimeAsync(5000);
      expect(sent()).toEqual([]);
      expect(useProject.getState().snap?.projectId).toBe("map-b");
      expect(chat()).toMatchObject({ queue: [], queueProjectId: null });
      expect(useApp.getState().toasts.map((t) => t.lead)).toContain("1 queued message wasn't sent.");
    });

  it("is sent in its own map when the Open dialog is cancelled", async () => {
    queueInMapA();
    const switching = openProject();
    await vi.advanceTimersByTimeAsync(0);
    replyEndsCleanly();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent()).toEqual([]);
    finishSwitch(null);
    await switching;
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent().map((s) => s.text)).toEqual(["Make the hall bigger"]);
    expect(useProject.getState().snap?.projectId).toBe("map-a");
  });
});
