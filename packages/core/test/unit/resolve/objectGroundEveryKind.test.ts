/**
 * "An object's ground is the object's" holds for every pass, not only the ones a list names (generator 7,
 * resolve/level/grid.ts `ResolveGrid.objectAt`, resolve/levelGrid.ts `LevelGrid.objectAt`): a ship moored over open air
 * with, on the level under it, an area of EVERY kind the plan contract has (the table is typed over `AreaKind`, so a new
 * kind does not compile until it joins), each in a theme, every theme of the bundled palettes among them, and the
 * level's own passes on top (scatter, dress, uneven ground). Held: every cell of the hull's footprint on that level has
 * the height, floor and flags it has with the level's other content removed (the area as a plain floor of the same
 * material and height, no ops, no features), nothing of the level stands on it, and after realize no piece of the
 * level's own has a box inside a box of the object's.
 */
import { describe, expect, it } from "vitest";
import type { Area, AreaKind, MapPlan, ThemeId } from "../../../src/contracts/plan";
import { CELL_FLAG, type ResolvedLevel } from "../../../src/contracts/resolved";
import { realize } from "../../../src/compile";
import { placedBox, placedName } from "../../../src/compile/placed";
import { areaObject, objectOf } from "../../../src/objects";
import { LevelGrid } from "../../../src/resolve/levelGrid";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { expandObjectSites, objectGround } from "../../../src/resolve/objectSite";
import { planObjectSpecs, withoutObjects } from "../../../src/resolve/objects";

const cat = loadPalettes();

/**
 * Each area kind: the theme its case is built in, and the same place with the level's content removed (a plain floor of
 * its material and height, or nothing for a kind that lays no floor of its own).
 */
const KINDS: { readonly [K in AreaKind]: { theme: ThemeId; plain: (a: Area) => Area | null } } = {
  room: { theme: "stone_dungeon", plain: (a) => flat(a) },
  corridor: { theme: "wood_town", plain: (a) => flat(a) },
  cave: { theme: "cave", plain: (a) => flat(a) },
  building: { theme: "city", plain: (a) => flat(a) },
  courtyard: { theme: "forest", plain: (a) => flat(a) },
  zone: { theme: "outdoor", plain: () => null },
  // (a bridge keeps what lies under it and lays a deck on top: none through the hull)
  bridge: { theme: "generic", plain: () => null },
};

const flat = (a: Area): Area => ({
  id: a.id,
  kind: "courtyard",
  ...(a.name !== undefined ? { name: a.name } : {}),
  shape: a.shape,
  walls: "none",
  ...(a.floor !== undefined ? { floor: a.floor } : {}),
  ...(a.floorHeight !== undefined ? { floorHeight: a.floorHeight } : {}),
});

function plan(kind: AreaKind, bare: boolean): MapPlan {
  const area: Area = {
    id: "under",
    kind,
    name: `Under ${kind}`,
    // (the hull over its north edge, far from its heart: a cave's shelves rise toward the back of a chamber)
    shape: { type: "rect", x: 4, y: 9, w: 38, h: 19 },
    floor: kind === "cave" ? "rock" : "flagstone",
  };
  const plain = KINDS[kind].plain(area);
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "00000000-0000-4000-8000-0000000000d1",
    title: `under ${kind}`,
    kind: "mixed",
    seed: 2201,
    theme: KINDS[kind].theme,
    levels: [
      {
        id: "below",
        name: "Below",
        // (half a tile under the deep hull's keel: its floor carries the hull, every pass of it under the hull)
        elevation: -6,
        // (the plain level in the generic theme: no cave walls, so no pass of a theme's own runs on it either)
        ...(bare ? { theme: "generic" } : {}),
        bounds: { x: 0, y: 0, w: 46, h: 28 },
        base: { type: "ground", material: kind === "cave" ? "rock" : "dirt" },
        areas: bare ? (plain ? [plain] : []) : [area],
        openings: [],
        walls: [],
        features: [],
        terrain: bare
          ? []
          : [
              { id: "u_scatter", op: "scatter", feature: "boulder", density: 0.5, avoid: [] },
              {
                id: "u_dress",
                op: "dress",
                preset: kind === "cave" ? "cavern" : "natural_clusters",
                density: 0.9,
              },
              // (a flat cave floor gets its relief shelves; bumps would leave it uneven and the shelves out)
              ...(kind === "cave" ? [] : [{ id: "u_bumps", op: "uneven" as const, amount: 0.5 }]),
            ],
        labels: [],
      },
      {
        id: "quay",
        name: "Quay",
        elevation: 0,
        bounds: { x: 0, y: 0, w: 46, h: 28 },
        base: { type: "void" },
        areas: [
          {
            id: "wharf",
            kind: "courtyard",
            name: "Wharf",
            shape: { type: "rect", x: 0, y: 0, w: 46, h: 8 },
            floor: "wood_plank",
            walls: "none",
          },
        ],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
        objects: [
          {
            id: "skiff",
            at: [22, 13],
            heading: 90,
            boardFrom: "left",
            // (the kit's deep hull, 8 wide: its keel half a tile over the level below; unstated, a 20-long body is
            // a narrow planked hull, objects/body.ts `hullProportions`)
            body: { length: 20, form: "deep", beam: 8 },
            parts: [
              { id: "hull", make: "shell" },
              { id: "mast", make: "mast", at: { along: 0.5 }, size: { height: 14 } },
            ],
          },
        ],
      },
    ],
    links: [],
  };
}

