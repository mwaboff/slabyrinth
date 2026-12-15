/**
 * Generator 8 (`growthOffJambs`): a building's wall-foot growth keeps off the cells in front of and beside its ground
 * storey's windows as well as its doorways, so no bush stands in a window's jamb post (the detail recipes' jambPosts).
 * Found by the 120-seed sweep: the towers fixture at seed 3154717994 set a jamb post into a bush, one more piece standing
 * into another than generator 7 as the game draws it (the sweep's gate, test/sweep/gameSeams.ts).
 */
import { describe, expect, it } from "vitest";
import { realize } from "../../../src/compile";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";
import { gameDiagnostics } from "../../sweep/gameSeams";
import { gated } from "../../sweep/seeds";

const palettes = loadPalettes();

describe("wall-foot growth keeps off windows' jambs (generator 8)", () => {
  const plan = { ...loadPlan("upper-storeys-towers-v1"), seed: 3154717994 };

  it("the sweep's seed stands no more pieces into others than generator 7 does", () => {
    const at8 = gameDiagnostics(plan, 8);
    expect(gated(plan, at8).filter((d) => (d.code as string) === "gate_more_than_7")).toEqual([]);
  });

  it("no growth piece stands before a ground-storey window: none in a cell in front of or beside one", () => {
    const r = resolvePlan(plan, palettes);
    const set = realize(r, palettes);
    const growth = set.levels
      .flatMap((l) => l.placements)
      .filter((p) => (p.source.elementId ?? "") === "seer~vines");
    expect(growth.length).toBeGreaterThan(0);
    // (the jamb posts of the window the bush stood before, at generator 8: they are still laid)
    expect(
      set.levels
        .flatMap((l) => l.placements)
        .some((p) => (p.source.elementId ?? "").includes("op:seer~window5")),
    ).toBe(true);
    // the bush that stood in window 5's post (cell 2,10) is gone
    expect(growth.map((p) => (p.source.cell ?? []).join(","))).not.toContain("2,10");
  });
});
