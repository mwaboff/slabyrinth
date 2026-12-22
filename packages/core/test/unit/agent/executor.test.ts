import { describe, expect, it } from "vitest";
import { GENERATOR_VERSIONS, type MapPlan } from "../../../src/contracts/plan";
import {
  INVALID_JSON_KEY,
  PICTURE_BUDGET_CODE,
  createToolExecutor,
  noLookContent,
  offersCloseUps,
  offersColour,
  pictureVersionOf,
  serializeTools,
  toolsForConversation,
  TOOLS_VERSION,
  saysWhenNoLook,
  withoutPicture,
  defaultExecutorPorts,
  invalidJsonInput,
  type AgentToolContext,
  type ExecutorPorts,
} from "../../../src/agent";
import { loadPlan } from "../../fixtures";
import { TWINS } from "../../fixtures/relatives";
import { bundledPalettes } from "../../../src/palette";
import { validatePlan } from "../../../src/plan";
import { resolvePlan } from "../../../src/resolve";

const exec = createToolExecutor();

function authored(plan: MapPlan): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...plan };
  delete rest["schema"];
  delete rest["generator"];
  delete rest["id"];
  return rest;
}

function ctx(
  plan: MapPlan | null,
  head = plan ? 3 : 0,
  over: Partial<AgentToolContext> = {},
): AgentToolContext {
  return {
    plan,
    head,
    brief: {},
    renderImage: null,
    estimate: (p) => ({
      perLevel: p.levels.map((l) => ({ levelId: l.id, assets: 12, estimatedChunks: 1 })),
      totalAssets: 12,
      estimatedChunks: 1,
      diagnostics: [],
    }),
    catalog: {
      themes: [{ id: "stone_dungeon", name: "Stone dungeon" }],
      featureCoverage: () => ({ bed: true, rug: true }),
    },
    newSeed: () => 1234,
    newPlanId: () => "00000000-0000-4000-8000-000000000001",
    palettes: bundledPalettes(),
    ...over,
  };
}

function text(o: { content: Array<{ type: string; text?: string }> }): string {
  return o.content.map((c) => c.text ?? "").join("\n");
}

