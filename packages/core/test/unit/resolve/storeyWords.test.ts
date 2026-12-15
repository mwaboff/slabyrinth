/**
 * What a build says about a building's storeys is folded by exact lookup in the ids the storey stage generated
 * (objects/siteIds.ts storeyNames, inStoreyWords), never by an id's pattern: a plan's own volume named "s1a", "s2room"
 * or "s1ladder" is never read as a storey, at any generator; at generator 8 every storey level, storey room and ladder
 * id the build says is folded, in messages, hints, elements and element lists, and no path points past the plan.
 * Generator 8's rooms upstairs (`upperRooms`) and the doorways between them are among those ids.
 */
import { describe, expect, it } from "vitest";
import { compileResolved, estimate, realize, verifyBuild } from "../../../src/compile";
import type { MapPlan } from "../../../src/contracts/plan";
import type { ResolvedPlan } from "../../../src/contracts/resolved";
import { inStoreyWords, storeyLevelOf, storeyNames, storeyWords } from "../../../src/objects/siteIds";
import { loadPalettes } from "../../../src/palette";
import { validatePlan } from "../../../src/plan/validate";
import { planRules, resolvePlan } from "../../../src/resolve";
import { diagnosticsInPlanWords } from "../../../src/resolve/objects";
import { reviewDesign } from "../../../src/review";
import { asciiView } from "../../../src/text";
import { changedRegionViews } from "../../../src/text/changed";
import { outlineView } from "../../../src/text/outline";
import { loadPlan } from "../../fixtures";
import { townPlan } from "../../fixtures/planBuilder";

const palettes = loadPalettes();

/** A stacked tower whose volumes are named like a storey's generated ids. */
const oddNames = (generator: 7 | 8): MapPlan =>
  townPlan({
    generator,
    id: "odd-names",
    seed: 4,
    theme: "wood_town",
    w: 20,
    h: 20,
    structures: [
      {
        id: "odd",
        style: "keep",
        seed: 9,
        volumes: [
          { id: "s1a", x: 6, y: 6, w: 6, h: 6, storeys: 1 },
          { id: "s2room", x: 7, y: 7, w: 4, h: 4, on: "s1a", storeys: 1 },
          { id: "s1ladder", x: 7, y: 7, w: 4, h: 4, on: "s2room", storeys: 1 },
        ],
      },
    ],
  });

describe("a plan's own ids are never read as storeys", () => {
  for (const generator of [7, 8] as const)
    it(`generator ${String(generator)}: volumes named s1a, s2room, s1ladder keep their ids and words`, () => {
      const r = resolvePlan(oddNames(generator), palettes);
      const names = storeyNames(r);
      // the plan's ids are none of the generated ones
      expect([...names.keys()].filter((id) => /~(s1a|s2room|s1ladder)~/.test(id))).toEqual([]);
      if (generator === 7) expect(names.size).toBe(0);
      const said = {
        levelId: "g",
        message: 'pieces "Wall" (odd~s2room~roof) rise; odd~s1a~floor1 too',
        hint: "move odd~s1ladder~wall",
        elementId: "odd~s1a~floor1",
        elementIds: ["odd~s2room~roof", "odd~s1ladder~wall"],
      };
      expect(inStoreyWords(said, names)).toEqual(said);
      // the build's own diagnostics pass through unchanged at generator 7 (no storey level: no table)
      const set = realize(r, palettes, {});
      const raw = verifyBuild(r, set, palettes).diagnostics;
      const folded = diagnosticsInPlanWords(oddNames(generator), raw, r);
      if (generator === 7) expect(folded).toEqual(raw);
      for (const d of folded) expect(`${d.message} ${d.hint ?? ""}`).not.toMatch(/of building odd~/);
    });
});

/** An L-shaped house with a lean-to and three neighbours, two to three storeys: storey levels that the build speaks of. */
const lHouses = (): MapPlan =>
  townPlan({
    generator: 8,
    id: "l-houses",
    seed: 12,
    theme: "wood_town",
    w: 30,
    h: 22,
    structures: [
      {
        id: "ell",
        style: "cottage",
        use: "house",
        seed: 41,
        wings: [
          { x: 3, y: 3, w: 10, h: 5 },
          { x: 3, y: 8, w: 5, h: 6 },
        ],
        storeys: 2,
        front: "S",
      },
      {
        id: "barn",
        style: "cottage",
        seed: 42,
        volumes: [{ id: "main", x: 8, y: 9, w: 5, h: 5, storeys: 2 }],
      },
      {
        id: "tall",
        style: "cottage",
        seed: 43,
        volumes: [{ id: "main", x: 15, y: 11, w: 6, h: 6, storeys: 3 }],
      },
    ],
  });

/** A building's storey doorways (generator 8, `upperRooms`): openings of a storey level between two of its rooms. */
const doorwayIds = (r: ResolvedPlan): string[] =>
  r.levels
    .filter((L) => storeyLevelOf(L.id) !== null)
    .flatMap((L) => L.openings.filter((o) => o.sides[0] !== null && o.sides[1] !== null).map((o) => o.id));

