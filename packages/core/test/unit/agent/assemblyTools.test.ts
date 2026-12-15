/**
 * Assemblies through the model's tools (generator 8, tools-1.14.0): write_assembly writes and changes one, edit_plan
 * places it (a stamp), changes it (edit_assembly) and removes it only once nothing places it; create_plan takes no
 * assemblies and a replace keeps the plan's. Each refusal names what to write instead.
 */
import { describe, expect, it } from "vitest";
import { createToolExecutor, STOPPED_CODE, type AgentToolContext } from "../../../src/agent";
import type { Assembly, MapPlan } from "../../../src/contracts/plan";
import { bundledPalettes } from "../../../src/palette";
import { loadPlan } from "../../fixtures";

const exec = createToolExecutor();
const pal = bundledPalettes();

function ctx(plan: MapPlan | null, head: number): AgentToolContext {
  return {
    plan,
    head,
    brief: {},
    renderImage: null,
    estimate: () => null,
    catalog: { themes: [{ id: "wood_town", name: "Wood town" }], featureCoverage: () => ({}) },
    newSeed: () => 4417,
    newPlanId: () => "00000000-0000-4000-8000-000000000009",
    palettes: pal,
    nextVersion: head + 1,
    toolsVersion: "tools-1.14.0",
  };
}

const text = (o: { content: Array<{ type: string; text?: string }> }): string =>
  o.content.map((c) => c.text ?? "").join("\n");

const fixture = (): MapPlan => loadPlan("assembly-ground");
const shelter = (): Assembly => fixture().assemblies?.[0] as Assembly;
/** The fixture with no assemblies and no placements (what create_plan makes). */
function bare(): MapPlan {
  const p = fixture();
  delete p.assemblies;
  delete p.pieces;
  delete p.kits;
  p.levels = p.levels.map((l) => ({ ...l, stamps: [] }));
  return p;
}
function authored(plan: MapPlan): Record<string, unknown> {
  const left = new Set(["schema", "generator", "id"]);
  return Object.fromEntries(Object.entries(plan).filter(([k]) => !left.has(k)));
}
const writeInput = (over: Record<string, unknown> = {}) => {
  const a = shelter();
  return {
    baseVersion: 3,
    id: a.id,
    name: a.name,
    pieces: Object.entries(a.pieces).map(([key, id]) => ({ key, id })),
    parts: a.parts,
    ...over,
  };
};

