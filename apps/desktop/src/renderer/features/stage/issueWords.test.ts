/**
 * Every code the plan check and the build check can report has a sentence for the GM, with the plan's own names; what
 * is sent to Claude keeps core's message and hint.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  bundledPalettes,
  compileResolved,
  planRules,
  resolvePlan,
  slabCodec,
  validatePlan,
  type MapPlan,
} from "@slabyrinth/core";
import compilerContract from "../../../../../../docs/contracts/compiler.ts?raw";
import planContract from "../../../../../../docs/contracts/plan.ts?raw";
import street from "../../../../../../packages/core/test/fixtures/plans/building-rooms-street-v1.json?raw";
import cave from "../../../../../../packages/core/test/fixtures/plans/cave.json?raw";
import ruins from "../../../../../../packages/core/test/fixtures/plans/condition-street-v1.json?raw";
import inn from "../../../../../../packages/core/test/fixtures/plans/inn-interior-v1.json?raw";
import ferry from "../../../../../../packages/core/test/fixtures/plans/reed-ferry-crossing-v1.json?raw";
import grotto from "../../../../../../packages/core/test/fixtures/plans/smugglers-grotto-v3.json?raw";
import glen from "../../../../../../packages/core/test/fixtures/plans/three-step-glen-v1.json?raw";
import rooms from "../../../../../../packages/core/test/fixtures/plans/two-rooms-door.json?raw";
import { useChat } from "../../stores/chat";
import { askToFix, issueItems } from "./Issues";
import { ISSUE_WORDS, issueWords } from "./issueWords";

/** The members of a union of codes, read from its declaration in a contract. */
function codesOf(contract: string, union: string): string[] {
  const decl = new RegExp(`export type ${union} =\\r?\\n([\\s\\S]*?)\\r?\\n\\r?\\n`).exec(contract)?.[1];
  if (decl === undefined) throw new Error(`${union} not found`);
  // (a line's first code; what follows it is a comment)
  return decl
    .split("\n")
    .flatMap((line) => [...line.replace(/\/\/.*$/, "").matchAll(/"([a-z_]+)"/g)].map((m) => m[1] ?? ""));
}

/** An inn, with whatever `change` does to it. */
function plan(change: (p: MapPlan) => void = () => undefined): MapPlan {
  const p = JSON.parse(inn) as MapPlan;
  change(p);
  return p;
}

const lines = (p: MapPlan): string[] =>
  validatePlan(p, planRules(bundledPalettes())).issues.map(issueWords(p));

afterEach(() => {
  useChat.getState().setDraft("");
});

describe("every code has a sentence", () => {
  it.each([
    ["the plan check", planContract, "PlanIssueCode"],
    ["the build check", compilerContract, "CompileDiagnosticCode"],
  ])("of %s", (_check, contract, union) => {
    const codes = codesOf(contract, union);
    expect(codes.length).toBeGreaterThan(45);
    expect(codes.filter((c) => !(c in ISSUE_WORDS))).toEqual([]);
  });

  it("which a finding with nothing but its code can fill in", () => {
    const say = issueWords(plan());
    for (const code of Object.keys(ISSUE_WORDS)) {
      const text = say({ code, message: "Core says so." });
      expect(text, code).toMatch(/^[A-Z].*\.$/);
      expect(text, code).not.toMatch(/undefined|_/);
    }
  });

  it("and a code of a later core falls back to core's message, without the code before it", () => {
    const say = issueWords(plan());
    expect(say({ code: "moat_dry", message: "the moat has no water" })).toBe("The moat has no water");
    expect(say({ code: "plan_invalid", message: "moat_dry: the moat has no water" })).toBe(
      "The moat has no water",
    );
  });
});

