/**
 * compile_preview tells the model what each custom feature became (a real session, 2026-11-30: a frigate built from
 * custom "mast", "sail", "boat" and "cannon" pieces got neither custom_resolved nor custom_unresolved in any of 15
 * compile_preview results, because the estimate drops every info diagnostic; the model placed floating probes to make
 * a warning print the asset's name, and never saw that "boat" was only the stern of the kit's three-piece boat).
 * The whole pipeline runs (resolve, realize, verify, the estimate, the tool's text) over a small hand catalog.
 */
import { describe, expect, it } from "vitest";
import type { AssetAvailability, CatalogAsset, CustomPieceReport } from "../../../src/contracts/compiler";
import type { MapPlan } from "../../../src/contracts/plan";
import { createToolExecutor, type AgentToolContext } from "../../../src/agent";
import { CUSTOM_PIECE_CAPS, customPieceLines } from "../../../src/agent/toolRun/compilePreview";
import { TOOLS_VERSION } from "../../../src/agent/prompt";
import { createAvailability } from "../../../src/catalog";
import { estimate } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

function asset(uuid: string, name: string, size: { x: number; y: number; z: number }): CatalogAsset {
  return {
    uuid,
    name,
    kind: "prop",
    pack: "test",
    packId: "test",
    folder: "test",
    groupTag: "",
    tags: [],
    deprecated: false,
    interactable: false,
    size,
    footprintCells: { x: Math.max(1, Math.round(size.x)), z: Math.max(1, Math.round(size.z)) },
    boundsCenter: { x: 0, y: size.y / 2, z: 0 },
    boundsMin: { x: -size.x / 2, y: 0, z: -size.z / 2 },
    originAt: "center",
  };
}

/**
 * The kit boat's stern (one part of the bundled ship.boat role's bow, mid and stern), the Barrel the bundled ship.cargo
 * role lists among crates (alternatives, not parts), a mast, a long bench and a chest.
 */
const CATALOG: CatalogAsset[] = [
  asset("315c1426-d496-466a-a7ed-b35da700dd2e", "boat small v1 back", { x: 2.3749, y: 1.4431, z: 1.9984 }),
  asset("6b834055-c529-4c15-a3e1-eaf72d7aef4b", "Barrel", { x: 0.6132, y: 0.7583, z: 0.6243 }),
  asset("aaaaaaaa-0000-4000-8000-000000000001", "Ship Mast base", { x: 0.4, y: 1.5, z: 0.4 }),
  asset("aaaaaaaa-0000-4000-8000-000000000002", "Leather Chest", { x: 0.9, y: 0.6, z: 0.6 }),
  asset("aaaaaaaa-0000-4000-8000-000000000003", "Long Bench", { x: 2.1, y: 0.5, z: 0.4 }),
];

/** The bundled palettes, every piece present, with the hand catalog's name search for custom hints. */
function palettes(): ReturnType<typeof bundledPalettes> {
  const catalog = createAvailability(CATALOG);
  const availability: AssetAvailability = {
    status: () => null,
    name: () => null,
    search: (hint, kind) => catalog.search(hint, kind),
  };
  return { ...bundledPalettes(), availability };
}

function frigatePlan(): MapPlan {
  const plan = loadPlan("two-rooms-door");
  const l1 = plan.levels[0];
  if (!l1) throw new Error("fixture has no level");
  return {
    ...plan,
    levels: [
      {
        ...l1,
        features: [
          ...l1.features,
          { id: "boat", type: "custom", at: [2, 1], size: [2, 2], hint: "boat" },
          { id: "mast_a", type: "custom", at: [1, 4], hint: "mast" },
          { id: "mast_b", type: "custom", at: [5, 4], hint: "mast" },
          { id: "jib", type: "custom", at: [6, 5], hint: "flying jib" },
          { id: "cask", type: "custom", at: [3, 4], hint: "barrel" },
        ],
      },
    ],
  };
}

