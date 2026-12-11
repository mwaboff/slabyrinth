/**
 * The model text about composed objects (sp-1.16.0 OBJECTS_GUIDANCE, tools-1.12.0) says what the code does: every make
 * word, fitting, bay, form, end, raised end and sail state the contract accepts is named and no other; the numbers it
 * gives are the site stage's; the kit hull's lengths are the kit grid's; the form rules it states are validation's.
 */
import { describe, expect, it } from "vitest";
import { SYSTEM_PROMPT } from "../../../src/agent";
import { OBJECTS_GUIDANCE } from "../../../src/agent/prompt";
import { TOOL_DEFINITIONS } from "../../../src/agent/tools";
import {
  OBJECT_BAYS,
  OBJECT_DECKS,
  OBJECT_ENDS,
  OBJECT_FACINGS,
  OBJECT_FITTINGS,
  OBJECT_FORMS,
  OBJECT_HEADINGS,
  OBJECT_HOUSE_ROOFS,
  OBJECT_HOUSE_WALLS,
  OBJECT_MAKES,
  OBJECT_RAISED,
  OBJECT_RIGS,
  OBJECT_ROW_PLACES,
  OBJECT_SAILS,
  OBJECT_SIDES,
  OBJECT_STOREY_USES,
  FEATURE_TYPES,
  type ComposedObject,
  type MapPlan,
} from "../../../src/contracts/plan";
import {
  bodyFrame,
  composedLayout,
  composedParamsOf,
  kitGridLength,
  kitHullOf,
  createKit,
} from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { DECKED_BEAM_MIN, objectProblems, objectRaised } from "../../../src/plan/composedObjects";
import { ObjectBodySchema, ObjectPartSchema } from "../../../src/plan/schema";
import { RAISED_MIN, RAISED_WIDTH, WAIST_MIN } from "../../../src/objects/body";
import { BERTH_SHIFT, GANGWAY_REACH, expandObjectSites } from "../../../src/resolve/objectSite";
import { planObjectSpecs, withoutObjects } from "../../../src/resolve/objects";

const words = (list: readonly (string | number)[]): string[] => list.map(String);

