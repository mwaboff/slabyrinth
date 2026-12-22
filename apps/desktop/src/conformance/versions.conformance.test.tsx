/**
 * Every version Claude makes is in the chat the moment it is saved, once, and stays where it came in. Main's own events
 * in main's own order (liveApp.ts): a version is saved long before the message that made it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Render3dResult } from "@slabyrinth/core/agent";
import { defaultSettings } from "../main/agent/testing/memoryHost";
import { say, type ScriptedStep } from "../main/agent/testing/scriptedProvider";
import { renameProject } from "../renderer/app/actions";
import { Thread } from "../renderer/features/chat/Thread";
import { RunAnnouncer } from "../renderer/features/chat/WorkingCard";
import { useChat } from "../renderer/stores/chat";
import { useProject } from "../renderer/stores/project";
import { useSettings } from "../renderer/stores/settings";
import { design, draft, rename } from "./innScript";
import { liveApp, type LiveApp } from "./liveApp";

const PICTURE: Render3dResult = { png: new Uint8Array([1]), captions: ["Overview"], suggestions: "" };
const reply = (...parts: Extract<ScriptedStep, { kind: "reply" }>["parts"]): ScriptedStep => ({
  kind: "reply",
  parts,
});

let app: LiveApp | null = null;
afterEach(async () => {
  cleanup();
  await app?.close();
  app = null;
  useSettings.setState({ settings: null });
});

const cards = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(".upd")];
const numbers = (): string[] => cards().map((c) => c.querySelector(".vbadge")?.textContent ?? "");
const upTo = (n: number): string[] => Array.from({ length: n }, (_, i) => `v${String(i + 1)}`);
/** What stands above a card in its reply (another card by its number: its changed rooms are counted a moment later). */
const above = (card: HTMLElement): string => {
  let s = "";
  for (let e = card.previousElementSibling; e; e = e.previousElementSibling)
    s = `${(e.querySelector(".vbadge") ?? e).textContent}|${s}`;
  return s;
};

interface Moment {
  event: string;
  head: number;
  numbers: string[];
}

/**
 * Plays `steps` and holds, after every single event of main: each version is on screen once, in order; the card that
 * was there is the same element with the same things above it; the run's own card is below the newest one.
 */
