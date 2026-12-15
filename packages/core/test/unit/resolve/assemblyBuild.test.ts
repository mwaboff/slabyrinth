/**
 * Generator 8: assemblies placed on the ground and built (resolve/level/assemblies.ts, compile/realize/assemblies.ts):
 * the fixture `assembly-ground` from bundled pieces only. The plan validates and builds with no catalog; the build
 * places each piece from its snapshot (no palette, so the same on any machine); a solid placement reserves its cells;
 * a piece the user's catalog lacks is dropped (verify_assembly_piece_missing); the map's assembly pieces stay within
 * PLAN_LIMITS.assemblyPiecesPerMap (verify_assembly_cap); generator 7 refuses the fixture's assemblies and stamps.
 */
import { describe, expect, it } from "vitest";
import type { AssetAvailability, PaletteCatalog } from "../../../src/contracts/compiler";
import type { MapPlan } from "../../../src/contracts/plan";
import { PLAN_LIMITS } from "../../../src/contracts/plan";
import { estimate, realize } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { STRUCTURE_ONLY, validatePlan } from "../../../src/plan";
import { planRules, resolvePlan } from "../../../src/resolve";
import { keptAssemblyPieces } from "../../../src/compile/realize/assemblies";
import { snapTile } from "../../../src/util/tileGrid";
import { loadPlan } from "../../fixtures";

const palettes = bundledPalettes();
const plan = (): MapPlan => loadPlan("assembly-ground");

/** The bundled palettes with a catalog that lacks `missing` (and has everything else). */
function withCatalogLacking(missing: string): PaletteCatalog {
  const availability: AssetAvailability = {
    status: (uuid) => (uuid.toLowerCase() === missing ? "missing" : "present"),
    name: () => null,
    search: () => [],
  };
  return { ...palettes, availability };
}

