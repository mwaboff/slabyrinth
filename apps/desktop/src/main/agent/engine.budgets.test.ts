/**
 * Generator 8's budgets in whole conversations with the fake model (no network): versions that change only assemblies
 * spend their own budget and stop the turn with "assembly_limit"; "Keep going" extends the budget the turn stopped on;
 * close-ups spend theirs, at most 4 of one assembly; each result that made a version or a picture ends with what is
 * left; an assembly changed after the model's last look gets the app's one nudge, inside the step limit and only with a
 * close-up left for it, and the turn's end names what stayed unseen. A conversation on tools-1.13.0 gets none of it.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Render3dRequest, Render3dResult } from "@slabyrinth/core/agent";
import type { Assembly, MapPlan } from "@slabyrinth/core/contracts/plan";
import type { AppSettings } from "../../shared/project";
import { SlabyrinthConversationEngine } from "./engine";
import { DefaultProviderRegistry } from "./provider/registry";
import type { ChatItem, ModelDescriptor, StepRequest } from "./provider/types";
import { MemoryHost, defaultSettings, newProject } from "./testing/memoryHost";
import { ScriptedProvider, call, say, type ScriptedStep } from "./testing/scriptedProvider";

const FIXTURE = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL("../../../../../packages/core/test/fixtures/plans/assembly-ground.json", import.meta.url),
    ),
    "utf8",
  ),
) as MapPlan;
const shelter = FIXTURE.assemblies?.[0] as Assembly;

/** The fixture as the model authors it: no assemblies, no stamps. */
function authored(): Record<string, unknown> {
  const left = new Set(["schema", "generator", "id", "assemblies", "pieces", "kits"]);
  const rest = Object.fromEntries(Object.entries(FIXTURE).filter(([k]) => !left.has(k)));
  return { ...rest, levels: FIXTURE.levels.map((l) => ({ ...l, stamps: [] })) };
}

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

/** A host whose scene worker answers every picture with a fixed sheet. */
class PictureHost extends MemoryHost {
  asked: Render3dRequest[] = [];
  render3d(req: Render3dRequest): Promise<Render3dResult> {
    this.asked.push(req);
    return Promise.resolve({
      png: PNG,
      captions: (req.shots ?? ["overview"]).map((s) => s),
      suggestions: "",
    });
  }
}

let ids = 0;
const create = (): ScriptedStep => ({
  kind: "reply",
  parts: [call("create_plan", { replace: false, summary: "Yard", changes: ["A yard"], plan: authored() })],
});
/** write_assembly of the shelter, as new or again (`notes` makes a second write a change). */
const write = (base: number, notes?: string, id = `w${String(++ids)}`): ScriptedStep => ({
  kind: "reply",
  parts: [
    call(
      "write_assembly",
      {
        baseVersion: base,
        id: shelter.id,
        name: shelter.name,
        meant: shelter.meant,
        pieces: Object.entries(shelter.pieces).map(([key, pid]) => ({ key, id: pid.slice(0, 8) })),
        parts: shelter.parts,
        ...(notes !== undefined ? { notes } : {}),
      },
      id,
    ),
  ],
});
const place = (base: number): ScriptedStep => ({
  kind: "reply",
  parts: [
    call("edit_plan", {
      baseVersion: base,
      summary: "Place the shelter",
      changes: ["Placed the shelter"],
      ops: [
        {
          op: "add",
          element: {
            kind: "stamp",
            level: "yard",
            value: { id: "shelter_west", assembly: shelter.id, at: [5, 6], rot: 0 },
          },
        },
      ],
    }),
  ],
});
const look = (shot: string, id = `v${String(++ids)}`): ScriptedStep => ({
  kind: "reply",
  parts: [call("view_build_3d", { shots: [shot] }, id)],
});
const done = (): ScriptedStep => ({ kind: "reply", parts: [say("Done.")] });

const settingsWith = (agent: Partial<NonNullable<AppSettings["agent"]>>): AppSettings => ({
  ...defaultSettings(),
  agent: { maxRevisionsPerTurn: 4, view3d: true, maxPicturesPerTurn: 6, ...agent },
});

/** The fake model, as one that does not read pictures. */
class NoImageInput extends ScriptedProvider {
  override async listModels(): Promise<ModelDescriptor[]> {
    return (await super.listModels()).map((d) => ({ ...d, imageInput: false }));
  }
}

