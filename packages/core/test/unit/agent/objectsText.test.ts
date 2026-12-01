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
  OBJECT_ENDS,
  OBJECT_FITTINGS,
  OBJECT_FORMS,
  OBJECT_HEADINGS,
  OBJECT_MAKES,
  OBJECT_RAISED,
  OBJECT_SAILS,
  FEATURE_TYPES,
  type ComposedObject,
} from "../../../src/contracts/plan";
import { bodyFrame, kitGridLength, kitHullOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { objectProblems } from "../../../src/plan/composedObjects";
import { BERTH_SHIFT, GANGWAY_REACH } from "../../../src/resolve/objectSite";

const words = (list: readonly (string | number)[]): string[] => list.map(String);

describe("the objects text says what the code does", () => {
  it("is in the working prompt and names every word of the plan word's lists", () => {
    expect(SYSTEM_PROMPT).toContain(OBJECTS_GUIDANCE);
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
    // "boat, a ship's boat on a deep body; thwarts and oars on an open body"
    expect(OBJECTS_GUIDANCE).toContain(
      "boat, a ship's boat on a deep body; thwarts and oars on an open body",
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
    expect(json).toMatch(/derelict does too and breaks every mast at half its height/);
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
});
