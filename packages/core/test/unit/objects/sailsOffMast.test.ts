/**
 * A sail never lies through its own mast (the review's report: on a panel-rigged mast with set sails on a decked body,
 * the cloth stood inside the outer poles of the mast's lower cluster over about ten tiles of its height; it was placed
 * beside the mast by one pole's width). Over every rig (each row of ALONG_RIGS and square), set and furled, on a
 * single-pole mast, a clustered one and the kit's wide-based one, moored on both water layouts: no sail piece and no
 * spar that carries it (yard, boom, gaff, batten) overlaps a piece of its own mast by more than a lacing's sink.
 * Measured from the built pieces' own boxes, not from the helper the maker places them with.
 */
import { describe, expect, it } from "vitest";
import { placedBox } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectRig, ObjectSails } from "../../../src/contracts/plan";
import { ALONG_RIGS } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { expandObjectSites } from "../../../src/resolve/objectSite";
import { planObjectSpecs } from "../../../src/resolve/objects";
import { WATER_LAYOUTS, waterScene } from "../../fixtures/waterLayouts";

const cat = loadPalettes();
const RIGS = [...(Object.keys(ALONG_RIGS) as ObjectRig[]), "square" as const];
const SAILS: ObjectSails[] = ["set", "furled"];
/** How deep (tiles) cloth or a spar may sink into its mast where it is laced to it. */
const SINK = 0.03;

/** Masts by how the body builds them: its beam sets the mast's girth (one pole, a 2 x 2 cluster, the kit's sections). */
const MASTS: Array<{ name: string; beam: number; lowest: "one" | "cluster" | "wide" }> = [
  { name: "single pole", beam: 4, lowest: "one" },
  { name: "clustered", beam: 6, lowest: "cluster" },
  { name: "kit sections", beam: 10, lowest: "wide" },
];

function ship(beam: number, rig: ObjectRig, sails: ObjectSails): ComposedObject {
  return {
    id: "ship",
    at: [32, 22],
    heading: 90,
    body: { length: 23, form: "deep", beam, raised: [] },
    parts: [
      { id: "hull", make: "shell" },
      { id: "fore", make: "mast", at: { along: 0.7 }, opts: { rig, sails } },
      { id: "main", make: "mast", at: { along: 0.38 }, opts: { rig, sails } },
    ],
  };
}

const overlap = (a: ReturnType<typeof placedBox>, b: ReturnType<typeof placedBox>): number =>
  Math.min(
    Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x),
    Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y),
    Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z),
  );

describe("a sail and its spars lie off their own mast as built, never through it", () => {
  for (const layout of WATER_LAYOUTS)
    for (const { name, beam, lowest } of MASTS)
      for (const rig of RIGS)
        for (const sails of SAILS)
          it(`${layout}, ${name}, ${rig}, ${sails}`, () => {
            const plan = waterScene(layout, [ship(beam, rig, sails)]);
            const site = expandObjectSites(plan, planObjectSpecs(plan), cat).sites[0];
            if (!site) throw new Error("no site");
            const parts = site.built.parts;
            const faults: string[] = [];
            let carried = 0;
            for (const n of [1, 2]) {
              const mast = parts.find((p) => p.name === `mast ${n}`)?.pieces ?? [];
              expect(mast.length, `mast ${n}`).toBeGreaterThan(0);
              // the mast is the kind this case is about (its lowest pieces: one pole, four, or one wide section)
              const low = Math.min(...mast.map((q) => q.y));
              const foot = mast.filter((q) => q.y < low + 0.05);
              const width = Math.max(...foot.map((q) => placedBox(q).max.x - placedBox(q).min.x));
              expect(foot.length === 1 ? (width > 0.6 ? "wide" : "one") : "cluster", `mast ${n}`).toBe(
                lowest,
              );
              const boxes = mast.map((q) => ({ q, b: placedBox(q) }));
              const rigged = parts.filter((p) =>
                new RegExp(`^mast ${n} (sails?|furled sails|yards|boom)$`).test(p.name),
              );
              for (const p of rigged)
                for (const q of p.pieces) {
                  carried++;
                  const b = placedBox(q);
                  for (const m of boxes) {
                    const o = overlap(b, m.b);
                    if (o > SINK)
                      faults.push(
                        `${p.name} (${q.piece.variant.name ?? "?"}) ${o.toFixed(2)} into the mast's ${m.q.piece.variant.name ?? "?"} at y ${m.b.min.y.toFixed(1)}`,
                      );
                  }
                }
            }
            expect(carried).toBeGreaterThan(0);
            expect(faults.slice(0, 4)).toEqual([]);
          });
});
