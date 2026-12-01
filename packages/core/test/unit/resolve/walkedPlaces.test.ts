/**
 * A place nobody walks is no room (generator 7, `waterIsNoPlace`): an area whose floor is not walked (the `walked` trait
 * of resolve/materials.ts: deep water, lava), whatever rocks stand in it, is never the walk's start (even keyed first),
 * never a room the checks ask to reach or to open a door into, and the plan's tools (create_plan, edit_plan,
 * view_plan) say the same of it. Each case is a plan a model writes: a keyed fen mere with a jetty and a far yard, a lava
 * pool keyed first in a cave, the same with an islet of rock standing in the water.
 */
import { describe, expect, it } from "vitest";
import { createToolExecutor, type AgentToolContext } from "../../../src/agent";
import { estimate } from "../../../src/compile";
import { realize } from "../../../src/compile";
import { verifyBuild } from "../../../src/compile/verify/verify";
import type { Area, MapPlan } from "../../../src/contracts/plan";
import { loadPalettes } from "../../../src/palette";
import { checkPlayability, resolvePlan } from "../../../src/resolve";

const cat = loadPalettes();
const exec = createToolExecutor();

/** A fen: the mere keyed 1 across the middle, a jetty on the north bank keyed 2, a yard on the south bank keyed 3. */
function fen(extra: { islet?: boolean; bridge?: boolean; generator?: 6 | 7 } = {}): MapPlan {
  const areas: Area[] = [
    {
      id: "mere",
      key: "1",
      kind: "courtyard",
      name: "Black mere",
      shape: { type: "rect", x: 0, y: 10, w: 40, h: 10 },
      floor: "water_deep",
      walls: "none",
      floorHeight: -1.5,
    },
    {
      id: "jetty",
      key: "2",
      kind: "courtyard",
      name: "Old jetty",
      shape: { type: "rect", x: 16, y: 6, w: 4, h: 4 },
      floor: "wood_plank",
      walls: "none",
    },
    {
      id: "yard",
      key: "3",
      kind: "courtyard",
      name: "Hut yard",
      shape: { type: "rect", x: 24, y: 22, w: 8, h: 6 },
      floor: "mud",
      walls: "none",
    },
  ];
  if (extra.bridge === true)
    areas.push({
      id: "plank_bridge",
      kind: "bridge",
      name: "Plank bridge",
      shape: { type: "rect", x: 26, y: 9, w: 2, h: 12 },
      floor: "wood_plank",
      walls: "none",
    });
  return {
    schema: "slabyrinth/plan@1",
    generator: extra.generator ?? 7,
    id: "00000000-0000-4000-8000-0000000000b1",
    title: "fen",
    kind: "outdoor",
    seed: 91,
    theme: "outdoor",
    levels: [
      {
        id: "fen",
        name: "Fen",
        elevation: 0,
        outline: "rect",
        bounds: { x: 0, y: 0, w: 40, h: 30 },
        base: { type: "ground", material: "swamp" },
        areas,
        openings: [],
        walls: [],
        features: [
          { id: "stone_a", type: "boulder", at: [10, 14] },
          { id: "stone_b", type: "rock", at: [30, 16] },
        ],
        terrain:
          extra.islet === true
            ? [{ id: "islet", op: "outcrop", shape: { type: "rect", x: 6, y: 12, w: 3, h: 3 }, height: 2 }]
            : [],
        labels: [],
      },
    ],
    links: [],
  };
}

const said = (plan: MapPlan): string[] => {
  const r = resolvePlan(plan, cat);
  const v = verifyBuild(r, realize(r, cat), cat, { plan }).diagnostics;
  return [...r.issues, ...checkPlayability(plan, r)]
    .map((i) => `${i.severity} ${i.code} ${i.elementId ?? ""}: ${i.message} | ${i.hint ?? ""}`)
    .concat(
      v.filter((d) => d.code === "verify_area_unreachable").map((d) => `${d.code} ${d.elementId ?? ""}`),
    );
};

