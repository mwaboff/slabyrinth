/**
 * Composed objects in the plans a model writes (generator 7), each rule held by a case that fails without it:
 * - the natural harbour (a ground level with an area of water and the ship in it) builds clean: the water gives way to
 *   the hull (its cells under the hull cut, a bed under the keel), one water plane, the hull above the water's tiles;
 *   water too shallow for the hull and an object on dry land are errors in the object's terms;
 * - every pair of forms on one board floats on one plane: each keel under it, each deck over it;
 * - a build of one plan level is the whole object everywhere: resolve, realize, the estimate and the chunks;
 * - a mast placed anywhere along a hull keeps the site's doors clear, or the issue names it;
 * - a part built short of what it asked says so; a feature the hull covers is reported; a mast through a floor that is
 *   not the object's is reported;
 * - no text that reaches the model or the GM names a site-made id or a path the plan does not have;
 * - an object's own pieces raise no floor or level-above findings in verify; landingsOf never throws.
 */
import { describe, expect, it } from "vitest";
import { createToolExecutor, type AgentToolContext } from "../../../src/agent";
import { estimate } from "../../../src/compile";
import { createCompilePlan } from "../../../src/compile/compile";
import { realize } from "../../../src/compile";
import { verifyBuild } from "../../../src/compile/verify/verify";
import type { ComposedObject, MapPlan, ObjectForm, ObjectPart } from "../../../src/contracts/plan";
import { loadPalettes } from "../../../src/palette";
import { validatePlan } from "../../../src/plan";
import { checkPlayability, planRules, resolvePlan } from "../../../src/resolve";
import { expandObjectSites } from "../../../src/resolve/objectSite";
import { planObjectSpecs, withoutObjects } from "../../../src/resolve/objects";
import { slabCodec } from "../../../src/slab";
import { loadPlan } from "../../fixtures";

const cat = loadPalettes();
const rules = planRules(cat);
const exec = createToolExecutor();

const SHIP: ObjectPart[] = [
  { id: "hull", make: "shell" },
  { id: "foremast", make: "mast", at: { along: 0.74 }, size: { height: 18 } },
  { id: "mainmast", make: "mast", at: { along: 0.42 }, size: { height: 21 } },
  { id: "coils", make: "fitting", at: { on: "mainmast", where: "foot" }, opts: { fitting: "coils" } },
  { id: "lamps", make: "fitting", opts: { fitting: "lantern" } },
];
const BOAT: ObjectPart[] = [
  { id: "hull", make: "shell" },
  { id: "seats", make: "fitting", opts: { fitting: "thwarts" } },
];
const BARGE: ObjectPart[] = [
  { id: "hull", make: "shell" },
  { id: "lamps", make: "fitting", opts: { fitting: "lantern" } },
];
const PARTS: Record<ObjectForm, ObjectPart[]> = { deep: SHIP, flat: BARGE, open: BOAT };

/** A ground level: a quay along the north, the water south of it at `depth` (floorHeight), the objects in it. */
function harbour(
  objects: ComposedObject[],
  depth = -1.5,
  extra: Partial<MapPlan["levels"][number]> = {},
): MapPlan {
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "objects-in-play",
    title: "harbour",
    kind: "town",
    seed: 31,
    theme: "wood_town",
    entryLevel: "port",
    levels: [
      {
        id: "port",
        name: "Port",
        elevation: 0,
        outline: "rect",
        bounds: { x: 0, y: 0, w: 60, h: 34 },
        base: { type: "ground", material: "dirt" },
        areas: [
          {
            id: "quay",
            kind: "courtyard",
            name: "Quay",
            shape: { type: "rect", x: 0, y: 0, w: 60, h: 8 },
            floor: "flagstone",
            walls: "none",
          },
          {
            id: "sea",
            kind: "courtyard",
            name: "Harbour water",
            shape: { type: "rect", x: 0, y: 8, w: 60, h: 26 },
            floor: "water_deep",
            walls: "none",
            floorHeight: depth,
          },
        ],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
        objects,
        ...extra,
      },
    ],
    links: [],
  };
}

const ship = (o: Partial<ComposedObject> = {}): ComposedObject => ({
  id: "ship",
  at: [22, 13],
  heading: 90,
  boardFrom: "left",
  body: { length: 26, form: "deep" },
  parts: SHIP,
  ...o,
});

