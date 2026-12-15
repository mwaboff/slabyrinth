/**
 * The hints that say how far apart levels stand give the true minimum, 2.5 (generator 8, `softStoreyHints`: 2-tall
 * walls and a 0.5 floor, plan/levels.ts LEVEL_GAP_WORDS): link_blocked's "space the levels closer (but not under 2.5
 * apart)", offered only while the levels stand further apart, and the poke check's "levels stand at least 2.5 apart".
 * Released generators keep their words ("not under 3.5", "needs 3.5 or more").
 */
import { describe, expect, it } from "vitest";
import { realize, verifyBuild } from "../../../src/compile";
import type { Area, Level, MapPlan } from "../../../src/contracts/plan";
import { bundledPalettes, loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";

const room = (id: string, extra: Partial<Area> = {}): Area => ({
  id,
  kind: "room",
  name: id,
  shape: { type: "rect", x: 0, y: 0, w: 6, h: 6 },
  ...extra,
});
const level = (id: string, elevation: number, areas: Area[]): Level => ({
  id,
  name: id,
  elevation,
  bounds: { x: 0, y: 0, w: 6, h: 6 },
  base: { type: "void" },
  areas,
  openings: [],
  walls: [],
  features: [],
  terrain: [],
  labels: [],
});

/**
 * Two rooms stacked `gap` apart (2.5 unless said), the lower one's floor raised half a tile (its walls reach into the
 * floor above at 2.5), and a flight running out of the room.
 */
const plan = (generator: 7 | 8, gap = 2.5): MapPlan => ({
  schema: "slabyrinth/plan@1",
  generator,
  id: "soft-storeys",
  title: "Soft storeys",
  kind: "dungeon",
  seed: 3,
  theme: "stone_dungeon",
  entryLevel: "low",
  levels: [level("low", 0, [room("cellar", { floorHeight: 0.5 })]), level("high", gap, [room("hall")])],
  links: [
    { id: "flight", kind: "stairs", from: { level: "low", at: [4, 1] }, to: { level: "high" }, dir: "E" },
  ],
});

const hintOf = (generator: 7 | 8, code: string, gap?: number): string => {
  const palettes = loadPalettes();
  const r = resolvePlan(plan(generator, gap), bundledPalettes());
  const issue = r.issues.find((i) => i.code === code);
  if (issue) return issue.hint ?? "";
  const d = verifyBuild(r, realize(r, palettes, {}), palettes).diagnostics.find((x) => x.code === code);
  return d?.hint ?? "";
};

describe("link_blocked: how close levels may be spaced", () => {
  it("generator 8, levels 3.5 apart: closer, but not under 2.5 apart", () => {
    expect(hintOf(8, "link_blocked", 3.5)).toContain(
      "change dir, or space the levels closer (but not under 2.5 apart) or use a ladder for a short link",
    );
  });

  it("generator 8, levels already 2.5 apart: closer is not offered", () => {
    const hint = hintOf(8, "link_blocked");
    expect(hint).toContain("change dir, or use a ladder for a short link");
    expect(hint).not.toContain("closer");
  });

  it("generator 7 keeps not under 3.5", () => {
    expect(hintOf(7, "link_blocked")).toContain(
      "change dir, or space the levels closer (not under 3.5) or use a ladder for a short link",
    );
  });
});

describe("verify_pokes_into_level_above: what the gap between levels is made of", () => {
  it("generator 8 says levels stand at least 2.5 apart", () => {
    const hint = hintOf(8, "verify_pokes_into_level_above");
    expect(hint).toContain(
      "(levels stand at least 2.5 apart: 2-tall walls and a 0.5 floor; more for taller walls or anything taller than them)",
    );
    expect(hint).not.toContain("3.5");
  });

  it("generator 7 keeps a storey of walls needs 3.5 or more", () => {
    expect(hintOf(7, "verify_pokes_into_level_above")).toContain(
      "(a storey of walls needs 3.5 or more: 2-tall walls, 0.5 floor, 1 of air)",
    );
  });
});
