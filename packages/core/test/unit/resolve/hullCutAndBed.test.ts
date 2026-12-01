/**
 * The water gives way to a hull along its outline, and the bed under it never shows above the water's own floor
 * (review of PR 11, item 9; generator 7, `bedUnderWater`): swept over open boats, rafts and pointed and round decked
 * hulls in a harbour of the plan's own water.
 */
import { describe, expect, it } from "vitest";
import type { MapPlan, ObjectBody, ObjectPart } from "../../../src/contracts/plan";
import { loadPalettes } from "../../../src/palette";
import { validatePlan } from "../../../src/plan";
import { planRules } from "../../../src/resolve";
import { expandObjectSites } from "../../../src/resolve/objectSite";
import { planObjectSpecs, withoutObjects } from "../../../src/resolve/objects";
import { planPointOf } from "../../../src/arrange";
import { insetConvex } from "../../../src/objects/outline";
import { cellsInside } from "../../../src/objects/place";

const cat = loadPalettes();
const FLOOR = -1.5;

function harbour(body: ObjectBody): MapPlan {
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "cut",
    title: "cut",
    kind: "town",
    seed: 5,
    theme: "wood_town",
    entryLevel: "port",
    levels: [
      {
        id: "port",
        name: "Port",
        elevation: 0,
        outline: "rect",
        bounds: { x: 0, y: 0, w: 40, h: 24 },
        base: { type: "ground", material: "dirt" },
        areas: [
          {
            id: "quay",
            kind: "courtyard",
            name: "Quay",
            shape: { type: "rect", x: 0, y: 0, w: 40, h: 5 },
            floor: "flagstone",
            walls: "none",
          },
          {
            id: "sea",
            kind: "courtyard",
            name: "Sea",
            shape: { type: "rect", x: 0, y: 5, w: 40, h: 19 },
            floor: "water_deep",
            walls: "none",
            floorHeight: FLOOR,
          },
        ],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
        objects: [
          {
            id: "b",
            at: [20, 12],
            heading: 90,
            boardFrom: "left",
            body,
            parts: [{ id: "hull", make: "shell" }],
          },
        ],
      },
    ],
    links: [],
  };
}

const BODIES: ObjectBody[] = [
  { length: 6, form: "open" },
  { length: 9, form: "open", back: "pointed" },
  { length: 8, form: "raft" },
  { length: 16, form: "flat", back: "round", beam: 5 },
  { length: 22, form: "deep", back: "pointed", beam: 6 },
];

describe("a hull in a canal does not split the canal (review of PR 11, item 11)", () => {
  it("a barge in a 6-wide canal between two banks: no area_disconnected for the canal", () => {
    const p = harbour({ length: 14, form: "flat" });
    const lv = p.levels[0] as MapPlan["levels"][number];
    lv.areas = [
      {
        id: "north",
        kind: "courtyard",
        name: "North bank",
        shape: { type: "rect", x: 0, y: 0, w: 40, h: 9 },
        floor: "flagstone",
        walls: "none",
      },
      {
        id: "canal",
        kind: "courtyard",
        name: "Canal",
        shape: { type: "rect", x: 0, y: 9, w: 40, h: 6 },
        floor: "water_deep",
        walls: "none",
        floorHeight: FLOOR,
      },
      {
        id: "south",
        kind: "courtyard",
        name: "South bank",
        shape: { type: "rect", x: 0, y: 15, w: 40, h: 9 },
        floor: "flagstone",
        walls: "none",
      },
    ];
    const issues = validatePlan(p, planRules(cat)).issues;
    expect(issues.filter((i) => i.code === "area_disconnected").map((i) => i.message)).toEqual([]);
  });
});

describe("between a hull and the water round it only water shows (forms x sizes)", () => {
  const SWEEP: ObjectBody[] = [];
  for (const length of [6, 10, 16, 22, 28]) {
    SWEEP.push({ length, form: "open" }, { length, form: "raft" });
    if (length >= 10) SWEEP.push({ length, form: "flat", back: "round" }, { length, form: "flat" });
    if (length >= 16)
      SWEEP.push(
        { length, form: "deep", back: "pointed" },
        { length, form: "deep", back: "round", beam: 6 },
        { length, form: "deep" },
      );
  }
  for (const body of SWEEP)
    it(`${body.form} ${String(body.length)}${body.back ? ` ${body.back}` : ""}${body.beam ? ` beam ${String(body.beam)}` : ""}: no cut cell outside the hull`, () => {
      const p = harbour(body);
      const ex = expandObjectSites(withoutObjects(p), planObjectSpecs(p), cat);
      const site = ex.sites[0];
      if (!site) throw new Error("the object was not placed");
      const water = ex.plan.levels.flatMap((l) => l.areas).find((a) => a.id.endsWith("water"));
      if (!water || water.shape.type !== "cells") return;
      // a cut cell's centre lies inside the hull's outline (a tenth of a tile out), or a piece under the deck stands
      // centred in it (the overlap check's cell): never a ring of whole cells round the hull showing the bed from above
      const { at, turn, base } = site.anchor;
      const ok = new Set(
        cellsInside(insetConvex(site.built.footprint, -0.1), at, turn).map(([x, y]) => `${x},${y}`),
      );
      for (const part of site.built.parts)
        for (const q of part.pieces)
          if (base + q.y < site.deckTop - 0.01) {
            const [px, py] = planPointOf(at, turn, q.x, q.z);
            ok.add(`${Math.floor(px)},${Math.floor(py)}`);
          }
      const out: string[] = [];
      water.shape.rows.forEach((row, ry) => {
        Array.from(row).forEach((ch, rx) => {
          const k = `${water.shape.type === "cells" ? water.shape.x + rx : 0},${water.shape.type === "cells" ? water.shape.y + ry : 0}`;
          if (ch === "#" && !ok.has(k)) out.push(k);
        });
      });
      expect(out).toEqual([]);
    });
});

