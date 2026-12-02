/**
 * A sail as built keeps its rig's proportion (the review's report: on a planked deep body 21 x 6 with fore-and-aft masts
 * at 0.66 and 0.40 and a house between them, the fore sail came out 4 long and 2 tall, under its row's least 0.55, its
 * gaff as long as its boom: the head was checked against the rows asked, but the rows laid fell a part-row short).
 * Over untuned bodies and mast stations (masts close together, a house or a pole between and under them, short
 * bodies), both rigs along the body, moored on both water layouts: every set sail built has its height over its foot
 * within its row's range (ALONG_RIGS `aspect`), measured from its pieces' boxes; a gaff sail's gaff is shorter than its
 * boom; and a mast asked for a set sail that has none says so.
 */
import { describe, expect, it } from "vitest";
import { placedBox, type Placed } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectBody, ObjectPart, ObjectRig } from "../../../src/contracts/plan";
import { ALONG_RIGS } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { expandObjectSites } from "../../../src/resolve/objectSite";
import { planObjectSpecs } from "../../../src/resolve/objects";
import { WATER_LAYOUTS, waterScene } from "../../fixtures/waterLayouts";

const cat = loadPalettes();
const RIGS = Object.keys(ALONG_RIGS) as ObjectRig[];

const BODIES: Array<{ name: string; body: ObjectBody }> = [
  { name: "planked deep 21 x 6", body: { length: 21, form: "deep", beam: 6, raised: [] } },
  { name: "short deep 13 x 5, raised back", body: { length: 13, form: "deep", beam: 5, raised: ["back"] } },
  { name: "flat 15 x 7", body: { length: 15, form: "flat", beam: 7, raised: [] } },
  { name: "kit deep 22", body: { length: 22, form: "deep", raised: ["back", "front"] } },
];
/** Mast stations (along), fore first. */
const STATIONS: number[][] = [[0.66, 0.4], [0.58, 0.47], [0.8, 0.62, 0.3], [0.7]];
/** What stands between or under the masts (a clear deck: sailShapes.test.ts). */
const BETWEEN = ["house", "pole", "house under"] as const;

function ship(
  body: ObjectBody,
  rig: ObjectRig,
  at: number[],
  what: (typeof BETWEEN)[number],
): ComposedObject {
  const masts: ObjectPart[] = at.map((along, i) => ({
    id: `m${i}`,
    make: "mast",
    at: { along },
    opts: { rig, sails: "set" },
  }));
  const fore = at[0] ?? 0.5;
  const mid = at.length > 1 ? (fore + (at[1] ?? 0)) / 2 : fore - 0.15;
  const things: ObjectPart[] =
    what === "house"
      ? [{ id: "house", make: "house", at: { along: mid }, size: { length: 2, width: 3 } }]
      : what === "pole"
        ? [{ id: "staff", make: "pole", at: { along: mid }, size: { height: 4 } }]
        : [
            {
              id: "house",
              make: "house",
              at: { along: at[at.length - 1] ?? 0.5 },
              size: { length: 3, width: 3 },
            },
          ];
  return {
    id: "ship",
    at: [32, 22],
    heading: 90,
    body,
    parts: [{ id: "hull", make: "shell" }, ...masts, ...things],
  };
}

/** The extent of some boxes along the body's length (the built frame's z). */
const along = (bs: ReturnType<typeof placedBox>[]): number =>
  Math.max(...bs.map((b) => b.max.z)) - Math.min(...bs.map((b) => b.min.z));

describe("a set sail as built keeps its rig's proportion, a gaff shorter than its boom", () => {
  for (const layout of WATER_LAYOUTS)
    for (const rig of RIGS)
      for (const { name, body } of BODIES)
        it(`${layout}, ${rig}, ${name}`, () => {
          const row = ALONG_RIGS[rig];
          if (!row) throw new Error("no row");
          const [least, most] = row.aspect;
          const faults: string[] = [];
          let sailsBuilt = 0;
          for (const at of STATIONS)
            for (const what of BETWEEN) {
              const plan = waterScene(layout, [ship(body, rig, at, what)]);
              const site = expandObjectSites(plan, planObjectSpecs(plan), cat).sites[0];
              if (!site) throw new Error("no site");
              const parts = site.built.parts;
              const say = `${at.join("/")} ${what}`;
              at.forEach((_, i) => {
                const n = i + 1;
                const sail = parts.find((p) => p.name === `mast ${n} sail`);
                if (!sail) {
                  // not set: furled or left out, and said
                  if (!site.built.unbuilt.some((u) => u.part === `m${i}`))
                    faults.push(`${say}, mast ${n}: no sail, and nothing said`);
                  return;
                }
                sailsBuilt++;
                const bs = sail.pieces.map((q: Placed) => placedBox(q));
                const low = Math.min(...bs.map((b) => b.min.y));
                const tall = Math.max(...bs.map((b) => b.max.y)) - low;
                const foot = along(bs.filter((b) => b.min.y < low + 0.05));
                if (tall < least * foot - 0.05 || tall > most * foot + 0.05)
                  faults.push(
                    `${say}, mast ${n}: ${tall.toFixed(2)} tall on a ${foot.toFixed(2)} foot (${(tall / foot).toFixed(2)}), outside ${least} to ${most}`,
                  );
                if (row.gaff) {
                  // the boom the lowest spar, the gaff the highest
                  const spars = (parts.find((p) => p.name === `mast ${n} boom`)?.pieces ?? []).map(
                    (q: Placed) => placedBox(q),
                  );
                  const ys = spars.map((b) => b.min.y);
                  const boom = along(spars.filter((b) => b.min.y < Math.min(...ys) + 0.1));
                  const gaff = along(spars.filter((b) => b.min.y > Math.max(...ys) - 0.1));
                  if (!(gaff < boom - 0.05))
                    faults.push(
                      `${say}, mast ${n}: gaff ${gaff.toFixed(2)} not shorter than boom ${boom.toFixed(2)}`,
                    );
                }
              });
            }
          expect(sailsBuilt).toBeGreaterThan(0);
          expect(faults.slice(0, 4)).toEqual([]);
        });
});