describe("create_plan", () => {
  it("accepts a fixture plan, fills app-owned fields and reports the new version", async () => {
    const out = await exec(ctx(null, 0, { nextVersion: 1 }), "create_plan", {
      replace: false,
      summary: "First draft",
      plan: authored(loadPlan("two-rooms-door")),
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.newPlan?.cause).toBe("create");
    expect(out.newPlan?.plan.id).toBe("00000000-0000-4000-8000-000000000001");
    const report = JSON.parse(firstLine(out)) as {
      status: string;
      version: number;
      added: string[];
    };
    expect(report).toMatchObject({ status: "applied", version: 1 });
    expect(report.added).toContain("front");
  });

  it("stamps the newest generator, whatever the model wrote", async () => {
    for (const wrote of [{}, { generator: 1 }]) {
      const out = await exec(ctx(null), "create_plan", {
        replace: false,
        summary: "First draft",
        plan: { ...authored(loadPlan("two-rooms-door")), ...wrote },
      });
      expect(out.ok).toBe(true);
      if (out.ok) expect(out.newPlan?.plan.generator).toBe(Math.max(...GENERATOR_VERSIONS));
    }
  });

  it("fills omitted level lists and seed", async () => {
    const out = await exec(ctx(null), "create_plan", {
      replace: false,
      summary: "Tiny",
      plan: {
        title: "Tiny",
        kind: "dungeon",
        theme: "stone_dungeon",
        levels: [
          {
            id: "l1",
            name: "One",
            elevation: 0,
            bounds: { x: 0, y: 0, w: 8, h: 8 },
            base: { type: "solid" },
            areas: [{ id: "r1", kind: "room", shape: { type: "rect", x: 1, y: 1, w: 4, h: 4 } }],
          },
        ],
        links: [],
      },
    });
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.newPlan?.plan.seed).toBe(1234);
  });

  it("numbers unnumbered rooms like adding them would (entry level first), keeps given numbers", async () => {
    const lvl = (id: string, elevation: number, areas: unknown[]) => ({
      id,
      name: id,
      elevation,
      bounds: { x: 0, y: 0, w: 12, h: 8 },
      base: { type: "solid" },
      areas,
    });
    const rect = (x: number) => ({ type: "rect", x, y: 1, w: 3, h: 3 });
    const out = await exec(ctx(null), "create_plan", {
      replace: false,
      summary: "Two levels",
      plan: {
        title: "Two levels",
        kind: "dungeon",
        theme: "stone_dungeon",
        entryLevel: "up",
        levels: [
          lvl("down", -2.5, [{ id: "d1", kind: "cave", shape: rect(1) }]),
          lvl("up", 0, [
            { id: "u1", kind: "room", shape: rect(1) },
            {
              id: "c1",
              kind: "corridor",
              shape: {
                type: "path",
                points: [
                  [4, 2],
                  [5, 2],
                ],
                width: 1,
              },
            },
            { id: "u2", kind: "room", key: "9", shape: rect(6) },
          ]),
        ],
        links: [],
      },
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const keys = Object.fromEntries(
      (out.newPlan?.plan.levels ?? []).flatMap((l) => l.areas.map((a) => [a.id, a.key])),
    );
    expect(keys).toEqual({ d1: "11", u1: "10", c1: undefined, u2: "9" });
    // the result the model reads shows the assigned numbers
    expect(text(out)).toContain("[10]");
  });

  it("numbers rooms past a building's number: keys stay unique across the plan, so the plan still builds", async () => {
    // a numbered building on the ground and the rooms of a level over it, unnumbered (a storey laid out by hand)
    const out = await exec(ctx(null), "create_plan", {
      replace: false,
      summary: "A house and its upstairs",
      plan: {
        title: "House",
        kind: "building",
        theme: "stone_dungeon",
        entryLevel: "yard",
        levels: [
          {
            id: "yard",
            name: "yard",
            elevation: 0,
            bounds: { x: 0, y: 0, w: 14, h: 12 },
            base: { type: "ground", material: "grass" },
            areas: [],
            structures: [{ id: "house", key: "1", storeys: 2, wings: [{ x: 2, y: 2, w: 8, h: 6 }] }],
          },
          {
            id: "loft",
            name: "loft",
            elevation: 3.5,
            bounds: { x: 0, y: 0, w: 14, h: 12 },
            base: { type: "void" },
            areas: [
              { id: "hall", kind: "room", shape: { type: "rect", x: 2, y: 2, w: 4, h: 6 } },
              { id: "den", kind: "room", shape: { type: "rect", x: 6, y: 2, w: 4, h: 6 } },
            ],
          },
        ],
        links: [],
      },
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const plan = out.newPlan?.plan as MapPlan;
    const keys = plan.levels.flatMap((l) => [...l.areas, ...(l.structures ?? [])].map((a) => [a.id, a.key]));
    expect(Object.fromEntries(keys)).toEqual({ house: "1", hall: "2", den: "3" });
    // the build's own gate (compile refuses a plan with an error) finds nothing to refuse
    const errors = validatePlan(plan, { checks: [] }).issues.filter((i) => i.severity === "error");
    expect(errors).toEqual([]);
  });

  it("refuses to replace an existing plan without replace: true", async () => {
    const plan = loadPlan("two-rooms-door");
    const out = await exec(ctx(plan), "create_plan", {
      replace: false,
      summary: "Again",
      plan: authored(plan),
    });
    expect(out.ok).toBe(false);
    expect(text(out)).toContain('"code":"plan_exists"');
    expect(text(out)).toContain("REJECTED: nothing was applied; the plan is still v3.");
  });

  it("rejects an invalid plan with paths and hints, leaving nothing applied", async () => {
    const plan = authored(loadPlan("two-rooms-door")) as { levels: Array<{ areas: Array<{ id: string }> }> };
    const area = plan.levels[0]?.areas[0];
    if (area) area.id = "Bad Id";
    const out = await exec(ctx(null), "create_plan", { replace: false, summary: "Broken", plan });
    expect(out.ok).toBe(false);
    const t = text(out);
    expect(t).toMatch(/"status":"rejected","version":0/);
    expect(t).toContain("/plan/levels/0/areas/0/id");
    expect(t).toContain("hint");
    expect(t).toContain("there is still no plan");
  });
});

describe("the pieces of the GM's install a new plan remembers", () => {
  const id = "11111111-0000-4000-8000-000000000001";
  const relatives = { [id]: TWINS[id] } as NonNullable<MapPlan["relatives"]>;
  const draft = { replace: true, summary: "Draft", plan: authored(loadPlan("two-rooms-door")) };
  const made = async (over: Partial<AgentToolContext>, plan: MapPlan | null = null): Promise<MapPlan> => {
    const out = await exec(ctx(plan, plan ? 3 : 0, over), "create_plan", draft);
    if (!out.ok || !out.newPlan) throw new Error(text(out));
    return out.newPlan.plan;
  };

  it("are written by the app when the plan is made, and nothing when it has none", async () => {
    expect((await made({ relatives })).relatives).toEqual(relatives);
    expect(await made({ relatives: {} })).not.toHaveProperty("relatives");
    expect(await made({})).not.toHaveProperty("relatives");
  });

  it("are never the model's to write", async () => {
    const plan = { ...draft.plan, relatives };
    const out = await exec(ctx(null, 0, { relatives }), "create_plan", { ...draft, plan });
    expect(out.ok).toBe(false);
    expect(text(out)).toContain("/plan/relatives");
  });

  it("stay through an edit, whatever the install has by then; a map started over takes that day's", async () => {
    const plan = await made({ relatives });
    const other = { [Object.keys(TWINS)[2] ?? ""]: Object.values(TWINS)[2] } as typeof relatives;
    const edit = await exec(ctx(plan, 3, { relatives: other }), "edit_plan", {
      baseVersion: 3,
      summary: "A note",
      ops: [{ op: "update", id: "front", set: { notes: "Dusty." } }],
    });
    expect(edit.ok && edit.newPlan?.plan.relatives).toEqual(relatives);
    expect((await made({ relatives: other }, plan)).relatives).toEqual(other);
  });

  it("are not shown to the model, which would pay for them", async () => {
    const plan = await made({ relatives: TWINS });
    const shown = await exec(ctx(plan), "view_plan", { format: "json" });
    expect(JSON.parse(text(shown))).toMatchObject({ plan: { title: plan.title } });
    // (the outline falls back to the plan's JSON when there is no outline to give)
    const bare = createToolExecutor({ ...defaultExecutorPorts, outline: null });
    const fallback = await bare(ctx(plan), "view_plan", { format: "outline" });
    expect(text(fallback)).toContain(plan.title);
    for (const t of [text(shown), text(fallback)]) expect(t).not.toMatch(/relatives|11111111-/);
  });
});

describe("edit_plan", () => {
  const plan = loadPlan("two-rooms-door");

  it("applies ops transactionally and returns the change report plus a view", async () => {
    const out = await exec(ctx(plan, 3), "edit_plan", {
      baseVersion: 3,
      summary: "Notes for the front room",
      changes: ["Wrote GM notes for 1"],
      ops: [{ op: "update", id: "front", set: { notes: "A dusty entry hall." } }],
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.newPlan?.cause).toBe("ops");
    expect(out.newPlan?.ops).toHaveLength(1);
    expect(text(out)).toMatch(/^\{"status":"applied","version":4,"updated":\["front"\]/);
    expect(out.content.length).toBe(2);
  });

  it("rejects an unknown id with the op index and a hint, plan unchanged", async () => {
    const out = await exec(ctx(plan, 3), "edit_plan", {
      baseVersion: 3,
      summary: "x",
      changes: [],
      ops: [
        { op: "update", id: "front", set: { notes: "ok" } },
        { op: "update", id: "frnt", set: { notes: "typo" } },
      ],
    });
    expect(out.ok).toBe(false);
    const t = text(out);
    expect(t).toMatch(/\{"op":1,"code":"unknown_id"/);
    expect(t).toContain(
      "REJECTED: nothing was applied; the plan is still v3. Fix all errors and call edit_plan again.",
    );
  });

  it("reports stale_version with the changes since the base and a fresh outline", async () => {
    const older = structuredClone(plan);
    const first = older.levels[0]?.features[0];
    if (first) first.at = [2, 2];
    const out = await exec(ctx(plan, 5, { planAt: () => older }), "edit_plan", {
      baseVersion: 4,
      summary: "x",
      changes: [],
      ops: [{ op: "renumber" }],
    });
    expect(out.ok).toBe(false);
    const t = text(out);
    expect(t).toContain('"code":"stale_version"');
    expect(t).toContain("Changes since v4: bed");
    expect(t).toContain("PLAN v5");
  });

  it("validates ops against the schema before running (op index in the error)", async () => {
    const out = await exec(ctx(plan, 3), "edit_plan", {
      baseVersion: 3,
      summary: "x",
      changes: [],
      ops: [{ op: "renumber" }, { op: "teleport", id: "front" }],
    });
    expect(out.ok).toBe(false);
    expect(text(out)).toMatch(/"op":1/);
  });

  it("answers no_plan when there is nothing to edit", async () => {
    const out = await exec(ctx(null), "edit_plan", {
      baseVersion: 0,
      summary: "x",
      changes: [],
      ops: [{ op: "renumber" }],
    });
    expect(out.ok).toBe(false);
    expect(text(out)).toContain("no_plan");
  });

  it("dedupes and caps errors at 20 with the total", async () => {
    const ops = Array.from({ length: 30 }, (_, i) => ({
      op: "update",
      id: `missing${i}`,
      set: { notes: "x" },
    }));
    const out = await exec(ctx(plan, 3), "edit_plan", { baseVersion: 3, summary: "x", changes: [], ops });
    expect(out.ok).toBe(false);
    const header = JSON.parse(text(out).split("\n")[0] ?? "{}") as { errors: unknown[]; total?: number };
    expect(header.errors.length).toBeLessThanOrEqual(20);
    if (header.errors.length === 20) expect(header.total).toBeGreaterThan(20);
  });
});

describe("invalid and truncated input", () => {
  it("answers unparseable JSON with the INVALID_JSON error result", async () => {
    const raw = '{"baseVersion":3,"summary":"cut off","ops":[{"op":"upd';
    const out = await exec(ctx(loadPlan("single-room")), "edit_plan", invalidJsonInput(raw));
    expect(out.ok).toBe(false);
    expect(JSON.parse(text(out))).toEqual({ INVALID_JSON: raw });
    expect(INVALID_JSON_KEY).toBe("__invalid_json__");
  });

  it("rejects a silently truncated object that parsed (missing required fields)", async () => {
    const out = await exec(ctx(loadPlan("single-room"), 3), "edit_plan", { baseVersion: 3, summary: "cut" });
    expect(out.ok).toBe(false);
    expect(text(out)).toContain('"path":"/ops"');
  });

  it("rejects unknown tools and wrong types for every tool", async () => {
    expect((await exec(ctx(null), "draw_map", {})).ok).toBe(false);
    for (const [name, bad] of [
      ["update_brief", { set: { system: "pathfinder" } }],
      ["ask_questions", { questions: [] }],
      ["create_plan", { replace: "no", summary: "x", plan: {} }],
      ["view_plan", { format: "svg" }],
      ["view_map_image", {}],
      ["compile_preview", { levels: "l1" }],
      ["list_catalog", { what: "everything" }],
    ] as const) {
      const out = await exec(ctx(loadPlan("single-room")), name, bad);
      expect(out.ok, name).toBe(false);
      expect(text(out), name).toContain("REJECTED");
    }
  });
});

describe("other tools", () => {
  const plan = loadPlan("two-rooms-door");

  it("update_brief keeps fields the GM set", async () => {
    const out = await exec(
      ctx(null, 0, { brief: { tone: { value: "grim", source: "user" } } }),
      "update_brief",
      { set: { tone: "cheerful", mapType: "Tavern" } },
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.newBrief?.tone).toEqual({ value: "grim", source: "user" });
    expect(out.newBrief?.mapType).toEqual({ value: "Tavern", source: "ai" });
    expect(text(out)).toContain('"skipped":["tone"]');
  });

  it("ask_questions ends the turn without a result", async () => {
    const out = await exec(ctx(null), "ask_questions", {
      questions: [{ id: "q1", text: "Tier?", default: "Tier 2", options: ["1", "2"] }],
    });
    expect(out).toEqual({ ok: true, content: [], awaitUser: true });
  });

  it("view_plan outline, ascii and json", async () => {
    const o = await exec(ctx(plan, 3), "view_plan", { format: "outline" });
    expect(text(o)).toContain("PLAN v3");
    const a = await exec(ctx(plan, 3), "view_plan", { format: "ascii", level: "l1" });
    expect(a.ok).toBe(true);
    const j = await exec(ctx(plan, 3), "view_plan", { format: "json", ids: ["bed", "nope"] });
    expect(JSON.parse(text(j))).toMatchObject({
      version: 3,
      elements: { bed: { level: "l1", type: "bed" } },
      notFound: ["nope"],
    });
    const bad = await exec(ctx(plan, 3), "view_plan", { format: "ascii", level: "l9" });
    expect(text(bad)).toContain("unknown_level");
  });

  it("view_map_image is unavailable without a renderer and returns a PNG with one", async () => {
    expect(text(await exec(ctx(plan), "view_map_image", { level: "l1" }))).toContain(
      "unavailable on this model",
    );
    const out = await exec(
      ctx(plan, 3, { renderImage: () => Promise.resolve(new Uint8Array([137, 80, 78, 71])) }),
      "view_map_image",
      { level: "l1" },
    );
    expect(out.ok).toBe(true);
    expect(out.content[1]).toEqual({ type: "image", mediaType: "image/png", dataBase64: "iVBORw==" });
  });

  it("view_build_3d: one picture with captions and findings; refusals in plain words", async () => {
    const asked: unknown[] = [];
    const render3d = (req: unknown) => {
      asked.push(req);
      return Promise.resolve({
        png: new Uint8Array([137, 80, 78, 71]),
        captions: ["1. The whole map from the south-west", "2. b1 from the S"],
        suggestions: "Measured in view: view 2, level l1, b1, square 4,6: a 0.4-tile gap in b1's wall",
      });
    };
    const out = await exec(ctx(plan, 3, { render3d }), "view_build_3d", {
      shots: ["overview", "front:b1"],
    });
    expect(out.ok).toBe(true);
    expect(asked).toEqual([{ shots: ["overview", "front:b1"] }]);
    expect(out.content[0]).toEqual({
      type: "text",
      text: "3D PICTURE of plan v3 (flat colours by kind of piece, not the game's look).\n1. The whole map from the south-west\n2. b1 from the S",
    });
    expect(out.content[1]).toEqual({ type: "image", mediaType: "image/png", dataBase64: "iVBORw==" });
    expect(text(out)).toContain("square 4,6");
    expect(pictureVersionOf(out.content)).toBe(3);
    expect(withoutPicture(out.content).some((c) => c.type === "image")).toBe(false);
    // no app pictures (3D off, no budget, no image input), no plan, a level the plan lacks, a bad view name
    expect(text(await exec(ctx(plan), "view_build_3d", {}))).toContain("3D pictures are not available now");
    expect(text(await exec(ctx(null, 0, { render3d }), "view_build_3d", {}))).toContain("nothing built");
    expect(
      text(await exec(ctx(plan, 3, { render3d }), "view_build_3d", { shots: ["level:attic"] })),
    ).toContain("attic");
    const bad = await exec(ctx(plan, 3, { render3d }), "view_build_3d", { shots: ["sideways"] });
    expect(text(bad)).toContain("level:<level id>");
    expect(text(await exec(ctx(plan, 3, { render3d }), "view_build_3d", { max: 9 }))).toContain("REJECTED");
    // the engine's refusal once this message's pictures are spent
    const spent = () =>
      Promise.reject(
        Object.assign(new Error("no more 3D pictures for this message (the GM allows 2)"), {
          code: PICTURE_BUDGET_CODE,
        }),
      );
    const refused = await exec(ctx(plan, 3, { render3d: spent }), "view_build_3d", {});
    expect(refused.ok).toBe(false);
    expect(text(refused)).toContain("the GM allows 2");
    expect(text(refused)).toContain("next message");
    expect(asked).toHaveLength(1);
  });

  it("view_build_3d colour (tools-1.13.0 on): reaches the renderer, never from an older conversation", async () => {
    const asked: unknown[] = [];
    const render3d = (req: unknown) => {
      asked.push(req);
      return Promise.resolve({
        png: new Uint8Array([137, 80, 78, 71]),
        captions: ["1. The whole map"],
        suggestions: "",
      });
    };
    const on = (toolsVersion?: string) =>
      ctx(plan, 3, toolsVersion === undefined ? { render3d } : { render3d, toolsVersion });
    // the working version: the option is passed through as asked, and the header says what the colours are
    const t = await exec(on(TOOLS_VERSION), "view_build_3d", { shots: ["overview"], colour: "true" });
    expect(t.ok).toBe(true);
    expect(asked).toEqual([{ shots: ["overview"], colour: "true" }]);
    expect(text(t)).toMatch(
      /^3D PICTURE of plan v3 \(the game's colours where known, else by kind of piece\)\./,
    );
    const both = await exec(on("tools-1.13.0"), "view_build_3d", { colour: "both" });
    expect(asked[1]).toEqual({ colour: "both" });
    expect(text(both)).toContain("each view twice side by side");
    // by kind: the words every version got
    const kind = await exec(on("tools-1.13.0"), "view_build_3d", { colour: "kind" });
    expect(asked[2]).toEqual({ colour: "kind" });
    expect(text(kind)).toMatch(
      /^3D PICTURE of plan v3 \(flat colours by kind of piece, not the game's look\)\./,
    );
    // an invalid value is refused with what the values are, and nothing is rendered
    for (const bad of ["truecolour", true, "TRUE"]) {
      const out = await exec(on(TOOLS_VERSION), "view_build_3d", { colour: bad });
      expect(out.ok, String(bad)).toBe(false);
      expect(text(out)).toContain('colour is a string: \\"kind\\" (the default), \\"true\\" or \\"both\\"');
    }
    expect(asked).toHaveLength(3);
    // a conversation on a released tools version (or none stated) was never shown the option: refused as an unknown
    // field, exactly as before it existed, and nothing reaches the renderer
    for (const v of ["tools-1.12.0", "tools-1.11.0", undefined]) {
      const out = await exec(on(v), "view_build_3d", { colour: "true" });
      expect(out.ok, String(v)).toBe(false);
      expect(text(out)).toContain("colour");
      expect(text(out)).not.toContain("the default");
      const plain = await exec(on(v), "view_build_3d", { shots: ["overview"] });
      expect(plain.ok).toBe(true);
    }
    expect(asked.slice(3)).toEqual([
      { shots: ["overview"] },
      { shots: ["overview"] },
      { shots: ["overview"] },
    ]);
    // one source of truth: offered exactly when the conversation's own tool list shows colour (a version with no
    // frozen list, such as an unrecorded one, is served the working list and so is offered it)
    for (const v of ["tools-1.7.0", "tools-1.10.0", "tools-1.11.0", "tools-1.12.0", undefined])
      expect(offersColour(v), String(v)).toBe(false);
    for (const v of ["tools-1.13.0", TOOLS_VERSION, "tools-unset", "tools-1.0.0"]) {
      expect(offersColour(v), v).toBe(true);
      const shown = serializeTools(toolsForConversation(true, v));
      expect(shown, v).toContain('"colour":{');
    }
    const unset = await exec(on("tools-unset"), "view_build_3d", { colour: "true" });
    expect(unset.ok).toBe(true);
    expect(asked.at(-1)).toEqual({ colour: "true" });
  });

  it("a close-up asks after the thing's likeness before its faults, and says what share of its space it fills (tools-1.15.0 on)", async () => {
    const render3d = () =>
      Promise.resolve({
        png: new Uint8Array([137]),
        captions: ["1. close"],
        suggestions: "MEASURED: a fault",
      });
    const yard = loadPlan("assembly-ground", { generator: 9 });
    const look = async (shot: string, toolsVersion: string) =>
      (await exec(ctx(yard, 3, { render3d, toolsVersion }), "view_build_3d", { shots: [shot] })).content.map(
        (c) => (c.type === "text" ? c.text : c.type),
      );
    const close = await look("close:shelter_west", TOOLS_VERSION);
    expect(close.slice(1)).toEqual(["image", close[2], "MEASURED: a fault"]);
    // its own cells of the level's, not both shelters'
    const L = resolvePlan(yard, bundledPalettes()).levels[0];
    const cells = L?.arrangements?.find((a) => a.id === "shelter_west")?.cells.length ?? 0;
    expect(cells).toBeGreaterThan(0);
    expect(close[2]).toMatch(
      /^First its likeness, then the faults: would someone who had not read the request name this thing/,
    );
    expect(close[2]).toMatch(
      new RegExp(` It takes ${String(cells)} of the \\d+ cells of .+ \\(\\d+ %\\)\\.$`),
    );
    // a design alone stands nowhere: no share
    expect((await look("design:shelter", TOOLS_VERSION))[2]).toMatch(/would help most\?$/);
    // a released version's result is what it was, and so is a view that is no close-up
    expect((await look("close:shelter_west", "tools-1.14.0")).slice(1)).toEqual([
      "image",
      "MEASURED: a fault",
    ]);
    expect((await look("overview", TOOLS_VERSION)).slice(1)).toEqual(["image", "MEASURED: a fault"]);
  });

  it("view_build_3d close-ups (tools-1.14.0 on): close: and design: reach the renderer in the game's colours; tools-1.13.0 still refuses them", async () => {
    const asked: unknown[] = [];
    const render3d = (req: unknown) => {
      asked.push(req);
      return Promise.resolve({
        png: new Uint8Array([137, 80, 78, 71]),
        captions: ["1. close"],
        suggestions: "",
      });
    };
    const yard = loadPlan("assembly-ground");
    const on = (toolsVersion: string) => ctx(yard, 3, { render3d, toolsVersion });
    // the working version: a close-up is drawn in the game's colours unless "kind" is asked, and the header says which
    const close = await exec(on(TOOLS_VERSION), "view_build_3d", { shots: ["close:shelter_west"] });
    expect(close.ok).toBe(true);
    expect(asked[0]).toEqual({ shots: ["close:shelter_west"], colour: "true" });
    expect(text(close)).toMatch(
      /^3D PICTURE of plan v3 \(the game's colours where known, else by kind of piece\)\./,
    );
    const design = await exec(on(TOOLS_VERSION), "view_build_3d", {
      shots: ["design:shelter"],
      colour: "kind",
    });
    expect(design.ok).toBe(true);
    expect(asked[1]).toEqual({ shots: ["design:shelter"], colour: "kind" });
    expect(text(design)).toMatch(
      /^3D PICTURE of plan v3 \(flat colours by kind of piece, not the game's look\)\./,
    );
    // a close-up among other views, wherever it stands: the close-up is the picture, in the game's colours ("both" too),
    // and the views not drawn are named, never silently dropped
    const mixed = await exec(on(TOOLS_VERSION), "view_build_3d", {
      shots: ["overview", "close:shelter_west", "level:yard"],
      colour: "both",
    });
    expect(mixed.ok).toBe(true);
    expect(asked[2]).toEqual({ shots: ["close:shelter_west"], colour: "true" });
    expect(text(mixed)).toMatch(
      /^3D PICTURE of plan v3 \(the game's colours where known, else by kind of piece\)\./,
    );
    expect(text(mixed)).toContain(
      "Not drawn: overview, level:yard. A close-up is a picture of its own, one per call: ask for the others in later calls.",
    );
    // an id that is not a placement (or an assembly) is refused with what to ask instead, and nothing is drawn
    const asAssembly = await exec(on(TOOLS_VERSION), "view_build_3d", { shots: ["close:shelter"] });
    expect(asAssembly.ok).toBe(false);
    expect(text(asAssembly)).toContain('\\"shelter\\" is an assembly, not a placement');
    expect(text(asAssembly)).toContain(
      "its placements: close:shelter_west, close:shelter_east; or design:shelter to see it alone",
    );
    const nowhere = await exec(on(TOOLS_VERSION), "view_build_3d", { shots: ["design:nowhere"] });
    expect(text(nowhere)).toContain("assemblies: design:shelter");
    // a conversation on tools-1.13.0 was shown no close-ups: refused as an invalid view name, nothing rendered
    for (const shot of ["close:shelter_west", "design:shelter"]) {
      const out = await exec(on("tools-1.13.0"), "view_build_3d", { shots: [shot] });
      expect(out.ok, shot).toBe(false);
      expect(text(out)).toContain("REJECTED");
    }
    // a name that is no view: tools-1.14.0 says the name and every kind of view; tools-1.13.0 says what it always said
    const errorOf = (out: { content: Array<{ type: string; text?: string }> }): unknown =>
      (JSON.parse(firstLine(out)) as { errors: unknown[] }).errors[0];
    expect(
      errorOf(await exec(on(TOOLS_VERSION), "view_build_3d", { shots: ["closeup:shelter_west"] })),
    ).toEqual({
      code: "invalid_input",
      path: "/shots/0",
      msg: '"closeup:shelter_west" is not a view',
      hint: "a view is overview, flagged, changed, level:<level id>, front:<element id>, interior:<element id>, close:<placement id> or design:<assembly id>",
    });
    expect(
      errorOf(await exec(on("tools-1.13.0"), "view_build_3d", { shots: ["closeup:shelter_west"] })),
    ).toEqual({
      code: "invalid_input",
      path: "/shots/0",
      msg: "Invalid string: must match pattern /^(level|front|interior):\\S+$/",
      hint: "a view is overview, flagged, changed, level:<level id>, front:<element id> or interior:<element id>",
    });
    // an error on the list itself (too many views): tools-1.14.0 gives the same eight-view list
    const many = { shots: ["overview", "flagged", "changed", "overview", "overview"] };
    expect(errorOf(await exec(on(TOOLS_VERSION), "view_build_3d", many))).toEqual({
      code: "limit_exceeded",
      path: "/shots",
      msg: "/shots has 5 items; at most 4 allowed",
      hint: "a view is overview, flagged, changed, level:<level id>, front:<element id>, interior:<element id>, close:<placement id> or design:<assembly id>",
    });
    expect(asked).toHaveLength(3);
    // offered exactly when the conversation's own tool list shows them
    for (const v of ["tools-1.11.0", "tools-1.12.0", "tools-1.13.0", undefined])
      expect(offersCloseUps(v), String(v)).toBe(false);
    expect(offersCloseUps(TOOLS_VERSION)).toBe(true);
  });

  it("the no-look line: never taken for a picture, told from tools-1.12.0 on only", () => {
    const line = noLookContent(4, { kind: "budget" });
    expect(line).toEqual([
      {
        type: "text",
        text: "NO 3D PICTURE of plan v4: this message's 3D pictures are used up.\nThe app did not look at your first draft in 3D. You may ask for one with view_build_3d after the GM's next message.",
      },
    ]);
    expect(pictureVersionOf(line)).toBeNull();
    for (const v of ["tools-1.11.0", "tools-1.7.0", "tools-1.0.0", "tools-unset", undefined])
      expect(saysWhenNoLook(v), String(v)).toBe(false);
    for (const v of ["tools-1.12.0", "tools-1.13.2", "tools-2.0.0"]) expect(saysWhenNoLook(v), v).toBe(true);
  });

  it("compile_preview says one slab when it fits", async () => {
    const out = await exec(ctx(plan, 3), "compile_preview", {});
    expect(JSON.parse(text(out))).toMatchObject({
      version: 3,
      totalAssets: 12,
      estimatedChunks: 1,
      build: expect.stringContaining("one slab") as unknown,
    });
    const none = await exec(ctx(plan, 3, { estimate: () => null }), "compile_preview", {});
    expect(text(none)).toContain("unavailable");
  });

  it("compile_preview is not clean while the plan's own findings are open, as edit_plan says of the same version", async () => {
    expect(JSON.parse(text(await exec(ctx(plan, 3), "compile_preview", {})))).toMatchObject({
      checks: "clean: no build errors or warnings",
    });
    const shut = structuredClone(plan);
    for (const l of shut.levels) l.openings = [];
    const said = text(await exec(ctx(shut, 3), "view_plan", { format: "outline" }));
    const [, errors, warnings] = /NOT CLEAN — (\d+) errors?, (\d+) warnings?/.exec(said) ?? [];
    expect(Number(errors) + Number(warnings)).toBeGreaterThan(0);
    const { checks } = JSON.parse(text(await exec(ctx(shut, 3), "compile_preview", {}))) as {
      checks: string;
    };
    expect(checks).toContain(
      `NOT CLEAN: no build errors or warnings, but the plan has ${errors ?? ""} error(s), ${warnings ?? ""} warning(s) open: `,
    );
    expect(checks).toMatch(/area_sealed ×\d \(\w+/);
  });

  it("list_catalog", async () => {
    expect(text(await exec(ctx(null), "list_catalog", { what: "themes" }))).toContain("stone_dungeon");
    expect(
      JSON.parse(text(await exec(ctx(null), "list_catalog", { what: "features", theme: "stone_dungeon" }))),
    ).toMatchObject({ withAssets: ["bed", "rug"] });
    expect(text(await exec(ctx(null), "list_catalog", { what: "features", theme: "lava" }))).toContain(
      "theme_unknown",
    );
  });
});

function firstLine(o: { content: Array<{ type: string; text?: string }> }): string {
  return (o.content[0]?.text ?? "{}").split("\n")[0] ?? "{}";
}

/** Two rooms joined by door d1 (on the edge x=7, y=3); an altar at `altar` (7,3 blocks the door). */
function doorPlan(altar: [number, number]): Record<string, unknown> {
  return {
    title: "Blocked",
    kind: "dungeon",
    theme: "stone_dungeon",
    levels: [
      {
        id: "l1",
        name: "One",
        elevation: 0,
        bounds: { x: 0, y: 0, w: 16, h: 10 },
        base: { type: "solid" },
        areas: [
          { id: "entry", kind: "room", shape: { type: "rect", x: 1, y: 1, w: 6, h: 5 } },
          { id: "hall", kind: "room", shape: { type: "rect", x: 7, y: 1, w: 6, h: 5 } },
        ],
        openings: [{ id: "d1", kind: "door", between: ["entry", "hall"] }],
        features: [{ id: "altar", type: "altar", at: altar }],
      },
    ],
    links: [],
  };
}

describe("playability checks in create/edit results", () => {
  it("a blocked door is applied but reported as NOT CLEAN, with hint, cell and a marked map", async () => {
    const out = await exec(ctx(null, 0, { nextVersion: 1 }), "create_plan", {
      replace: false,
      summary: "Draft",
      plan: doorPlan([7, 3]),
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.newPlan).toBeDefined();
    const report = JSON.parse(firstLine(out)) as {
      status: string;
      errors: Array<{ code: string; msg: string; hint?: string }>;
    };
    expect(report.status).toBe("applied");
    expect(report.errors[0]).toMatchObject({
      code: "opening_blocked",
      hint: expect.stringContaining("altar") as unknown,
    });
    expect(report.errors[0]?.msg).toContain("[d1 @7,3]");
    expect(text(out)).toContain("CHECKS: NOT CLEAN — 1 error, 0 warnings");
    expect(text({ content: out.content.slice(-1) })).toMatch(/ISSUES ON l1[\s\S]*!/);
  });

  it("the fixing edit reports CHECKS: clean", async () => {
    const created = await exec(ctx(null), "create_plan", {
      replace: false,
      summary: "Draft",
      plan: doorPlan([7, 3]),
    });
    if (!created.ok || !created.newPlan) throw new Error("create failed");
    const out = await exec(ctx(created.newPlan.plan, 1), "edit_plan", {
      baseVersion: 1,
      summary: "Cleared the door",
      changes: ["Moved the altar off the doorway"],
      ops: [{ op: "move", ids: ["altar"], dx: 3, dy: 0 }],
    });
    expect(out.ok).toBe(true);
    expect(text(out)).toContain("CHECKS: clean");
    expect(JSON.parse(firstLine(out))).not.toHaveProperty("errors");
  });

  it("view_plan shows the checks too", async () => {
    const created = await exec(ctx(null), "create_plan", {
      replace: false,
      summary: "Draft",
      plan: doorPlan([7, 3]),
    });
    if (!created.ok || !created.newPlan) throw new Error("create failed");
    const o = await exec(ctx(created.newPlan.plan, 1), "view_plan", { format: "outline" });
    expect(text(o)).toContain("opening_blocked d1 @7,3");
    expect(text(o)).toContain("CHECKS: NOT CLEAN");
    const a = await exec(ctx(created.newPlan.plan, 1), "view_plan", { format: "ascii", level: "l1" });
    expect(text(a)).toContain("! 7,3 error opening_blocked d1");
  });
});

describe("compile_preview build checks", () => {
  it("passes hint, cell, side, ids and assets through, errors first, info summarised", async () => {
    const diagnostics = [
      {
        severity: "info",
        code: "verify_door_no_floor",
        stage: "verify",
        message: "patched",
        repaired: "added floor under d2",
      },
      {
        severity: "warning",
        code: "verify_props_overlap",
        stage: "verify",
        message: "chair overlaps table",
        elementIds: ["c1", "t1"],
        assets: ["Chair", "Table"],
        cell: [3, 4],
        hint: "move c1 one cell west",
      },
      {
        severity: "error",
        code: "verify_door_blocked",
        stage: "verify",
        message: "door d1 is blocked",
        elementId: "d1",
        elementIds: ["d1", "altar"],
        assets: ["Altar"],
        cell: [7, 3],
        side: "W",
        levelId: "l1",
        hint: "move altar away from 7,3",
      },
      { severity: "info", code: "role_missing", stage: "realize", message: "no rug", count: 3 },
    ];
    const plan = loadPlan("two-rooms-door");
    const out = await exec(
      ctx(plan, 3, {
        estimate: () =>
          ({
            perLevel: [{ levelId: "l1", assets: 9, estimatedChunks: 1 }],
            totalAssets: 9,
            estimatedChunks: 1,
            diagnostics,
          }) as never,
      }),
      "compile_preview",
      {},
    );
    const r = JSON.parse(text(out)) as Record<string, unknown>;
    expect(r["checks"]).toMatch(/^NOT CLEAN: 1 error\(s\), 1 warning\(s\)/);
    expect(r["errors"]).toEqual([
      {
        severity: "error",
        code: "verify_door_blocked",
        msg: "door d1 is blocked",
        hint: "move altar away from 7,3",
        level: "l1",
        ids: ["d1", "altar"],
        cell: [7, 3],
        side: "W",
        assets: ["Altar"],
      },
    ]);
    expect(r["warnings"]).toMatchObject([
      { code: "verify_props_overlap", hint: "move c1 one cell west", assets: ["Chair", "Table"] },
    ]);
    expect(r["repairedAutomatically"]).toEqual(["added floor under d2"]);
    expect(r["notes"]).toEqual({ role_missing: 3 });
  });

  it("caps long lists and says so", async () => {
    const many = Array.from({ length: 50 }, (_, i) => ({
      severity: "error",
      code: "verify_wall_gap",
      stage: "verify",
      message: `gap ${i}`,
    }));
    const out = await exec(
      ctx(loadPlan("two-rooms-door"), 3, {
        estimate: () => ({ perLevel: [], totalAssets: 0, estimatedChunks: 1, diagnostics: many }) as never,
      }),
      "compile_preview",
      {},
    );
    const r = JSON.parse(text(out)) as { errors: unknown[]; moreErrors: number };
    expect(r.errors).toHaveLength(40);
    expect(r.moreErrors).toBe(10);
  });
});

describe("injected ports", () => {
  it("degrades to an outline when the resolver is unavailable", async () => {
    const ports: ExecutorPorts = {
      ...defaultExecutorPorts,
      resolvePlan: null,
      changedViews: null,
      ascii: null,
    };
    const e = createToolExecutor(ports);
    const plan = loadPlan("two-rooms-door");
    const out = await e(ctx(plan, 3), "edit_plan", {
      baseVersion: 3,
      summary: "n",
      changes: [],
      ops: [{ op: "update", id: "back", set: { notes: "x" } }],
    });
    expect(out.ok).toBe(true);
    expect(text(out)).toContain("PLAN v4");
    const a = await e(ctx(plan, 3), "view_plan", { format: "ascii" });
    expect(text(a)).toContain("unavailable");
  });
});

describe("design review in create/edit results", () => {
  // an open-air meadow with nothing on it: flat, no focal point
  const meadow = (): Record<string, unknown> => ({
    title: "Empty meadow",
    kind: "outdoor",
    theme: "outdoor",
    links: [],
    levels: [
      {
        id: "g",
        name: "Meadow",
        elevation: 0,
        bounds: { x: 0, y: 0, w: 30, h: 20 },
        base: { type: "ground", material: "grass" },
        areas: [],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
      },
    ],
  });
  it("a generator-2 create result carries the DESIGN REVIEW block with notes for a bad plan", async () => {
    const out = await exec(ctx(null, 0, { nextVersion: 1 }), "create_plan", {
      replace: false,
      summary: "Meadow",
      plan: meadow(),
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.newPlan?.plan.generator).toBeGreaterThanOrEqual(2);
    const t = text(out);
    expect(t).toContain("DESIGN REVIEW (advice, not errors");
    expect(t).toContain("[flat_map]");
    expect(t).toContain("[no_focal_point]");
    expect(t).not.toContain("DESIGN REVIEW unavailable");
  });
  it("a review that fails leaves a trace instead of vanishing", async () => {
    const ports: ExecutorPorts = {
      ...defaultExecutorPorts,
      // a resolver whose output the review cannot read
      resolvePlan: (p, palettes, v) => ({
        ...resolvePlan(p, palettes, { planVersion: v }),
        levels: [{} as never],
      }),
      changedViews: null,
      ascii: null,
    };
    const e = createToolExecutor(ports);
    const out = await e(ctx(null, 0, { nextVersion: 1 }), "create_plan", {
      replace: false,
      summary: "Meadow",
      plan: meadow(),
    });
    expect(out.ok).toBe(true);
    expect(text(out)).toContain("DESIGN REVIEW unavailable");
  });
});