describe("write_assembly", () => {
  it("writes a new assembly, says it is not placed yet, and stores its pieces", async () => {
    const out = await exec(ctx(bare(), 3), "write_assembly", writeInput());
    expect(out.ok, text(out)).toBe(true);
    if (!out.ok) return;
    expect(text(out)).toMatch(/^ASSEMBLY shelter "Brick-backed shelter" v4: \d+ pieces/);
    expect(text(out)).toContain('Not placed yet: add an element of kind "stamp" with assembly: "shelter".');
    const plan = out.newPlan?.plan;
    expect(plan?.assemblies?.[0]?.parts).toEqual(shelter().parts);
    for (const id of Object.values(shelter().pieces)) expect(plan?.pieces?.[id], id).toBeDefined();
  });

  it("its checks: on the app's meshes when it gives them, else (none, or it fails) on measured ends; up to 8 findings", async () => {
    const lifted = writeInput({
      parts: shelter().parts.map((p) => ("id" in p && p.id === "lintel" ? { ...p, y: 2.75 } : p)),
    });
    // no checks on meshes here (a CLI, the headless tests): measured ends in core, the findings in the signed form
    const probes = await exec(ctx(bare(), 3), "write_assembly", lifted);
    expect(text(probes)).toMatch(
      /^ASSEMBLY shelter "Brick-backed shelter" v4: .* tiles \(.* ft\); checked on measured ends\.$/m,
    );
    expect(text(probes)).toMatch(/^- member_broken at lintel \(-?[\d.]+, [\d.]+, -?[\d.]+\): /m);
    expect(text(probes)).toMatch(
      /^- floating at lintel \(-?[\d.]+, [\d.]+, -?[\d.]+\): 2 pieces of shelter hang with nothing holding them at part "lintel"/m,
    );
    // the app's checks on meshes, read as given
    const asked: string[] = [];
    const meshes = await exec(
      {
        ...ctx(bare(), 3),
        checkAssembly: (_plan, id) => {
          asked.push(id);
          return Promise.resolve({
            measuredOn: "meshes",
            pieces: 28,
            size: { we: 4, ns: 3.57, tall: 4 },
            findings: [
              {
                code: "hidden",
                part: "crate",
                at: [-1.1, 0.5, 0.5],
                text: "1 piece of shelter cannot be seen from any side or from above, so it adds nothing to the look",
              },
            ],
          });
        },
      },
      "write_assembly",
      lifted,
    );
    expect(asked).toEqual(["shelter"]);
    expect(text(meshes)).toMatch(/; checked on meshes\.$/m);
    expect(text(meshes)).toContain(
      "- hidden at crate (-1.1, 0.5, 0.5): 1 piece of shelter cannot be seen from any side or from above, so it adds nothing to the look",
    );
    // the app's checks failing: measured ends, as without them
    const failed = await exec(
      { ...ctx(bare(), 3), checkAssembly: () => Promise.reject(new Error("the scene worker stopped")) },
      "write_assembly",
      lifted,
    );
    expect(text(failed)).toBe(text(probes));
    // a Stop while they run ends the call: no fallback to probes, nothing written
    const stopped = exec(
      {
        ...ctx(bare(), 3),
        checkAssembly: () => Promise.reject(Object.assign(new Error("stopped"), { code: STOPPED_CODE })),
      },
      "write_assembly",
      lifted,
    );
    await expect(stopped).rejects.toMatchObject({ code: STOPPED_CODE });
  });

  it("changes a placed one by part id and says where the meant size stands", async () => {
    const out = await exec(ctx(fixture(), 3), "write_assembly", {
      baseVersion: 3,
      id: "shelter",
      meant: { we: 4.2, ns: 3.4, tall: 4.3 },
      edits: [{ part: "posts", set: { note: "two logs" } }],
    });
    expect(out.ok, text(out)).toBe(true);
    if (!out.ok) return;
    expect(text(out)).toMatch(/^meant we 4\.2, ns 3\.4, tall 4\.3: (within|off by .+)$/m);
    expect(text(out)).not.toContain("Not placed yet");
    const posts = out.newPlan?.plan.assemblies?.[0]?.parts.find((p) => p.id === "posts");
    expect(posts?.note).toBe("two logs");
  });

  it("refuses a new assembly without parts, a piece the palettes do not name, and a stale version", async () => {
    const none = await exec(ctx(bare(), 3), "write_assembly", { baseVersion: 3, id: "kiosk", name: "Kiosk" });
    expect(none.ok).toBe(false);
    expect(text(none)).toContain('assembly \\"kiosk\\" is new: give its parts');
    const unknown = await exec(
      ctx(bare(), 3),
      "write_assembly",
      writeInput({ pieces: [{ key: "cobble", id: "ffffffff-ffff-4fff-8fff-ffffffffffff" }] }),
    );
    expect(unknown.ok).toBe(false);
    const stale = await exec(ctx(bare(), 3), "write_assembly", writeInput({ baseVersion: 2 }));
    expect(stale.ok).toBe(false);
    expect(text(stale)).toContain("stale_version");
  });

  it("refuses a plan of an earlier generator", async () => {
    const old = { ...bare(), generator: 7 } as unknown as MapPlan;
    const out = await exec(ctx(old, 3), "write_assembly", writeInput());
    expect(out.ok).toBe(false);
    expect(text(out)).toContain("this plan is generator 7; assemblies are built from generator 8");
  });
});