const errorsOf = (plan: MapPlan): string[] => {
  const v = validatePlan(plan, rules).issues.filter((i) => i.severity === "error");
  const r = resolvePlan(plan, cat);
  const d = verifyBuild(r, realize(r, cat), cat, { plan }).diagnostics.filter((x) => x.severity === "error");
  return [...v.map((i) => `${i.code} ${i.message}`), ...d.map((x) => `${x.code} ${x.message}`)];
};

describe("the natural harbour", () => {
  it("builds clean: the water gives way to the hull, one water plane, the hull above the water's tiles", () => {
    const plan = harbour([
      ship(),
      { id: "boat", at: [46, 12], heading: 90, body: { length: 6, form: "open" }, parts: BOAT },
    ]);
    expect(errorsOf(plan)).toEqual([]);
    const r = resolvePlan(plan, cat);
    // one plane on every level
    expect(new Set(r.levels.flatMap((l) => (l.waterLevel === undefined ? [] : [l.waterLevel])))).toEqual(
      new Set([-0.75]),
    );
    // nothing of the map inside the hull: the water's cells under it have no floor on the port level
    const port = r.levels.find((l) => l.id === "port");
    const ex = expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat);
    const s = ex.sites.find((x) => x.spec.id === "ship");
    expect(s?.hullLevel).toBe("port~bed");
    const bed = ex.plan.levels.find((l) => l.id === "port~bed");
    expect(bed?.elevation).toBeLessThan((s?.keel ?? 0) - 0.25 - 0.49);
    const cut = (port?.areas ?? []).find((a) => a.id === "ship~~water");
    expect(cut?.cellCount ?? 0).toBeGreaterThan(0);
    // the deck stands over the plane, the water's tiles under it: some hull above the tiles
    expect((s?.deckTop ?? 0) - (s?.waterline ?? 0)).toBeGreaterThan(1);
    // the water cut and the bed are ground, not places: the walk says nothing of any severity about them
    const play = checkPlayability(plan, r).filter((i) => /~~(water|bed)$/.test(i.elementId ?? ""));
    expect(play.map((i) => `${i.code} ${i.elementId ?? ""}`)).toEqual([]);
  });

  it("refuses water too shallow for the hull, and an object on dry land, in the object's terms", () => {
    const shallow = validatePlan(harbour([ship()], 0), rules).issues.filter(
      (i) => i.code === "object_invalid",
    );
    expect(shallow.map((i) => i.message)).toEqual([expect.stringMatching(/too shallow for a deep hull/)]);
    expect(shallow[0]?.hint).toMatch(/floorHeight of -1\.5 or lower/);
    // a ship on a field: the "sea" is grass at the quay's height
    const field = harbour([ship()]);
    const sea = (field.levels[0] as MapPlan["levels"][number]).areas[1] as {
      floor: string;
      floorHeight?: number;
    };
    sea.floor = "grass";
    delete sea.floorHeight;
    const ashore = validatePlan(field, rules).issues.filter((i) => i.code === "object_invalid");
    expect(ashore.map((i) => i.message)).toEqual([expect.stringMatching(/is not over water/)]);
  });
});

describe("every pair of forms on one board floats on one plane", () => {
  const forms: ObjectForm[] = ["deep", "flat", "open"];
  for (const a of forms)
    for (const b of forms)
      if (a <= b)
        it(`${a} beside ${b}`, () => {
          const len = (f: ObjectForm): number => (f === "deep" ? 24 : f === "flat" ? 16 : 6);
          const plan = harbour([
            { id: "one", at: [16, 13], heading: 90, body: { length: len(a), form: a }, parts: PARTS[a] },
            { id: "two", at: [44, 13], heading: 90, body: { length: len(b), form: b }, parts: PARTS[b] },
          ]);
          const ex = expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat);
          const plane = ex.sites[0]?.waterline;
          for (const s of ex.sites) {
            expect(s.waterline, s.spec.id).toBe(plane);
            expect(s.keel, s.spec.id).toBeLessThan(s.waterline);
            expect(s.deckTop, s.spec.id).toBeGreaterThan(s.waterline);
          }
        });
});

