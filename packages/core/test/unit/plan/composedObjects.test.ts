/**
 * The plan word `Level.objects` (generator 7): refused below generator 7 like every later word; at 7 the schema takes
 * a body and its parts, and validation refuses what the build would not honour (a field a maker does not take, a part
 * that attaches to nothing, a body layout that is not built), each with a hint saying what to write instead.
 */
import { describe, expect, it } from "vitest";
import type { ComposedObject, MapPlan } from "../../../src/contracts/plan";
import { STRUCTURE_ONLY, validatePlan } from "../../../src/plan";
import { objectForm, objectRaised } from "../../../src/plan/composedObjects";
import { loadPlan } from "../../fixtures";

const sloop = (): ComposedObject => ({
  id: "sloop",
  at: [6, 6],
  heading: 90,
  body: { length: 22, form: "deep" },
  parts: [
    { id: "hull", make: "shell" },
    { id: "mainmast", make: "mast", at: { along: 0.6 }, size: { height: 18 } },
    { id: "belay", make: "fitting", at: { on: "mainmast", where: "foot" }, opts: { fitting: "coils" } },
    { id: "guns", make: "bay_row", opts: { bay: "guns" }, repeat: { count: 2 } },
    { id: "helm", make: "fitting", opts: { fitting: "helm" } },
  ],
});

function planWith(generator: number, ...objects: ComposedObject[]): MapPlan {
  const plan = structuredClone<MapPlan>(loadPlan("single-room"));
  plan.generator = generator as MapPlan["generator"];
  (plan.levels[0] as MapPlan["levels"][number]).objects = objects;
  return plan;
}

const issues = (plan: MapPlan) =>
  validatePlan(plan, STRUCTURE_ONLY).issues.filter((i) => i.severity === "error");

describe("Level.objects", () => {
  it("is generator 7 vocabulary: refused at 6 with a clear message, accepted at 7", () => {
    const at6 = issues(planWith(6, sloop()));
    expect(at6.map((i) => [i.code, i.path])).toEqual([["schema", "/levels/0/objects"]]);
    expect(at6[0]?.message).toMatch(/needs generator 7/);
    expect(issues(planWith(7, sloop()))).toEqual([]);
  });

  it("refuses a field a maker would ignore, and says what the maker takes", () => {
    const o = sloop();
    o.parts.push({ id: "sprit", make: "spar", size: { height: 5 } });
    o.parts.push({ id: "lamp", make: "fitting", at: { along: 0.2 }, opts: { fitting: "lantern" } });
    const found = issues(planWith(7, o));
    expect(found.map((i) => [i.code, i.path])).toEqual([
      ["object_invalid", "/levels/0/objects/0/parts/5/size"],
      ["object_invalid", "/levels/0/objects/0/parts/6/at"],
    ]);
    expect(found[0]?.hint).toMatch(/spar takes only id and make/);
    expect(found[1]?.hint).toMatch(/only "coils" takes at/);
  });

  it("refuses a part that attaches to nothing, or to a part it cannot stand on", () => {
    const o = sloop();
    o.parts[2] = {
      id: "belay",
      make: "fitting",
      at: { on: "foremast", where: "foot" },
      opts: { fitting: "coils" },
    };
    o.parts.push({
      id: "belay2",
      make: "fitting",
      at: { on: "guns", where: "foot" },
      opts: { fitting: "coils" },
    });
    const found = issues(planWith(7, o));
    expect(found.map((i) => i.path)).toEqual([
      "/levels/0/objects/0/parts/2/at/on",
      "/levels/0/objects/0/parts/5/at/on",
    ]);
    expect(found[0]?.message).toMatch(/attaches to nothing/);
    expect(found[0]?.hint).toMatch(/"mainmast"/);
  });

  it("refuses body layouts that are not built, and a body without exactly one shell", () => {
    const flat = sloop();
    flat.body = { length: 16, form: "flat", raised: ["back", "front"] };
    flat.parts = flat.parts.filter((p) => p.make !== "shell");
    const found = issues(planWith(7, flat));
    expect(found.map((i) => i.path)).toEqual([
      "/levels/0/objects/0/body/raised",
      "/levels/0/objects/0/parts",
    ]);
    const open = sloop();
    open.body = { length: 6, form: "open", raised: ["back"] };
    open.parts = [{ id: "hull", make: "shell" }];
    expect(issues(planWith(7, open)).map((i) => i.path)).toEqual(["/levels/0/objects/0/body/raised"]);
    // a body states its form: none by length (a later body with no form must not become a boat)
    const formless = { ...sloop(), body: { length: 22 } } as unknown as ComposedObject;
    expect(issues(planWith(7, formless)).map((i) => [i.code, i.path])).toEqual([
      ["schema", "/levels/0/objects/0/body/form"],
    ]);
  });

  it("refuses a fitting or a bay row the body's form never carries, saying which forms do", () => {
    const open = sloop();
    open.body = { length: 6, form: "open" };
    open.parts = [
      { id: "hull", make: "shell" },
      { id: "boat", make: "fitting", opts: { fitting: "boat" } },
      { id: "lamp", make: "fitting", opts: { fitting: "lantern" } },
      { id: "guns", make: "bay_row", opts: { bay: "guns" } },
      { id: "oars", make: "fitting", opts: { fitting: "oars" } },
    ];
    const found = issues(planWith(7, open));
    expect(found.map((i) => i.path)).toEqual([
      "/levels/0/objects/0/parts/1/opts/fitting",
      "/levels/0/objects/0/parts/2/opts/fitting",
      "/levels/0/objects/0/parts/3/opts/bay",
    ]);
    expect(found[0]?.message).toMatch(/only on a deep body; this body is open/);
    const deck = sloop();
    deck.parts.push({ id: "seats", make: "fitting", opts: { fitting: "thwarts" } });
    expect(issues(planWith(7, deck)).map((i) => i.hint)).toEqual([
      'remove the part, or change the body\'s form to "open"',
    ]);
  });

  it("holds object ids unique across the plan and the body's centre on its level", () => {
    const a = sloop();
    const b = { ...sloop(), at: [500, 6] as const };
    expect(issues(planWith(7, a, b)).map((i) => [i.code, i.path])).toEqual([
      ["id_duplicate", "/levels/0/objects/1/id"],
      ["bounds_exceeded", "/levels/0/objects/1/at"],
    ]);
  });

  it("gives a body its raised decks by form", () => {
    expect(objectForm({ form: "flat" })).toBe("flat");
    expect(objectRaised({ length: 30, form: "deep" })).toEqual(["back"]);
    expect(objectRaised({ length: 6, form: "open" })).toEqual([]);
  });
});
