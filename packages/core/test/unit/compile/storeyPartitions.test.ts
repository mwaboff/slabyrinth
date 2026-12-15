/**
 * Generator 8 (`storeyLevels`): a ground room's partitions, the lintels over its doors and the posts at their ends stop
 * under the floor over them (compile/realize/edges.ts storeyCeiling): a storey level's floor, or the building's own
 * floor or walkable roof (a podium's flat top a tower stands on). Before, the keep's partitions stood half a tile
 * through its first upper floor, and a lintel a tile. And that floor is the storey's own where the storey level lays it:
 * the podium's flat top is not laid again over it, so the ladder's hatch stays open (compile/realize/structures/roofs.ts).
 */
import { describe, expect, it } from "vitest";
import { realize } from "../../../src/compile";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const palettes = loadPalettes();

describe("a ground room's partitions stop under the floor over them", () => {
  const plan = loadPlan("upper-storeys-v1", { generator: 8 });
  const r = resolvePlan(plan, palettes);
  const set = realize(r, palettes, {});
  const g = r.levels.find((l) => l.id === "g");
  const lv = set.levels.find((l) => l.levelId === "g");
  const s1 = r.levels.find((l) => l.id === "g~s1");

  it("the keep's: no partition, lintel or post inside it rises above its first upper floor's underside", () => {
    expect(g && lv && s1).toBeTruthy();
    if (!g || !lv || !s1) return;
    const keepRoom = (x: number, y: number): boolean =>
      g.areas[(g.cells.area[(y - g.bounds.y) * g.bounds.w + (x - g.bounds.x)] ?? 0) - 1]?.building === "keep";
    const inside = lv.placements.filter((q) => {
      const id = q.source.elementId ?? "";
      const partition = id === "wall.wall" || id.startsWith("keep~inner") || id.startsWith("post:");
      const [x, y] = q.source.cell ?? [-1, -1];
      return (
        partition && keepRoom(x, y) && (q.role === "wall" || q.role === "wall_post" || q.role === "opening")
      );
    });
    expect(inside.length).toBeGreaterThan(0);
    // the keep's storey 1 floor: the storey level's elevation is its underside (its floor tops lie half a tile up)
    const high = inside
      .map((q) => ({ id: q.source.elementId, top: set.placed.get(q)?.box.max.y ?? 0 }))
      .filter((p) => p.top > s1.elevation + 0.05);
    expect(high).toEqual([]);
  });

  it("the ladder up to its first upper storey comes up through an open hatch", () => {
    const pieces = set.levels.flatMap((l) => l.placements);
    const ladder = pieces
      .filter((q) => q.source.elementId === "keep~s1ladder")
      .map((q) => set.placed.get(q)?.box);
    const head = ladder.reduce((m, b) => (b && (!m || b.max.y > m.max.y) ? b : m), undefined);
    expect(head).toBeDefined();
    if (!head) return;
    // no floor piece over the ladder's head (at the floor it climbs to)
    const over = pieces.filter((q) => {
      const b = set.placed.get(q)?.box;
      return (
        q.role === "floor" &&
        b !== undefined &&
        b.min.x < head.max.x - 0.05 &&
        b.max.x > head.min.x + 0.05 &&
        b.min.z < head.max.z - 0.05 &&
        b.max.z > head.min.z + 0.05 &&
        b.max.y > head.max.y - 0.6 &&
        b.min.y < head.max.y + 0.1
      );
    });
    expect(over.map((q) => q.source.elementId)).toEqual([]);
  });
});
