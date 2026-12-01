/**
 * Hulls of storeys (slice 2, unit 1), swept over generated bodies, never a named vessel: a decked body of any length on
 * the kit's grid, either kit beam (stated or not), any back and raised ends, and one to four storeys of any accepted
 * use builds with no error, every deck and room aboard reachable on foot from the quay; each storey is a level a
 * storey apart; a gun deck has a gun behind every port, its muzzle out; a round or pointed back is the bow turned aft.
 */
import { describe, expect, it } from "vitest";
import type { ComposedObject, MapPlan, ObjectEnd, ObjectStoreyUse } from "../../../src/contracts/plan";
import { composedLayout, composedParamsOf, createKit, isSiteGround } from "../../../src/objects";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { loadPalettes } from "../../../src/palette";
import { validatePlan } from "../../../src/plan";
import { planRules } from "../../../src/resolve";
import { expandObjectSites } from "../../../src/resolve/objectSite";
import { planObjectSpecs, withoutObjects } from "../../../src/resolve/objects";

const cat = loadPalettes();
const rules = planRules(cat);

const kit = createKit(createPlanRoles(cat, 7), "wood_town");
/** The row of the body's centre: a cell off the bank (its last dry row 7) past half its width as the build makes it. */
function mooredRow(body: ComposedObject["body"]): number {
  const o: ComposedObject = { id: "o", at: [0, 0], heading: 90, body, parts: [{ id: "s", make: "shell" }] };
  return 8 + Math.ceil(composedLayout(composedParamsOf(o, "s"), kit).frame.plan.halfBeam);
}

function harbour(body: ComposedObject["body"]): MapPlan {
  const W = body.length + 26;
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "hulls",
    title: "hulls",
    kind: "town",
    seed: 5,
    theme: "wood_town",
    entryLevel: "port",
    links: [],
    levels: [
      {
        id: "port",
        name: "Port",
        elevation: 0,
        outline: "rect",
        bounds: { x: 0, y: 0, w: W, h: 30 },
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
            shape: { type: "rect", x: 0, y: 8, w: W, h: 22 },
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
            id: "hull",
            at: [Math.round(W / 2), mooredRow(body)],
            heading: 90,
            boardFrom: "left",
            body,
            parts: [{ id: "shell", make: "shell" }],
          },
        ],
      },
    ],
  };
}

const STOREYS: ObjectStoreyUse[][] = [
  ["hold"],
  ["berth", "gun_deck"],
  ["hold", "berth", "gun_deck"],
  ["hold", "gun_deck", "gun_deck", "berth"],
];
const BACKS: ObjectEnd[] = ["square", "round", "pointed"];

describe("hulls of storeys build and are walked, over generated bodies", () => {
  for (const length of [10, 12, 16, 20, 30, 40])
    for (const back of BACKS)
      it(`length ${length}, back ${back}: every beam, raised ends and storeys`, () => {
        const bad: string[] = [];
        for (const beam of [undefined, 8, 10])
          for (const raised of [[], ["back"], ["back", "front"]] as const)
            for (const uses of STOREYS) {
              const body: ComposedObject["body"] = {
                length,
                form: "deep",
                back,
                raised: [...raised],
                storeys: uses.map((use) => ({ use })),
                ...(beam !== undefined ? { beam } : {}),
              };
              const issues = validatePlan(harbour(body), rules).issues.filter(
                (i) =>
                  i.severity === "error" ||
                  ["unreachable", "area_sealed", "opening_blocked", "link_approach_blocked"].includes(i.code),
              );
              if (issues.length > 0)
                bad.push(
                  `${JSON.stringify({ beam, raised, uses })}: ${issues.map((i) => `${i.code} ${i.message}`).join(" | ")}`,
                );
            }
        expect(bad).toEqual([]);
      });

  it("each storey is a level a storey apart; a gun deck has a gun behind every port, its muzzle out", () => {
    const plan = harbour({
      length: 30,
      form: "deep",
      back: "round",
      storeys: [{ use: "hold" }, { use: "gun_deck" }, { use: "berth" }],
    });
    const ex = expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat);
    const levels = ex.plan.levels.filter((l) =>
      l.areas.some((a) => a.id.startsWith("hull~~") && !isSiteGround(a.id)),
    );
    const elevations = [...new Set(levels.map((l) => l.elevation))].sort((a, b) => a - b);
    // the hold, the gun deck at the quay, the berth, the main deck, the raised deck aft
    expect(elevations).toEqual([-2.5, 0, 2.5, 5, 7.5]);
    const built = ex.sites[0]?.built;
    const ports = (built?.parts ?? [])
      .flatMap((p) => p.pieces)
      .filter((q) => (q.piece.variant.name ?? "").includes("porthole cannon"));
    const guns = (built?.parts ?? []).find((p) => p.name === "guns below")?.pieces ?? [];
    expect(ports.length).toBeGreaterThan(4);
    expect(guns.length).toBe(ports.length);
    // (the built object faces +z: its sides are ±x) each gun stands inside its port, on the same side
    for (const g of guns) {
      const port = ports.find((p) => Math.abs(p.z - g.z) < 0.01 && Math.sign(p.x) === Math.sign(g.x));
      expect(port, `gun at ${g.x},${g.z}`).toBeDefined();
      expect(Math.abs(g.x)).toBeLessThan(Math.abs(port?.x ?? 0));
    }
  });

  it("refuses storeys the build does not honour, saying what to write", () => {
    const codes = (body: ComposedObject["body"]): string[] =>
      validatePlan(harbour(body), rules)
        .issues.filter((i) => i.severity === "error")
        .map((i) => i.path ?? "");
    expect(codes({ length: 20, form: "deep", storeys: [{ use: "gun_deck" }, { use: "hold" }] })).toEqual([
      "/levels/0/objects/0/body/storeys/0",
    ]);
    expect(codes({ length: 20, form: "flat", storeys: [{ use: "hold" }, { use: "berth" }] })).toEqual([
      "/levels/0/objects/0/body/storeys",
    ]);
    expect(codes({ length: 6, form: "open", storeys: [{ use: "hold" }] })).toEqual([
      "/levels/0/objects/0/body/storeys",
    ]);
  });

  it("a round or pointed back is the kit's bow turned aft: no transom tiles", () => {
    for (const back of ["round", "pointed"] as const) {
      const plan = harbour({ length: 30, form: "deep", back });
      const ex = expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat);
      const names = (ex.sites[0]?.built.parts ?? []).flatMap((p) =>
        p.pieces.map((q) => q.piece.variant.name ?? ""),
      );
      expect(
        names.filter((n) => n.includes("Stern")),
        back,
      ).toEqual([]);
      expect(names.filter((n) => n.includes("front L_Bow")).length, back).toBe(2);
    }
  });
});