describe.each([
  { name: "l-houses", plan: lHouses },
  { name: "upper-rooms-city-v1", plan: () => loadPlan("upper-rooms-city-v1") },
  { name: "upper-rooms-forest-v1", plan: () => loadPlan("upper-rooms-forest-v1") },
  { name: "upper-storeys-towers-v1", plan: () => loadPlan("upper-storeys-towers-v1") },
])("every word about a storey is in the plan's own words: $name", ({ plan }) => {
  const p = plan();
  const r = resolvePlan(p, palettes);
  const names = storeyNames(r);
  const leaks = (text: string): boolean =>
    [...names.keys()].some((id) => text.includes(id)) || /~s\d/.test(text);

  it("the storey's rooms upstairs and the doorways between them are among the generated ids", () => {
    const doorways = doorwayIds(r);
    expect(doorways.length).toBeGreaterThan(0);
    for (const id of doorways) expect(names.get(id)?.kind, id).toBe("room");
    const rooms = [...names.values()].filter((n) => n.kind === "room");
    expect(rooms.length).toBeGreaterThan(doorways.length);
    // (a doorway's id said by the build is the building's storey, never the id)
    const id = doorways[0] as string;
    const named = names.get(id);
    expect(storeyWords(`Opening ${id} (door) has no door`, names)).toBe(
      `Opening storey ${String(named?.storey)} of building ${named?.building ?? ""} (door) has no door`,
    );
  });

  it("the table holds every id a storey level holds: its rooms, openings (windows too), furniture and ladders", () => {
    const held: string[] = [];
    for (const L of r.levels.filter((l) => names.get(l.id)?.kind === "level")) {
      held.push(
        L.id,
        ...L.areas.map((a) => a.id),
        ...L.openings.map((o) => o.id),
        ...L.features.map((f) => f.id),
      );
      for (const lk of r.links) if (lk.toLevel === L.id) held.push(lk.id);
    }
    expect(held.length).toBeGreaterThan(0);
    expect(held.filter((id) => !names.has(id))).toEqual([]);
  });

  it("the build does speak of storey levels and their rooms (raw, before the plan's words)", () => {
    expect(names.size).toBeGreaterThan(0);
    const raw = verifyBuild(r, realize(r, palettes, {}), palettes).diagnostics;
    const onStoreys = raw.filter(
      (d) =>
        (d.levelId !== undefined && names.has(d.levelId)) ||
        (d.elementId !== undefined && names.has(d.elementId)) ||
        (d.elementIds ?? []).some((id) => names.has(id)),
    );
    expect(onStoreys.length).toBeGreaterThan(0);
  });

  it("issues, diagnostics, the estimate, the bundle, the review and the outline carry none of their ids", () => {
    const said: string[] = [];
    for (const is of r.issues)
      said.push(is.levelId ?? "", is.message, is.hint ?? "", is.elementId ?? "", is.path ?? "");
    const bundle = compileResolved(r, palettes, undefined, { plan: p });
    for (const d of bundle.diagnostics)
      said.push(d.levelId ?? "", d.message, d.hint ?? "", d.elementId ?? "", ...(d.elementIds ?? []));
    for (const c of bundle.chunks) said.push(c.label, c.pasteNote, ...c.levelIds);
    said.push(bundle.instructions);
    for (const d of estimate(r, palettes, { plan: p }).diagnostics)
      said.push(d.levelId ?? "", d.message, d.hint ?? "", d.elementId ?? "", ...(d.elementIds ?? []));
    for (const n of reviewDesign(p, r, palettes)) said.push(JSON.stringify(n));
    said.push(outlineView(p, r));
    // what validate (and through it the CHECKS line) says, and what the map views draw
    for (const is of validatePlan(p, planRules(palettes, {})).issues)
      said.push(is.levelId ?? "", is.message, is.hint ?? "", is.elementId ?? "", is.path ?? "");
    for (const L of p.levels) said.push(asciiView(r, L.id));
    // (only a view's text reaches the model: agent/toolRun/applied.ts)
    for (const v of changedRegionViews(null, r).views) said.push(v.text);
    expect(said.filter(leaks)).toEqual([]);
  });

  it("a path never points past the plan's own levels and links", () => {
    for (const is of r.issues) {
      const m = /^\/(levels|links)\/(\d+)/.exec(is.path ?? "");
      if (m === null) continue;
      expect(Number(m[2]), is.path).toBeLessThan((m[1] === "levels" ? p.levels : p.links).length);
    }
  });
});

describe("the map's line for a generated ladder (signed wording)", () => {
  const r = resolvePlan(loadPlan("upper-storeys-v1"), palettes);
  const lines = (text: string): string[] => text.split("\n").map((l) => l.trim());

  it("has no id slot and names its building in the bracket: up on the plan level, down on the storey level", () => {
    expect(lines(asciiView(r, "g"))).toContain(
      "link ladder up to g (storey 1) from 6,10 (storey 1 of building inn)",
    );
    const storey = changedRegionViews(null, r).views.flatMap((v) => lines(v.text));
    expect(storey).toContain("link ladder down to g, arrive 6,10 (storey 1 of building inn)");
    expect(storey).toContain("LEVEL g (storey 1) region 1,2 40x10");
  });

  it("a plan's own link keeps its id slot", () => {
    const own = townPlan({
      generator: 8,
      id: "own-link",
      seed: 3,
      theme: "wood_town",
      w: 12,
      h: 12,
      level: { areas: [{ id: "yard", kind: "zone", shape: { type: "rect", x: 0, y: 0, w: 12, h: 12 } }] },
    });
    const two: MapPlan = {
      ...own,
      levels: [
        ...own.levels,
        { ...(own.levels[0] as MapPlan["levels"][number]), id: "loft", name: "Loft", elevation: 4 },
      ],
      links: [{ id: "steps", kind: "ladder", from: { level: "g", at: [3, 3] }, to: { level: "loft" } }],
    };
    const rr = resolvePlan(two, palettes);
    expect(lines(asciiView(rr, "g")).some((l) => l.startsWith("link steps: ladder up to loft from"))).toBe(
      true,
    );
  });
});
