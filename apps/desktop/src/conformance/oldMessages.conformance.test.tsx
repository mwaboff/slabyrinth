/**
 * What a moment left on the screen goes, or stays with that moment, when the map moves on. Main's real engine and the
 * window's real stores and chat (liveApp.ts).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { say, type ScriptedStep } from "../main/agent/testing/scriptedProvider";
import type { ProjectSnapshot } from "../shared/ipc";
import { approve, undo } from "../renderer/app/actions";
import { Thread } from "../renderer/features/chat/Thread";
import { useChat } from "../renderer/stores/chat";
import { useMap } from "../renderer/stores/map";
import { useProject } from "../renderer/stores/project";
import { draft, rename } from "./innScript";
import { liveApp, type LiveApp } from "./liveApp";

const reply = (...parts: Extract<ScriptedStep, { kind: "reply" }>["parts"]): ScriptedStep => ({
  kind: "reply",
  parts,
});

let app: LiveApp | null = null;
afterEach(async () => {
  cleanup();
  await app?.close();
  app = null;
  useMap.getState().setCompare({ on: false, against: null });
});

const LINE = /Stopped\. A partial plan is never applied\./;
const lines = (): HTMLElement[] => screen.queryAllByText(/A partial plan is never applied/);
const retries = (): HTMLElement[] => screen.queryAllByRole("button", { name: "Retry" });
/** The chat's replies and cards, from top to bottom. */
const thread = (): string[] => [...document.querySelectorAll(".msg-ai")].map((e) => e.textContent);

/** The map is built, a moment after everything in the chat. */
function built(): void {
  const snap = useProject.getState().snap as ProjectSnapshot;
  const build = { id: "b1", versionNumber: 1, createdAt: "2999-01-01T00:00:00.000Z", levels: [] };
  act(() => {
    useProject.setState({ snap: { ...snap, builds: [build] as unknown as ProjectSnapshot["builds"] } });
  });
}

describe("a reply the GM stopped", () => {
  it.each([
    ["with something written", [{ type: "text_delta", text: "Let me see" } as const]],
    ["before anything was written", []],
  ])("says so once, %s, with one Retry, and stays above what comes after", async (_, stream) => {
    app = await liveApp([{ kind: "hang", stream }]);
    render(<Thread />);
    void useChat.getState().send({ text: "An inn" });
    await act(async () => {
      await vi.waitFor(() => {
        expect(app?.requests).toHaveLength(1);
      });
      await useChat.getState().stop();
      await app?.over();
    });
    expect(lines()).toHaveLength(1);
    expect(retries()).toHaveLength(1);
    built();
    expect(thread()).toEqual([expect.stringMatching(LINE), expect.stringMatching(/^Built/)]);
    expect(retries()).toHaveLength(1);
  });

  it("is only marked as stopped once a newer reply is there", async () => {
    app = await liveApp([{ kind: "hang", stream: [] }, reply(say("An inn, then."))]);
    render(<Thread />);
    void useChat.getState().send({ text: "An inn" });
    await act(async () => {
      await useChat.getState().stop();
      await app?.over();
      await app?.run("Go on");
    });
    expect(lines()).toHaveLength(0);
    expect(thread()[0]).toContain("Stopped");
    expect(thread()).toHaveLength(2);
  });
});

describe("comparing two versions", () => {
  it("ends when another version comes onto the map", async () => {
    app = await liveApp([reply(draft), reply(rename(1, "the Boar")), reply(say("ok"))]);
    render(<Thread />);
    await app.run("An inn");
    fireEvent.click(screen.getByRole("button", { name: "Compare with v1" }));
    expect(useMap.getState().compare).toEqual({ on: true, against: 1 });
    await act(undo);
    expect(useProject.getState().snap?.head).toBe(1);
    expect(useMap.getState().compare).toEqual({ on: false, against: null });
  });

  it("goes on when the plan is only approved", async () => {
    app = await liveApp([reply(draft), reply(rename(1, "the Boar")), reply(say("ok"))]);
    render(<Thread />);
    await app.run("An inn");
    fireEvent.click(screen.getByRole("button", { name: "Compare with v1" }));
    await act(() => approve(2, false, true));
    expect(useProject.getState().snap?.approvedVersion).toBe(2);
    expect(useMap.getState().compare).toEqual({ on: true, against: 1 });
  });
});
