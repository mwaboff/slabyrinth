/**
 * The model's tools write, change and read composed objects (generator 7), through the tool-run layer: create_plan
 * takes a plan with `objects`; edit_plan adds an object (`add` with kind "object"), changes and removes one by its id,
 * and changes and removes one part addressed "<object>.<part>"; view_plan's outline lists the object, its parts and
 * what was built, its ascii view draws the body ("&"); a rejection says what to write instead.
 */
import { describe, expect, it } from "vitest";
import type { ComposedObject, MapPlan } from "../../../src/contracts/plan";
import { createToolExecutor, type AgentToolContext } from "../../../src/agent";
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
    newPlanId: () => "00000000-0000-4000-8000-000000000007",
    palettes: pal,
    nextVersion: head + 1,
  };
}

const text = (o: { content: Array<{ type: string; text?: string }> }): string =>
  o.content.map((c) => c.text ?? "").join("\n");

function authored(plan: MapPlan): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...plan };
  delete rest["schema"];
  delete rest["generator"];
  delete rest["id"];
  return rest;
}

const fixture = (): MapPlan => loadPlan("tern-cove-landing-v1");
const objectsOf = (p: MapPlan | undefined): ComposedObject[] =>
  p?.levels.find((l) => l.id === "landing")?.objects ?? [];

async function edit(plan: MapPlan, ops: unknown[]) {
  return exec(ctx(plan, 3), "edit_plan", { baseVersion: 3, summary: "objects", changes: [], ops });
}

describe("objects through the tools", () => {
  it("create_plan takes a plan with objects", async () => {
    const out = await exec(ctx(null, 0), "create_plan", {
      replace: false,
      summary: "Cove",
      plan: authored(fixture()),
    });
    expect(out.ok, text(out)).toBe(true);
    if (!out.ok) return;
    expect(objectsOf(out.newPlan?.plan).map((o) => o.id)).toEqual(["tern", "lighter"]);
  });

  it("view_plan shows an object: its parts and what was built in the outline, its body in the ascii map", async () => {
    const outline = text(await exec(ctx(fixture(), 3), "view_plan", { format: "outline" }));
    expect(outline).toMatch(
      /OBJECT tern at 22,13 heading=90 body 28 deep raised=back boardFrom=left -> \d+ pieces; aboard: /,
    );
    expect(outline).toContain("Main deck (Landing)");
    // (the shell says which hull it was built as: an unstated beam no longer chooses silently)
    expect(outline).toMatch(
      /PARTS hull:shell -> became (the ship kit's hull, [\d.]+ wide and 28 long \(on the kit's grid\)|planked on 15° facets, [\d.]+ wide: [^·]+) · foremast:mast along=0\.75 height=22 sails=furled/,
    );
    const ascii = text(await exec(ctx(fixture(), 3), "view_plan", { format: "ascii", level: "cove" }));
    expect(ascii).toContain("&");
    expect(ascii).toContain("& an object's body (hull) outside its decks");
  });

  it("edit_plan adds an object, changes and removes one by its id", async () => {
    const add = await edit(fixture(), [
      {
        op: "add",
        element: {
          kind: "object",
          level: "landing",
          value: {
            id: "punt",
            at: [8, 22],
            heading: 90,
            body: { length: 6, form: "open" },
            parts: [
              { id: "hull", make: "shell" },
              { id: "seats", make: "fitting", opts: { fitting: "thwarts" } },
            ],
          },
        },
      },
    ]);
    expect(add.ok, text(add)).toBe(true);
    if (!add.ok) return;
    const withPunt = add.newPlan?.plan as MapPlan;
    expect(objectsOf(withPunt).map((o) => o.id)).toEqual(["tern", "lighter", "punt"]);
    const turned = await edit(withPunt, [{ op: "update", id: "punt", set: { heading: 270 } }]);
    expect(turned.ok, text(turned)).toBe(true);
    if (!turned.ok) return;
    expect(objectsOf(turned.newPlan?.plan).find((o) => o.id === "punt")?.heading).toBe(270);
    const gone = await edit(turned.newPlan?.plan as MapPlan, [{ op: "remove", ids: ["punt"] }]);
    expect(gone.ok, text(gone)).toBe(true);
    if (!gone.ok) return;
    expect(objectsOf(gone.newPlan?.plan).map((o) => o.id)).toEqual(["tern", "lighter"]);
  });

  it("edit_plan changes and removes one part by <object>.<part>", async () => {
    const taller = await edit(fixture(), [
      { op: "update", id: "tern.foremast", set: { size: { height: 24 } } },
    ]);
    expect(taller.ok, text(taller)).toBe(true);
    if (!taller.ok) return;
    const tern = (p: MapPlan | undefined) => objectsOf(p).find((o) => o.id === "tern") as ComposedObject;
    expect(tern(taller.newPlan?.plan).parts.find((q) => q.id === "foremast")?.size).toEqual({ height: 24 });
    const less = await edit(fixture(), [{ op: "remove", ids: ["tern.anchor"] }]);
    expect(less.ok, text(less)).toBe(true);
    if (!less.ok) return;
    expect(tern(less.newPlan?.plan).parts.map((q) => q.id)).not.toContain("anchor");
    const none = await edit(fixture(), [{ op: "update", id: "tern.mizzen", set: { size: { height: 9 } } }]);
    expect(none.ok).toBe(false);
    expect(text(none)).toContain('object \\"tern\\" has no part \\"mizzen\\"');
  });

  it("a rejection for an object says what to write instead", async () => {
    const out = await edit(fixture(), [{ op: "update", id: "tern.guns", set: { at: { along: 0.3 } } }]);
    expect(out.ok).toBe(false);
    const t = text(out);
    expect(t).toContain("object_invalid");
    expect(t).toContain("does not take at");
    expect(t).toContain("a bay row needs opts.bay");
  });

  it("compile_preview names an object and its levels, never the site's own ids", async () => {
    const c: AgentToolContext = {
      ...ctx(fixture(), 3),
      estimate: () => ({
        perLevel: [
          { levelId: "landing", assets: 500, estimatedChunks: 1 },
          { levelId: "landing~below", assets: 200, estimatedChunks: 1 },
        ],
        totalAssets: 700,
        estimatedChunks: 1,
        diagnostics: [
          {
            severity: "warning",
            code: "verify_prop_in_wall",
            stage: "verify",
            levelId: "landing~below",
            elementId: "tern~hold-1~room#8",
            message: "Crate (tern~hold-1~room#8) is 0.2 tiles inside a wall on level landing~below.",
          },
        ],
      }),
    };
    const t = text(await exec(c, "compile_preview", {}));
    expect(t).not.toMatch(/[a-z]~[a-z]/);
    expect(t).toContain('"ids":["tern"]');
    expect(t).toContain("tern's hold 1 room");
    expect(t).toContain("Landing, below decks");
    expect(t).toContain('"perLevel":[{"levelId":"landing","assets":700,"estimatedChunks":1}]');
  });
});
