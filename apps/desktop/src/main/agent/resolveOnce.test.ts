/**
 * The model's tools work each plan out once (resolveOnce.ts), and say word for word what they said when every step
 * worked it out for itself. resolvePlan is wrapped to count.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentToolContext, ExecutorPorts, ToolOutcome } from "@slabyrinth/core/agent";
import type { MapPlan } from "@slabyrinth/core/contracts/plan";
import { bundledPalettes } from "@slabyrinth/core/palette";
import type { ChatEvent } from "../../shared/ipc";

const counter = vi.hoisted(() => ({ resolves: 0, fail: false }));
vi.mock("../../../../../packages/core/src/resolve/resolvePlan", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../../../../packages/core/src/resolve/resolvePlan")>();
  return {
    ...real,
    resolvePlan: (...args: Parameters<typeof real.resolvePlan>) => {
      counter.resolves++;
      if (counter.fail) throw new Error("no resolve");
      return real.resolvePlan(...args);
    },
  };
});

const { createToolExecutor, defaultExecutorPorts } = await import("@slabyrinth/core/agent");
const { resolveOncePorts } = await import("./resolveOnce");
const { SlabyrinthConversationEngine } = await import("./engine");
const { DefaultProviderRegistry } = await import("./provider/registry");
const { MemoryHost, newProject } = await import("./testing/memoryHost");
const { ScriptedProvider, call, say } = await import("./testing/scriptedProvider");

const stored = (name: string): Record<string, unknown> =>
  JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(`../../../../../packages/core/test/fixtures/plans/${name}.json`, import.meta.url),
      ),
      "utf8",
    ),
  ) as Record<string, unknown>;

/** A stored plan as the model writes one (its rooms keep their numbers). */
function authored(name: string): Record<string, unknown> {
  const plan = stored(name);
  for (const k of ["schema", "generator", "id", "assemblies", "pieces", "kits"])
    Reflect.deleteProperty(plan, k);
  return plan;
}

const palettes = bundledPalettes();
function ctx(plan: MapPlan | null, head: number): AgentToolContext {
  return {
    plan,
    head,
    brief: {},
    renderImage: null,
    estimate: () => ({ perLevel: [], totalAssets: 0, estimatedChunks: 1, diagnostics: [] }),
    catalog: { themes: [], featureCoverage: () => ({}) },
    newSeed: () => 1234,
    newPlanId: () => "00000000-0000-4000-8000-000000000001",
    palettes,
  };
}

/** A draft, a change that stands, one against an old version, and two looks: each result, and its resolves. */
async function session(
  ports: ExecutorPorts,
  name: string,
): Promise<{ results: ToolOutcome[]; resolves: number[] }> {
  const run = createToolExecutor(ports);
  const results: ToolOutcome[] = [];
  const resolves: number[] = [];
  let plan: MapPlan | null = null;
  let head = 0;
  const step = async (tool: string, input: unknown): Promise<void> => {
    counter.resolves = 0;
    const out = await run(ctx(plan, head), tool, input);
    results.push(out);
    resolves.push(counter.resolves);
    if (out.ok && out.newPlan) {
      plan = out.newPlan.plan;
      head++;
    }
  };
  await step("create_plan", { replace: false, summary: "Draft", plan: authored(name) });
  const first = (plan as MapPlan | null)?.levels.flatMap((l) => l.areas)[0];
  if (!first) throw new Error(`${name} has no area`);
  const ops = [{ op: "update", id: first.id, set: { name: "The Long Hall" } }];
  await step("edit_plan", { baseVersion: 1, ops, summary: "Renamed it" });
  await step("edit_plan", { baseVersion: 1, ops, summary: "Against an old version" });
  await step("view_plan", { format: "outline" });
  await step("view_plan", { format: "ascii" });
  return { results, resolves };
}

beforeEach(() => {
  counter.resolves = 0;
  counter.fail = false;
});