const cellOf = (L: ResolvedLevel, x: number, y: number): string => {
  const i = (y - L.bounds.y) * L.bounds.w + (x - L.bounds.x);
  const m = L.cells.material[i] ?? 0;
  return `${L.cells.state[i]}/${L.cells.height[i]}/${m > 0 ? L.materials[m - 1] : "-"}/${(L.cells.flags[i] ?? 0) & ~CELL_FLAG.FEATURE}`;
};

describe("every area kind and theme under a hull: the object's ground stays the object's", () => {
  it("every theme of the bundled palettes is in the table", () => {
    expect(Object.keys(cat.palettes).filter((t) => !Object.values(KINDS).some((k) => k.theme === t))).toEqual(
      [],
    );
  });

  for (const kind of Object.keys(KINDS) as AreaKind[])
    it(`${kind} (${KINDS[kind].theme})`, () => {
      const p = plan(kind, false);
      const r = resolvePlan(p, cat);
      const r0 = resolvePlan(plan(kind, true), cat);
      const ex = expandObjectSites(withoutObjects(p), planObjectSpecs(p), cat);
      const ground = objectGround(ex.plan, ex.sites).get("below");
      expect(
        ground?.size ?? 0,
        `the hull stands through the level below (${ex.sites.map((s) => `${s.hullLevel} keel ${s.keel}`).join()})`,
      ).toBeGreaterThan(0);
      const L = r.levels.find((l) => l.id === "below") as ResolvedLevel;
      const L0 = r0.levels.find((l) => l.id === "below") as ResolvedLevel;
      const bad: string[] = [];
      for (const k of ground?.keys() ?? []) {
        const [x, y] = k.split(",").map(Number) as [number, number];
        if (cellOf(L, x, y) !== cellOf(L0, x, y)) bad.push(`${k}: ${cellOf(L0, x, y)} -> ${cellOf(L, x, y)}`);
      }
      for (const f of L.features)
        for (let y = f.at[1]; y < f.at[1] + f.size[1]; y++)
          for (let x = f.at[0]; x < f.at[0] + f.size[0]; x++)
            if (ground?.has(`${x},${y}`)) bad.push(`feature ${f.id} at ${x},${y}`);
      for (const a of L.arrangements ?? [])
        if (objectOf(a.id) !== "skiff" && a.cells.some(([x, y]) => ground?.has(`${x},${y}`)))
          bad.push(`detail ${a.id}`);
      expect(bad.slice(0, 10)).toEqual([]);

      // after realize: no piece of the level's own inside a piece of the object's
      const set = realize(r, cat);
      // the object's pieces: its own (by element), and the build of its own places (a deck's planks, a room aboard's
      // walls): where a piece is, not whose id it carries. A loose piece (a feature: a thing, a rock wall's foot stone)
      // is the object's only when the object's makers or its rooms' furnisher made it.
      const grids = new Map(r.levels.map((l) => [l.id, new LevelGrid(l)]));
      const all = set.levels.flatMap((l) => l.placements.map((q) => ({ q, level: l.levelId })));
      const mine = ({ q, level }: (typeof all)[number]): boolean => {
        if (objectOf(q.source.elementId) === "skiff") return true;
        if (q.role === "feature") return false;
        const c = q.source.cell;
        const g = grids.get(level);
        if (!c || !g) return false;
        const aboard = (x: number, y: number): boolean =>
          areaObject(g.level.areaIds[g.cell(x, y).area - 1]) !== null;
        if (aboard(c[0], c[1])) return true;
        // (a wall of a room aboard stands on its edge, hosted in the cell beside: its clash with the hull is the
        // object's own, backlog of the hull rework)
        return (
          (q.role === "wall" || q.role === "wall_post") &&
          [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => aboard(c[0] + dx, c[1] + dy)))
        );
      };
      const hull = all.filter(mine).map(({ q }) => ({ q, b: placedBox(set, q) }));
      const E = 0.05;
      const clash: string[] = [];
      for (const it of all) {
        if (mine(it)) continue;
        const b = placedBox(set, it.q);
        const h = hull.find(
          ({ b: h }) =>
            Math.min(b.max.x, h.max.x) - Math.max(b.min.x, h.min.x) > E &&
            Math.min(b.max.y, h.max.y) - Math.max(b.min.y, h.min.y) > E &&
            Math.min(b.max.z, h.max.z) - Math.max(b.min.z, h.min.z) > E,
        );
        if (h)
          clash.push(
            `${it.q.source.elementId ?? "?"} ${it.q.role} at ${it.q.source.cell?.join(",") ?? "?"} y ${b.min.y.toFixed(2)}..${b.max.y.toFixed(2)} in ${placedName(set, h.q)} y ${h.b.min.y.toFixed(2)}..${h.b.max.y.toFixed(2)}`,
          );
      }
      expect(clash.slice(0, 10)).toEqual([]);
    });
});
