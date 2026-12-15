/**
 * Rooms upstairs (generator 8, `upperRooms`; design 09 §1.2-§1.5): the upper programme table (gen/upperProgramme.ts)
 * and the storey rooms it lays (resolve/building/upperRooms.ts). Every name classifies as its kind; every row has two
 * programmes or more; the stored inns' upper storeys of 40 cells or more get a set (a landing and rooms), not one room;
 * a kind with no row repeats its own ground storey's private rooms; two inns of one street differ; a dark building's
 * upstairs is dark; a room's way in and the ladders keep the rules; generator 7 builds none of it.
 */
import { describe, expect, it } from "vitest";
import { realize, verifyBuild } from "../../../src/compile";
import type { Building, Level, MapPlan } from "../../../src/contracts/plan";
import type { ResolvedLevel, ResolvedPlan } from "../../../src/contracts/resolved";
import { BUILDING_KINDS, BUILDING_KIND_NAMES } from "../../../src/gen/buildingProgramme";
import { featureInfo } from "../../../src/gen/catalog";
import { classifyRoom } from "../../../src/gen/roomPurpose";
import { derivedUpperRow, UPPER_PROGRAMMES, upperRow } from "../../../src/gen/upperProgramme";
import { storeyLevelOf, storeyNames } from "../../../src/objects/siteIds";
import { loadPalettes } from "../../../src/palette";
import { generatorProfile } from "../../../src/plan/generator";
import { resolvePlan } from "../../../src/resolve";
import { elementCharacter } from "../../../src/resolve/character";
import { loadPlan, STORED_PLANS, type StoredPlan } from "../../fixtures";

const palettes = loadPalettes();
const classify = (name: string) => classifyRoom({ name }, { kinds: true, stated: true });

/** A building's rooms on its storey levels, by storey: name, cells. */
function storeyRooms(
  r: ResolvedPlan,
  building: string,
): Map<number, Array<{ name: string; cells: number; id: string }>> {
  const out = new Map<number, Array<{ name: string; cells: number; id: string }>>();
  for (const L of r.levels) {
    const at = storeyLevelOf(L.id);
    if (at === null) continue;
    for (const a of L.areas)
      if (a.building === building)
        out.set(at.storey, [
          ...(out.get(at.storey) ?? []),
          { name: a.name ?? "", cells: a.cellCount, id: a.id },
        ]);
  }
  return out;
}

/** A street of two-storey cottages: `buildings` beside each other on a board of grass, at generator 8. */
function street(buildings: Array<Partial<Building> & { id: string; x: number }>): MapPlan {
  const level: Level = {
    id: "g",
    name: "Street",
    elevation: 0,
    bounds: { x: 0, y: 0, w: 60, h: 20 },
    base: { type: "ground", material: "grass" },
    areas: [],
    openings: [],
    walls: [],
    features: [],
    terrain: [],
    labels: [],
    structures: buildings.map(({ x, ...b }) => ({
      style: "cottage",
      volumes: [{ id: "main", x, y: 4, w: 12, h: 9, storeys: 2 }],
      ...b,
    })),
  };
  return {
    ...loadPlan("upper-storeys-v1"),
    id: "two-inns",
    seed: 77,
    generator: 8,
    levels: [level],
    links: [],
  };
}

