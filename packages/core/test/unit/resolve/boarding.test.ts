/**
 * Every decked body is boarded when walkable ground lies within reach, whatever its form, back, beam (stated or not),
 * raised ends and length; the level's base ground is a landing as much as a quay area; with no ground near at all a
 * body is at sea (its decks their own island: nothing reported); otherwise the warning names the true cause.
 * Generated bodies, never a named vessel.
 */
import { describe, expect, it } from "vitest";
import type { ComposedObject, MapPlan, ObjectEnd, ObjectForm } from "../../../src/contracts/plan";
import { composedLayout, composedParamsOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { validatePlan } from "../../../src/plan";
import { planRules } from "../../../src/resolve";

const cat = loadPalettes();
const rules = planRules(cat);
const kit = createKit(createPlanRoles(cat, 7), "wood_town");

/** The body's half width as the build makes it. */
function halfWidth(body: ComposedObject["body"]): number {
  const o: ComposedObject = {
    id: "o",
    at: [0, 0],
    heading: 90,
    body,
    parts: [{ id: "hull", make: "shell" }],
  };
  return composedLayout(composedParamsOf(o, "s"), kit).frame.plan.halfBeam;
}

/**
 * A level of water, with dry ground north of row `bank` (a quay area, or the level's own base ground with no area) or
 * none; the body moored with its centre `gap` cells past half its width off the bank.
 */
function scene(
  body: ComposedObject["body"],
  o: { bank: "area" | "base" | "none"; gap?: number; boardFrom?: "left" | "right" } = { bank: "area" },
): MapPlan {
  const W = body.length + 24;
  const bank = 8;
  const y = bank + Math.ceil(halfWidth(body)) + (o.gap ?? 1);
  const water = {
    id: "sea",
    kind: "courtyard" as const,
    name: "Sea",
    shape: {
      type: "rect" as const,
      x: 0,
      y: o.bank === "none" ? 0 : bank,
      w: W,
      h: o.bank === "none" ? 34 : 26,
    },
    floor: "water_deep" as const,
    walls: "none" as const,
    floorHeight: -1.5,
  };
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "boarding",
    title: "boarding",
    kind: "town",
    seed: 9,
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
          ...(o.bank === "area"
            ? [
                {
                  id: "quay",
                  kind: "courtyard" as const,
                  name: "Quay",
                  shape: { type: "rect" as const, x: 0, y: 0, w: W, h: bank },
                  floor: "flagstone" as const,
                  walls: "none" as const,
                },
              ]
            : []),
          water,
        ],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
        objects: [
          {
            id: "boat",
            at: [Math.round(W / 2), y],
            heading: 90,
            boardFrom: o.boardFrom ?? "left",
            body,
            parts: [{ id: "hull", make: "shell" }],
          },
        ],
      },
    ],
  };
}

/** Every way aboard and about the decks: nothing cut off, sealed or blocked (and no error). */
const WALK_CODES = new Set([
  "unreachable",
  "area_sealed",
  "opening_blocked",
  "link_blocked",
  "link_approach_blocked",
]);
const said = (plan: MapPlan): string[] =>
  validatePlan(plan, rules)
    .issues.filter((i) => i.severity === "error" || WALK_CODES.has(i.code))
    .map((i) => `${i.code} ${i.message}`);

const FORMS: ObjectForm[] = ["flat", "deep"];
const BACKS: ObjectEnd[] = ["square", "round", "pointed"];

describe("every decked body is boarded beside a bank", () => {
  for (const form of FORMS)
    for (const length of [8, 10, 12, 14, 16, 20, 26, 33])
      it(`${form}, length ${length}: every back, beam and raised option`, () => {
        const bad: string[] = [];
        const raisedOptions = form === "deep" ? [[], ["back"], ["back", "front"]] : [undefined];
        for (const back of BACKS)
          for (const beam of [undefined, 4, 6, 8, 10])
            for (const raised of raisedOptions) {
              const body: ComposedObject["body"] = {
                length,
                form,
                back,
                ...(beam !== undefined ? { beam } : {}),
                ...(raised !== undefined ? { raised: [...raised] as ("back" | "front")[] } : {}),
              };
              const out = said(scene(body));
              if (out.length > 0) bad.push(`${JSON.stringify({ back, beam, raised })}: ${out.join(" | ")}`);
            }
        expect(bad).toEqual([]);
      });

  it("refuses a decked body too narrow for its decks, saying what to write", () => {
    expect(said(scene({ length: 20, form: "deep", beam: 3 }))).toEqual([
      expect.stringMatching(
        /object_invalid object "boat": a decked body 3 wide has no room for its decks and hold/,
      ),
    ]);
  });

  it("counts a bowsprit reaching past the hull as part of the thing on the map", () => {
    const body: ComposedObject["body"] = { length: 20, form: "deep" };
    const plan = scene(body);
    const lv = plan.levels[0] as MapPlan["levels"][number];
    const obj = (lv.objects ?? [])[0] as ComposedObject;
    // the hull's front a tile short of the east edge; its bowsprit reaches past it
    obj.at = [lv.bounds.w - 1 - 1 - body.length / 2, obj.at[1]];
    expect(said(plan)).toEqual([]);
    obj.parts = [...obj.parts, { id: "sprit", make: "spar" }];
    expect(said(plan)).toEqual([
      expect.stringMatching(/object_invalid object "boat" sticks out of level "port": .* past the east edge/),
    ]);
  });

  it("boards from the level's own base ground as from a quay area", () => {
    expect(said(scene({ length: 20, form: "deep" }, { bank: "base" }))).toEqual([]);
  });

  it("at sea (no ground near on either side) says nothing: its decks are their own island", () => {
    expect(said(scene({ length: 20, form: "deep" }, { bank: "none" }))).toEqual([]);
  });

  it("names the true cause: the wrong side, or ground past the gangway's reach", () => {
    const wrong = said(scene({ length: 20, form: "deep" }, { bank: "area", boardFrom: "right" }));
    expect(wrong).toEqual([
      expect.stringMatching(
        /boardFrom "right" faces open water; dry ground lies \d+ cells off its left side/,
      ),
    ]);
    const far = said(scene({ length: 20, form: "deep" }, { bank: "area", gap: 6 }));
    expect(far).toEqual([
      expect.stringMatching(/dry ground lies \d+ cells off its left side, past a gangway's reach of 3/),
    ]);
  });
});