describe("a build of one plan level is its whole objects", () => {
  it("resolve, realize, the estimate and the chunks count the same pieces as the whole build", () => {
    const plan = loadPlan("gull-wharf-natural-v1");
    const whole = resolvePlan(plan, cat);
    const one = resolvePlan(plan, cat, { levels: ["harbour"] });
    expect(one.levels.map((l) => l.id).sort()).toEqual(whole.levels.map((l) => l.id).sort());
    const all = estimate(whole, cat, { plan });
    const part = estimate(one, cat, { plan, levels: ["harbour"] });
    expect(part.totalAssets).toBe(all.totalAssets);
    const compile = createCompilePlan({ resolvePlan });
    const b1 = compile(plan, cat, slabCodec, { levels: ["harbour"] });
    const b2 = compile(plan, cat, slabCodec);
    expect(b1.stats.totalAssets).toBe(b2.stats.totalAssets);
  });
});

describe("a mast anywhere along the hull keeps the site's doors clear", () => {
  for (const length of [22, 30])
    it(`a mast at every along on a deep hull ${length} long: no error, or an issue naming the mast`, () => {
      const bad: string[] = [];
      for (let k = 2; k <= 98; k += 4) {
        const along = k / 100;
        const plan = harbour([
          ship({
            body: { length, form: "deep" },
            parts: [
              { id: "hull", make: "shell" },
              { id: "mizzen", make: "mast", at: { along }, size: { height: 14 } },
            ],
          }),
        ]);
        const errors = validatePlan(plan, rules).issues.filter(
          (i) => i.severity === "error" && !i.message.includes('"mizzen"'),
        );
        if (errors.length > 0) bad.push(`${along}: ${errors.map((e) => e.message).join("; ")}`);
      }
      expect(bad).toEqual([]);
    });
});

describe("what was asked against what was built", () => {
  it("a bay row built short says how many fit, and the outline shows it", async () => {
    const plan = harbour([
      ship({
        parts: [
          { id: "hull", make: "shell" },
          { id: "mainmast", make: "mast", at: { along: 0.45 }, size: { height: 18 } },
          { id: "guns", make: "bay_row", opts: { bay: "guns" }, repeat: { count: 12 } },
        ],
      }),
    ]);
    const r = resolvePlan(plan, cat);
    const short = r.issues.filter((i) => i.code === "object_part_unbuilt");
    expect(short.map((i) => i.message)).toEqual([
      expect.stringMatching(/part "guns" was built \d a side of the 12 asked, not as asked: /),
    ]);
    const outline = text(await exec(ctx(plan), "view_plan", { format: "outline" }));
    expect(outline).toMatch(/guns:bay_row repeat=12 bay=guns -> built \d a side of the 12 asked/);
  });

  it("a feature under the hull is reported against the feature", () => {
    const plan = harbour([ship()]);
    const port = plan.levels[0] as MapPlan["levels"][number];
    port.features.push({ id: "lost_crate", type: "crate", at: [22, 13] });
    const found = validatePlan(plan, rules).issues.filter((i) => i.elementId === "lost_crate");
    expect(found.map((i) => [i.code, i.path])).toEqual([["feature_blocked", "/levels/0/features/0"]]);
    expect(found[0]?.message).toMatch(/inside object "ship"/);
  });

  it("a mast through a floor that is not the object's is reported against the object", () => {
    const plan = harbour([ship()]);
    plan.levels.push({
      id: "walk",
      name: "High walk",
      elevation: 6,
      bounds: { x: 0, y: 0, w: 60, h: 34 },
      base: { type: "void" },
      areas: [
        {
          id: "bridge",
          kind: "courtyard",
          name: "Walk",
          shape: { type: "rect", x: 10, y: 11, w: 30, h: 4 },
          floor: "wood_plank",
          walls: "none",
        },
      ],
      openings: [],
      walls: [],
      features: [],
      terrain: [],
      labels: [],
    });
    const found = resolvePlan(plan, cat).issues.filter((i) => i.code === "object_overlaps_structure");
    expect(
      found.map((i) => [i.elementId, i.levelId]),
      found.map((i) => i.message).join(" | "),
    ).toEqual([["ship", "walk"]]);
  });
});

function ctx(plan: MapPlan): AgentToolContext {
  return {
    plan,
    head: 3,
    brief: {},
    renderImage: null,
    estimate: (p, levels) =>
      estimate(resolvePlan(p, cat, levels ? { levels } : {}), cat, {
        plan: p,
        ...(levels ? { levels } : {}),
      }),
    catalog: { themes: [{ id: "wood_town", name: "Wood town" }], featureCoverage: () => ({}) },
    newSeed: () => 1,
    newPlanId: () => "00000000-0000-4000-8000-000000000009",
    palettes: cat,
    nextVersion: 4,
  };
}
const text = (o: { content: Array<{ type: string; text?: string }> }): string =>
  o.content.map((c) => c.text ?? "").join("\n");