describe("assemblies through edit_plan and create_plan", () => {
  const edit = (plan: MapPlan, ops: unknown[]) =>
    exec(ctx(plan, 3), "edit_plan", { baseVersion: 3, summary: "assemblies", changes: [], ops });

  it("places an assembly with a stamp, changes it with edit_assembly, and removes it only once nothing places it", async () => {
    const placed = await edit(fixture(), [
      {
        op: "add",
        element: {
          kind: "stamp",
          level: "yard",
          value: { id: "shelter_mid", assembly: "shelter", at: [9, 3], rot: 180 },
        },
      },
      { op: "edit_assembly", id: "shelter", edits: [{ part: "posts", set: { note: "logs" } }] },
    ]);
    expect(placed.ok, text(placed)).toBe(true);
    if (!placed.ok) return;
    const plan = placed.newPlan?.plan;
    expect(plan?.levels[0]?.stamps?.map((s) => s.id)).toEqual([
      "shelter_west",
      "shelter_east",
      "shelter_mid",
    ]);
    expect(plan?.assemblies?.[0]?.parts.find((p) => p.id === "posts")?.note).toBe("logs");

    const refused = await edit(fixture(), [{ op: "remove", ids: ["shelter"] }]);
    expect(refused.ok).toBe(false);
    expect(text(refused)).toContain('assembly \\"shelter\\" is placed by shelter_west');

    const removed = await edit(fixture(), [
      { op: "remove", ids: ["shelter_west", "shelter_east"] },
      { op: "remove", ids: ["shelter"] },
    ]);
    expect(removed.ok, text(removed)).toBe(true);
    if (removed.ok) expect(removed.newPlan?.plan.assemblies).toBeUndefined();
  });

  it("create_plan takes no assemblies, and a replace keeps the plan's", async () => {
    const written = await exec(ctx(null, 0), "create_plan", {
      replace: false,
      summary: "Yard",
      plan: authored(fixture()),
    });
    expect(written.ok).toBe(false);
    expect(text(written)).toContain("Assemblies are written with write_assembly after the plan exists");

    const replaced = await exec(ctx(fixture(), 3), "create_plan", {
      replace: true,
      summary: "Yard again",
      plan: authored(bare()),
    });
    expect(replaced.ok, text(replaced)).toBe(true);
    if (!replaced.ok) return;
    expect(replaced.newPlan?.plan.assemblies).toEqual(fixture().assemblies);
    expect(replaced.newPlan?.plan.pieces).toEqual(fixture().pieces);
  });

  it("removes placements and their assembly in one op, and drops the snapshots nothing names", async () => {
    const out = await edit(fixture(), [{ op: "remove", ids: ["shelter", "shelter_west", "shelter_east"] }]);
    expect(out.ok, text(out)).toBe(true);
    if (!out.ok) return;
    expect(out.newPlan?.plan.assemblies).toBeUndefined();
    expect(out.newPlan?.plan.levels[0]?.stamps ?? []).toEqual([]);
    expect(out.newPlan?.plan.pieces).toBeUndefined();
  });
});