function setup(
  steps: ScriptedStep[] | ((req: StepRequest, i: number) => ScriptedStep),
  o: { settings?: AppSettings; tools?: string; imageTool?: boolean; imageInput?: boolean } = {},
) {
  const provider = o.imageInput === false ? new NoImageInput(steps) : new ScriptedProvider(steps);
  const host = new PictureHost(
    newProject(undefined, {
      systemPromptVersion: o.tools === "tools-1.13.0" ? "sp-1.17.0" : "sp-1.18.0",
      toolsVersion: o.tools ?? "tools-1.14.0",
      imageToolEnabled: o.imageTool ?? true,
      toolMode: "native",
    }),
    { settings: o.settings ?? settingsWith({}) },
  );
  let n = 0;
  const engine = new SlabyrinthConversationEngine(host, {
    registry: new DefaultProviderRegistry([provider]),
    newId: () => `id${String(++n)}`,
    sleep: () => Promise.resolve(),
    random32: () => 42,
  });
  const textOf = (callId: string): string =>
    host
      .conv()
      .items.flatMap((i) => (i.type === "tool_results" ? i.results : []))
      .filter((r) => r.callId === callId)
      .flatMap((r) => r.content.map((c) => (c.type === "text" ? c.text : "")))
      .join("\n");
  const lastLine = (callId: string): string => textOf(callId).split("\n").at(-1) ?? "";
  const nudges = (): string[] =>
    host
      .conv()
      .items.filter((i): i is Extract<ChatItem, { type: "context" }> => i.type === "context")
      .filter((i) => i.reason === "phase")
      .map((i) => i.text);
  return { provider, host, engine, textOf, lastLine, nudges };
}

const stops = (host: MemoryHost) => host.eventsOf("turn_finished").map((e) => e.stopReason);

