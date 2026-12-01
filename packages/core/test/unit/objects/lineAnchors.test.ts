/**
 * A line's ends are where the text says (review of PR 13, items 1 and 4):
 * - a line fixed to another part ends on a piece of that part, for every maker that can be anchored and every anchor
 *   name it takes: its anchor points are read from what that part's own maker built (makers/line.ts `lineEnd`), never
 *   from a copy of its numbers (the stay to a planked bowsprit ended in mid-air);
 * - a stated point on the object stands over the deck actually there (a raised end's), one off the object over the map
 *   surface actually there where the object is placed (a quay of its own height beside a moored raft or hull, the
 *   water), else the floor of the level it stands at: height 0 rests on it. (The case before asked only a point off
 *   the front of a flush hull, which the level's floor and the deck on the rim answer alike.)
 */
import { describe, expect, it } from "vitest";
import { planPointOf } from "../../../src/arrange";
import { placedBox } from "../../../src/arrange/piece";
import type { MapPlan, ObjectBody, ObjectLineEnd, ObjectPart } from "../../../src/contracts/plan";
import { composedDraft, composedParamsOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { expandObjectSites } from "../../../src/resolve/objectSite";
import { planObjectSpecs } from "../../../src/resolve/objects";

const kit = createKit(createPlanRoles(loadPalettes(), 7), "wood_town");
const draft = (body: ObjectBody, parts: ObjectPart[]) =>
  composedDraft(
    composedParamsOf(
      { id: "o", at: [0, 0], heading: 0, body, parts: [{ id: "hull", make: "shell" }, ...parts] },
      "s",
    ),
    kit,
    2,
  );
const BODY: ObjectBody = { length: 24, form: "deep", beam: 6, raised: [] };
const TO: ObjectLineEnd = { along: 0.5, across: 0, height: 1 };

describe("a line fixed to a part ends on a piece of that part", () => {
  const cases: Array<[ObjectPart, Array<"foot" | "mid" | "top" | "end">]> = [
    [{ id: "t", make: "mast", at: { along: 0.6 }, size: { height: 12 } }, ["foot", "mid", "top", "end"]],
    [{ id: "t", make: "mast", at: { along: 0.6 }, size: { height: 6 } }, ["foot", "mid", "top", "end"]],
    [{ id: "t", make: "pole", at: { along: 0.8, across: 1 }, size: { height: 3 } }, ["foot", "mid", "top"]],
    [{ id: "t", make: "spar" }, ["foot", "end"]],
  ];
  for (const [target, wheres] of cases)
    for (const where of wheres)
      it(`${target.make}${target.size?.height ? ` ${String(target.size.height)} tall` : ""}: ${where}`, () => {
        const d = draft(BODY, [target, { id: "l", make: "line", from: { on: "t", where }, to: TO }]);
        const a = d.anchors?.get("l")?.[0];
        expect(a, JSON.stringify(d.unbuilt)).toBeDefined();
        if (!a) return;
        const boxes = d.parts
          .filter((p) => p.body !== true && p.name !== "l")
          .flatMap((p) => p.pieces.map(placedBox));
        const near = Math.min(
          ...boxes.map((b) =>
            Math.hypot(
              Math.max(0, b.min.x - a.x, a.x - b.max.x),
              Math.max(0, b.min.y - a.y, a.y - b.max.y),
              Math.max(0, b.min.z - a.z, a.z - b.max.z),
            ),
          ),
        );
        expect(near).toBeLessThan(0.3);
      });

  it("a mast with no yard across it says so for its end, and the text's other anchors", () => {
    const d = draft(BODY, [
      { id: "t", make: "mast", at: { along: 0.6 }, size: { height: 10 }, opts: { rig: "fore_and_aft" } },
      { id: "l", make: "line", from: { on: "t", where: "end" }, to: TO },
    ]);
    expect(d.unbuilt?.find((u) => u.part === "l")?.why).toMatch(/has no yard across it .*top, mid or foot/);
  });
});

describe("a stated point stands over what is under it", () => {
  it("on a raised end: over its deck; off the object: on the floor beside it", () => {
    const d = draft({ length: 24, form: "deep", beam: 6, raised: ["back"] }, [
      { id: "l", make: "line", from: { along: 0.05, height: 0 }, to: { along: 1.4, height: 0 } },
    ]);
    const [a, b] = d.anchors?.get("l") ?? [];
    const raised = d.surfaces.find((s) => s.id === "quarterdeck");
    const main = d.surfaces.find((s) => s.id === "deck");
    expect(raised && a ? a.y : NaN).toBeCloseTo(raised?.y ?? NaN, 6);
    // (no rooms aboard: the deck on the hull's rim is the main deck, at the level's floor)
    expect(main && b ? b.y : NaN).toBeCloseTo(main?.y ?? NaN, 6);
  });

  it("past a raised end: on the floor beside it, never at the raised deck's height", () => {
    const d = draft({ length: 24, form: "deep", beam: 6, raised: ["back", "front"] }, [
      { id: "l", make: "line", from: { along: -0.15, height: 0 }, to: { along: 1.15, height: 0 } },
    ]);
    const main = d.surfaces.find((s) => s.id === "deck");
    for (const p of d.anchors?.get("l") ?? []) expect(p.y).toBeCloseTo(main?.y ?? NaN, 6);
    expect(d.anchors?.get("l")?.length).toBe(2);
  });

  it("off the object, placed in a map: on the quay, at its own height, or on the water", () => {
    for (const quayHeight of [1, -0.5])
      for (const form of ["raft", "deep"] as const) {
        const plan = harbour(quayHeight, form);
        const ex = expandObjectSites(plan, planObjectSpecs(plan), loadPalettes());
        const site = ex.sites[0];
        expect(site).toBeDefined();
        if (!site) continue;
        // (a line each side: one end over the quay to the north, one over the water to the south)
        const off = ["moor_left", "moor_right"].flatMap(
          (id) => site.built.anchors?.get(id)?.slice(1, 2) ?? [],
        );
        expect(off.length).toBe(2);
        const surface = off.map((p) => {
          const c = planPointOf(site.anchor.at, site.anchor.turn, p.x, p.z);
          return { y: site.anchor.base + p.y, quay: c[1] < 8 };
        });
        const quay = surface.find((s) => s.quay);
        const sea = surface.find((s) => !s.quay);
        // (the quay's floor top: its height over the level's floor and the floor's half tile; the water at the plane)
        expect(quay?.y, `${form} at quay ${String(quayHeight)}`).toBeCloseTo(quayHeight + 0.5, 6);
        expect(sea?.y, `${form} at quay ${String(quayHeight)}`).toBeCloseTo(site.waterline, 6);
      }
  });
});

/** A quay along the north edge at `quayHeight` over the level's floor, the sea south of it, a body moored in it. */
function harbour(quayHeight: number, form: "raft" | "deep"): MapPlan {
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "moor",
    title: "moor",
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
        bounds: { x: 0, y: 0, w: 60, h: 40 },
        base: { type: "ground", material: "dirt" },
        areas: [
          {
            id: "quay",
            kind: "courtyard",
            name: "Quay",
            shape: { type: "rect", x: 0, y: 0, w: 60, h: 8 },
            floor: "flagstone",
            walls: "none",
            floorHeight: quayHeight,
          },
          {
            id: "sea",
            kind: "courtyard",
            name: "Sea",
            shape: { type: "rect", x: 0, y: 8, w: 60, h: 32 },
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
            id: "boat",
            at: [30, form === "raft" ? 12 : 16],
            heading: 90,
            body:
              form === "raft"
                ? { length: 8, form: "raft", beam: 4 }
                : { length: 20, form: "deep", raised: [] },
            parts: [
              { id: "hull", make: "shell" },
              ...(["left", "right"] as const).map((side): ObjectPart => ({
                id: `moor_${side}`,
                make: "line",
                from: { along: 0.5, across: 0, height: 1 },
                // (a hull is moored off the quay: it stands a few cells south of where it was asked)
                to: { along: 0.5, across: form === "raft" ? 7 : 16, height: 0 },
                opts: { side },
              })),
            ],
          },
        ],
      },
    ],
  };
}
