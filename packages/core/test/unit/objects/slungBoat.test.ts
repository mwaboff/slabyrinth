/**
 * A part carried outboard clears the body's shell (objects/body.ts `shellReach`): a ship's boat slung over the side
 * hangs clear of the hull, its rails and its rubbing strake along its whole length, on davits that stand on the deck
 * (the owner's renders of slice 3: the boat pressed into the bulwark, planks splaying). Swept over decked forms, beams
 * (unstated, planked, the kit's 8 and 10), lengths and both sides.
 */
import { describe, expect, it } from "vitest";
import { placedBox, type LocalBox } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectBody } from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

const kit = createKit(createPlanRoles(loadPalettes(), 7), "wood_town");
const BOAT = ["ship's boat"];
const DAVITS = ["davits", "davit arms", "davit falls"];

const overlap = (a: LocalBox, b: LocalBox): number =>
  Math.max(0, Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x)) *
  Math.max(0, Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y)) *
  Math.max(0, Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z));

describe("a boat slung over the side clears the shell", () => {
  const bodies: ObjectBody[] = [];
  for (const length of [18, 24, 30])
    for (const beam of [undefined, 5, 7, 8, 10]) {
      bodies.push({ length, form: "deep", raised: [], ...(beam !== undefined ? { beam } : {}) });
      if (beam === undefined || beam <= 7)
        bodies.push({ length, form: "flat", ...(beam !== undefined ? { beam } : {}) });
    }
  for (const body of bodies)
    for (const side of ["left", "right"] as const)
      it(`${body.form} ${String(body.length)} long, beam ${String(body.beam ?? "unstated")}, ${side}`, () => {
        const o: ComposedObject = {
          id: "o",
          at: [0, 0],
          heading: 0,
          body,
          parts: [
            { id: "hull", make: "shell" },
            { id: "b", make: "fitting", opts: { fitting: "boat", place: "outside", side } },
          ],
        };
        const b = buildObject(composed, composedParamsOf(o, "s"), kit);
        const boat = b.parts.filter((p) => BOAT.includes(p.name)).flatMap((p) => p.pieces.map(placedBox));
        if (boat.length === 0) {
          expect(b.unbuilt.some((u) => u.part === "b")).toBe(true);
          return;
        }
        const shell = b.parts
          .filter((p) => !BOAT.includes(p.name) && !DAVITS.includes(p.name))
          .flatMap((p) => p.pieces.map((q) => ({ name: p.name, box: placedBox(q) })));
        const clash = shell.filter((s) => boat.some((q) => overlap(q, s.box) > 1e-4)).map((s) => s.name);
        expect([...new Set(clash)]).toEqual([]);
        // davits stand on the deck (their feet at a deck's top, over the deck's outline)
        const posts = b.parts.find((p) => p.name === "davits")?.pieces ?? [];
        expect(posts.length).toBeGreaterThan(0);
        const feet = posts.filter((q) => b.surfaces.some((sf) => Math.abs(sf.y - q.y) < 1e-6));
        expect(feet.length).toBeGreaterThanOrEqual(2);
      });
});