describe("generator-8 budgets", () => {
  it("a version that changes only assemblies spends the assembly budget; at its limit the turn stops so", async () => {
    const s = setup([create(), write(1, undefined, "w1"), place(2), done()], {
      settings: settingsWith({ maxRevisionsPerTurn: 2, maxAssemblyRevisionsPerTurn: 2 }),
    });
    await s.engine.send({ text: "a shelter in a yard", intent: "plan" });
    await s.engine.whenIdle();
    // v1 the map (1 of 2), v2 the design and v3 its placement (2 of 2): the assembly limit, not the map's
    expect(s.host.project?.history.head).toBe(3);
    expect(stops(s.host)).toEqual(["assembly_limit"]);
    expect(s.host.eventsOf("turn_finished")[0]).toMatchObject({ canContinue: true });
    expect(s.lastLine("w1")).toBe(
      "Left this message: map changes 1, assembly changes 1, pictures 5, close-ups 12 (4 for Brick-backed shelter).",
    );
  });

  it("Keep going extends the budget the turn stopped on, by the allowance asked", async () => {
    // (the last turn ends twice: the app's nudge about the unseen change, then the end)
    const s = setup(
      [create(), write(1), place(2), write(3, "again"), write(4, "and again"), done(), done()],
      { settings: settingsWith({ maxRevisionsPerTurn: 1, maxAssemblyRevisionsPerTurn: 2 }) },
    );
    await s.engine.send({ text: "a shelter in a yard", intent: "plan" });
    await s.engine.whenIdle();
    // the first draft spends the one map change
    expect(stops(s.host)).toEqual(["revision_limit"]);
    await s.engine.continue({ allowance: 1 });
    await s.engine.whenIdle();
    expect(stops(s.host)).toEqual(["revision_limit", "assembly_limit"]);
    // no budget named: the assembly budget the turn stopped on, at the allowance (1), not the setting (2)
    await s.engine.continue({ allowance: 1 });
    await s.engine.whenIdle();
    expect(stops(s.host)).toEqual(["revision_limit", "assembly_limit", "assembly_limit"]);
    await s.engine.continue({ allowance: 3, budget: "assembly" });
    await s.engine.whenIdle();
    expect(stops(s.host).at(-1)).toBe("end_turn");
    expect(s.host.eventsOf("turn_failed")).toEqual([]);
    expect(s.host.project?.history.head).toBe(5);
  });

  it("close-ups spend their own budget, at most 4 of one assembly, each said in the result's last line", async () => {
    const s = setup(
      [
        create(),
        write(1),
        look("design:shelter", "c1"),
        look("design:shelter", "c2"),
        look("design:shelter", "c3"),
        look("design:shelter", "c4"),
        look("design:shelter", "c5"),
        look("overview", "m1"),
        done(),
      ],
      { settings: settingsWith({ maxCloseUpsPerTurn: 10 }) },
    );
    await s.engine.send({ text: "a shelter", intent: "plan" });
    await s.engine.whenIdle();
    expect(s.lastLine("c1")).toBe(
      "Left this message: map changes 3, assembly changes 15, pictures 5, close-ups 9 (3 for Brick-backed shelter).",
    );
    expect(s.lastLine("c4")).toBe(
      "Left this message: map changes 3, assembly changes 15, pictures 5, close-ups 6 (0 for Brick-backed shelter).",
    );
    expect(s.textOf("c5")).toContain(
      "no more close-ups of Brick-backed shelter for this message (at most 4 per assembly)",
    );
    expect(s.textOf("c5")).toContain(
      "no more close-ups of it until the GM's next message: go by the checks in write_assembly's results, and tell the GM what is left",
    );
    // a map picture after them still has its own budget
    expect(s.lastLine("m1")).toBe(
      "Left this message: map changes 3, assembly changes 15, pictures 4, close-ups 6.",
    );
    expect(s.host.asked).toHaveLength(6); // the first draft's look, four close-ups, the overview
  });

  it("the message's close-ups spent: refused in their own words", async () => {
    const s = setup(
      [create(), write(1), look("design:shelter", "c1"), look("design:shelter", "c2"), done()],
      {
        settings: settingsWith({ maxCloseUpsPerTurn: 1 }),
      },
    );
    await s.engine.send({ text: "a shelter", intent: "plan" });
    await s.engine.whenIdle();
    expect(s.textOf("c2")).toContain("no more close-ups for this message (the GM allows 1 per message)");
    expect(s.textOf("c2")).toContain(
      "no more close-ups until the GM's next message: go by the checks in write_assembly's results, and tell the GM what is left",
    );
  });

  it("an assembly written and never looked at: one nudge, then the turn's end names it", async () => {
    const s = setup([create(), write(1), done(), done()]);
    await s.engine.send({ text: "a shelter", intent: "plan" });
    await s.engine.whenIdle();
    expect(s.nudges()).toEqual([
      "You wrote Brick-backed shelter (now v2) and have not looked at it yet. Look at it with view_build_3d design:shelter and fix what you see, or tell the GM why not.",
    ]);
    expect(s.provider.requests).toHaveLength(4); // the nudge's one extra step, and no second nudge
    expect(s.host.eventsOf("turn_finished")[0]).toMatchObject({
      stopReason: "end_turn",
      unseen: ["Brick-backed shelter"],
    });
  });

  it("Keep going on built pieces keeps what the message spent: map changes still stop at the map limit", async () => {
    const rename = (base: number, id: string): ScriptedStep => ({
      kind: "reply",
      parts: [
        call(
          "edit_plan",
          {
            baseVersion: base,
            summary: "Rename",
            changes: ["Renamed"],
            ops: [{ op: "update", id: "yard", set: { name: `Yard ${String(base)}` } }],
          },
          id,
        ),
      ],
    });
    const s = setup([create(), write(1), rename(2, "r1"), rename(3, "r2"), done()], {
      settings: settingsWith({ maxRevisionsPerTurn: 2, maxAssemblyRevisionsPerTurn: 1 }),
    });
    await s.engine.send({ text: "a shelter", intent: "plan" });
    await s.engine.whenIdle();
    expect(stops(s.host)).toEqual(["assembly_limit"]);
    await s.engine.continue({ allowance: 1, budget: "assembly" });
    await s.engine.whenIdle();
    // the draft was one map change: one rename reaches the limit of 2, and the app asks before the second
    expect(stops(s.host)).toEqual(["assembly_limit", "revision_limit"]);
    expect(s.host.project?.history.head).toBe(3);
    // counted from the GM's message: a map change, a picture (the draft's look) and a design spent before Keep going
    expect(s.lastLine("r1")).toBe(
      "Left this message: map changes 0, assembly changes 1, pictures 5, close-ups 12.",
    );
  });

  it("the 4 close-ups of one assembly hold across Keep going", async () => {
    const s = setup(
      [
        create(),
        write(1),
        look("design:shelter"),
        look("design:shelter"),
        look("design:shelter"),
        write(2, "again"),
        look("design:shelter", "k1"),
        look("design:shelter", "k2"),
        done(),
      ],
      // (two designs before the limit: three close-ups, then the second design stops the turn)
      { settings: settingsWith({ maxAssemblyRevisionsPerTurn: 2 }) },
    );
    await s.engine.send({ text: "a shelter", intent: "plan" });
    await s.engine.whenIdle();
    expect(stops(s.host)).toEqual(["assembly_limit"]);
    await s.engine.continue({ allowance: 1, budget: "assembly" });
    await s.engine.whenIdle();
    expect(s.lastLine("k1")).toMatch(/\(0 for Brick-backed shelter\)\.$/);
    expect(s.textOf("k2")).toContain(
      "no more close-ups of Brick-backed shelter for this message (at most 4 per assembly)",
    );
  });

  it("a change before Keep going is still the same message's: the continued turn nudges and names it", async () => {
    const s = setup([create(), write(1), done(), done()], {
      settings: settingsWith({ maxAssemblyRevisionsPerTurn: 1 }),
    });
    await s.engine.send({ text: "a shelter", intent: "plan" });
    await s.engine.whenIdle();
    expect(s.host.eventsOf("turn_finished")[0]).toMatchObject({
      stopReason: "assembly_limit",
      unseen: ["Brick-backed shelter"],
    });
    await s.engine.continue({ allowance: 1 });
    await s.engine.whenIdle();
    expect(s.nudges()).toHaveLength(1);
    expect(s.host.eventsOf("turn_finished")[1]).toMatchObject({
      stopReason: "end_turn",
      unseen: ["Brick-backed shelter"],
    });
  });

  it("two designs written and one looked at: the nudge and the turn's end name only the other", async () => {
    const hut: ScriptedStep = {
      kind: "reply",
      parts: [
        call("write_assembly", {
          baseVersion: 2,
          id: "hut",
          name: "Hut",
          pieces: Object.entries(shelter.pieces).map(([key, pid]) => ({ key, id: pid.slice(0, 8) })),
          parts: shelter.parts,
        }),
      ],
    };
    const s = setup([create(), write(1), hut, look("design:shelter"), done(), done()]);
    await s.engine.send({ text: "a shelter and a hut", intent: "plan" });
    await s.engine.whenIdle();
    expect(s.nudges()).toEqual([
      "You wrote Hut (now v3) and have not looked at it yet. Look at it with view_build_3d design:hut and fix what you see, or tell the GM why not.",
    ]);
    expect(s.host.eventsOf("turn_finished")[0]?.unseen).toEqual(["Hut"]);
  });

  it("Stop during the nudge's step ends the turn as stopped, with no second nudge", async () => {
    const s = setup([create(), write(1), done(), { kind: "hang" }]);
    const { turnId } = await s.engine.send({ text: "a shelter", intent: "plan" });
    for (let i = 0; i < 200 && s.provider.requests.length < 4; i++)
      await new Promise((r) => setTimeout(r, 5));
    expect(s.nudges()).toHaveLength(1);
    await s.engine.cancel(turnId);
    await s.engine.whenIdle();
    expect(s.host.eventsOf("turn_finished").map((e) => e.stopReason)).toEqual(["cancelled"]);
    expect(s.nudges()).toHaveLength(1);
    expect(s.host.project?.history.head).toBe(2);
  });

  it("a look after the change answers it: no nudge, nothing unseen", async () => {
    const s = setup([create(), write(1), place(2), look("close:shelter_west"), done()]);
    await s.engine.send({ text: "a shelter", intent: "plan" });
    await s.engine.whenIdle();
    expect(s.nudges()).toEqual([]);
    expect(s.host.eventsOf("turn_finished")[0]?.unseen).toBeUndefined();
  });

  it("changed after a look in an earlier message: the nudge names both versions and the placement's close-up", async () => {
    const s = setup([
      create(),
      write(1),
      place(2),
      look("close:shelter_west"),
      done(),
      write(3, "taller"),
      done(),
      done(),
    ]);
    await s.engine.send({ text: "a shelter", intent: "plan" });
    await s.engine.whenIdle();
    await s.engine.send({ text: "make it taller", intent: "plan" });
    await s.engine.whenIdle();
    expect(s.nudges()).toEqual([
      "You changed Brick-backed shelter after your last look at it (v3, now v4). Look at it with view_build_3d close:shelter_west and fix what you see, or tell the GM why not.",
    ]);
  });

  it("no nudge when its close-ups are spent, but the turn's end still names it", async () => {
    const s = setup([create(), write(1), look("design:shelter"), write(2, "again"), done()], {
      settings: settingsWith({ maxCloseUpsPerTurn: 1 }),
    });
    await s.engine.send({ text: "a shelter", intent: "plan" });
    await s.engine.whenIdle();
    expect(s.nudges()).toEqual([]);
    expect(s.host.eventsOf("turn_finished")[0]?.unseen).toEqual(["Brick-backed shelter"]);
  });

  it("no nudge past the step limit (the app's nudge step counts as a step)", async () => {
    // 24 steps: the draft, the design, 21 reads, and the end at the 24th
    const steps: ScriptedStep[] = [
      create(),
      write(1),
      ...Array.from({ length: 21 }, (): ScriptedStep => ({
        kind: "reply",
        parts: [call("view_plan", { format: "summary" })],
      })),
      done(),
    ];
    const s = setup(steps, { settings: settingsWith({ maxStepsPerTurn: 24 }) });
    await s.engine.send({ text: "a shelter", intent: "plan" });
    await s.engine.whenIdle();
    expect(s.provider.requests).toHaveLength(24);
    expect(s.nudges()).toEqual([]);
    expect(s.host.eventsOf("turn_finished")[0]?.unseen).toEqual(["Brick-backed shelter"]);
  });

  it("60 steps by default under generator-8 texts; 24 on tools-1.13.0", async () => {
    const reads = (n: number): ScriptedStep[] =>
      Array.from({ length: n }, (): ScriptedStep => ({
        kind: "reply",
        parts: [call("view_plan", { format: "summary" })],
      }));
    const now = setup([...reads(70)]);
    await now.engine.send({ text: "look around", intent: "chat" });
    await now.engine.whenIdle();
    expect(now.provider.requests).toHaveLength(60);
    const before = setup([...reads(30)], { tools: "tools-1.13.0" });
    await before.engine.send({ text: "look around", intent: "chat" });
    await before.engine.whenIdle();
    expect(before.provider.requests).toHaveLength(24);
  });

  it("a conversation on tools-1.13.0: no budget line, no assembly budget, no nudge", async () => {
    const s = setup([create(), done()], {
      tools: "tools-1.13.0",
      settings: settingsWith({ maxRevisionsPerTurn: 1 }),
    });
    await s.engine.send({ text: "a yard", intent: "plan" });
    await s.engine.whenIdle();
    const created = s.host
      .conv()
      .items.flatMap((i) => (i.type === "tool_results" ? i.results : []))
      .find((r) => r.name === "create_plan");
    const text = (created?.content ?? []).map((c) => (c.type === "text" ? c.text : "")).join("\n");
    expect(text).not.toContain("Left this message");
    expect(stops(s.host)).toEqual(["revision_limit"]);
    expect(s.nudges()).toEqual([]);
  });

  it("a GM with 3D pictures off gets no close-ups, no nudge and nothing reported unseen", async () => {
    const s = setup([create(), write(1, undefined, "w1"), look("design:shelter", "c1"), done()], {
      settings: settingsWith({ view3d: false }),
    });
    await s.engine.send({ text: "a shelter", intent: "plan" });
    await s.engine.whenIdle();
    expect(s.textOf("c1")).toContain("3D pictures are not available now");
    expect(s.host.asked).toHaveLength(0);
    expect(s.nudges()).toEqual([]);
    expect(s.host.eventsOf("turn_finished")[0]?.unseen).toBeUndefined();
    expect(s.lastLine("w1")).toBe(
      "Left this message: map changes 3, assembly changes 15, pictures 0, close-ups 0 (0 for Brick-backed shelter).",
    );
  });

  for (const [what, o] of [
    ["a conversation with no image tool", { imageTool: false }],
    ["a model that does not read pictures", { imageInput: false }],
  ] as const)
    it(`${what} is told it has no pictures and no close-ups, whatever the settings allow`, async () => {
      const s = setup([create(), write(1, undefined, "w1"), done()], o);
      await s.engine.send({ text: "a shelter", intent: "plan" });
      await s.engine.whenIdle();
      expect(s.lastLine("w1")).toBe(
        "Left this message: map changes 3, assembly changes 15, pictures 0, close-ups 0 (0 for Brick-backed shelter).",
      );
      expect(s.nudges()).toEqual([]);
    });

  // piece sheets (find_pieces show) are close-ups too (AppSettings.agent.maxCloseUpsPerTurn); the app draws none yet
  // (PieceIndex.sheet), so nothing counts them. Count them, and write and sign their refusal, when sheets are built.
  it.todo("a piece sheet spends a close-up of the message once the app draws piece sheets");
});
