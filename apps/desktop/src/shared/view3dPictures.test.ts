/**
 * The measured findings under the model's 3D picture: only those whose pieces a view draws (or, for a fault with no
 * piece of its own, whose box a drawn piece touches), in plain words with level, element and square, faults first;
 * the rest counted as elsewhere. Each is marked as a change the plan can make or as the app's own placement, from
 * what the plan positions; and the pieceless test stays local on a very large scene. A close-up's measured panel: its
 * caption and its lines in the picture, which fit the panel.
 */
import type { CloseUp, Finding, Scene } from "@slabyrinth/scene3d";
import { describe, expect, it } from "vitest";
import { bundledPalettes } from "@slabyrinth/core/palette";
import { resolvePlan } from "@slabyrinth/core/resolve";
import type { MapPlan } from "@slabyrinth/core/contracts/plan";
import {
  APP_PLACED_WORDS,
  MAX_FINDING_LINES,
  SHEET_SIZE,
  closeUpPanel,
  findingsText,
  panelFits,
  planFix,
  storeyPlaceOf,
  type CloseUpFacts,
  type PlannedKind,
} from "./view3dPictures";

const box = (x: number, y: number, z: number) => ({
  min: { x, y, z },
  max: { x: x + 1, y: y + 1, z: z + 1 },
});

const scene = {
  levels: [{ id: "l1", name: "Cellar", index: 0, bounds: box(0, 0, 0) }],
  instances: [{ aabb: box(0, 0, 0) }, { aabb: box(5, 0, 5) }, { aabb: box(20, 0, 20) }],
} as unknown as Scene;

function finding(
  o: Partial<Omit<Finding, "pieces">> & { pieces?: number[]; owner?: string | null; at?: [number, number] },
): Finding {
  return {
    code: o.code ?? "shell_gap",
    severity: o.severity ?? "fault",
    where: {
      levelId: "l1",
      levelIndex: 0,
      box: o.where?.box ?? box(0, 0, 0),
      cells: o.at ? [o.at] : [],
      elementId: o.where?.elementId ?? null,
    },
    pieces: (o.pieces ?? []).map((index) => ({
      index,
      name: "Wall",
      uuid: "u",
      elementId: o.owner === undefined ? "hall" : o.owner,
    })),
    measure: {},
    message: o.message ?? "a 0.4-tile gap in hall's wall",
  };
}

/** A plan with an area "hall", a feature "lamp", an opening "d1", a link "st" and a dress op "dress1". */
const KINDS: Record<string, NonNullable<ReturnType<PlannedKind>>> = {
  hall: "area",
  lamp: "feature",
  d1: "opening",
  st: "link",
  dress1: "terrain",
  shelter: "stamp",
};
const kinds: PlannedKind = (id) => KINDS[id] ?? null;

