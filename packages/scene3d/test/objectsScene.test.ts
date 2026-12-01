/**
 * Composed objects in the scene (slice 2, class B), over generated bodies, never a named vessel: no piece of an object
 * floats above what carries it by more than the floating check's tolerance, and no piece of one part runs into
 * another part's solid. Box meshes (the pieces' real sizes): the checks' rules hold for any mesh.
 */
import { loadPalettes, type ComposedObject, type MapPlan } from "@slabyrinth/core";
import { describe, expect, it } from "vitest";
import { boxMeshSource, pieceLookup, planFacts, runChecks, sceneFromBuild } from "../src/index";
import { buildPlan } from "./helpers";

function harbour(objects: ComposedObject[]): MapPlan {
  const W = 70;
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "objects-scene",
    title: "objects",
    kind: "town",
    seed: 3,
    theme: "wood_town",
    entryLevel: "port",
    links: [],
    levels: [
      {
        id: "port",
        name: "Port",
        elevation: 0,
        outline: "rect",
        bounds: { x: 0, y: 0, w: W, h: 34 },
        base: { type: "ground", material: "dirt" },
        areas: [
          {
            id: "quay",
            kind: "courtyard",
            name: "Quay",
            shape: { type: "rect", x: 0, y: 0, w: W, h: 8 },
            floor: "flagstone",
            walls: "none",
          },
          {
            id: "sea",
            kind: "courtyard",
            name: "Sea",
            shape: { type: "rect", x: 0, y: 8, w: W, h: 26 },
            floor: "water_deep",
            walls: "none",
            floorHeight: -1.5,
          },
        ],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
        objects,
      },
    ],
  };
}

const ship = (
  length: number,
  form: "deep" | "flat",
  back: "square" | "round" | "pointed",
  masts: number,
): ComposedObject => ({
  id: "o",
  at: [35, 14],
  heading: 90,
  boardFrom: "left",
  body: { length, form, back },
  parts: [
    { id: "hull", make: "shell" },
    ...Array.from({ length: masts }, (_, k) => ({
      id: `m${k}`,
      make: "mast" as const,
      at: { along: (k + 1) / (masts + 1) },
      size: { height: Math.round(length * 0.8) },
    })),
    { id: "sprit", make: "spar" as const },
    { id: "helm", make: "fitting" as const, opts: { fitting: "helm" as const } },
    { id: "lamps", make: "fitting" as const, opts: { fitting: "lantern" as const } },
  ],
});

/** An open boat with a mast, its seats and its oars. */
const boat = (length: number): ComposedObject => ({
  id: "o",
  at: [35, 14],
  heading: 90,
  body: { length, form: "open" },
  parts: [
    { id: "hull", make: "shell" },
    { id: "m", make: "mast", at: { along: 0.4 }, size: { height: Math.round(length * 0.9) } },
    { id: "seats", make: "fitting", opts: { fitting: "thwarts" } },
    { id: "oars", make: "fitting", opts: { fitting: "oars" } },
  ],
});

describe("composed objects stand on what carries them and keep out of each other", () => {
  for (const length of [5, 7, 10])
    it(`an open boat ${length} long with a mast, seats and oars`, async () => {
      const b = buildPlan(harbour([boat(length)]));
      const scene = await sceneFromBuild(
        b.resolved,
        b.set,
        pieceLookup(loadPalettes().palettes, null),
        boxMeshSource(),
      );
      const facts = planFacts(b.resolved, scene, { objects: [{ id: "o", heading: 90 }] });
      const found = runChecks(scene, facts, { only: ["floating", "clash"] }).findings.filter((f) =>
        f.pieces.some((p) => /^o([#@]|$)/.test(p.elementId ?? "")),
      );
      expect(found.map((f) => `${f.code}: ${f.message}`)).toEqual([]);
    });

  for (const [length, form, back, masts] of [
    [12, "deep", "pointed", 1],
    [20, "deep", "round", 2],
    [26, "flat", "square", 1],
    [33, "deep", "square", 3],
    [16, "deep", "square", 2],
  ] as const)
    it(`${form} ${length}, ${back} back, ${masts} masts`, async () => {
      const b = buildPlan(harbour([ship(length, form, back, masts)]));
      const scene = await sceneFromBuild(
        b.resolved,
        b.set,
        pieceLookup(loadPalettes().palettes, null),
        boxMeshSource(),
      );
      const facts = planFacts(b.resolved, scene, { objects: [{ id: "o", heading: 90 }] });
      // (the object's own pieces: its body's instances; the rooms aboard are furnished as rooms are, elsewhere)
      const found = runChecks(scene, facts, { only: ["floating", "clash"] }).findings.filter((f) =>
        f.pieces.some((p) => /^o([#@]|$)/.test(p.elementId ?? "")),
      );
      expect(found.map((f) => `${f.code}: ${f.message}`)).toEqual([]);
    });
});
