/**
 * Plan vocabulary a later generator added (plan/generator.ts VOCABULARY), used in a plan for an earlier generator. One
 * rule for every kind of word: validation refuses it with code `schema`, which is what the released generators did
 * before the word existed (their schema did not know it), so released plans validate exactly as they did when shipped.
 */
import { describe, expect, it } from "vitest";
import {
  GENERATOR_VERSIONS,
  type Assembly,
  type AssemblyPart,
  type MapPlan,
} from "../../../src/contracts/plan";
import { STRUCTURE_ONLY, VOCABULARY_SINCE, validatePlan } from "../../../src/plan";
import { loadPlan } from "../../fixtures";

type Level = MapPlan["levels"][number];

/** single-room at `generator`, with `use` applied to its one level (and the plan). */
function planWith(generator: number, use: (level: Level, plan: MapPlan) => void): MapPlan {
  const plan = structuredClone<MapPlan>(loadPlan("single-room"));
  plan.generator = generator as MapPlan["generator"];
  use(plan.levels[0] as Level, plan);
  return plan;
}

/** An assembly whose one line, inside a group, is written with `more`. */
const curve = (more: object): Assembly => ({
  id: "line",
  name: "line",
  pieces: { log: "00000000-0000-4000-8000-000000000001" },
  parts: [
    {
      op: "group",
      at: [0, 0, 0],
      parts: [
        {
          op: "along",
          piece: "log",
          path: [
            [0, 0],
            [2, 1],
            [4, 0],
          ],
          ...more,
        },
      ],
    },
  ],
});

/**
 * Every vocabulary kind, with one way a plan uses a word of it and the path validation names; `from`: the first
 * generator that knows what the word stands in (an earlier one refuses that whole).
 */
const USES: Record<
  string,
  { word: string; use: (level: Level, plan: MapPlan) => void; path: string; from?: number }
> = {
  "plan field": {
    word: "assemblies",
    use: (_, p) => {
      p.assemblies = [];
    },
    path: "/assemblies",
  },
  "feature type (a feature)": {
    word: "clutter",
    use: (l) => l.features.push({ id: "extra", type: "clutter", at: [4, 6] }),
    path: `/levels/0/features/FEATURE/type`,
  },
  "feature type (a scatter op)": {
    word: "shelf_line",
    use: (l) => l.terrain.push({ id: "sc", op: "scatter", feature: "shelf_line", density: 0.1 }),
    path: "/levels/0/terrain/0/feature",
  },
  "level field": {
    word: "roomDress",
    use: (l) => {
      l.roomDress = false;
    },
    path: "/levels/0/roomDress",
  },
  "area field": {
    word: "purpose",
    use: (l) => {
      (l.areas[0] as Level["areas"][number]).purpose = "storeroom";
    },
    path: "/levels/0/areas/0/purpose",
  },
  "a field of an assembly's part": {
    word: "along smooth",
    use: (_, p) => {
      p.assemblies = [curve({ smooth: true })];
    },
    path: "/assemblies/0/parts/0/parts/0/smooth",
    from: 8,
  },
  "a form of an assembly's field": {
    word: "along arc",
    use: (_, p) => {
      p.assemblies = [curve({ path: { centre: [0, 0, 0], radius: 2, axis: "z" } })];
    },
    path: "/assemblies/0/parts/0/parts/0/path",
    from: 8,
  },
  "an operator of an assembly": {
    word: "sweep",
    use: (_, p) => {
      const body: AssemblyPart = { op: "sweep", piece: "log", path: [[0, 3, 0]], radius: 2 };
      p.assemblies = [{ ...curve({}), parts: [body] }];
    },
    path: "/assemblies/0/parts/0/op",
    from: 8,
  },
  "a field of an assembly": {
    word: "ways",
    use: (_, p) => {
      p.assemblies = [{ ...curve({}), ways: [{ from: [0, 0, -2], to: [0, 0, 2] }] }];
    },
    path: "/assemblies/0/ways",
    from: 8,
  },
};

const refusals = (plan: MapPlan): Array<{ severity: string; code: string; path: string | undefined }> =>
  validatePlan(plan, STRUCTURE_ONLY)
    .issues.filter((i) => /needs generator/.test(i.message))
    .map((i) => ({ severity: i.severity, code: i.code, path: i.path }));

describe("vocabulary of a later generator", () => {
  it("the cases cover every vocabulary kind", () => {
    const words = Object.values(USES).map((u) => u.word);
    for (const kind of Object.keys(VOCABULARY_SINCE) as Array<keyof typeof VOCABULARY_SINCE>)
      expect(
        words.some((w) => VOCABULARY_SINCE[kind][w] !== undefined),
        kind,
      ).toBe(true);
  });

  for (const [name, { word, use, path, from = 1 }] of Object.entries(USES)) {
    const kinds = Object.values(VOCABULARY_SINCE) as Array<Readonly<Record<string, number>>>;
    const since = kinds.map((k) => k[word]).find((v) => v !== undefined) ?? 4;
    it(`${name}: refused below its generator, code schema`, () => {
      for (const g of GENERATOR_VERSIONS.filter((v) => v >= from && v < since)) {
        const plan = planWith(g, use);
        const at = path.replace("FEATURE", String((plan.levels[0] as Level).features.length - 1));
        expect(validatePlan(plan, STRUCTURE_ONLY).ok, `generator ${g}`).toBe(false);
        expect(refusals(plan), `generator ${g}`).toEqual([{ severity: "error", code: "schema", path: at }]);
        const issue = validatePlan(plan, STRUCTURE_ONLY).issues.find((i) => i.path === at);
        expect(issue?.message).toMatch(
          new RegExp(`${word} needs generator ${since}; this plan is generator ${g}$`),
        );
        expect(issue?.hint).toMatch(
          new RegExp(`^set the plan generator to ${since} \\(new plans have it\\), or `),
        );
      }
    });

    it(`${name}: accepted from its generator on`, () => {
      for (const g of GENERATOR_VERSIONS.filter((v) => v >= since))
        expect(refusals(planWith(g, use)), `generator ${g}`).toEqual([]);
    });
  }

  it("words every generator knows are never refused", () => {
    const plan = planWith(3, (l) => {
      l.features.push({ id: "extra", type: "chest", at: [4, 6] });
      l.terrain.push({ id: "sc", op: "scatter", feature: "rubble", density: 0.1 });
    });
    expect(refusals(plan)).toEqual([]);
  });
});
