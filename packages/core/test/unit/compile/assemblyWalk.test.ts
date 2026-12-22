/**
 * The switch `assemblyWalk` in a build and in the write result (compile/verify/assemblyWalk.ts, agent/assemblyCheck.ts):
 * a way that fails is a warning and a floor nobody reaches a note at each placement, over the floor it stands on; a
 * lifted placement hangs without a warning; generator 8 says none of it.
 */
import { describe, expect, it } from "vitest";
import type { Assembly, GeneratorVersion, MapPlan } from "../../../src/contracts/plan";
import { checkAssemblyOnProbes } from "../../../src/agent/assemblyCheck";
import { realize, verifyBuild } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const palettes = bundledPalettes();
/** The fixture's shelter (its paving's top is a floor), placed west, changed by `edit`. */
function plan(
  generator: GeneratorVersion,
  edit: (a: Assembly, p: MapPlan) => void = () => undefined,
): MapPlan {
  const p = loadPlan("assembly-ground", { generator });
  const a = p.assemblies?.find((x) => x.id === "shelter");
  if (!a) throw new Error("the fixture has no shelter");
  edit(a, p);
  return p;
}
const lifted =
  (lift: number) =>
  (_: Assembly, p: MapPlan): void => {
    for (const s of p.levels[0]?.stamps ?? []) if (s.id === "shelter_west") s.lift = lift;
  };
function found(p: MapPlan, code: string): Array<[severity: string, message: string]> {
  const r = resolvePlan(p, palettes);
  return verifyBuild(r, realize(r, palettes), palettes, { plan: p })
    .diagnostics.filter((d) => d.code === code && d.elementId === "shelter_west")
    .map((d) => [d.severity, d.message]);
}
/** Its front half, clear of the barrels and the crate. */
const deck: Assembly["decks"] = [{ x0: -1.4, z0: -1.2, x1: 1.4, z1: 0, y: 0.25 }];

describe("verify_assembly_walk", () => {
  it("a floor on the ground is reached; lifted out of reach it is a note, at that placement alone", () => {
    const floor = (a: Assembly): void => {
      a.decks = deck;
    };
    expect(found(plan(9, floor), "verify_assembly_walk")).toEqual([]);
    const up = plan(9, (a, p) => {
      floor(a);
      lifted(2)(a, p);
    });
    expect(found(up, "verify_assembly_walk")).toEqual([
      ["info", "people reach none of the floor of shelter_west at height 0.25: nothing leads up to it"],
    ]);
  });

  it("a way that fails is a warning, and in the write result a walk finding", () => {
    const p = plan(9, (a) => {
      a.ways = [{ from: [0, 0.25, 0], to: [0, 3, 0] }];
    });
    const why =
      /^the way of shelter\w* from \(0, 0\.25, 0\) to \(0, 3, 0\) fails: there is nothing to hold between /;
    expect(found(p, "verify_assembly_walk")).toEqual([["warning", expect.stringMatching(why) as string]]);
    expect(checkAssemblyOnProbes(p, "shelter")?.findings).toMatchObject([
      { code: "walk", text: expect.stringMatching(why) as string },
    ]);
  });

  it("a lifted placement is meant to hang: a note from generator 9, a warning at 8", () => {
    for (const [g, severity] of [
      [8, "warning"],
      [9, "info"],
    ] as const)
      expect(found(plan(g, lifted(1)), "verify_assembly_floating").map(([s]) => s)).toEqual([severity]);
  });

  it("the write result says where people can go, from where it is placed; generator 8 says nothing", () => {
    const people = (p: MapPlan): string[] | undefined => checkAssemblyOnProbes(p, "shelter")?.people;
    expect(people(plan(9))?.join(" ")).toMatch(/A floor at 0\.25, [\d.]+ square tiles: reached\./);
    const up = plan(9, (a, p) => {
      a.decks = deck;
      for (const s of p.levels[0]?.stamps ?? []) s.lift = 3;
    });
    expect(people(up)?.join(" ")).toMatch(/A floor at 0\.25, .*NOT reached, nothing leads up to it\./);
    expect(people(plan(8))).toBeUndefined();
  });
});
