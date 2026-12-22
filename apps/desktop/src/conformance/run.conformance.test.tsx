/** What a GM sees while Claude works, with main's own events in main's own order (liveApp.ts). */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { Render3dResult } from "@slabyrinth/core/agent";
import { say, type ScriptedStep } from "../main/agent/testing/scriptedProvider";
import { WorkingCard } from "../renderer/features/chat/WorkingCard";
import { useProject } from "../renderer/stores/project";
import { draft, rename } from "./innScript";
import { liveApp, type LiveApp } from "./liveApp";

const PICTURE: Render3dResult = { png: new Uint8Array([1]), captions: ["Overview"], suggestions: "" };

let app: LiveApp | null = null;
afterEach(async () => {
  cleanup();
  await app?.close();
  app = null;
});

describe("the run's title", () => {
  /** Every title the card had while the plan was at each version, without the playful ones. */
  async function titles(steps: ScriptedStep[], ...messages: string[]): Promise<string[][]> {
    app = await liveApp(steps, async () => {
      await new Promise((r) => setTimeout(r, 20));
      return PICTURE;
    });
    render(<WorkingCard />);
    const seen: string[][] = [];
    let now = new Set<string>();
    app.watch(() => {
      const title = document.querySelector(".working__title:not(:has(.playful))")?.textContent;
      const head = useProject.getState().snap?.head ?? 0;
      if (title !== undefined) now.add(`v${String(head)}: ${title}`);
    });
    for (const m of messages) {
      now = new Set();
      await app.run(m);
      seen.push([...now]);
    }
    return seen;
  }

  it("draws the first plan until the run is over: also while the app looks at the version just saved", async () => {
    const steps: ScriptedStep[] = [
      { kind: "reply", parts: [draft] },
      { kind: "reply", parts: [rename(1, "the Hog's Head"), rename(2, "the Boar")] },
      { kind: "reply", parts: [say("An inn.")] },
      { kind: "reply", parts: [rename(3, "the Stag")] },
      { kind: "reply", parts: [say("Renamed.")] },
    ];
    const [first, second] = await titles(steps, "An inn", "Call it the Stag");
    // (each version is there before the call that made it has ended)
    expect(first).toEqual([
      "v0: Working on your request",
      "v0: Drawing the first plan",
      "v1: Drawing the first plan",
      "v2: Drawing the first plan",
      "v3: Drawing the first plan",
    ]);
    expect(second).toEqual([
      "v3: Working on plan v3",
      "v3: Revising plan v3 → v4",
      "v4: Revising plan v3 → v4",
    ]);
  });
});