describe("the objects text says what the code does", () => {
  it("is in the working prompt and names every word of the plan word's lists", () => {
    // (sp-1.18.0's R1 sends what cannot be an object to "Building from pieces"; the rest of the text is unchanged)
    const r1 =
      "For a cart or a wagon use the cart or wagon feature; a siege engine, an airship or a spacecraft cannot be built yet: tell the GM so.";
    expect(OBJECTS_GUIDANCE).toContain(r1);
    for (const piece of OBJECTS_GUIDANCE.split(r1)) expect(SYSTEM_PROMPT).toContain(piece);
    expect(SYSTEM_PROMPT).toContain(
      'For a cart or a wagon use the cart or wagon feature. Anything else built whole (on land, in the air, on a roof, against a wall) is an assembly: see "Building from pieces".',
    );
    for (const w of [
      ...words(OBJECT_MAKES),
      ...words(OBJECT_FITTINGS),
      ...words(OBJECT_BAYS),
      ...words(OBJECT_FORMS),
      ...words(OBJECT_ENDS),
      ...words(OBJECT_RAISED),
      ...words(OBJECT_SAILS),
      ...words(OBJECT_HEADINGS),
    ])
      expect(OBJECTS_GUIDANCE, w).toMatch(new RegExp(`\\b${w}\\b`));
  });

  it("gives the site stage's numbers", () => {
    expect(OBJECTS_GUIDANCE).toContain(`within ${GANGWAY_REACH} cells of the hull`);
    expect(OBJECTS_GUIDANCE).toContain(`up to ${BERTH_SHIFT} cells off the quay`);
  });

  it("gives the kit hull's lengths", () => {
    const hull = kitHullOf(createKit(createPlanRoles(loadPalettes(), 7), "wood_town"));
    expect(hull).not.toBeNull();
    if (!hull) return;
    const grid = [9, 10, 11, 12, 13, 14, 15].filter((l) => kitGridLength(hull, l) === l);
    expect(grid).toEqual([10, 12, 14]);
    expect(OBJECTS_GUIDANCE).toContain("a length of 10, 12, 14 and so on");
  });

  it("states the form rules validation holds", () => {
    const body = (
      form: "open" | "flat" | "deep",
      fitting: (typeof OBJECT_FITTINGS)[number],
    ): ComposedObject => ({
      id: "o",
      at: [0, 0],
      heading: 0,
      body: { length: form === "open" ? 6 : 20, form },
      parts: [
        { id: "hull", make: "shell" },
        { id: "f", make: "fitting", opts: { fitting } },
      ],
    });
    const refused = (form: "open" | "flat" | "deep", f: (typeof OBJECT_FITTINGS)[number]): boolean =>
      objectProblems(body(form, f)).length > 0;
    // "boat, a ship's boat on a deep body, stowed in the waist or ... slung over the side; thwarts and oars on an open body"
    expect(OBJECTS_GUIDANCE).toContain(
      `boat, a ship's boat on a deep body, stowed in the waist or with opts.place "outside" slung over the side on davits (opts.side left or right); thwarts and oars on an open body`,
    );
    expect([refused("deep", "boat"), refused("flat", "boat"), refused("open", "boat")]).toEqual([
      false,
      true,
      true,
    ]);
    expect([refused("open", "thwarts"), refused("deep", "oars")]).toEqual([false, true]);
  });

  it("the tool schema offers objects, the add kind and the part address", () => {
    const edit = TOOL_DEFINITIONS.find((t) => t.name === "edit_plan");
    const json = JSON.stringify(edit);
    expect(json).toContain('"object":{');
    expect(json).toContain('"kind":{"const":"object"}');
    expect(edit?.description).toContain('"<object id>.<part id>"');
    expect(json).toMatch(
      /derelict does too and breaks every mast at a height of its own \(0\.35 to 0\.65 of it\)/,
    );
  });

  it("the tool schema offers every field the plan schema accepts on an object's body and parts", () => {
    // (before, the body's storeys, front, freeboard and sheer were in the plan word but not in the tool: the model could
    // not write them)
    const json = JSON.stringify(TOOL_DEFINITIONS.find((t) => t.name === "edit_plan"));
    const keysOf = (shape: Record<string, unknown>): string[] => Object.keys(shape);
    const partShape = ObjectPartSchema.shape as Record<string, unknown>;
    const fields = [
      ...keysOf(ObjectBodySchema.shape),
      ...keysOf(partShape),
      ...keysOf((ObjectPartSchema.shape.opts.unwrap() as { shape: Record<string, unknown> }).shape),
      ...keysOf((ObjectPartSchema.shape.size.unwrap() as { shape: Record<string, unknown> }).shape),
      "across",
      "deck",
    ];
    for (const f of fields) expect(json, f).toContain(`"${f}":{`);
    for (const w of [
      ...words(OBJECT_RIGS),
      ...words(OBJECT_DECKS),
      ...words(OBJECT_SIDES),
      ...words(OBJECT_ROW_PLACES),
      ...words(OBJECT_FACINGS),
      ...words(OBJECT_HOUSE_WALLS),
      ...words(OBJECT_HOUSE_ROOFS),
      ...words(OBJECT_STOREY_USES),
    ]) {
      expect(json, w).toContain(`"${w}"`);
      expect(OBJECTS_GUIDANCE, w).toMatch(new RegExp(`\\b${w}\\b`));
    }
  });

  it("gives the water depths the build asks for, and points carts and wagons at features that exist", () => {
    // a decked hull's main deck stands at the level's floor (0.5 up); the board's water at its waterline must lie a
    // quarter tile over the water's bed (resolve/objectSite.ts `shallow`, resolve/level/waterSurface.ts waterRangeOf)
    const floorHeight = (form: "deep" | "flat"): number => {
      const frame = bodyFrame({
        length: 24,
        form,
        back: "square",
        raised: { back: true, front: false },
        interior: true,
        seed: 1,
      });
      return Math.floor((0.5 - frame.deck - 0.25 - 0.5) * 4) / 4;
    };
    expect([floorHeight("deep"), floorHeight("flat")]).toEqual([-1.5, -1]);
    expect(OBJECTS_GUIDANCE).toContain(
      "its floorHeight -1.5 or lower for a ship (deep), -1 or lower for a barge (flat)",
    );
    expect(FEATURE_TYPES).toEqual(expect.arrayContaining(["cart", "wagon"]));
    expect(OBJECTS_GUIDANCE).toContain("use the cart or wagon feature");
  });

  it("states the defaults that change the silhouette, how to clear them, and what the raised ends need", () => {
    expect(objectRaised({ length: 20, form: "deep" })).toEqual(["back"]);
    expect(OBJECTS_GUIDANCE).toContain(
      'a decked body has raised ["back"] unless you write raised; write raised: []',
    );
    expect(OBJECTS_GUIDANCE).toContain("edit_plan merges body: a field you leave out keeps its old value");
    expect(OBJECTS_GUIDANCE).toContain(
      `A raised deck takes ${RAISED_MIN} tiles of the length and a hull at least ${RAISED_WIDTH} wide there, and the main deck keeps at least ${WAIST_MIN} between the raised decks`,
    );
    expect(OBJECTS_GUIDANCE).toContain("a bowsprit (spar) too: it reaches 0.3 of the length past the front");
  });

  it("gives each form's width and how far out the gangway reaches, as the build measures them", () => {
    const cat = loadPalettes();
    const kit = createKit(createPlanRoles(cat, 7), "wood_town");
    const width = (form: "open" | "flat" | "deep" | "raft", length: number): number => {
      const spec = {
        id: "o",
        at: [0, 0] as [number, number],
        heading: 90 as const,
        body: { length, form },
        parts: [{ id: "hull", make: "shell" as const }],
      };
      return 2 * composedLayout(composedParamsOf(spec, "s"), kit).frame.plan.halfBeam;
    };
    // the kit hull: 8 or 10 wide, the one nearer the form's own beam (0.27 or 0.34 of its length), only when that is 7
    // or more; a shorter body its own share of its length (a decked one at least 4)
    expect([
      width("deep", 10),
      width("deep", 26),
      width("deep", 40),
      width("flat", 16),
      width("flat", 30),
    ]).toEqual([DECKED_BEAM_MIN, 8, 10, 0.34 * 16, 10]);
    expect(OBJECTS_GUIDANCE).toContain(
      "ship kit's hull is 8 or 10 tiles wide (beam 8 or 10; unstated, the kit builds it only when its form's own beam is 7 or more",
    );
    // (21 long: off the kit's grid, and wide enough that the decked least does not hold)
    expect(
      [width("deep", 21) / 21, width("flat", 21) / 21, width("open", 10) / 10, width("raft", 10) / 10].map(
        (r) => r.toFixed(2),
      ),
    ).toEqual(["0.27", "0.34", "0.36", "0.60"]);
    expect([width("deep", 9), width("open", 9)].map((w) => w.toFixed(2))).toEqual([
      DECKED_BEAM_MIN.toFixed(2),
      (0.36 * 9).toFixed(2),
    ]);
    expect(OBJECTS_GUIDANCE).toContain(
      `0.27 of its length (deep), 0.34 (flat), 0.36 (open) or 0.6 (raft), a decked body at least ${DECKED_BEAM_MIN}`,
    );
    // the gangway: a kit hull's centre at most half its width + GANGWAY_REACH out from the bank's last dry row
    const reach = 8 / 2 + GANGWAY_REACH;
    const gangway = (out: number): number => {
      const plan: MapPlan = {
        schema: "slabyrinth/plan@1",
        generator: 7,
        id: "g",
        title: "g",
        kind: "town",
        seed: 3,
        theme: "wood_town",
        entryLevel: "port",
        links: [],
        levels: [
          {
            id: "port",
            name: "Port",
            elevation: 0,
            outline: "rect",
            bounds: { x: 0, y: 0, w: 50, h: 34 },
            base: { type: "ground", material: "dirt" },
            areas: [
              {
                id: "quay",
                kind: "courtyard",
                name: "Quay",
                shape: { type: "rect", x: 0, y: 0, w: 50, h: 8 },
                floor: "flagstone",
                walls: "none",
              },
              {
                id: "sea",
                kind: "courtyard",
                name: "Sea",
                shape: { type: "rect", x: 0, y: 8, w: 50, h: 26 },
                floor: "water_deep",
                walls: "none",
                floorHeight: -1.5,
              },
            ],
            openings: [],
            walls: [],
            features: [],
            terrain: [],
            labels: [],
            objects: [
              {
                id: "s",
                at: [25, 7 + out],
                heading: 90,
                boardFrom: "left",
                body: { length: 26, form: "deep" },
                parts: [{ id: "hull", make: "shell" }],
              },
            ],
          },
        ],
      };
      return (
        expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat).sites[0]?.gangway.length ?? 0
      );
    };
    expect([gangway(2), gangway(reach), gangway(reach + 1)].map((n) => n > 0)).toEqual([true, true, false]);
    expect(OBJECTS_GUIDANCE).toContain(
      `at may lie at most half the width plus ${GANGWAY_REACH} cells out from the bank's last dry cell on the boardFrom side: ${reach} cells for a kit hull 8 wide`,
    );
  });
});
