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
import { compileResolved, createCompilePlan } from "../../../src/compile/compile";
import { realize } from "../../../src/compile";
import { verifyBuild } from "../../../src/compile/verify/verify";
import type { ComposedObject, MapPlan, ObjectForm, ObjectPart } from "../../../src/contracts/plan";
import { loadPalettes } from "../../../src/palette";
import { validatePlan } from "../../../src/plan";
import { checkPlayability, planRules, resolvePlan } from "../../../src/resolve";
import { expandObjectSites } from "../../../src/resolve/objectSite";
import { planObjectSpecs, withoutObjects } from "../../../src/resolve/objects";
import { decodeDetailed, slabCodec } from "../../../src/slab";
import { minOf } from "../../../src/util/lists";
import { isSiteGround, objectOf } from "../../../src/objects";
import { reviewDesign } from "../../../src/review/review";
import { loadPlan } from "../../fixtures";
import { OBJECT_SETTINGS } from "../../fixtures/objectSettings";
import type { CompileDiagnostic } from "../../../src/contracts/compiler";
import { WATER_LAYOUTS, waterScene } from "../../fixtures/waterLayouts";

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
const PARTS: Record<ObjectForm, ObjectPart[]> = {
  deep: SHIP,
  flat: BARGE,
  open: BOAT,
  raft: [{ id: "deck", make: "shell" }],
};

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

  it("a boat alone in water half a tile down builds clean; water_shallow as deep as a ship needs takes one", () => {
    expect(
      errorsOf(
        harbour(
          [{ id: "boat", at: [30, 14], heading: 90, body: { length: 6, form: "open" }, parts: BOAT }],
          -0.5,
        ),
      ),
    ).toEqual([]);
    const plan = harbour([ship()]);
    ((plan.levels[0] as MapPlan["levels"][number]).areas[1] as { floor: string }).floor = "water_shallow";
    // (the depth is the water's bed, its floorHeight, whatever its floor's name)
    expect(errorsOf(plan)).toEqual([]);
  });
});

/** A plan as the model writes it for create_plan: without the fields the app fills (schema, generator, id, seed). */
function authoredOf(plan: MapPlan): Record<string, unknown> {
  const app = new Set(["schema", "generator", "id", "seed"]);
  return Object.fromEntries(Object.entries(plan).filter(([k]) => !app.has(k)));
}