describe("the names in a sentence", () => {
  const level = (p: MapPlan) => p.levels[0] as MapPlan["levels"][number];

  it("are the plan's own: the room, the thing, the doors between two rooms", () => {
    const p = plan((x) => {
      const l = level(x);
      l.areas = [
        { id: "cistern", kind: "room", name: "Cistern", shape: { type: "rect", x: 2, y: 2, w: 8, h: 6 } },
        { id: "hall", kind: "room", key: "7", shape: { type: "rect", x: 10, y: 2, w: 8, h: 6 } },
      ];
      l.features = [{ id: "shelf_mid", type: "bookshelf", at: [5, 4] }];
      l.openings = [{ id: "d1", kind: "door", between: ["cistern", "hall"] }];
      l.terrain = [
        {
          id: "rocks",
          op: "scatter",
          feature: "rock",
          shape: { type: "rect", x: 3, y: 3, w: 4, h: 3 },
          density: 0.5,
        },
      ];
    });
    const say = issueWords(p);
    const id = level(p).id;
    expect(
      say({
        code: "plan_invalid",
        message: 'no_effect: scatter "rocks" placed no rock',
        levelId: id,
        elementId: "rocks",
      }),
    ).toBe("The rocks in Cistern didn't fit, so nothing was placed.");
    expect(say({ code: "verify_door_missing", message: "", levelId: id, elementId: "d1" })).toBe(
      "The build has no piece for the door between Cistern and room 7.",
    );
    // core's own sentence, where it says more: the id goes, the cell gets the map's own name
    const b = level(p).bounds;
    expect(
      say({
        code: "feature_not_at_wall",
        message: `The bookshelf "shelf_mid" stands in the middle of the floor at ${b.x + 5},${b.y + 4}, not against a wall.`,
        levelId: id,
        elementId: "shelf_mid",
      }),
    ).toBe("The bookshelf stands in the middle of the floor at F5, not against a wall.");
    // a piece the room's own furnishing made is not the room
    for (const elementId of ["cistern~room#21", "cistern"])
      expect(say({ code: "verify_prop_nudged", message: "", levelId: id, elementId })).toBe(
        "Something in Cistern had to be moved a little, out of a wall.",
      );
  });

  it("call water water, not a chasm, and say how far a river lies from where it was planned", () => {
    const river = (points: Array<[number, number]>): MapPlan => {
      const p = JSON.parse(glen) as MapPlan;
      const l = level(p);
      Object.assign(p, { generator: 9, levels: [l], links: [] });
      Object.assign(l, {
        areas: [],
        openings: [],
        features: [],
        structures: [],
        stamps: [],
        lines: [],
        stalls: [],
      });
      l.bounds = { x: 0, y: 0, w: 40, h: 30 };
      l.terrain = [{ id: "s", op: "chasm", points, width: 3, depth: 1, floor: "water_deep", meander: 0 }];
      return p;
    };
    const bowed = river([[0, 14], [14, 29], [26, 29], [39, 14]]); // prettier-ignore
    expect(lines(bowed)).toContain(
      "The river runs up to 5 tiles from where it was planned, because it winds and keeps off the edges of the map.",
    );
    expect(lines(river([[10, 14], [28, 15]]))).toContain(
      "The river runs on to the edge of the map, past where it was planned to end.",
    ); // prettier-ignore
    const words = issueWords(bowed)({ code: "no_effect", message: 'chasm "s" cut nothing', elementId: "s" });
    expect(words).toBe("The water didn't change anything on the map.");
  });

  it("leave no id, code or cell number in what a real plan is told", () => {
    const broken = plan((x) => {
      const l = level(x);
      l.openings = l.openings.slice(2);
      l.features.push({ id: "shelf_mid", type: "bookshelf", at: [l.bounds.x + 8, l.bounds.y + 8] });
      l.terrain.push({ id: "rocks", op: "scatter", feature: "rock", density: 0, minSpacing: 1 });
    });
    const whole = plan();
    const palettes = bundledPalettes();
    const build = compileResolved(resolvePlan(whole, palettes), palettes, slabCodec, { plan: whole });
    const said = [...lines(broken), ...build.diagnostics.map(issueWords(whole))];
    expect(said.length).toBeGreaterThan(5);
    for (const line of said) expect(line).not.toMatch(/"[a-z0-9_~#]+"|[a-z]_[a-z]|\d,\d|undefined/);
  });
});

