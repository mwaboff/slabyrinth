/** Which versions have no message yet, where the chat puts them, and what each one took. */
import { describe, expect, it } from "vitest";
import type { ChatItem } from "../../../main/agent/provider/types";
import type { ChatMessageMeta } from "../../../shared/project";
import type { VersionRow } from "../../stores/project";
import { buildEntries } from "./Thread";
import { changesBeyondTitle, unsavedVersions, versionsTook } from "./versions";

const T0 = Date.UTC(2026, 11, 21, 12);
const at = (s: number): string => new Date(T0 + s * 1000).toISOString();
const by = { providerId: "anthropic", modelId: "m" };
const user = (id: string, s: number): ChatItem => ({ type: "user", id, text: id, createdAt: at(s) });
const ai = (id: string, turnId: string, s: number): ChatItem => ({
  type: "assistant",
  id,
  turnId,
  parts: [{ type: "text", text: id }],
  stopReason: "tool_use",
  servedBy: by,
  createdAt: at(s),
});
const results = (turnId: string, s: number): ChatItem => ({
  type: "tool_results",
  id: `r${String(s)}`,
  turnId,
  results: [],
  createdAt: at(s),
});
/** A version of Claude's, made at `s`, whose turn had cost `usd` by then. */
const made = (number: number, messageId: string, s: number, usd = 0): VersionRow => ({
  number,
  parentNumber: number - 1,
  author: "ai",
  createdAt: at(s),
  summary: `Version ${String(number)}`,
  changeSummary: [],
  causeType: "ops",
  messageId,
  cost: { currency: "USD", amount: usd },
});
const ran = (seconds: number): ChatMessageMeta => ({
  selection: { ...by, effort: null },
  servedBy: by,
  effortUsed: null,
  durationMs: seconds * 1000,
  usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
  cost: null,
  status: "complete",
  versions: [],
});

describe("versions without a message", () => {
  const items = [user("ask", 10), ai("a1", "t1", 20)];

  it("are those of the step that goes on: not an earlier conversation's, not a retried reply's", () => {
    const versions = [made(1, "archived", 1), made(2, "a1", 21), made(3, "retried", 25), made(4, "a2", 30)];
    expect(unsavedVersions(items, versions, [3]).map((v) => v.number)).toEqual([4]);
    expect(unsavedVersions([], versions, [])).toEqual([]);
  });

  it("stand in the reply that made them, also when the app was closed before the message was saved", () => {
    const later = [...items, user("next", 40), ai("b1", "t2", 45)];
    const where = (list: ChatItem[], versions: VersionRow[], run?: string): string[] =>
      buildEntries(list, versions, [], [], [], run === undefined ? null : { turnId: run, at: at(50) }).map(
        (e) =>
          e.kind === "ai"
            ? `${e.items.map((i) => i.id).join("+")}:${e.unsaved.map((v) => `v${String(v.number)}`).join("+")}`
            : e.kind,
      );
    expect(where(later, [made(1, "lost", 30)])).toEqual(["user", "a1:v1", "user", "b1:"]);
    expect(where([user("ask", 10)], [made(1, "lost", 30)])).toEqual(["user", ":v1"]);
    // the run that goes on has its place before it has said anything
    expect(where([user("ask", 10)], [], "t1")).toEqual(["user", ":"]);
    expect(where(items, [made(1, "a2", 30)], "t1")).toEqual(["user", "a1:v1"]);
    expect(where(later, [made(1, "lost", 30), made(2, "b2", 55)], "t2")).toEqual([
      "user",
      "a1:v1",
      "user",
      "b1:v2",
    ]);
  });
});

describe("what a version took", () => {
  // two in the first step (at 20 s and 20.2 s), one in the second
  const versions = [made(1, "a1", 20, 0.1), made(2, "a1", 20.2, 0.1), made(3, "a2", 50, 0.25)];
  const took = (...args: Parameters<typeof versionsTook> extends [unknown, ...infer R] ? R : never) =>
    [...versionsTook(versions, ...args)].map(([n, t]) => [
      n,
      t.ms === undefined ? null : Math.round(t.ms / 1000),
      t.usd === undefined ? null : Math.round(t.usd * 100) / 100,
    ]);
  const all = [
    [1, 15, 0.1],
    [2, null, null],
    [3, 30, 0.15],
  ];

  it("is known as it is saved and the same after its message, after the run, and in a map opened again", () => {
    const run = { turnId: "t1", begunAt: T0 + 5000 };
    const first = [user("ask", 4), ai("a1", "t1", 19), results("t1", 21)];
    const second = [...first, ai("a2", "t1", 48), results("t1", 51)];
    expect(took([user("ask", 4)], {}, run)).toEqual(all);
    expect(took(first, {}, run)).toEqual(all);
    expect(took(second, {}, run)).toEqual(all);
    const meta = { a1: ran(16), a2: ran(46) };
    expect(took(second, meta, run)).toEqual(all);
    expect(took(second, meta, null)).toEqual(all);
  });

  it("stays when the GM answers a question of a later step: the answer is of the next turn, whenever it comes", () => {
    const steps = [ai("a1", "t1", 19), results("t1", 21), ai("a2", "t1", 48), results("t1", 51)];
    const meta = { a1: ran(16), a2: ran(46), asks: ran(51) };
    for (const answered of [58, 300]) {
      const items = [user("ask", 4), ...steps, ai("asks", "t1", 55), results("t2", answered)];
      expect(took(items, meta, null), `answered at ${String(answered)} s`).toEqual(all);
      expect(took(items, meta, { turnId: "t2", begunAt: T0 + answered * 1000 })).toEqual(all);
    }
  });

  it("is left out where nothing says when the run began", () => {
    const items = [user("ask", 4), ai("a1", "t1", 19), ai("a2", "t1", 48)];
    expect(took(items, {}, null)).toEqual([
      [1, null, 0.1],
      [2, null, null],
      [3, null, 0.15],
    ]);
  });
});

describe("what a card says beyond its title", () => {
  it("is nothing for a design, whose one change is the title again", () => {
    expect(changesBeyondTitle({ summary: "Built Well", changeSummary: ["Built Well"] })).toEqual([]);
    expect(changesBeyondTitle({ summary: "Built Well", changeSummary: ["built well."] })).toEqual([]);
    expect(changesBeyondTitle({ summary: "A yard", changeSummary: ["A yard", "Two gates"] })).toEqual([
      "Two gates",
    ]);
  });
});