describe("findings under the model's 3D picture", () => {
  it("lists what each view draws, faults first, with places; counts the rest", () => {
    const text = findingsText(
      scene,
      [
        finding({ pieces: [2], message: "far away", at: [20, 20] }),
        finding({ severity: "warn", pieces: [1], message: "a lamp half inside a wall", at: [5, 5] }),
        finding({ pieces: [0], at: [0, 0] }),
        // a hole has no piece of its own: in view when a drawn piece touches its box
        finding({ code: "deck_hole", message: "a hole in the deck", where: { box: box(5, 0, 5) } as never }),
      ],
      [new Set([0]), new Set([0, 1])],
    );
    expect(text.split("\n")).toEqual([
      "Measured on the pieces in view (faults first):",
      "- view 1, 2, level Cellar (l1), hall, square 0,0: a 0.4-tile gap in hall's wall.",
      "- view 2, level Cellar (l1): a hole in the deck.",
      "- view 2, level Cellar (l1), hall, square 5,5: a lamp half inside a wall (worth a look; often fine).",
      '1 more measured elsewhere on the map (ask for "flagged" or a view of that place).',
    ]);
  });

  it("says so when nothing was measured in view, says nothing when the checks could not run, and caps the list", () => {
    expect(findingsText(scene, [], [new Set([0])])).toMatch(/^Measured on the pieces in view: no gaps/);
    expect(findingsText(scene, null, [new Set([0])])).toBe("");
    const many = Array.from({ length: MAX_FINDING_LINES + 3 }, () => finding({ pieces: [0] }));
    const lines = findingsText(scene, many, [new Set([0])]).split("\n");
    expect(lines).toHaveLength(MAX_FINDING_LINES + 2);
    expect(lines.at(-1)).toBe("- and 3 more in view");
  });

  it("marks a finding the plan can fix (by what the plan positions) and the app's own placement", () => {
    // the plan positions features, openings, links and wall runs: a fault on their pieces is an edit away
    expect(planFix(finding({ code: "clash", pieces: [0], owner: "lamp" }), kinds)).toBe(
      "move it or give it room",
    );
    expect(planFix(finding({ code: "floating", pieces: [0], owner: "lamp" }), kinds)).toBe(
      "move it or pick another support for it",
    );
    expect(planFix(finding({ code: "way_blocked", where: { elementId: "d1" } as never }), kinds)).toMatch(
      /change the opening/,
    );
    expect(planFix(finding({ code: "way_blocked", where: { elementId: "st" } as never }), kinds)).toMatch(
      /stairs/,
    );
    // a placement of a model-written assembly: its pieces are the model's design, the plan's to fix
    expect(planFix(finding({ code: "floating", pieces: [0], owner: "shelter" }), kinds)).toBe(
      "move the placement or change its lift, or change its design with write_assembly",
    );
    // what the generator lays: an area's shell, dressing from a dress op, a generated part ("inn~door0"), no owner
    expect(planFix(finding({ pieces: [0], owner: "hall" }), kinds)).toBeNull();
    expect(planFix(finding({ code: "floating", pieces: [0], owner: "dress1" }), kinds)).toBeNull();
    expect(planFix(finding({ pieces: [0], owner: "inn~door0" }), kinds)).toBeNull();
    expect(planFix(finding({ code: "deck_hole" }), kinds)).toBeNull();
    const text = findingsText(
      scene,
      [finding({ code: "clash", pieces: [0], owner: "lamp" }), finding({ pieces: [1], owner: "dress1" })],
      [new Set([0, 1])],
      kinds,
    );
    expect(text).toContain("Plan fix: move it or give it room.");
    expect(text).toContain(APP_PLACED_WORDS);
  });

  it("a finding on a building's storey level is said on its plan level as the storey of the building: no generated id", () => {
    // an inn of three storeys on a street
    const plan = {
      schema: "slabyrinth/plan@1",
      generator: 8,
      id: "storey-words",
      title: "storey words",
      kind: "outdoor",
      seed: 3,
      theme: "wood_town",
      levels: [
        {
          id: "g",
          name: "Street",
          elevation: 0,
          bounds: { x: 0, y: 0, w: 16, h: 14 },
          base: { type: "ground", material: "grass" },
          ...{ areas: [], openings: [], walls: [], features: [], labels: [], terrain: [] },
          structures: [
            {
              id: "inn",
              style: "cottage",
              use: "inn",
              seed: 21,
              volumes: [{ id: "main", x: 2, y: 3, w: 10, h: 8, storeys: 3 }],
              front: "S",
            },
          ],
        },
      ],
      links: [],
    } as unknown as MapPlan;
    const r = resolvePlan(plan, bundledPalettes());
    const L = r.levels.find((l) => l.id === "g~s1");
    if (L === undefined) throw new Error("no storey level");
    // a cell of one of the inn's storey-1 rooms, and the id a recipe's piece there carries
    const k = L.areas.findIndex((a) => a.building === "inn") + 1;
    const i = L.cells.area.findIndex((a) => a === k);
    const cell: [number, number] = [L.bounds.x + (i % L.bounds.w), L.bounds.y + Math.floor(i / L.bounds.w)];
    const room = L.areaIds[k - 1] ?? "";
    const storeyScene = {
      levels: [{ id: "g~s1", name: "Street, storey 1", index: 1, bounds: box(0, 0, 0) }],
      instances: [{ aabb: box(0, 0, 0) }],
    } as unknown as Scene;
    const f = finding({
      pieces: [0],
      owner: `${room}~room#9`,
      at: cell,
      message: "a candle sunk in the floor",
    });
    const placed: PlannedKind = Object.assign((id: string) => KINDS[id] ?? null, {
      storeyPlace: storeyPlaceOf(r),
    });
    const text = findingsText(
      storeyScene,
      [{ ...f, where: { ...f.where, levelId: "g~s1" } }],
      [new Set([0])],
      placed,
    );
    const name = r.levels.find((l) => l.id === "g")?.name ?? "";
    expect(text.split("\n")[1]).toBe(
      `- view 1, level ${name} (g), storey 1 of building inn, square ${String(cell[0])},${String(cell[1])}: a candle sunk in the floor. ${APP_PLACED_WORDS}`,
    );
    // a plan level is said as before
    expect(storeyPlaceOf(r)("g", cell)).toBeNull();
  });

  it("a pieceless fault is tested only against the drawn pieces around it, on a very large scene", () => {
    // 200,000 drawn pieces on a 1,000 × 200 field, 400 holes with no piece of their own
    const instances = Array.from({ length: 200_000 }, (_, i) => ({
      aabb: box(i % 1000, 0, Math.floor(i / 1000)),
    }));
    const big = { levels: scene.levels, instances } as unknown as Scene;
    const holes = Array.from({ length: 400 }, (_, k) =>
      finding({
        code: "deck_hole",
        message: "a hole",
        where: { box: box((k * 37) % 1000, 0, (k * 13) % 200) } as never,
      }),
    );
    const stats = { boxTests: 0 };
    const drawn = new Set(instances.map((_, i) => i));
    const text = findingsText(big, holes, [drawn], undefined, stats);
    expect(text).toMatch(/^Measured on the pieces in view/);
    // each hole looks at its own few squares (the first touching piece ends it), never at the 200,000
    expect(stats.boxTests).toBeLessThan(400 * 50);
  });
});