describe("core's own findings", () => {
  const read = (raw: string, change: (l: MapPlan["levels"][number]) => void = () => undefined): MapPlan => {
    const p = JSON.parse(raw) as MapPlan;
    change(p.levels[0] as MapPlan["levels"][number]);
    return p;
  };
  /** What the GM reads of each finding with this code. */
  const said = (p: MapPlan, code: string): string[] =>
    validatePlan(p, planRules(bundledPalettes()))
      .issues.filter((i) => i.code === code)
      .map(issueWords(p));
  const statue = (x: number, y: number) => ({
    id: "blocker",
    type: "statue" as const,
    at: [x, y] as [number, number],
  });
  const DRY = "Some dry floor lies lower than the water on this level, so TaleSpire's water would cover it.";

  it("tell a channel that is only dug deeper from water that floods a floor or stays dry", () => {
    const brook = read(rooms, (l) => {
      l.terrain = [
        {
          id: "brook",
          op: "chasm",
          points: [
            [0, 7],
            [13, 7],
          ],
          width: 1,
          depth: 0.5,
          floor: "water_shallow",
        },
      ];
    });
    expect(said(brook, "water_level")).toEqual([
      "A water channel was made a little deeper than planned (1 tile), so that TaleSpire's water stays in it.",
    ]);
    expect(said(read(grotto), "water_level")).toEqual([DRY]);
    expect(said(read(glen), "water_level")).toEqual([
      "Some of the water lies too high for TaleSpire's one water level, and would look dry.",
    ]);
  });

  it("tell a corridor that is too narrow at a spot from a shape that can't be drawn", () => {
    const tight = read(rooms, (l) => {
      const room = (id: string, x: number) =>
        ({ id, kind: "room", shape: { type: "rect", x, y: 3, w: 2, h: 2 } }) as const;
      l.areas = [
        {
          id: "passage",
          kind: "corridor",
          name: "Long Passage",
          shape: { type: "rect", x: 5, y: 1, w: 1, h: 6 },
        },
        room("west", 3),
        room("east", 6),
      ];
      l.openings = [];
      l.features = [];
    });
    expect(said(tight, "shape_invalid")).toEqual([
      "Long Passage is too narrow at one spot: its walls leave no clear floor there.",
    ]);
    const slanted = read(rooms, (l) => {
      l.walls = [
        {
          id: "slant",
          op: "add",
          points: [
            [2, 2],
            [4, 5],
          ],
        },
      ];
    });
    expect(said(slanted, "shape_invalid")).toEqual(["The wall can't be drawn in the shape it was given."]);
  });

  it("name a building's own door by the building, and a corridor's end by the corridor", () => {
    expect(
      said(
        read(street, (l) => l.features.push(statue(7, 9))),
        "opening_blocked",
      ),
    ).toEqual([
      "The door of Hollin house cannot be used from Hollin house: the statue stands right in front of it at H10.",
    ]);
    // (a ruin's doorway has no door in it: core calls its kind "open")
    expect(
      said(
        read(ruins, (l) => l.features.push(statue(53, 9))),
        "opening_blocked",
      ),
    ).toEqual([
      "The opening of Ruined house cannot be used from outside: the statue stands right in front of it at BB10.",
    ]);
    // (the tunnel has neither name nor number: core says its id)
    expect(
      said(
        read(cave, (l) => l.features.push(statue(22, 12))),
        "opening_blocked",
      ),
    ).toEqual([
      "The opening of the corridor cannot be used from the corridor: the statue stands right in front of it at W13.",
    ]);
    expect(
      said(
        read(cave, (l) => l.features.push(statue(18, 12))),
        "unreachable",
      ),
    ).toContain("The corridor can't be reached on foot: the statue blocks the only way in at S13.");
  });

  it("tell a part that is missing from one that is built in another way", () => {
    expect(said(read(ferry), "object_part_unbuilt")).toEqual([
      "Part of an object couldn't be built, so it is missing.",
    ]);
    expect(
      issueWords(read(ferry))({
        code: "object_part_unbuilt",
        message: 'object "ferry" part "guns" was built 3 of 4, not as asked: the side holds no more',
      }),
    ).toBe("Part of an object isn't built quite as asked.");
  });
});

it("Ask Claude to fix still sends core's own message and hint", () => {
  const p = plan();
  const issue = {
    severity: "warning",
    code: "no_effect",
    message: 'scatter "rocks" placed no rock',
    hint: "widen the shape",
  } as const;
  expect(issueItems(p, [issue], "warning", true)[0]?.message).toBe(
    "Something didn't fit, so nothing was placed.",
  );
  askToFix(p, [issue]);
  expect(useChat.getState().draft).toBe(
    'Please fix this problem in the plan: scatter "rocks" placed no rock — suggested fix: widen the shape',
  );
});
