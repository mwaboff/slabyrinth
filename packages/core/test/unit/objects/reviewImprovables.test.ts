/**
 * The review's improvables folded in after unit 4: a planked gun deck's ports run along its whole curved side, not
 * only the full-width middle; a hint that matches no piece but names a word of the object's own says so.
 */
import { describe, expect, it } from "vitest";
import type { ComposedObject, ObjectBody, ObjectPart } from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

const kit = createKit(createPlanRoles(loadPalettes(), 7), "wood_town");
const obj = (body: ObjectBody, parts: ObjectPart[] = []): ComposedObject => ({
  id: "o",
  at: [0, 0],
  heading: 0,
  body,
  parts: [{ id: "hull", make: "shell" }, ...parts],
});
const build = (o: ComposedObject) => buildObject(composed, composedParamsOf(o, "s"), kit);

describe("the review's improvables", () => {
  it("a 22-long planked gun deck carries a port every 3 along most of its side, following its curve", () => {
    const b = build(
      obj({ length: 22, form: "deep", beam: 6, storeys: [{ use: "hold" }, { use: "gun_deck" }] }),
    );
    const guns = b.parts.find((p) => p.name === "gun deck guns")?.pieces ?? [];
    const left = guns.filter((g) => g.x < 0);
    // (stations run along z in the built frame) from well aft to well forward of the middle
    const zs = left.map((g) => g.z);
    expect(left.length).toBeGreaterThanOrEqual(5);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(0.5 * 22);
    // each gun follows the side: those near the ends stand further in than those amidships
    const byEnd = [...left].sort((p, q) => Math.abs(q.z) - Math.abs(p.z));
    expect(Math.abs((byEnd[0] as { x: number }).x)).toBeLessThan(
      Math.abs((byEnd[byEnd.length - 1] as { x: number }).x),
    );
  });

  it("free words that match no piece but name a fitting of the object's own say to write that fitting", () => {
    const b = build(
      obj({ length: 8, form: "open" }, [
        { id: "s", make: "fitting", at: { along: 0.5 }, opts: { hint: "thwarts" } },
      ]),
    );
    expect(b.unbuilt.find((u) => u.part === "s")?.why).toMatch(
      /"thwarts" is a fitting of its own: write opts\.fitting/,
    );
  });
});
