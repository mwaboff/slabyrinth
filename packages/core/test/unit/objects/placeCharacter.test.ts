/**
 * The place's character reaches an object as it reaches a building (slice 2, class C), over generated bodies: its
 * condition when the object states none (and the object's own wins), shown on every construction of the hull (rails
 * and walls broken out, weed at the waterline, on the kit's hull as on a planked one), its wealth on the fittings.
 */
import { describe, expect, it } from "vitest";
import type { ComposedObject, MapPlan, PlaceCondition, PlaceWealth } from "../../../src/contracts/plan";
import { loadPalettes } from "../../../src/palette";
import { expandObjectSites } from "../../../src/resolve/objectSite";
import { planObjectSpecs, withoutObjects } from "../../../src/resolve/objects";

const cat = loadPalettes();

function scene(
  body: ComposedObject["body"],
  o: { condition?: PlaceCondition; wealth?: PlaceWealth; own?: ComposedObject["condition"] } = {},
): MapPlan {
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "place",
    title: "place",
    kind: "town",
    seed: 4,
    theme: "wood_town",
    entryLevel: "port",
    links: [],
    levels: [
      {
        id: "port",
        name: "Port",
        elevation: 0,
        outline: "rect",
        bounds: { x: 0, y: 0, w: 60, h: 30 },
        base: { type: "ground", material: "dirt" },
        ...(o.condition !== undefined ? { condition: o.condition } : {}),
        ...(o.wealth !== undefined ? { wealth: o.wealth } : {}),
        areas: [
          {
            id: "quay",
            kind: "courtyard",
            name: "Quay",
            shape: { type: "rect", x: 0, y: 0, w: 60, h: 8 },
            floor: "flagstone",
            walls: "none",
          },
          {
            id: "sea",
            kind: "courtyard",
            name: "Sea",
            shape: { type: "rect", x: 0, y: 8, w: 60, h: 22 },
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
            id: "o",
            at: [30, 14],
            heading: 90,
            ...(o.own !== undefined ? { condition: o.own } : {}),
            body,
            parts: [
              { id: "hull", make: "shell" },
              { id: "m", make: "mast", at: { along: 0.5 }, size: { height: 14 } },
              { id: "lamps", make: "fitting", opts: { fitting: "lantern" } },
            ],
          },
        ],
      },
    ],
  };
}

const built = (plan: MapPlan) => {
  const ex = expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat);
  return ex.sites[0]?.built;
};
const count = (b: ReturnType<typeof built>, name: string | RegExp): number =>
  (b?.parts ?? [])
    .filter((p) => (typeof name === "string" ? p.name === name : name.test(p.name)))
    .reduce((n, p) => n + p.pieces.length, 0);

// a kit hull (20 long) and a planked one (21 long: off the kit's grid)
const BODIES: ComposedObject["body"][] = [
  { length: 20, form: "deep" },
  { length: 21, form: "deep" },
  { length: 20, form: "flat" },
];

describe("the place's character reaches the object", () => {
  for (const body of BODIES)
    it(`${body.form} ${body.length}: a ruined place makes it derelict; its own condition wins`, () => {
      const fresh = built(scene(body));
      const ruined = built(scene(body, { condition: "ruined" }));
      const kept = built(scene(body, { condition: "ruined", own: "new" }));
      // weed at the waterline and broken rails or planking
      expect(count(fresh, "weed")).toBe(0);
      expect(count(ruined, "weed")).toBeGreaterThan(0);
      expect(count(ruined, "bulwark rail") + count(ruined, "hull")).toBeLessThan(
        count(fresh, "bulwark rail") + count(fresh, "hull"),
      );
      // derelict masts break (the mast maker's own rule)
      expect(count(ruined, /yards$/)).toBeLessThan(count(fresh, /yards$/));
      expect(count(kept, "weed")).toBe(0);
    });

  it("its wealth hangs more lights on a wealthier body", () => {
    const lights = (wealth: PlaceWealth): number =>
      count(built(scene({ length: 24, form: "deep" }, { wealth })), "lanterns");
    const ladder = (["poor", "modest", "wealthy", "lavish"] as const).map(lights);
    expect(ladder).toEqual([...ladder].sort((a, b) => a - b));
    expect(new Set(ladder).size).toBe(4);
  });
});
