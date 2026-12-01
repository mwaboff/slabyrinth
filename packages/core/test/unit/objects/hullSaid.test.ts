/**
 * A decked body says which hull it was built as (generator 7, `hullSaid`): the ship kit's grid hull, or planked on
 * 15° facets with why not the kit and what would build it. An unstated beam used to choose silently.
 */
import { describe, expect, it } from "vitest";
import type { ComposedObject, ObjectBody } from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

const said = (body: ObjectBody, generator = 7): string | undefined => {
  const kit = createKit(createPlanRoles(loadPalettes(), generator), "wood_town");
  const o: ComposedObject = { id: "o", at: [0, 0], heading: 0, body, parts: [{ id: "hull", make: "shell" }] };
  return buildObject(composed, composedParamsOf(o, "s"), kit).made.get("hull");
};

describe("a decked body says which hull it was built as", () => {
  it("the ship kit's hull, on its grid", () => {
    expect(said({ length: 28, form: "deep" })).toMatch(/^the ship kit's hull, 8 wide and 28 long/);
  });
  it("planked, with why not the kit and what would build it", () => {
    expect(said({ length: 28, form: "deep", beam: 7 })).toMatch(
      /^planked on 15° facets, 7 wide: not the ship kit's hull, since the kit's hull is 8 or 10 wide, not 7; for the kit's, leave the beam unstated or write 8 or 10/,
    );
    expect(said({ length: 27, form: "deep" })).toMatch(/its grid builds lengths like 2[68], not 27/);
    expect(said({ length: 12, form: "flat" })).toMatch(/narrower than the kit's 8/);
  });
  it("an open boat or a raft says nothing of it; generator 6 neither", () => {
    expect(said({ length: 6, form: "open" })).toBeUndefined();
    expect(said({ length: 28, form: "deep" }, 6)).toBeUndefined();
  });
});
