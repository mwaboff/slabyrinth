/**
 * Every planked hull is closed all round (review of PR 11, item 1): for the whole cross of forms, fronts and backs, the
 * outline walked at every height from the keel to the side's top is covered by a piece of the hull at each stretch.
 * Before, a square front was an open hole (the planking across an end was laid at the stern only).
 */
import { describe, expect, it } from "vitest";
import { placedBox, type Placed } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectEnd, ObjectForm } from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit } from "../../../src/objects";
import { bodyFrame, shellTop, sideAt } from "../../../src/objects/body";
import { bodySpecOf } from "../../../src/objects/composed";
import { closedOutline } from "../../../src/objects/outline";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

const kit = createKit(createPlanRoles(loadPalettes(), 7), "wood_town");
const ENDS: ObjectEnd[] = ["square", "round", "pointed"];
const FORMS: ObjectForm[] = ["open", "flat", "deep"];

/** The stretches of the outline at height y (frame) no hull piece covers. */
function gaps(o: ComposedObject): string[] {
  const params = composedParamsOf(o, "s");
  const d = bodyFrame(bodySpecOf(params), kit);
  const built = buildObject(composed, params, kit);
  const shell = built.parts
    .filter(
      (p) =>
        ["hull", "joint plugs", "cap rail", "stem", "sternpost", "weed"].includes(p.name) ||
        p.slot === "mass",
    )
    .flatMap((p) => p.pieces);
  const boxes = shell.map((q: Placed) => placedBox(q));
  const out: string[] = [];
  for (let y = -d.draft + 0.1; y < d.deck - 0.1; y += 0.25) {
    const ring = closedOutline(sideAt(d, y));
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i] as [number, number];
      const [bx, bz] = ring[(i + 1) % ring.length] as [number, number];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
      for (let k = 0; k < n; k++) {
        const fx = ax + ((bx - ax) * (k + 0.5)) / n;
        const fz = az + ((bz - az) * (k + 0.5)) / n;
        if (y > shellTop(d, fx) - 0.05) continue;
        // the built frame: the stations on +z, the left side on -x
        const [px, pz] = [-fz, fx];
        const e = 0.15;
        const hit = boxes.some(
          (b) =>
            px >= b.min.x - e &&
            px <= b.max.x + e &&
            pz >= b.min.z - e &&
            pz <= b.max.z + e &&
            y >= b.min.y - e &&
            y <= b.max.y + e,
        );
        if (!hit) out.push(`(${fx.toFixed(2)}, ${fz.toFixed(2)}) at y ${y.toFixed(2)}`);
      }
    }
  }
  return out;
}

describe("a planked hull is closed all round", () => {
  for (const form of FORMS)
    for (const front of ENDS)
      for (const back of ENDS)
        it(`${form}, front ${front}, back ${back}`, () => {
          const g = gaps({
            id: "o",
            at: [0, 0],
            heading: 0,
            // a stated beam off the kit's: the planked hull
            body: {
              length: form === "open" ? 7 : 15,
              form,
              front,
              back,
              beam: form === "open" ? 2.6 : 5,
              raised: [],
            },
            parts: [{ id: "hull", make: "shell" }],
          });
          expect(g.slice(0, 5), `${g.length} uncovered`).toEqual([]);
        });
});
