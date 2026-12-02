/**
 * What stands on a deck stands on the deck at its station (review of PR 11, item 4): no part of a composed object passes
 * through a deck it does not stand on. Swept over the stations of a body with raised decks at both ends, for every
 * kind of thing that stands on a deck (a mast, a pole, a fitting by hint, an open house). Before, a pole under a raised
 * deck rose through the cabin and the deck over it.
 */
import { describe, expect, it } from "vitest";
import { placedBox, type XZ } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectPart } from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

const kit = createKit(createPlanRoles(loadPalettes(), 7), "wood_town");

function inside(poly: readonly XZ[], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i] as XZ;
    const [xj, zj] = poly[j] as XZ;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

const THINGS: Array<[string, (along: number) => ObjectPart]> = [
  ["a mast", (along) => ({ id: "t", make: "mast", at: { along }, size: { height: 8 } })],
  ["a pole", (along) => ({ id: "t", make: "pole", at: { along }, size: { height: 5 } })],
  ["a fitting by hint", (along) => ({ id: "t", make: "fitting", at: { along }, opts: { hint: "barrel" } })],
  [
    "an open house",
    (along) => ({
      id: "t",
      make: "house",
      at: { along },
      size: { length: 2, width: 2, height: 2 },
      opts: { walls: "open" },
    }),
  ],
];

describe("nothing passes through a deck it does not stand on", () => {
  for (const [what, make] of THINGS)
    for (const length of [16, 24])
      it(`${what} anywhere along a ${length}-long body with raised decks at both ends`, () => {
        const bad: string[] = [];
        for (let k = 1; k < 20; k++) {
          const along = k / 20;
          const o: ComposedObject = {
            id: "o",
            at: [0, 0],
            heading: 0,
            body: { length, form: "deep", beam: 5.5, raised: ["back", "front"] },
            parts: [{ id: "hull", make: "shell" }, make(along)],
          };
          const b = buildObject(composed, composedParamsOf(o, "s"), kit);
          const decks = b.surfaces;
          const mine = b.parts.filter(
            (p) => p.name === "t" || p.name === "pole t" || p.name.startsWith("mast 1"),
          );
          for (const q of mine.flatMap((p) => p.pieces)) {
            const bx = placedBox(q);
            const cx = (bx.min.x + bx.max.x) / 2;
            const cz = (bx.min.z + bx.max.z) / 2;
            for (const s of decks)
              if (s.y > bx.min.y + 0.15 && s.y < bx.max.y - 0.15 && inside(s.polygon, cx, cz))
                bad.push(
                  `along ${along}: ${q.piece.variant.name ?? "?"} ${bx.min.y.toFixed(2)}..${bx.max.y.toFixed(2)} through ${s.id} at ${s.y}`,
                );
          }
        }
        expect(bad.slice(0, 4), `${bad.length} pieces through a deck`).toEqual([]);
      });
});
