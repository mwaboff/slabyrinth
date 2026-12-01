/**
 * A line's ends are where the text says (review of PR 13, items 1 and 4):
 * - a line fixed to another part ends on a piece of that part, for every maker that can be anchored and every anchor
 *   name it takes: its anchor points are read from what that part's own maker built (makers/line.ts `lineEnd`), never
 *   from a copy of its numbers (the stay to a planked bowsprit ended in mid-air);
 * - a stated point on the object stands over the deck actually there (a raised end's), one off the object over the
 *   floor of the level it stands at (a quay beside a moored hull): height 0 rests on it.
 */
import { describe, expect, it } from "vitest";
import { placedBox } from "../../../src/arrange/piece";
import type { ObjectBody, ObjectLineEnd, ObjectPart } from "../../../src/contracts/plan";
import { composedDraft, composedParamsOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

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
});