describe("a place nobody walks is no room", () => {
  it("keyed first, the mere is not where the walk starts: the jetty on its bank is reached", () => {
    const out = said(fen());
    expect(out.filter((s) => / jetty: /.test(s))).toEqual([]);
    // nothing asks to reach the mere, or to open a door into it; being numbered, the model is told once why
    expect(out.filter((s) => / mere: |"mere"/.test(s))).toEqual([
      expect.stringMatching(
        /^info unreachable mere: Room 1 \(Black mere\) is water .* nobody walks: .*no way on foot/,
      ),
    ]);
  });

  it("a numbered room mostly of shallow water is a place (waded): it is checked for reach like any room", () => {
    const p = fen();
    const mere = p.levels[0]?.areas.find((a) => a.id === "mere");
    if (mere) mere.floor = "water_shallow";
    const out = said(p);
    expect(out.filter((s) => /nobody walks/.test(s))).toEqual([]);
    // (it is the walk's start now, a tile and a half under its banks: the jetty is cut off from it)
    expect(out.filter((s) => / jetty: /.test(s) && /unreachable/.test(s))).toHaveLength(1);
  });

  it("a yard across the water is cut off with a bridge as the fix, never a door into the water", () => {
    const out = said(fen());
    const yard = out.filter((s) => / yard: /.test(s));
    expect(yard).toEqual([expect.stringMatching(/^error unreachable yard: .*\| .*bridge/)]);
    // with the bridge it asks for, it is reached
    expect(said(fen({ bridge: true })).filter((s) => / yard: /.test(s) && /unreachable/.test(s))).toEqual([]);
  });

  it("rocks standing in the mere (an outcrop, boulders) make it no room: no error, no door hint", () => {
    const out = said(fen({ islet: true }));
    expect(
      out.filter((s) => (/ mere: |"mere"|stone_/.test(s) && !/^info /.test(s)) || /stone_/.test(s)),
    ).toEqual([]);
    expect(out.filter((s) => /add an opening/.test(s))).toEqual([]);
  });

  it("a released generator keeps its reading (the mere keyed first is its start)", () => {
    const out = said(fen({ generator: 6 }));
    expect(out.filter((s) => / jetty: /.test(s) && /unreachable/.test(s))).toHaveLength(1);
  });

  it("create_plan, edit_plan and view_plan say the same of it", async () => {
    const plan = fen({ islet: true });
    const authored = Object.fromEntries(
      Object.entries(plan).filter(([k]) => !["schema", "generator", "id", "seed"].includes(k)),
    );
    const checks = (t: string): string[] => t.split("\n").filter((l) => l.startsWith("CHECKS"));
    const out = await exec(ctx(null), "create_plan", { plan: authored, summary: "s", replace: false });
    const head = (out as { newPlan?: { plan: MapPlan } }).newPlan?.plan as MapPlan;
    const viewed = text(await exec(ctx(head), "view_plan", { format: "outline" }));
    const edited = text(
      await exec(ctx(head), "edit_plan", {
        baseVersion: 3,
        summary: "n",
        changes: [],
        ops: [{ op: "update", id: "fen", set: { notes: "x" } }],
      }),
    );
    expect(checks(text(out))).toEqual(checks(viewed));
    expect(checks(edited)).toEqual(checks(viewed));
    for (const t of [text(out), viewed, edited]) {
      expect(t).not.toMatch(/Old jetty\) can't be reached|Black mere\) can't be reached/);
      expect(t).not.toMatch(/add an opening between \["yard", "mere"\]/);
    }
  });
});

const text = (o: { content: Array<{ type: string; text?: string }> }): string =>
  o.content.map((c) => c.text ?? "").join("\n");

function ctx(plan: MapPlan | null): AgentToolContext {
  return {
    plan,
    head: plan === null ? 0 : 3,
    brief: {},
    renderImage: null,
    estimate: (p, levels) =>
      estimate(resolvePlan(p, cat, levels ? { levels } : {}), cat, {
        plan: p,
        ...(levels ? { levels } : {}),
      }),
    catalog: { themes: [{ id: "outdoor", name: "Outdoor" }], featureCoverage: () => ({}) },
    newSeed: () => 1,
    newPlanId: () => "00000000-0000-4000-8000-0000000000b9",
    palettes: cat,
    nextVersion: 4,
  };
}
