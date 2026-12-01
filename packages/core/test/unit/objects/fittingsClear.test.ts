/**
 * A fitting keeps clear of other parts' feet (slice 2, class B), swept over generated open bodies: wherever a mast is
 * stepped, no seat runs through its foot.
 */
import { describe, expect, it } from "vitest";
import { placedBox } from "../../../src/arrange/piece";
import type { ComposedObject } from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

const kit = createKit(createPlanRoles(loadPalettes(), 7), "wood_town");

describe("seats keep clear of a mast's foot", () => {
  for (const length of [5, 6, 8, 10])
    it(`an open body ${length} long, its mast anywhere along it`, () => {
      const hits: string[] = [];
      for (let k = 1; k < 20; k++) {
        const along = k / 20;
        const o: ComposedObject = {
          id: "b",
          at: [0, 0],
          heading: 0,
          body: { length, form: "open" },
          parts: [
            { id: "hull", make: "shell" },
            { id: "m", make: "mast", at: { along }, size: { height: 6 } },
            { id: "seats", make: "fitting", opts: { fitting: "thwarts" } },
          ],
        };
        const built = buildObject(composed, composedParamsOf(o, "s"), kit);
        const mast = built.parts
          .filter((p) => p.name.startsWith("mast") && p.slot === "top")
          .flatMap((p) => p.pieces);
        const seats = built.parts.find((p) => p.name === "thwarts")?.pieces ?? [];
        for (const s of seats)
          for (const m of mast) {
            const a = placedBox(s);
            const b = placedBox(m);
            const overlap =
              a.min.x < b.max.x &&
              b.min.x < a.max.x &&
              a.min.z < b.max.z &&
              b.min.z < a.max.z &&
              a.min.y < b.max.y &&
              b.min.y < a.max.y;
            if (overlap)
              hits.push(
                `along ${along}: ${m.piece.variant.name ?? ""} ${JSON.stringify(b)} / ${JSON.stringify(a)}`,
              );
          }
      }
      expect([...new Set(hits)]).toEqual([]);
    });
});