describe("the upper programme table", () => {
  it("every room's name classifies as its kind, and the landing as a passage", () => {
    for (const [kind, row] of Object.entries(UPPER_PROGRAMMES)) {
      for (const p of [...row.programmes, ...(row.top ?? [])]) {
        expect(classify(p.landing.name).purpose, `${kind} ${p.id} landing`).toBe("passage");
        for (const u of p.units)
          for (const r of [u.room, ...(u.attached ?? [])])
            expect(classify(r.name).kind, `${kind} ${p.id} ${r.name}`).toBe(r.kind);
      }
      expect(classify(row.single.name).kind, `${kind} single`).toBe(row.single.kind);
    }
  });

  it("every row has two programmes or more", () => {
    for (const [kind, row] of Object.entries(UPPER_PROGRAMMES))
      expect(row.programmes.length, kind).toBeGreaterThanOrEqual(2);
  });

  it("reads the upper-only kinds and every ground kind", () => {
    expect(upperRow({ use: "bank" }).kind).toBe("office");
    expect(upperRow({ name: "Ropewalk tenement" }).kind).toBe("apartments");
    expect(upperRow({ use: "alchemist" }).kind).toBe("laboratory");
    expect(upperRow({ use: "tavern" }).kind).toBe("inn");
    expect(upperRow({ use: "smithy" }).kind).toBe("shop");
    expect(upperRow({ use: "stables" }).kind).toBe("barn");
    expect(upperRow({}).kind).toBe("dwelling");
    // the use is read first: an inn named for an alchemist is an inn
    expect(upperRow({ use: "inn", name: "The Alchemist's Rest" }).kind).toBe("inn");
    for (const k of BUILDING_KIND_NAMES)
      expect(upperRow({ use: k }).row.programmes.length, k).toBeGreaterThan(0);
  });

  it("a kind with no row repeats its own ground storey's private and service rooms upstairs", () => {
    for (const k of BUILDING_KIND_NAMES) {
      const ground = BUILDING_KINDS[k].programmes.flatMap((p) => p.rooms);
      const allowed = new Set(
        ground.filter((r) => r.role !== "public" && r.hearth !== true).map((r) => r.name),
      );
      const row = derivedUpperRow(BUILDING_KINDS[k]);
      if (row === UPPER_PROGRAMMES.dwelling) {
        // (no private or service room without a hearth downstairs: a dwelling's rows)
        expect(allowed.size, k).toBe(0);
        continue;
      }
      for (const p of row.programmes)
        for (const u of p.units) expect(allowed.has(u.room.name), `${k}: ${u.room.name}`).toBe(true);
    }
  });
});

describe("the stored inns' upper storeys", () => {
  it("of 40 cells or more get a set: a landing and rooms, never one room", () => {
    const plans: StoredPlan[] = [
      "building-rooms-street-v1",
      "ragged-tiers-town-v1",
      "two-quarters-v1",
      "upper-storeys-v1",
      "varied-street-v1",
      "market-street-v3",
      "stated-character-v1",
    ];
    const seen: string[] = [];
    for (const name of plans) {
      const plan = loadPlan(name, { generator: 8 });
      const r = resolvePlan(plan, palettes);
      for (const L of plan.levels)
        for (const b of L.structures ?? []) {
          if (b.kind === "enclosure") continue;
          const words = { use: b.use, name: b.name, tags: b.tags, notes: b.notes, style: b.style };
          if (upperRow(words).kind !== "inn") continue;
          for (const [n, rooms] of storeyRooms(r, b.id)) {
            const cells = rooms.reduce((t, x) => t + x.cells, 0);
            if (cells < 40) continue;
            seen.push(`${name} ${b.id} s${String(n)}`);
            expect(
              rooms.map((x) => x.name),
              `${name} ${b.id} storey ${String(n)}`,
            ).toContain("Landing");
            expect(rooms.length, `${name} ${b.id} storey ${String(n)}`).toBeGreaterThanOrEqual(3);
          }
        }
    }
    // (the measure is real: several stored inns have such storeys)
    expect(seen.length).toBeGreaterThanOrEqual(3);
  }, 120_000);
});

