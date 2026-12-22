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
import inn from "../../../../../../packages/core/test/fixtures/plans/inn-interior-v1.json?raw";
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
