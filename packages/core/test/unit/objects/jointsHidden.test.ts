/**
 * A joint piece's extra depth stands only where the thing's own pieces hide it (review of PR 39 at 56891ed, item 2): the
 * object stage once called hidden anything up to a tile under a declared floor near its outline (a guessed slab), so a
 * straight strip laid at a rounded end stood out of the wall under a 0.5-thick deck into the room below. Now where it is
 * hidden is read from the pieces' measured solid: on a body with rounded ends over three storeys, no piece the closer
 * lays stands in a declared room's air.
 */
import { describe, expect, it } from "vitest";
import { drawnBox, poseOf } from "../../../src/arrange/jointsShape";
import { inPolygon } from "../../../src/arrange/scatter";
import { buildObject, composed, composedParamsOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { loadPlan } from "../../fixtures";

describe("a joint piece's hidden depth", () => {
  it("lays nothing in the room air under a deck at a body's rounded ends", () => {
    const plan = loadPlan("round-ends-mooring-v1", { generator: 8 });
    const kit = createKit(createPlanRoles(loadPalettes(), 8), plan.theme);
    const objects = plan.levels.flatMap((l) => l.objects ?? []);
    expect(objects.length).toBeGreaterThan(0);
    for (const o of objects) {
      const params = composedParamsOf(o, `${String(plan.seed)}:${o.id}`);
      const built = buildObject(composed, params, kit);
      const draft = composed.build(params, kit, built.lod);
      const drafted = new Map(draft.parts.map((p) => [p.name, p.pieces.length]));
      // the pieces the closer laid: each part's pieces past those its maker drafted
      const laid = built.parts.flatMap((p) => p.pieces.slice(drafted.get(p.name) ?? p.pieces.length));
      const inAir: string[] = [];
      for (const q of laid) {
        const b = drawnBox(poseOf(q));
        for (const s of built.spaces) {
          // (its heights within the room's, beyond the touch)
          if (Math.min(b.max[1], s.ceilingY) - Math.max(b.min[1], s.floorY) <= 0.05) continue;
          for (let x = b.min[0] + 0.05; x <= b.max[0] - 0.05; x += 0.1)
            for (let z = b.min[2] + 0.05; z <= b.max[2] - 0.05; z += 0.1)
              if (inPolygon(s.polygon, x, z))
                inAir.push(`${q.piece.variant.wanted} in ${s.id} at ${x.toFixed(2)},${z.toFixed(2)}`);
        }
      }
      expect(inAir).toEqual([]);
    }
  });
});