describe("on a street", () => {
  const inns = street([
    { id: "swan", use: "inn", name: "The Swan", x: 2 },
    { id: "bell", use: "inn", name: "The Bell", x: 20 },
    { id: "dark", use: "inn", name: "The Shuttered Inn", light: "dark", x: 38 },
  ]);
  const r = resolvePlan(inns, palettes);
  /** A storey's rooms relative to the building's corner, by name. */
  const plan = (b: string, x0: number): string[] => {
    const out: string[] = [];
    for (const L of r.levels.filter((l) => storeyLevelOf(l.id) !== null))
      L.cells.area.forEach((a, i) => {
        const area = L.areas[a - 1];
        if (area?.building !== b) return;
        out.push(
          `${String(L.bounds.x + (i % L.bounds.w) - x0)},${String(L.bounds.y + Math.floor(i / L.bounds.w))}:${area.name ?? ""}`,
        );
      });
    return out.sort();
  };

  it("two inns of one street differ upstairs", () => {
    expect(plan("swan", 2).length).toBeGreaterThan(0);
    expect(plan("swan", 2)).not.toEqual(plan("bell", 20));
  });

  it("a dark building's upstairs is dark as its ground storey is: no room brighter than dim, the landing unlit", () => {
    const storeyLevels = r.levels.filter((l) => storeyLevelOf(l.id) !== null);
    const rooms = storeyLevels.flatMap((L) =>
      L.areas.filter((a) => a.building === "dark").map((a) => ({ L, a })),
    );
    expect(rooms.length).toBeGreaterThan(1);
    // (a room's light is its kind's, shifted by its building's distance from moderate: the ground storey's rule)
    const ground = r.levels[0] as ResolvedLevel;
    const groundLights = ground.areas
      .filter((a) => a.building === "dark")
      .map((a) => elementCharacter(ground, a.id)?.light);
    expect(groundLights.every((l) => l === "dark" || l === "dim")).toBe(true);
    for (const { L, a } of rooms) expect(["dark", "dim"], a.id).toContain(elementCharacter(L, a.id)?.light);
    // (a room's generated things are named for it: "<room>~room#<k>")
    const lights = (b: string, name?: string): number[] =>
      storeyLevels.flatMap((L) =>
        L.areas
          .filter((a) => a.building === b && (name === undefined || a.name === name))
          .map(
            (a) =>
              L.features.filter((f) => f.id.startsWith(`${a.id}~`) && featureInfo(f.type).light === true)
                .length,
          ),
      );
    // the landing gets no light at all; a dark or dim room the one small light its kind's regime gives it at most,
    // as the building's ground rooms do
    expect(lights("dark", "Landing").every((n) => n === 0)).toBe(true);
    expect(Math.max(...lights("dark"))).toBeLessThanOrEqual(1);
    // (a lit inn's landing has its light: the measure is not empty)
    expect(lights("swan", "Landing").some((n) => n > 0)).toBe(true);
  });

  it("every storey's ladder foot and hatch stand on its landing, and every doorway joins two of its rooms", () => {
    const storeyLevels = r.levels.filter((l) => storeyLevelOf(l.id) !== null);
    let doorways = 0;
    for (const L of storeyLevels) {
      const at = (x: number, y: number) =>
        L.areas[(L.cells.area[(y - L.bounds.y) * L.bounds.w + (x - L.bounds.x)] ?? 0) - 1];
      let seen = 0;
      for (const link of r.links)
        for (const c of [
          ...(link.fromLevel === L.id ? link.lowerCells : []),
          ...(link.toLevel === L.id ? link.upperCells : []),
        ]) {
          seen++;
          expect(at(c[0], c[1])?.name, `${link.id} at ${String(c)} on ${L.id}`).toBe("Landing");
        }
      // (the measure is real: every storey level holds ladder cells)
      expect(seen, L.id).toBeGreaterThan(0);
      const buildingOf = new Map(L.areas.map((a) => [a.id, a.building]));
      for (const o of L.openings.filter((x) => x.sides[0] !== null && x.sides[1] !== null)) {
        doorways++;
        expect(o.kind).toMatch(/door|open/);
        expect(buildingOf.get(o.sides[0] ?? ""), o.id).toBeDefined();
        expect(buildingOf.get(o.sides[0] ?? ""), o.id).toBe(buildingOf.get(o.sides[1] ?? ""));
      }
    }
    expect(doorways).toBeGreaterThan(0);
  });
});

describe("no big bare floor", () => {
  const fixtures = ["upper-storeys-v1", "upper-rooms-city-v1", "upper-rooms-forest-v1"] as const;
  const built = fixtures.map((name) => ({ name, r: resolvePlan(loadPlan(name), palettes) }));
  /** Every building storey: its rooms' names and sizes, and how its cells divide. */
  const storeys = built.flatMap(({ name, r }) =>
    r.levels.flatMap((L) => {
      const at = storeyLevelOf(L.id);
      if (at === null) return [];
      const by = new Map<string, Array<{ name: string; cells: number }>>();
      for (const a of L.areas)
        if (a.building !== undefined)
          by.set(a.building, [...(by.get(a.building) ?? []), { name: a.name ?? "", cells: a.cellCount }]);
      return [...by].map(([b, rooms]) => ({ where: `${name} ${b} storey ${String(at.storey)}`, b, rooms }));
    }),
  );
  const share = (rooms: Array<{ name: string; cells: number }>): number =>
    rooms.filter((x) => x.name === "Landing").reduce((t, x) => t + x.cells, 0) /
    rooms.reduce((t, x) => t + x.cells, 0);

  it("a landing is a way through, not a hall: under 0.4 of a storey of 60 cells or more", () => {
    // (measured: 0.36 at the most; a tower of 25-36 cells, its two ladders and a step-off, may take half)
    const big = storeys.filter((s) => s.rooms.reduce((t, x) => t + x.cells, 0) >= 60);
    expect(big.length).toBeGreaterThan(5);
    for (const s of big) expect(share(s.rooms), s.where).toBeLessThan(0.4);
  });

  it("a big storey is several rooms: the guardhouse's floors keep every room within its ordinary size", () => {
    // (before: a bunkroom of 60 cells and one of 47 where the guard row had no repeatable unit)
    const hall = storeys.filter((s) => s.b === "hall");
    expect(hall.length).toBe(3);
    for (const s of hall)
      for (const x of s.rooms.filter((y) => y.name !== "Landing"))
        expect(x.cells, `${s.where} ${x.name}`).toBeLessThanOrEqual(36);
  });
});