describe("assemblies on the ground", () => {
  it("the fixture validates with no error and no warning", () => {
    const issues = validatePlan(plan(), planRules(palettes)).issues.filter((i) => i.severity !== "info");
    expect(issues).toEqual([]);
  });

  it("each placement becomes an assembly instance, pieces from their snapshots, its cells reserved", () => {
    const r = resolvePlan(plan(), palettes);
    const level = r.levels[0];
    const insts = (level?.arrangements ?? []).filter((a) => a.assembly !== undefined);
    expect(insts.map((a) => [a.id, a.assembly, a.claim, a.recipe, a.turn])).toEqual([
      ["shelter_west", "shelter", "solid", "assembly", 0],
      ["shelter_east", "shelter", "solid", "assembly", 90],
    ]);
    for (const a of insts) {
      expect(a.pieces.length).toBeGreaterThan(20);
      expect(a.pieces.every((p) => p.snapshot !== undefined && p.palette === "" && p.role === "")).toBe(true);
      expect(a.cells.length).toBeGreaterThanOrEqual(12);
    }
    // the shifted placement's origin went to the half-tile grid (it holds tiles)
    const east = insts[1];
    expect(east && [snapTile(east.at[0], 0.5), snapTile(east.at[1], 0.5)]).toEqual(east?.at);
    // nothing of the level's own dressing stands on the cells a solid placement takes
    const taken = new Set(insts.flatMap((a) => a.cells.map(([x, y]) => `${x},${y}`)));
    for (const f of level?.features ?? []) expect(taken.has(`${f.at[0]},${f.at[1]}`), f.id).toBe(false);
  });

  it("the build places every piece of both placements, from their snapshots, with no palette lookup", () => {
    const r = resolvePlan(plan(), palettes);
    const set = realize(r, palettes);
    const pieces = (r.levels[0]?.arrangements ?? [])
      .filter((a) => a.assembly !== undefined)
      .reduce((n, a) => n + a.pieces.length, 0);
    const placed = set.levels[0]?.placements.filter((p) => p.source.elementId?.startsWith("shelter_")) ?? [];
    expect(placed.length).toBe(pieces);
    expect(set.diagnostics.filter((d) => d.code === "role_missing")).toEqual([]);
  });

  it("the assembly pieces are the same whatever palettes the machine holds (no palette or catalog read)", () => {
    const r = resolvePlan(plan(), palettes);
    const generic = palettes.palettes["generic"];
    if (!generic) throw new Error("fixture");
    const bare: PaletteCatalog = { ...palettes, palettes: { generic } };
    const ofAssemblies = (cat: PaletteCatalog): string[] =>
      (realize(r, cat).levels[0]?.placements ?? [])
        .filter((p) => p.source.elementId?.startsWith("shelter_"))
        .map((p) => JSON.stringify(p));
    const a = ofAssemblies(palettes);
    expect(a.length).toBeGreaterThan(40);
    expect(ofAssemblies(bare)).toEqual(a);
  });

  it("a piece the user's catalog lacks is dropped with verify_assembly_piece_missing", () => {
    const barrel = "6b834055-c529-4c15-a3e1-eaf72d7aef4b";
    const cat = withCatalogLacking(barrel);
    const r = resolvePlan(plan(), palettes);
    const set = realize(r, cat);
    const missing = set.diagnostics.filter((d) => d.code === "verify_assembly_piece_missing");
    expect(missing.map((d) => [d.severity, d.elementId])).toEqual([
      ["warning", "shelter_west"],
      ["warning", "shelter_east"],
    ]);
    expect(set.levels[0]?.placements.some((p) => p.asset === barrel)).toBe(false);
  });

  it("the map's assembly pieces are thinned to the map's cap, finest detail first, with verify_assembly_cap", () => {
    const r = resolvePlan(plan(), palettes);
    const diags: string[] = [];
    const total = (r.levels[0]?.arrangements ?? []).reduce(
      (n, a) => n + (a.assembly ? a.pieces.length : 0),
      0,
    );
    const kept = keptAssemblyPieces(r, palettes, (d) => diags.push(d.code), 20);
    expect([...kept.values()].reduce((n, s) => n + s.size, 0)).toBe(20);
    expect(diags).toEqual(["verify_assembly_cap"]);
    expect(total).toBeGreaterThan(20);
    // within the map's cap, nothing is thinned or said
    const quiet: string[] = [];
    keptAssemblyPieces(r, palettes, (d) => quiet.push(d.code));
    expect(quiet).toEqual([]);
    expect(PLAN_LIMITS.assemblyPiecesPerMap).toBe(12000);
  });

  it("the estimate reports each assembly as built: placements, pieces, size", () => {
    const p = plan();
    const est = estimate(resolvePlan(p, palettes), palettes, { plan: p });
    expect(est.assemblies?.map((a) => [a.id, a.name, a.placements, a.missing])).toEqual([
      ["shelter", "Brick-backed shelter", 2, 0],
    ]);
    const a = est.assemblies?.[0];
    expect(a?.pieces).toBe(56);
    // two courses of 2-tall wall; the paving 3 deep, the wall behind it, the lintel before it; 4 wide and more
    expect(a?.size.tall).toBe(4);
    expect(a?.size.ns).toBe(3.57);
    expect(a?.size.we).toBeGreaterThanOrEqual(4);
  });

  it("a solid placement over another one, or across a stair, is assembly_overlaps; its cells block the walk", () => {
    const p = plan();
    const level = p.levels[0] as MapPlan["levels"][number];
    level.stamps = [...(level.stamps ?? []), { id: "shelter_over", assembly: "shelter", at: [6, 6], rot: 0 }];
    const found = validatePlan(p, planRules(palettes)).issues.filter((i) => i.code === "assembly_overlaps");
    expect(found.map((i) => [i.severity, i.elementId, i.path])).toEqual([
      ["warning", "shelter_over", "/levels/0/stamps/2"],
    ]);
    expect(found[0]?.message).toMatch(/stands over stamp "shelter_west"/);
    // the walk goes round a solid placement: its cells are blocked
    const r = resolvePlan(plan(), palettes);
    const west = r.levels[0]?.arrangements?.find((a) => a.id === "shelter_west");
    expect(west?.blocking).toBe(true);
    const flags = r.levels[0]?.cells.flags;
    const [x, y] = west?.cells[0] ?? [0, 0];
    expect(((flags?.[(y - 0) * 18 + (x - 0)] ?? 0) & 32) !== 0).toBe(true);
  });

  it("generator 7 refuses the fixture's assemblies and its placements", () => {
    const old = { ...plan(), generator: 7 } as MapPlan;
    const codes = validatePlan(old, STRUCTURE_ONLY).issues.map((i) => `${i.code} ${i.path ?? ""}`);
    expect(codes).toEqual([
      "stamp_unsupported /levels/0/stamps",
      "schema /assemblies",
      "schema /pieces",
      "schema /kits",
    ]);
  });
});
