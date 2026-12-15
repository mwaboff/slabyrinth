/**
 * Generator 8 (`storeyLevels`): a storey the plan lays out itself, with a level of its own whose floor is the storey's
 * floor (resolve/building/storeys.ts, the "own" case), gets no floor from the building's shell under that level's
 * rooms or in its stairwells (compile/realize/structures/building.ts, resolve/structureFaces.ts storeyFloorsLaid).
 * Found in a seat trial: the shell laid its storey floor under the model's own upper level, every piece of it standing
 * half a tile into the underside of the level's floor (verify_pokes_into_level_above); moving the level off the storey
 * floor to clear that brought back the storey warning, a loop with no clean way out.
 */
import { describe, expect, it } from "vitest";
import { compileResolved, realize } from "../../../src/compile";
import type { Level, LevelLink, MapPlan } from "../../../src/contracts/plan";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { floorTopOf, LevelGrid } from "../../../src/resolve/levelGrid";
import { volumesOf } from "../../../src/resolve/structureFaces";
import { oneLevelPlan } from "../../fixtures/planBuilder";

const palettes = loadPalettes();

/** A two-storey hall on a lawn (footprint 4..15 × 3..12), in a style and theme of its own. */
const hall = (style: string, theme: string, generator: 7 | 8): MapPlan =>
  oneLevelPlan({
    generator,
    w: 22,
    h: 18,
    theme,
    kind: "building",
    levelId: "lawn",
    level: {
      structures: [
        {
          id: "hall",
          style,
          use: "guild hall",
          front: "S",
          volumes: [{ id: "main", x: 4, y: 3, w: 12, h: 10, storeys: 2 }],
        },
      ] as never,
    },
  });

const room = (id: string, x: number, y: number, w: number, h: number): Level["areas"][number] => ({
  id,
  kind: "room",
  name: id,
  shape: { type: "rect", x, y, w, h },
});

/**
 * The hall with its upper storey laid out by the plan, as the model writes it: a level at the elevation the storey
 * warning names (its floor top the storey's floor top), its rooms inside the walls with a cell of the footprint left
 * round them, and stairs from the ground storey up into it.
 */
function withUpstairs(style: string, theme: string, generator: 7 | 8): { plan: MapPlan; floorTop: number } {
  const base = hall(style, theme, generator);
  const st = resolvePlan(base, palettes).levels[0]?.structures?.find((s) => s.id === "hall");
  if (!st) throw new Error("no hall");
  const floorTop = volumesOf(st)[0]?.storeys[1]?.floorTop ?? NaN;
  const upstairs: Level = {
    id: "upstairs",
    name: "upstairs",
    elevation: floorTop - 0.5,
    bounds: { x: 0, y: 0, w: 22, h: 18 },
    base: { type: "void" },
    areas: [room("landing", 8, 4, 3, 8), room("study", 5, 4, 3, 8), room("chamber", 11, 4, 4, 8)],
    openings: [
      { id: "d1", kind: "door", between: ["landing", "study"] },
      { id: "d2", kind: "door", between: ["landing", "chamber"] },
    ] as never,
    walls: [],
    features: [],
    terrain: [],
    labels: [],
  };
  const stairs: LevelLink = {
    id: "up",
    kind: "stairs",
    from: { level: "lawn", at: [9, 11] },
    to: { level: "upstairs" },
    dir: "N",
  } as never;
  return { plan: { ...base, levels: [...base.levels, upstairs], links: [stairs] }, floorTop };
}

describe("a storey the plan lays out itself gets no shell floor under its level (generator 8)", () => {
  for (const [style, theme] of [
    ["modern", "city"],
    ["keep", "outdoor"],
  ] as const) {
    it(`${style}: the build has no error and no piece under the level's floor; the stairs arrive`, () => {
      const { plan } = withUpstairs(style, theme, 8);
      const r = resolvePlan(plan, palettes);
      // the plan's own storey: no storey warning, no storey room of the building's
      expect(r.issues.filter((i) => i.code === "structure_invalid")).toEqual([]);
      expect(r.levels.flatMap((l) => l.areas.map((a) => a.id)).some((id) => id.startsWith("hall~s"))).toBe(
        false,
      );
      const said = compileResolved(r, palettes, undefined, { plan }).diagnostics.filter(
        (d) => d.severity !== "info",
      );
      expect(said.map((d) => `${d.code}: ${d.message}`)).toEqual([]);
    });

    it(`${style}: the shell's storey floor stays only where the level has no room (the cells round the rooms)`, () => {
      const { plan, floorTop } = withUpstairs(style, theme, 8);
      const r = resolvePlan(plan, palettes);
      const up = new LevelGrid(r.levels.find((l) => l.id === "upstairs") as never);
      const shellFloor = realize(r, palettes)
        .levels.flatMap((l) => l.placements)
        .filter((p) => p.source.elementId === "hall~floor1")
        .map((p) => p.source.cell ?? [-1, -1]);
      expect(shellFloor.length).toBeGreaterThan(0);
      // none in a cell the level is open at (its rooms and its stairwell), all at the storey's floor
      expect(shellFloor.filter(([x, y]) => up.cell(x, y).open).map((c) => c.join(","))).toEqual([]);
      for (const [x, y] of [
        [9, 6],
        [6, 8],
      ] as const)
        expect(floorTopOf(up, x, y)).toBe(floorTop);
    });
  }

  it("generator 7 builds as it did: the shell's storey floor is laid under the level as before", () => {
    const { plan } = withUpstairs("modern", "city", 7);
    const r = resolvePlan(plan, palettes);
    const shellUnderRooms = realize(r, palettes)
      .levels.flatMap((l) => l.placements)
      .filter((p) => p.source.elementId === "hall~floor1" && (p.source.cell?.[0] ?? 0) === 6);
    expect(shellUnderRooms.length).toBeGreaterThan(0);
  });
});