describe("the cut and the bed under a hull", () => {
  for (const body of BODIES)
    it(`${body.form} ${body.length} long: the bed under the water's floor, the cut along the outline`, () => {
      const p = harbour(body);
      const ex = expandObjectSites(withoutObjects(p), planObjectSpecs(p), cat);
      const bedLevel = ex.plan.levels.find((l) => l.areas.some((a) => a.id.endsWith("bed")));
      if (bedLevel) expect(bedLevel.elevation).toBeLessThanOrEqual(FLOOR + 1e-9);
      // the cut: no cell of it more than a cell outside the hull's footprint (a rectangle round a pointed hull was)
      const site = ex.sites[0];
      const water = ex.plan.levels.flatMap((l) => l.areas).find((a) => a.id.endsWith("water"));
      expect(site).toBeDefined();
      if (!site || !water || water.shape.type !== "cells") return;
      const foot = new Set(site.placed.footprint.map(([x, y]) => `${x},${y}`));
      // (within two cells: the stem and sternpost stand past the deck's outline; a rectangle's corners round a pointed
      // end lie three or more away)
      const D = [-2, -1, 0, 1, 2];
      const near = (x: number, y: number): boolean =>
        D.some((dx) => D.some((dy) => foot.has(`${x + dx},${y + dy}`)));
      const far: string[] = [];
      const m = water.shape;
      m.rows.forEach((row, ry) => {
        Array.from(row).forEach((ch, rx) => {
          if (ch === "#" && !near(m.x + rx, m.y + ry)) far.push(`${m.x + rx},${m.y + ry}`);
        });
      });
      expect(far).toEqual([]);
    });
});

describe("only the body's shell places an object in the map (review of PR 13, item 2)", () => {
  // (moored close to the quay: each part of every maker, outboard and off the object too)
  const PARTS: ObjectPart[] = [
    { id: "m", make: "mast", at: { along: 0.5 }, size: { height: 8 } },
    { id: "s", make: "spar" },
    { id: "g", make: "bay_row", opts: { bay: "stores" } },
    { id: "b", make: "fitting", opts: { fitting: "boat", place: "outside", side: "left" } },
    { id: "a", make: "fitting", opts: { fitting: "anchor" } },
    { id: "r", make: "row", opts: { hint: "barrel", place: "outside" } },
    { id: "h", make: "house", at: { along: 0.3 }, size: { length: 2, width: 2 } },
    { id: "p", make: "pole", at: { along: 0.7 }, size: { height: 3 } },
    {
      id: "moor",
      make: "line",
      from: { along: 0.8, height: 0.5 },
      to: { along: 0.9, across: 6, height: -1 },
      opts: { sag: 0.1 },
    },
    {
      id: "moor2",
      make: "line",
      from: { along: 0.1, height: 0.5 },
      to: { along: 0, across: -6, height: -1.4 },
    },
  ];
  for (const body of [
    { length: 8, form: "raft" },
    { length: 22, form: "deep", raised: [] },
  ] as ObjectBody[])
    for (const part of PARTS)
      it(`${body.form}: adding ${part.make} ${part.id} keeps the verdict and the cut`, () => {
        const verdict = (parts: ObjectPart[]): string => {
          const p = harbour(body);
          const o = p.levels[0]?.objects?.[0];
          if (!o) throw new Error("fixture");
          o.at = [20, 8];
          o.parts = [{ id: "hull", make: "shell" }, ...parts];
          const ex = expandObjectSites(withoutObjects(p), planObjectSpecs(p), cat);
          const water = ex.plan.levels.flatMap((l) => l.areas).find((a) => a.id.endsWith("water"));
          return JSON.stringify([ex.sites[0]?.dry ?? "none", water?.shape ?? null]);
        };
        expect(verdict([part])).toBe(verdict([]));
      });
});
