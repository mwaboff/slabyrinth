/**
 * Small boats (slice 2, unit 4): an open body 3 to 8 long reads as a boat from every side: its ends shaped, thwarts
 * across it, nothing of its frame standing proud of its gunwale, and a piece count that grows with its size, not one
 * of a ship's. It floats on whole water (resolve tests: hullCutAndBed), and works carried aboard a larger vessel, on
 * deck or slung over the side.
 */
import { describe, expect, it } from "vitest";
import { placedBox } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectBody, ObjectPart } from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { objectProblems } from "../../../src/plan/composedObjects";

const kit = createKit(createPlanRoles(loadPalettes(), 7), "wood_town");
const obj = (body: ObjectBody, parts: ObjectPart[] = []): ComposedObject => ({
  id: "o",
  at: [0, 0],
  heading: 0,
  body,
  parts: [{ id: "hull", make: "shell" }, ...parts],
});
const build = (o: ComposedObject) => buildObject(composed, composedParamsOf(o, "s"), kit);
const count = (b: ReturnType<typeof build>): number => b.parts.reduce((n, p) => n + p.pieces.length, 0);

describe("an open boat 3 to 8 long", () => {
  for (const length of [3, 4, 5, 6, 7, 8])
    it(`${length} long: nothing proud of its gunwale, thwarts across it, a count fit for its size`, () => {
      const b = build(
        obj({ length, form: "open" }, [{ id: "seats", make: "fitting", opts: { fitting: "thwarts" } }]),
      );
      const top = (name: string): number =>
        Math.max(
          ...b.parts.filter((p) => p.name === name).flatMap((p) => p.pieces.map((q) => placedBox(q).max.y)),
        );
      const gunwale = Math.max(top("hull"), top("cap rail"));
      for (const name of ["joint plugs", "stem", "sternpost"])
        if (b.parts.some((p) => p.name === name && p.pieces.length > 0))
          expect(top(name), `${name} of a ${length}-long boat`).toBeLessThanOrEqual(gunwale + 0.45);
      // thwarts across it, or (a boat too narrow for a seat piece) a note that says so
      expect(
        b.parts.some((p) => p.name === "thwarts" && p.pieces.length > 0) ||
          b.unbuilt.some((u) => u.part === "seats"),
      ).toBe(true);
      expect(count(b)).toBeLessThanOrEqual(25 * length + 10);
    });
});

describe("a boat carried aboard", () => {
  it("on deck in a deep body's waist, or slung outside the rail on the side asked", () => {
    const ship = (place?: "on" | "outside"): ReturnType<typeof build> =>
      build(
        obj({ length: 24, form: "deep", beam: 6, raised: [] }, [
          { id: "b", make: "fitting", opts: { fitting: "boat", ...(place ? { place } : {}) } },
        ]),
      );
    const boat = (b: ReturnType<typeof build>) =>
      b.parts
        .filter((p) => p.name.startsWith("ship's boat"))
        .flatMap((p) => p.pieces.map((q) => placedBox(q)));
    const onDeck = boat(ship());
    expect(onDeck.length).toBeGreaterThan(0);
    const slung = boat(ship("outside"));
    expect(slung.length).toBeGreaterThan(0);
    // (the left side is -x in the built frame) slung outboard of the hull's side, off the deck
    const hullX = Math.min(
      ...ship("outside")
        .parts.filter((p) => p.name === "hull")
        .flatMap((p) => p.pieces.map((q) => placedBox(q).min.x)),
    );
    expect(Math.max(...slung.map((q) => q.max.x))).toBeLessThan(hullX + 0.6);
    expect(
      objectProblems(
        obj({ length: 24, form: "deep" }, [
          { id: "c", make: "fitting", opts: { fitting: "helm", place: "outside" } },
        ]),
      ).length,
    ).toBeGreaterThan(0);
  });
});