describe("water written as the objects text says asks no way on foot, and every tool says so alike", () => {
  for (const withShip of [false, true])
    it(`deep water under a quay${withShip ? ", a ship in it" : ""}: create_plan, edit_plan and view_plan agree`, async () => {
      const plan = harbour(withShip ? [ship()] : []);
      if (!withShip) delete (plan.levels[0] as MapPlan["levels"][number]).objects;
      const authored = authoredOf(plan);
      const checks = (t: string): string => t.split("\n").find((l) => l.startsWith("CHECKS")) ?? t;
      const created = text(
        await exec(ctx(null), "create_plan", { plan: authored, summary: "s", replace: false }),
      );
      const stored = (await exec(ctx(null), "create_plan", {
        plan: authored,
        summary: "s",
        replace: false,
      })) as {
        newPlan?: { plan: MapPlan };
      };
      const head = stored.newPlan?.plan as MapPlan;
      const viewed = text(await exec(ctx(head), "view_plan", { format: "outline" }));
      const edited = text(
        await exec(ctx(head), "edit_plan", {
          baseVersion: 3,
          summary: "n",
          changes: [],
          ops: [{ op: "update", id: "port", set: { notes: "x" } }],
        }),
      );
      expect(edited).not.toMatch(/can't be reached on foot/);
      expect(viewed).not.toMatch(/can't be reached on foot/);
      expect([checks(created), checks(viewed)]).toEqual([checks(edited), checks(edited)]);
    });

  it("a terrace with no way up: create_plan says what edit_plan and view_plan say (the stored, numbered plan)", async () => {
    const plan = harbour([]);
    const port = plan.levels[0] as MapPlan["levels"][number];
    delete port.objects;
    port.areas.push({
      id: "terrace",
      kind: "courtyard",
      name: "Terrace",
      shape: { type: "rect", x: 20, y: 2, w: 6, h: 4 },
      floor: "flagstone",
      walls: "none",
      floorHeight: 1.5,
    });
    const authored = authoredOf(plan);
    // (a numbered room nobody reaches is an error, an unnumbered one a warning: the counts say which plan was checked)
    const lines = (t: string): string[] => t.split("\n").filter((l) => l.startsWith("CHECKS"));
    const out = await exec(ctx(null), "create_plan", { plan: authored, summary: "s", replace: false });
    const head = (out as { newPlan?: { plan: MapPlan } }).newPlan?.plan as MapPlan;
    const viewed = lines(text(await exec(ctx(head), "view_plan", { format: "outline" })));
    expect(viewed.join("\n")).toMatch(/NOT CLEAN — 1 error/);
    expect(lines(text(out))).toEqual(viewed);
  });
});

describe("every form, alone and in every pair on one board, floats with its waterline on the one plane", () => {
  /** How far a waterline may lie off the plane: a sunk deck stands on the quarter-tile grid. */
  const ON_PLANE = 0.125;
  const forms: ObjectForm[] = ["deep", "flat", "open"];
  const len = (f: ObjectForm): number => (f === "deep" ? 24 : f === "flat" ? 16 : 6);
  const cases: ObjectForm[][] = [
    ...forms.map((f) => [f]),
    ...forms.flatMap((a) => forms.filter((b) => a <= b).map((b) => [a, b])),
  ];
  for (const fs of cases)
    it(fs.join(" beside "), () => {
      const plan = harbour(
        fs.map((f, k) => ({
          id: `o${k}`,
          at: [16 + 28 * k, 13] as [number, number],
          heading: 90 as const,
          ...(f === "open" ? {} : { boardFrom: "left" as const }),
          body: { length: len(f), form: f },
          parts: PARTS[f],
        })),
      );
      const ex = expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat);
      const r = resolvePlan(plan, cat);
      const planes = new Set(r.levels.flatMap((l) => (l.waterLevel === undefined ? [] : [l.waterLevel])));
      expect(planes.size).toBe(1);
      const plane = [...planes][0] as number;
      for (const s of ex.sites) {
        // the frame's datum (its intended waterline) where its pieces were placed, against the water the GM raises
        expect(Math.abs(s.anchor.base - plane), `${s.spec.id} ${s.spec.body.form}`).toBeLessThanOrEqual(
          ON_PLANE,
        );
        expect(s.keel, s.spec.id).toBeLessThan(plane);
        expect(s.deckTop, s.spec.id).toBeGreaterThan(plane);
      }
      expect(errorsOf(plan)).toEqual([]);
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

describe("the review and the outline leave the ground an object stands in alone", () => {
  it("no design note is about a hull's bed or water cut; a note about the whole map names a plan level", () => {
    const plan = { ...loadPlan("gull-wharf-natural-v1"), title: "Ruined gull wharf" };
    const r = resolvePlan(plan, cat);
    const notes = reviewDesign(plan, r, cat, {});
    const brief = notes.find((n) => n.code === "brief_not_met");
    expect(brief?.levelId).toBe("harbour");
    const ground = new Set(
      r.levels.flatMap((l) => l.areas.filter((a) => isSiteGround(a.id)).map((a) => a.id)),
    );
    expect(ground.size).toBeGreaterThan(0);
    const onGround = notes.filter(
      (n) =>
        /~bed/.test(n.levelId) ||
        (n.elementIds ?? []).some((e) => ground.has(e)) ||
        (r.levels.find((l) => l.id === n.levelId)?.areas.every((a) => isSiteGround(a.id)) ?? false),
    );
    expect(onGround.map((n) => `${n.code} ${n.levelId}`)).toEqual([]);
  });

  it("the outline lists an object's decks and rooms aboard, not the ground it stands in", async () => {
    const plan = loadPlan("gull-wharf-natural-v1");
    const outline = text(await exec(ctx(plan), "view_plan", { format: "outline" }));
    expect(outline).not.toMatch(/Bed under the hull|Water under the hull/);
    expect(outline).toMatch(/Main deck/);
  });
});

describe("an object pastes whole under every level layout", () => {
  /** Each plan level's pieces (from its own chunks), relative to that level's lowest corner: "uuid x y z" sorted. */
  const relative = (b: ReturnType<typeof compileResolved>): Map<string, string[]> => {
    const byLevel = new Map<string, Array<{ uuid: string; sx: number; sy: number; sz: number }>>();
    for (const c of b.chunks) {
      expect(c.levelIds).toHaveLength(1);
      const into = byLevel.get(c.levelId) ?? [];
      into.push(...decodeDetailed(c.slab).assets);
      byLevel.set(c.levelId, into);
    }
    return new Map(
      [...byLevel].map(([id, as]) => {
        const [x0, y0, z0] = [
          minOf(as.map((a) => a.sx)),
          minOf(as.map((a) => a.sy)),
          minOf(as.map((a) => a.sz)),
        ];
        return [id, as.map((a) => `${a.uuid} ${a.sx - x0} ${a.sy - y0} ${a.sz - z0}`).sort()];
      }),
    );
  };
  for (const name of ["gull-wharf-natural-v1", "tern-cove-landing-v1"] as const)
    it(`${name}: side by side keeps each plan level's built levels stacked in its strip`, () => {
      const plan = loadPlan(name);
      const r = resolvePlan(plan, cat);
      const opts = { plan, grouping: "per-level", alignment: "none", fill: 1 } as const;
      const stacked = compileResolved(r, cat, slabCodec, { ...opts, levelLayout: "stacked" });
      const side = compileResolved(r, cat, slabCodec, { ...opts, levelLayout: "side_by_side" });
      // one strip per plan level, named by the plan level, never a level the site stage added
      expect(side.levelPlacement.map((p) => p.levelId)).toEqual(plan.levels.map((l) => l.id));
      expect(side.stats.perLevel.map((p) => p.levelId).sort()).toEqual(plan.levels.map((l) => l.id).sort());
      // every piece where it stands against the other pieces of its plan level (its objects' among them)
      expect(relative(side)).toEqual(relative(stacked));
      // and every piece of an object in the strip of the level it is written on (a hull resting on a lower plan level's
      // bed among them): the object's assets are all among that level's chunks
      const set = realize(r, cat);
      for (const lv of plan.levels)
        for (const o of lv.objects ?? []) {
          const want = new Map<string, number>();
          for (const l of set.levels)
            for (const p of l.placements)
              if (objectOf(p.source.elementId) === o.id) want.set(p.asset, (want.get(p.asset) ?? 0) + 1);
          const have = new Map<string, number>();
          for (const c of side.chunks.filter((ch) => ch.levelId === lv.id))
            for (const a of decodeDetailed(c.slab).assets) have.set(a.uuid, (have.get(a.uuid) ?? 0) + 1);
          const short = [...want].filter(([u, n]) => (have.get(u) ?? 0) < n);
          expect(short, `${o.id} on ${lv.id}`).toEqual([]);
        }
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
    // (compile_preview says it too: never clean while a part came out short; the reviewer of PR 13 saw "clean")
    const preview = JSON.parse(text(await exec(ctx(plan), "compile_preview", {}))) as {
      checks: string;
      warnings: Array<{ msg: string; hint?: string }>;
    };
    expect(preview.checks).toMatch(/^NOT CLEAN/);
    const guns = preview.warnings.find((w) => /object_part_unbuilt: .*part "guns" was built/.test(w.msg));
    expect(guns, JSON.stringify(preview.warnings)).toBeDefined();
    expect(guns?.hint).toMatch(/remove the part, or change what it needs/);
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

  for (const layout of WATER_LAYOUTS)
    it(`a line through such a floor is said apart, with a hint that fits a rope (${layout})`, () => {
      const plan = waterScene(layout, [
        ship({
          at: [30, 14],
          parts: [
            ...SHIP,
            { id: "p1", make: "pole", at: { along: 0.25 }, size: { height: 6 } },
            { id: "p2", make: "pole", at: { along: 0.6 }, size: { height: 6 } },
            {
              id: "stay",
              make: "line",
              from: { on: "p1", where: "top" },
              to: { on: "p2", where: "top" },
              opts: { sag: 0 },
            },
          ],
        }),
      ]);
      plan.levels.push({
        id: "walk",
        name: "High walk",
        elevation: 6.25,
        bounds: { x: 0, y: 0, w: 60, h: 40 },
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
      const line = found.find((i) => i.message.includes('its line "stay"'));
      expect(line, found.map((i) => i.message).join(" | ")).toBeDefined();
      expect(line?.hint).toMatch(/move the line's ends \(from, to\)/);
      expect(line?.hint).not.toMatch(/masts/);
    });
});

function ctx(plan: MapPlan | null): AgentToolContext {
  return {
    plan,
    head: plan === null ? 0 : 3,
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

/** Every catalog piece's display name (palette variants), the words a sentence about an object never uses. */
const PIECE_NAMES: ReadonlySet<string> = new Set(
  Object.values(cat.palettes)
    .flatMap((p) =>
      Object.values(p.roles).flatMap((r) =>
        r.variants.flatMap((v) => [v.name, ...(v.parts ?? []).map((q) => q.name)]),
      ),
    )
    .filter((n): n is string => n !== undefined && n.length >= 4),
);

describe("no text reaches the model or the GM with a site-made id, a path, a piece or a fix the plan lacks", () => {
  const plans: Array<[string, MapPlan]> = [
    ["tern cove", loadPlan("tern-cove-landing-v1")],
    ["gull wharf", loadPlan("gull-wharf-natural-v1")],
    ...OBJECT_SETTINGS.map(([n, make]): [string, MapPlan] => [n, make()]),
    [
      // a bridge on a level over the raised decks crossing the vessel: build findings where it meets them (a floor
      // tile in the decks' cells, the hull's pieces up through its floor)
      "a bridge over a vessel",
      (() => {
        const p = harbour([ship({ body: { length: 26, form: "deep", raised: ["back"] } })]);
        p.levels.push({
          id: "span",
          name: "Canal span",
          elevation: 4,
          bounds: { x: 0, y: 0, w: 60, h: 34 },
          base: { type: "void" },
          areas: [
            {
              id: "footbridge",
              kind: "bridge",
              name: "Footbridge",
              shape: { type: "rect", x: 12, y: 2, w: 3, h: 26 },
              floor: "wood_plank",
            },
          ],
          openings: [],
          walls: [],
          features: [],
          terrain: [],
          labels: [],
        });
        return p;
      })(),
    ],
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
      // the build through every entry that knows the plan (the app's compile, the CLI's compileResolved, the badge's
      // estimate), under both layouts: diagnostics (verify warnings about rooms aboard among them), paste steps, chunk
      // notes, level placements and per-level counts
      const said = (d: { message: string; hint?: string; levelId?: string; elementId?: string }): string =>
        `${d.message} ${d.hint ?? ""} ${d.levelId ?? ""} ${d.elementId ?? ""}`;
      const resolved = resolvePlan(plan, cat);
      // what is said about an object: never a catalog piece (its makers and its rooms' furnisher chose them, not the
      // model), never a fix the plan cannot make (an id it lacks), always its id
      const objects = new Set(plan.levels.flatMap((l) => (l.objects ?? []).map((o) => o.id)));
      const aboutObjects: CompileDiagnostic[] = [];
      for (const levelLayout of ["stacked", "side_by_side"] as const) {
        const opts = { levelLayout, grouping: "per-level" as const, fill: 0.1 };
        for (const bundle of [
          createCompilePlan({ resolvePlan })(plan, cat, slabCodec, opts),
          compileResolved(resolved, cat, slabCodec, { ...opts, plan }),
        ]) {
          // (about an object by its id, or by where it is: a level its site added, named "<level>, raised decks")
          aboutObjects.push(
            ...bundle.diagnostics.filter(
              (d) =>
                [d.elementId, ...(d.elementIds ?? [])].some((id) => id !== undefined && objects.has(id)) ||
                /, (below decks|raised decks|its water's bed)\b/.test(d.message),
            ),
          );
          texts.push(
            bundle.instructions,
            ...bundle.diagnostics.map(said),
            ...bundle.chunks.map(
              (ch) => `${ch.pasteNote} ${ch.label} ${ch.levelId} ${ch.levelIds.join(" ")}`,
            ),
            ...bundle.levelPlacement.map((p) => p.levelId),
            ...bundle.stats.perLevel.map((p) => p.levelId),
          );
        }
      }
      const est = estimate(resolved, cat, { plan });
      texts.push(...est.diagnostics.map(said), ...est.perLevel.map((p) => p.levelId));
      const all = texts.join("\n");
      // (a site-made id: an object's element "<object>~~<part>...", its pieces "<object>#n" / "<object>@<level>", a level
      // the site added "<level>~below|above|bed"; the level's own generated ids, "<level>~bands0#3", are the plan's)
      const siteMade = new RegExp(
        `\\b[a-z][a-z0-9_]*~~[a-z0-9]|\\b(${[...objects].join("|") || "\\$none"})[~#@][a-z0-9]|\\b[a-z][a-z0-9_]*~(below|above|bed)\\d*\\b`,
      );
      expect(
        all
          .split("\n")
          .filter((l) => siteMade.test(l))
          .map((l) => l.slice(0, 300)),
        name,
      ).toEqual([]);
      expect(foreignPaths(plan, all), name).toEqual([]);
      // a site-made level is named by the plan level it belongs to, never as something the plan lacks
      expect(all, name).not.toMatch(/under the hulls/);
      // every sentence that names a piece of an object's, or a place aboard, names no catalog piece
      const aboard = all
        .split(/\n|\\n|","/)
        .filter((l) => / aboard /.test(l) || [...objects].some((o) => l.includes(`(${o})`)));
      const named = (t: string): string[] =>
        [...PIECE_NAMES].filter((n) => t.includes(`"${n}"`) || t.includes(`\\"${n}\\"`));
      expect(
        aboard.filter((l) => named(l).length > 0),
        name,
      ).toEqual([]);
      const owned = (d: CompileDiagnostic): boolean =>
        [d.elementId, ...(d.elementIds ?? [])].some((id) => id !== undefined && objects.has(id));
      for (const d of [...aboutObjects, ...est.diagnostics.filter(owned)]) {
        expect(named(`${d.message} ${d.hint ?? ""} ${d.repaired ?? ""}`), `${name}: ${d.message}`).toEqual(
          [],
        );
        expect(d.assets, `${name}: ${d.message}`).toBeUndefined();
      }
    });
});

describe("a hull through a floor under it asks for deeper water, not to move the floor above it", () => {
  it("the lighter's keel in the cove's floor: the fix is the water's depth", () => {
    // (the kit's barge, 8 wide and deeper: its keel reaches the cove's floor; unstated, the 16-long lighter is a
    // shallower planked hull, objects/body.ts `hullProportions`)
    const plan = loadPlan("tern-cove-landing-v1");
    for (const lv of plan.levels)
      for (const o of lv.objects ?? []) if (o.id === "lighter") o.body = { ...o.body, beam: 8 };
    const r = resolvePlan(plan, cat);
    const found = r.issues.filter((i) => i.code === "object_overlaps_structure" && i.elementId === "lighter");
    expect(found.map((i) => i.hint)).toEqual([expect.stringMatching(/^deepen the water under it/)]);
    expect(found[0]?.message).toMatch(/reaches down through the floor of level "cove" under it/);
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
