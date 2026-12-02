/**
 * A ladder ends at the deck it serves (review of PR 11, item 10; generator 7, `laddersEndAtDeck`): aboard the stored
 * harbour plans, no ladder's stack stands proud of the level it climbs to (the rise between the two levels' floors).
 */
import { describe, expect, it } from "vitest";
import { realize } from "../../../src/compile";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const cat = loadPalettes();

describe("a ladder ends at the deck it serves", () => {
  for (const name of ["tern-cove-landing-v1", "gull-wharf-natural-v1"] as const)
    it(name, () => {
      const r = resolvePlan(loadPlan(name), cat);
      const set = realize(r, cat);
      const elevation = new Map(r.levels.map((l) => [l.id, l.elevation]));
      const proud: string[] = [];
      let seen = 0;
      for (const lk of r.links.filter((l) => l.kind === "ladder")) {
        const ys = set.levels
          .flatMap((l) => l.placements)
          .filter((p) => p.source.elementId === lk.id)
          .map((p) => p.y)
          .sort((a, b) => a - b);
        if (ys.length < 2) continue;
        seen++;
        const unit = (ys[1] as number) - (ys[0] as number);
        const top = (ys[ys.length - 1] as number) + unit;
        const rise = (elevation.get(lk.toLevel) ?? 0) - (elevation.get(lk.fromLevel) ?? 0) || lk.rise;
        if (top > (ys[0] as number) + rise + 0.05)
          proud.push(`${lk.id}: ${(top - (ys[0] as number) - rise).toFixed(2)} proud`);
      }
      expect(seen).toBeGreaterThan(0);
      expect(proud).toEqual([]);
    });
});