describe("the model's tools work a plan out once", () => {
  it.each(["two-rooms-door", "dungeon-complex-v1", "stated-character-v1", "upper-storeys-v1"])(
    "%s: the same results to the byte, with one resolve for each new plan",
    async (name) => {
      const before = await session(defaultExecutorPorts, name);
      const now = await session(resolveOncePorts(), name);
      expect(before.results.map((r) => r.ok)).toEqual([true, true, false, true, true]);
      expect(JSON.stringify(now.results)).toBe(JSON.stringify(before.results));
      // the change needs the plan before it (kept from the draft) and the one after; the looks need nothing new
      const [draft = 0, change = 0, ...rest] = now.resolves;
      expect(change).toBe(1);
      expect(rest).toEqual([0, 0, 0]);
      // (a draft whose rooms have no numbers yet is checked before and after it is numbered: two plans)
      expect(draft).toBeLessThanOrEqual(2);
      const total = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);
      expect(total(before.resolves)).toBeGreaterThan(2 * total(now.resolves));
    },
  );

  it("other palettes are worked out again, and so is a plan whose resolve failed", () => {
    const ports = resolveOncePorts();
    const plan = stored("two-rooms-door") as unknown as MapPlan;
    ports.resolvePlan?.(plan, palettes, 1);
    expect(ports.resolvePlan?.(structuredClone(plan), palettes, 7).planVersion).toBe(7);
    expect(counter.resolves).toBe(1);
    ports.resolvePlan?.(plan, { ...palettes }, 1);
    expect(counter.resolves).toBe(2);
    counter.fail = true;
    const other = { ...plan, seed: 99 };
    expect(() => ports.resolvePlan?.(other, palettes, 1)).toThrow("no resolve");
    counter.fail = false;
    ports.resolvePlan?.(other, palettes, 1);
    expect(counter.resolves).toBe(4);
  });

  it("a plan that cannot be resolved is answered as before, with the reason", async () => {
    const head = stored("two-rooms-door") as unknown as MapPlan;
    const answers = async (ports: ExecutorPorts): Promise<string[]> => {
      const run = createToolExecutor(ports);
      const ops = [{ op: "update", id: head.levels[0]?.areas[0]?.id, set: { name: "The Long Hall" } }];
      const calls: Array<[AgentToolContext, string, unknown]> = [
        [ctx(null, 0), "create_plan", { replace: false, summary: "Draft", plan: authored("two-rooms-door") }],
        [ctx(head, 1), "edit_plan", { baseVersion: 1, ops, summary: "Renamed it" }],
        [ctx(head, 1), "view_plan", { format: "outline" }],
        [ctx(head, 1), "view_plan", { format: "ascii" }],
      ];
      const out: string[] = [];
      for (const [c, tool, input] of calls) out.push(JSON.stringify(await run(c, tool, input)));
      return out;
    };
    counter.fail = true;
    const now = await answers(resolveOncePorts());
    expect(now).toEqual(await answers(defaultExecutorPorts));
    // (the views leave out what they cannot know; a change is refused, and says why)
    for (const said of now.slice(0, 2)) expect(said).toContain("the plan could not be resolved: no resolve");
  });

  it("the outline a conversation opens with shares its resolve with the tools", async () => {
    const resolvesOf = async (executorPorts?: ExecutorPorts): Promise<number> => {
      const provider = new ScriptedProvider([
        { kind: "reply", parts: [call("view_plan", { format: "outline" }, "c1")] },
        { kind: "reply", parts: [say("Done.")] },
      ]);
      const host = new MemoryHost(newProject());
      host.commitVersion({
        plan: stored("two-rooms-door") as unknown as MapPlan,
        author: "user",
        summary: "The first draft",
        cause: { type: "create" },
      });
      const engine = new SlabyrinthConversationEngine(host, {
        registry: new DefaultProviderRegistry([provider]),
        sleep: () => Promise.resolve(),
        ...(executorPorts ? { executorPorts } : {}),
      });
      counter.resolves = 0;
      await engine.send({ text: "what is this?", intent: "plan" });
      await engine.whenIdle();
      expect(JSON.stringify(provider.requests[0]?.transcript)).toContain("AREA front room #1");
      return counter.resolves;
    };
    expect(await resolvesOf(defaultExecutorPorts)).toBeGreaterThan(1);
    expect(await resolvesOf()).toBe(1);
  });

  /** Resolves from the end of a turn's one tool call to the end of the turn. */
  async function resolvesAfterTheTool(executorPorts?: ExecutorPorts): Promise<number> {
    const provider = new ScriptedProvider([
      {
        kind: "reply",
        parts: [
          call("create_plan", { replace: false, summary: "Draft", plan: authored("two-rooms-door") }, "c1"),
        ],
      },
      { kind: "reply", parts: [say("Done.")] },
    ]);
    const host = new MemoryHost(newProject());
    const engine = new SlabyrinthConversationEngine(host, {
      registry: new DefaultProviderRegistry([provider]),
      sleep: () => Promise.resolve(),
      ...(executorPorts ? { executorPorts } : {}),
    });
    const emit = host.emit.bind(host);
    host.emit = (e: ChatEvent) => {
      if (e.type === "tool_call_finished") counter.resolves = 0;
      emit(e);
    };
    await engine.send({ text: "draw", intent: "plan" });
    await engine.whenIdle();
    expect(host.project?.history.head).toBe(1);
    expect(host.events.at(-1)?.type).toBe("turn_finished");
    return counter.resolves;
  }

  it("the check at the end of a turn takes what the tools worked out", async () => {
    expect(await resolvesAfterTheTool(defaultExecutorPorts)).toBeGreaterThan(0);
    expect(await resolvesAfterTheTool()).toBe(0);
  });
});