describe("what the rooms upstairs share with the ground storey's", () => {
  it("a ward's bays never end a partition inside a window (cell rows, here on an infirmary's upper storey)", () => {
    // (seeds the sweep found: a ward's bay partition met its long wall in the middle of a window two wide)
    for (const seed of [774553834, 1936384585]) {
      const plan = { ...loadPlan("cell-rows-town-v1", { generator: 8 }), seed };
      const r = resolvePlan(plan, palettes);
      const buried = verifyBuild(r, realize(r, palettes), palettes).diagnostics.filter(
        (d) => d.code === "verify_door_buried",
      );
      expect(
        buried.map((d) => d.message),
        String(seed),
      ).toEqual([]);
    }
  }, 120_000);

  it("a party wall upstairs is hosted where the shell that builds it stands it, so nothing is furnished into it", () => {
    // (seeds the sweep found: the office's shell hangs the shared wall in the clerk's house's cells, and the storey
    // level hosted it on the office's side, so a washroom's barrels stood half a tile into it)
    let party = 0;
    for (const seed of [387276917, 3816266512]) {
      const plan = { ...loadPlan("upper-storeys-styles-v1"), seed };
      const r = resolvePlan(plan, palettes);
      for (const L of r.levels.filter((l) => storeyLevelOf(l.id) !== null)) {
        const byCell = (x: number, y: number) =>
          L.areas[(L.cells.area[(y - L.bounds.y) * L.bounds.w + (x - L.bounds.x)] ?? 0) - 1]?.building;
        for (let y = L.bounds.y; y < L.bounds.y + L.bounds.h; y++)
          for (let x = L.bounds.x; x + 1 < L.bounds.x + L.bounds.w; x++) {
            const [p, q] = [byCell(x, y), byCell(x + 1, y)];
            if (p !== undefined && q !== undefined && p !== q) party++;
          }
      }
      const inWall = verifyBuild(r, realize(r, palettes), palettes).diagnostics.filter(
        (d) =>
          d.code === "verify_prop_in_wall" && d.levelId !== undefined && storeyLevelOf(d.levelId) !== null,
      );
      expect(
        inWall.map((d) => d.message),
        String(seed),
      ).toEqual([]);
    }
    // (the measure is real: the storeys of two buildings meet across a wall)
    expect(party).toBeGreaterThan(0);
  }, 120_000);
});

describe("a storey's windows stand in walls", () => {
  it("no stored plan with storeys says a generated opening is off a wall (the landing's outer edges are walls)", () => {
    // (before: 47 opening_no_boundary warnings over 10 of the stored plans, each a shell window over a landing)
    let storeys = 0;
    for (const name of STORED_PLANS) {
      const r = resolvePlan(loadPlan(name, { generator: 8 }), palettes);
      const names = storeyNames(r);
      if (names.size === 0) continue;
      storeys++;
      const off = r.issues.filter((i) => i.code === "opening_no_boundary" && /\(storey \d/.test(i.message));
      expect(
        off.map((i) => i.message),
        name,
      ).toEqual([]);
    }
    expect(storeys).toBeGreaterThan(10);
  }, 120_000);
});

describe("generator 7", () => {
  it("has no upper rooms: the switch starts at 8", () => {
    expect(generatorProfile(7).upperRooms).toBe(false);
    expect(generatorProfile(8).upperRooms).toBe(true);
  });
});