async function play(
  steps: ScriptedStep[],
  messages: string[] = ["An inn"],
  opts: { look?: () => Promise<Render3dResult>; at?: (m: Moment) => void } = {},
): Promise<Moment[]> {
  app = await liveApp(steps, opts.look);
  render(<Thread />);
  const moments: Moment[] = [];
  const first = new Map<string, { card: HTMLElement; above: string; took: string }>();
  const removed: string[] = [];
  new MutationObserver((records) => {
    for (const r of records)
      for (const n of r.removedNodes)
        if (n instanceof HTMLElement && (n.matches(".upd") || n.querySelector(".upd")))
          removed.push(n.textContent);
  }).observe(document.querySelector(".thread") as HTMLElement, { childList: true, subtree: true });
  app.watch((e) => {
    const event = e.channel === "chat:event" ? e.payload.type : e.channel;
    const m: Moment = { event, head: useProject.getState().snap?.head ?? 0, numbers: numbers() };
    moments.push(m);
    expect(m.numbers, `after ${event}`).toEqual(upTo(m.head));
    for (const card of cards()) {
      const v = card.querySelector(".vbadge")?.textContent ?? "";
      const was = first.get(v);
      const took = card.querySelector(".upd__m")?.textContent ?? "";
      if (!was) first.set(v, { card, above: above(card), took });
      else {
        expect(took, `time and cost of ${v} after ${event}`).toBe(was.took);
        expect(card, `${v} after ${event} is the card it was`).toBe(was.card);
        expect(above(card), `above ${v} after ${event}`).toBe(was.above);
      }
    }
    const { live, inFlight } = useChat.getState();
    expect(document.querySelectorAll(".working"), `after ${event}`).toHaveLength(live || inFlight ? 1 : 0);
    const working = document.querySelector(".working");
    const newest = cards().at(-1);
    if (working && newest)
      expect(newest.compareDocumentPosition(working) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    opts.at?.(m);
  });
  for (const text of messages) await app.run(text);
  expect(removed).toEqual([]);
  return moments;
}

/** The events at which another version came on screen. */
const arrivals = (moments: Moment[]): string[] =>
  moments.flatMap((m, i) => (m.numbers.length > (moments[i - 1]?.numbers.length ?? 0) ? [m.event] : []));

describe("a version's card", () => {
  it("comes with its version: two changes in one step", async () => {
    const moments = await play([
      reply(draft),
      {
        kind: "reply",
        streamText: ["Two better names."],
        parts: [say("Two better names."), rename(1, "the Hog's Head"), rename(2, "the Boar")],
      },
      reply(say("An inn.")),
    ]);
    expect(arrivals(moments)).toEqual(["plan:changed", "plan:changed", "plan:changed"]);
    expect(numbers()).toEqual(["v1", "v2", "v3"]);
    // undo is offered once the run is over, on the newest
    expect(cards().map((c) => within(c).queryByRole("button", { name: "Undo" }) !== null)).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("comes with a design too, alone in its step or after a change of the map, as one line", async () => {
    const moments = await play([
      reply(draft),
      reply(design(1, "Shelter")),
      reply(rename(2, "the Boar"), design(3, "Well")),
      reply(say("An inn.")),
    ]);
    expect(arrivals(moments)).toEqual(Array(4).fill("plan:changed"));
    const lines = cards().map((c) => [c.classList.contains("upd--line"), c.querySelectorAll("li").length]);
    expect(lines).toEqual([
      [false, 1],
      [true, 0],
      [false, 1],
      [true, 0],
    ]);
    expect(screen.getAllByText("Built Well")).toHaveLength(1);
  });

  it("of a first draft is there while the app still looks at it in 3D", async () => {
    const duringLook: string[][] = [];
    const moments = await play([reply(draft), reply(say("An inn."))], undefined, {
      look: async () => {
        await new Promise((r) => setTimeout(r, 30));
        duringLook.push(numbers());
        return PICTURE;
      },
    });
    expect(duringLook).toEqual([["v1"]]);
    expect(moments.map((m) => m.event).lastIndexOf("progress")).toBeGreaterThan(
      moments.findIndex((m) => m.numbers.length === 1),
    );
    // what comes with the message goes below it
    expect(cards()[0]?.nextElementSibling).toHaveTextContent(/^Claude looked at the map in 3D/);
  });

  it("stays when the GM stops the run after the first of two", async () => {
    await play([reply(draft), reply(rename(1, "the Hog's Head"), rename(2, "the Boar"))], undefined, {
      at: (m) => {
        // Claude has written both calls, and main is at the first when the stop reaches it
        if (m.event === "usage" && m.head === 1) void useChat.getState().stop();
      },
    });
    expect(numbers()).toEqual(["v1", "v2"]);
    expect(useChat.getState().last?.status).toBe("stopped");
    expect(screen.queryByText(/the Boar/)).toBeNull();
  });

  it("stays when the GM renames the map between two of them, and the name stays too", async () => {
    const answers: Array<Promise<string | null>> = [];
    const moments = await play(
      [reply(draft), reply(rename(1, "the Hog's Head"), rename(2, "the Boar")), reply(say("An inn."))],
      undefined,
      {
        at: (m) => {
          if (m.event === "plan:changed" && m.head === 2) answers.push(renameProject("The Crooked Inn"));
        },
      },
    );
    expect(await Promise.all(answers)).toEqual([null]);
    expect(moments.map((m) => m.event)).toContain("project:changed");
    expect(numbers()).toEqual(["v1", "v2", "v3"]);
    expect(useProject.getState().snap).toMatchObject({ name: "The Crooked Inn", head: 3 });
    expect(useProject.getState().snap?.filePath).toMatch(/The Crooked Inn\.slabyrinth$/);
  });

  it("stays when the connection is lost and the step tried again, and when the run fails", async () => {
    const lost: ScriptedStep = {
      kind: "error",
      info: { kind: "network", retryable: true, message: "lost" },
    };
    const refused: ScriptedStep = {
      kind: "error",
      info: { kind: "invalid_request", retryable: false, message: "no" },
    };
    await play([reply(draft), lost, reply(rename(1, "the Boar")), refused]);
    expect(numbers()).toEqual(["v1", "v2"]);
    expect(useChat.getState().last?.status).toBe("failed");
    // and the words of the failure do not deny them
    expect(screen.getByRole("alert")).toHaveTextContent("The map is at v2: every version above is saved.");
  });

  it("is the retried reply's own: the old one's cards go with it", async () => {
    await play(
      [
        reply(draft),
        reply(say("An inn.")),
        reply(rename(1, "the Boar")),
        reply(say("Renamed.")),
        reply(rename(1, "the Stag")),
        reply(say("Renamed again.")),
      ],
      ["An inn", "Another name"],
    );
    app?.watch(() => undefined);
    await useChat.getState().retry();
    await waitFor(() => {
      expect(useChat.getState().last?.status).toBe("finished");
      expect(numbers()).toEqual(["v1", "v3"]);
    });
    // (the retried version is only undone)
    expect(useProject.getState().snap?.versions).toHaveLength(3);
  });
});

describe("the chat of a map opened again", () => {
  it("shows each version once", async () => {
    await play([
      reply(draft),
      reply(rename(1, "the Hog's Head"), rename(2, "the Boar")),
      reply(say("An inn.")),
    ]);
    cleanup();
    app?.reopen();
    render(<Thread />);
    expect(numbers()).toEqual(["v1", "v2", "v3"]);
  });

  it("finds the versions of a step that is still going on", async () => {
    app = await liveApp([
      reply(draft),
      reply(rename(1, "the Hog's Head"), rename(2, "the Boar")),
      reply(say(".")),
    ]);
    const seen: string[][] = [];
    app.watch((e) => {
      if (e.channel !== "plan:changed" || e.payload.head !== 2) return;
      app?.reopen();
      render(<Thread />);
      seen.push(numbers());
    });
    await app.run("An inn");
    expect(seen).toEqual([["v1", "v2"]]);
    expect(numbers()).toEqual(["v1", "v2", "v3"]);
  });
});

describe("what the GM opened stays open", () => {
  it("a line's more, and Claude's reasoning, when the message arrives", async () => {
    let opened = false;
    const steps: ScriptedStep[] = [
      reply(draft),
      {
        kind: "reply",
        stream: [{ type: "reasoning_delta", text: "A roof first." }],
        parts: [{ type: "reasoning", text: "A roof first." }, design(1, "Shelter"), rename(2, "the Boar")],
      },
      reply(say("An inn.")),
    ];
    app = await liveApp(steps);
    render(<Thread />);
    useSettings.setState({ settings: { ...defaultSettings(), showReasoning: true } });
    app.watch((e) => {
      if (opened || e.channel !== "plan:changed" || e.payload.head !== 2) return;
      opened = true;
      fireEvent.click(screen.getByRole("button", { name: "More about v2" }));
      (document.querySelector(".reasoning") as HTMLDetailsElement).open = true;
    });
    await app.run("An inn");
    expect(opened).toBe(true);
    expect(screen.getByRole("button", { name: "More about v2" })).toHaveAttribute("aria-expanded", "true");
    expect(document.querySelector(".reasoning")).toHaveAttribute("open");
    expect(document.querySelectorAll(".reasoning")).toHaveLength(1);
  });
});

describe("what a screen reader hears", () => {
  it("one short line per version, as it is made", async () => {
    const heard: string[] = [];
    app = await liveApp([
      reply(draft),
      reply(rename(1, "the Hog's Head"), rename(2, "the Boar")),
      reply(say("An inn.")),
    ]);
    render(<RunAnnouncer />);
    const region = document.querySelector('[aria-relevant="additions"]') as HTMLElement;
    new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) heard.push(n.textContent ?? "");
    }).observe(region, { childList: true });
    await app.run("An inn");
    expect(heard).toEqual([
      "Version 1: Inn.",
      "Version 2: Renamed to the Hog's Head.",
      "Version 3: Renamed to the Boar.",
    ]);
  });
});