describe("a close-up's measured panel", () => {
  const thing = {
    instances: [0, 1],
    box: { min: { x: 0, y: 12.25, z: 0 }, max: { x: 12.25, y: 16.75, z: 10.5 } },
    views: [],
    scene,
  } as unknown as CloseUp;
  const drawn = { instances: [{ stand: "box" }, { stand: "mesh" }] } as unknown as Scene;
  const facts: CloseUpFacts = {
    name: "Brick-backed shelter",
    pieces: 128,
    tiles: 100,
    props: 28,
    moved: 123,
    size: { we: 12.25, ns: 10.5, tall: 4.5 },
    low: 0,
    high: 4.5,
  };

  it("a placement: its heights in the map, the real × sign in the caption, x in the picture", () => {
    const p = closeUpPanel(thing, drawn, facts, 3, false);
    expect(`4. Measured: ${p.words}`).toBe(
      "4. Measured: Brick-backed shelter: 128 pieces (100 tiles, 28 props); 12.25 × 10.5 × 4.5 tiles (61.25 × 52.5 × 22.5 ft); lowest 12.25, highest 16.75 tiles in the map; a 1.2-tile figure and a 1 × 2 door beside it; tiles moved to the game's grid: 123; pieces drawn as boxes: 1; findings in view: 3",
    );
    expect(p.lines).toEqual([
      "Brick-backed shelter",
      "128 pieces (100 tiles, 28 props)",
      "size 12.25 x 10.5 x 4.5 tiles",
      "(61.25 x 52.5 x 22.5 ft)",
      "lowest 12.25, highest 16.75 (in the map)",
      "figure 1.2 tall, door 1 x 2",
      "tiles moved to the game's grid: 123",
      "pieces drawn as boxes: 1",
      "findings in view: 3",
    ]);
    // every line whole on the model's sheet (a panel is a quarter of it)
    const fits = panelFits(Math.floor(SHEET_SIZE.width / 2));
    for (const l of p.lines) expect(l.length, l).toBeLessThanOrEqual(fits);
  });

  it("a design alone: its heights in its own frame; checks that failed are not measured, never none", () => {
    const p = closeUpPanel(thing, drawn, facts, null, true);
    expect(p.words).toContain("; lowest 0, highest 4.5 tiles in its own frame; ");
    expect(p.words).toMatch(/; findings in view: not measured$/);
    expect(p.lines).toContain("lowest 0, highest 4.5 (own frame)");
    expect(p.lines.at(-1)).toBe("findings in view: not measured");
  });
});