/** Every path written in a text, and whether the plan has it. */
const foreignPaths = (plan: MapPlan, t: string): string[] =>
  [...t.matchAll(/\/levels\/-?\d+(?:\/[A-Za-z]+\/-?\d+)*/g)]
    .map((m) => m[0])
    .filter((p) => !pointsInto(plan, p));
function pointsInto(plan: MapPlan, path: string): boolean {
  let cur: unknown = plan;
  for (const k of path.split("/").slice(1)) {
    if (cur === null || typeof cur !== "object" || !(k in (cur as Record<string, unknown>))) return false;
    cur = (cur as Record<string, unknown>)[k];
  }
  return true;
}

describe("no text reaches the model or the GM with a site-made id or a path the plan lacks", () => {
  const plans: Array<[string, MapPlan]> = [
    ["tern cove", loadPlan("tern-cove-landing-v1")],
    ["gull wharf", loadPlan("gull-wharf-natural-v1")],
    ["no gangway", harbour([ship({ boardFrom: "right" })])],
    ["shallow water", harbour([ship()], 0)],
    [
      "over a room",
      (() => {
        const p = harbour([ship()]);
        (p.levels[0] as MapPlan["levels"][number]).areas.push({
          id: "shed",
          kind: "room",
          name: "Shed",
          shape: { type: "rect", x: 20, y: 12, w: 3, h: 3 },
          floor: "wood_plank",
        });
        return p;
      })(),
    ],
  ];
  for (const [name, plan] of plans)
    it(name, async () => {
      const texts: string[] = [];
      const c = ctx(plan);
      texts.push(text(await exec(c, "view_plan", { format: "outline" })));
      for (const lv of plan.levels)
        texts.push(text(await exec(c, "view_plan", { format: "ascii", level: lv.id })));
      texts.push(text(await exec(c, "compile_preview", {})));
      texts.push(
        text(
          await exec(c, "edit_plan", {
            baseVersion: 3,
            summary: "notes",
            changes: [],
            ops: [{ op: "update", id: plan.levels[0]?.id, set: { notes: "x" } }],
          }),
        ),
      );
      const bundle = createCompilePlan({ resolvePlan })(plan, cat, slabCodec);
      texts.push(
        bundle.instructions,
        ...bundle.diagnostics.map(
          (d) => `${d.message} ${d.hint ?? ""} ${d.levelId ?? ""} ${d.elementId ?? ""}`,
        ),
      );
      const all = texts.join("\n");
      expect(all.match(/\b[a-z][a-z0-9_]*~+[a-z0-9]/g) ?? [], name).toEqual([]);
      expect(foreignPaths(plan, all), name).toEqual([]);
    });
});

describe("an object's own pieces in verify; the quay never throws", () => {
  it("an open boat afloat raises no floor findings for its own pieces", () => {
    // (over open air: a deck level over a bed level far down, the boat on the board's water plane over it)
    const plan = loadPlan("tern-cove-landing-v1");
    const landing = plan.levels.find((l) => l.id === "landing") as MapPlan["levels"][number];
    landing.objects = [
      ...(landing.objects ?? []),
      { id: "boat", at: [10, 22], heading: 90, body: { length: 6, form: "open" }, parts: BOAT },
    ];
    const r = resolvePlan(plan, cat);
    const d = verifyBuild(r, realize(r, cat), cat, { plan }).diagnostics;
    expect(
      d.filter(
        (x) => /prop_no_floor|prop_floating|prop_sunk/.test(x.code) && x.elementId?.startsWith("boat"),
      ),
    ).toEqual([]);
  });

  it("no piece of an object's body is reported rising into its own storeys", () => {
    for (const seed of [2027808452, 922480359, 31]) {
      const plan = { ...loadPlan("tern-cove-landing-v1"), seed };
      const r = resolvePlan(plan, cat);
      const d = verifyBuild(r, realize(r, cat), cat, { plan }).diagnostics;
      expect(
        d.filter((x) => x.code === "verify_pokes_into_level_above").map((x) => x.message),
        String(seed),
      ).toEqual([]);
    }
  });

  it("a quay of a floor the schema does not know never throws in the site stage", () => {
    const plan = harbour([ship()]);
    const port = plan.levels[0] as MapPlan["levels"][number];
    (port.areas[0] as { floor: string }).floor = "not_a_material";
    expect(() => expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat)).not.toThrow();
  });
});
