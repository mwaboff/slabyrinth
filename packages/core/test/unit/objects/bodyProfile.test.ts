/**
 * The body's ends and profile (slice 2, class E), over generated bodies, never a named vessel: a front of any shape at
 * either construction (the kit's transom turned forward, a planked square bow), a stated freeboard and sheer (a planked
 * hull), and a beam free of the kit's (guns on a planked hull) all build with no error and every deck reached; a long,
 * narrow, low body and a short, tubby, high one are both writable and both build; a square stern differs from the bow
 * in kind (the kit's stern gallery on every wall storey).
 */
import { describe, expect, it } from "vitest";
import type { ComposedObject, MapPlan, ObjectEnd } from "../../../src/contracts/plan";
import { composedLayout, composedParamsOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { validatePlan } from "../../../src/plan";
import { planRules } from "../../../src/resolve";
import { expandObjectSites } from "../../../src/resolve/objectSite";
import { planObjectSpecs, withoutObjects } from "../../../src/resolve/objects";

const cat = loadPalettes();
const rules = planRules(cat);
const kit = createKit(createPlanRoles(cat, 7), "wood_town");

function scene(body: ComposedObject["body"], parts: ComposedObject["parts"] = []): MapPlan {
  const o: ComposedObject = {
    id: "o",
    at: [0, 0],
    heading: 90,
    body,
    parts: [{ id: "hull", make: "shell" }],
  };
  const hb = composedLayout(composedParamsOf(o, "s"), kit).frame.plan.halfBeam;
  const W = body.length + 26;
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "profile",
    title: "profile",
    kind: "town",
    seed: 8,
    theme: "wood_town",
    entryLevel: "port",
    links: [],
    levels: [
      {
        id: "port",
        name: "Port",
        elevation: 0,
        outline: "rect",
        bounds: { x: 0, y: 0, w: W, h: 34 },
        base: { type: "ground", material: "dirt" },
        areas: [
          {
            id: "quay",
            kind: "courtyard",
            name: "Quay",
            shape: { type: "rect", x: 0, y: 0, w: W, h: 8 },
            floor: "flagstone",
            walls: "none",
          },
          {
            id: "sea",
            kind: "courtyard",
            name: "Sea",
            shape: { type: "rect", x: 0, y: 8, w: W, h: 26 },
            floor: "water_deep",
            walls: "none",
            floorHeight: -3,
          },
        ],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
        objects: [
          {
            id: "o",
            at: [Math.round(W / 2), 9 + Math.ceil(hb)],
            heading: 90,
            boardFrom: "left",
            body,
            parts: [{ id: "hull", make: "shell" }, ...parts],
          },
        ],
      },
    ],
  };
}

const WALK = new Set([
  "unreachable",
  "area_sealed",
  "opening_blocked",
  "link_blocked",
  "link_approach_blocked",
]);
const said = (plan: MapPlan): string[] =>
  validatePlan(plan, rules)
    .issues.filter((i) => i.severity === "error" || WALK.has(i.code))
    .map((i) => `${i.code} ${i.message}`);

const ENDS: ObjectEnd[] = ["pointed", "round", "square"];

describe("the body chooses its ends and its profile", () => {
  for (const length of [12, 20, 30])
    it(`length ${length}: every front and back, flat and deep, kit or planked`, () => {
      const bad: string[] = [];
      for (const form of ["flat", "deep"] as const)
        for (const front of ENDS)
          for (const back of ENDS)
            for (const extra of [{}, { freeboard: 1.75, sheer: 0.8 }, { beam: 8 }]) {
              const body = { length, form, front, back, ...extra };
              const out = said(scene(body));
              if (out.length > 0) bad.push(`${JSON.stringify(body)}: ${out.join(" | ")}`);
            }
      expect(bad).toEqual([]);
    });

  it("a long, narrow, low body and a short, tubby, high one both build, as written", () => {
    const long = { length: 40, form: "deep" as const, beam: 5, freeboard: 0.75, sheer: 0.1 };
    const tubby = {
      length: 13,
      form: "deep" as const,
      beam: 7,
      freeboard: 2.5,
      sheer: 1.5,
      back: "round" as const,
    };
    for (const body of [long, tubby]) {
      expect(said(scene(body)), JSON.stringify(body)).toEqual([]);
      const o: ComposedObject = {
        id: "o",
        at: [0, 0],
        heading: 90,
        body,
        parts: [{ id: "h", make: "shell" }],
      };
      const f = composedLayout(composedParamsOf(o, "s"), kit).frame;
      expect([2 * f.plan.halfBeam, f.rim, f.sheerRise]).toEqual([body.beam, body.freeboard, body.sheer]);
    }
  });

  it("guns stand on a planked hull's deck too, not only on the kit's", () => {
    const plan = scene({ length: 24, form: "deep", beam: 7 }, [
      { id: "guns", make: "bay_row", opts: { bay: "guns" } },
    ]);
    const built = expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat).sites[0]?.built;
    expect(built?.parts.find((p) => p.name === "cannon")?.pieces.length ?? 0).toBeGreaterThan(0);
  });

  it("the kit's transom is a square front's; a square stern carries the stern gallery on every wall storey", () => {
    const plan = scene({
      length: 30,
      form: "deep",
      front: "square",
      back: "square",
      storeys: [{ use: "hold" }, { use: "berth" }, { use: "gun_deck" }],
    });
    const built = expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat).sites[0]?.built;
    const names = (built?.parts ?? []).flatMap((p) => p.pieces.map((q) => q.piece.variant.name ?? ""));
    // four stern halves (two at each end), no bow halves
    expect(names.filter((n) => /bottom back [LR]_Stern/.test(n)).length).toBe(4);
    expect(names.filter((n) => /bottom front [LR]_Bow/.test(n)).length).toBe(0);
    // the gallery's window walls on each of the two wall storeys and under the raised deck
    expect(names.filter((n) => /decor window unique/.test(n)).length).toBeGreaterThanOrEqual(3);
  });
});
