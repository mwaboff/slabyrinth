/**
 * A line's ends are where the text says (review of PR 13, items 1 and 4):
 * - a line fixed to another part ends on a piece of that part, for every maker that can be anchored and every anchor
 *   name it takes: its anchor points are read from what that part's own maker built (makers/line.ts `lineEnd`), never
 *   from a copy of its numbers (the stay to a planked bowsprit ended in mid-air);
 * - a stated point on the object stands over the deck actually there (a raised end's), one off the object on the top a
 *   figure or a rope would meet there where the object is placed: a quay of its own height, the dry ground, else the
 *   water's plane, never the bed under the water, on both ways a plan lays water (test/fixtures/waterLayouts.ts: water
 *   painted on the level, or open air over a bed level, where the end once dropped to the bed and every mooring line
 *   "climbed" 31-54°); else the floor of the level it stands at. Height 0 rests on it.
 */
import { describe, expect, it } from "vitest";
import { planPointOf } from "../../../src/arrange";
import { placedBox } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectBody, ObjectLineEnd, ObjectPart } from "../../../src/contracts/plan";
import { composedDraft, composedParamsOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { expandObjectSites } from "../../../src/resolve/objectSite";
import { planObjectSpecs } from "../../../src/resolve/objects";
import { SCENE_LAND_EDGE, SCENE_QUAY_EDGE, WATER_LAYOUTS, waterScene } from "../../fixtures/waterLayouts";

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

  /** A raft or a hull, bows east, with a line to a point over the quay (north), the water (south) and the shore (west). */
  const moored = (form: "raft" | "deep"): ComposedObject => {
    const raft = form === "raft";
    const to = (id: string, end: ObjectLineEnd, side?: "right"): ObjectPart => ({
      id,
      make: "line",
      from: { along: 0.5, across: 0, height: 1 },
      to: end,
      ...(side ? { opts: { side } } : {}),
    });
    return {
      id: "boat",
      at: raft ? [16, 14] : [30, 22],
      heading: 90,
      body: raft ? { length: 8, form: "raft", beam: 4 } : { length: 20, form: "deep", raised: [] },
      parts: [
        { id: "hull", make: "shell" },
        // (a hull at sea stands where the site puts it, a few cells off where it was asked)
        to("to_quay", { along: 0.5, across: raft ? 8 : 22, height: 0 }),
        to("to_water", { along: 0.5, across: 8, height: 0 }, "right"),
        to("to_land", { along: raft ? -1 : -0.9, across: 0, height: 0 }),
      ],
    };
  };

  for (const layout of WATER_LAYOUTS)
    it(`off the object, placed in a map (${layout}): on the quay at its own height, the shore, or the water, never the bed`, () => {
      for (const quayHeight of [1, -0.5])
        for (const form of ["raft", "deep"] as const) {
          const plan = waterScene(layout, [moored(form)], { quayHeight });
          const site = expandObjectSites(plan, planObjectSpecs(plan), loadPalettes()).sites[0];
          expect(site).toBeDefined();
          if (!site) continue;
          const say = `${layout}, ${form}, quay at ${String(quayHeight)}`;
          const where = (id: string): { y: number; cell: readonly [number, number] } => {
            const p = site.built.anchors?.get(id)?.[1];
            expect(p, `${say}: ${id}`).toBeDefined();
            const c = planPointOf(site.anchor.at, site.anchor.turn, p?.x ?? NaN, p?.z ?? NaN);
            return { y: site.anchor.base + (p?.y ?? NaN), cell: [Math.floor(c[0]), Math.floor(c[1])] };
          };
          const quay = where("to_quay");
          const water = where("to_water");
          const land = where("to_land");
          expect(quay.cell[1], say).toBeLessThanOrEqual(SCENE_QUAY_EDGE);
          expect(land.cell[0], say).toBeLessThanOrEqual(SCENE_LAND_EDGE);
          expect(water.cell[0] > SCENE_LAND_EDGE && water.cell[1] > SCENE_QUAY_EDGE, say).toBe(true);
          // (a floor's top: its height over the level's floor and the floor's half tile; the water at the plane)
          expect(quay.y, say).toBeCloseTo(Math.max(quayHeight + 0.5, site.waterline), 6);
          expect(land.y, say).toBeCloseTo(0.5, 6);
          expect(water.y, say).toBeCloseTo(site.waterline, 6);
          // a refusal says, in the plan's words, the run as written and what each end landed on
          for (const [id, what] of [
            // (a quay lower than the water's plane is under water)
            ["to_quay", quayHeight + 0.5 > site.waterline ? 'area "quay"' : "the water"],
            ["to_water", "the water"],
            ["to_land", 'area "land"'],
          ] as const) {
            const why = site.built.unbuilt.find((u) => u.part === id)?.why;
            if (why !== undefined)
              expect(why, `${say}: ${id}`).toMatch(
                new RegExp(
                  `as written it runs from along 0\\.5, across 0, 1 over the deck to along .*, 0 over ${what}, [\\d.]+ up over [\\d.]+ across \\(\\d+°\\)`,
                ),
              );
          }
        }
    });
});
