/**
 * A ladder the resolver lays up a building's storeys never costs the ground room it stands in its furnished middle
 * (design 09 §2.3): its foot stands beside a doorway (resolve/building/storeys.ts groundRank), the room keeps only the
 * cell it is climbed from clear and its entry stays at its doors (gen/rooms4/room.ts, placementGrid.ts generatedLink),
 * and the detail recipes reach it along the wall band (resolve/anchors/zones.ts). Measured against the same build with
 * no storey levels at all: an inn's taproom keeps its tables.
 */
import { describe, expect, it } from "vitest";
import type { ResolvedPlan } from "../../../src/contracts/resolved";
import { featureInfo } from "../../../src/gen/catalog";
import { storeyNames } from "../../../src/objects/siteIds";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const palettes = loadPalettes();

/** Each ground room's features and its large ones (blocking, two cells or more). */
function furniture(r: ResolvedPlan): Map<string, { all: number; large: number }> {
  const out = new Map<string, { all: number; large: number }>();
  for (const L of r.levels)
    for (const f of L.features) {
      if (L.areas.find((a) => a.id === f.area)?.building === undefined) continue;
      const c = out.get(f.area as string) ?? { all: 0, large: 0 };
      c.all++;
      if (featureInfo(f.type).blocking && f.size[0] * f.size[1] >= 2) c.large++;
      out.set(f.area as string, c);
    }
  return out;
}

describe("a ladder up a building's storeys keeps the ground room furnished", () => {
  let lost = 0;
  let had = 0;
  for (const name of [
    "upper-storeys-v1",
    "building-rooms-street-v1",
    "condition-street-v1",
    "wall-recipes-v1",
  ] as const)
    it(`${name}: each room a ladder stands in keeps its pieces, within 3 or a fifth, and all but one large one`, () => {
      const plan = loadPlan(name, { generator: 8 });
      const withLadders = resolvePlan(plan, palettes);
      const without = resolvePlan(plan, palettes, { storeys: false });
      const names = storeyNames(withLadders);
      const rooms = new Set<string>();
      for (const lk of withLadders.links) {
        if (names.get(lk.id)?.kind !== "ladder" || names.has(lk.fromLevel)) continue;
        const L = withLadders.levels.find((l) => l.id === lk.fromLevel);
        const [x, y] = lk.lowerCells[0] ?? [0, 0];
        const a = L?.areas[(L.cells.area[(y - L.bounds.y) * L.bounds.w + (x - L.bounds.x)] ?? 0) - 1];
        if (a !== undefined) rooms.add(a.id);
      }
      expect(rooms.size).toBeGreaterThan(0);
      const before = furniture(without);
      const after = furniture(withLadders);
      for (const room of rooms) {
        const b = before.get(room) ?? { all: 0, large: 0 };
        const a = after.get(room) ?? { all: 0, large: 0 };
        expect(b.all - a.all, `${room}: ${String(b.all)} -> ${String(a.all)}`).toBeLessThanOrEqual(
          Math.max(3, Math.floor(b.all / 5)),
        );
        expect(
          b.large - a.large,
          `${room}: large ${String(b.large)} -> ${String(a.large)}`,
        ).toBeLessThanOrEqual(1);
        lost += Math.max(0, b.all - a.all);
        had += b.all;
      }
    });

  it("over them all, the rooms with a ladder lose a tenth of their pieces at most", () => {
    expect(had).toBeGreaterThan(0);
    expect(lost / had).toBeLessThanOrEqual(0.1);
  });
});