describe("a part or an edit the schema refuses names what is wrong", () => {
  const write = (over: Record<string, unknown>) => exec(ctx(bare(), 3), "write_assembly", writeInput(over));

  it("revolve and loft are written (shapeHelpers): a field missing is named, a revolve of a tile refused naming the part", async () => {
    const centre = await write({ parts: [{ op: "revolve", piece: "crate", radius: 2, height: 2 }] });
    expect(centre.ok).toBe(false);
    expect(text(centre)).toContain('the revolve part at /parts/0: required field \\"centre\\" is missing');
    const outline = await write({ parts: [{ op: "loft", piece: "crate", courses: [0] }] });
    expect(outline.ok).toBe(false);
    expect(text(outline)).toContain('the loft part at /parts/0: required field \\"outline\\" is missing');
    const tile = await write({
      parts: [
        {
          op: "revolve",
          id: "drum",
          piece: "cobble",
          centre: [0, 0],
          shape: "cylinder",
          radius: 2,
          height: 1,
        },
      ],
    });
    expect(tile.ok).toBe(false);
    expect(text(tile)).toContain("cobble is a tile and turns only in quarter turns.");
    const built = await write({
      parts: [
        {
          op: "revolve",
          id: "drum",
          piece: "crate",
          centre: [0, 0],
          shape: "cylinder",
          radius: 1.5,
          height: 2,
        },
        {
          op: "loft",
          id: "base",
          piece: "crate",
          at: [0, 3],
          outline: { we: 3, ns: 2, corner: 0.5 },
          courses: [0],
        },
      ],
    });
    expect(built.ok, text(built)).toBe(true);
    if (!built.ok) return;
    const plan = built.newPlan?.plan;
    expect(plan?.assemblies?.[0]?.parts.map((p) => ("op" in p ? p.op : "piece"))).toEqual([
      "revolve",
      "loft",
    ]);
  });

  it("an operator missing a field, an unknown op, and an edit with neither set nor remove", async () => {
    const run = await write({
      parts: [{ op: "run", count: 2, parts: [{ piece: "cobble", at: [0, 0, 0] }] }],
    });
    expect(text(run)).toContain('the run part at /parts/0: required field \\"step\\" is missing');
    const spin = await write({ parts: [{ op: "spin", parts: [] }] });
    expect(text(spin)).toContain('unknown op \\"spin\\" at /parts/0');
    const edit0 = await exec(ctx(fixture(), 3), "write_assembly", {
      baseVersion: 3,
      id: "shelter",
      edits: [{ part: "posts" }],
    });
    expect(text(edit0)).toContain('/edits/0 needs \\"set\\" or \\"remove\\"');
  });

  it("refuses parts nested past the depth cap in words, not a crash", async () => {
    let part: Record<string, unknown> = { piece: "cobble", at: [0, 0, 0] };
    for (let i = 0; i < 3000; i++) part = { op: "group", parts: [part] };
    const out = await write({ parts: [part] });
    expect(out.ok).toBe(false);
    expect(text(out)).toContain("the tool input nests more than 64 levels deep");
  });

  it("a key is still named only by a part that names the piece, not by an id or a note with the same word", async () => {
    const out = await exec(ctx(fixture(), 3), "write_assembly", {
      baseVersion: 3,
      id: "shelter",
      pieces: [{ key: "spare", id: "" }],
      edits: [{ part: "posts", set: { note: "spare" } }],
    });
    expect(out.ok, text(out)).toBe(true);
  });
});

describe("an operator part is judged as that operator, and a field on the wrong form says which forms take it", () => {
  const write = (parts: unknown[]) => exec(ctx(bare(), 3), "write_assembly", writeInput({ parts }));
  /** No hint repeats the word it was given as a suggestion. */
  const noEcho = (t: string): void => {
    expect(t).not.toMatch(/\\"(\w+)\\" → did you mean \\"\1\\"/);
  };

  it("a stack written with a piece of its own is refused as a stack, never with the piece form's fields", async () => {
    const out = await write([{ op: "stack", piece: "brick", at: [0, 0, 1], rise: 1, count: 3 }]);
    expect(out.ok).toBe(false);
    const t = text(out);
    expect(t).toContain("the stack part at /parts/0");
    expect(t).not.toContain('unknown field(s) \\"op\\"');
    expect(t).not.toContain("valid fields: id, detail, open, role, note, piece, at, turn");
    noEcho(t);
  });

  it("a ring given at says which forms take at and how a ring is placed, with no did-you-mean of the same word", async () => {
    const out = await write([
      { op: "ring", centre: [0, 0], count: 4, at: [0, 0, 0], parts: [{ piece: "log", at: [1, 0, 0] }] },
    ]);
    expect(out.ok).toBe(false);
    const t = text(out);
    expect(t).toContain('unknown field(s) \\"at\\" at /parts/0');
    expect(t).toContain('\\"at\\" is a field of {piece, at}, group, use, loft, not of ring');
    expect(t).toContain(
      "a ring part is placed by the at of the parts inside it, or by a group with at round it",
    );
    noEcho(t);
  });

  it("the same at inside a group is written as it should be: accepted", async () => {
    const out = await write([
      {
        op: "group",
        at: [0, 0, 0],
        parts: [{ op: "ring", centre: [0, 0], count: 4, parts: [{ piece: "log", at: [1, 0, 0] }] }],
      },
    ]);
    expect(out.ok, text(out)).toBe(true);
  });
});
