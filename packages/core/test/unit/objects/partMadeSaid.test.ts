/**
 * What a part by free words became is said where the part is (review of PR 11, items 5 and 8): on its object's PARTS
 * line of the outline (with the body's stated fields on the OBJECT line), not counted in the checks line's notes; and
 * the hint of each kind names only what that kind takes.
 */
import { describe, expect, it } from "vitest";
import { summariseInfo } from "../../../src/agent/checks";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { outlineView } from "../../../src/text/outline";
import { loadPlan } from "../../fixtures";

const cat = loadPalettes();

describe("what a part by free words became", () => {
  it("is on its PARTS line, not in the checks line's notes", () => {
    const plan = loadPlan("reed-ferry-crossing-v1");
    const r = resolvePlan(plan, cat);
    const text = outlineView(plan, r);
    expect(text).toMatch(/cart:fitting along=0\.5.* -> became "Wooden Cart"/);
    expect(text).toMatch(/stall:house .*-> became a walled house 2\.5 x 3, roofed/);
    const made = r.issues.filter((i) => i.code === "object_part_made");
    expect(made.length).toBeGreaterThan(0);
    expect(summariseInfo(made)).toBe("");
  });

  it("the OBJECT line carries the body's stated fields", () => {
    const plan = loadPlan("reed-ferry-crossing-v1");
    const lv = plan.levels[0];
    const barge = lv?.objects?.[0];
    if (barge) barge.body = { ...barge.body, front: "round", freeboard: 0.75, sheer: 0.5 };
    expect(outlineView(plan, null)).toMatch(/OBJECT barge .* front=round freeboard=0\.75 sheer=0\.5/);
  });

  it("each kind's hint names only what that kind takes", () => {
    const r = resolvePlan(loadPlan("reed-ferry-crossing-v1"), cat);
    const hint = (part: string): string =>
      r.issues.find((i) => i.code === "object_part_made" && i.message.includes(`part "${part}"`))?.hint ?? "";
    expect(hint("stall")).not.toMatch(/opts\.hint/);
    expect(hint("cart")).not.toMatch(/size/);
    expect(hint("rails")).toMatch(/opts\.side/);
  });
});
