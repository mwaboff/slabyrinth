/**
 * A composed object's ground belongs to the object (generator 7): every pass of the level it stands on (each kind of
 * terrain op, scatter and dress ops, the default rock bands, the detail recipes) keeps out of its hull's footprint, its
 * decks, rooms and gangway, and the water cut and bed under it, on every level from its keel's up to its deck's; only the
 * object's makers and its rooms' furnisher put anything there (resolve/level/grid.ts `ResolveGrid.objectAt`).
 *
 * Each plan is a setting a model writes (test/fixtures/objectSettings.ts: a forest river, a swamp lagoon, a sea beach, a
 * cave harbour over a lower level) with one op of every terrain kind laid across the object, and is held to: the
 * object's ground has the same cells as the plan without those ops, no feature or detail piece of the level stands in
 * or reaches over it, and no deck is drawn as water.
 */
import { describe, expect, it } from "vitest";
import type { MapPlan, Vec2 } from "../../../src/contracts/plan";
import { CELL_FLAG, type ResolvedLevel, type ResolvedPlan } from "../../../src/contracts/resolved";
import { featureInfo } from "../../../src/gen/catalog";
import { areaObject, isObjectBody, objectOf } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { expandObjectSites, objectGround } from "../../../src/resolve/objectSite";
import { planObjectSpecs, withoutObjects } from "../../../src/resolve/objects";
import { OBJECT_SETTINGS } from "../../fixtures/objectSettings";

const cat = loadPalettes();

const key = (c: readonly [number, number]): string => `${c[0]},${c[1]}`;

/** Every cell of an object's ground, by level: its areas' cells and its hull's footprint (resolve/objectSite.ts). */
function groundCells(plan: MapPlan, r: ResolvedPlan): Map<string, Map<string, string>> {
  const ex = expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat);
  const out = objectGround(ex.plan, ex.sites);
  for (const L of r.levels) {
    const m = out.get(L.id) ?? new Map<string, string>();
    for (let i = 0; i < L.cells.area.length; i++) {
      const o = areaObject(L.areaIds[(L.cells.area[i] ?? 0) - 1]);
      if (o !== null) m.set(key([L.bounds.x + (i % L.bounds.w), L.bounds.y + Math.floor(i / L.bounds.w)]), o);
    }
    out.set(L.id, m);
  }
  return out;
}

function cellAt(L: ResolvedLevel, c: Vec2): string {
  const i = (c[1] - L.bounds.y) * L.bounds.w + (c[0] - L.bounds.x);
  const mat = L.cells.material[i] ?? 0;
  return [
    L.cells.state[i],
    L.cells.height[i],
    mat > 0 ? L.materials[mat - 1] : "-",
    (L.cells.flags[i] ?? 0) & ~CELL_FLAG.FEATURE,
  ].join("/");
}

describe("an object's ground belongs to the object: no pass of the level lands on or through it", () => {
  for (const [name, make] of OBJECT_SETTINGS)
    it(name, () => {
      const plan = make();
      const bare: MapPlan = { ...plan, levels: plan.levels.map((l) => ({ ...l, terrain: [] })) };
      const r = resolvePlan(plan, cat);
      const r0 = resolvePlan(bare, cat);
      const ground = groundCells(plan, r);
      // (the plan stands: every object afloat where it is)
      expect(r.issues.filter((i) => i.code === "object_invalid").map((i) => i.message)).toEqual([]);
      const bad: string[] = [];
      for (const L of r.levels) {
        const cells = ground.get(L.id);
        if (!cells || cells.size === 0) continue;
        const L0 = r0.levels.find((l) => l.id === L.id);
        // the ground keeps what the plan without the passes has there
        for (const k of cells.keys()) {
          const c = k.split(",").map(Number) as unknown as Vec2;
          if (L0 && cellAt(L, c) !== cellAt(L0, c))
            bad.push(`${L.id} ${k} reshaped ${cellAt(L0, c)} -> ${cellAt(L, c)}`);
        }
        // no feature of the level stands in it (an object's own rooms are furnished: their furnisher is the object's)
        for (const f of L.features) {
          const own = areaObject(f.generatedBy);
          for (let y = f.at[1]; y < f.at[1] + f.size[1]; y++)
            for (let x = f.at[0]; x < f.at[0] + f.size[0]; x++) {
              const o = cells.get(key([x, y]));
              if (o !== undefined && o !== own)
                bad.push(`${L.id} feature ${f.id} (${f.type}) at ${x},${y} in ${o}`);
            }
          // nor reaches over it with its crown
          if (f.blocking && !featureInfo(f.type).wallMounted && own === null) {
            const cx = f.at[0] + f.size[0] / 2 + (f.offset?.[0] ?? 0);
            const cy = f.at[1] + f.size[1] / 2 + (f.offset?.[1] ?? 0);
            if (cells.has(key([Math.floor(cx), Math.floor(cy)])))
              bad.push(`${L.id} feature ${f.id} (${f.type}) centred in object ground`);
          }
        }
        // no detail piece of the level does (the object's own instances are its pieces)
        for (const a of L.arrangements ?? []) {
          if (
            isObjectBody(a) ||
            cells.get(key([Math.floor(a.at[0]), Math.floor(a.at[1])])) === objectOf(a.id)
          )
            continue;
          const hit = a.cells.find((c) => cells.has(key(c)));
          if (hit) bad.push(`${L.id} detail ${a.id} (${a.recipe}) at ${key(hit)}`);
        }
      }
      expect(bad.slice(0, 12)).toEqual([]);
      // the passes did run (on the level beside the object)
      expect(
        r.levels
          .flatMap((l) => l.features)
          .some(
            (f) =>
              f.generatedBy === "s_trees" || f.generatedBy === "l_scatter" || f.generatedBy === "s_reeds",
          ),
      ).toBe(true);
      // and no deck is water (the ASCII map and the 2D view draw a cell's water flag as water)
      const ex = expandObjectSites(withoutObjects(plan), planObjectSpecs(plan), cat);
      for (const s of ex.sites)
        for (const d of s.decks) {
          const L = r.levels.find((l) => l.id === d.level) as ResolvedLevel;
          const water = d.cells.filter((c) => {
            const i = (c[1] - L.bounds.y) * L.bounds.w + (c[0] - L.bounds.x);
            return ((L.cells.flags[i] ?? 0) & CELL_FLAG.WATER) !== 0;
          });
          expect(water.map(key), `${d.id} water cells`).toEqual([]);
        }
    });
});