function ctx(plan: MapPlan): AgentToolContext {
  const pal = palettes();
  return {
    plan,
    head: 4,
    brief: {},
    renderImage: null,
    estimate: (p) => estimate(resolvePlan(p, pal), pal, { plan: p }),
    catalog: { themes: [{ id: "stone_dungeon", name: "Stone dungeon" }], featureCoverage: () => ({}) },
    newSeed: () => 1,
    newPlanId: () => "00000000-0000-4000-8000-000000000001",
    palettes: pal,
  };
}

describe("compile_preview reports what each custom feature became", () => {
  it("names the asset, its size and cells and the side it faces; says when a hint matched nothing", async () => {
    const out = await createToolExecutor()(ctx(frigatePlan()), "compile_preview", {});
    expect(out.ok).toBe(true);
    const text = out.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
    const r = JSON.parse(text.split("\n")[0] ?? "") as { customPieces?: string[] };
    const lines = r.customPieces ?? [];
    // the one that matched nothing comes first
    expect(lines[0]).toMatch(/^"flying jib" \(jib\): matched nothing, so nothing was placed/);
    // two masts that became the same thing are one line
    const mast = lines.find((l) => l.startsWith('"mast" ×2 (mast_a, mast_b) → "Ship Mast base"'));
    expect(mast).toMatch(/0\.4 W-E × 0\.4 N-S × 1\.5 tall as placed, covering 1×1 cells/);
    // at rot 0 the piece's front side (unmeasured: its +z side) is turned to face south
    expect(mast).toMatch(/its \+z side faces S \(its real front is not measured/);
    const boat = lines.find((l) => l.startsWith('"boat" (boat) → "boat small v1 back"'));
    expect(boat).toMatch(/covering 2×2 cells/);
    // no set is claimed from a palette role: ship.cargo lists the Barrel among crates (alternatives) and ship.boat lists
    // the stern beside its bow and mid (parts), and nothing in the data tells the two apart
    const barrel = lines.find((l) => l.startsWith('"barrel" (cask) → "Barrel"'));
    expect(barrel).toBeDefined();
    for (const l of [boat, barrel]) expect(l).not.toMatch(/kit|other pieces|Crate|boat small v1 (front|mid)/);
  });

  it("a long custom piece at rot 90 reports its size and cells across", async () => {
    const plan = frigatePlan();
    const l1 = plan.levels[0];
    if (!l1) throw new Error("no level");
    const turned: MapPlan = {
      ...plan,
      levels: [
        { ...l1, features: [{ id: "b", type: "custom", at: [2, 2], size: [2, 1], hint: "bench", rot: 90 }] },
      ],
    };
    const est = await ctx(turned).estimate(turned, undefined);
    const a = est?.customPieces?.[0]?.asset;
    expect(a?.name).toBe("Long Bench");
    // unturned 2.1 west-east by 0.4: at rot 90 it lies north-south and covers 1 column by 2 rows
    expect(a?.size).toEqual({ we: 0.4, ns: 2.1, tall: 0.5 });
    expect(a?.covers).toEqual([1, 2]);
    expect(a?.faces).toBe("W");
  });

  it("a feature turned a quarter reports its size and cells across, and the side it faces then", async () => {
    const plan = frigatePlan();
    const l1 = plan.levels[0];
    if (!l1) throw new Error("no level");
    const turned: MapPlan = {
      ...plan,
      levels: [{ ...l1, features: [{ id: "m", type: "custom", at: [2, 2], hint: "mast", rot: 90 }] }],
    };
    const est = await ctx(turned).estimate(turned, undefined);
    const report = est?.customPieces?.[0];
    expect(report?.asset?.faces).toBe("W");
    expect(report?.asset?.frontMeasured).toBe(false);
  });

  describe("the other route beside the lines (customPiecesNote, the stand-in rule)", () => {
    const run = async (
      generator: MapPlan["generator"],
      toolsVersion: string | undefined,
      plan = frigatePlan(),
    ) => {
      const c = { ...ctx({ ...plan, generator }), ...(toolsVersion !== undefined ? { toolsVersion } : {}) };
      const out = await createToolExecutor()(c, "compile_preview", {});
      const text = out.content.map((x) => (x.type === "text" ? x.text : "")).join("\n");
      return JSON.parse(text.split("\n")[0] ?? "") as Record<string, unknown>;
    };

    it("follows the custom lines only where assemblies are built and the conversation can write one", async () => {
      const r = await run(8, TOOLS_VERSION);
      expect(r["customPiecesNote"]).toBe(
        "A custom feature is one stock asset found by its name. When a line above did not give the thing the GM asked for, and one other hint did not either, build it from pieces (find_pieces, then write_assembly) instead of keeping a stand-in.",
      );
      const keys = Object.keys(r);
      expect(keys.indexOf("customPiecesNote")).toBe(keys.indexOf("customPieces") + 1);
    });

    it("is absent on a released tool list, without a tools version, below generator 8, and with no custom lines", async () => {
      expect(await run(8, "tools-1.13.0")).not.toHaveProperty("customPiecesNote");
      expect(await run(8, undefined)).not.toHaveProperty("customPiecesNote");
      expect(await run(7, TOOLS_VERSION)).not.toHaveProperty("customPiecesNote");
      const plain = loadPlan("two-rooms-door");
      const r = await run(8, TOOLS_VERSION, plain);
      expect(r).not.toHaveProperty("customPieces");
      expect(r).not.toHaveProperty("customPiecesNote");
    });

    it("a released tool list's result is the generator-7 result, key for key", async () => {
      const a = await run(8, "tools-1.13.0");
      const b = await run(8, TOOLS_VERSION);
      delete b["customPiecesNote"];
      expect(a).toEqual(b);
    });

    it("a tools-1.13.0 conversation on a generator-8 plan gets the ignored-word warning, in the same words", async () => {
      const plan = frigatePlan();
      const l1 = plan.levels[0];
      if (!l1) throw new Error("no level");
      const hinted: MapPlan = {
        ...plan,
        levels: [{ ...l1, features: [{ id: "saint", type: "statue", at: [2, 2], hint: "cannon" }] }],
      };
      const warningsOf = async (tools: string) =>
        ((await run(8, tools, hinted))["warnings"] as Array<{ msg: string; hint?: string }>).filter((w) =>
          w.msg.startsWith("no_effect: feature"),
        );
      const released = await warningsOf("tools-1.13.0");
      expect(released).toEqual([
        expect.objectContaining({
          msg: 'no_effect: feature "saint" (statue) sets hint "cannon", which does nothing for it: a hint is read only on type custom, and statue\'s own piece is built',
          hint: "Remove the hint if statue's own piece is the thing; else make the feature type custom with that hint, or build the thing from pieces if your tools can (write_assembly).",
        }),
      ]);
      expect(await warningsOf(TOOLS_VERSION)).toEqual(released);
    });
  });

  it("is bounded: identical pieces share a line, and past the cap the count of the rest is given", () => {
    const one = (k: number): CustomPieceReport => ({
      levelId: "l1",
      elementId: `p${k}`,
      hint: `thing${k}`,
      asset: {
        name: `Thing ${k}`,
        size: { we: 1, ns: 1, tall: 1 },
        covers: [1, 1],
        faces: "S",
        frontMeasured: false,
      },
    });
    const many = Array.from({ length: CUSTOM_PIECE_CAPS.groups + 3 }, (_, k) => one(k));
    const same = Array.from({ length: 9 }, (_, k) => ({ ...one(0), elementId: `q${k}` }));
    const { lines, cut } = customPieceLines([...many, ...same]);
    expect(lines).toHaveLength(CUSTOM_PIECE_CAPS.groups);
    expect(cut).toBe(3);
    expect(lines[0]).toMatch(/^"thing0" ×10 \(p0, q0, q1, q2, q3, q4 \+4\)/);
  });
});
