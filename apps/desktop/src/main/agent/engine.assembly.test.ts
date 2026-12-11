/**
 * An assembly through the engine, as the model would build one (a scripted provider: no network, no API): create_plan
 * without assemblies, write_assembly with the design, edit_plan placing it with a stamp, compile_preview, then the
 * stored plan read back. The seat's tool list is the app's: write_assembly needs no seat-only code.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { realize } from "@slabyrinth/core/compile";
import { bundledPalettes } from "@slabyrinth/core/palette";
import { resolvePlan } from "@slabyrinth/core/resolve";
import type { Assembly, MapPlan } from "@slabyrinth/core/contracts/plan";
import { SlabyrinthConversationEngine } from "./engine";
import { DefaultProviderRegistry } from "./provider/registry";
import { MemoryHost, newProject } from "./testing/memoryHost";
import { ScriptedProvider, call, say } from "./testing/scriptedProvider";

const FIXTURE = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL("../../../../../packages/core/test/fixtures/plans/assembly-ground.json", import.meta.url),
    ),
    "utf8",
  ),
) as MapPlan;

/** The fixture as the model authors it: no assemblies, no stamps (write_assembly and edit_plan bring them). */
function authored(): Record<string, unknown> {
  const left = new Set(["schema", "generator", "id", "assemblies", "pieces", "kits"]);
  const rest = Object.fromEntries(Object.entries(FIXTURE).filter(([k]) => !left.has(k)));
  return { ...rest, levels: FIXTURE.levels.map((l) => ({ ...l, stamps: [] })) };
}

const shelter = FIXTURE.assemblies?.[0] as Assembly;

function setup() {
  const provider = new ScriptedProvider([
    {
      kind: "reply",
      parts: [
        call("create_plan", { replace: false, summary: "Yard", changes: ["A yard"], plan: authored() }, "c1"),
      ],
    },
    {
      kind: "reply",
      parts: [
        call(
          "write_assembly",
          {
            baseVersion: 1,
            id: shelter.id,
            name: shelter.name,
            meant: shelter.meant,
            pieces: Object.entries(shelter.pieces).map(([key, id]) => ({ key, id: id.slice(0, 8) })),
            parts: shelter.parts,
          },
          "w1",
        ),
      ],
    },
    {
      kind: "reply",
      parts: [
        call(
          "edit_plan",
          {
            baseVersion: 2,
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
          },
          "e1",
        ),
      ],
    },
    { kind: "reply", parts: [call("compile_preview", {}, "p1")] },
    { kind: "reply", parts: [say("The shelter stands in the yard.")] },
  ]);
  const host = new MemoryHost(
    newProject(undefined, {
      systemPromptVersion: "sp-1.18.0",
      toolsVersion: "tools-1.14.0",
      imageToolEnabled: true,
      toolMode: "native",
    }),
  );
  let n = 0;
  const engine = new SlabyrinthConversationEngine(host, {
    registry: new DefaultProviderRegistry([provider]),
    newId: () => `id${String(++n)}`,
    sleep: () => Promise.resolve(),
    random32: () => 42,
  });
  const results = (callId: string): string =>
    host
      .conv()
      .items.flatMap((i) => (i.type === "tool_results" ? i.results : []))
      .filter((r) => r.callId === callId)
      .flatMap((r) => r.content.map((c) => (c.type === "text" ? c.text : "")))
      .join("\n");
  return { provider, host, engine, results };
}

describe("an assembly written, placed, compiled and read back through the engine", () => {
  it("runs end to end against a scripted provider", async () => {
    const s = setup();
    await s.engine.send({ text: "Build me a brick-backed shelter in a yard", intent: "plan" });
    await s.engine.whenIdle();

    // the conversation was offered write_assembly (the app's own list, as the seat sends it)
    expect(s.provider.requests[0]?.tools.map((t) => t.name)).toContain("write_assembly");
    expect(s.results("c1")).not.toMatch(/"status": ?"rejected"|rejected/);
    const write = s.results("w1");
    expect(write).toMatch(/^ASSEMBLY shelter "Brick-backed shelter" v2: \d+ pieces \(\d+ tiles, \d+ props\)/);
    expect(write).toContain('Not placed yet: add an element of kind "stamp" with assembly: "shelter".');
    expect(s.results("e1")).not.toContain("rejected");
    expect(s.host.project?.history.head).toBe(3);

    // read back: the stored plan holds the design, its piece snapshots and the placement
    const plan = s.host.getPlan(3) as MapPlan;
    expect(plan.assemblies?.map((a) => a.id)).toEqual(["shelter"]);
    expect(plan.assemblies?.[0]?.pieces).toEqual(shelter.pieces);
    // (every piece the design names, and the pieces of its kits the closer may add)
    expect(Object.keys(plan.pieces ?? {})).toEqual(expect.arrayContaining(Object.values(shelter.pieces)));
    expect(plan.levels[0]?.stamps?.map((st) => st.id)).toEqual(["shelter_west"]);

    // compiled: the preview ran, and the stored plan builds the assembly's pieces into the slab
    expect(s.results("p1")).toMatch(/slab|Slab/);
    const pal = bundledPalettes();
    const built = realize(resolvePlan(plan, pal), pal);
    const assets = new Set(Object.values(shelter.pieces));
    const placed = built.levels
      .flatMap((l) => l.placements)
      .filter((p) => assets.has(p.asset) && p.source.elementId === "shelter_west");
    expect(placed.length).toBeGreaterThan(0);
  });
});
